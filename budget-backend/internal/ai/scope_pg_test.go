package ai

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"testing"

	_ "github.com/lib/pq"
)

// These tests run the real SQL against PostgreSQL, because whether a sharing
// switch hides a row is a property of the query, not of its text. They are
// skipped unless AI_SCOPE_TEST_DSN points at a database, e.g.
//
//	AI_SCOPE_TEST_DSN="host=/tmp dbname=postgres sslmode=disable" go test ./internal/ai/
//
// Everything lives in TEMP tables on one connection, so nothing is written to
// the database's own tables. All ids, names and amounts are made up.
const (
	pgAvery = "11111111-1111-4111-8111-111111111111" // the caller
	pgBlake = "22222222-2222-4222-8222-222222222222" // the partner
	pgHome  = "aaaaaaaa-0000-4000-8000-000000000001"
)

func scopeTestDB(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("AI_SCOPE_TEST_DSN")
	if dsn == "" {
		t.Skip("AI_SCOPE_TEST_DSN not set — skipping PostgreSQL-backed sharing tests")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	db.SetMaxOpenConns(1) // TEMP tables belong to one connection
	t.Cleanup(func() { db.Close() })

	mustExec(t, db, `
		CREATE TEMP TABLE users (id uuid PRIMARY KEY, full_name text, email text);
		CREATE TEMP TABLE household_members (household_id uuid, user_id uuid);
		CREATE TEMP TABLE sharing_preferences (user_id uuid, household_id uuid,
			share_budgets boolean, share_transactions boolean, share_debts boolean, share_savings boolean);
		CREATE TEMP TABLE transactions (id uuid DEFAULT gen_random_uuid(), user_id uuid, household_id uuid,
			type text, amount numeric, date date DEFAULT CURRENT_DATE, category_id uuid, category_name text);
		CREATE TEMP TABLE categories (id uuid, name text);
		CREATE TEMP TABLE debt_accounts (id uuid DEFAULT gen_random_uuid(), user_id uuid, household_id uuid,
			name text, balance numeric, apr numeric, min_payment numeric, strategy text, debt_category text,
			liability_type text, is_shared boolean);
		CREATE TEMP TABLE savings_goals (id uuid DEFAULT gen_random_uuid(), user_id uuid, household_id uuid,
			name text, current_amount numeric, target_amount numeric, target_date date, is_shared boolean,
			created_at timestamptz DEFAULT now());
		CREATE TEMP TABLE plan_approvals (user_id uuid, status text);
		CREATE TEMP TABLE ai_messages (id uuid DEFAULT gen_random_uuid(), conversation_id uuid, role text,
			content text, created_at timestamptz);
	`)
	mustExec(t, db, `INSERT INTO users VALUES ($1,'Avery Example','avery@example.com'), ($2,'Blake Example','blake@example.com')`, pgAvery, pgBlake)
	mustExec(t, db, `INSERT INTO household_members VALUES ($1,$2), ($1,$3)`, pgHome, pgAvery, pgBlake)

	// Avery: one household-tagged row and one untagged (private) row of each kind.
	// Blake: one household-tagged row and one untagged row of each kind.
	mustExec(t, db, `INSERT INTO transactions (user_id, household_id, type, amount, category_name) VALUES
		($1,$3,'expense',10,'Groceries'), ($1,NULL,'expense',1,'Groceries'),
		($2,$3,'expense',200,'Groceries'), ($2,NULL,'expense',4000,'Groceries')`, pgAvery, pgBlake, pgHome)
	mustExec(t, db, `INSERT INTO debt_accounts (user_id, household_id, name, balance, debt_category, is_shared) VALUES
		($1,$3,'Avery card',10,'attack',true), ($1,NULL,'Avery private loan',1,'attack',false),
		($2,$3,'Blake card',200,'attack',true), ($2,NULL,'Blake private loan',4000,'attack',false)`, pgAvery, pgBlake, pgHome)
	mustExec(t, db, `INSERT INTO savings_goals (user_id, household_id, name, current_amount, target_amount, is_shared) VALUES
		($1,$3,'Avery trip fund',10,100,true), ($1,NULL,'Avery private fund',1,100,false),
		($2,$3,'Blake trip fund',200,1000,true), ($2,NULL,'Blake private fund',4000,9000,false)`, pgAvery, pgBlake, pgHome)
	return db
}

func mustExec(t *testing.T, db *sql.DB, q string, args ...interface{}) {
	t.Helper()
	if _, err := db.Exec(q, args...); err != nil {
		t.Fatalf("exec: %v\n%s", err, q)
	}
}

// setBlakePrefs replaces Blake's sharing rows. householdRow / legacyRow are the
// value of `col` on the row for this household and on a legacy row with no
// household; nil means that row does not exist.
func setBlakePrefs(t *testing.T, db *sql.DB, col string, householdRow, legacyRow *bool) {
	t.Helper()
	mustExec(t, db, `DELETE FROM sharing_preferences`)
	ins := fmt.Sprintf(`INSERT INTO sharing_preferences (user_id, household_id, %s) VALUES ($1, $2, $3)`, col)
	if householdRow != nil {
		mustExec(t, db, ins, pgBlake, pgHome, *householdRow)
	}
	if legacyRow != nil {
		mustExec(t, db, ins, pgBlake, nil, *legacyRow)
	}
}

func snapshotNumbers(t *testing.T, db *sql.DB, scope string) map[string]interface{} {
	t.Helper()
	out, err := getFinancialSnapshot(db, pgAvery, pgHome, json.RawMessage(`{"scope":"`+scope+`"}`))
	if err != nil {
		t.Fatalf("snapshot: %v", err)
	}
	var m map[string]interface{}
	if err := json.Unmarshal([]byte(out), &m); err != nil {
		t.Fatalf("snapshot JSON: %v", err)
	}
	return m
}

func TestPG_SharingSwitches(t *testing.T) {
	db := scopeTestDB(t)
	on, off := true, false

	// Avery's own rows total 11 (10 tagged + 1 private). Blake's tagged row is
	// 200; Blake's untagged 4000 must never appear.
	const own, withPartner = 11.0, 211.0

	kinds := []struct{ col, field string }{
		{"share_transactions", "expenses_this_month"},
		{"share_debts", "total_debt"},
		{"share_savings", "total_savings"},
	}
	cases := []struct {
		name           string
		household, leg *bool
		want           float64
	}{
		{"no preferences row shares by default", nil, nil, withPartner},
		{"switch on", &on, nil, withPartner},
		{"switch off", &off, nil, own},
		{"legacy row off, household row on: hidden", &on, &off, own},
		{"household row off, legacy row on: hidden", &off, &on, own},
	}
	for _, k := range kinds {
		for _, tc := range cases {
			t.Run(k.col+"/"+tc.name, func(t *testing.T) {
				setBlakePrefs(t, db, k.col, tc.household, tc.leg)
				got := snapshotNumbers(t, db, "household")[k.field]
				if got != tc.want {
					t.Fatalf("%s = %v, want %v", k.field, got, tc.want)
				}
				// The other two kinds stay shared: one switch hides one kind only.
				for _, other := range kinds {
					if other.col == k.col {
						continue
					}
					if v := snapshotNumbers(t, db, "household")[other.field]; v != withPartner {
						t.Fatalf("%s should be unaffected by %s: got %v", other.field, k.col, v)
					}
				}
				// scope=me is always only the caller's rows.
				if v := snapshotNumbers(t, db, "me")[k.field]; v != own {
					t.Fatalf("me %s = %v, want %v", k.field, v, own)
				}
			})
		}
	}
}

func TestPG_ListsAndPartnerStatusFollowTheSwitches(t *testing.T) {
	db := scopeTestDB(t)
	off := false

	names := func(out, key string) map[string]bool {
		var m map[string]json.RawMessage
		if err := json.Unmarshal([]byte(out), &m); err != nil {
			t.Fatalf("JSON: %v in %s", err, out)
		}
		var rows []map[string]interface{}
		_ = json.Unmarshal(m[key], &rows)
		got := map[string]bool{}
		for _, r := range rows {
			got[fmt.Sprint(r["name"])] = true
		}
		return got
	}

	// Debts off: Blake's card disappears from get_debts and get_partner_status,
	// Avery's own (including private) stay.
	setBlakePrefs(t, db, "share_debts", &off, nil)
	out, err := getDebts(db, pgAvery, pgHome, nil)
	if err != nil {
		t.Fatalf("getDebts: %v", err)
	}
	d := names(out, "debts")
	if d["Blake card"] || d["Blake private loan"] || !d["Avery card"] || !d["Avery private loan"] {
		t.Fatalf("share_debts off: got %v from %s", d, out)
	}
	out, err = getPartnerStatus(db, pgAvery, pgHome)
	if err != nil {
		t.Fatalf("getPartnerStatus: %v", err)
	}
	if pd := names(out, "shared_debts"); pd["Blake card"] || !pd["Avery card"] {
		t.Fatalf("partner status with share_debts off: %v", pd)
	}
	if ps := names(out, "shared_savings_goals"); !ps["Blake trip fund"] || !ps["Avery trip fund"] {
		t.Fatalf("savings still shared, expected both trip funds: %v", ps)
	}

	// Savings off: same for goals.
	setBlakePrefs(t, db, "share_savings", &off, nil)
	out, err = getSavingsGoals(db, pgAvery, pgHome, nil)
	if err != nil {
		t.Fatalf("getSavingsGoals: %v", err)
	}
	g := names(out, "goals")
	if g["Blake trip fund"] || g["Blake private fund"] || !g["Avery trip fund"] || !g["Avery private fund"] {
		t.Fatalf("share_savings off: got %v from %s", g, out)
	}
	out, _ = getPartnerStatus(db, pgAvery, pgHome)
	if ps := names(out, "shared_savings_goals"); ps["Blake trip fund"] || !ps["Avery trip fund"] {
		t.Fatalf("partner status with share_savings off: %v", ps)
	}
	if pd := names(out, "shared_debts"); !pd["Blake card"] {
		t.Fatalf("debts shared again, expected Blake card: %v", pd)
	}

	// Transactions off: spending-by-category
	// drops Blake's 200.
	setBlakePrefs(t, db, "share_transactions", &off, nil)
	out, err = getSpendingByCategory(db, pgAvery, pgHome, nil)
	if err != nil {
		t.Fatalf("getSpendingByCategory: %v", err)
	}
	var sp struct {
		Categories []struct {
			Total float64 `json:"total"`
		} `json:"categories"`
	}
	_ = json.Unmarshal([]byte(out), &sp)
	if len(sp.Categories) != 1 || sp.Categories[0].Total != 11 {
		t.Fatalf("share_transactions off: spending %s", out)
	}
}

func TestPG_LoadRecentMessages_LongConversationKeepsNewest(t *testing.T) {
	db := scopeTestDB(t)
	const convo = "cccccccc-0000-4000-8000-000000000001"
	// 30 stored messages: user/assistant alternating, then the new user message.
	for i := 1; i <= 31; i++ {
		role := "user"
		if i%2 == 0 {
			role = "assistant"
		}
		mustExec(t, db, `INSERT INTO ai_messages (conversation_id, role, content, created_at)
			VALUES ($1, $2, $3, now() - make_interval(mins => $4))`, convo, role, fmt.Sprintf("message %d", i), 100-i)
	}
	msgs, err := LoadRecentMessages(db, convo, ChatHistoryLimit)
	if err != nil {
		t.Fatalf("LoadRecentMessages: %v", err)
	}
	if n := len(msgs); n == 0 || msgs[n-1].Content != "message 31" || msgs[n-1].Role != "user" {
		t.Fatalf("the message just saved must be last: %+v", msgs)
	}
	if msgs[0].Role != "user" || len(msgs) > ChatHistoryLimit {
		t.Fatalf("window should start with a user message and hold at most %d: first=%+v len=%d", ChatHistoryLimit, msgs[0], len(msgs))
	}
	for i := 1; i < len(msgs); i++ {
		if msgs[i].Role == msgs[i-1].Role {
			t.Fatalf("messages out of order at %d: %+v", i, msgs)
		}
	}
}
