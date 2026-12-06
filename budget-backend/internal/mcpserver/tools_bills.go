package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"time"

	"github.com/lib/pq"
)

type billRow struct {
	Name      string  `json:"name"`
	Amount    float64 `json:"amount"`
	Frequency string  `json:"frequency"`
	NextDue   string  `json:"next_due"`
	DaysUntil int     `json:"days_until_due"`
	Status    string  `json:"status"` // paid (this period), unpaid, overdue
	Autopay   bool    `json:"autopay"`
	Payee     string  `json:"payee,omitempty"`
	Category  string  `json:"category,omitempty"`
	Shared    bool    `json:"shared"`
	Owner     string  `json:"owner"`
}

const maxBillRows = 150

func lastDayOfMonth(y int, m time.Month) int {
	return time.Date(y, m+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

func monthlyDue(y int, m time.Month, dueDay int) time.Time {
	if last := lastDayOfMonth(y, m); dueDay > last {
		dueDay = last
	}
	return time.Date(y, m, dueDay, 0, 0, 0, 0, time.UTC)
}

// billPeriod returns the start of the bill's current billing period (the key
// bill_payments rows are stored under), the due date inside it, and the due
// date of the period after it. It follows computeBillingPeriod and
// isDueDatePassed in handlers/bills.go, so paid/unpaid/overdue match the app.
func billPeriod(dueDay int, frequency string, day time.Time) (periodStart, due, nextDue time.Time) {
	y, m, _ := day.Date()
	switch frequency {
	case "weekly":
		weekday := int(day.Weekday())
		if weekday == 0 {
			weekday = 7
		}
		periodStart = day.AddDate(0, 0, -(weekday - 1))
		if dueDay > 7 {
			dueDay = 7
		}
		due = periodStart.AddDate(0, 0, dueDay-1)
		return periodStart, due, due.AddDate(0, 0, 7)
	case "biweekly":
		periodStart = time.Date(y, m, dueDay, 0, 0, 0, 0, time.UTC)
		if day.Before(periodStart) {
			periodStart = periodStart.AddDate(0, 0, -14)
		}
		due = periodStart.AddDate(0, 0, dueDay-1)
		return periodStart, due, due.AddDate(0, 0, 14)
	default: // monthly, quarterly, yearly, 1st-15th: the period is the calendar month
		periodStart = time.Date(y, m, 1, 0, 0, 0, 0, time.UTC)
		due = monthlyDue(y, m, dueDay)
		if frequency == "1st-15th" && day.Day() > 15 {
			due = monthlyDue(y, m, 15+dueDay)
		}
		next := periodStart.AddDate(0, 1, 0)
		return periodStart, due, monthlyDue(next.Year(), next.Month(), dueDay)
	}
}

func getBills(ctx context.Context, conn *sql.DB, sc *viewScope, raw json.RawMessage) (interface{}, error) {
	var args struct {
		DaysAhead *int `json:"days_ahead"`
	}
	if err := decodeArgs(raw, &args); err != nil {
		return nil, err
	}
	daysAhead := 30
	if args.DaysAhead != nil {
		daysAhead = *args.DaysAhead
	}
	if daysAhead < 1 || daysAhead > 366 {
		return nil, badArg("days_ahead must be between 1 and 366")
	}

	q := &queryArgs{}
	rows, err := conn.QueryContext(ctx, `
		SELECT b.id::text, b.user_id::text, b.name, b.amount_due, b.due_day,
		       COALESCE(NULLIF(b.frequency, ''), 'monthly'), COALESCE(b.payee, ''),
		       COALESCE(b.is_autopay, false), COALESCE(b.is_shared, false), COALESCE(c.name, '')
		FROM bills b
		LEFT JOIN categories c ON b.category_id = c.id
		WHERE `+sc.sharedWhere(q)+`
		ORDER BY b.due_day, b.name, b.id
		LIMIT `+fmt.Sprint(maxBillRows), q.vals...)
	if err != nil {
		return nil, fmt.Errorf("query bills: %w", err)
	}
	type bill struct {
		row     billRow
		id      string
		dueDay  int
		isoDate time.Time
	}
	var bills []*bill
	ids := []string{}
	for rows.Next() {
		b := &bill{}
		var ownerID string
		if err := rows.Scan(&b.id, &ownerID, &b.row.Name, &b.row.Amount, &b.dueDay, &b.row.Frequency,
			&b.row.Payee, &b.row.Autopay, &b.row.Shared, &b.row.Category); err != nil {
			rows.Close()
			return nil, fmt.Errorf("scan bill: %w", err)
		}
		b.row.Amount = round2(b.row.Amount)
		b.row.Owner = sc.owner(ownerID)
		bills = append(bills, b)
		ids = append(ids, b.id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Which billing periods already have a payment, for all bills in one query.
	day := today()
	paid := map[string]bool{}
	if len(ids) > 0 {
		payRows, err := conn.QueryContext(ctx, `
			SELECT bill_id::text, period_start::text
			FROM bill_payments
			WHERE bill_id::text = ANY($1) AND period_end >= $2`, pq.Array(ids), day.AddDate(0, 0, -45))
		if err != nil {
			return nil, fmt.Errorf("query bill payments: %w", err)
		}
		for payRows.Next() {
			var billID, periodStart string
			if err := payRows.Scan(&billID, &periodStart); err != nil {
				payRows.Close()
				return nil, fmt.Errorf("scan bill payment: %w", err)
			}
			if len(periodStart) >= 10 {
				paid[billID+"|"+periodStart[:10]] = true
			}
		}
		payRows.Close()
		if err := payRows.Err(); err != nil {
			return nil, err
		}
	}

	horizon := day.AddDate(0, 0, daysAhead)
	list := []billRow{}
	var dueTotal, overdueTotal float64
	for _, b := range bills {
		periodStart, due, nextDue := billPeriod(b.dueDay, b.row.Frequency, day)
		switch {
		case paid[b.id+"|"+periodStart.Format(dateLayout)]:
			b.row.Status = "paid"
			b.isoDate = nextDue // this period is settled; the next one is what is upcoming
		case day.After(due):
			b.row.Status = "overdue"
			b.isoDate = due
		default:
			b.row.Status = "unpaid"
			b.isoDate = due
		}
		if b.isoDate.After(horizon) {
			continue
		}
		b.row.NextDue = b.isoDate.Format(dateLayout)
		b.row.DaysUntil = int(b.isoDate.Sub(day).Hours() / 24)
		if b.row.Status == "overdue" {
			overdueTotal += b.row.Amount
		}
		dueTotal += b.row.Amount
		list = append(list, b.row)
	}
	sort.SliceStable(list, func(i, j int) bool { return list[i].NextDue < list[j].NextDue })

	out := sc.header()
	out["today"] = day.Format(dateLayout)
	out["through"] = horizon.Format(dateLayout)
	out["bills"] = list
	out["total_due"] = round2(dueTotal)
	out["total_overdue"] = round2(overdueTotal)
	out["note"] = "status is for the bill's current billing period; a bill already paid this period is listed with its next due date. " +
		"Quarterly and yearly bills store no anchor month, so their due date assumes the current month."
	if len(sc.HiddenBudgets) > 0 {
		out["not_shared_by"] = sc.HiddenBudgets
	}
	return out, nil
}
