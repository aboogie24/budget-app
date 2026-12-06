package mcpserver

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"

	"github.com/aboogie/budget-backend/db"
	"github.com/lib/pq"
)

// viewScope is what one token may see: its own user's data, plus the data of
// the other members of that user's household that those members share.
//
// It is built from the token's user id and the database only. Tool arguments
// never reach it, so a caller cannot widen it.
type viewScope struct {
	UserID      string
	HouseholdID string // "" for a user who is in no household
	names       map[string]string

	// Partners (never the token's own user) who share each kind of data.
	TxPartners     []string // share_transactions: their transactions and bank balances
	BudgetPartners []string // share_budgets: their budgets and bills marked is_shared

	// Names of partners whose data is left out, so a reader is not misled into
	// taking a partial view for the whole household.
	HiddenTx      []string
	HiddenBudgets []string
}

const displayNameSQL = `COALESCE(NULLIF(TRIM(u.full_name), ''), split_part(u.email, '@', 1))`

// loadScope resolves the household of userID and each partner's sharing flags.
//
// A partner with no sharing_preferences row shares by default, as in the app.
// Where a partner has more than one row (one for this household, one legacy row
// with no household) every row must allow sharing; that is never more
// permissive than the in-app rule in internal/ai/household_scope.go.
func loadScope(ctx context.Context, conn *sql.DB, userID string) (*viewScope, error) {
	sc := &viewScope{
		UserID: userID, names: map[string]string{},
		TxPartners: []string{}, BudgetPartners: []string{},
	}
	sc.HouseholdID = db.ResolveHouseholdID(conn, userID)

	if sc.HouseholdID == "" {
		var name string
		err := conn.QueryRowContext(ctx, `SELECT `+displayNameSQL+` FROM users u WHERE u.id = $1`, userID).Scan(&name)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errors.New("token user no longer exists")
		}
		if err != nil {
			return nil, fmt.Errorf("load user: %w", err)
		}
		sc.names[userID] = name
		return sc, nil
	}

	rows, err := conn.QueryContext(ctx, `
		SELECT hm.user_id::text, `+displayNameSQL+`,
		       COALESCE(bool_and(COALESCE(sp.share_transactions, true)), true),
		       COALESCE(bool_and(COALESCE(sp.share_budgets, true)), true)
		FROM household_members hm
		JOIN users u ON u.id = hm.user_id
		LEFT JOIN sharing_preferences sp ON sp.user_id = hm.user_id
		     AND (sp.household_id::text = $1 OR sp.household_id IS NULL)
		WHERE hm.household_id::text = $1
		GROUP BY hm.user_id, u.full_name, u.email
		ORDER BY hm.user_id`, sc.HouseholdID)
	if err != nil {
		return nil, fmt.Errorf("load household: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		var shareTx, shareBudgets bool
		if err := rows.Scan(&id, &name, &shareTx, &shareBudgets); err != nil {
			return nil, fmt.Errorf("scan household member: %w", err)
		}
		sc.names[id] = name
		if id == userID {
			continue
		}
		if shareTx {
			sc.TxPartners = append(sc.TxPartners, id)
		} else {
			sc.HiddenTx = append(sc.HiddenTx, name)
		}
		if shareBudgets {
			sc.BudgetPartners = append(sc.BudgetPartners, id)
		} else {
			sc.HiddenBudgets = append(sc.HiddenBudgets, name)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if _, ok := sc.names[userID]; !ok {
		return nil, errors.New("token user is not a member of the resolved household")
	}
	return sc, nil
}

// owner labels a row with whose it is.
func (sc *viewScope) owner(userID string) string {
	name := sc.names[userID]
	if name == "" {
		name = "household member"
	}
	if userID == sc.UserID {
		return name + " (you)"
	}
	return name
}

// header is the part every tool result starts with.
func (sc *viewScope) header() map[string]interface{} {
	h := map[string]interface{}{"you": sc.names[sc.UserID]}
	if sc.HouseholdID == "" {
		h["scope"] = "personal (no household)"
		return h
	}
	h["scope"] = "household"
	members := make([]string, 0, len(sc.names))
	for id := range sc.names {
		members = append(members, sc.owner(id))
	}
	sortStrings(members)
	h["members"] = members
	return h
}

// queryArgs numbers placeholders as values are added, so a filter can be
// appended without renumbering the rest.
type queryArgs struct{ vals []interface{} }

func (q *queryArgs) add(v interface{}) string {
	q.vals = append(q.vals, v)
	return fmt.Sprintf("$%d", len(q.vals))
}

// txWhere: the token user's own transactions, plus transactions tagged with
// this household that belong to a partner who shares transactions.
func (sc *viewScope) txWhere(q *queryArgs) string {
	me := q.add(sc.UserID)
	hh := q.add(sc.HouseholdID)
	partners := q.add(pq.Array(sc.TxPartners))
	return "(t.user_id = " + me + " OR (t.household_id::text = " + hh + " AND t.user_id::text = ANY(" + partners + ")))"
}

// sharedWhere: the token user's own budgets or bills (alias b), plus those a
// partner marked is_shared, when that partner shares budgets.
func (sc *viewScope) sharedWhere(q *queryArgs) string {
	me := q.add(sc.UserID)
	partners := q.add(pq.Array(sc.BudgetPartners))
	return "(b.user_id = " + me + " OR (b.is_shared = true AND b.user_id::text = ANY(" + partners + ")))"
}

func round2(v float64) float64 { return math.Round(v*100) / 100 }
