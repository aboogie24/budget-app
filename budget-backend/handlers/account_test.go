package handlers

import (
	"bytes"
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/models"
	_ "github.com/lib/pq"
)

const accountTestUser = "11111111-1111-1111-1111-111111111111"

func accountRow(t *testing.T, password, provider string) *sqlmock.Rows {
	t.Helper()
	hash := ""
	if password != "" {
		u := models.User{Password: password}
		if err := u.HashPassword(); err != nil {
			t.Fatal(err)
		}
		hash = u.Password
	}
	return sqlmock.NewRows([]string{"id", "email", "full_name", "password", "auth_provider"}).
		AddRow(accountTestUser, "ada@example.com", "Ada", hash, provider)
}

func accountRequest(method, path, body string) *http.Request {
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	req.Header.Set("X-User-ID", accountTestUser)
	return asCaller(req)
}

func TestGetAccount_SaysHowTheUserSignsIn(t *testing.T) {
	withUsersMockDB(t, func(mock sqlmock.Sqlmock) {
		mock.ExpectQuery(`FROM users WHERE id = \$1`).WithArgs(accountTestUser).
			WillReturnRows(accountRow(t, "", "google"))
	})
	rr := httptest.NewRecorder()
	GetAccount(rr, accountRequest(http.MethodGet, "/account", ""))
	if rr.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rr.Code, rr.Body)
	}
	body := rr.Body.String()
	if !strings.Contains(body, `"auth_provider":"google"`) || !strings.Contains(body, `"has_password":false`) {
		t.Errorf("unexpected body: %s", body)
	}
	if strings.Contains(body, "password\":\"") {
		t.Errorf("the response must not carry a password field with a value: %s", body)
	}
}

func TestChangePassword(t *testing.T) {
	cases := []struct {
		name       string
		stored     string
		provider   string
		body       string
		wantStatus int
		wantUpdate bool
	}{
		{"wrong current password", "old-password-1", "", `{"current_password":"nope","new_password":"new-password-2"}`, http.StatusForbidden, false},
		{"too short", "old-password-1", "", `{"current_password":"old-password-1","new_password":"short"}`, http.StatusBadRequest, false},
		{"same as current", "old-password-1", "", `{"current_password":"old-password-1","new_password":"old-password-1"}`, http.StatusBadRequest, false},
		{"provider account has none", "", "apple", `{"current_password":"","new_password":"new-password-2"}`, http.StatusBadRequest, false},
		{"changed", "old-password-1", "", `{"current_password":"old-password-1","new_password":"new-password-2"}`, http.StatusOK, true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var mock sqlmock.Sqlmock
			withUsersMockDB(t, func(m sqlmock.Sqlmock) {
				mock = m
				m.ExpectQuery(`FROM users WHERE id = \$1`).WithArgs(accountTestUser).
					WillReturnRows(accountRow(t, tc.stored, tc.provider))
				if tc.wantUpdate {
					m.ExpectExec(`UPDATE users SET password = \$1 WHERE id = \$2`).
						WithArgs(sqlmock.AnyArg(), accountTestUser).
						WillReturnResult(sqlmock.NewResult(0, 1))
				}
			})
			rr := httptest.NewRecorder()
			ChangePassword(rr, accountRequest(http.MethodPost, "/account/password", tc.body))
			if rr.Code != tc.wantStatus {
				t.Fatalf("status %d, want %d: %s", rr.Code, tc.wantStatus, rr.Body)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Error(err)
			}
		})
	}
}

func TestUpdateAccount_EmailNeedsThePassword(t *testing.T) {
	var mock sqlmock.Sqlmock
	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		mock = m
		m.ExpectQuery(`FROM users WHERE id = \$1`).WithArgs(accountTestUser).
			WillReturnRows(accountRow(t, "old-password-1", ""))
	})
	rr := httptest.NewRecorder()
	UpdateAccount(rr, accountRequest(http.MethodPatch, "/account", `{"email":"new@example.com","current_password":"wrong"}`))
	if rr.Code != http.StatusForbidden {
		t.Fatalf("status %d, want 403: %s", rr.Code, rr.Body)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Error(err)
	}
}

func TestUpdateAccount_NameOnly(t *testing.T) {
	var mock sqlmock.Sqlmock
	withUsersMockDB(t, func(m sqlmock.Sqlmock) {
		mock = m
		m.ExpectQuery(`FROM users WHERE id = \$1`).WithArgs(accountTestUser).
			WillReturnRows(accountRow(t, "", "google"))
		m.ExpectExec(`UPDATE users SET full_name = \$1, email = \$2 WHERE id = \$3`).
			WithArgs("Ada Lovelace", "ada@example.com", accountTestUser).
			WillReturnResult(sqlmock.NewResult(0, 1))
	})
	rr := httptest.NewRecorder()
	UpdateAccount(rr, accountRequest(http.MethodPatch, "/account", `{"full_name":"  Ada Lovelace "}`))
	if rr.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rr.Code, rr.Body)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Error(err)
	}
}

func TestDeleteAccount_NeedsConfirmationAndPassword(t *testing.T) {
	cases := []struct {
		name       string
		body       string
		wantStatus int
	}{
		{"no confirmation", `{"password":"old-password-1"}`, http.StatusBadRequest},
		{"wrong password", `{"confirm":"DELETE","password":"nope"}`, http.StatusForbidden},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var mock sqlmock.Sqlmock
			withUsersMockDB(t, func(m sqlmock.Sqlmock) {
				mock = m
				m.ExpectQuery(`FROM users WHERE id = \$1`).WithArgs(accountTestUser).
					WillReturnRows(accountRow(t, "old-password-1", ""))
			})
			rr := httptest.NewRecorder()
			DeleteAccount(rr, accountRequest(http.MethodPost, "/account/delete", tc.body))
			if rr.Code != tc.wantStatus {
				t.Fatalf("status %d, want %d: %s", rr.Code, tc.wantStatus, rr.Body)
			}
			// Nothing but the account lookup may have run.
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Error(err)
			}
		})
	}
}

// TestDeleteUserData_Postgres runs the real deletion against a migrated database, because what
// it has to get right is the schema's foreign keys. Skipped unless ACCOUNT_TEST_DSN is set, e.g.
//
//	ACCOUNT_TEST_DSN="postgres://user:pass@127.0.0.1:5432/db?sslmode=disable" go test ./handlers/ -run DeleteUserData
func TestDeleteUserData_Postgres(t *testing.T) {
	dsn := os.Getenv("ACCOUNT_TEST_DSN")
	if dsn == "" {
		t.Skip("ACCOUNT_TEST_DSN not set")
	}
	pool, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ctx := context.Background()

	const (
		leaver   = "aaaaaaaa-0000-4000-8000-000000000001"
		partner  = "aaaaaaaa-0000-4000-8000-000000000002"
		home     = "aaaaaaaa-0000-4000-8000-0000000000aa"
		sharedC  = "aaaaaaaa-0000-4000-8000-0000000000c1"
		privateC = "aaaaaaaa-0000-4000-8000-0000000000c2"
		leaverB  = "aaaaaaaa-0000-4000-8000-0000000000b1"
		partnerB = "aaaaaaaa-0000-4000-8000-0000000000b2"
		leaverT  = "aaaaaaaa-0000-4000-8000-0000000000e1"
		partnerT = "aaaaaaaa-0000-4000-8000-0000000000e2"
	)
	mustExec := func(q string, args ...any) {
		t.Helper()
		if _, err := pool.ExecContext(ctx, q, args...); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	count := func(q string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRowContext(ctx, q, args...).Scan(&n); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		return n
	}
	cleanup := func() {
		for _, u := range []string{leaver, partner} {
			_ = deleteUserData(ctx, pool, u)
		}
		pool.ExecContext(ctx, `DELETE FROM households WHERE id = $1`, home)
	}
	cleanup()
	t.Cleanup(cleanup)

	mustExec(`INSERT INTO users (id, email, full_name) VALUES ($1, 'leaver@example.test', 'Leaver'), ($2, 'partner@example.test', 'Partner')`, leaver, partner)
	mustExec(`INSERT INTO households (id, name) VALUES ($1, 'Test home')`, home)
	mustExec(`INSERT INTO household_members (household_id, user_id) VALUES ($1, $2), ($1, $3)`, home, leaver, partner)
	mustExec(`INSERT INTO categories (id, name, user_id, household_id) VALUES ($1, 'Shared custom', $3, $4), ($2, 'Private custom', $3, NULL)`, sharedC, privateC, leaver, home)
	mustExec(`INSERT INTO budgets (id, amount, user_id, household_id, updated_by) VALUES ($1, 100, $3, $5, $3), ($2, 200, $4, $5, $3)`, leaverB, partnerB, leaver, partner, home)
	mustExec(`INSERT INTO transactions (id, type, amount, date, user_id, household_id, category_id) VALUES
		($1, 'expense', 10, NOW(), $3, $5, $6), ($2, 'expense', 20, NOW(), $4, $5, $6)`, leaverT, partnerT, leaver, partner, home, sharedC)
	mustExec(`INSERT INTO financial_plans (name, household_id, created_by) VALUES ('Test plan', $1, $2)`, home, leaver)
	mustExec(`INSERT INTO sharing_preferences (id, user_id) VALUES (gen_random_uuid(), $1)`, leaver)
	mustExec(`INSERT INTO liabilities (user_id, plaid_account_id, liability_type) VALUES ($1, 'acct-test', 'credit')`, leaver)

	if err := deleteUserData(ctx, pool, leaver); err != nil {
		t.Fatalf("deleting the first member: %v", err)
	}

	for what, got := range map[string]int{
		"leaver user row":             count(`SELECT COUNT(*) FROM users WHERE id = $1`, leaver),
		"leaver transactions":         count(`SELECT COUNT(*) FROM transactions WHERE id = $1`, leaverT),
		"leaver budgets":              count(`SELECT COUNT(*) FROM budgets WHERE id = $1`, leaverB),
		"leaver private category":     count(`SELECT COUNT(*) FROM categories WHERE id = $1`, privateC),
		"leaver sharing prefs":        count(`SELECT COUNT(*) FROM sharing_preferences WHERE user_id = $1`, leaver),
		"leaver liabilities":          count(`SELECT COUNT(*) FROM liabilities WHERE user_id = $1`, leaver),
		"leaver household membership": count(`SELECT COUNT(*) FROM household_members WHERE user_id = $1`, leaver),
	} {
		if got != 0 {
			t.Errorf("%s: %d left, want 0", what, got)
		}
	}
	for what, got := range map[string]int{
		"partner user row":                       count(`SELECT COUNT(*) FROM users WHERE id = $1`, partner),
		"household":                              count(`SELECT COUNT(*) FROM households WHERE id = $1`, home),
		"partner budget":                         count(`SELECT COUNT(*) FROM budgets WHERE id = $1 AND updated_by IS NULL`, partnerB),
		"partner transaction, still categorised": count(`SELECT COUNT(*) FROM transactions WHERE id = $1 AND category_id = $2`, partnerT, sharedC),
		"shared category handed to partner":      count(`SELECT COUNT(*) FROM categories WHERE id = $1 AND user_id = $2`, sharedC, partner),
		"household plan kept":                    count(`SELECT COUNT(*) FROM financial_plans WHERE household_id = $1 AND created_by IS NULL`, home),
	} {
		if got != 1 {
			t.Errorf("%s: %d, want 1", what, got)
		}
	}

	if err := deleteUserData(ctx, pool, partner); err != nil {
		t.Fatalf("deleting the last member: %v", err)
	}
	for what, got := range map[string]int{
		"partner user row": count(`SELECT COUNT(*) FROM users WHERE id = $1`, partner),
		"empty household":  count(`SELECT COUNT(*) FROM households WHERE id = $1`, home),
		"household plans":  count(`SELECT COUNT(*) FROM financial_plans WHERE household_id = $1`, home),
		"categories":       count(`SELECT COUNT(*) FROM categories WHERE id IN ($1, $2)`, sharedC, privateC),
	} {
		if got != 0 {
			t.Errorf("%s: %d left, want 0", what, got)
		}
	}
}
