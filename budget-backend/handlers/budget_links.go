package handlers

import "database/sql"

// callerBudgets matches budgets (aliased b) the user in $2 owns or shares through a household.
const callerBudgets = `(b.user_id = $2 OR b.household_id IN (
	SELECT household_id FROM household_members WHERE user_id = $2))`

// budgetBelongsToCaller reports whether the user owns the budget or shares it through a household.
func budgetBelongsToCaller(conn *sql.DB, budgetID any, userID string) bool {
	var ok bool
	_ = conn.QueryRow(`SELECT EXISTS(SELECT 1 FROM budgets b WHERE b.id = $1 AND `+callerBudgets+`)`,
		budgetID, userID).Scan(&ok)
	return ok
}

// unlinkCategoryFromCallerBudgets removes the category's link to the caller's budgets only.
// A built-in category is shared by every household, so another household's link must stay.
func unlinkCategoryFromCallerBudgets(conn *sql.DB, categoryID any, userID string) {
	_, _ = conn.Exec(`
		DELETE FROM budget_categories bc
		USING budgets b
		WHERE b.id = bc.budget_id AND bc.category_id = $1 AND `+callerBudgets,
		categoryID, userID)
}

// linkCategoryToBudget makes budgetID the one budget of the caller's that the category belongs to.
func linkCategoryToBudget(conn *sql.DB, categoryID, budgetID any, userID string) {
	unlinkCategoryFromCallerBudgets(conn, categoryID, userID)
	_, _ = conn.Exec(`
		INSERT INTO budget_categories (budget_id, category_id)
		VALUES ($1, $2)
		ON CONFLICT (budget_id, category_id) DO NOTHING
	`, budgetID, categoryID)
}
