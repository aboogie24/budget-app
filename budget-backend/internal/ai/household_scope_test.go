package ai

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestParseScopeDefaults(t *testing.T) {
	if got := ParseScope("", ""); got != ScopeMe {
		t.Fatalf("solo default: got %q want %q", got, ScopeMe)
	}
	if got := ParseScope("", "hh-1"); got != ScopeHousehold {
		t.Fatalf("couple default: got %q want %q", got, ScopeHousehold)
	}
	if got := ParseScope("me", "hh-1"); got != ScopeMe {
		t.Fatalf("explicit me: got %q", got)
	}
	if got := ParseScope("household", "hh-1"); got != ScopeHousehold {
		t.Fatalf("explicit household: got %q", got)
	}
	if got := ParseScope("personal", "hh-1"); got != ScopeMe {
		t.Fatalf("personal alias: got %q", got)
	}
	// Solo always me even if client asks for household.
	if got := ParseScope("household", ""); got != ScopeMe {
		t.Fatalf("solo force-me: got %q", got)
	}
}

func TestScopeFromInput(t *testing.T) {
	raw, _ := json.Marshal(map[string]string{"scope": "me"})
	if got := ScopeFromInput(raw, "hh"); got != ScopeMe {
		t.Fatalf("got %q", got)
	}
	if got := ScopeFromInput(nil, "hh"); got != ScopeHousehold {
		t.Fatalf("nil input couple default: got %q", got)
	}
}

func TestPartnerShareSubqueryUsesPrefColumn(t *testing.T) {
	q := partnerShareSubquery("share_transactions", "$2", "$1")
	if !strings.Contains(q, "share_transactions") {
		t.Fatalf("missing pref column: %s", q)
	}
	if !strings.Contains(q, "sharing_preferences") {
		t.Fatalf("missing sharing_preferences join: %s", q)
	}
	if !strings.Contains(q, "household_members") {
		t.Fatalf("missing household_members: %s", q)
	}
}

func TestTxScopeWhereMeVsHousehold(t *testing.T) {
	me := txScopeWhere(ScopeMe, "$1", "$2", true)
	if me != "t.user_id = $1" {
		t.Fatalf("me scope must be the caller's rows only: %s", me)
	}
	hh := txScopeWhere(ScopeHousehold, "$1", "$2", true)
	if !strings.Contains(hh, "share_transactions") {
		t.Fatalf("household scope must gate on share_transactions: %s", hh)
	}
	// A household tag alone must never be enough: the tag has to be ANDed with
	// the partner-shares check, not ORed beside it.
	if strings.Contains(hh, "OR t.household_id::text = $2 OR") {
		t.Fatalf("household-tagged rows must not bypass share_transactions: %s", hh)
	}
	if !strings.Contains(hh, "(t.household_id::text = $2 AND t.user_id IN (SELECT hm.user_id") {
		t.Fatalf("partner rows need household tag AND sharing partner: %s", hh)
	}
}

func TestBudgetGatesKeepSharePrefs(t *testing.T) {
	b := budgetScopeWhere(ScopeHousehold, "$1", "$2", true)
	if !strings.Contains(b, "share_budgets") || !strings.Contains(b, "is_shared") {
		t.Fatalf("budget gate: %s", b)
	}
}

func TestDebtSavingsHouseholdGatedBySharePrefs(t *testing.T) {
	d := debtScopeWhere(ScopeHousehold, "$1", "$2", true)
	if !strings.HasPrefix(d, "(d.user_id = $1 OR (d.household_id::text = $2 AND d.user_id IN ") ||
		!strings.Contains(d, "sp.share_debts") {
		t.Fatalf("household debt must be own rows OR tagged rows of a partner sharing debts: %s", d)
	}
	s := savingsScopeWhere(ScopeHousehold, "$1", "$2", true)
	if !strings.HasPrefix(s, "(g.user_id = $1 OR (g.household_id::text = $2 AND g.user_id IN ") ||
		!strings.Contains(s, "sp.share_savings") {
		t.Fatalf("household savings must be own rows OR tagged rows of a partner sharing savings: %s", s)
	}
	if meD := debtScopeWhere(ScopeMe, "$1", "$2", true); meD != "d.user_id = $1" {
		t.Fatalf("me debt: %q", meD)
	}
	if meS := savingsScopeWhere(ScopeMe, "$1", "$2", true); meS != "g.user_id = $1" {
		t.Fatalf("me savings: %q", meS)
	}
	// Solo users never get a partner clause, whatever scope is asked for.
	if solo := debtScopeWhere(ScopeHousehold, "$1", "$2", false); solo != "d.user_id = $1" {
		t.Fatalf("solo debt: %q", solo)
	}
}

func TestPartnerShareSubqueryNeedsEveryRowToAllow(t *testing.T) {
	q := partnerShareSubquery("share_debts", "$2", "$1")
	// One switched-off row (household row or legacy NULL-household row) hides
	// the partner — same reading as internal/mcpserver/scope.go.
	for _, want := range []string{
		"NOT EXISTS (SELECT 1 FROM sharing_preferences sp",
		"(sp.household_id::text = $2 OR sp.household_id IS NULL)",
		"COALESCE(sp.share_debts, true) = false",
		"hm.user_id != $1",
	} {
		if !strings.Contains(q, want) {
			t.Fatalf("missing %q in %s", want, q)
		}
	}
}

func TestDebtSavingsArgsBindUserAndHousehold(t *testing.T) {
	userP, hhP, args := debtSavingsArgs(ScopeHousehold, "u1", "hh1", true)
	if userP != "$1" || hhP != "$2" || len(args) != 2 || args[0] != "u1" || args[1] != "hh1" {
		t.Fatalf("household bind: userP=%s hhP=%s args=%v", userP, hhP, args)
	}
	userP, _, args = debtSavingsArgs(ScopeMe, "u1", "hh1", true)
	if userP != "$1" || len(args) != 1 || args[0] != "u1" {
		t.Fatalf("me bind: userP=%s args=%v", userP, args)
	}
}

func TestScopeMetaNamesEverySharingSwitch(t *testing.T) {
	meta := scopeMeta(ScopeHousehold, "hh-1")
	note, _ := meta["scope_note"].(string)
	for _, flag := range []string{"share_transactions", "share_budgets", "share_debts", "share_savings"} {
		if !strings.Contains(note, flag) {
			t.Fatalf("scope_note should name %s: %s", flag, note)
		}
	}
}
