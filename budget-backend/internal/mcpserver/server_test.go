package mcpserver

import (
	"encoding/json"
	"go/parser"
	"go/token"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/auth"
)

const listBody = `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`

func TestMCPRejectsRequestsWithoutAValidToken(t *testing.T) {
	t.Setenv("JWT_SECRET", "made-up-test-secret")
	loginJWT, err := auth.GenerateToken(userAvery)
	if err != nil {
		t.Fatal(err)
	}

	t.Run("no Authorization header", func(t *testing.T) {
		mock := newMock(t)
		rec := post(t, "", listBody)
		if rec.Code != http.StatusUnauthorized || rec.Header().Get("WWW-Authenticate") == "" {
			t.Fatalf("status %d, WWW-Authenticate %q", rec.Code, rec.Header().Get("WWW-Authenticate"))
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Fatal(err)
		}
	})

	// Neither value is a read token, so neither is even looked up.
	for name, tok := range map[string]string{"a login JWT": loginJWT, "an arbitrary string": "not-a-token"} {
		t.Run(name, func(t *testing.T) {
			mock := newMock(t)
			if rec := post(t, tok, listBody); rec.Code != http.StatusUnauthorized {
				t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}

	// An unknown token and a revoked one look the same to the lookup: it only
	// matches rows with revoked_at IS NULL (asserted by authQuery), and finds none.
	t.Run("unknown or revoked token", func(t *testing.T) {
		mock := newMock(t)
		mock.ExpectQuery(authQuery).WithArgs(hashToken(testToken)).
			WillReturnRows(sqlmock.NewRows([]string{"user_id"}))
		rec := post(t, testToken, listBody)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "tools") {
			t.Fatalf("a rejected request got data: %s", rec.Body.String())
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Fatal(err)
		}
	})
}

func TestMCPProtocol(t *testing.T) {
	t.Run("initialize echoes a supported version", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		rec := post(t, testToken, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}`)
		var reply struct {
			ID     int `json:"id"`
			Result struct {
				ProtocolVersion string                 `json:"protocolVersion"`
				Capabilities    map[string]interface{} `json:"capabilities"`
				ServerInfo      map[string]string      `json:"serverInfo"`
			} `json:"result"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &reply); err != nil {
			t.Fatal(err)
		}
		if rec.Code != 200 || reply.ID != 1 || reply.Result.ProtocolVersion != "2025-06-18" ||
			reply.Result.Capabilities["tools"] == nil || reply.Result.ServerInfo["name"] != serverName {
			t.Fatalf("unexpected initialize reply: %s", rec.Body.String())
		}
		if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
			t.Fatalf("content type %q", ct)
		}
	})

	t.Run("initialize offers the newest version for an unknown one", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		rec := post(t, testToken, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}`)
		if !strings.Contains(rec.Body.String(), `"protocolVersion":"`+supportedProtocolVersions[0]+`"`) {
			t.Fatalf("unexpected reply: %s", rec.Body.String())
		}
	})

	cases := []struct {
		name, body string
		headers    []string
		status     int
		code       int
	}{
		{"notification gets 202 and no body", `{"jsonrpc":"2.0","method":"notifications/initialized"}`, nil, 202, 0},
		{"ping", `{"jsonrpc":"2.0","id":2,"method":"ping"}`, nil, 200, 0},
		{"unknown method", `{"jsonrpc":"2.0","id":2,"method":"resources/list"}`, nil, 200, codeMethodNotFound},
		{"batch", `[{"jsonrpc":"2.0","id":2,"method":"ping"}]`, nil, 400, codeInvalidRequest},
		{"not JSON", `{nope`, nil, 400, codeParseError},
		{"unsupported protocol version header", listBody, []string{"MCP-Protocol-Version", "1999-01-01"}, 400, codeInvalidRequest},
		{"page of another site", listBody, []string{"Origin", "https://elsewhere.example"}, 403, 0},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			mock := newMock(t)
			if c.status != 403 { // the Origin check comes before the token lookup
				expectAuth(mock, userAvery)
			}
			rec := post(t, testToken, c.body, c.headers...)
			if rec.Code != c.status {
				t.Fatalf("status %d, want %d: %s", rec.Code, c.status, rec.Body.String())
			}
			if c.status == 202 && rec.Body.Len() != 0 {
				t.Fatalf("202 with a body: %s", rec.Body.String())
			}
			if c.code != 0 {
				if reply := decodeReply(t, rec); reply.Error == nil || reply.Error.Code != c.code {
					t.Fatalf("want error %d: %s", c.code, rec.Body.String())
				}
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}

	t.Run("GET is not offered", func(t *testing.T) {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		req := httptest.NewRequest(http.MethodGet, "/mcp", nil)
		req.Header.Set("Authorization", "Bearer "+testToken)
		rec := httptest.NewRecorder()
		Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusMethodNotAllowed || rec.Header().Get("Allow") != "POST" {
			t.Fatalf("status %d Allow %q", rec.Code, rec.Header().Get("Allow"))
		}
	})
}

// The names of the in-app assistant's tools that change data, and of its other
// tools: none may be listed or callable here.
var toolsThatMustNotExist = []string{
	"create_budget", "log_transaction", "create_category", "assign_transaction_category",
	"upsert_category_rule", "create_savings_goal", "update_savings_goal", "create_financial_plan",
	"remember_fact", "web_search", "get_financial_snapshot", "get_partner_status",
}

func TestOnlyTheFiveReadToolsExist(t *testing.T) {
	mock := newMock(t)
	expectAuth(mock, userAvery)
	reply := decodeReply(t, post(t, testToken, listBody))

	want := []string{"get_balances", "get_transactions", "get_budget_status", "get_spending_by_category", "get_bills"}
	if len(reply.Result.Tools) != len(want) {
		t.Fatalf("listed %d tools, want %d", len(reply.Result.Tools), len(want))
	}
	for i, tool := range reply.Result.Tools {
		if tool["name"] != want[i] {
			t.Errorf("tool %d is %v, want %s", i, tool["name"], want[i])
		}
		ann, _ := tool["annotations"].(map[string]interface{})
		if ann["readOnlyHint"] != true || ann["destructiveHint"] != false {
			t.Errorf("%v: annotations %v do not mark it read-only", tool["name"], ann)
		}
		if desc, _ := tool["description"].(string); len(desc) < 40 {
			t.Errorf("%v: description too short", tool["name"])
		}
		schema, _ := tool["inputSchema"].(map[string]interface{})
		if schema["type"] != "object" || schema["additionalProperties"] != false {
			t.Errorf("%v: input schema %v", tool["name"], schema)
		}
		props, _ := schema["properties"].(map[string]interface{})
		for _, forbidden := range []string{"user_id", "household_id", "scope"} {
			if _, has := props[forbidden]; has {
				t.Errorf("%v accepts %q; the token alone decides whose data is read", tool["name"], forbidden)
			}
		}
	}

	// Calling one is refused before any household or data query runs.
	for _, name := range toolsThatMustNotExist {
		mock := newMock(t)
		expectAuth(mock, userAvery)
		rec := post(t, testToken, callBody(name, `{"name":"x","amount":1}`))
		reply := decodeReply(t, rec)
		if reply.Error == nil || reply.Error.Code != codeInvalidParams || len(reply.Result.Content) != 0 {
			t.Errorf("%s: want an unknown-tool error, got %s", name, rec.Body.String())
		}
		if err := mock.ExpectationsWereMet(); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// The package must stay unable to change data or to reach code that can:
// it imports neither the in-app assistant's tool dispatcher nor the HTTP
// handlers, and outside the token store it holds no statement that writes.
func TestPackageCannotWriteFinancialData(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	fset := token.NewFileSet()
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(fset, file, nil, parser.ImportsOnly)
		if err != nil {
			t.Fatal(err)
		}
		for _, imp := range parsed.Imports {
			path := strings.Trim(imp.Path.Value, `"`)
			if strings.HasSuffix(path, "/internal/ai") || strings.HasSuffix(path, "/handlers") {
				t.Errorf("%s imports %s", file, path)
			}
		}
		if file == "tokens.go" || file == "token_handlers.go" {
			continue // the token store and its endpoints: they create, revoke and time-stamp tokens, nothing else
		}
		src, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		for _, verb := range []string{"INSERT ", "UPDATE ", "DELETE ", "ExecContext", ".Exec("} {
			if strings.Contains(string(src), verb) {
				t.Errorf("%s contains %q", file, verb)
			}
		}
	}
}
