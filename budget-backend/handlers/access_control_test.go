package handlers

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/auth"
	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// Two unrelated users. Neither is in a household, so nothing is shared between them.
const (
	acUserA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	acUserB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
)

// acRouter mounts the handlers under test behind RequireAuth, at the paths routes.go uses.
func acRouter() *mux.Router {
	r := mux.NewRouter()
	a := r.PathPrefix("/auth").Subrouter()
	a.Use(middleware.RequireAuth)
	a.HandleFunc("/plaid/balances", GetAccountBalances).Methods("GET")
	a.HandleFunc("/transactions", GetTransactions).Methods("GET")
	a.HandleFunc("/transactions", CreateTransaction).Methods("POST")
	a.HandleFunc("/budgets/user/{user_id}/summary", GetBudgetSummary).Methods("GET")
	a.HandleFunc("/budgets/user/{user_id}", GetBudgetsByUser).Methods("GET")
	a.HandleFunc("/budgets/{id}", GetBudgetByID).Methods("GET")
	a.HandleFunc("/push-token", RegisterPushToken).Methods("POST")
	a.HandleFunc("/linked-accounts", DeleteLinkedAccount).Methods("DELETE")
	return r
}

func acBearer(t *testing.T, uid string) string {
	t.Helper()
	t.Setenv("JWT_SECRET", "test-secret-for-access-control-tests")
	token, err := auth.GenerateToken(uid)
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}
	return "Bearer " + token
}

// acMockDB swaps in a sqlmock pool. A query the test did not expect makes sqlmock return an
// error, and the test ends by checking every expected query ran, so "no expectations" means
// "the handler must not touch the database".
func acMockDB(t *testing.T) sqlmock.Sqlmock {
	t.Helper()
	mockSQL, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock: %v", err)
	}
	cleanup := db.OverridePool(mockSQL)
	t.Cleanup(func() {
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Errorf("database expectations: %v", err)
		}
		cleanup()
		mockSQL.Close()
	})
	return mock
}

// User B, properly signed in, asks for user A's data by naming A's id. Every route must refuse
// with 403 and must not run a single query.
func TestAccessControl_UserBCannotReadUserA(t *testing.T) {
	cases := []struct {
		name, method, target, contentType, body string
	}{
		{"balances, query user_id", "GET", "/auth/plaid/balances?user_id=" + acUserA, "", ""},
		{"transactions, query user_id", "GET", "/auth/transactions?user_id=" + acUserA, "", ""},
		{"budget summary, path user_id", "GET", "/auth/budgets/user/" + acUserA + "/summary", "", ""},
		{"budgets, path user_id", "GET", "/auth/budgets/user/" + acUserA, "", ""},
		{"create transaction, json body", "POST", "/auth/transactions", "application/json",
			`{"user_id":"` + acUserA + `","amount":5,"type":"expense","date":"2026-01-01T00:00:00Z"}`},
		// The same body labelled as something other than JSON: handlers decode it regardless.
		{"create transaction, body labelled text/plain", "POST", "/auth/transactions", "text/plain",
			`{"user_id":"` + acUserA + `","amount":5,"type":"expense","date":"2026-01-01T00:00:00Z"}`},
		{"register push token for A, no content type", "POST", "/auth/push-token", "",
			`{"user_id":"` + acUserA + `","token":"ExponentPushToken[test]"}`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			acMockDB(t) // no queries expected
			req := httptest.NewRequest(c.method, c.target, strings.NewReader(c.body))
			req.Header.Set("Authorization", acBearer(t, acUserB))
			// A client-set X-User-ID must not matter either.
			req.Header.Set("X-User-ID", acUserA)
			if c.contentType != "" {
				req.Header.Set("Content-Type", c.contentType)
			}
			rec := httptest.NewRecorder()
			acRouter().ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 403; body: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

// The handlers refuse by themselves too, without relying on RequireAuth having screened the
// request: called directly as signed-in user B with A's id, each answers 403 and queries nothing.
func TestAccessControl_HandlersRefuseAnotherUsersIDByThemselves(t *testing.T) {
	get := func(target string) *http.Request { return httptest.NewRequest("GET", target, nil) }
	post := func(target, body string) *http.Request {
		return httptest.NewRequest("POST", target, strings.NewReader(body))
	}
	withPathUser := func(r *http.Request) *http.Request {
		return mux.SetURLVars(r, map[string]string{"user_id": acUserA})
	}
	cases := []struct {
		name    string
		handler http.HandlerFunc
		req     *http.Request
	}{
		{"balances", GetAccountBalances, get("/auth/plaid/balances?user_id=" + acUserA)},
		{"transactions", GetTransactions, get("/auth/transactions?user_id=" + acUserA)},
		{"budget summary", GetBudgetSummary, withPathUser(get("/auth/budgets/user/" + acUserA + "/summary"))},
		{"budgets", GetBudgetsByUser, withPathUser(get("/auth/budgets/user/" + acUserA))},
		{"investments", GetInvestmentHoldings, get("/auth/plaid/investments?user_id=" + acUserA)},
		{"liabilities", GetLiabilities, get("/auth/plaid/liabilities?user_id=" + acUserA)},
		{"linked accounts", ListLinkedAccounts, get("/auth/linked-accounts?user_id=" + acUserA)},
		{"insights", GetSpendingInsights, get("/auth/insights?user_id=" + acUserA)},
		{"bills", ListBills, get("/auth/bills?user_id=" + acUserA)},
		{"debts", ListDebts, get("/auth/debts?user_id=" + acUserA)},
		{"current user", GetCurrentUser, get("/auth/users/me?user_id=" + acUserA)},
		{"create transaction", CreateTransaction, post("/auth/transactions",
			`{"user_id":"`+acUserA+`","amount":5,"type":"expense","date":"2026-01-01T00:00:00Z"}`)},
		{"create budget", CreateBudget, post("/auth/budgets",
			`{"user_id":"`+acUserA+`","name":"Rent","amount":100,"type":"expense"}`)},
		{"register push token", RegisterPushToken, post("/auth/push-token",
			`{"user_id":"`+acUserA+`","token":"ExponentPushToken[test]"}`)},
		{"complete onboarding", CompleteOnboarding, post("/auth/onboarding/complete",
			`{"user_id":"`+acUserA+`","monthly_budget_goal":100}`)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			acMockDB(t) // no queries expected
			rec := httptest.NewRecorder()
			c.handler(rec, signedInAs(c.req, acUserB))
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 403; body: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

// A header is not a sign-in: with X-User-ID set by the caller and nothing else, handlers that
// used to read that header answer 401.
func TestAccessControl_XUserIDHeaderAloneIsNotASignIn(t *testing.T) {
	handlers := map[string]http.HandlerFunc{
		"attention":             GetAttention,
		"linked account status": GetLinkedAccountStatus,
		"sync all banks":        SyncAllBankAccounts,
		"recategorize":          RecategorizeTransactions,
	}
	for name, h := range handlers {
		t.Run(name, func(t *testing.T) {
			acMockDB(t) // no queries expected
			req := httptest.NewRequest("POST", "/auth/x", nil)
			req.Header.Set("X-User-ID", acUserA)
			rec := httptest.NewRecorder()
			h(rec, req)
			if rec.Code != http.StatusUnauthorized {
				t.Fatalf("status = %d, want 401; body: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

var acBalanceCols = []string{
	"id", "user_id", "household_id", "linked_account_id", "plaid_account_id",
	"name", "official_name", "type", "subtype", "current_balance", "available_balance",
	"iso_currency_code", "institution_name", "mask", "created_at", "updated_at",
}

// The normal request still works: B reads B's own balances, whether the client sends its own
// user_id (as the apps do) or leaves it out. Either way the query is for B.
func TestAccessControl_OwnBalancesStillWork(t *testing.T) {
	for _, target := range []string{
		"/auth/plaid/balances?user_id=" + acUserB,
		"/auth/plaid/balances",
	} {
		t.Run(target, func(t *testing.T) {
			mock := acMockDB(t)
			now := time.Now()
			mock.ExpectQuery(`FROM account_balances WHERE user_id = \$1`).
				WithArgs(acUserB).
				WillReturnRows(sqlmock.NewRows(acBalanceCols).AddRow(
					"bal-1", acUserB, nil, "la-1", "acct-1",
					"Checking", nil, "depository", nil, 1250.50, nil,
					"USD", "Test Bank", nil, now, now))

			req := httptest.NewRequest("GET", target, nil)
			req.Header.Set("Authorization", acBearer(t, acUserB))
			rec := httptest.NewRecorder()
			acRouter().ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
			}
			var got []map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatalf("decode: %v", err)
			}
			if len(got) != 1 || got[0]["user_id"] != acUserB {
				t.Fatalf("got %v, want B's one balance", got)
			}
		})
	}
}

func TestAccessControl_OwnTransactionsStillWork(t *testing.T) {
	mock := acMockDB(t)
	mock.ExpectQuery(`SELECT household_id FROM household_members`).
		WithArgs(acUserB).
		WillReturnError(sql.ErrNoRows)
	mock.ExpectQuery(`FROM transactions t`).
		WithArgs(acUserB).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))

	req := httptest.NewRequest("GET", "/auth/transactions?user_id="+acUserB, nil)
	req.Header.Set("Authorization", acBearer(t, acUserB))
	rec := httptest.NewRecorder()
	acRouter().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
	}
	if strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Fatalf("body = %s, want an empty list", rec.Body.String())
	}
}

func TestAccessControl_OwnBudgetSummaryStillWorks(t *testing.T) {
	mock := acMockDB(t)
	mock.ExpectQuery(`SELECT household_id FROM household_members`).
		WithArgs(acUserB).
		WillReturnError(sql.ErrNoRows)
	mock.ExpectQuery(`FROM budgets b`).
		WithArgs(acUserB).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery(`budget_categories`).
		WillReturnRows(sqlmock.NewRows([]string{"budget_id"}))
	mock.ExpectQuery(`FROM transactions t`).
		WithArgs(sqlmock.AnyArg(), sqlmock.AnyArg(), acUserB).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery(`FROM transactions t`).
		WithArgs(sqlmock.AnyArg(), sqlmock.AnyArg(), acUserB).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))
	mock.ExpectQuery(`FROM bills b`).
		WithArgs(acUserB).
		WillReturnRows(sqlmock.NewRows([]string{"id"}))

	req := httptest.NewRequest("GET", "/auth/budgets/user/"+acUserB+"/summary?month=1&year=2026", nil)
	req.Header.Set("Authorization", acBearer(t, acUserB))
	rec := httptest.NewRecorder()
	acRouter().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
	}
}

// Routes that name only an object id check that the object is the caller's (or their
// household's). B knows the id of A's budget and of A's bank link; neither may be read or removed.
func TestAccessControl_ObjectIDsBelongingToUserA(t *testing.T) {
	const objectID = "cccccccc-cccc-cccc-cccc-cccccccccccc"
	cases := []struct {
		name, method, target, table string
	}{
		{"read A's budget by id", "GET", "/auth/budgets/" + objectID, "budgets"},
		{"unlink A's bank", "DELETE", "/auth/linked-accounts?id=" + objectID, "linked_accounts"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			mock := acMockDB(t)
			// The ownership lookup is the only query: the row is A's and has no household.
			mock.ExpectQuery(`SELECT user_id, household_id FROM ` + c.table + ` WHERE id`).
				WithArgs(objectID).
				WillReturnRows(sqlmock.NewRows([]string{"user_id", "household_id"}).AddRow(acUserA, nil))

			req := httptest.NewRequest(c.method, c.target, nil)
			req.Header.Set("Authorization", acBearer(t, acUserB))
			rec := httptest.NewRecorder()
			acRouter().ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 403; body: %s", rec.Code, rec.Body.String())
			}
		})
	}
}

// actingUser itself: the signed-in user is the answer, whatever else the request says.
func TestActingUser(t *testing.T) {
	cases := []struct {
		name       string
		signedIn   string
		target     string
		pathUser   string
		bodyClaims []string
		wantCode   int
		wantUser   string
	}{
		{"not signed in", "", "/x?user_id=" + acUserA, "", nil, http.StatusUnauthorized, ""},
		{"no user_id named", acUserB, "/x", "", nil, http.StatusOK, acUserB},
		{"own id in query", acUserB, "/x?user_id=" + acUserB, "", nil, http.StatusOK, acUserB},
		{"own id everywhere", acUserB, "/x?user_id=" + acUserB, acUserB, []string{acUserB, ""}, http.StatusOK, acUserB},
		{"other id in query", acUserB, "/x?user_id=" + acUserA, "", nil, http.StatusForbidden, ""},
		{"other id in a repeated query value", acUserB, "/x?user_id=" + acUserB + "&user_id=" + acUserA, "", nil, http.StatusForbidden, ""},
		{"other id in path", acUserB, "/x", acUserA, nil, http.StatusForbidden, ""},
		{"other id in body", acUserB, "/x", "", []string{acUserA}, http.StatusForbidden, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			req := httptest.NewRequest("GET", c.target, nil)
			// A caller-set header never counts.
			req.Header.Set("X-User-ID", acUserA)
			if c.pathUser != "" {
				req = mux.SetURLVars(req, map[string]string{"user_id": c.pathUser})
			}
			if c.signedIn != "" {
				req = signedInAs(req, c.signedIn)
			}
			rec := httptest.NewRecorder()
			got, ok := actingUser(rec, req, c.bodyClaims...)
			if rec.Code != c.wantCode || got != c.wantUser || ok != (c.wantCode == http.StatusOK) {
				t.Fatalf("actingUser = (%q, %v) with status %d; want (%q, status %d)", got, ok, rec.Code, c.wantUser, c.wantCode)
			}
		})
	}
}
