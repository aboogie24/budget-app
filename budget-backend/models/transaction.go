package models

import "time"

type Transaction struct {
	ID        string    `json:"id"`
	UserID    string    `json:"user_id"`
	HouseholdID *string  `json:"household_id,omitempty"`
	BudgetID  *string   `json:"budget_id,omitempty"`
	CategoryID *string  `json:"category_id,omitempty"`
	Type      string    `json:"type"` // "income" or "expense"
	Amount    float64   `json:"amount"`
	Currency  string    `json:"currency"` // currency code (e.g., "USD")
	Note      string    `json:"note"`
	Date      time.Time `json:"date"`
	Frequency string    `json:"frequency"`     // e.g., "monthly", "biweekly"
	DueDay    *int      `json:"due_day"`       // nullable
	Category  *string   `json:"category_name"` // category name
	Color     *string   `json:"color"`         // nullable category color
	Source    *string   `json:"source,omitempty"` // manual or bank
	MatchConfidence *string `json:"match_confidence,omitempty"`
	MatchedRuleID   *string `json:"matched_rule_id,omitempty"`
	UserVerified    bool    `json:"user_verified"`
	// PaidBill is true when this transaction is recorded as a bill's payment. The budget
	// summary counts it under the bill, not under its category.
	PaidBill bool `json:"paid_bill,omitempty"`
}
