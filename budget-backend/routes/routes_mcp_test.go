package routes

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/auth"
	"github.com/aboogie/budget-backend/db"
	"github.com/gorilla/mux"
)

// A read token opens /mcp and nothing else; a login session opens /auth and not /mcp.
func TestReadTokensAndLoginSessionsDoNotCross(t *testing.T) {
	t.Setenv("JWT_SECRET", "made-up-test-secret")
	conn, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	defer db.OverridePool(conn)()

	router := mux.NewRouter()
	MountMCP(router)
	do := func(method, path, bearer, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+bearer)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	const readToken = "cfro_made-up-test-token-value"
	for _, route := range [][2]string{{"GET", "/auth/mcp-tokens"}, {"POST", "/auth/mcp-tokens"}, {"DELETE", "/auth/mcp-tokens/4f4de3ef-7e00-4d64-8b82-a1882f791035"}} {
		if rec := do(route[0], route[1], readToken, `{}`); rec.Code != http.StatusUnauthorized {
			t.Errorf("read token on %s %s: status %d", route[0], route[1], rec.Code)
		}
	}

	loginJWT, err := auth.GenerateToken("11111111-1111-4111-8111-111111111111")
	if err != nil {
		t.Fatal(err)
	}
	if rec := do("POST", "/mcp", loginJWT, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`); rec.Code != http.StatusUnauthorized {
		t.Errorf("login JWT on /mcp: status %d: %s", rec.Code, rec.Body.String())
	}

	// None of the above reached the database: no query was expected.
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}

	// And the route is really mounted: a valid read token gets the tool list.
	mock.ExpectQuery(`UPDATE mcp_access_tokens SET last_used_at`).
		WillReturnRows(sqlmock.NewRows([]string{"user_id", "id", "label"}).AddRow("11111111-1111-4111-8111-111111111111", "99999999-0000-4000-8000-000000000001", "test"))
	rec := do("POST", "/mcp", readToken, `{"jsonrpc":"2.0","id":1,"method":"tools/list"}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "get_balances") {
		t.Errorf("valid read token on /mcp: status %d: %s", rec.Code, rec.Body.String())
	}
}
