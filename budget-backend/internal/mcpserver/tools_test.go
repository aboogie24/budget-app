package mcpserver

import (
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

var any = sqlmock.AnyArg()

func day(s string) time.Time {
	d, _ := time.Parse(dateLayout, s)
	return d
}

var txCols = []string{"id", "user_id", "date", "amount", "type", "category", "note", "source"}

// The household is the one of the token's user, and nothing the caller sends can
// change that: the queries are bound to that user and household, and an argument
// naming another user or household is refused before any data is read.
func TestTokenCannotReachAnotherHousehold(t *testing.T) {
	t.Run("queries are bound to the token's user and household", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userCasey)
		expectScope(mock, userCasey, homeCasey, member{userCasey, "Casey Other", true, true})
		mock.ExpectQuery(`SELECT COUNT\(\*\)`).WithArgs(userCasey, homeCasey, pgArray(), any, any).
			WillReturnRows(sqlmock.NewRows([]string{"n", "income", "expense"}).AddRow(0, 0, 0))
		mock.ExpectQuery(`SELECT t.id::text, t.user_id::text, t.date`).WithArgs(userCasey, homeCasey, pgArray(), any, any).
			WillReturnRows(sqlmock.NewRows(txCols))
		out, text := callOK(t, mock, "get_transactions", `{}`)
		if strings.Contains(text, "Avery") || strings.Contains(text, homeAvery) {
			t.Fatalf("another household appears in the result: %s", text)
		}
		if out["you"] != "Casey Other" {
			t.Fatalf("unexpected result: %s", text)
		}
	})

	for _, args := range []string{
		`{"user_id":"` + userAvery + `"}`,
		`{"household_id":"` + homeAvery + `"}`,
		`{"scope":"household","owner":"` + userAvery + `"}`,
	} {
		for _, tool := range []string{"get_balances", "get_transactions", "get_budget_status", "get_spending_by_category", "get_bills"} {
			mock := newMock(t)
			expectAuth(mock, userCasey)
			expectScope(mock, userCasey, homeCasey, member{userCasey, "Casey Other", true, true})
			rec := post(t, testToken, callBody(tool, args))
			reply := decodeReply(t, rec)
			if !reply.Result.IsError || !strings.Contains(reply.Result.Content[0].Text, "Invalid arguments") {
				t.Errorf("%s %s: want an argument error, got %s", tool, args, rec.Body.String())
			}
			// No data query was expected, so sqlmock fails the call if one ran.
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Errorf("%s %s: %v", tool, args, err)
			}
		}
	}

	// The partner predicate requires both this household's tag and a sharing
	// partner; a row of some other household matches neither branch.
	t.Run("transaction predicate", func(t *testing.T) {
		sc := &viewScope{UserID: userAvery, HouseholdID: homeAvery, TxPartners: []string{userBlake}}
		q := &queryArgs{}
		got := sc.txWhere(q)
		want := "(t.user_id = $1 OR (t.household_id::text = $2 AND t.user_id::text = ANY($3)))"
		if got != want || q.vals[0] != userAvery || q.vals[1] != homeAvery {
			t.Fatalf("predicate %q args %v", got, q.vals)
		}
	})
}

func TestPartnerRowsAreHiddenWhenTheirSharingFlagIsOff(t *testing.T) {
	t.Run("transactions", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(false, true)...)
		// Blake is not in the list of partners whose rows may be read.
		mock.ExpectQuery(`SELECT COUNT\(\*\)`).WithArgs(userAvery, homeAvery, pgArray(), any, any).
			WillReturnRows(sqlmock.NewRows([]string{"n", "income", "expense"}).AddRow(1, 0, 41.0))
		mock.ExpectQuery(`SELECT t.id::text, t.user_id::text, t.date`).WithArgs(userAvery, homeAvery, pgArray(), any, any).
			WillReturnRows(sqlmock.NewRows(txCols).AddRow("77777777-0000-4000-8000-000000000001", userAvery, day("2026-12-04"), 41.0, "expense", "Dining", "Noodle Bar", "manual"))
		out, _ := callOK(t, mock, "get_transactions", `{}`)
		if hidden := out["not_shared_by"].([]interface{}); len(hidden) != 1 || hidden[0] != "Blake Example" {
			t.Fatalf("result does not say Blake's rows are left out: %v", out)
		}
	})

	t.Run("balances and spending follow the transactions flag", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(false, true)...)
		mock.ExpectQuery(`FROM account_balances ab`).WithArgs(userAvery, pgArray()).
			WillReturnRows(sqlmock.NewRows([]string{"u", "n", "i", "t", "s", "m", "c", "a", "cur", "upd"}))
		callOK(t, mock, "get_balances", `{}`)

		mock = newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(false, true)...)
		mock.ExpectQuery(`SELECT x.category, x.user_id`).WithArgs(userAvery, homeAvery, pgArray(), "expense", any, any).
			WillReturnRows(sqlmock.NewRows([]string{"c", "u", "s", "n"}))
		callOK(t, mock, "get_spending_by_category", `{}`)
	})

	t.Run("budgets and bills follow the budgets flag", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(true, false)...)
		mock.ExpectQuery(`FROM budgets b`).WithArgs(userAvery, pgArray()).
			WillReturnRows(sqlmock.NewRows([]string{"id"}))
		out, _ := callOK(t, mock, "get_budget_status", `{}`)
		if out["budgets_not_shared_by"] == nil {
			t.Fatalf("result does not say Blake's budgets are left out: %v", out)
		}

		mock = newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(true, false)...)
		mock.ExpectQuery(`FROM bills b`).WithArgs(userAvery, pgArray()).
			WillReturnRows(sqlmock.NewRows([]string{"id"}))
		callOK(t, mock, "get_bills", `{}`)
	})

	// With the flag on, the partner is named in the query; and even then only
	// budgets and bills marked is_shared qualify.
	t.Run("flag on", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
		mock.ExpectQuery(`b.user_id = \$1 OR \(b.is_shared = true AND b.user_id::text = ANY\(\$2\)\)`).
			WithArgs(userAvery, pgArray(userBlake)).WillReturnRows(sqlmock.NewRows([]string{"id"}))
		out, _ := callOK(t, mock, "get_bills", `{}`)
		if out["not_shared_by"] != nil {
			t.Fatalf("nothing is hidden, but the result says so: %v", out)
		}
	})
}

func TestGetBalancesShape(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	updated := time.Date(2026, 12, 6, 9, 30, 0, 0, time.UTC)
	mock.ExpectQuery(`FROM account_balances ab\s+WHERE ab.user_id = \$1 OR ab.user_id::text = ANY\(\$2\)`).
		WithArgs(userAvery, pgArray(userBlake)).
		WillReturnRows(sqlmock.NewRows([]string{"u", "n", "i", "t", "s", "m", "c", "a", "cur", "upd"}).
			AddRow(userAvery, "Everyday Checking", "Example Bank", "depository", "checking", "1234", 2450.75, 2400.0, "USD", updated).
			AddRow(userBlake, "Blake Savings", "Sample Credit Union", "depository", "savings", "5555", 8000.0, nil, "USD", updated))
	out, text := callOK(t, mock, "get_balances", `{}`)

	accounts := list(t, out, "accounts")
	if len(accounts) != 2 {
		t.Fatalf("want 2 accounts: %s", text)
	}
	first := accounts[0]
	if first["name"] != "Everyday Checking" || first["institution"] != "Example Bank" || first["type"] != "depository" ||
		first["mask"] != "1234" || first["current"] != 2450.75 || first["available"] != 2400.0 ||
		first["owner"] != "Avery Example (you)" || first["updated_at"] != "2026-12-06T09:30:00Z" {
		t.Errorf("unexpected account: %v", first)
	}
	if accounts[1]["owner"] != "Blake Example" {
		t.Errorf("partner's account is not labelled: %v", accounts[1])
	}
	if _, has := accounts[1]["available"]; has {
		t.Errorf("unknown available balance should be left out: %v", accounts[1])
	}
	if out["total_current_by_type"].(map[string]interface{})["depository"] != 10450.75 || out["scope"] != "household" {
		t.Errorf("unexpected totals or scope: %s", text)
	}
	for _, secret := range []string{"access_token", "item_id", "plaid_account_id", "linked_account"} {
		if strings.Contains(text, secret) {
			t.Errorf("result mentions %s: %s", secret, text)
		}
	}
}

// The balances query reads named columns of account_balances and nothing that
// identifies the account to the bank.
func TestBalancesQueryNeverSelectsProviderSecrets(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	mock.ExpectQuery(`^\s*SELECT ab.user_id::text,[^*]*FROM account_balances ab\s+WHERE[^;]*$`).
		WillReturnRows(sqlmock.NewRows([]string{"u", "n", "i", "t", "s", "m", "c", "a", "cur", "upd"}))
	callOK(t, mock, "get_balances", `{}`)

	for _, file := range []string{"tools_accounts.go"} {
		src := readSource(t, file)
		for _, forbidden := range []string{"access_token", "plaid_account_id", "item_id", "linked_accounts", "SELECT *", "ab.*"} {
			if strings.Contains(src, forbidden) {
				t.Errorf("%s refers to %s", file, forbidden)
			}
		}
	}
}

func TestGetTransactionsShapeAndFilters(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	args := []interface{}{userAvery, homeAvery, pgArray(userBlake), day("2026-11-01"), day("2026-12-01"), "expense", "Groceries", `%50\%\_off%`}
	asDriver := toDriverValues(args)
	mock.ExpectQuery(`SELECT COUNT\(\*\).*t.date >= \$4 AND t.date < \$5 AND t.type = \$6 AND LOWER\(COALESCE\(c.name, t.category_name, ''\)\) = LOWER\(\$7\) AND \(t.note ILIKE \$8`).
		WithArgs(asDriver...).
		WillReturnRows(sqlmock.NewRows([]string{"n", "income", "expense"}).AddRow(5, 0, 400.129))
	mock.ExpectQuery(`ORDER BY t.date DESC, t.id DESC LIMIT 2 OFFSET 1`).WithArgs(asDriver...).
		WillReturnRows(sqlmock.NewRows(txCols).
			AddRow("77777777-0000-4000-8000-000000000001", userBlake, day("2026-11-28"), 120.4, "expense", "Groceries", "Big Grocer", "manual").
			AddRow("77777777-0000-4000-8000-000000000001", userAvery, day("2026-11-20"), 55.5, "expense", "Groceries", strings.Repeat("long note ", 40), "simplefin"))
	out, text := callOK(t, mock, "get_transactions",
		`{"start_date":"2026-11-01","end_date":"2026-11-30","category":"Groceries","type":"expense","search":"50%_off","limit":2,"offset":1}`)

	rows := list(t, out, "transactions")
	if len(rows) != 2 || rows[0]["date"] != "2026-11-28" || rows[0]["amount"] != 120.4 || rows[0]["type"] != "expense" ||
		rows[0]["category"] != "Groceries" || rows[0]["note"] != "Big Grocer" || rows[0]["owner"] != "Blake Example" {
		t.Fatalf("unexpected rows: %s", text)
	}
	if rows[1]["owner"] != "Avery Example (you)" || len([]rune(rows[1]["note"].(string))) != 120 {
		t.Errorf("second row: %v", rows[1])
	}
	if out["total_matching"] != 5.0 || out["total_expense"] != 400.13 || out["returned"] != 2.0 ||
		out["has_more"] != true || out["next_offset"] != 3.0 || out["from"] != "2026-11-01" || out["to"] != "2026-11-30" {
		t.Errorf("unexpected summary: %s", text)
	}
}

func TestGetTransactionsLimits(t *testing.T) {
	// A limit above the cap is cut to the cap, and the default window is 30 days.
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	mock.ExpectQuery(`SELECT COUNT\(\*\)`).WithArgs(userAvery, homeAvery, pgArray(userBlake), day("2026-11-06"), day("2026-12-07")).
		WillReturnRows(sqlmock.NewRows([]string{"n", "income", "expense"}).AddRow(500, 0, 0))
	rows := sqlmock.NewRows(txCols)
	for i := 0; i < maxTransactionLimit; i++ {
		rows.AddRow("77777777-0000-4000-8000-000000000001", userAvery, day("2026-12-01"), 10.0, "expense", "Groceries", strings.Repeat("made-up merchant ", 12), "simplefin")
	}
	mock.ExpectQuery(`LIMIT 100 OFFSET 0`).WillReturnRows(rows)
	out, text := callOK(t, mock, "get_transactions", `{"limit":100000}`)
	// The size guard stops before the assistant's 20,000 character cut-off, and says more exist.
	if len(text) > maxResultChars || out["has_more"] != true || out["returned"].(float64) >= maxTransactionLimit {
		t.Fatalf("size guard did not apply: %d chars, returned %v", len(text), out["returned"])
	}
	if out["next_offset"] != out["returned"] {
		t.Errorf("next_offset %v should continue after the %v rows returned", out["next_offset"], out["returned"])
	}

	for _, bad := range []string{`{"limit":0}`, `{"offset":-1}`, `{"type":"refund"}`, `{"start_date":"12/01/2026"}`,
		`{"start_date":"2026-12-05","end_date":"2026-12-01"}`, `{"start_date":"2001-01-01"}`} {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
		reply := decodeReply(t, post(t, testToken, callBody("get_transactions", bad)))
		if !reply.Result.IsError {
			t.Errorf("%s: want an argument error", bad)
		}
	}
}

func TestGetSpendingByCategoryShape(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	// Default period: the current month up to today (the clock is pinned to 2026-12-06).
	mock.ExpectQuery(`SELECT x.category, x.user_id, SUM\(x.amount\), COUNT\(\*\).*transaction_splits`).
		WithArgs(userAvery, homeAvery, pgArray(userBlake), "expense", day("2026-12-01"), day("2026-12-07")).
		WillReturnRows(sqlmock.NewRows([]string{"c", "u", "s", "n"}).
			AddRow("Dining", userAvery, 41.0, 1).
			AddRow("Groceries", userAvery, 82.15, 1).
			AddRow("Groceries", userBlake, 120.4, 1))
	out, text := callOK(t, mock, "get_spending_by_category", `{}`)

	cats := list(t, out, "categories")
	if len(cats) != 2 || cats[0]["category"] != "Groceries" || cats[0]["total"] != 202.55 || cats[0]["transactions"] != 2.0 {
		t.Fatalf("unexpected categories: %s", text)
	}
	byOwner := cats[0]["by_owner"].(map[string]interface{})
	if byOwner["Avery Example (you)"] != 82.15 || byOwner["Blake Example"] != 120.4 {
		t.Errorf("unexpected split by member: %v", byOwner)
	}
	if out["total"] != 243.55 || out["type"] != "expense" || out["from"] != "2026-12-01" || out["to"] != "2026-12-06" {
		t.Errorf("unexpected summary: %s", text)
	}
}

func TestGetBudgetStatusShape(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	budgetCols := []string{"id", "user_id", "name", "amount", "type", "frequency", "start_date", "is_shared", "category_id", "category"}
	mock.ExpectQuery(`FROM budgets b`).WithArgs(userAvery, pgArray(userBlake)).
		WillReturnRows(sqlmock.NewRows(budgetCols).
			AddRow("b-food", userAvery, "Food", 600.0, "expense", "monthly", nil, true, "c-food", "Food").
			AddRow("b-hobby", userBlake, "Hobbies", 100.0, "expense", "monthly", nil, true, "c-hobby", "Hobbies").
			AddRow("b-pay", userAvery, "Paycheck", 3200.0, "income", "monthly", nil, true, "c-salary", "Salary"))
	mock.ExpectQuery(`FROM budget_categories bc`).WithArgs(pgArray("b-food", "b-hobby", "b-pay")).
		WillReturnRows(sqlmock.NewRows([]string{"budget_id", "id", "name"}).AddRow("b-hobby", "c-games", "Games"))
	mock.ExpectQuery(`SELECT x.type, x.category_id, x.parent_id, SUM\(x.amount\).*source, ''\) != 'bill'`).
		WithArgs(userAvery, homeAvery, pgArray(userBlake), day("2026-11-01"), day("2026-12-01")).
		WillReturnRows(sqlmock.NewRows([]string{"type", "cat", "parent", "sum"}).
			AddRow("expense", "c-groceries", "c-food", 202.55). // a subcategory counts toward its parent's budget
			AddRow("expense", "c-dining", "c-food", 41.0).
			AddRow("expense", "c-games", "", 64.99).
			AddRow("expense", "", "", 30.0). // uncategorized: in no budget
			AddRow("income", "c-salary", "", 3200.0).
			AddRow("income", "c-food", "", 5.0)) // a refund typed as income does not reduce the expense budget
	out, text := callOK(t, mock, "get_budget_status", `{"month":"2026-11"}`)

	budgets := list(t, out, "budgets")
	if len(budgets) != 3 {
		t.Fatalf("want 3 budgets: %s", text)
	}
	food := budgets[0]
	if food["name"] != "Food" || food["budgeted"] != 600.0 || food["actual"] != 243.55 || food["remaining"] != 356.45 ||
		food["percent_used"] != 41.0 || food["owner"] != "Avery Example (you)" || food["type"] != "expense" {
		t.Errorf("unexpected Food budget: %v", food)
	}
	hobby := budgets[1]
	if hobby["actual"] != 64.99 || hobby["owner"] != "Blake Example" || len(hobby["categories"].([]interface{})) != 2 {
		t.Errorf("unexpected Hobbies budget: %v", hobby)
	}
	if budgets[2]["actual"] != 3200.0 || budgets[2]["type"] != "income" {
		t.Errorf("unexpected income budget: %v", budgets[2])
	}
	totals := out["expense_budgets"].(map[string]interface{})
	if out["month"] != "2026-11" || totals["budgeted"] != 700.0 || totals["spent"] != 308.54 || out["all_spending_in_month"] != 338.54 {
		t.Errorf("unexpected totals: %s", text)
	}
}

func TestGetBillsShape(t *testing.T) {
	mock := newMock(t) // today is 2026-12-06
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	billCols := []string{"id", "user_id", "name", "amount", "due_day", "frequency", "payee", "autopay", "shared", "category"}
	mock.ExpectQuery(`FROM bills b`).WithArgs(userAvery, pgArray(userBlake)).
		WillReturnRows(sqlmock.NewRows(billCols).
			AddRow("bill-rent", userAvery, "Rent", 1500.0, 1, "monthly", "Example Landlord", false, true, "Housing").
			AddRow("bill-water", userAvery, "Water", 35.0, 3, "monthly", "", false, true, "").
			AddRow("bill-net", userAvery, "Internet", 60.0, 15, "monthly", "Example Fiber", true, true, "").
			AddRow("bill-power", userBlake, "Electric", 88.5, 28, "monthly", "Example Power", false, true, ""))
	mock.ExpectQuery(`FROM bill_payments`).WithArgs(pgArray("bill-rent", "bill-water", "bill-net", "bill-power"), any).
		WillReturnRows(sqlmock.NewRows([]string{"bill_id", "period_start"}).AddRow("bill-rent", "2026-12-01"))
	out, text := callOK(t, mock, "get_bills", `{"days_ahead":14}`)

	bills := list(t, out, "bills")
	// Rent is paid for December, so its next due date (January 1) is outside 14 days;
	// Electric (the 28th) is outside too. Overdue Water comes first.
	if len(bills) != 2 {
		t.Fatalf("want 2 bills within 14 days: %s", text)
	}
	water, internet := bills[0], bills[1]
	if water["name"] != "Water" || water["status"] != "overdue" || water["next_due"] != "2026-12-03" || water["days_until_due"] != -3.0 {
		t.Errorf("unexpected Water bill: %v", water)
	}
	if internet["name"] != "Internet" || internet["status"] != "unpaid" || internet["next_due"] != "2026-12-15" ||
		internet["amount"] != 60.0 || internet["autopay"] != true || internet["payee"] != "Example Fiber" ||
		internet["owner"] != "Avery Example (you)" || internet["days_until_due"] != 9.0 {
		t.Errorf("unexpected Internet bill: %v", internet)
	}
	if out["total_due"] != 95.0 || out["total_overdue"] != 35.0 || out["today"] != "2026-12-06" || out["through"] != "2026-12-20" {
		t.Errorf("unexpected summary: %s", text)
	}
}

func TestBillPeriod(t *testing.T) {
	cases := []struct {
		name        string
		dueDay      int
		frequency   string
		today       string
		period, due string
		next        string
	}{
		{"monthly", 15, "monthly", "2026-12-06", "2026-12-01", "2026-12-15", "2027-01-15"},
		{"day 31 in a 28-day month", 31, "monthly", "2027-02-10", "2027-02-01", "2027-02-28", "2027-03-31"},
		{"yearly is treated as monthly, as in the app", 20, "yearly", "2026-12-06", "2026-12-01", "2026-12-20", "2027-01-20"},
		{"weekly, due Wednesday; 2026-12-06 is a Sunday", 3, "weekly", "2026-12-06", "2026-11-30", "2026-12-02", "2026-12-09"},
		{"second half of 1st-15th", 5, "1st-15th", "2026-12-18", "2026-12-01", "2026-12-20", "2027-01-05"},
	}
	for _, c := range cases {
		period, due, next := billPeriod(c.dueDay, c.frequency, day(c.today))
		if period.Format(dateLayout) != c.period || due.Format(dateLayout) != c.due || next.Format(dateLayout) != c.next {
			t.Errorf("%s: period %s due %s next %s", c.name, period.Format(dateLayout), due.Format(dateLayout), next.Format(dateLayout))
		}
	}
}

func TestSoloUserSeesOnlyOwnData(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userCasey)
	mock.ExpectQuery(hhQuery).WithArgs(userCasey).WillReturnRows(sqlmock.NewRows([]string{"household_id"}))
	mock.ExpectQuery(`FROM users u WHERE u.id = \$1`).WithArgs(userCasey).
		WillReturnRows(sqlmock.NewRows([]string{"name"}).AddRow("Casey Other"))
	mock.ExpectQuery(`FROM account_balances ab`).WithArgs(userCasey, pgArray()).
		WillReturnRows(sqlmock.NewRows([]string{"u", "n", "i", "t", "s", "m", "c", "a", "cur", "upd"}))
	out, _ := callOK(t, mock, "get_balances", `{}`)
	if out["scope"] != "personal (no household)" || out["members"] != nil {
		t.Fatalf("unexpected scope: %v", out)
	}
}

// A database failure reaches the caller as a plain tool error, without SQL or driver text.
func TestToolFailureDoesNotLeakDetails(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	expectScope(mock, userAvery, homeAvery, averyAndBlake(true, true)...)
	mock.ExpectQuery(`FROM account_balances ab`).WillReturnError(errSecretDriver)
	rec := post(t, testToken, callBody("get_balances", `{}`))
	reply := decodeReply(t, rec)
	if !reply.Result.IsError || strings.Contains(rec.Body.String(), "pq:") || strings.Contains(rec.Body.String(), "account_balances") {
		t.Fatalf("unexpected reply: %s", rec.Body.String())
	}
}
