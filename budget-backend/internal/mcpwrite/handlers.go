package mcpwrite

import (
	"context"
	"database/sql"
	"encoding/json"
	"log"
	"net/http"
	"time"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/middleware"
)

// dbPool is how the handlers reach the database; tests swap the pool with db.OverridePool.
var dbPool = func() (*sql.DB, error) { return db.Pool() }

// Proposal is a change waiting for (or past) the user's decision.
type Proposal struct {
	ID         string     `json:"id"`
	Tool       string     `json:"tool"`
	Summary    string     `json:"summary"`
	Status     string     `json:"status"`
	TokenLabel string     `json:"token_label"`
	CreatedAt  time.Time  `json:"created_at"`
	ResolvedAt *time.Time `json:"resolved_at,omitempty"`
}

// listProposals returns userID's proposals from outside assistants, newest
// first; status "" means every status.
func listProposals(ctx context.Context, conn *sql.DB, userID, status string, limit int) ([]Proposal, error) {
	rows, err := conn.QueryContext(ctx, `
		SELECT a.id::text, a.tool_name, a.summary, a.status, COALESCE(t.label, ''), a.created_at, a.resolved_at
		FROM ai_pending_actions a
		LEFT JOIN mcp_access_tokens t ON t.id = a.mcp_token_id
		WHERE a.user_id = $1 AND a.source = 'mcp' AND ($2 = '' OR a.status = $2)
		ORDER BY a.created_at DESC
		LIMIT $3`, userID, status, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Proposal{}
	for rows.Next() {
		var p Proposal
		var resolved sql.NullTime
		if err := rows.Scan(&p.ID, &p.Tool, &p.Summary, &p.Status, &p.TokenLabel, &p.CreatedAt, &resolved); err != nil {
			return nil, err
		}
		if resolved.Valid {
			p.ResolvedAt = &resolved.Time
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// Change is one row of the record of what was done through a token.
type Change struct {
	ID         string `json:"id"`
	TokenLabel string `json:"token_label"`
	Tool       string `json:"tool"`
	Summary    string `json:"summary"`
	// Outcome is applied, failed, or for a proposal its present state:
	// pending, approved, declined.
	Outcome   string    `json:"outcome"`
	CreatedAt time.Time `json:"created_at"`
}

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

func writeJSON(w http.ResponseWriter, v interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}

// ListProposalsHandler: GET /auth/mcp-proposals?status=pending. The signed-in
// user's proposals from outside assistants. They are approved or declined with
// the existing POST /auth/ai/actions/{id}/approve and /decline.
func ListProposalsHandler(w http.ResponseWriter, r *http.Request) {
	uid, conn, ok := sessionUser(w, r)
	if !ok {
		return
	}
	status := r.URL.Query().Get("status")
	switch status {
	case "", "pending", "approved", "declined", "failed":
	default:
		http.Error(w, "unknown status", http.StatusBadRequest)
		return
	}
	list, err := listProposals(r.Context(), conn, uid, status, 50)
	if err != nil {
		log.Printf("mcp proposals list error: %v", err)
		http.Error(w, "could not list proposals", http.StatusInternalServerError)
		return
	}
	writeJSON(w, map[string]interface{}{"proposals": list})
}

// ListChangesHandler: GET /auth/mcp-changes. The last 50 things done or
// proposed through the signed-in user's tokens.
func ListChangesHandler(w http.ResponseWriter, r *http.Request) {
	uid, conn, ok := sessionUser(w, r)
	if !ok {
		return
	}
	rows, err := conn.QueryContext(r.Context(), `
		SELECT l.id::text, l.token_label, l.tool_name, l.summary,
		       CASE WHEN l.outcome = 'proposed' THEN COALESCE(a.status, 'pending')
		            WHEN l.outcome = 'started' THEN 'failed'
		            ELSE l.outcome END,
		       l.created_at
		FROM mcp_change_log l
		LEFT JOIN ai_pending_actions a ON a.id = l.pending_action_id
		WHERE l.user_id = $1
		ORDER BY l.created_at DESC
		LIMIT 50`, uid)
	if err != nil {
		log.Printf("mcp changes list error: %v", err)
		http.Error(w, "could not list changes", http.StatusInternalServerError)
		return
	}
	defer rows.Close()
	out := []Change{}
	for rows.Next() {
		var c Change
		if err := rows.Scan(&c.ID, &c.TokenLabel, &c.Tool, &c.Summary, &c.Outcome, &c.CreatedAt); err != nil {
			log.Printf("mcp changes scan error: %v", err)
			http.Error(w, "could not list changes", http.StatusInternalServerError)
			return
		}
		out = append(out, c)
	}
	writeJSON(w, map[string]interface{}{"changes": out})
}
