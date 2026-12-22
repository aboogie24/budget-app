package mcpwrite

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"github.com/aboogie/budget-backend/internal/mcpserver"
	"github.com/google/uuid"
)

var (
	obj  = mcpserver.ObjectSchema
	str  = mcpserver.StrProp
	bad  = mcpserver.BadArg
	args = mcpserver.DecodeArgs
)

func num(desc string) map[string]interface{} {
	return map[string]interface{}{"type": "number", "description": desc}
}
func boolean(desc string) map[string]interface{} {
	return map[string]interface{}{"type": "boolean", "description": desc}
}
func enum(desc string, values ...string) map[string]interface{} {
	return map[string]interface{}{"type": "string", "enum": values, "description": desc}
}

func checkName(field, v string) (string, error) {
	v = strings.Join(strings.Fields(v), " ")
	if v == "" {
		return "", bad("%s is required", field)
	}
	if len([]rune(v)) > maxNameLen {
		return "", bad("%s can be at most %d characters", field, maxNameLen)
	}
	return v, nil
}

func checkAmount(field string, v float64) error {
	if v <= 0 {
		return bad("%s must be greater than zero", field)
	}
	if v > maxAmount {
		return bad("%s is too large", field)
	}
	return nil
}

func checkDate(field, v string) error {
	if _, err := time.Parse("2006-01-02", v); err != nil {
		return bad("%s must be a date like 2027-01-31", field)
	}
	return nil
}

func checkID(field, v string) error {
	if _, err := uuid.Parse(strings.TrimSpace(v)); err != nil {
		return bad("%s must be an id as returned by the read tools", field)
	}
	return nil
}

func oneOf(field, v string, allowed ...string) error {
	for _, a := range allowed {
		if v == a {
			return nil
		}
	}
	return bad("%s must be one of: %s", field, strings.Join(allowed, ", "))
}

// writeTools is the complete list of changes an outside assistant can make or
// propose. There is no delete, and nothing that touches bank links, sign-in,
// household membership, invites or sharing settings.
var writeTools = []writeTool{
	{
		name: "create_goal", title: "Create a savings goal",
		description: "Create a savings goal with a target amount and, optionally, a date. It is shared with the partner unless is_shared is false.",
		schema: obj(map[string]interface{}{
			"name":           str("Name of the goal, for example \"Holiday fund\"."),
			"target_amount":  num("Total amount to save."),
			"target_date":    str("Date to reach it by, YYYY-MM-DD. Optional."),
			"current_amount": num("Amount already saved. Default 0."),
			"is_shared":      boolean("Whether the partner sees it. Default true when the person has a household."),
		}, "name", "target_amount"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				Name          string  `json:"name"`
				TargetAmount  float64 `json:"target_amount"`
				TargetDate    string  `json:"target_date,omitempty"`
				CurrentAmount float64 `json:"current_amount,omitempty"`
				IsShared      *bool   `json:"is_shared,omitempty"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			var err error
			if a.Name, err = checkName("name", a.Name); err != nil {
				return "", nil, err
			}
			if err := checkAmount("target_amount", a.TargetAmount); err != nil {
				return "", nil, err
			}
			if a.CurrentAmount < 0 || a.CurrentAmount > maxAmount {
				return "", nil, bad("current_amount cannot be negative or that large")
			}
			if a.TargetDate != "" {
				if err := checkDate("target_date", a.TargetDate); err != nil {
					return "", nil, err
				}
			}
			return "create_savings_goal", a, nil
		},
	},
	{
		name: "update_goal", title: "Change a savings goal's target",
		description: "Change the target amount or target date of a savings goal. Get the goal's id from get_goals. To add money use contribute_to_goal.",
		schema: obj(map[string]interface{}{
			"goal_id":       str("Id of the goal, from get_goals."),
			"target_amount": num("New total target."),
			"target_date":   str("New target date, YYYY-MM-DD."),
		}, "goal_id"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				GoalID       string   `json:"goal_id"`
				TargetAmount *float64 `json:"target_amount,omitempty"`
				TargetDate   string   `json:"target_date,omitempty"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			if err := checkID("goal_id", a.GoalID); err != nil {
				return "", nil, err
			}
			if a.TargetAmount == nil && a.TargetDate == "" {
				return "", nil, bad("give target_amount, target_date or both")
			}
			if a.TargetAmount != nil {
				if err := checkAmount("target_amount", *a.TargetAmount); err != nil {
					return "", nil, err
				}
			}
			if a.TargetDate != "" {
				if err := checkDate("target_date", a.TargetDate); err != nil {
					return "", nil, err
				}
			}
			return "update_savings_goal", a, nil
		},
	},
	{
		name: "contribute_to_goal", title: "Add money to a savings goal",
		description: "Record money put towards a savings goal (or, with a negative amount, taken out of it). This records progress only: it moves no money. " +
			"A goal linked to a bank account cannot be changed this way.",
		schema: obj(map[string]interface{}{
			"goal_id": str("Id of the goal, from get_goals."),
			"amount":  num("Amount to add; negative to take out. The saved amount never goes below zero."),
		}, "goal_id", "amount"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				GoalID string  `json:"goal_id"`
				Amount float64 `json:"amount"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			if err := checkID("goal_id", a.GoalID); err != nil {
				return "", nil, err
			}
			if a.Amount == 0 || a.Amount > maxAmount || a.Amount < -maxAmount {
				return "", nil, bad("amount must not be zero, or that large")
			}
			return "update_savings_goal", map[string]interface{}{"goal_id": a.GoalID, "add_amount": a.Amount}, nil
		},
	},
	{
		name: "create_category", title: "Create a category",
		description: "Create a transaction category, optionally under an existing parent category. Refused if a category of that name and type already exists.",
		schema: obj(map[string]interface{}{
			"name":        str("Name of the category, for example \"Pet care\"."),
			"type":        enum("Default expense.", "expense", "income"),
			"parent_name": str("Name of an existing category to put it under. Optional."),
		}, "name"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				Name       string `json:"name"`
				Type       string `json:"type,omitempty"`
				ParentName string `json:"parent_name,omitempty"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			var err error
			if a.Name, err = checkName("name", a.Name); err != nil {
				return "", nil, err
			}
			if a.Type == "" {
				a.Type = "expense"
			}
			if err := oneOf("type", a.Type, "expense", "income"); err != nil {
				return "", nil, err
			}
			if a.ParentName != "" {
				if a.ParentName, err = checkName("parent_name", a.ParentName); err != nil {
					return "", nil, err
				}
			}
			return "create_category", a, nil
		},
	},
	{
		name: "set_transaction_category", title: "Recategorise a transaction",
		description: "Move one transaction to an existing category. Get the transaction's id from get_transactions. " +
			"Changes that one transaction only; the previous category is returned.",
		schema: obj(map[string]interface{}{
			"transaction_id": str("Id of the transaction, from get_transactions."),
			"category_name":  str("Exact name of an existing category."),
		}, "transaction_id", "category_name"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				TransactionID string `json:"transaction_id"`
				CategoryName  string `json:"category_name"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			if err := checkID("transaction_id", a.TransactionID); err != nil {
				return "", nil, err
			}
			var err error
			if a.CategoryName, err = checkName("category_name", a.CategoryName); err != nil {
				return "", nil, err
			}
			return "set_transaction_category", a, nil
		},
	},
	{
		name: "add_bill", title: "Add a recurring bill",
		description: "Add a recurring bill: what it is, how much, and the day it is due. It is shared with the partner unless is_shared is false. This pays nothing.",
		schema: obj(map[string]interface{}{
			"name":       str("Name of the bill, for example \"Internet\"."),
			"amount_due": num("Amount due each time."),
			"due_day":    map[string]interface{}{"type": "integer", "minimum": 1, "maximum": 31, "description": "Day of the month it is due."},
			"frequency":  enum("Default monthly.", "weekly", "biweekly", "monthly", "quarterly", "yearly"),
			"payee":      str("Who is paid. Optional."),
			"is_autopay": boolean("Whether it is paid automatically. Default false."),
			"is_shared":  boolean("Whether the partner sees it. Default true when the person has a household."),
		}, "name", "amount_due", "due_day"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				Name      string  `json:"name"`
				AmountDue float64 `json:"amount_due"`
				DueDay    int     `json:"due_day"`
				Frequency string  `json:"frequency,omitempty"`
				Payee     string  `json:"payee,omitempty"`
				IsAutopay bool    `json:"is_autopay,omitempty"`
				IsShared  *bool   `json:"is_shared,omitempty"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			var err error
			if a.Name, err = checkName("name", a.Name); err != nil {
				return "", nil, err
			}
			if err := checkAmount("amount_due", a.AmountDue); err != nil {
				return "", nil, err
			}
			if a.DueDay < 1 || a.DueDay > 31 {
				return "", nil, bad("due_day must be between 1 and 31")
			}
			if a.Frequency == "" {
				a.Frequency = "monthly"
			}
			if err := oneOf("frequency", a.Frequency, "weekly", "biweekly", "monthly", "quarterly", "yearly"); err != nil {
				return "", nil, err
			}
			if len([]rune(a.Payee)) > maxNameLen {
				return "", nil, bad("payee can be at most %d characters", maxNameLen)
			}
			return "create_bill", a, nil
		},
	},

	// ── proposals: these wait for the person's approval ──────────────
	{
		name: "create_budget", title: "Propose a new budget", needsApproval: true,
		description: "Propose a new budget line: a name and an amount per period.",
		schema: obj(map[string]interface{}{
			"name":      str("Name of the budget, for example \"Dining out\"."),
			"amount":    num("Amount per period."),
			"type":      enum("Default expense.", "expense", "income"),
			"frequency": enum("How often the amount applies. Default monthly.", "weekly", "biweekly", "monthly", "1st-15th"),
			"is_shared": boolean("Whether the partner sees it. Default true when the person has a household."),
		}, "name", "amount"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				Name      string  `json:"name"`
				Amount    float64 `json:"amount"`
				Type      string  `json:"type,omitempty"`
				Frequency string  `json:"frequency,omitempty"`
				IsShared  *bool   `json:"is_shared,omitempty"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			var err error
			if a.Name, err = checkName("name", a.Name); err != nil {
				return "", nil, err
			}
			if err := checkAmount("amount", a.Amount); err != nil {
				return "", nil, err
			}
			if a.Type == "" {
				a.Type = "expense"
			}
			if err := oneOf("type", a.Type, "expense", "income"); err != nil {
				return "", nil, err
			}
			if a.Frequency == "" {
				a.Frequency = "monthly"
			}
			if err := oneOf("frequency", a.Frequency, "weekly", "biweekly", "monthly", "1st-15th"); err != nil {
				return "", nil, err
			}
			return "create_budget", a, nil
		},
	},
	{
		name: "set_budget_amount", title: "Propose a new amount for a budget", needsApproval: true,
		description: "Propose changing the amount of an existing budget. Get the budget's id from get_budget_status.",
		schema: obj(map[string]interface{}{
			"budget_id": str("Id of the budget, from get_budget_status."),
			"amount":    num("New amount per period."),
		}, "budget_id", "amount"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				BudgetID string  `json:"budget_id"`
				Amount   float64 `json:"amount"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			if err := checkID("budget_id", a.BudgetID); err != nil {
				return "", nil, err
			}
			if err := checkAmount("amount", a.Amount); err != nil {
				return "", nil, err
			}
			return "set_budget_amount", a, nil
		},
	},
	{
		name: "set_category_limit", title: "Propose a monthly limit for a category", needsApproval: true,
		description: "Propose a monthly spending limit for an existing category. A limit of 0 removes it.",
		schema: obj(map[string]interface{}{
			"category_name": str("Exact name of an existing category."),
			"type":          enum("Only needed when an expense and an income category share the name.", "expense", "income"),
			"limit_amount":  num("New monthly limit. 0 removes the limit."),
		}, "category_name", "limit_amount"),
		build: func(_ context.Context, _ *sql.DB, _ mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
			var a struct {
				CategoryName string   `json:"category_name"`
				Type         string   `json:"type,omitempty"`
				LimitAmount  *float64 `json:"limit_amount"`
			}
			if err := args(raw, &a); err != nil {
				return "", nil, err
			}
			var err error
			if a.CategoryName, err = checkName("category_name", a.CategoryName); err != nil {
				return "", nil, err
			}
			if a.Type != "" {
				if err := oneOf("type", a.Type, "expense", "income"); err != nil {
					return "", nil, err
				}
			}
			if a.LimitAmount == nil || *a.LimitAmount < 0 || *a.LimitAmount > maxAmount {
				return "", nil, bad("limit_amount is required, and cannot be negative or that large")
			}
			return "set_category_limit", a, nil
		},
	},
	{
		name: "create_financial_plan", title: "Propose a financial plan", needsApproval: true,
		description: "Propose a financial plan: a monthly contribution towards the person's own savings goals or debts, with milestones. " +
			"Once approved it appears in the app as a draft plan.",
		schema: obj(map[string]interface{}{
			"name":                 str("Name of the plan."),
			"plan_type":            enum("What the plan is for.", "debt_payoff", "savings", "combined"),
			"monthly_contribution": num("Total put towards the plan each month. It is split evenly across goal_ids."),
			"goal_ids": map[string]interface{}{
				"type": "array", "maxItems": 10, "items": map[string]interface{}{"type": "string"},
				"description": "Ids of the person's own savings goals (from get_goals) to include. A partner's goal cannot be included.",
			},
			"milestones": map[string]interface{}{
				"type": "array", "maxItems": 8, "description": "Steps along the way.",
				"items": obj(map[string]interface{}{
					"title":         str("Short title of the milestone."),
					"target_amount": num("Amount reached at this milestone. Optional."),
					"target_date":   str("Date, YYYY-MM-DD."),
				}, "title", "target_date"),
			},
			"analysis":           str("Two to four sentences on why the plan makes sense and what it assumes. Shown with the plan."),
			"projected_end_date": str("When the plan is expected to finish, YYYY-MM-DD. Optional."),
		}, "name", "plan_type", "monthly_contribution"),
		build: buildPlan,
	},
}

type milestone struct {
	Title        string  `json:"title"`
	TargetAmount float64 `json:"target_amount,omitempty"`
	TargetDate   string  `json:"target_date"`
}

func buildPlan(ctx context.Context, conn *sql.DB, who mcpserver.Principal, raw json.RawMessage) (string, interface{}, error) {
	var a struct {
		Name                string      `json:"name"`
		PlanType            string      `json:"plan_type"`
		MonthlyContribution float64     `json:"monthly_contribution"`
		GoalIDs             []string    `json:"goal_ids,omitempty"`
		Milestones          []milestone `json:"milestones,omitempty"`
		Analysis            string      `json:"analysis,omitempty"`
		ProjectedEndDate    string      `json:"projected_end_date,omitempty"`
	}
	if err := args(raw, &a); err != nil {
		return "", nil, err
	}
	var err error
	if a.Name, err = checkName("name", a.Name); err != nil {
		return "", nil, err
	}
	if err := oneOf("plan_type", a.PlanType, "debt_payoff", "savings", "combined"); err != nil {
		return "", nil, err
	}
	if err := checkAmount("monthly_contribution", a.MonthlyContribution); err != nil {
		return "", nil, err
	}
	if len(a.GoalIDs) > 10 || len(a.Milestones) > 8 {
		return "", nil, bad("at most 10 goal_ids and 8 milestones")
	}
	if len([]rune(a.Analysis)) > maxTextLen {
		return "", nil, bad("analysis can be at most %d characters", maxTextLen)
	}
	if a.ProjectedEndDate != "" {
		if err := checkDate("projected_end_date", a.ProjectedEndDate); err != nil {
			return "", nil, err
		}
	}
	for i := range a.Milestones {
		m := &a.Milestones[i]
		if m.Title, err = checkName("milestone title", m.Title); err != nil {
			return "", nil, err
		}
		if err := checkDate("milestone target_date", m.TargetDate); err != nil {
			return "", nil, err
		}
		if m.TargetAmount < 0 || m.TargetAmount > maxAmount {
			return "", nil, bad("milestone target_amount cannot be negative or that large")
		}
	}
	// The executor leaves out, without saying so, any id that is not the
	// caller's own goal or debt. Refuse here instead, so the plan that is
	// approved is the plan that was asked for.
	seen := map[string]bool{}
	for _, id := range a.GoalIDs {
		if err := checkID("goal_ids", id); err != nil {
			return "", nil, err
		}
		if seen[id] {
			return "", nil, bad("goal_ids lists %s twice", id)
		}
		seen[id] = true
		var own bool
		if err := conn.QueryRowContext(ctx, `
			SELECT EXISTS(SELECT 1 FROM savings_goals WHERE id::text = $1 AND user_id = $2)
			    OR EXISTS(SELECT 1 FROM debt_accounts WHERE id::text = $1 AND user_id = $2)`, id, who.UserID).Scan(&own); err != nil {
			return "", nil, err
		}
		if !own {
			return "", nil, bad("goal_ids: %s is not one of the person's own goals or debts", id)
		}
	}
	return "create_financial_plan", map[string]interface{}{
		"name": a.Name, "plan_type": a.PlanType, "monthly_contribution": a.MonthlyContribution,
		"goal_ids": a.GoalIDs, "milestones": a.Milestones, "ai_analysis": a.Analysis,
		"projected_end_date": a.ProjectedEndDate,
	}, nil
}
