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
