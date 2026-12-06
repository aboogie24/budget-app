package middleware

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Browsers preflight every non-simple request and refuse to send it unless
// the method is listed. The web app uses each of these against the API.
func TestEnableCORS_PreflightAllowsEveryMethodTheAppUses(t *testing.T) {
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://app.example.com")
	reached := false
	h := EnableCORS(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))

	req := httptest.NewRequest(http.MethodOptions, "/auth/transactions/123/verify", nil)
	req.Header.Set("Origin", "https://app.example.com")
	req.Header.Set("Access-Control-Request-Method", "PATCH")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("preflight status = %d, want 200", rec.Code)
	}
	if reached {
		t.Error("preflight must be answered by the middleware, not passed to the handler")
	}
	allowed := rec.Header().Get("Access-Control-Allow-Methods")
	for _, m := range []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"} {
		found := false
		for _, a := range strings.Split(allowed, ",") {
			if strings.TrimSpace(a) == m {
				found = true
			}
		}
		if !found {
			t.Errorf("Access-Control-Allow-Methods %q is missing %s", allowed, m)
		}
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "https://app.example.com" {
		t.Errorf("Access-Control-Allow-Origin = %q, want the request origin", got)
	}
}

func corsFor(t *testing.T, method, origin string) *httptest.ResponseRecorder {
	t.Helper()
	h := EnableCORS(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	req := httptest.NewRequest(method, "/auth/transactions", nil)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

// Any website could read a signed-in user's data if the API named every origin as allowed.
func TestEnableCORS_OnlyNamesOriginsOnTheList(t *testing.T) {
	t.Setenv("CORS_ALLOWED_ORIGINS", "https://app.example.com, https://other.example.com/")

	for _, origin := range []string{"https://app.example.com", "https://other.example.com"} {
		rec := corsFor(t, http.MethodGet, origin)
		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Errorf("%s: Access-Control-Allow-Origin = %q, want it allowed", origin, got)
		}
		if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "true" {
			t.Errorf("%s: credentials not allowed", origin)
		}
	}

	for _, origin := range []string{
		"https://evil.example.net",
		"https://app.example.com.evil.net",
		"http://app.example.com",
		"http://localhost:8081", // the list replaces the local default
		"null",
	} {
		for _, method := range []string{http.MethodGet, http.MethodOptions} {
			rec := corsFor(t, method, origin)
			if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
				t.Errorf("%s %s: Access-Control-Allow-Origin = %q, want none", method, origin, got)
			}
			if got := rec.Header().Get("Access-Control-Allow-Credentials"); got != "" {
				t.Errorf("%s %s: credentials allowed for an origin off the list", method, origin)
			}
		}
	}
}

func TestEnableCORS_WithNoListOnlyLocalPagesAreAllowed(t *testing.T) {
	t.Setenv("CORS_ALLOWED_ORIGINS", "")

	for _, origin := range []string{"http://localhost:8081", "http://127.0.0.1:4173", "http://[::1]:3000"} {
		if got := corsFor(t, http.MethodGet, origin).Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Errorf("%s: Access-Control-Allow-Origin = %q, want it allowed", origin, got)
		}
	}
	for _, origin := range []string{"https://evil.example.net", "http://localhost.evil.net", "file://localhost"} {
		if got := corsFor(t, http.MethodGet, origin).Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("%s: Access-Control-Allow-Origin = %q, want none", origin, got)
		}
	}
}

// The phone apps send no Origin; they must keep working and need no CORS headers.
func TestEnableCORS_RequestWithoutOriginPassesThrough(t *testing.T) {
	reached := false
	h := EnableCORS(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/auth/transactions", nil))
	if !reached {
		t.Fatal("a request without Origin must reach the handler")
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("Access-Control-Allow-Origin = %q, want none", got)
	}
}
