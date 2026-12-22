package ai

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/internal/categories"
)

// Write actions added for assistants that reach CoupleFlow from outside (the
// /mcp endpoint). They follow the rules of the app's own HTTP handlers, which
// this package cannot import (handlers depends on it):
//
//	set_budget_amount        handlers.UpdateBudgetAmount
//	set_category_limit       handlers.UpdateCategory (limit only)
//	create_bill              handlers.CreateBill
//	set_transaction_category handlers.SetTransactionCategory (one row, no rule learning)
//
// None of them is offered to the in-app advisor's model. They are still listed
// in MutatingTools, so a call to one from the chat would wait for approval
// like every other write.

// ErrActionRefused wraps a refusal whose text is meant for the person (or the
// assistant) who asked: not found, not allowed, not valid.
var ErrActionRefused = errors.New("refused")

func refuse(format string, a ...interface{}) error {
	return fmt.Errorf("%w: %s", ErrActionRefused, fmt.Sprintf(format, a...))
}

// RefusalText returns the message of a refusal, or "" for any other error.
func RefusalText(err error) string {
	if err == nil || !errors.Is(err, ErrActionRefused) {
		return ""
	}
	return strings.TrimPrefix(err.Error(), ErrActionRefused.Error()+": ")
}

// rowAccess mirrors handlers.ownershipCheck (sharedOnly=false) and
// handlers.householdAccessCheck (sharedOnly=true): the owner may always act; a
// member of the row's household may act too, for sharedOnly tables only when
// the row is marked is_shared. table is one of a fixed set of names, never input.
func rowAccess(conn *sql.DB, table, id, userID string, sharedOnly bool) (found, allowed bool, err error) {
	sharedCol := "true"
	if sharedOnly {
		sharedCol = "COALESCE(is_shared, false)"
	}
	var ownerID string
	var hhID sql.NullString
	var shared bool
	err = conn.QueryRow(`SELECT user_id::text, household_id::text, `+sharedCol+` FROM `+table+` WHERE id::text = $1`, id).
		Scan(&ownerID, &hhID, &shared)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, err
	}
	if ownerID == userID {
		return true, true, nil
	}
	if shared && hhID.Valid && hhID.String != "" {
		var n int
		if err := conn.QueryRow(`SELECT COUNT(*) FROM household_members WHERE household_id::text = $1 AND user_id = $2`,
			hhID.String, userID).Scan(&n); err != nil {
			return true, false, err
		}
		return true, n > 0, nil
	}
	return true, false, nil
}

// ── set_budget_amount ────────────────────────────────────────────

type setBudgetAmountParams struct {
	BudgetID string  `json:"budget_id"`
	Amount   float64 `json:"amount"`
}

// budgetForChange checks that userID may change the budget and returns what it is now.
func budgetForChange(conn *sql.DB, userID string, p setBudgetAmountParams) (name, frequency string, current float64, err error) {
	if strings.TrimSpace(p.BudgetID) == "" {
		return "", "", 0, refuse("budget_id is required")
	}
	if p.Amount <= 0 {
		return "", "", 0, refuse("amount must be greater than zero")
	}
	found, allowed, aerr := rowAccess(conn, "budgets", p.BudgetID, userID, true)
	if aerr != nil {
		return "", "", 0, aerr
	}
	if !found || !allowed {
		return "", "", 0, refuse("no budget with that id that you can change")
	}
	err = conn.QueryRow(`SELECT name, COALESCE(NULLIF(frequency, ''), 'monthly'), amount FROM budgets WHERE id::text = $1`, p.BudgetID).
		Scan(&name, &frequency, &current)
	return name, frequency, current, err
}

func setBudgetAmountTool(conn *sql.DB, userID, householdID string, input json.RawMessage) (string, error) {
	var p setBudgetAmountParams
	if err := json.Unmarshal(input, &p); err != nil {
		return "", refuse("set_budget_amount: arguments are not valid")
	}
	name, frequency, before, err := budgetForChange(conn, userID, p)
	if err != nil {
		return "", err
	}
	if _, err := conn.Exec(`UPDATE budgets SET amount = $1, updated_at = NOW(), updated_by = $3 WHERE id::text = $2`,
		p.Amount, p.BudgetID, userID); err != nil {
		log.Printf("set_budget_amount update error: %v", err)
		return "", fmt.Errorf("set_budget_amount: update failed")
	}
	recordAIActivity(conn, householdID, userID, "budget_updated", p.BudgetID, "budget", p.Amount,
		fmt.Sprintf("An assistant changed budget %q from $%.2f to $%.2f", name, before, p.Amount))
	out, _ := json.Marshal(map[string]interface{}{
		"budget_id": p.BudgetID, "name": name, "frequency": frequency,
		"amount_before": before, "amount": p.Amount, "visible_at": "Budget tab",
	})
	return string(out), nil
}

// ── set_category_limit ───────────────────────────────────────────

type setCategoryLimitParams struct {
	CategoryName string   `json:"category_name"`
	Type         string   `json:"type"`
	LimitAmount  *float64 `json:"limit_amount"`
}

type categoryRef struct {
	ID, Name, Type string
	System         bool
	Limit          float64
}

// categoryForChange finds a category userID may change by exact name (case
// ignored): a built-in one, their own, or one owned by someone in their
// household, the same reach as handlers.categoryAccess. Their own wins a tie.
func categoryForChange(conn *sql.DB, userID, householdID, name, catType string) (categoryRef, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return categoryRef{}, refuse("category_name is required")
	}
	if catType != "" && catType != "expense" && catType != "income" {
		return categoryRef{}, refuse("type must be expense or income")
	}
	var c categoryRef
	var owner sql.NullString
	err := conn.QueryRow(`
		SELECT c.id::text, c.name, c.type, c.user_id::text, COALESCE(c.limit_amount, 0)
		FROM categories c
		WHERE LOWER(c.name) = LOWER($2) AND ($3 = '' OR c.type = $3)
		  AND (c.user_id IS NULL OR c.user_id = $1 OR c.user_id IN (
		        SELECT theirs.user_id FROM household_members mine
		        JOIN household_members theirs ON theirs.household_id = mine.household_id
		        WHERE mine.user_id = $1))
		ORDER BY (c.user_id = $1) DESC NULLS LAST, (c.user_id IS NOT NULL) DESC, c.id
		LIMIT 1`, userID, name, catType).Scan(&c.ID, &c.Name, &c.Type, &owner, &c.Limit)
	if errors.Is(err, sql.ErrNoRows) {
		return categoryRef{}, refuse("no category named %q", name)
	}
	if err != nil {
		return categoryRef{}, err
	}
	c.System = !owner.Valid || owner.String == ""
	if c.System {
		// A built-in category keeps its limit per household.
		c.Limit = 0
		if householdID != "" {
			_ = conn.QueryRow(`SELECT COALESCE(limit_amount, 0) FROM household_category_settings
				WHERE household_id::text = $1 AND category_id::text = $2`, householdID, c.ID).Scan(&c.Limit)
		}
	}
	return c, nil
}

func setCategoryLimitTool(conn *sql.DB, userID, householdID string, input json.RawMessage) (string, error) {
	var p setCategoryLimitParams
	if err := json.Unmarshal(input, &p); err != nil {
		return "", refuse("set_category_limit: arguments are not valid")
	}
	if p.LimitAmount == nil || *p.LimitAmount < 0 {
		return "", refuse("limit_amount is required and cannot be negative (0 removes the limit)")
	}
	c, err := categoryForChange(conn, userID, householdID, p.CategoryName, p.Type)
	if err != nil {
		return "", err
	}
	if c.System {
		hh, herr := db.EnsureHouseholdForUser(conn, userID)
		if herr != nil {
			log.Printf("set_category_limit household error: %v", herr)
			return "", fmt.Errorf("set_category_limit: update failed")
		}
		_, err = conn.Exec(`
			INSERT INTO household_category_settings AS hcs (household_id, category_id, limit_amount, rollover_enabled)
			VALUES ($1, $2, $3::numeric, FALSE)
			ON CONFLICT (household_id, category_id) DO UPDATE
			SET limit_amount = $3::numeric, updated_at = NOW()`, hh, c.ID, *p.LimitAmount)
	} else {
		_, err = conn.Exec(`UPDATE categories SET limit_amount = $1 WHERE id::text = $2`, *p.LimitAmount, c.ID)
	}
	if err != nil {
		log.Printf("set_category_limit update error: %v", err)
		return "", fmt.Errorf("set_category_limit: update failed")
	}
	recordAIActivity(conn, householdID, userID, "category_limit_updated", c.ID, "category", *p.LimitAmount,
		fmt.Sprintf("An assistant set the monthly limit for %q to $%.2f (was $%.2f)", c.Name, *p.LimitAmount, c.Limit))
	out, _ := json.Marshal(map[string]interface{}{
		"category_id": c.ID, "category": c.Name, "type": c.Type,
		"limit_before": c.Limit, "limit_amount": *p.LimitAmount, "visible_at": "Settings → Categories",
	})
	return string(out), nil
}

// ── create_bill ──────────────────────────────────────────────────

var billFrequencies = map[string]bool{"weekly": true, "biweekly": true, "monthly": true, "quarterly": true, "yearly": true}

func createBillTool(conn *sql.DB, userID, householdID string, input json.RawMessage) (string, error) {
	var p struct {
		Name      string  `json:"name"`
		AmountDue float64 `json:"amount_due"`
		DueDay    int     `json:"due_day"`
		Frequency string  `json:"frequency"`
		Payee     string  `json:"payee"`
		IsAutopay bool    `json:"is_autopay"`
		IsShared  *bool   `json:"is_shared"`
	}
	if err := json.Unmarshal(input, &p); err != nil {
		return "", refuse("create_bill: arguments are not valid")
	}
	p.Name = strings.TrimSpace(p.Name)
	if p.Name == "" {
		return "", refuse("name is required")
	}
	if p.AmountDue <= 0 {
		return "", refuse("amount_due must be greater than zero")
	}
	if p.DueDay < 1 || p.DueDay > 31 {
		return "", refuse("due_day must be between 1 and 31")
	}
	if p.Frequency == "" {
		p.Frequency = "monthly"
	}
	if !billFrequencies[p.Frequency] {
		return "", refuse("frequency must be weekly, biweekly, monthly, quarterly or yearly")
	}
	shared := householdID != ""
	if p.IsShared != nil {
		shared = *p.IsShared
	}
	if shared && householdID == "" {
		return "", refuse("join or create a household before creating shared items")
	}
	var hhVal, payee, catVal interface{}
	if householdID != "" {
		hhVal = householdID
	}
	if s := strings.TrimSpace(p.Payee); s != "" {
		payee = s
	}
	// Suggest a category from the bill's name, as the app does.
	if catID, _, _, _ := categories.ResolveCategory(conn, userID, householdID, p.Name, nil); catID != "" {
		catVal = catID
	}

	var billID string
	err := conn.QueryRow(`
		INSERT INTO bills (id, user_id, household_id, name, amount_due, due_day, frequency, payee, category_id, is_autopay, is_shared)
		VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		RETURNING id::text`, userID, hhVal, p.Name, p.AmountDue, p.DueDay, p.Frequency, payee, catVal, p.IsAutopay, shared).Scan(&billID)
	if err != nil {
		log.Printf("create_bill insert error: %v", err)
		return "", fmt.Errorf("create_bill: save failed")
	}
	recordAIActivity(conn, householdID, userID, "bill_created", billID, "bill", p.AmountDue,
		fmt.Sprintf("An assistant added bill %q ($%.2f, due day %d, %s)", p.Name, p.AmountDue, p.DueDay, p.Frequency))
	out, _ := json.Marshal(map[string]interface{}{
		"bill_id": billID, "name": p.Name, "amount_due": p.AmountDue, "due_day": p.DueDay,
		"frequency": p.Frequency, "is_autopay": p.IsAutopay, "is_shared": shared, "visible_at": "Bills",
	})
	return string(out), nil
}

// ── set_transaction_category ─────────────────────────────────────

func setTransactionCategoryTool(conn *sql.DB, userID, householdID string, input json.RawMessage) (string, error) {
	var p struct {
		TransactionID string `json:"transaction_id"`
		CategoryName  string `json:"category_name"`
	}
	if err := json.Unmarshal(input, &p); err != nil {
		return "", refuse("set_transaction_category: arguments are not valid")
	}
	if strings.TrimSpace(p.TransactionID) == "" {
		return "", refuse("transaction_id is required")
	}
	found, allowed, err := rowAccess(conn, "transactions", p.TransactionID, userID, false)
	if err != nil {
		return "", err
	}
	if !found || !allowed {
		return "", refuse("no transaction with that id that you can change")
	}
	c, err := categoryForChange(conn, userID, householdID, p.CategoryName, "")
	if err != nil {
		return "", err
	}
	// Same columns as the app's own edit. Unlike the app, no merchant rule is
	// learned and no other transaction is touched: one call changes one row.
	var before string
	err = conn.QueryRow(`
		WITH old AS (
			SELECT COALESCE(oc.name, NULLIF(t.category_name, ''), 'Uncategorized') AS name
			FROM transactions t LEFT JOIN categories oc ON oc.id = t.category_id WHERE t.id::text = $2
		)
		UPDATE transactions t
		SET category_id = $1::uuid, category_name = $3, user_verified = true,
		    match_confidence = 'exact', updated_at = NOW()
		FROM old
		WHERE t.id::text = $2
		RETURNING old.name`, c.ID, p.TransactionID, c.Name).Scan(&before)
	if err != nil {
		log.Printf("set_transaction_category update error: %v", err)
		return "", fmt.Errorf("set_transaction_category: update failed")
	}
	recordAIActivity(conn, householdID, userID, "transactions_categorized", c.ID, "category", 0,
		fmt.Sprintf("An assistant moved a transaction from %q to %q", before, c.Name))
	out, _ := json.Marshal(map[string]interface{}{
		"transaction_id": p.TransactionID, "category_before": before, "category": c.Name, "visible_at": "Transactions",
	})
	return string(out), nil
}

// DescribeAction says, for the approval card, what a queued call would do,
// naming the thing it changes and its value now. For the two calls that change
// an existing value it also checks, before anything is queued, that the caller
// may make the change; a refusal (see RefusalText) means nothing should be queued.
func DescribeAction(conn *sql.DB, userID, householdID, toolName string, input json.RawMessage) (string, error) {
	switch toolName {
	case "set_budget_amount":
		var p setBudgetAmountParams
		if err := json.Unmarshal(input, &p); err != nil {
			return "", refuse("arguments are not valid")
		}
		name, frequency, before, err := budgetForChange(conn, userID, p)
		if err != nil {
			return "", err
		}
		return fmt.Sprintf("Change the %s budget %q from $%.2f to $%.2f", frequency, name, before, p.Amount), nil
	case "set_category_limit":
		var p setCategoryLimitParams
		if err := json.Unmarshal(input, &p); err != nil {
			return "", refuse("arguments are not valid")
		}
		if p.LimitAmount == nil || *p.LimitAmount < 0 {
			return "", refuse("limit_amount is required and cannot be negative (0 removes the limit)")
		}
		c, err := categoryForChange(conn, userID, householdID, p.CategoryName, p.Type)
		if err != nil {
			return "", err
		}
		if *p.LimitAmount == 0 {
			return fmt.Sprintf("Remove the monthly limit for %q (now $%.2f)", c.Name, c.Limit), nil
		}
		return fmt.Sprintf("Set the monthly limit for %q to $%.2f (now $%.2f)", c.Name, *p.LimitAmount, c.Limit), nil
	case "update_savings_goal":
		// Name the goal, so the record does not just say "a goal". A goal the
		// caller cannot see keeps the plain wording; the executor then refuses it.
		var p struct {
			GoalID       string   `json:"goal_id"`
			AddAmount    float64  `json:"add_amount"`
			TargetAmount *float64 `json:"target_amount"`
			TargetDate   string   `json:"target_date"`
		}
		var name string
		if json.Unmarshal(input, &p) != nil || conn.QueryRow(`
			SELECT name FROM savings_goals
			WHERE id::text = $1 AND (user_id::text = $2 OR ($3 <> '' AND household_id::text = $3))`,
			p.GoalID, userID, householdID).Scan(&name) != nil {
			break
		}
		switch {
		case p.AddAmount > 0:
			return fmt.Sprintf("Add $%.2f to savings goal %q", p.AddAmount, name), nil
		case p.AddAmount < 0:
			return fmt.Sprintf("Take $%.2f out of savings goal %q", -p.AddAmount, name), nil
		}
		parts := []string{}
		if p.TargetAmount != nil {
			parts = append(parts, fmt.Sprintf("target to $%.2f", *p.TargetAmount))
		}
		if p.TargetDate != "" {
			parts = append(parts, "date to "+p.TargetDate)
		}
		return fmt.Sprintf("Change savings goal %q: %s", name, strings.Join(parts, ", ")), nil
	}
	return SummarizeAction(toolName, input), nil
}
