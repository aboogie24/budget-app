package mcpserver

import (
	"database/sql/driver"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/db"
)

// All ids, names and amounts in these tests are made up.
const (
	testToken  = TokenPrefix + "made-up-test-token-value"
	userAvery  = "11111111-1111-4111-8111-111111111111"
	userBlake  = "22222222-2222-4222-8222-222222222222"
	userCasey  = "33333333-3333-4333-8333-333333333333"
	homeAvery  = "aaaaaaaa-0000-4000-8000-000000000001"
	homeCasey  = "aaaaaaaa-0000-4000-8000-000000000002"
	authQuery  = `UPDATE mcp_access_tokens SET last_used_at = NOW\(\)\s+WHERE token_hash = \$1 AND revoked_at IS NULL AND scope = \$2`
	hhQuery    = `SELECT household_id FROM household_members WHERE user_id = \$1`
	scopeQuery = `FROM household_members hm\s+JOIN users u`
)

var authCols = []string{"user_id", "id", "label"}

const testTokenID = "99999999-0000-4000-8000-000000000001"

func newMock(t *testing.T) sqlmock.Sqlmock {
	t.Helper()
	conn, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("sqlmock: %v", err)
	}
	restore := db.OverridePool(conn)
	fixed := time.Date(2026, 12, 6, 15, 0, 0, 0, time.UTC)
	nowFunc = func() time.Time { return fixed }
	t.Cleanup(func() {
		restore()
		conn.Close()
		nowFunc = func() time.Time { return time.Now().UTC() }
	})
	return mock
}

// expectAuth: the presented token resolves to userID.
func expectAuth(mock sqlmock.Sqlmock, userID string) {
	mock.ExpectQuery(authQuery).WithArgs(hashToken(testToken), ScopeRead).
		WillReturnRows(sqlmock.NewRows(authCols).AddRow(userID, testTokenID, "test assistant"))
}

type member struct {
	id, name              string
	shareTx, shareBudgets bool
}

// expectScope: userID belongs to householdID, which has these members.
func expectScope(mock sqlmock.Sqlmock, userID, householdID string, members ...member) {
	mock.ExpectQuery(hhQuery).WithArgs(userID).
		WillReturnRows(sqlmock.NewRows([]string{"household_id"}).AddRow(householdID))
	rows := sqlmock.NewRows([]string{"user_id", "name", "share_tx", "share_budgets"})
	for _, m := range members {
		rows.AddRow(m.id, m.name, m.shareTx, m.shareBudgets)
	}
	mock.ExpectQuery(scopeQuery).WithArgs(householdID).WillReturnRows(rows)
}

func averyAndBlake(blakeSharesTx, blakeSharesBudgets bool) []member {
	return []member{
		{userAvery, "Avery Example", true, true},
		{userBlake, "Blake Example", blakeSharesTx, blakeSharesBudgets},
	}
}

func pgArray(ids ...string) driver.Value {
	if len(ids) == 0 {
		return "{}"
	}
	return `{"` + strings.Join(ids, `","`) + `"}`
}

func post(t *testing.T, token, body string, headers ...string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	Handler().ServeHTTP(rec, req)
	return rec
}

type rpcReply struct {
	Result struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
		IsError bool                     `json:"isError"`
		Tools   []map[string]interface{} `json:"tools"`
	} `json:"result"`
	Error *rpcError `json:"error"`
}

func decodeReply(t *testing.T, rec *httptest.ResponseRecorder) rpcReply {
	t.Helper()
	var r rpcReply
	if err := json.Unmarshal(rec.Body.Bytes(), &r); err != nil {
		t.Fatalf("reply is not JSON: %v: %s", err, rec.Body.String())
	}
	return r
}

func callBody(tool, args string) string {
	return `{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"` + tool + `","arguments":` + args + `}}`
}

// callOK runs a tool call and returns its decoded JSON text.
func callOK(t *testing.T, mock sqlmock.Sqlmock, tool, args string) (map[string]interface{}, string) {
	t.Helper()
	rec := post(t, testToken, callBody(tool, args))
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: status %d: %s", tool, rec.Code, rec.Body.String())
	}
	reply := decodeReply(t, rec)
	if reply.Error != nil || reply.Result.IsError || len(reply.Result.Content) != 1 || reply.Result.Content[0].Type != "text" {
		t.Fatalf("%s: unexpected reply: %s", tool, rec.Body.String())
	}
	text := reply.Result.Content[0].Text
	var out map[string]interface{}
	if err := json.Unmarshal([]byte(text), &out); err != nil {
		t.Fatalf("%s: result text is not JSON: %v", tool, err)
	}
	if len(text) > maxResultChars {
		t.Fatalf("%s: result is %d characters", tool, len(text))
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("%s: %v", tool, err)
	}
	return out, text
}

func list(t *testing.T, out map[string]interface{}, key string) []map[string]interface{} {
	t.Helper()
	raw, ok := out[key].([]interface{})
	if !ok {
		t.Fatalf("result has no list %q: %v", key, out)
	}
	rows := make([]map[string]interface{}, len(raw))
	for i, r := range raw {
		rows[i] = r.(map[string]interface{})
	}
	return rows
}

var errSecretDriver = errorString(`pq: relation "account_balances" is on fire`)

type errorString string

func (e errorString) Error() string { return string(e) }

func readSource(t *testing.T, file string) string {
	t.Helper()
	src, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(src)
}

func toDriverValues(in []interface{}) []driver.Value {
	out := make([]driver.Value, len(in))
	for i, v := range in {
		out[i] = v
	}
	return out
}
