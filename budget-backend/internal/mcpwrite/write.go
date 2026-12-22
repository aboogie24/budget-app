// Package mcpwrite holds the tools of the /mcp endpoint that change data, for
// tokens with the write scope, and the record of what was changed through them.
//
// internal/mcpserver decides who the caller is and refuses these tools to a
// read token before any code here runs. Every tool here validates its own
// arguments, then hands the change to the same executors the in-app advisor
// uses (internal/ai), so the rules about whose data may be changed are theirs.
//
// A tool either applies its change at once or, for changes to budgets, limits
// and financial plans, queues a proposal in ai_pending_actions that only the
// signed-in user can approve in the app. Nothing here deletes anything.
package mcpwrite

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"strings"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/internal/ai"
	"github.com/aboogie/budget-backend/internal/mcpserver"
	"github.com/google/uuid"
)

const (
	// MaxPendingProposals bounds how many unanswered proposals one user can
	// have from outside assistants, so a looping assistant cannot bury the queue.
	MaxPendingProposals = 20

	maxAmount  = 100_000_000
	maxNameLen = 80
	maxTextLen = 600
)

// builder validates a tool's arguments and returns the executor call that
// carries them out: the executor's name and its input. It reads nothing but
// its arguments unless a tool needs to check an id belongs to the caller.
type builder func(ctx context.Context, conn *sql.DB, who mcpserver.Principal, raw json.RawMessage) (execTool string, input interface{}, err error)

type writeTool struct {
	name, title, description string
	schema                   map[string]interface{}
	needsApproval            bool
	build                    builder
}

// Tools is everything a write token gets on top of the read tools.
func Tools() []mcpserver.WriteScopeTool {
	out := []mcpserver.WriteScopeTool{
		{
			Name:  "get_goals",
			Title: "Savings goals",
			Description: "Savings goals of the household with their id, saved and target amounts, target date and whose they are. " +
				"Use the id with update_goal and contribute_to_goal. A goal linked to a bank account takes its progress from that account.",
			InputSchema: mcpserver.ObjectSchema(map[string]interface{}{}),
			ReadOnly:    true,
			Run:         getGoals,
		},
		{
			Name:  "get_proposals",
			Title: "Proposals waiting for approval",
			Description: "The changes proposed through this connection that need the person's approval in the CoupleFlow app, newest first, " +
				"each with its status: pending, approved, declined or failed.",
			InputSchema: mcpserver.ObjectSchema(map[string]interface{}{}),
			ReadOnly:    true,
			Run:         getProposals,
		},
	}
	for _, t := range writeTools {
		t := t
		desc := t.description + " Applies at once and is recorded."
		if t.needsApproval {
			desc = t.description + " This only proposes the change: it takes effect after the person approves it in the CoupleFlow app."
		}
		out = append(out, mcpserver.WriteScopeTool{
			Name: t.name, Title: t.title, Description: desc, InputSchema: t.schema,
			Run: func(ctx context.Context, conn *sql.DB, who mcpserver.Principal, raw json.RawMessage) (interface{}, error) {
				return run(ctx, conn, who, t, raw)
			},
		})
	}
	return out
}

// run carries out one write tool call and records it.
func run(ctx context.Context, conn *sql.DB, who mcpserver.Principal, t writeTool, raw json.RawMessage) (interface{}, error) {
	execTool, inputValue, err := t.build(ctx, conn, who, raw)
	if err != nil {
		return nil, err
	}
	input, err := json.Marshal(inputValue)
	if err != nil {
		return nil, err
	}
	householdID := db.ResolveHouseholdID(conn, who.UserID)

	// What the change is, in words; for a change to an existing budget or
	// limit this also checks the caller may make it.
	summary, err := ai.DescribeAction(conn, who.UserID, householdID, execTool, input)
	if err != nil {
		return nil, userFacing(err)
	}

	if t.needsApproval {
		return propose(ctx, conn, who, t.name, execTool, input, summary)
	}

	// Record first: a change that cannot be recorded is not made.
	logID := uuid.New().String()
	if _, err := conn.ExecContext(ctx, `
		INSERT INTO mcp_change_log (id, user_id, token_id, token_label, tool_name, arguments, summary, outcome)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'started')`,
		logID, who.UserID, who.TokenID, who.TokenLabel, t.name, string(input), summary); err != nil {
		return nil, fmt.Errorf("record change: %w", err)
	}
	result, execErr := ai.ExecuteTool(conn, who.UserID, householdID, execTool, input)
	if execErr != nil {
		finishLog(conn, logID, "failed", execErr.Error())
		return nil, userFacing(execErr)
	}
	finishLog(conn, logID, "applied", result)
	return map[string]interface{}{"status": "applied", "summary": summary, "result": json.RawMessage(result)}, nil
}

// finishLog closes a 'started' row. It does not use the request's context: the
// outcome is written even if the caller has gone away.
func finishLog(conn *sql.DB, logID, outcome, detail string) {
	if _, err := conn.Exec(`UPDATE mcp_change_log SET outcome = $2, detail = $3 WHERE id = $1`,
		logID, outcome, truncate(detail, 2000)); err != nil {
		log.Printf("mcpwrite: could not close change log row %s as %s: %v", logID, outcome, err)
	}
}

// propose queues the change for the user's approval and records that it did.
func propose(ctx context.Context, conn *sql.DB, who mcpserver.Principal, toolName, execTool string, input json.RawMessage, summary string) (interface{}, error) {
	var pending int
	if err := conn.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM ai_pending_actions WHERE user_id = $1 AND source = 'mcp' AND status = 'pending'`,
		who.UserID).Scan(&pending); err != nil {
		return nil, fmt.Errorf("count proposals: %w", err)
	}
	if pending >= MaxPendingProposals {
		return nil, mcpserver.ToolError{Msg: fmt.Sprintf(
			"There are already %d proposals waiting for approval in the CoupleFlow app. Ask the person to review them before proposing more.", pending)}
	}

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	proposalID := uuid.New().String()
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO ai_pending_actions (id, user_id, conversation_id, tool_name, tool_input, summary, source, mcp_token_id)
		VALUES ($1, $2, NULL, $3, $4, $5, 'mcp', $6)`,
		proposalID, who.UserID, execTool, string(input), summary, who.TokenID); err != nil {
		return nil, fmt.Errorf("queue proposal: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO mcp_change_log (id, user_id, token_id, token_label, tool_name, arguments, summary, outcome, pending_action_id)
		VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed', $8)`,
		uuid.New().String(), who.UserID, who.TokenID, who.TokenLabel, toolName, string(input), summary, proposalID); err != nil {
		return nil, fmt.Errorf("record proposal: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"status":      "awaiting_approval",
		"proposal_id": proposalID,
		"summary":     summary,
		"note":        "Nothing has changed yet. The person must approve this in the CoupleFlow app (Settings, Assistant access). Use get_proposals to check.",
	}, nil
}

// userFacing turns an executor's error into what the caller is told. Refusals
// are passed on, and so are the hand-written validation messages of the
// executors shared with the in-app advisor. Anything else, which may carry
// text from the database, is logged by the server and replaced.
func userFacing(err error) error {
	if msg := ai.RefusalText(err); msg != "" {
		return mcpserver.ToolError{Msg: msg}
	}
	msg := err.Error()
	low := strings.ToLower(msg)
	for _, marker := range []string{"pq:", "sql:", "relation ", "driver", "query", "syntax"} {
		if strings.Contains(low, marker) {
			return err
		}
	}
	for _, prefix := range []string{"create_savings_goal: ", "update_savings_goal: ", "create_category: ", "create_budget: "} {
		if strings.HasPrefix(msg, prefix) {
			return mcpserver.ToolError{Msg: strings.TrimPrefix(msg, prefix)}
		}
	}
	return err
}

func truncate(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max-1]) + "…"
}

func getGoals(ctx context.Context, conn *sql.DB, who mcpserver.Principal, raw json.RawMessage) (interface{}, error) {
	var none struct{}
	if err := mcpserver.DecodeArgs(raw, &none); err != nil {
		return nil, err
	}
	householdID := db.ResolveHouseholdID(conn, who.UserID)
	rows, err := conn.QueryContext(ctx, `
		SELECT g.id::text, g.name, COALESCE(g.current_amount, 0), COALESCE(g.target_amount, 0),
		       COALESCE(g.target_date::text, ''), COALESCE(g.is_shared, false), g.user_id::text = $1,
		       g.linked_balance_id IS NOT NULL
		FROM savings_goals g
		WHERE g.user_id::text = $1 OR ($2 <> '' AND g.household_id::text = $2)
		ORDER BY g.created_at DESC
		LIMIT 100`, who.UserID, householdID)
	if err != nil {
		return nil, fmt.Errorf("query goals: %w", err)
	}
	defer rows.Close()
	goals := []map[string]interface{}{}
	for rows.Next() {
		var id, name, date string
		var current, target float64
		var shared, mine, linked bool
		if err := rows.Scan(&id, &name, &current, &target, &date, &shared, &mine, &linked); err != nil {
			return nil, fmt.Errorf("scan goal: %w", err)
		}
		g := map[string]interface{}{
			"id": id, "name": name, "saved": current, "target": target,
			"shared": shared, "yours": mine, "linked_to_account": linked,
		}
		if date != "" {
			g["target_date"] = date
		}
		goals = append(goals, g)
	}
	return map[string]interface{}{"goals": goals}, rows.Err()
}

func getProposals(ctx context.Context, conn *sql.DB, who mcpserver.Principal, raw json.RawMessage) (interface{}, error) {
	var none struct{}
	if err := mcpserver.DecodeArgs(raw, &none); err != nil {
		return nil, err
	}
	list, err := listProposals(ctx, conn, who.UserID, "", 20)
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{"proposals": list}, nil
}
