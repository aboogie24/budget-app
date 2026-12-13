package handlers

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/aboogie/budget-backend/models"
)

// The signed-in user's own account: profile, password and deletion.
//
//	GET    /auth/account            who the user is and how they sign in
//	PATCH  /auth/account            change the name and, with the current password, the email
//	POST   /auth/account/password   change the password
//	POST   /auth/account/delete     delete the account and everything it owns
//
// An account made with Google or Apple has no password. It signs in through that provider, so
// its email cannot be changed here and it has no password to change; deleting it is confirmed
// by typing DELETE alone.

const minPasswordLength = 8

// deleteConfirmation is what a client must send to delete an account.
const deleteConfirmation = "DELETE"

type accountRecord struct {
	ID           string
	Email        string
	FullName     string
	PasswordHash string
	AuthProvider string
}

func (a accountRecord) hasPassword() bool { return a.PasswordHash != "" }

func (a accountRecord) checkPassword(provided string) bool {
	if !a.hasPassword() || provided == "" {
		return false
	}
	u := models.User{Password: a.PasswordHash}
	return u.CheckPassword(provided)
}

func (a accountRecord) public() map[string]any {
	provider := a.AuthProvider
	if provider == "" {
		provider = "password"
	}
	return map[string]any{
		"id":            a.ID,
		"email":         a.Email,
		"full_name":     a.FullName,
		"auth_provider": provider,
		"has_password":  a.hasPassword(),
	}
}

func loadAccount(conn *db.DB, userID string) (accountRecord, error) {
	var a accountRecord
	err := conn.QueryRow(`
		SELECT id, email, COALESCE(full_name, ''), COALESCE(password, ''), COALESCE(auth_provider, '')
		FROM users WHERE id = $1
	`, userID).Scan(&a.ID, &a.Email, &a.FullName, &a.PasswordHash, &a.AuthProvider)
	return a, err
}

// accountFor resolves the signed-in user and loads their account, writing the error response
// itself when it cannot.
func accountFor(w http.ResponseWriter, r *http.Request) (*db.DB, accountRecord, bool) {
	userID, ok := actingUser(w, r)
	if !ok {
		return nil, accountRecord{}, false
	}
	conn, err := db.New()
	if err != nil {
		http.Error(w, "Database connection error", http.StatusInternalServerError)
		return nil, accountRecord{}, false
	}
	account, err := loadAccount(conn, userID)
	if errors.Is(err, sql.ErrNoRows) {
		conn.Close()
		http.Error(w, "User not found", http.StatusNotFound)
		return nil, accountRecord{}, false
	}
	if err != nil {
		conn.Close()
		log.Printf("account load error: %v", err)
		http.Error(w, "Database query error", http.StatusInternalServerError)
		return nil, accountRecord{}, false
	}
	return conn, account, true
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(body)
}

// GetAccount returns the signed-in user's profile and how they sign in.
func GetAccount(w http.ResponseWriter, r *http.Request) {
	conn, account, ok := accountFor(w, r)
	if !ok {
		return
	}
	defer conn.Close()
	writeJSON(w, http.StatusOK, account.public())
}

// UpdateAccount changes the name and, for a password account that gives its current password,
// the email. A field left out is not changed.
func UpdateAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		FullName        *string `json:"full_name"`
		Email           *string `json:"email"`
		CurrentPassword string  `json:"current_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	conn, account, ok := accountFor(w, r)
	if !ok {
		return
	}
	defer conn.Close()

	if body.FullName != nil {
		name := strings.TrimSpace(*body.FullName)
		if name == "" || len(name) > 120 {
			validationError(w, "Enter a name of up to 120 characters")
			return
		}
		account.FullName = name
	}

	if body.Email != nil {
		email := strings.ToLower(strings.TrimSpace(*body.Email))
		if email != strings.ToLower(account.Email) {
			if !account.hasPassword() {
				validationError(w, "This account signs in with "+providerName(account.AuthProvider)+", so its email can't be changed here")
				return
			}
			if !isValidEmail(email) {
				validationError(w, "A valid email address is required")
				return
			}
			if !account.checkPassword(body.CurrentPassword) {
				http.Error(w, "Current password is incorrect", http.StatusForbidden)
				return
			}
			var taken string
			err := conn.QueryRow(`SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2`, email, account.ID).Scan(&taken)
			if err != nil && !errors.Is(err, sql.ErrNoRows) {
				http.Error(w, "Database query error", http.StatusInternalServerError)
				return
			}
			if taken != "" {
				http.Error(w, "That email is already in use", http.StatusConflict)
				return
			}
			account.Email = email
		}
	}

	if _, err := conn.Exec(`UPDATE users SET full_name = $1, email = $2 WHERE id = $3`,
		account.FullName, account.Email, account.ID); err != nil {
		log.Printf("account update error: %v", err)
		http.Error(w, "Failed to update account", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, account.public())
}

// ChangePassword replaces the password of a password account.
func ChangePassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	conn, account, ok := accountFor(w, r)
	if !ok {
		return
	}
	defer conn.Close()

	if !account.hasPassword() {
		validationError(w, "This account signs in with "+providerName(account.AuthProvider)+" and has no password")
		return
	}
	if len(body.NewPassword) < minPasswordLength {
		validationError(w, "Password must be at least 8 characters")
		return
	}
	if !account.checkPassword(body.CurrentPassword) {
		http.Error(w, "Current password is incorrect", http.StatusForbidden)
		return
	}
	if body.NewPassword == body.CurrentPassword {
		validationError(w, "Choose a password different from the current one")
		return
	}

	hashed := models.User{Password: body.NewPassword}
	if err := hashed.HashPassword(); err != nil {
		http.Error(w, "Error hashing password", http.StatusInternalServerError)
		return
	}
	if _, err := conn.Exec(`UPDATE users SET password = $1 WHERE id = $2`, hashed.Password, account.ID); err != nil {
		log.Printf("password change error: %v", err)
		http.Error(w, "Failed to change password", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "password changed"})
}

// DeleteAccount deletes the signed-in user and everything they own. The client must send
// confirm: "DELETE"; a password account must also send its password.
func DeleteAccount(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Confirm  string `json:"confirm"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	conn, account, ok := accountFor(w, r)
	if !ok {
		return
	}
	defer conn.Close()

	if body.Confirm != deleteConfirmation {
		validationError(w, "Type DELETE to confirm")
		return
	}
	if account.hasPassword() && !account.checkPassword(body.Password) {
		http.Error(w, "Password is incorrect", http.StatusForbidden)
		return
	}

	if err := deleteUserData(r.Context(), conn.Raw(), account.ID); err != nil {
		log.Printf("account delete error for %s: %v", account.ID, err)
		http.Error(w, "Failed to delete account", http.StatusInternalServerError)
		return
	}
	log.Printf("Account deleted: %s", account.ID)

	middleware.EndSession(w, r)
	writeJSON(w, http.StatusOK, map[string]string{"status": "account deleted"})
}

func providerName(provider string) string {
	switch provider {
	case "google":
		return "Google"
	case "apple":
		return "Apple"
	default:
		return "another provider"
	}
}

// deleteUserData removes a user and what belongs to them, in one transaction.
//
// Most tables reference users with ON DELETE CASCADE, so deleting the user row removes the
// user's transactions, budgets, bills, goals, bank links, conversations and so on. What this
// function adds is what the cascade does not reach:
//
//   - tables that hold a user id without a foreign key;
//   - columns that point at the user without cascading (who last edited a budget, who made a plan);
//   - categories the user made: one a partner still shares is handed to that partner, the rest go;
//   - a household left with no members, and the rows that would block removing it.
//
// A partner keeps their own data and the household. Shared items the leaving user created are
// deleted with them.
func deleteUserData(ctx context.Context, pool *sql.DB, userID string) error {
	tx, err := pool.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	exec := func(query string, args ...any) error {
		_, err := tx.ExecContext(ctx, query, args...)
		return err
	}

	// Households the user is in, noted before the membership rows go.
	rows, err := tx.QueryContext(ctx, `SELECT household_id::text FROM household_members WHERE user_id = $1`, userID)
	if err != nil {
		return err
	}
	var households []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return err
		}
		households = append(households, id)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	// References to the user that do not cascade.
	if err := exec(`UPDATE budgets SET updated_by = NULL WHERE updated_by = $1`, userID); err != nil {
		return err
	}
	if err := exec(`UPDATE financial_plans SET created_by = NULL WHERE created_by = $1`, userID); err != nil {
		return err
	}

	// Tables keyed by user id with no foreign key.
	if err := exec(`DELETE FROM sharing_preferences WHERE user_id = $1`, userID); err != nil {
		return err
	}
	if err := exec(`DELETE FROM investment_holdings WHERE user_id = $1::text`, userID); err != nil {
		return err
	}
	if err := exec(`DELETE FROM liabilities WHERE user_id = $1::text`, userID); err != nil {
		return err
	}

	// A category the user made inside a household that still has someone else in it goes to
	// that person, so their transactions keep their categories.
	if err := exec(`
		UPDATE categories c
		SET user_id = heir.user_id
		FROM (
			SELECT DISTINCT ON (household_id) household_id, user_id
			FROM household_members
			WHERE user_id <> $1
			ORDER BY household_id, user_id
		) heir
		WHERE c.user_id = $1 AND c.household_id = heir.household_id
	`, userID); err != nil {
		return err
	}

	// The user row: cascades to everything that references it.
	if err := exec(`DELETE FROM users WHERE id = $1`, userID); err != nil {
		return err
	}

	// The user's remaining categories. Their own transactions are gone by now; anything else
	// still pointing at one of these categories is released first.
	const mine = `(SELECT id FROM categories WHERE user_id = $1)`
	if err := exec(`DELETE FROM category_mapping_rules WHERE category_id IN `+mine, userID); err != nil {
		return err
	}
	if err := exec(`DELETE FROM transaction_splits WHERE category_id IN `+mine, userID); err != nil {
		return err
	}
	if err := exec(`UPDATE transactions SET category_id = NULL WHERE category_id IN `+mine, userID); err != nil {
		return err
	}
	if err := exec(`DELETE FROM categories WHERE user_id = $1`, userID); err != nil {
		return err
	}

	// Households that now have nobody in them.
	for _, hh := range households {
		var members int
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM household_members WHERE household_id = $1`, hh).Scan(&members); err != nil {
			return err
		}
		if members > 0 {
			continue
		}
		// Rows that exist only for the household go with it.
		for _, table := range []string{"spending_alerts", "financial_plans"} {
			if err := exec(`DELETE FROM `+table+` WHERE household_id = $1`, hh); err != nil {
				return err
			}
		}
		if err := exec(`DELETE FROM categories WHERE household_id = $1 AND user_id IS NULL`, hh); err != nil {
			return err
		}
		// Anything else still tagged with the household belongs to some other user: it is kept
		// and only loses the tag, which would otherwise block removing the household.
		for _, table := range []string{
			"financial_priorities", "savings_goals", "debt_accounts", "investment_holdings",
			"liabilities", "trips", "transactions", "budgets", "categories",
		} {
			if err := exec(`UPDATE `+table+` SET household_id = NULL WHERE household_id = $1`, hh); err != nil {
				return err
			}
		}
		if err := exec(`DELETE FROM households WHERE id = $1`, hh); err != nil {
			return err
		}
	}

	return tx.Commit()
}
