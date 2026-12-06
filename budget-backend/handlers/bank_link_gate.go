package handlers

import (
	"net/http"

	"github.com/aboogie/budget-backend/db"
)

// WithBankLinkGate enforces Free's 1-bank household limit before the next handler
// runs. Used for Plaid link_token / exchange_token so we gate at the route
// boundary without editing the large plaid.go provider file (C031).
func WithBankLinkGate(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		userID, ok := actingUser(w, r)
		if !ok {
			return
		}
		conn, err := db.New()
		if err != nil {
			http.Error(w, "Database connection error", http.StatusInternalServerError)
			return
		}
		defer conn.Close()
		if !checkBankLinkAllowed(w, conn.Raw(), userID) {
			return
		}
		next(w, r)
	}
}
