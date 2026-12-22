package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

// All ids, names and amounts in these tests are made up.
const testWriteToken = WriteTokenPrefix + "made-up-test-token-value"

func expectWriteAuth(mock sqlmock.Sqlmock, userID string) {
	mock.ExpectQuery(authQuery).WithArgs(hashToken(testWriteToken), ScopeWrite).
		WillReturnRows(sqlmock.NewRows(authCols).AddRow(userID, testTokenID, "test assistant"))
}

// installFakeWriteTool registers one write tool that records whether it ran.
func installFakeWriteTool(t *testing.T) *int {
	t.Helper()
	ran := 0
	SetWriteTools([]WriteScopeTool{
		{
			Name: "change_something", Title: "Change something", Description: "A made-up tool that changes data, for tests only.",
			InputSchema: ObjectSchema(map[string]interface{}{"name": StrProp("A name.")}, "name"),
			Run: func(_ context.Context, _ *sql.DB, who Principal, _ json.RawMessage) (interface{}, error) {
				ran++
				return map[string]string{"by": who.TokenLabel, "token": who.TokenID, "scope": who.Scope}, nil
			},
		},
		// A write tool may not take the place of a read tool.
		{Name: "get_balances", Run: func(context.Context, *sql.DB, Principal, json.RawMessage) (interface{}, error) {
			ran += 100
			return nil, nil
		}},
	})
	t.Cleanup(func() { SetWriteTools(nil) })
	return &ran
}

func TestReadTokenCanNeitherSeeNorCallAWriteTool(t *testing.T) {
	ran := installFakeWriteTool(t)

	mock := newMock(t)
	expectAuth(mock, userAvery)
	reply := decodeReply(t, post(t, testToken, listBody))
	if len(reply.Result.Tools) != len(tools) {
		t.Fatalf("a read token is shown %d tools, want the %d read tools", len(reply.Result.Tools), len(tools))
	}

	mock = newMock(t)
	expectAuth(mock, userAvery)
	rec := post(t, testToken, callBody("change_something", `{"name":"x"}`))
	reply = decodeReply(t, rec)
	if !reply.Result.IsError || !strings.Contains(reply.Result.Content[0].Text, "read-only") {
		t.Fatalf("want a read-only refusal, got %s", rec.Body.String())
	}
	if *ran != 0 {
		t.Fatal("the write tool ran for a read token")
	}
	// Refused before the household or anything else was looked up.
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestWriteTokenSeesAndCallsWriteToolsAndKeepsTheReadTools(t *testing.T) {
	ran := installFakeWriteTool(t)

	mock := newMock(t)
	expectWriteAuth(mock, userAvery)
	reply := decodeReply(t, post(t, testWriteToken, listBody))
	if len(reply.Result.Tools) != len(tools)+1 {
		t.Fatalf("listed %d tools, want %d read tools and 1 write tool", len(reply.Result.Tools), len(tools))
	}
	last := reply.Result.Tools[len(reply.Result.Tools)-1]
	ann, _ := last["annotations"].(map[string]interface{})
	if last["name"] != "change_something" || ann["readOnlyHint"] != false || ann["destructiveHint"] != false {
		t.Fatalf("write tool listed as %v", last)
	}

	mock = newMock(t)
	expectWriteAuth(mock, userAvery)
	rec := post(t, testWriteToken, callBody("change_something", `{"name":"x"}`))
	reply = decodeReply(t, rec)
	if reply.Result.IsError || *ran != 1 {
		t.Fatalf("write tool did not run once: ran=%d %s", *ran, rec.Body.String())
	}
	text := reply.Result.Content[0].Text
	if !strings.Contains(text, testTokenID) || !strings.Contains(text, "test assistant") || !strings.Contains(text, `"scope":"write"`) {
		t.Fatalf("the tool was not told which token called it: %s", text)
	}

	// The read tool of the same name still answers; the impostor never runs.
	mock = newMock(t)
	expectWriteAuth(mock, userAvery)
	mock.ExpectQuery(hhQuery).WithArgs(userAvery).WillReturnRows(sqlmock.NewRows([]string{"household_id"}))
	mock.ExpectQuery(`FROM users u WHERE u.id = \$1`).WillReturnRows(sqlmock.NewRows([]string{"name"}).AddRow("Avery Example"))
	mock.ExpectQuery(`FROM account_balances ab`).WillReturnRows(sqlmock.NewRows([]string{"x"}))
	post(t, testWriteToken, callBody("get_balances", `{}`))
	if *ran != 1 {
		t.Fatal("a write tool replaced a read tool")
	}
}

func TestInitializeSaysWhetherTheTokenCanWrite(t *testing.T) {
	const initBody = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}`
	mock := newMock(t)
	expectAuth(mock, userAvery)
	if body := post(t, testToken, initBody).Body.String(); !strings.Contains(body, "read-only") || !strings.Contains(body, "Nothing here can change data") {
		t.Errorf("read token: %s", body)
	}
	mock = newMock(t)
	expectWriteAuth(mock, userAvery)
	if body := post(t, testWriteToken, initBody).Body.String(); !strings.Contains(body, "read and write") || !strings.Contains(body, "approves") {
		t.Errorf("write token: %s", body)
	}
}

// A token is looked up under the scope its prefix names, so a read token's
// value can never match a write row and the other way round.
func TestTokenPrefixDecidesTheScopeThatIsLookedUp(t *testing.T) {
	mock := newMock(t)
	conn, _ := dbPool()
	ctx := context.Background()

	mock.ExpectQuery(authQuery).WithArgs(hashToken(testWriteToken), ScopeWrite).WillReturnRows(sqlmock.NewRows(authCols))
	if who, err := AuthenticateToken(ctx, conn, testWriteToken); who != nil || err != nil {
		t.Fatalf("unknown write token: %v %v", who, err)
	}
	mock.ExpectQuery(authQuery).WithArgs(hashToken(testToken), ScopeRead).
		WillReturnRows(sqlmock.NewRows(authCols).AddRow(userAvery, testTokenID, "reader"))
	who, err := AuthenticateToken(ctx, conn, testToken)
	if err != nil || who == nil || who.Scope != ScopeRead || who.UserID != userAvery || who.TokenID != testTokenID {
		t.Fatalf("read token: %+v %v", who, err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestCreateWriteTokenNeedsToBeAskedFor(t *testing.T) {
	create := func(body string) (*httptest.ResponseRecorder, sqlmock.Sqlmock) {
		mock := newMock(t)
		rec := httptest.NewRecorder()
		if strings.Contains(body, `"write"`) {
			mock.ExpectQuery(`SELECT COUNT\(\*\) FROM mcp_access_tokens`).WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(0))
			mock.ExpectQuery(`INSERT INTO mcp_access_tokens`).
				WithArgs(sqlmock.AnyArg(), userAvery, sqlmock.AnyArg(), ScopeWrite, "helper").
				WillReturnRows(sqlmock.NewRows([]string{"created_at"}).AddRow(nowFunc()))
		}
		CreateTokenHandler(rec, asUser("POST", "/auth/mcp-tokens", body, userAvery))
		return rec, mock
	}

	rec, mock := create(`{"label":"helper","scope":"write"}`)
	var out map[string]string
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	if rec.Code != http.StatusCreated || out["scope"] != "write" || !strings.HasPrefix(out["token"], WriteTokenPrefix) {
		t.Fatalf("status %d: %v", rec.Code, out["scope"])
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}

	for _, body := range []string{`{"scope":"admin"}`, `{"scope":"WRITE"}`, `{"scope":"read write"}`} {
		rec, mock := create(body)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status %d", body, rec.Code)
		}
		if err := mock.ExpectationsWereMet(); err != nil { // nothing was stored
			t.Error(err)
		}
	}
}
