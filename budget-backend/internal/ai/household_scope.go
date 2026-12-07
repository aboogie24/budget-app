package ai

import (
	"encoding/json"
	"strings"
)

// ScopeMe and ScopeHousehold mirror the dashboard Me vs Household toggle.
const (
	ScopeMe        = "me"
	ScopeHousehold = "household"
)

// ParseScope resolves the tool "scope" input. Couples default to household
// (matching the dashboard); solo users always get me. Invalid values fall back
// to the same default.
func ParseScope(raw string, householdID string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	if householdID == "" {
		return ScopeMe
	}
	switch s {
	case ScopeMe, "personal", "mine":
		return ScopeMe
	case ScopeHousehold, "couple", "shared", "we", "":
		return ScopeHousehold
	default:
		return ScopeHousehold
	}
}

// ScopeFromInput extracts an optional "scope" field from a tool's JSON input.
func ScopeFromInput(input json.RawMessage, householdID string) string {
	raw := ""
	if len(input) > 0 {
		var params struct {
			Scope string `json:"scope"`
		}
		if err := json.Unmarshal(input, &params); err == nil {
			raw = params.Scope
		}
	}
	return ParseScope(raw, householdID)
}

// partnerShareSubquery returns a SQL fragment selecting the user_ids of the
// OTHER members of the household who share the given kind of data
// (share_transactions, share_budgets, share_debts, share_savings).
//
// A partner with no sharing_preferences row shares by default, as in the app.
// Where a partner has more than one row (one for this household, one legacy row
// with no household) EVERY row must allow sharing — the same reading as
// internal/mcpserver/scope.go, so one switched-off row is always enough to hide.
func partnerShareSubquery(prefColumn string, hhPlaceholder, userPlaceholder string) string {
	return "(SELECT hm.user_id FROM household_members hm" +
		" WHERE hm.household_id::text = " + hhPlaceholder +
		" AND hm.user_id != " + userPlaceholder +
		" AND NOT EXISTS (SELECT 1 FROM sharing_preferences sp" +
		" WHERE sp.user_id = hm.user_id" +
		" AND (sp.household_id::text = " + hhPlaceholder + " OR sp.household_id IS NULL)" +
		" AND COALESCE(sp." + prefColumn + ", true) = false))"
}

// partnerRowsWhere is the shared shape of every "household" predicate for
// transactions, debts and savings: the caller's own rows (never filtered), plus
// rows tagged with this household that belong to a partner who shares that
// kind of data.
func partnerRowsWhere(alias, prefColumn, userPlaceholder, hhPlaceholder string) string {
	return "(" + alias + ".user_id = " + userPlaceholder +
		" OR (" + alias + ".household_id::text = " + hhPlaceholder +
		" AND " + alias + ".user_id IN " +
		partnerShareSubquery(prefColumn, hhPlaceholder, userPlaceholder) + "))"
}

// txScopeWhere is the transaction visibility predicate. Solo / Me: the caller's
// rows. Household: the caller's rows, plus household-tagged rows of a partner
// whose share_transactions is on. This is deliberately stricter than the
// dashboard's GetTransactions, which shows every household-tagged row.
func txScopeWhere(scope, userPlaceholder, hhPlaceholder string, hasHousehold bool) string {
	if !hasHousehold || scope == ScopeMe {
		return "t.user_id = " + userPlaceholder
	}
	return partnerRowsWhere("t", "share_transactions", userPlaceholder, hhPlaceholder)
}

// budgetScopeWhere mirrors GetBudgetsByUser: own budgets, plus partner budgets
// that are is_shared and the partner opted into share_budgets.
func budgetScopeWhere(scope, userPlaceholder, hhPlaceholder string, hasHousehold bool) string {
	if !hasHousehold || scope == ScopeMe {
		return "b.user_id = " + userPlaceholder
	}
	return "(b.user_id = " + userPlaceholder +
		" OR (b.is_shared = true AND b.user_id IN " +
		partnerShareSubquery("share_budgets", hhPlaceholder, userPlaceholder) + "))"
}

// debtScopeWhere: Me is the caller's debts. Household is the caller's debts
// plus household-tagged debts of a partner whose share_debts is on. Stricter
// than GET /auth/households/summary, which sums every household-tagged debt.
func debtScopeWhere(scope, userPlaceholder, hhPlaceholder string, hasHousehold bool) string {
	if !hasHousehold || scope == ScopeMe {
		return "d.user_id = " + userPlaceholder
	}
	return partnerRowsWhere("d", "share_debts", userPlaceholder, hhPlaceholder)
}

// savingsScopeWhere: Me is the caller's goals. Household is the caller's goals
// plus household-tagged goals of a partner whose share_savings is on. Stricter
// than GET /auth/households/summary, which sums every household-tagged goal.
func savingsScopeWhere(scope, userPlaceholder, hhPlaceholder string, hasHousehold bool) string {
	if !hasHousehold || scope == ScopeMe {
		return "g.user_id = " + userPlaceholder
	}
	return partnerRowsWhere("g", "share_savings", userPlaceholder, hhPlaceholder)
}

// billsScopeWhere mirrors ListBills (share_budgets gate + is_shared).
func billsScopeWhere(scope, userPlaceholder, hhPlaceholder string, hasHousehold bool) string {
	if !hasHousehold || scope == ScopeMe {
		return "b.user_id = " + userPlaceholder
	}
	return "(b.user_id = " + userPlaceholder +
		" OR (b.is_shared = true AND b.user_id IN " +
		partnerShareSubquery("share_budgets", hhPlaceholder, userPlaceholder) + "))"
}

// scopeMeta adds Me-vs-Household labeling to a tool result map.
func scopeMeta(scope, householdID string) map[string]interface{} {
	meta := map[string]interface{}{
		"scope": scope,
	}
	if householdID != "" {
		meta["household_id"] = householdID
		meta["scope_note"] = "scope=household is your own data plus what your partner shares: their transactions (share_transactions), budgets and bills marked shared (share_budgets), debts (share_debts) and savings goals (share_savings). A partner who switched one of these off is left out, so totals can be lower than the dashboard Household view. scope=me is only yours."
	} else {
		meta["scope_note"] = "Solo user — personal scope only."
	}
	return meta
}

// debtSavingsArgs returns (userPlaceholder, hhPlaceholder, args) for debt and
// savings queries. Household scope binds the caller ($1) and the household
// ($2); Me scope binds only the caller.
func debtSavingsArgs(scope, userID, householdID string, hasHousehold bool) (userP, hhP string, args []interface{}) {
	if hasHousehold && scope == ScopeHousehold {
		return "$1", "$2", []interface{}{userID, householdID}
	}
	return "$1", "$2", []interface{}{userID}
}
