package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/db"
	"github.com/gofrs/uuid"
	"github.com/gorilla/mux"
)

// Made-up ids for the per-household settings tests.
const (
	testHouseholdA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	testBudgetA    = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
)

// categoriesMock is withCategoriesMockDB that hands the mock back, so a test can check that
// every expected statement ran and nothing else did.
func categoriesMock(t *testing.T) sqlmock.Sqlmock {
	t.Helper()
	var m sqlmock.Sqlmock
	withCategoriesMockDB(t, func(mock sqlmock.Sqlmock) { m = mock })
	return m
}

func putCategory(t *testing.T, categoryID uuid.UUID, body map[string]interface{}) *httptest.ResponseRecorder {
	t.Helper()
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/categories/"+categoryID.String(), bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req = mux.SetURLVars(req, map[string]string{"id": categoryID.String()})
	rr := httptest.NewRecorder()
	UpdateCategory(rr, signedInAs(req, testCategoryOwner))
	return rr
}

func expectSystemCategory(mock sqlmock.Sqlmock, categoryID uuid.UUID) {
	mock.ExpectQuery(`SELECT user_id::text FROM categories WHERE id`).
		WithArgs(categoryID).
		WillReturnRows(sqlmock.NewRows([]string{"user_id"}).AddRow(nil))
}

func expectSystemCategoryReadBack(mock sqlmock.Sqlmock, categoryID uuid.UUID) {
	mock.ExpectQuery(`SELECT name, color, type FROM categories WHERE id`).
		WithArgs(categoryID).
		WillReturnRows(sqlmock.NewRows([]string{"name", "color", "type"}).AddRow("Groceries", "#34C759", "expense"))
}

// A limit and rollover set on a built-in category go to the caller's household's own row. The
// shared category row is never written, and the rename in the same request is ignored.
func TestUpdateCategory_SystemCategoryStoresLimitForCallersHousehold(t *testing.T) {
	categoryID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	expectSystemCategory(mock, categoryID)
	mock.ExpectQuery(`SELECT household_id FROM household_members`).
		WithArgs(testCategoryOwner).
		WillReturnRows(sqlmock.NewRows([]string{"household_id"}).AddRow(testHouseholdA))
	mock.ExpectExec(`INSERT INTO household_category_settings`).
		WithArgs(testHouseholdA, categoryID, 250.0, true).
		WillReturnResult(sqlmock.NewResult(0, 1))
	expectSystemCategoryReadBack(mock, categoryID)

	rr := putCategory(t, categoryID, map[string]interface{}{
		"name":             "Renamed For Everyone",
		"color":            "#000000",
		"limit_amount":     250,
		"rollover_enabled": true,
	})

	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	var got map[string]interface{}
	if err := json.Unmarshal(rr.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if got["name"] != "Groceries" || got["color"] != "#34C759" {
		t.Errorf("a built-in category keeps its name and colour, got name=%v color=%v", got["name"], got["color"])
	}
	if got["limit_amount"] != 250.0 || got["rollover_enabled"] != true {
		t.Errorf("reply should carry the saved limit and rollover, got %v", got)
	}
	// Any UPDATE of the shared categories row would have been an unexpected statement.
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// Linking a built-in category to a budget removes only the caller's own earlier link.
func TestUpdateCategory_SystemCategoryLinksWithinCallersBudgets(t *testing.T) {
	categoryID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	expectSystemCategory(mock, categoryID)
	mock.ExpectQuery(`SELECT EXISTS\(SELECT 1 FROM budgets b WHERE b.id = \$1 AND \(b.user_id = \$2 OR b.household_id IN`).
		WithArgs(testBudgetA, testCategoryOwner).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))
	expectSystemCategoryReadBack(mock, categoryID)
	mock.ExpectExec(`DELETE FROM budget_categories bc\s+USING budgets b\s+WHERE b.id = bc.budget_id AND bc.category_id = \$1 AND \(b.user_id = \$2`).
		WithArgs(categoryID, testCategoryOwner).
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(`INSERT INTO budget_categories .*\s+VALUES .*\s+ON CONFLICT \(budget_id, category_id\) DO NOTHING`).
		WithArgs(testBudgetA, categoryID).
		WillReturnResult(sqlmock.NewResult(0, 1))

	rr := putCategory(t, categoryID, map[string]interface{}{"name": "Groceries", "budget_id": testBudgetA})

	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// "budget_id": null unlinks from the caller's budgets and leaves every other household's link.
func TestUpdateCategory_SystemCategoryUnlinkIsScopedToCaller(t *testing.T) {
	categoryID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	expectSystemCategory(mock, categoryID)
	expectSystemCategoryReadBack(mock, categoryID)
	mock.ExpectExec(`DELETE FROM budget_categories bc\s+USING budgets b`).
		WithArgs(categoryID, testCategoryOwner).
		WillReturnResult(sqlmock.NewResult(0, 1))

	rr := putCategory(t, categoryID, map[string]interface{}{"name": "Groceries", "budget_id": nil})

	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// A category cannot be linked to a budget the caller does not own or share.
func TestUpdateCategory_RefusesAnotherHouseholdsBudget(t *testing.T) {
	categoryID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	expectSystemCategory(mock, categoryID)
	mock.ExpectQuery(`SELECT EXISTS\(SELECT 1 FROM budgets b`).
		WithArgs(testBudgetA, testCategoryOwner).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(false))

	rr := putCategory(t, categoryID, map[string]interface{}{"name": "Groceries", "limit_amount": 90, "budget_id": testBudgetA})

	if rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d: %s", rr.Code, rr.Body.String())
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("nothing should be written after the refusal: %v", err)
	}
}

// A category the user owns still keeps its name, limit and rollover on its own row.
func TestUpdateCategory_OwnedCategoryStillWritesItsOwnRow(t *testing.T) {
	categoryID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	mock.ExpectQuery(`SELECT user_id::text FROM categories WHERE id`).
		WithArgs(categoryID).
		WillReturnRows(sqlmock.NewRows([]string{"user_id"}).AddRow(testCategoryOwner))
	mock.ExpectExec(`UPDATE categories\s+SET name = \$1, color = \$2, limit_amount`).
		WithArgs("Dog Treats", "#00FF00", 120.0, false, nil, nil, categoryID).
		WillReturnResult(sqlmock.NewResult(0, 1))

	rr := putCategory(t, categoryID, map[string]interface{}{
		"name": "Dog Treats", "color": "#00FF00", "limit_amount": 120, "rollover_enabled": false,
	})

	if rr.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rr.Code, rr.Body.String())
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// The list reads a built-in category's limit through the caller's household and only shows a
// budget link that belongs to the caller.
func TestGetCategoriesForUser_BuiltInCategoryUsesHouseholdSettings(t *testing.T) {
	catID := uuid.Must(uuid.NewV4())
	mock := categoriesMock(t)

	mock.ExpectQuery(`SELECT household_id FROM household_members`).
		WithArgs(testCategoryOwner).
		WillReturnRows(sqlmock.NewRows([]string{"household_id"}).AddRow(testHouseholdA))
	mock.ExpectQuery(`CASE WHEN c.user_id IS NULL THEN COALESCE\(hcs.limit_amount, 0\) ELSE c.limit_amount END(?s).*`+
		`b.user_id = NULLIF\(\$1, ''\)::uuid OR b.household_id = NULLIF\(\$2, ''\)::uuid(?s).*`+
		`LEFT JOIN household_category_settings hcs\s+ON hcs.category_id = c.id AND hcs.household_id = NULLIF\(\$2, ''\)::uuid`).
		WithArgs(testCategoryOwner, testHouseholdA).
		WillReturnRows(sqlmock.NewRows([]string{
			"id", "name", "user_id", "type", "color", "household_id", "budget_id", "limit_amount", "rollover_enabled",
			"parent_id", "icon", "sort_order",
		}).AddRow(catID.String(), "Groceries", nil, "expense", "#34C759", nil, testBudgetA, 250.0, true, nil, nil, 0))

	got, err := GetCategoriesForUser(testCategoryOwner)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 1 || got[0].LimitAmount == nil || *got[0].LimitAmount != 250.0 ||
		got[0].RolloverEnabled == nil || !*got[0].RolloverEnabled {
		t.Fatalf("expected the household's limit 250 with rollover on, got %+v", got)
	}
	if got[0].BudgetID == nil || got[0].BudgetID.String() != testBudgetA {
		t.Errorf("expected the caller's budget link, got %v", got[0].BudgetID)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// Creating or updating a budget for a category replaces only the caller's own link to it.
func TestLinkCategoryToBudget_LeavesOtherHouseholdsLinks(t *testing.T) {
	mockSQL, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	cleanup := db.OverridePool(mockSQL)
	defer func() { cleanup(); mockSQL.Close() }()

	categoryID := "00000000-0000-0000-0000-000000000004"
	mock.ExpectExec(`DELETE FROM budget_categories bc\s+USING budgets b\s+WHERE b.id = bc.budget_id AND bc.category_id = \$1 AND \(b.user_id = \$2 OR b.household_id IN`).
		WithArgs(categoryID, testCategoryOwner).
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(`ON CONFLICT \(budget_id, category_id\) DO NOTHING`).
		WithArgs(testBudgetA, categoryID).
		WillReturnResult(sqlmock.NewResult(0, 1))

	linkCategoryToBudget(mockSQL, categoryID, testBudgetA, testCategoryOwner)

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// The daily budget alert only looks at budgets whose alert is switched on, and adds up each one's
// spending with the shared rule: the budget owner's or household's expenses only (a built-in
// category is shared by every household), matched by tag, category or, for a starter budget, name.
func TestRunBudgetAlerts_UsesEnabledAlertsAndTheSharedSpendingRule(t *testing.T) {
	mock := categoriesMock(t)

	mock.ExpectQuery(`JOIN spending_alerts sa ON sa.budget_id = b.id AND sa.is_enabled = true`).
		WillReturnRows(sqlmock.NewRows([]string{"id", "household_id", "name", "amount", "threshold"}).
			AddRow(testBudgetA, testHouseholdA, "Food", 400.0, 80))
	mock.ExpectQuery(`AND \(t.user_id = b.user_id\s+OR \(b.household_id IS NOT NULL AND t.household_id = b.household_id\)\)(?s).*`+
		`LOWER\(TRIM\(b.name\)\) IN \(LOWER\(TRIM\(c.name\)\), LOWER\(TRIM\(p.name\)\)\)`).
		WithArgs(testBudgetA, sqlmock.AnyArg(), sqlmock.AnyArg()).
		WillReturnRows(sqlmock.NewRows([]string{"spent"}).AddRow(100.0))

	RunBudgetAlerts()

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}

// The budget summary's per-category transaction counts are kept to the caller and their household.
func TestSummaryCountScope_NamesCallerAndHousehold(t *testing.T) {
	want := `(user_id::text = $4 OR ($5 <> '' AND household_id::text = $5))`
	if summaryCountScope != want {
		t.Errorf("summaryCountScope = %q, want %q", summaryCountScope, want)
	}
}
