package mcpserver

import (
	"bytes"
	"database/sql/driver"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// capture records the value bound to a placeholder.
type capture struct{ got *string }

func (c capture) Match(v driver.Value) bool {
	s, ok := v.(string)
	*c.got = s
	return ok
}

// asUser is a request that RequireAuth already accepted for userID.
func asUser(method, path, body, userID string) *http.Request {
	req := httptest.NewRequest(method, path, bytes.NewBufferString(body))
	if userID == "" {
		return req
	}
	return middleware.WithAuthenticatedUserID(req, userID)
}

func TestCreateTokenShowsTheValueOnceAndStoresOnlyItsHash(t *testing.T) {
	mock := newMock(t)
	var storedHash string
	created := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	mock.ExpectQuery(`SELECT COUNT\(\*\) FROM mcp_access_tokens WHERE user_id = \$1 AND revoked_at IS NULL`).
		WithArgs(userAvery).WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(0))
	mock.ExpectQuery(`INSERT INTO mcp_access_tokens \(id, user_id, token_hash, scope, label\)`).
		WithArgs(sqlmock.AnyArg(), userAvery, capture{&storedHash}, ScopeRead, "assistant").
		WillReturnRows(sqlmock.NewRows([]string{"created_at"}).AddRow(created))

	rec := httptest.NewRecorder()
	CreateTokenHandler(rec, asUser("POST", "/auth/mcp-tokens", `{"label":"  assistant "}`, userAvery))
	if rec.Code != http.StatusCreated {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	var out map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	value := out["token"]
	if !strings.HasPrefix(value, TokenPrefix) || len(value) < 40 || out["scope"] != "read" || out["label"] != "assistant" {
		t.Fatalf("unexpected response: %v", out)
	}
	if storedHash != hashToken(value) || strings.Contains(storedHash, value) || len(storedHash) != 64 {
		t.Fatalf("the database was given %q, not the SHA-256 of the token", storedHash)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Errorf("response with a token may be cached")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestCreateTokenLimits(t *testing.T) {
	mock := newMock(t)
	mock.ExpectQuery(`SELECT COUNT\(\*\) FROM mcp_access_tokens`).WithArgs(userAvery).
		WillReturnRows(sqlmock.NewRows([]string{"n"}).AddRow(MaxActiveTokensPerUser))
	rec := httptest.NewRecorder()
	CreateTokenHandler(rec, asUser("POST", "/auth/mcp-tokens", ``, userAvery))
	if rec.Code != http.StatusConflict {
		t.Fatalf("status %d", rec.Code)
	}
	if err := mock.ExpectationsWereMet(); err != nil { // no INSERT happened
		t.Fatal(err)
	}
}

func TestListTokensNeverReturnsValuesOrHashes(t *testing.T) {
	mock := newMock(t)
	created := time.Date(2026, 12, 1, 8, 0, 0, 0, time.UTC)
	used := created.Add(time.Hour)
	// The query names its columns; token_hash is not one of them.
	mock.ExpectQuery(`^\s*SELECT id::text, label, scope, created_at, last_used_at, revoked_at\s+FROM mcp_access_tokens\s+WHERE user_id = \$1`).
		WithArgs(userAvery).
		WillReturnRows(sqlmock.NewRows([]string{"id", "label", "scope", "created_at", "last_used_at", "revoked_at"}).
			AddRow("tok-1", "assistant", "read", created, used, nil).
			AddRow("tok-2", "old", "read", created, nil, used))
	rec := httptest.NewRecorder()
	ListTokensHandler(rec, asUser("GET", "/auth/mcp-tokens", "", userAvery))
	body := rec.Body.String()
	if rec.Code != 200 || strings.Contains(body, TokenPrefix) || strings.Contains(body, "hash") || strings.Contains(body, `"token"`) {
		t.Fatalf("unexpected list: %d %s", rec.Code, body)
	}
	var out struct {
		Tokens []TokenInfo `json:"tokens"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil || len(out.Tokens) != 2 ||
		out.Tokens[0].LastUsedAt == nil || out.Tokens[0].RevokedAt != nil || out.Tokens[1].RevokedAt == nil {
		t.Fatalf("unexpected list: %s", body)
	}
}

func TestRevokeTokenIsLimitedToTheOwner(t *testing.T) {
	const tokenID = "4f4de3ef-7e00-4d64-8b82-a1882f791035"
	router := mux.NewRouter()
	router.HandleFunc("/auth/mcp-tokens/{id}", RevokeTokenHandler).Methods("DELETE")
	revoke := func(userID, id string) int {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, asUser("DELETE", "/auth/mcp-tokens/"+id, "", userID))
		return rec.Code
	}
	const stmt = `UPDATE mcp_access_tokens SET revoked_at = NOW\(\)\s+WHERE id = \$1 AND user_id = \$2 AND revoked_at IS NULL`

	mock := newMock(t)
	mock.ExpectExec(stmt).WithArgs(tokenID, userAvery).WillReturnResult(sqlmock.NewResult(0, 1))
	if code := revoke(userAvery, tokenID); code != 200 {
		t.Fatalf("owner: status %d", code)
	}

	// Another user's attempt is bound to that user's id, matches no row, and reads as "not found".
	mock.ExpectExec(stmt).WithArgs(tokenID, userCasey).WillReturnResult(sqlmock.NewResult(0, 0))
	if code := revoke(userCasey, tokenID); code != 404 {
		t.Fatalf("other user: status %d", code)
	}
	if code := revoke(userAvery, "not-a-uuid"); code != 404 {
		t.Fatalf("bad id: status %d", code)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestTokenEndpointsNeedASignedInUser(t *testing.T) {
	mock := newMock(t)
	for name, h := range map[string]http.HandlerFunc{"create": CreateTokenHandler, "list": ListTokensHandler, "revoke": RevokeTokenHandler} {
		rec := httptest.NewRecorder()
		h(rec, asUser("POST", "/auth/mcp-tokens", `{"user_id":"`+userAvery+`"}`, ""))
		if rec.Code != http.StatusUnauthorized {
			t.Errorf("%s without a session: status %d", name, rec.Code)
		}
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestAuthenticateTokenIgnoresValuesThatAreNotReadTokens(t *testing.T) {
	mock := newMock(t)
	conn, _ := dbPool()
	for _, raw := range []string{"", "abc", "eyJhbGciOiJIUzI1NiJ9.e30.x", TokenPrefix + strings.Repeat("x", 300)} {
		if uid, err := AuthenticateToken(httptest.NewRequest("GET", "/", nil).Context(), conn, raw); uid != "" || err != nil {
			t.Errorf("%q: got user %q, err %v", raw, uid, err)
		}
	}
	if err := mock.ExpectationsWereMet(); err != nil { // no lookup ran
		t.Fatal(err)
	}
}
