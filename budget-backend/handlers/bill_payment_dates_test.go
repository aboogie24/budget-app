package handlers

import (
	"bytes"
	"database/sql/driver"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

// paidDates collects the paid_date argument of each bill_payments insert.
type paidDates struct{ seen []time.Time }

func (p *paidDates) Match(v driver.Value) bool {
	d, ok := v.(time.Time)
	if ok {
		p.seen = append(p.seen, d)
	}
	return ok
}

// A bill accepted from a suggestion records one payment per past period. Each
// must carry the date of its own transaction: stamped with today's date they
// all counted as this month's spending in the budget summary.
func TestAcceptBillSuggestion_BackfilledPaymentsKeepTheirOwnDates(t *testing.T) {
	userID := "11111111-1111-1111-1111-111111111111"
	october := time.Date(2026, 10, 3, 0, 0, 0, 0, time.UTC)
	november := time.Date(2026, 11, 3, 0, 0, 0, 0, time.UTC)
	dates := &paidDates{}

	withBillsMockDB(t, func(mock sqlmock.Sqlmock) {
		mock.ExpectQuery(`SELECT household_id FROM household_members`).
			WithArgs(userID).
			WillReturnRows(sqlmock.NewRows([]string{"household_id"}))
		mock.ExpectExec(`INSERT INTO bills`).
			WillReturnResult(sqlmock.NewResult(0, 1))
		mock.ExpectQuery(`SELECT id, date, amount FROM transactions`).
			WithArgs(userID, "example mortgage").
			WillReturnRows(sqlmock.NewRows([]string{"id", "date", "amount"}).
				AddRow("a0000000-0000-0000-0000-000000000001", october, 1200.00).
				AddRow("a0000000-0000-0000-0000-000000000002", november, 1200.00))
		for i := 0; i < 2; i++ {
			mock.ExpectExec(`INSERT INTO bill_payments`).
				WithArgs(sqlmock.AnyArg(), sqlmock.AnyArg(), userID, nil, 1200.00, dates,
					sqlmock.AnyArg(), sqlmock.AnyArg(), sqlmock.AnyArg()).
				WillReturnResult(sqlmock.NewResult(0, 1))
		}
	})

	body, _ := json.Marshal(map[string]any{
		"merchant_normalized": "example mortgage",
		"name":                "Example Mortgage",
		"amount_due":          1200.00,
		"due_day":             3,
		"frequency":           "monthly",
	})
	req := httptest.NewRequest(http.MethodPost, "/auth/bills/suggestions/accept", bytes.NewReader(body))
	rr := httptest.NewRecorder()

	AcceptBillSuggestion(rr, signedInAs(req, userID))

	if rr.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rr.Code, rr.Body.String())
	}
	var result map[string]any
	json.Unmarshal(rr.Body.Bytes(), &result)
	if result["backfilled"] != float64(2) {
		t.Fatalf("expected 2 payments backfilled, got %v", result["backfilled"])
	}
	sort.Slice(dates.seen, func(i, j int) bool { return dates.seen[i].Before(dates.seen[j]) })
	if len(dates.seen) != 2 || !dates.seen[0].Equal(october) || !dates.seen[1].Equal(november) {
		t.Fatalf("expected paid dates %v and %v, got %v", october, november, dates.seen)
	}
}

// A payment found in the bank feed is dated when the money left the account,
// not when the app noticed it.
func TestDetectBillPayments_PaymentTakesTheTransactionDate(t *testing.T) {
	userID := "11111111-1111-1111-1111-111111111111"
	billID := "b1111111-1111-1111-1111-111111111111"
	txID := "a0000000-0000-0000-0000-000000000001"
	paidOn := time.Now().UTC().AddDate(0, 0, -2).Truncate(24 * time.Hour)

	mockSQL, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer mockSQL.Close()

	mock.ExpectQuery(`FROM bills WHERE user_id`).
		WithArgs(userID).
		WillReturnRows(sqlmock.NewRows([]string{
			"id", "user_id", "household_id", "name", "amount_due", "due_day", "frequency", "category_id", "debt_account_id",
		}).AddRow(billID, userID, "", "Example Internet", 80.00, 1, "monthly", nil, nil))
	mock.ExpectQuery(`SELECT COUNT\(\*\) FROM bill_payments`).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))
	mock.ExpectQuery(`SELECT id, amount, date FROM transactions`).
		WillReturnRows(sqlmock.NewRows([]string{"id", "amount", "date"}).AddRow(txID, 80.00, paidOn))
	mock.ExpectExec(`INSERT INTO bill_payments`).
		WithArgs(sqlmock.AnyArg(), billID, userID, nil, 80.00, paidOn, txID, sqlmock.AnyArg(), sqlmock.AnyArg()).
		WillReturnResult(sqlmock.NewResult(0, 1))

	detected := detectBillPayments(mockSQL, userID)

	if len(detected) != 1 {
		t.Fatalf("expected 1 payment detected, got %d", len(detected))
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}
