package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/aboogie/budget-backend/internal/recurrence"
	"github.com/lib/pq"
)

type budgetRow struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Type       string   `json:"type"`
	Frequency  string   `json:"frequency"`
	Budgeted   float64  `json:"budgeted"`
	Actual     float64  `json:"actual"`
	Remaining  float64  `json:"remaining"`
	Percent    int      `json:"percent_used"`
	Categories []string `json:"categories,omitempty"`
	Shared     bool     `json:"shared"`
	Owner      string   `json:"owner"`
}

const maxBudgetRows = 100

// getBudgetStatus reports, for one month, each visible budget against what was
// actually spent (expense budgets) or received (income budgets) in its
// categories. Amounts follow the Budget tab: the budgeted figure is amount times
// the number of occurrences in the month, a subcategory counts toward its
// parent's budget, and money paid toward bills is left to get_bills.
func getBudgetStatus(ctx context.Context, conn *sql.DB, sc *viewScope, raw json.RawMessage) (interface{}, error) {
	var args struct {
		Month string `json:"month"`
	}
	if err := decodeArgs(raw, &args); err != nil {
		return nil, err
	}
	monthStart := time.Date(today().Year(), today().Month(), 1, 0, 0, 0, 0, time.UTC)
	if m := strings.TrimSpace(args.Month); m != "" {
		parsed, err := time.Parse("2006-01", m)
		if err != nil {
			return nil, badArg("month must look like 2026-01")
		}
		monthStart = parsed
	}
	monthEnd := monthStart.AddDate(0, 1, 0)

	// 1. Budgets this token may see.
	bq := &queryArgs{}
	rows, err := conn.QueryContext(ctx, `
		SELECT b.id::text, b.user_id::text, b.name, b.amount, b.type,
		       COALESCE(NULLIF(b.frequency, ''), 'monthly'), b.start_date, COALESCE(b.is_shared, false),
		       COALESCE(b.category_id::text, ''), COALESCE(c.name, '')
		FROM budgets b
		LEFT JOIN categories c ON b.category_id = c.id
		WHERE `+sc.sharedWhere(bq)+`
		ORDER BY b.type, b.name, b.id
		LIMIT `+fmt.Sprint(maxBudgetRows), bq.vals...)
	if err != nil {
		return nil, fmt.Errorf("query budgets: %w", err)
	}
	type budget struct {
		row     budgetRow
		id      string
		amount  float64
		start   *time.Time
		catIDs  map[string]bool
		catName map[string]string
	}
	var budgets []*budget
	ids := []string{}
	for rows.Next() {
		b := &budget{catIDs: map[string]bool{}, catName: map[string]string{}}
		var ownerID, catID, catName string
		var start sql.NullTime
		if err := rows.Scan(&b.id, &ownerID, &b.row.Name, &b.amount, &b.row.Type, &b.row.Frequency,
			&start, &b.row.Shared, &catID, &catName); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan budget: %w", err)
		}
		if start.Valid {
			b.start = &start.Time
		}
		if catID != "" {
			b.catIDs[catID] = true
			b.catName[catID] = catName
		}
		b.row.Owner = sc.owner(ownerID)
		b.row.ID = b.id
		budgets = append(budgets, b)
		ids = append(ids, b.id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := sc.header()
	out["month"] = monthStart.Format("2006-01")
	if len(sc.HiddenBudgets) > 0 {
		out["budgets_not_shared_by"] = sc.HiddenBudgets
	}
	if len(sc.HiddenTx) > 0 {
		out["transactions_not_shared_by"] = sc.HiddenTx
	}
	if len(budgets) == 0 {
		out["budgets"] = []budgetRow{}
		return out, nil
	}

	// 2. Extra categories attached to those budgets.
	catRows, err := conn.QueryContext(ctx, `
		SELECT bc.budget_id::text, c.id::text, c.name
		FROM budget_categories bc
		JOIN categories c ON c.id = bc.category_id
		WHERE bc.budget_id::text = ANY($1)`, pq.Array(ids))
	if err != nil {
		return nil, fmt.Errorf("query budget categories: %w", err)
	}
	byID := map[string]*budget{}
	for _, b := range budgets {
		byID[b.id] = b
	}
	for catRows.Next() {
		var budgetID, catID, catName string
		if err := catRows.Scan(&budgetID, &catID, &catName); err != nil {
			catRows.Close()
			return nil, fmt.Errorf("scan budget category: %w", err)
		}
		if b := byID[budgetID]; b != nil {
			b.catIDs[catID] = true
			b.catName[catID] = catName
		}
	}
	catRows.Close()
	if err := catRows.Err(); err != nil {
		return nil, err
	}

	// 3. Actual amounts per category in the month, from visible transactions.
	tq := &queryArgs{}
	filter := sc.txWhere(tq)
	filter += " AND t.type IN ('income', 'expense')"
	filter += " AND t.date >= " + tq.add(monthStart) + " AND t.date < " + tq.add(monthEnd)
	filter += " AND COALESCE(t.source, '') != 'bill'" +
		" AND t.id NOT IN (SELECT transaction_id FROM bill_payments WHERE transaction_id IS NOT NULL)"
	amtRows, err := conn.QueryContext(ctx, `
		SELECT x.type, x.category_id, x.parent_id, SUM(x.amount)
		FROM `+categorizedAmounts(filter)+`
		GROUP BY x.type, x.category_id, x.parent_id`, tq.vals...)
	if err != nil {
		return nil, fmt.Errorf("query budget actuals: %w", err)
	}
	type actual struct {
		txType, catID, parentID string
		sum                     float64
	}
	var actuals []actual
	totals := map[string]float64{}
	for amtRows.Next() {
		var a actual
		if err := amtRows.Scan(&a.txType, &a.catID, &a.parentID, &a.sum); err != nil {
			amtRows.Close()
			return nil, fmt.Errorf("scan budget actual: %w", err)
		}
		actuals = append(actuals, a)
		totals[a.txType] += a.sum
	}
	amtRows.Close()
	if err := amtRows.Err(); err != nil {
		return nil, err
	}

	list := make([]budgetRow, 0, len(budgets))
	var budgetedExpense, actualExpense, budgetedIncome, actualIncome float64
	for _, b := range budgets {
		occurrences := recurrence.OccurrencesInMonth(b.start, b.row.Frequency, monthStart, monthEnd)
		b.row.Budgeted = round2(b.amount * float64(occurrences))
		var sum float64
		for _, a := range actuals {
			if a.txType != b.row.Type {
				continue
			}
			if (a.catID != "" && b.catIDs[a.catID]) || (a.parentID != "" && b.catIDs[a.parentID]) {
				sum += a.sum
			}
		}
		b.row.Actual = round2(sum)
		b.row.Remaining = round2(b.row.Budgeted - b.row.Actual)
		if b.row.Budgeted > 0 {
			b.row.Percent = int(math.Round(b.row.Actual / b.row.Budgeted * 100))
		}
		for _, name := range b.catName {
			b.row.Categories = append(b.row.Categories, name)
		}
		sort.Strings(b.row.Categories)
		if b.row.Type == "income" {
			budgetedIncome += b.row.Budgeted
			actualIncome += b.row.Actual
		} else {
			budgetedExpense += b.row.Budgeted
			actualExpense += b.row.Actual
		}
		list = append(list, b.row)
	}

	out["budgets"] = list
	out["expense_budgets"] = map[string]float64{
		"budgeted": round2(budgetedExpense), "spent": round2(actualExpense), "remaining": round2(budgetedExpense - actualExpense),
	}
	out["income_budgets"] = map[string]float64{
		"budgeted": round2(budgetedIncome), "received": round2(actualIncome),
	}
	out["all_spending_in_month"] = round2(totals["expense"])
	out["all_income_in_month"] = round2(totals["income"])
	out["note"] = "actual is money spent (expense budgets) or received (income budgets) in the budget's categories this month. " +
		"Bill payments are not counted here; see get_bills. all_spending_in_month includes spending outside any budget."
	return out, nil
}
