package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"time"
)

// maxResultChars keeps a result under the 20,000 characters the assistant
// keeps of one tool result.
const maxResultChars = 18000

// nowFunc is the clock; tests pin it.
var nowFunc = func() time.Time { return time.Now().UTC() }

// toolFunc runs one read tool for the scope of the token's user.
type toolFunc func(ctx context.Context, conn *sql.DB, sc *viewScope, args json.RawMessage) (interface{}, error)

type toolDef struct {
	Name        string
	Title       string
	Description string
	InputSchema map[string]interface{}
	run         toolFunc
}

// argError is a problem with the caller's arguments. Its text goes back to the
// caller; any other error is logged and reported without detail.
type argError struct{ msg string }

func (e argError) Error() string { return e.msg }

func badArg(format string, a ...interface{}) error { return argError{fmt.Sprintf(format, a...)} }

func objectSchema(props map[string]interface{}) map[string]interface{} {
	return map[string]interface{}{"type": "object", "properties": props, "additionalProperties": false}
}

func strProp(desc string) map[string]interface{} {
	return map[string]interface{}{"type": "string", "description": desc}
}

// tools is the complete list of what /mcp can do: an explicit allowlist of read
// tools. The in-app assistant's dispatcher (internal/ai.ExecuteTool), which also
// has write tools, is not imported by this package and cannot be reached from here.
var tools = []toolDef{
	{
		Name:  "get_balances",
		Title: "Account balances",
		Description: "Linked bank, card, loan and investment accounts of the household with current and available balance, " +
			"institution, type, last four digits (mask) and when the balance was last updated. Each account says whose it is. " +
			"A partner's accounts are included only if that partner shares transactions. Balances are as of the last bank sync.",
		InputSchema: objectSchema(map[string]interface{}{}),
		run:         getBalances,
	},
	{
		Name:  "get_transactions",
		Title: "Transactions",
		Description: "Household transactions, newest first, with date, amount, type (income, expense or transfer), category, note and whose it is. " +
			"Defaults to the last 30 days. Filter by date range, category name, type or search text. Returns at most 100 rows per call; " +
			"use offset to page. Totals cover every matching row, not only the rows returned. There is no per-account filter.",
		InputSchema: objectSchema(map[string]interface{}{
			"start_date": strProp("First day to include, YYYY-MM-DD. Default: 30 days before end_date."),
			"end_date":   strProp("Last day to include, YYYY-MM-DD. Default: today (UTC)."),
			"category":   strProp("Exact category name, case-insensitive. Use \"uncategorized\" for transactions with no category."),
			"type":       map[string]interface{}{"type": "string", "enum": []string{"income", "expense", "transfer"}, "description": "Only this type of transaction."},
			"search":     strProp("Text to find in the note, merchant or category name."),
			"limit":      map[string]interface{}{"type": "integer", "minimum": 1, "maximum": maxTransactionLimit, "description": "Rows to return. Default 50, at most 100."},
			"offset":     map[string]interface{}{"type": "integer", "minimum": 0, "description": "Rows to skip, for paging. Default 0."},
		}),
		run: getTransactions,
	},
	{
		Name:  "get_budget_status",
		Title: "Budget status",
		Description: "Each budget for one calendar month: amount budgeted against amount spent (or received, for income budgets), " +
			"what remains and the percent used, with whose budget it is. A partner's budgets are included only if marked shared " +
			"and that partner shares budgets. Bills are not counted here; use get_bills.",
		InputSchema: objectSchema(map[string]interface{}{
			"month": strProp("Month as YYYY-MM. Default: the current month (UTC)."),
		}),
		run: getBudgetStatus,
	},
	{
		Name:  "get_spending_by_category",
		Title: "Spending by category",
		Description: "Total spending per category over a period, largest first, with the number of transactions and a split by household member. " +
			"Defaults to the current month. Transfers between accounts are not counted.",
		InputSchema: objectSchema(map[string]interface{}{
			"start_date": strProp("First day to include, YYYY-MM-DD. Default: first day of the current month."),
			"end_date":   strProp("Last day to include, YYYY-MM-DD. Default: today (UTC)."),
			"type":       map[string]interface{}{"type": "string", "enum": []string{"expense", "income"}, "description": "Total expenses (default) or income."},
		}),
		run: getSpendingByCategory,
	},
	{
		Name:  "get_bills",
		Title: "Upcoming bills",
		Description: "Recurring bills that are overdue or due within the next days, soonest first: amount, next due date, " +
			"whether this period is paid, autopay, payee and whose bill it is. A partner's bills are included only if marked shared " +
			"and that partner shares budgets.",
		InputSchema: objectSchema(map[string]interface{}{
			"days_ahead": map[string]interface{}{"type": "integer", "minimum": 1, "maximum": 366, "description": "How many days ahead to look. Default 30."},
		}),
		run: getBills,
	},
}

// WriteScopeTool is a tool only a write token can list or call. This package
// holds none: they are supplied by SetWriteTools.
type WriteScopeTool struct {
	Name        string
	Title       string
	Description string
	InputSchema map[string]interface{}
	// ReadOnly marks a tool that changes nothing (a lookup that goes with the write tools).
	ReadOnly bool
	Run      func(ctx context.Context, conn *sql.DB, who Principal, args json.RawMessage) (interface{}, error)
}

var writeTools []WriteScopeTool

// SetWriteTools installs the tools write tokens get on top of the read tools.
// It is called once, when the routes are mounted. A name that collides with a
// read tool is ignored: the read tool wins.
func SetWriteTools(list []WriteScopeTool) {
	kept := make([]WriteScopeTool, 0, len(list))
	for _, t := range list {
		if findTool(t.Name) == nil && t.Run != nil {
			kept = append(kept, t)
		}
	}
	writeTools = kept
}

func findWriteTool(name string) *WriteScopeTool {
	for i := range writeTools {
		if writeTools[i].Name == name {
			return &writeTools[i]
		}
	}
	return nil
}

// ToolError is a refusal whose text is safe and useful to give the caller.
type ToolError struct{ Msg string }

func (e ToolError) Error() string { return e.Msg }

// BadArg, DecodeArgs, ObjectSchema and StrProp let a write tool validate and
// describe its arguments the way the read tools do.
func BadArg(format string, a ...interface{}) error           { return badArg(format, a...) }
func DecodeArgs(raw json.RawMessage, into interface{}) error { return decodeArgs(raw, into) }
func ObjectSchema(props map[string]interface{}, required ...string) map[string]interface{} {
	s := objectSchema(props)
	if len(required) > 0 {
		s["required"] = required
	}
	return s
}
func StrProp(desc string) map[string]interface{} { return strProp(desc) }

// toolDefinitions is the tools/list payload for a token of this scope. A read
// token is shown the read tools only, each marked read-only.
func toolDefinitions(scope string) []map[string]interface{} {
	out := make([]map[string]interface{}, 0, len(tools)+len(writeTools))
	for _, t := range tools {
		out = append(out, map[string]interface{}{
			"name":        t.Name,
			"title":       t.Title,
			"description": t.Description,
			"inputSchema": t.InputSchema,
			"annotations": map[string]interface{}{
				"title":           t.Title,
				"readOnlyHint":    true,
				"destructiveHint": false,
				"idempotentHint":  true,
				"openWorldHint":   false,
			},
		})
	}
	if scope != ScopeWrite {
		return out
	}
	for _, t := range writeTools {
		out = append(out, map[string]interface{}{
			"name":        t.Name,
			"title":       t.Title,
			"description": t.Description,
			"inputSchema": t.InputSchema,
			"annotations": map[string]interface{}{
				"title":           t.Title,
				"readOnlyHint":    t.ReadOnly,
				"destructiveHint": false,
				"idempotentHint":  t.ReadOnly,
				"openWorldHint":   false,
			},
		})
	}
	return out
}

func findTool(name string) *toolDef {
	for i := range tools {
		if tools[i].Name == name {
			return &tools[i]
		}
	}
	return nil
}

// callTool runs tools/call. An unknown tool is a protocol error; a problem with
// the arguments or while running the tool is a result with isError set.
func callTool(ctx context.Context, conn *sql.DB, who Principal, params json.RawMessage) (interface{}, *rpcError) {
	var p struct {
		Name      string          `json:"name"`
		Arguments json.RawMessage `json:"arguments"`
	}
	if err := json.Unmarshal(params, &p); err != nil || p.Name == "" {
		return nil, &rpcError{Code: codeInvalidParams, Message: "tools/call needs a tool name"}
	}
	tool := findTool(p.Name)
	if tool == nil {
		wt := findWriteTool(p.Name)
		if wt == nil {
			return nil, &rpcError{Code: codeInvalidParams, Message: "Unknown tool: " + p.Name}
		}
		// The scope check comes before anything else: a read token reaches no
		// query and no code of a write tool.
		if who.Scope != ScopeWrite {
			return toolResult("This token is read-only and cannot use "+wt.Name+
				". Create a token that can make changes in CoupleFlow, under Settings.", true), nil
		}
		return finish(wt.Name, func() (interface{}, error) { return wt.Run(ctx, conn, who, p.Arguments) })
	}

	sc, err := loadScope(ctx, conn, who.UserID)
	if err != nil {
		log.Printf("mcp: %s: scope error: %v", tool.Name, err)
		return toolResult("Could not load the household for this token.", true), nil
	}
	return finish(tool.Name, func() (interface{}, error) { return tool.run(ctx, conn, sc, p.Arguments) })
}

// finish runs a tool and turns what it returns into a tools/call result.
func finish(name string, run func() (interface{}, error)) (interface{}, *rpcError) {
	out, err := run()
	var ae argError
	if errors.As(err, &ae) {
		return toolResult("Invalid arguments: "+ae.msg, true), nil
	}
	var te ToolError
	if errors.As(err, &te) {
		return toolResult(te.Msg, true), nil
	}
	if err != nil {
		log.Printf("mcp: %s: %v", name, err)
		return toolResult("The request could not be completed.", true), nil
	}
	text, err := json.Marshal(out)
	if err != nil {
		log.Printf("mcp: %s: encode: %v", name, err)
		return toolResult("The request could not be completed.", true), nil
	}
	return toolResult(string(text), false), nil
}

// decodeArgs reads tool arguments strictly: an argument the tool does not have
// (a user id, say) is an error, not something silently ignored.
func decodeArgs(raw json.RawMessage, into interface{}) error {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(into); err != nil {
		return badArg("%s", strings.TrimPrefix(err.Error(), "json: "))
	}
	return nil
}

const dateLayout = "2006-01-02"

func parseDate(field, v string) (time.Time, error) {
	t, err := time.Parse(dateLayout, strings.TrimSpace(v))
	if err != nil {
		return time.Time{}, badArg("%s must be a date like 2026-01-31", field)
	}
	return t, nil
}

func today() time.Time {
	n := nowFunc()
	return time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC)
}

// likePattern makes user text safe to use inside an ILIKE pattern.
func likePattern(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return "%" + r.Replace(s) + "%"
}

func sortStrings(s []string) { sort.Strings(s) }

func truncate(s string, max int) string {
	s = strings.Join(strings.Fields(s), " ")
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max-1]) + "…"
}
