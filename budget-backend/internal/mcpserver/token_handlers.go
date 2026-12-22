package mcpserver

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// dbPool is how this package reaches the database; tests swap the pool with db.OverridePool.
var dbPool = func() (*sql.DB, error) { return db.Pool() }

func writeJSON(w http.ResponseWriter, status int, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// sessionUser is the signed-in user of an /auth request. It comes from the
// login session that middleware.RequireAuth verified, and from nowhere else.
func sessionUser(w http.ResponseWriter, r *http.Request) (string, *sql.DB, bool) {
	uid := middleware.AuthenticatedUserID(r)
	if uid == "" {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return "", nil, false
	}
	conn, err := dbPool()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		return "", nil, false
	}
	return uid, conn, true
}

// CreateTokenHandler: POST /auth/mcp-tokens  body: {"label": "...", "scope": "read"|"write"}
// (both optional; a token is read-only unless "write" is asked for).
// The response is the only place the token value ever appears.
func CreateTokenHandler(w http.ResponseWriter, r *http.Request) {
	uid, conn, ok := sessionUser(w, r)
	if !ok {
		return
	}
	var body struct {
		Label string `json:"label"`
		Scope string `json:"scope"`
	}
	raw, _ := io.ReadAll(io.LimitReader(r.Body, 4096))
	if len(raw) > 0 && json.Unmarshal(raw, &body) != nil {
		http.Error(w, "invalid JSON body", http.StatusBadRequest)
		return
	}
	if body.Scope == "" {
		body.Scope = ScopeRead
	}
	if !ValidScope(body.Scope) {
		http.Error(w, "scope must be read or write", http.StatusBadRequest)
		return
	}
	value, info, err := CreateToken(r.Context(), conn, uid, body.Label, body.Scope)
	if errors.Is(err, ErrTooManyTokens) {
		http.Error(w, "too many active tokens; revoke one first", http.StatusConflict)
		return
	}
	if err != nil {
		log.Printf("mcp token create error: %v", err)
		http.Error(w, "could not create token", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]interface{}{
		"id":         info.ID,
		"label":      info.Label,
		"scope":      info.Scope,
		"created_at": info.CreatedAt,
		"token":      value,
		"note":       "Store this token now. It is not shown again.",
	})
}

// ListTokensHandler: GET /auth/mcp-tokens. Never returns token values.
func ListTokensHandler(w http.ResponseWriter, r *http.Request) {
	uid, conn, ok := sessionUser(w, r)
	if !ok {
		return
	}
	tokens, err := ListTokens(r.Context(), conn, uid)
	if err != nil {
		log.Printf("mcp token list error: %v", err)
		http.Error(w, "could not list tokens", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]interface{}{"tokens": tokens})
}

// RevokeTokenHandler: DELETE /auth/mcp-tokens/{id}. Only the owner's own tokens.
func RevokeTokenHandler(w http.ResponseWriter, r *http.Request) {
	uid, conn, ok := sessionUser(w, r)
	if !ok {
		return
	}
	err := RevokeToken(r.Context(), conn, uid, mux.Vars(r)["id"])
	if errors.Is(err, ErrTokenNotFound) {
		http.Error(w, "token not found", http.StatusNotFound)
		return
	}
	if err != nil {
		log.Printf("mcp token revoke error: %v", err)
		http.Error(w, "could not revoke token", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "revoked"})
}
