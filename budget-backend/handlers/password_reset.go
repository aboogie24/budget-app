package handlers

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/internal/mailer"
	"github.com/aboogie/budget-backend/models"
)

// Forgotten password, for someone who is not signed in:
//
//	POST /users/password/forgot   {email}                    emails a six-digit code
//	POST /users/password/reset    {email, code, new_password} sets a new password
//
// Neither answer says whether an email has an account: asking for a code always
// gets the same reply, and every failed reset gets the same error. A code lasts
// resetCodeTTL and resetMaxAttempts tries, and a new one can be asked for once
// per resetResendWait, which is what keeps six digits from being guessed.

const (
	resetCodeTTL     = 15 * time.Minute
	resetMaxAttempts = 5
	resetResendWait  = time.Minute
)

const resetFailedMessage = "That code is wrong or has expired. Ask for a new one."

// Replaced in tests.
var (
	resetMailSender = mailer.FromEnv
	resetRunAsync   = func(f func()) { go f() }
)

func newResetCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

// resetCodeHash is what is stored for a code: an HMAC keyed with the server's
// secret, so the table alone is not enough to work a code out.
func resetCodeHash(userID, code string) string {
	mac := hmac.New(sha256.New, []byte(os.Getenv("JWT_SECRET")))
	mac.Write([]byte(userID + ":" + code))
	return hex.EncodeToString(mac.Sum(nil))
}

func isResetCode(code string) bool {
	if len(code) != 6 {
		return false
	}
	for _, c := range code {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

func sendResetMail(sender mailer.Sender, msg mailer.Message) {
	resetRunAsync(func() {
		if err := sender.Send(msg); err != nil {
			log.Printf("password reset email failed: %v", err)
		}
	})
}

// ForgotPassword emails a reset code to the address, if it has a password account.
func ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	if !isValidEmail(email) {
		validationError(w, "A valid email address is required")
		return
	}

	sender, err := resetMailSender()
	if err != nil {
		if !errors.Is(err, mailer.ErrNotConfigured) {
			log.Printf("password reset: mail settings: %v", err)
		}
		http.Error(w, "Password reset by email isn't set up yet.", http.StatusServiceUnavailable)
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "Database connection error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	sent := func() { writeJSON(w, http.StatusOK, map[string]string{"status": "sent"}) }

	var userID, passwordHash, provider string
	err = conn.QueryRow(`
		SELECT id, COALESCE(password, ''), COALESCE(auth_provider, '')
		FROM users WHERE LOWER(email) = $1
	`, email).Scan(&userID, &passwordHash, &provider)
	if errors.Is(err, sql.ErrNoRows) {
		sent()
		return
	}
	if err != nil {
		log.Printf("password reset lookup: %v", err)
		http.Error(w, "Database query error", http.StatusInternalServerError)
		return
	}

	if passwordHash == "" {
		sendResetMail(sender, mailer.Message{
			To:      email,
			Subject: "Signing in to CoupleFlow",
			Body: "Someone asked to reset the password for this CoupleFlow account.\n\n" +
				"This account has no password: you sign in with " + providerName(provider) + ". " +
				"Use that button on the sign-in screen.\n\n" +
				"If this wasn't you, you can ignore this email.",
		})
		sent()
		return
	}

	// One code per resetResendWait: a second request inside it sends nothing.
	var recent bool
	if err := conn.QueryRow(`
		SELECT EXISTS (SELECT 1 FROM password_resets WHERE user_id = $1 AND created_at > NOW() - $2 * INTERVAL '1 second')
	`, userID, int(resetResendWait.Seconds())).Scan(&recent); err != nil {
		log.Printf("password reset recent check: %v", err)
		http.Error(w, "Database query error", http.StatusInternalServerError)
		return
	}
	if recent {
		sent()
		return
	}

	code, err := newResetCode()
	if err != nil {
		http.Error(w, "Could not create a code", http.StatusInternalServerError)
		return
	}
	if _, err := conn.Exec(`DELETE FROM password_resets WHERE user_id = $1`, userID); err != nil {
		log.Printf("password reset clear: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	if _, err := conn.Exec(`
		INSERT INTO password_resets (user_id, code_hash, expires_at)
		VALUES ($1, $2, NOW() + $3 * INTERVAL '1 second')
	`, userID, resetCodeHash(userID, code), int(resetCodeTTL.Seconds())); err != nil {
		log.Printf("password reset store: %v", err)
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}

	sendResetMail(sender, mailer.Message{
		To:      email,
		Subject: "Your CoupleFlow password reset code",
		Body: "Your CoupleFlow password reset code is:\n\n    " + code + "\n\n" +
			fmt.Sprintf("It works for %d minutes. Enter it in the app with your new password.\n\n", int(resetCodeTTL.Minutes())) +
			"If you didn't ask for this, you can ignore this email; your password stays the same.",
	})
	sent()
}

// ResetPassword sets a new password for the account, given a live code.
func ResetPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Email       string `json:"email"`
		Code        string `json:"code"`
		NewPassword string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	email := strings.ToLower(strings.TrimSpace(body.Email))
	code := strings.TrimSpace(body.Code)
	if len(body.NewPassword) < minPasswordLength {
		validationError(w, "Password must be at least 8 characters")
		return
	}
	if !isValidEmail(email) || !isResetCode(code) {
		validationError(w, resetFailedMessage)
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "Database connection error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	var userID string
	err = conn.QueryRow(`SELECT id FROM users WHERE LOWER(email) = $1`, email).Scan(&userID)
	if errors.Is(err, sql.ErrNoRows) {
		validationError(w, resetFailedMessage)
		return
	}
	if err != nil {
		log.Printf("password reset lookup: %v", err)
		http.Error(w, "Database query error", http.StatusInternalServerError)
		return
	}

	// Count the try before looking at the code, in one statement, so guesses sent
	// at the same moment cannot share a try.
	var storedHash string
	err = conn.QueryRow(`
		UPDATE password_resets SET attempts = attempts + 1
		WHERE id = (
			SELECT id FROM password_resets
			WHERE user_id = $1 AND expires_at > NOW()
			ORDER BY created_at DESC LIMIT 1
		) AND attempts < $2
		RETURNING code_hash
	`, userID, resetMaxAttempts).Scan(&storedHash)
	if errors.Is(err, sql.ErrNoRows) {
		validationError(w, resetFailedMessage)
		return
	}
	if err != nil {
		log.Printf("password reset attempt: %v", err)
		http.Error(w, "Database query error", http.StatusInternalServerError)
		return
	}
	if subtle.ConstantTimeCompare([]byte(storedHash), []byte(resetCodeHash(userID, code))) != 1 {
		validationError(w, resetFailedMessage)
		return
	}

	hashed := models.User{Password: body.NewPassword}
	if err := hashed.HashPassword(); err != nil {
		http.Error(w, "Error hashing password", http.StatusInternalServerError)
		return
	}
	if _, err := conn.Exec(`UPDATE users SET password = $1 WHERE id = $2`, hashed.Password, userID); err != nil {
		log.Printf("password reset update: %v", err)
		http.Error(w, "Failed to reset password", http.StatusInternalServerError)
		return
	}
	if _, err := conn.Exec(`DELETE FROM password_resets WHERE user_id = $1`, userID); err != nil {
		log.Printf("password reset cleanup: %v", err)
	}
	log.Printf("Password reset: %s", userID)
	writeJSON(w, http.StatusOK, map[string]string{"status": "password reset"})
}
