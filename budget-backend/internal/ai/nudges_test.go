package ai

import (
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"

	"github.com/aboogie/budget-backend/models"
)

// ─── checkSpendingAlert Tests ────────────────────────────────

func TestCheckSpendingAlert_TriggersWhenOverThreshold(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 31, 12, 0, 0, 0, time.UTC)

	// Average weekly expenses query — returns $200/week average
	mock.ExpectQuery(`FROM transactions`).
		WithArgs(userID, now.AddDate(0, 0, -63).Format("2006-01-02"), now.AddDate(0, 0, -7).Format("2006-01-02")).
		WillReturnRows(sqlmock.NewRows([]string{"avg"}).AddRow(200.0))

	// Recent 7 days expenses — $300 (150% of avg, exceeds 1.3x threshold)
	mock.ExpectQuery(`FROM transactions`).
		WithArgs(userID, now.AddDate(0, 0, -7).Format("2006-01-02")).
		WillReturnRows(sqlmock.NewRows([]string{"sum"}).AddRow(300.0))

	nudges := checkSpendingAlert(db, userID, nil, now)

	if len(nudges) != 1 {
		t.Fatalf("expected 1 nudge, got %d", len(nudges))
	}
	if nudges[0].NudgeType != "spending_alert" {
		t.Fatalf("expected nudge_type=spending_alert, got %s", nudges[0].NudgeType)
	}
	if nudges[0].Priority != 3 {
		t.Fatalf("expected priority=3, got %d", nudges[0].Priority)
	}
}

func TestCheckSpendingAlert_NoTriggerWhenUnder(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 31, 12, 0, 0, 0, time.UTC)

	// Average weekly $200
	mock.ExpectQuery(`FROM transactions`).
		WillReturnRows(sqlmock.NewRows([]string{"avg"}).AddRow(200.0))

	// Recent spend $200 (exactly average, under 1.3x)
	mock.ExpectQuery(`FROM transactions`).
		WillReturnRows(sqlmock.NewRows([]string{"sum"}).AddRow(200.0))

	nudges := checkSpendingAlert(db, userID, nil, now)

	if len(nudges) != 0 {
		t.Fatalf("expected 0 nudges, got %d", len(nudges))
	}
}

func TestCheckSpendingAlert_NoHistoricalData(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 31, 12, 0, 0, 0, time.UTC)

	// Average weekly returns 0
	mock.ExpectQuery(`FROM transactions`).
		WillReturnRows(sqlmock.NewRows([]string{"avg"}).AddRow(0.0))

	nudges := checkSpendingAlert(db, userID, nil, now)

	if len(nudges) != 0 {
		t.Fatalf("expected 0 nudges when no historical data, got %d", len(nudges))
	}
}

// ─── checkNoBudget Tests ─────────────────────────────────────

func TestCheckNoBudget_NudgesWhenZeroBudgets(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"

	mock.ExpectQuery(`SELECT COUNT`).
		WithArgs(userID).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))

	nudges := checkNoBudget(db, userID, nil)

	if len(nudges) != 1 {
		t.Fatalf("expected 1 nudge, got %d", len(nudges))
	}
	if nudges[0].NudgeType != "general" {
		t.Fatalf("expected nudge_type=general, got %s", nudges[0].NudgeType)
	}
}

func TestCheckNoBudget_NoNudgeWhenBudgetsExist(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"

	mock.ExpectQuery(`SELECT COUNT`).
		WithArgs(userID).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(3))

	nudges := checkNoBudget(db, userID, nil)

	if len(nudges) != 0 {
		t.Fatalf("expected 0 nudges, got %d", len(nudges))
	}
}

// ─── checkSavingsTips Tests ──────────────────────────────────

func TestCheckSavingsTips_BehindScheduleGoal(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 31, 12, 0, 0, 0, time.UTC)

	// Savings goals query (personal, no household)
	mock.ExpectQuery(`FROM savings_goals`).
		WillReturnRows(sqlmock.NewRows([]string{"name", "current_amount", "target_amount", "target_date"}).
			AddRow("Vacation", 1000.0, 5000.0, "2026-06-15"))

	nudges := checkSavingsTips(db, userID, "", nil, now)

	if len(nudges) != 1 {
		t.Fatalf("expected 1 nudge, got %d", len(nudges))
	}
	if nudges[0].NudgeType != "savings_tip" {
		t.Fatalf("expected nudge_type=savings_tip, got %s", nudges[0].NudgeType)
	}
}

func TestCheckSavingsTips_NoGoals(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 31, 12, 0, 0, 0, time.UTC)

	mock.ExpectQuery(`FROM savings_goals`).
		WillReturnRows(sqlmock.NewRows([]string{"name", "current_amount", "target_amount", "target_date"}))

	nudges := checkSavingsTips(db, userID, "", nil, now)

	if len(nudges) != 0 {
		t.Fatalf("expected 0 nudges, got %d", len(nudges))
	}
}

// ─── SaveNudges Tests ────────────────────────────────────────

func TestSaveNudges_DeduplicatesWithinWindow(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	actionType := "navigate_to"
	actionData := "/(tabs)/budget"

	// Delete expired nudges
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE expires_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Delete old nudges
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE created_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Duplicate check — nudge already exists, so no INSERT should follow.
	mock.ExpectQuery(`SELECT EXISTS`).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))

	inserted, err := SaveNudges(db, createTestNudges(userID, &actionType, &actionData))
	if err != nil {
		t.Fatalf("SaveNudges returned error: %v", err)
	}
	if len(inserted) != 0 {
		t.Fatalf("expected 0 inserted nudges for duplicate, got %d", len(inserted))
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet sqlmock expectations: %v", err)
	}
}

func TestSaveNudges_InsertsNewNudge(t *testing.T) {
	mockDB, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer mockDB.Close()

	userID := "user-1"
	actionType := "navigate_to"
	actionData := "/(tabs)/budget"

	// Delete expired nudges
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE expires_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Delete old nudges
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE created_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Duplicate check — no duplicate
	mock.ExpectQuery(`SELECT EXISTS`).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(false))

	// Insert returns the new row's id
	mock.ExpectQuery(`INSERT INTO ai_nudges`).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow("nudge-1"))

	nudges := createTestNudges(userID, &actionType, &actionData)

	inserted, err := SaveNudges(mockDB, nudges)
	if err != nil {
		t.Fatalf("SaveNudges error: %v", err)
	}
	if len(inserted) != 1 || inserted[0].ID != "nudge-1" {
		t.Fatalf("expected 1 inserted nudge with id nudge-1, got %#v", inserted)
	}

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

func TestSaveNudges_SkipsDuplicate(t *testing.T) {
	mockDB, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer mockDB.Close()

	userID := "user-1"
	actionType := "navigate_to"
	actionData := "/(tabs)/budget"

	// Delete expired
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE expires_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Delete old
	mock.ExpectExec(`DELETE FROM ai_nudges WHERE created_at`).
		WillReturnResult(sqlmock.NewResult(0, 0))

	// Duplicate check — duplicate exists
	mock.ExpectQuery(`SELECT EXISTS`).
		WillReturnRows(sqlmock.NewRows([]string{"exists"}).AddRow(true))

	// No INSERT expected since it's a duplicate

	nudges := createTestNudges(userID, &actionType, &actionData)

	inserted, err := SaveNudges(mockDB, nudges)
	if err != nil {
		t.Fatalf("SaveNudges error: %v", err)
	}
	if len(inserted) != 0 {
		t.Fatalf("expected 0 inserted nudges for duplicate, got %d", len(inserted))
	}

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("unmet expectations: %v", err)
	}
}

// ─── Rate Limiter Tests ──────────────────────────────────────

func TestRateLimiter_AllowsUnderLimit(t *testing.T) {
	rl := newRateLimiter(3)

	for i := 0; i < 3; i++ {
		if !rl.allow("user-1") {
			t.Fatalf("expected allow on request %d", i+1)
		}
	}
}

func TestRateLimiter_BlocksOverLimit(t *testing.T) {
	rl := newRateLimiter(2)

	rl.allow("user-1")
	rl.allow("user-1")

	if rl.allow("user-1") {
		t.Fatal("expected rate limit to block third request")
	}
}

func TestRateLimiter_IndependentPerUser(t *testing.T) {
	rl := newRateLimiter(1)

	if !rl.allow("user-1") {
		t.Fatal("expected allow for user-1")
	}
	if !rl.allow("user-2") {
		t.Fatal("expected allow for user-2 (independent)")
	}
	if rl.allow("user-1") {
		t.Fatal("expected block for user-1 (over limit)")
	}
}

// ─── Search Cache Tests ──────────────────────────────────────

func TestSearchCache_SetAndGet(t *testing.T) {
	c := &searchCache{
		entries: make(map[string]cachedResult),
		ttl:     5 * time.Minute,
	}

	c.set("test-query", `{"answer": "cached"}`)

	result, ok := c.get("test-query")
	if !ok {
		t.Fatal("expected cache hit")
	}
	if result != `{"answer": "cached"}` {
		t.Fatalf("unexpected cached value: %s", result)
	}
}

func TestSearchCache_MissOnExpired(t *testing.T) {
	c := &searchCache{
		entries: make(map[string]cachedResult),
		ttl:     1 * time.Millisecond,
	}

	c.set("test-query", `{"answer": "cached"}`)

	// Wait for expiry
	time.Sleep(5 * time.Millisecond)

	_, ok := c.get("test-query")
	if ok {
		t.Fatal("expected cache miss after expiry")
	}
}

func TestSearchCache_Cleanup(t *testing.T) {
	c := &searchCache{
		entries: make(map[string]cachedResult),
		ttl:     1 * time.Millisecond,
	}

	c.set("query-1", "result-1")
	c.set("query-2", "result-2")

	time.Sleep(5 * time.Millisecond)

	c.cleanup()

	if len(c.entries) != 0 {
		t.Fatalf("expected 0 entries after cleanup, got %d", len(c.entries))
	}
}

// ─── Helpers ─────────────────────────────────────────────────

// createTestNudges builds a test nudge slice using the models package.
func createTestNudges(userID string, actionType, actionData *string) []models.AINudge {
	return []models.AINudge{{
		UserID:     userID,
		NudgeType:  "spending_alert",
		Title:      "Spending is up this week",
		Body:       "You're spending 50% more than usual.",
		ActionType: actionType,
		ActionData: actionData,
		Priority:   3,
	}}
}

// ─── checkBudgetOverspend Tests ──────────────────────────────

// A built-in category is shared by every household, so the budget's spending must only count
// transactions by the budget's owner or their household.
func TestCheckBudgetOverspend_CountsOnlyTheOwnersHouseholdSpending(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("failed to create sqlmock: %v", err)
	}
	defer db.Close()

	userID := "user-1"
	now := time.Date(2026, 3, 10, 12, 0, 0, 0, time.UTC)

	mock.ExpectQuery(`LEFT JOIN transactions t ON t.category_id = bc.category_id(?s).*`+
		`AND \(t.user_id = b.user_id\s+OR \(b.household_id IS NOT NULL AND t.household_id = b.household_id\)\)`).
		WithArgs(userID, "2026-03-01", "2026-04-01").
		WillReturnRows(sqlmock.NewRows([]string{"name", "amount", "spent"}).AddRow("Food", 400.0, 380.0))

	nudges := checkBudgetOverspend(db, userID, nil, now)

	if len(nudges) != 1 || nudges[0].NudgeType != "spending_alert" {
		t.Fatalf("expected one spending alert at 95%%, got %+v", nudges)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Errorf("unmet expectations: %v", err)
	}
}
