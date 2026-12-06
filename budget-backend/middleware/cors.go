package middleware

import (
	"net/http"
	"net/url"
	"os"
	"strings"
)

// OriginAllowed reports whether a browser page at origin may call the API with the user's session.
//
// CORS_ALLOWED_ORIGINS is a comma-separated list of exact origins (https://app.example.com). When it
// is not set, only pages served from this machine (localhost, 127.0.0.1, [::1], any port) are
// allowed, which is what local development needs. The phone apps send no Origin and are not
// affected by this list.
func OriginAllowed(origin string) bool {
	if origin == "" {
		return false
	}
	configured := strings.TrimSpace(os.Getenv("CORS_ALLOWED_ORIGINS"))
	if configured == "" {
		return isLocalOrigin(origin)
	}
	for _, allowed := range strings.Split(configured, ",") {
		allowed = strings.TrimRight(strings.TrimSpace(allowed), "/")
		if allowed != "" && strings.EqualFold(allowed, origin) {
			return true
		}
	}
	return false
}

func isLocalOrigin(origin string) bool {
	u, err := url.Parse(origin)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return false
	}
	switch u.Hostname() {
	case "localhost", "127.0.0.1", "::1":
		return true
	}
	return false
}

// EnableCORS answers browsers' cross-origin checks. Only origins on the allow-list are named in the
// response, so a page on any other site cannot read the API's answers or send the session cookie.
func EnableCORS(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		// The answer depends on who asks; caches must not hand one origin's answer to another.
		w.Header().Add("Vary", "Origin")

		if OriginAllowed(origin) {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Max-Age", "600")
		}

		if r.Method == http.MethodOptions {
			// A preflight from an origin that is not allowed gets no CORS headers, so the browser
			// never sends the real request.
			w.WriteHeader(http.StatusOK)
			return
		}

		h.ServeHTTP(w, r)
	})
}
