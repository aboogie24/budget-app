package mcpwrite

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/internal/mcpserver"
)

// All ids, names and amounts in these tests are made up.
const (
	readToken  = mcpserver.TokenPrefix + "made-up-test-token-value"
	writeToken = mcpserver.WriteTokenPrefix + "made-up-test-token-value"
	userAvery  = "11111111-1111-4111-8111-111111111111"
	userBlake  = "22222222-2222-4222-8222-222222222222"
	homeAvery  = "aaaaaaaa-0000-4000-8000-000000000001"
	tokenID    = "99999999-0000-4000-8000-000000000001"
	goalID     = "55555555-0000-4000-8000-000000000001"
	budgetID   = "66666666-0000-4000-8000-000000000001"
	txID       = "77777777-0000-4000-8000-000000000001"
	catID      = "88888888-0000-4000-8000-000000000001"
)

var any = sqlmock.AnyArg()

func newMock(t *testing.T) sqlmock.Sqlmock {
	t.Helper()
	conn, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	restore := db.OverridePool(conn)
	mcpserver.SetWriteTools(Tools())
	t.Cleanup(func() {
		restore()
		conn.Close()
		mcpserver.SetWriteTools(nil)
	})
	return mock
}

func expectAuth(mock sqlmock.Sqlmock, scope string) {
	mock.ExpectQuery(`UPDATE mcp_access_tokens SET last_used_at`).WithArgs(any, scope).
		WillReturnRows(sqlmock.NewRows([]string{"user_id", "id", "label"}).AddRow(userAvery, tokenID, "Hermes"))
}

func expectHousehold(mock sqlmock.Sqlmock, householdID string) {
	rows := sqlmock.NewRows([]string{"household_id"})
	if householdID != "" {
		rows.AddRow(householdID)
	}
	mock.ExpectQuery(`SELECT household_id FROM household_members WHERE user_id = \$1`).WithArgs(userAvery).WillReturnRows(rows)
}

// expectGoalName: the summary names the goal when the caller can see it ("" = cannot).
func expectGoalName(mock sqlmock.Sqlmock, name string) {
	rows := sqlmock.NewRows([]string{"name"})
	if name != "" {
		rows.AddRow(name)
	}
	mock.ExpectQuery(`SELECT name FROM savings_goals\s+WHERE id::text = \$1 AND \(user_id::text = \$2 OR`).
		WithArgs(goalID, userAvery, "").WillReturnRows(rows)
}

// expectLogged: the call is recorded as started with this tool and token
// before the change, and closed with this outcome after it.
func expectStarted(mock sqlmock.Sqlmock, tool string) {
	mock.ExpectExec(`INSERT INTO mcp_change_log .* 'started'\)`).
		WithArgs(any, userAvery, tokenID, "Hermes", tool, any, any).WillReturnResult(sqlmock.NewResult(0, 1))
}
func expectClosed(mock sqlmock.Sqlmock, outcome string) {
	mock.ExpectExec(`UPDATE mcp_change_log SET outcome = \$2, detail = \$3 WHERE id = \$1`).
		WithArgs(any, outcome, any).WillReturnResult(sqlmock.NewResult(0, 1))
}

// expectProposed: the change is queued for approval, tied to the token, and
// recorded, in one transaction. Nothing else is written.
func expectProposed(mock sqlmock.Sqlmock, tool, execTool string, pending int) {
	mock.ExpectQuery(`SELECT COUNT\(\*\) FROM ai_pending_actions WHERE user_id = \$1 AND source = 'mcp' AND status = 'pending'`).
		WithArgs(userAvery).WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(pending))
	if pending >= MaxPendingProposals {
		return
	}
	mock.ExpectBegin()
	mock.ExpectExec(`INSERT INTO ai_pending_actions \(id, user_id, conversation_id, tool_name, tool_input, summary, source, mcp_token_id\)\s+VALUES \(\$1, \$2, NULL, \$3, \$4, \$5, 'mcp', \$6\)`).
		WithArgs(any, userAvery, execTool, any, any, tokenID).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec(`INSERT INTO mcp_change_log .* 'proposed', \$8\)`).
		WithArgs(any, userAvery, tokenID, "Hermes", tool, any, any, any).WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectCommit()
}

func call(t *testing.T, token, tool, args string) (map[string]interface{}, string, bool) {
	t.Helper()
	body := `{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"` + tool + `","arguments":` + args + `}}`
	req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	mcpserver.Handler().ServeHTTP(rec, req)
	var reply struct {
		Result struct {
			Content []struct{ Text string } `json:"content"`
			IsError bool                    `json:"isError"`
		} `json:"result"`
		Error *struct{ Message string } `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &reply); err != nil || reply.Error != nil || len(reply.Result.Content) != 1 {
		t.Fatalf("%s: unexpected reply (status %d): %s", tool, rec.Code, rec.Body.String())
	}
	text := reply.Result.Content[0].Text
	var out map[string]interface{}
	_ = json.Unmarshal([]byte(text), &out)
	return out, text, reply.Result.IsError
}

func met(t *testing.T, mock sqlmock.Sqlmock) {
	t.Helper()
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

// ── scope ────────────────────────────────────────────────────────

func TestReadTokenIsRefusedOnEveryWriteTool(t *testing.T) {
	names := []string{}
	for _, tool := range Tools() {
		names = append(names, tool.Name)
	}
	if len(names) != 12 {
		t.Fatalf("%d tools, want 12: %v", len(names), names)
	}
	for _, name := range names {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeRead)
		// Arguments that would be valid for some tool, so a refusal is about the token.
		_, text, isErr := call(t, readToken, name, `{"name":"Holiday fund","target_amount":900}`)
		if !isErr || !strings.Contains(text, "read-only") {
			t.Errorf("%s with a read token: %s", name, text)
		}
		// Only the token lookup ran: no household lookup, no record, no change.
		met(t, mock)
	}
}

func TestToolListDependsOnTheTokenAndOffersNothingDangerous(t *testing.T) {
	list := func(token, scope string) []map[string]interface{} {
		mock := newMock(t)
		expectAuth(mock, scope)
		req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"tools/list"}`))
		req.Header.Set("Authorization", "Bearer "+token)
		rec := httptest.NewRecorder()
		mcpserver.Handler().ServeHTTP(rec, req)
		var reply struct {
			Result struct {
				Tools []map[string]interface{} `json:"tools"`
			} `json:"result"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &reply); err != nil {
			t.Fatal(err)
		}
		return reply.Result.Tools
	}
	if n := len(list(readToken, mcpserver.ScopeRead)); n != 5 {
		t.Fatalf("a read token is shown %d tools, want 5", n)
	}
	all := list(writeToken, mcpserver.ScopeWrite)
	if len(all) != 17 {
		t.Fatalf("a write token is shown %d tools, want 17", len(all))
	}
	for _, tool := range all[5:] {
		name, _ := tool["name"].(string)
		for _, word := range []string{"delete", "remove", "invite", "link", "password", "share", "token", "member", "transfer", "pay"} {
			if strings.Contains(name, word) {
				t.Errorf("tool %q should not exist", name)
			}
		}
		schema, _ := tool["inputSchema"].(map[string]interface{})
		if schema["additionalProperties"] != false {
			t.Errorf("%s accepts unknown arguments", name)
		}
		props, _ := schema["properties"].(map[string]interface{})
		for _, forbidden := range []string{"user_id", "household_id", "owner", "scope", "token"} {
			if _, has := props[forbidden]; has {
				t.Errorf("%s accepts %q; the token alone decides whose data changes", name, forbidden)
			}
		}
		ann, _ := tool["annotations"].(map[string]interface{})
		if ann["destructiveHint"] != false {
			t.Errorf("%s is marked destructive", name)
		}
		desc, _ := tool["description"].(string)
		proposes := strings.Contains(desc, "only proposes")
		applies := strings.Contains(desc, "Applies at once")
		if ann["readOnlyHint"] == false && proposes == applies {
			t.Errorf("%s does not say whether it applies at once or proposes: %s", name, desc)
		}
	}
}

func TestWhichToolsNeedApproval(t *testing.T) {
	want := map[string]bool{
		"create_goal": false, "update_goal": false, "contribute_to_goal": false, "create_category": false,
		"set_transaction_category": false, "add_bill": false,
		"create_budget": true, "set_budget_amount": true, "set_category_limit": true, "create_financial_plan": true,
	}
	if len(writeTools) != len(want) {
		t.Fatalf("%d write tools, want %d", len(writeTools), len(want))
	}
	for _, tool := range writeTools {
		needs, known := want[tool.name]
		if !known || needs != tool.needsApproval {
			t.Errorf("%s: needsApproval=%v", tool.name, tool.needsApproval)
		}
	}
}

// ── arguments ────────────────────────────────────────────────────

func TestBadArgumentsAreRefusedBeforeAnythingIsTouched(t *testing.T) {
	cases := []struct{ tool, args, want string }{
		{"create_goal", `{"target_amount":100}`, "name is required"},
		{"create_goal", `{"name":"Trip","target_amount":-5}`, "greater than zero"},
		{"create_goal", `{"name":"Trip","target_amount":100,"target_date":"next year"}`, "date like"},
		{"create_goal", `{"name":"Trip","target_amount":100,"user_id":"` + userBlake + `"}`, "unknown field"},
		{"create_goal", `{"name":"Trip","target_amount":100,"household_id":"` + homeAvery + `"}`, "unknown field"},
		{"create_goal", `{"name":"` + strings.Repeat("x", 81) + `","target_amount":100}`, "at most 80"},
		{"create_goal", `{"name":"Trip","target_amount":1e12}`, "too large"},
		{"update_goal", `{"goal_id":"` + goalID + `"}`, "target_amount, target_date or both"},
		{"update_goal", `{"goal_id":"1 OR 1=1","target_amount":5}`, "must be an id"},
		{"update_goal", `{"goal_id":"` + goalID + `","add_amount":500}`, "unknown field"},
		{"contribute_to_goal", `{"goal_id":"` + goalID + `","amount":0}`, "must not be zero"},
		{"contribute_to_goal", `{"goal_id":"nope","amount":5}`, "must be an id"},
		{"create_category", `{"name":"Pets","type":"transfer"}`, "must be one of"},
		{"set_transaction_category", `{"transaction_id":"abc","category_name":"Pets"}`, "must be an id"},
		{"set_transaction_category", `{"transaction_id":"` + txID + `","category_name":" "}`, "category_name is required"},
		{"set_transaction_category", `{"transaction_id":"` + txID + `","category_name":"Pets","merchant":"shop"}`, "unknown field"},
		{"add_bill", `{"name":"Internet","amount_due":60,"due_day":32}`, "between 1 and 31"},
		{"add_bill", `{"name":"Internet","amount_due":0,"due_day":3}`, "greater than zero"},
		{"add_bill", `{"name":"Internet","amount_due":60,"due_day":3,"frequency":"daily"}`, "must be one of"},
		{"create_budget", `{"name":"Dining","amount":0}`, "greater than zero"},
		{"create_budget", `{"name":"Dining","amount":50,"frequency":"hourly"}`, "must be one of"},
		{"set_budget_amount", `{"budget_id":"x","amount":50}`, "must be an id"},
		{"set_budget_amount", `{"budget_id":"` + budgetID + `","amount":-1}`, "greater than zero"},
		{"set_category_limit", `{"category_name":"Dining"}`, "limit_amount is required"},
		{"set_category_limit", `{"category_name":"Dining","limit_amount":-1}`, "cannot be negative"},
		{"create_financial_plan", `{"name":"Plan","plan_type":"lottery","monthly_contribution":100}`, "must be one of"},
		{"create_financial_plan", `{"name":"Plan","plan_type":"savings","monthly_contribution":0}`, "greater than zero"},
		{"create_financial_plan", `{"name":"Plan","plan_type":"savings","monthly_contribution":100,"milestones":[{"title":"Half","target_date":"soon"}]}`, "date like"},
		{"create_financial_plan", `{"name":"Plan","plan_type":"savings","monthly_contribution":100,"goal_ids":["x"]}`, "must be an id"},
		{"get_goals", `{"user_id":"` + userBlake + `"}`, "unknown field"},
		{"get_proposals", `{"status":"all"}`, "unknown field"},
	}
	for _, tc := range cases {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		_, text, isErr := call(t, writeToken, tc.tool, tc.args)
		if !isErr || !strings.Contains(text, tc.want) {
			t.Errorf("%s %s: got %q, want an error with %q", tc.tool, tc.args, text, tc.want)
		}
		met(t, mock) // only the token lookup ran
	}
}

// ── tools that apply at once ─────────────────────────────────────

func TestCreateGoalAppliesAndIsRecorded(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, homeAvery)
	expectStarted(mock, "create_goal")
	mock.ExpectQuery(`INSERT INTO savings_goals`).
		WithArgs(userAvery, homeAvery, "Holiday fund", 900.0, 0.0, "2027-06-01", true).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(goalID))
	mock.ExpectExec(`INSERT INTO activity_events`).WillReturnResult(sqlmock.NewResult(0, 1))
	expectClosed(mock, "applied")

	out, text, isErr := call(t, writeToken, "create_goal", `{"name":" Holiday  fund ","target_amount":900,"target_date":"2027-06-01"}`)
	if isErr || out["status"] != "applied" || !strings.Contains(text, goalID) {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}

func TestUpdateGoalChangesTheTargetOnly(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, "")
	expectGoalName(mock, "Holiday fund")
	expectStarted(mock, "update_goal")
	mock.ExpectQuery(`SELECT EXISTS\(\s+SELECT 1 FROM savings_goals\s+WHERE id = \$1 AND \(user_id = \$2 OR`).
		WithArgs(goalID, userAvery, "").WillReturnRows(sqlmock.NewRows([]string{"owned", "linked", "name"}).AddRow(true, "", ""))
	mock.ExpectQuery(`UPDATE savings_goals SET`).WithArgs(goalID, 0.0, 1200.0, "").
		WillReturnRows(sqlmock.NewRows([]string{"name", "current", "target"}).AddRow("Holiday fund", 300.0, 1200.0))
	expectClosed(mock, "applied")

	out, text, isErr := call(t, writeToken, "update_goal", `{"goal_id":"`+goalID+`","target_amount":1200}`)
	if isErr || out["status"] != "applied" {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}

func TestContributeToGoal(t *testing.T) {
	t.Run("adds the amount", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, "")
		expectGoalName(mock, "Holiday fund")
		expectStarted(mock, "contribute_to_goal")
		mock.ExpectQuery(`SELECT EXISTS\(\s+SELECT 1 FROM savings_goals`).
			WillReturnRows(sqlmock.NewRows([]string{"owned", "linked", "name"}).AddRow(true, "", ""))
		mock.ExpectQuery(`UPDATE savings_goals SET`).WithArgs(goalID, 150.0, nil, "").
			WillReturnRows(sqlmock.NewRows([]string{"name", "current", "target"}).AddRow("Holiday fund", 450.0, 900.0))
		expectClosed(mock, "applied")
		_, text, isErr := call(t, writeToken, "contribute_to_goal", `{"goal_id":"`+goalID+`","amount":150}`)
		if isErr || !strings.Contains(text, `"current_amount":450`) || !strings.Contains(text, `Add $150.00 to savings goal \"Holiday fund\"`) {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})

	// Someone else's goal: the executor's ownership check refuses, nothing is
	// updated, and the attempt is recorded as failed.
	t.Run("a goal that is not theirs", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, "")
		expectGoalName(mock, "")
		expectStarted(mock, "contribute_to_goal")
		mock.ExpectQuery(`SELECT EXISTS\(\s+SELECT 1 FROM savings_goals`).
			WillReturnRows(sqlmock.NewRows([]string{"owned", "linked", "name"}).AddRow(false, "", ""))
		expectClosed(mock, "failed")
		_, text, isErr := call(t, writeToken, "contribute_to_goal", `{"goal_id":"`+goalID+`","amount":150}`)
		if !isErr || !strings.Contains(text, "goal not found") {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})
}

func TestCreateCategory(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, "")
	expectStarted(mock, "create_category")
	mock.ExpectQuery(`SELECT EXISTS\(SELECT 1 FROM categories`).WithArgs(userAvery, "Pet care", "expense").
		WillReturnRows(sqlmock.NewRows([]string{"e"}).AddRow(false))
	mock.ExpectQuery(`INSERT INTO categories`).WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow(catID))
	expectClosed(mock, "applied")
	_, text, isErr := call(t, writeToken, "create_category", `{"name":"Pet care"}`)
	if isErr || !strings.Contains(text, catID) {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}

func TestSetTransactionCategory(t *testing.T) {
	const access = `SELECT user_id::text, household_id::text, true FROM transactions WHERE id::text = \$1`

	t.Run("changes one row and reports the old category", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, "")
		expectStarted(mock, "set_transaction_category")
		mock.ExpectQuery(access).WithArgs(txID).
			WillReturnRows(sqlmock.NewRows([]string{"u", "h", "s"}).AddRow(userAvery, nil, true))
		mock.ExpectQuery(`FROM categories c\s+WHERE LOWER\(c.name\) = LOWER\(\$2\)`).WithArgs(userAvery, "Pet care", "").
			WillReturnRows(sqlmock.NewRows([]string{"id", "name", "type", "owner", "limit"}).AddRow(catID, "Pet care", "expense", userAvery, 0.0))
		mock.ExpectQuery(`UPDATE transactions t\s+SET category_id = \$1::uuid, category_name = \$3, user_verified = true,[^;]*WHERE t.id::text = \$2\s+RETURNING old.name`).
			WithArgs(catID, txID, "Pet care").WillReturnRows(sqlmock.NewRows([]string{"name"}).AddRow("Shopping"))
		expectClosed(mock, "applied")
		_, text, isErr := call(t, writeToken, "set_transaction_category", `{"transaction_id":"`+txID+`","category_name":"Pet care"}`)
		if isErr || !strings.Contains(text, `"category_before":"Shopping"`) {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})

	// A transaction of another household: owner differs and the caller is not
	// a member of its household. Refused before any category lookup or update.
	t.Run("another household's transaction", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, "")
		expectStarted(mock, "set_transaction_category")
		mock.ExpectQuery(access).WithArgs(txID).
			WillReturnRows(sqlmock.NewRows([]string{"u", "h", "s"}).AddRow(userBlake, "bbbbbbbb-0000-4000-8000-000000000009", true))
		mock.ExpectQuery(`SELECT COUNT\(\*\) FROM household_members WHERE household_id::text = \$1 AND user_id = \$2`).
			WithArgs("bbbbbbbb-0000-4000-8000-000000000009", userAvery).WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(0))
		expectClosed(mock, "failed")
		_, text, isErr := call(t, writeToken, "set_transaction_category", `{"transaction_id":"`+txID+`","category_name":"Pet care"}`)
		if !isErr || !strings.Contains(text, "no transaction with that id") {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})
}

func TestAddBill(t *testing.T) {
	mock := newMock(t)
	mock.MatchExpectationsInOrder(false) // the category suggestion runs lookups this test does not pin
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, homeAvery)
	expectStarted(mock, "add_bill")
	mock.ExpectQuery(`INSERT INTO bills \(id, user_id, household_id, name, amount_due, due_day, frequency, payee, category_id, is_autopay, is_shared\)`).
		WithArgs(userAvery, homeAvery, "Internet", 60.0, 3, "monthly", "Made-up Broadband", any, false, true).
		WillReturnRows(sqlmock.NewRows([]string{"id"}).AddRow("44444444-0000-4000-8000-000000000001"))
	mock.ExpectExec(`INSERT INTO activity_events`).WillReturnResult(sqlmock.NewResult(0, 1))
	expectClosed(mock, "applied")
	out, text, isErr := call(t, writeToken, "add_bill", `{"name":"Internet","amount_due":60,"due_day":3,"payee":"Made-up Broadband"}`)
	if isErr || out["status"] != "applied" {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}

// A change that cannot be recorded is not made.
func TestNoRecordNoChange(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, "")
	mock.ExpectExec(`INSERT INTO mcp_change_log`).WillReturnError(errors.New(`pq: relation "mcp_change_log" is on fire`))
	_, text, isErr := call(t, writeToken, "create_goal", `{"name":"Holiday fund","target_amount":900}`)
	if !isErr || strings.Contains(text, "fire") || strings.Contains(text, "mcp_change_log") {
		t.Fatalf("want a plain failure with no database detail, got %s", text)
	}
	met(t, mock) // no INSERT INTO savings_goals was attempted
}

// ── tools that propose ───────────────────────────────────────────

func TestCreateBudgetIsOnlyProposed(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, homeAvery)
	expectProposed(mock, "create_budget", "create_budget", 0)
	out, text, isErr := call(t, writeToken, "create_budget", `{"name":"Dining out","amount":250}`)
	if isErr || out["status"] != "awaiting_approval" || out["proposal_id"] == "" || !strings.Contains(text, "Nothing has changed yet") {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock) // no INSERT INTO budgets
}

func TestSetBudgetAmountIsOnlyProposedAndChecksAccessFirst(t *testing.T) {
	const access = `SELECT user_id::text, household_id::text, COALESCE\(is_shared, false\) FROM budgets WHERE id::text = \$1`

	t.Run("own budget", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, homeAvery)
		mock.ExpectQuery(access).WithArgs(budgetID).
			WillReturnRows(sqlmock.NewRows([]string{"u", "h", "s"}).AddRow(userAvery, homeAvery, true))
		mock.ExpectQuery(`SELECT name, COALESCE\(NULLIF\(frequency, ''\), 'monthly'\), amount FROM budgets`).WithArgs(budgetID).
			WillReturnRows(sqlmock.NewRows([]string{"n", "f", "a"}).AddRow("Groceries", "monthly", 500.0))
		expectProposed(mock, "set_budget_amount", "set_budget_amount", 3)
		out, text, isErr := call(t, writeToken, "set_budget_amount", `{"budget_id":"`+budgetID+`","amount":450}`)
		if isErr || out["summary"] != `Change the monthly budget "Groceries" from $500.00 to $450.00` {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock) // no UPDATE budgets
	})

	// A partner's budget that is not marked shared: the app refuses this edit, so nothing is queued.
	t.Run("partner's private budget", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		expectHousehold(mock, homeAvery)
		mock.ExpectQuery(access).WithArgs(budgetID).
			WillReturnRows(sqlmock.NewRows([]string{"u", "h", "s"}).AddRow(userBlake, homeAvery, false))
		_, text, isErr := call(t, writeToken, "set_budget_amount", `{"budget_id":"`+budgetID+`","amount":450}`)
		if !isErr || !strings.Contains(text, "no budget with that id") {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})
}

func TestSetCategoryLimitIsOnlyProposed(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, homeAvery)
	// A built-in category (no owner): its present limit is the household's own.
	mock.ExpectQuery(`FROM categories c\s+WHERE LOWER\(c.name\) = LOWER\(\$2\)`).WithArgs(userAvery, "dining", "").
		WillReturnRows(sqlmock.NewRows([]string{"id", "name", "type", "owner", "limit"}).AddRow(catID, "Dining", "expense", nil, 999.0))
	mock.ExpectQuery(`FROM household_category_settings\s+WHERE household_id::text = \$1 AND category_id::text = \$2`).
		WithArgs(homeAvery, catID).WillReturnRows(sqlmock.NewRows([]string{"l"}).AddRow(350.0))
	expectProposed(mock, "set_category_limit", "set_category_limit", 0)
	out, text, isErr := call(t, writeToken, "set_category_limit", `{"category_name":"dining","limit_amount":300}`)
	if isErr || out["summary"] != `Set the monthly limit for "Dining" to $300.00 (now $350.00)` {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}

func TestCreateFinancialPlanIsOnlyProposedAndTakesOwnGoalsOnly(t *testing.T) {
	const own = `SELECT EXISTS\(SELECT 1 FROM savings_goals WHERE id::text = \$1 AND user_id = \$2\)\s+OR EXISTS\(SELECT 1 FROM debt_accounts`
	args := `{"name":"Holiday plan","plan_type":"savings","monthly_contribution":150,"goal_ids":["` + goalID + `"],` +
		`"milestones":[{"title":"Half way","target_amount":450,"target_date":"2027-03-01"}],"analysis":"Made-up reasoning."}`

	t.Run("own goal", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		mock.ExpectQuery(own).WithArgs(goalID, userAvery).WillReturnRows(sqlmock.NewRows([]string{"e"}).AddRow(true))
		expectHousehold(mock, homeAvery)
		expectProposed(mock, "create_financial_plan", "create_financial_plan", 0)
		out, text, isErr := call(t, writeToken, "create_financial_plan", args)
		if isErr || out["status"] != "awaiting_approval" {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock) // no INSERT INTO financial_plans
	})

	t.Run("someone else's goal", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, mcpserver.ScopeWrite)
		mock.ExpectQuery(own).WithArgs(goalID, userAvery).WillReturnRows(sqlmock.NewRows([]string{"e"}).AddRow(false))
		_, text, isErr := call(t, writeToken, "create_financial_plan", args)
		if !isErr || !strings.Contains(text, "not one of the person's own") {
			t.Fatalf("unexpected result: %s", text)
		}
		met(t, mock)
	})
}

func TestProposalsAreCapped(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, "")
	expectProposed(mock, "create_budget", "create_budget", MaxPendingProposals)
	_, text, isErr := call(t, writeToken, "create_budget", `{"name":"Dining out","amount":250}`)
	if !isErr || !strings.Contains(text, "already 20 proposals waiting") {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock) // nothing was queued
}

// ── lookups ──────────────────────────────────────────────────────

func TestGetGoalsAndProposalsAreBoundToTheTokensUser(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	expectHousehold(mock, homeAvery)
	mock.ExpectQuery(`FROM savings_goals g\s+WHERE g.user_id::text = \$1 OR \(\$2 <> '' AND g.household_id::text = \$2\)`).
		WithArgs(userAvery, homeAvery).
		WillReturnRows(sqlmock.NewRows([]string{"id", "name", "c", "t", "d", "s", "m", "l"}).
			AddRow(goalID, "Holiday fund", 300.0, 900.0, "2027-06-01", true, true, false))
	out, text, isErr := call(t, writeToken, "get_goals", `{}`)
	if isErr || len(out["goals"].([]interface{})) != 1 || !strings.Contains(text, goalID) || strings.Contains(text, userAvery) {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)

	mock = newMock(t)
	expectAuth(mock, mcpserver.ScopeWrite)
	mock.ExpectQuery(`FROM ai_pending_actions a\s+LEFT JOIN mcp_access_tokens t ON t.id = a.mcp_token_id\s+WHERE a.user_id = \$1 AND a.source = 'mcp'`).
		WithArgs(userAvery, "", 20).
		WillReturnRows(sqlmock.NewRows([]string{"id", "tool", "summary", "status", "label", "created", "resolved"}))
	if _, text, isErr := call(t, writeToken, "get_proposals", `{}`); isErr || !strings.Contains(text, `"proposals":[]`) {
		t.Fatalf("unexpected result: %s", text)
	}
	met(t, mock)
}
