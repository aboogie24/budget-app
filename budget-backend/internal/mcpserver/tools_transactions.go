package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"
)

const (
	defaultTransactionLimit = 50
	maxTransactionLimit     = 100
	maxRangeDays            = 3 * 366
)

type transactionRow struct {
	ID       string  `json:"id"`
	Date     string  `json:"date"`
	Amount   float64 `json:"amount"`
	Type     string  `json:"type"`
	Category string  `json:"category"`
	Note     string  `json:"note,omitempty"`
	Source   string  `json:"source,omitempty"`
	Owner    string  `json:"owner"`
}

// dateRange turns optional start/end arguments into [start, endExclusive).
func dateRange(startArg, endArg string, defaultStart func(end time.Time) time.Time) (time.Time, time.Time, error) {
	end := today()
	var err error
	if strings.TrimSpace(endArg) != "" {
		if end, err = parseDate("end_date", endArg); err != nil {
			return time.Time{}, time.Time{}, err
		}
	}
	start := defaultStart(end)
	if strings.TrimSpace(startArg) != "" {
		if start, err = parseDate("start_date", startArg); err != nil {
			return time.Time{}, time.Time{}, err
		}
	}
	if start.After(end) {
		return time.Time{}, time.Time{}, badArg("start_date is after end_date")
	}
	if end.Sub(start) > maxRangeDays*24*time.Hour {
		return time.Time{}, time.Time{}, badArg("the date range may cover at most three years")
	}
	return start, end.AddDate(0, 0, 1), nil
}

func getTransactions(ctx context.Context, conn *sql.DB, sc *viewScope, raw json.RawMessage) (interface{}, error) {
	var args struct {
		StartDate string `json:"start_date"`
		EndDate   string `json:"end_date"`
		Category  string `json:"category"`
		Type      string `json:"type"`
		Search    string `json:"search"`
		Limit     *int   `json:"limit"`
		Offset    int    `json:"offset"`
	}
	if err := decodeArgs(raw, &args); err != nil {
		return nil, err
	}
	start, endExcl, err := dateRange(args.StartDate, args.EndDate, func(end time.Time) time.Time { return end.AddDate(0, 0, -30) })
	if err != nil {
		return nil, err
	}
	limit := defaultTransactionLimit
	if args.Limit != nil {
		limit = *args.Limit
	}
	if limit < 1 {
		return nil, badArg("limit must be at least 1")
	}
	if limit > maxTransactionLimit {
		limit = maxTransactionLimit
	}
	if args.Offset < 0 {
		return nil, badArg("offset must not be negative")
	}

	q := &queryArgs{}
	where := sc.txWhere(q)
	where += " AND t.date >= " + q.add(start) + " AND t.date < " + q.add(endExcl)
	switch args.Type {
	case "":
	case "income", "expense", "transfer":
		where += " AND t.type = " + q.add(args.Type)
	default:
		return nil, badArg("type must be income, expense or transfer")
	}
	if cat := strings.TrimSpace(args.Category); cat != "" {
		if strings.EqualFold(cat, "uncategorized") {
			where += " AND t.category_id IS NULL AND COALESCE(t.category_name, '') = ''"
		} else {
			where += " AND LOWER(COALESCE(c.name, t.category_name, '')) = LOWER(" + q.add(cat) + ")"
		}
	}
	if s := strings.TrimSpace(args.Search); s != "" {
		p := q.add(likePattern(s))
		where += " AND (t.note ILIKE " + p + " OR t.merchant_normalized ILIKE " + p +
			" OR COALESCE(c.name, t.category_name, '') ILIKE " + p + ")"
	}
	from := ` FROM transactions t LEFT JOIN categories c ON t.category_id = c.id WHERE ` + where

	var total int
	var income, expense float64
	if err := conn.QueryRowContext(ctx, `SELECT COUNT(*),
		COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount END), 0),
		COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount END), 0)`+from, q.vals...).
		Scan(&total, &income, &expense); err != nil {
		return nil, fmt.Errorf("count transactions: %w", err)
	}

	rows, err := conn.QueryContext(ctx, `
		SELECT t.id::text, t.user_id::text, t.date, t.amount, t.type,
		       COALESCE(c.name, NULLIF(t.category_name, ''), 'Uncategorized'),
		       COALESCE(t.note, ''), COALESCE(t.source, '')`+from+
		fmt.Sprintf(" ORDER BY t.date DESC, t.id DESC LIMIT %d OFFSET %d", limit, args.Offset), q.vals...)
	if err != nil {
		return nil, fmt.Errorf("query transactions: %w", err)
	}
	defer rows.Close()

	list := []transactionRow{}
	size := 0
	for rows.Next() {
		var t transactionRow
		var ownerID string
		var date time.Time
		if err := rows.Scan(&t.ID, &ownerID, &date, &t.Amount, &t.Type, &t.Category, &t.Note, &t.Source); err != nil {
			return nil, fmt.Errorf("scan transaction: %w", err)
		}
		t.Date = date.Format(dateLayout)
		t.Amount = round2(t.Amount)
		t.Note = truncate(t.Note, 120)
		t.Owner = sc.owner(ownerID)
		// Stop before the result outgrows what the assistant keeps of it.
		encoded, _ := json.Marshal(t)
		if size+len(encoded)+1 > maxResultChars-1500 {
			break
		}
		size += len(encoded) + 1
		list = append(list, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := sc.header()
	out["from"] = start.Format(dateLayout)
	out["to"] = endExcl.AddDate(0, 0, -1).Format(dateLayout)
	out["total_matching"] = total
	out["total_income"] = round2(income)
	out["total_expense"] = round2(expense)
	out["returned"] = len(list)
	out["offset"] = args.Offset
	if next := args.Offset + len(list); next < total {
		out["has_more"] = true
		out["next_offset"] = next
	}
	out["transactions"] = list
	if len(sc.HiddenTx) > 0 {
		out["not_shared_by"] = sc.HiddenTx
	}
	return out, nil
}

// categorizedAmounts is one row per transaction amount with its category, with
// a split transaction contributing one row per split, as the Budget tab counts it.
// txFilter is a predicate on t and is used in both halves.
func categorizedAmounts(txFilter string) string {
	return `(
		SELECT t.type AS type, t.user_id::text AS user_id,
		       COALESCE(c.id::text, '') AS category_id, COALESCE(c.parent_id::text, '') AS parent_id,
		       COALESCE(c.name, NULLIF(t.category_name, ''), 'Uncategorized') AS category, t.amount AS amount
		FROM transactions t
		LEFT JOIN categories c ON t.category_id = c.id
		WHERE COALESCE(t.is_split, false) = false AND ` + txFilter + `
		UNION ALL
		SELECT t.type, t.user_id::text,
		       COALESCE(c.id::text, ''), COALESCE(c.parent_id::text, ''),
		       COALESCE(c.name, 'Uncategorized'), ts.amount
		FROM transaction_splits ts
		JOIN transactions t ON ts.transaction_id = t.id
		LEFT JOIN categories c ON ts.category_id = c.id
		WHERE t.is_split = true AND ` + txFilter + `
	) x`
}

type categorySpend struct {
	Category string             `json:"category"`
	Total    float64            `json:"total"`
	Count    int                `json:"transactions"`
	ByOwner  map[string]float64 `json:"by_owner,omitempty"`
}

const maxCategoryRows = 80

func getSpendingByCategory(ctx context.Context, conn *sql.DB, sc *viewScope, raw json.RawMessage) (interface{}, error) {
	var args struct {
		StartDate string `json:"start_date"`
		EndDate   string `json:"end_date"`
		Type      string `json:"type"`
	}
	if err := decodeArgs(raw, &args); err != nil {
		return nil, err
	}
	txType := "expense"
	switch args.Type {
	case "", "expense":
	case "income":
		txType = "income"
	default:
		return nil, badArg("type must be expense or income")
	}
	start, endExcl, err := dateRange(args.StartDate, args.EndDate, func(end time.Time) time.Time {
		return time.Date(end.Year(), end.Month(), 1, 0, 0, 0, 0, time.UTC)
	})
	if err != nil {
		return nil, err
	}

	q := &queryArgs{}
	filter := sc.txWhere(q)
	filter += " AND t.type = " + q.add(txType)
	filter += " AND t.date >= " + q.add(start) + " AND t.date < " + q.add(endExcl)

	rows, err := conn.QueryContext(ctx, `
		SELECT x.category, x.user_id, SUM(x.amount), COUNT(*)
		FROM `+categorizedAmounts(filter)+`
		GROUP BY x.category, x.user_id`, q.vals...)
	if err != nil {
		return nil, fmt.Errorf("query spending: %w", err)
	}
	defer rows.Close()

	byName := map[string]*categorySpend{}
	var grand float64
	for rows.Next() {
		var name, ownerID string
		var sum float64
		var count int
		if err := rows.Scan(&name, &ownerID, &sum, &count); err != nil {
			return nil, fmt.Errorf("scan spending: %w", err)
		}
		c := byName[name]
		if c == nil {
			c = &categorySpend{Category: name, ByOwner: map[string]float64{}}
			byName[name] = c
		}
		c.Total += sum
		c.Count += count
		c.ByOwner[sc.owner(ownerID)] = round2(c.ByOwner[sc.owner(ownerID)] + sum)
		grand += sum
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	list := make([]categorySpend, 0, len(byName))
	for _, c := range byName {
		c.Total = round2(c.Total)
		if sc.HouseholdID == "" {
			c.ByOwner = nil // one owner only: the split says nothing
		}
		list = append(list, *c)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].Total != list[j].Total {
			return list[i].Total > list[j].Total
		}
		return list[i].Category < list[j].Category
	})

	out := sc.header()
	out["type"] = txType
	out["from"] = start.Format(dateLayout)
	out["to"] = endExcl.AddDate(0, 0, -1).Format(dateLayout)
	out["total"] = round2(grand)
	if len(list) > maxCategoryRows {
		var rest float64
		for _, c := range list[maxCategoryRows:] {
			rest += c.Total
		}
		out["other_categories_total"] = round2(rest)
		list = list[:maxCategoryRows]
	}
	out["categories"] = list
	if len(sc.HiddenTx) > 0 {
		out["not_shared_by"] = sc.HiddenTx
	}
	return out, nil
}
