package middleware

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/aboogie/budget-backend/auth"
	"github.com/gorilla/mux"
)

const (
	userA = "11111111-1111-4111-8111-111111111111"
	userB = "22222222-2222-4222-8222-222222222222"
)

// seen records what a handler behind RequireAuth was given.
type seen struct {
	reached bool
	uid     string
	header  string
	body    string
}

func protectedRouter(s *seen) http.Handler {
	r := mux.NewRouter()
	authRoutes := r.PathPrefix("/auth").Subrouter()
	authRoutes.Use(RequireAuth)
	h := func(w http.ResponseWriter, r *http.Request) {
		s.reached = true
		s.uid = AuthenticatedUserID(r)
		s.header = r.Header.Get("X-User-ID")
		b, _ := io.ReadAll(r.Body)
		s.body = string(b)
	}
	authRoutes.HandleFunc("/things", h)
	authRoutes.HandleFunc("/budgets/user/{user_id}", h)
	r.HandleFunc("/login-as/{id}", func(w http.ResponseWriter, r *http.Request) {
		session, _ := GetSession(w, r)
		session.Values["user_id"] = mux.Vars(r)["id"]
		session.Save(r, w)
	})
	r.HandleFunc("/logout", func(w http.ResponseWriter, r *http.Request) { EndSession(w, r) })
	return r
}

func bearerFor(t *testing.T, uid string) string {
	t.Helper()
	t.Setenv("JWT_SECRET", "test-secret-for-middleware-tests")
	token, err := auth.GenerateToken(uid)
	if err != nil {
		t.Fatalf("GenerateToken: %v", err)
	}
	return "Bearer " + token
}

// sessionCookie signs in as uid and returns the cookie the browser would hold.
func sessionCookie(t *testing.T, h http.Handler, uid string) *http.Cookie {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/login-as/"+uid, nil))
	for _, c := range rec.Result().Cookies() {
		if c.Name == "budget-session" {
			return c
		}
	}
	t.Fatal("no session cookie was set")
	return nil
}

func do(h http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestRequireAuth_RefusesRequestsThatAreNotSignedIn(t *testing.T) {
	var s seen
	h := protectedRouter(&s)

	req := httptest.NewRequest(http.MethodGet, "/auth/things", nil)
	req.Header.Set("X-User-ID", userA)
	if rec := do(h, req); rec.Code != http.StatusUnauthorized {
		t.Fatalf("status = %d, want 401", rec.Code)
	}
	if s.reached {
		t.Error("the handler ran without a sign-in")
	}

	req = httptest.NewRequest(http.MethodGet, "/auth/things", nil)
	req.Header.Set("Authorization", "Bearer not-a-token")
	if rec := do(h, req); rec.Code != http.StatusUnauthorized {
		t.Fatalf("bad token: status = %d, want 401", rec.Code)
	}
}

// A signed-in user must not be able to act as someone else by naming their id.
func TestRequireAuth_RefusesAnotherUsersID(t *testing.T) {
	bearer := bearerFor(t, userB)
	cases := []struct {
		name, method, target, contentType, body string
	}{
		{"query", http.MethodGet, "/auth/things?user_id=" + userA, "", ""},
		{"repeated query", http.MethodGet, "/auth/things?user_id=" + userB + "&user_id=" + userA, "", ""},
		{"path", http.MethodGet, "/auth/budgets/user/" + userA, "", ""},
		{"json body", http.MethodPost, "/auth/things", "application/json", `{"amount":5,"user_id":"` + userA + `"}`},
		{"json body, other case", http.MethodPost, "/auth/things", "application/json; charset=utf-8", `{"User_ID":"` + userA + `"}`},
		// Handlers decode a JSON body whatever the request calls it, so the label must not matter.
		{"json body labelled text/plain", http.MethodPost, "/auth/things", "text/plain", `{"user_id":"` + userA + `"}`},
		{"json body labelled as a form", http.MethodPost, "/auth/things", "application/x-www-form-urlencoded", `{"user_id":"` + userA + `"}`},
		{"json body, no content type", http.MethodPost, "/auth/things", "", `{"user_id":"` + userA + `"}`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			var s seen
			req := httptest.NewRequest(c.method, c.target, strings.NewReader(c.body))
			req.Header.Set("Authorization", bearer)
			if c.contentType != "" {
				req.Header.Set("Content-Type", c.contentType)
			}
			rec := do(protectedRouter(&s), req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("status = %d, want 403", rec.Code)
			}
			if s.reached {
				t.Error("the handler ran for another user's id")
			}
		})
	}
}

func TestRequireAuth_AllowsTheUsersOwnIDAndKeepsTheBody(t *testing.T) {
	bearer := bearerFor(t, userB)
	body := `{"amount":5,"user_id":"` + userB + `","note":"` + strings.Repeat("x", 5000) + `"}`

	var s seen
	req := httptest.NewRequest(http.MethodPost, "/auth/things?user_id="+userB, strings.NewReader(body))
	req.Header.Set("Authorization", bearer)
	req.Header.Set("Content-Type", "application/json")
	if rec := do(protectedRouter(&s), req); rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if s.uid != userB {
		t.Errorf("handler saw user %q, want %q", s.uid, userB)
	}
	if s.body != body {
		t.Errorf("handler got a changed body (%d bytes, want %d)", len(s.body), len(body))
	}

	s = seen{}
	req = httptest.NewRequest(http.MethodGet, "/auth/budgets/user/"+userB, nil)
	req.Header.Set("Authorization", bearer)
	if rec := do(protectedRouter(&s), req); rec.Code != http.StatusOK || !s.reached {
		t.Fatalf("own id in the path: status = %d, reached = %v", rec.Code, s.reached)
	}

	// Bodies that are not a JSON object with a string user_id are left to the handler.
	for _, b := range []string{`[1,2,3]`, `not json`, `{"user_id":null}`, `{"user_id":7}`, ``} {
		s = seen{}
		req = httptest.NewRequest(http.MethodPost, "/auth/things", strings.NewReader(b))
		req.Header.Set("Authorization", bearer)
		req.Header.Set("Content-Type", "application/json")
		if rec := do(protectedRouter(&s), req); rec.Code != http.StatusOK || s.body != b {
			t.Errorf("body %q: status = %d, handler got %q", b, rec.Code, s.body)
		}
	}
}

// Handlers read X-User-ID as the acting user; a client must not be able to choose it.
func TestRequireAuth_OverwritesXUserID(t *testing.T) {
	var s seen
	req := httptest.NewRequest(http.MethodPost, "/auth/things", nil)
	req.Header.Set("Authorization", bearerFor(t, userB))
	req.Header.Set("X-User-ID", userA)
	if rec := do(protectedRouter(&s), req); rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	if s.header != userB {
		t.Errorf("X-User-ID reached the handler as %q, want the signed-in user %q", s.header, userB)
	}
}

func TestSessionCookie_IsNotReadableByScriptsAndStaysOnHTTPS(t *testing.T) {
	var s seen
	c := sessionCookie(t, protectedRouter(&s), userA)
	if !c.HttpOnly {
		t.Error("cookie is readable by page scripts (HttpOnly not set)")
	}
	if !c.Secure {
		t.Error("cookie would be sent over plain http (Secure not set)")
	}
	if c.SameSite != http.SameSiteLaxMode {
		t.Errorf("SameSite = %v, want Lax", c.SameSite)
	}
	if c.MaxAge != sessionMaxAgeSeconds {
		t.Errorf("MaxAge = %d, want %d", c.MaxAge, sessionMaxAgeSeconds)
	}
	if strings.Contains(c.Value, userA) {
		t.Error("cookie value carries the user id in the clear")
	}
}

func TestRequireAuth_CookieSignInWorksAndSignOutEndsIt(t *testing.T) {
	var s seen
	h := protectedRouter(&s)
	c := sessionCookie(t, h, userA)

	req := httptest.NewRequest(http.MethodGet, "/auth/things?user_id="+userA, nil)
	req.AddCookie(c)
	if rec := do(h, req); rec.Code != http.StatusOK || s.uid != userA {
		t.Fatalf("status = %d, user = %q; want 200 as %q", rec.Code, s.uid, userA)
	}

	// The cookie holder cannot name someone else either.
	req = httptest.NewRequest(http.MethodGet, "/auth/things?user_id="+userB, nil)
	req.AddCookie(c)
	if rec := do(h, req); rec.Code != http.StatusForbidden {
		t.Fatalf("other user's id with a cookie: status = %d, want 403", rec.Code)
	}

	req = httptest.NewRequest(http.MethodPost, "/logout", nil)
	req.AddCookie(c)
	rec := do(h, req)
	var cleared *http.Cookie
	for _, k := range rec.Result().Cookies() {
		if k.Name == "budget-session" {
			cleared = k
		}
	}
	if cleared == nil || cleared.MaxAge >= 0 {
		t.Fatalf("sign-out did not tell the browser to drop the cookie: %+v", cleared)
	}
}

// With a cookie the browser signs every request by itself, so a change must come from our page.
func TestRequireAuth_CookieChangesMustComeFromAnAllowedPage(t *testing.T) {
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://app.example.com")
	var s seen
	h := protectedRouter(&s)
	c := sessionCookie(t, h, userA)

	post := func(headers map[string]string) int {
		s = seen{}
		req := httptest.NewRequest(http.MethodPost, "/auth/things", nil)
		req.AddCookie(c)
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		return do(h, req).Code
	}

	if code := post(map[string]string{"Origin": "https://app.example.com"}); code != http.StatusOK {
		t.Errorf("our own page: status = %d, want 200", code)
	}
	if code := post(map[string]string{"Origin": "https://evil.example.net"}); code != http.StatusForbidden || s.reached {
		t.Errorf("another site: status = %d, reached = %v; want 403", code, s.reached)
	}
	if code := post(map[string]string{"Sec-Fetch-Site": "cross-site"}); code != http.StatusForbidden {
		t.Errorf("cross-site without Origin: status = %d, want 403", code)
	}
	if code := post(nil); code != http.StatusOK {
		t.Errorf("no Origin (not a browser): status = %d, want 200", code)
	}

	// Reading is not a change, and a token is not sent by the browser on its own.
	req := httptest.NewRequest(http.MethodGet, "/auth/things", nil)
	req.AddCookie(c)
	req.Header.Set("Origin", "https://evil.example.net")
	if rec := do(h, req); rec.Code != http.StatusOK {
		t.Errorf("GET with a cookie: status = %d, want 200", rec.Code)
	}
	req = httptest.NewRequest(http.MethodPost, "/auth/things", nil)
	req.Header.Set("Authorization", bearerFor(t, userA))
	req.Header.Set("Origin", "https://evil.example.net")
	if rec := do(h, req); rec.Code != http.StatusOK {
		t.Errorf("POST with a token: status = %d, want 200", rec.Code)
	}
}

// When both are sent, the token decides: the phone apps keep a cookie jar too.
func TestRequireAuth_TokenWinsOverCookie(t *testing.T) {
	var s seen
	h := protectedRouter(&s)
	c := sessionCookie(t, h, userA)
	req := httptest.NewRequest(http.MethodGet, "/auth/things", nil)
	req.AddCookie(c)
	req.Header.Set("Authorization", bearerFor(t, userB))
	if rec := do(h, req); rec.Code != http.StatusOK || s.uid != userB {
		t.Fatalf("status = %d, user = %q; want 200 as %q", rec.Code, s.uid, userB)
	}
}
