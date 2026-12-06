package middleware

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"

	"github.com/aboogie/budget-backend/auth"
	"github.com/gorilla/mux"
	"github.com/gorilla/sessions"
)

type contextKey string

// UserIDContextKey is the request-context key for the authenticated user id.
const UserIDContextKey contextKey = "auth_user_id"

var (
	store     *sessions.CookieStore
	storeOnce sync.Once
)

// sessionMaxAgeSeconds is how long a browser stays signed in: 30 days.
const sessionMaxAgeSeconds = 30 * 24 * 60 * 60

// sessionCookieOptions are the settings of the session cookie a browser holds.
// HttpOnly keeps page scripts from reading it, Secure keeps it off plain http, and SameSite=Lax
// keeps other sites from sending it with their own requests. SESSION_COOKIE_SECURE=false turns
// Secure off for development over plain http on something other than localhost.
func sessionCookieOptions() *sessions.Options {
	return &sessions.Options{
		Path:     "/",
		MaxAge:   sessionMaxAgeSeconds,
		HttpOnly: true,
		Secure:   !strings.EqualFold(strings.TrimSpace(os.Getenv("SESSION_COOKIE_SECURE")), "false"),
		SameSite: http.SameSiteLaxMode,
	}
}

func getStore() *sessions.CookieStore {
	storeOnce.Do(func() {
		secret := os.Getenv("SESSION_SECRET")
		if secret == "" {
			log.Println("WARNING: SESSION_SECRET not set, using insecure default — set this in production!")
			secret = "fallback-dev-only-change-me"
		}
		store = sessions.NewCookieStore([]byte(secret))
		store.Options = sessionCookieOptions()
		store.MaxAge(sessionMaxAgeSeconds)
	})
	return store
}

func GetSession(w http.ResponseWriter, r *http.Request) (*sessions.Session, error) {
	return getStore().Get(r, "budget-session")
}

// EndSession removes the session cookie from the browser.
func EndSession(w http.ResponseWriter, r *http.Request) {
	session, _ := GetSession(w, r)
	delete(session.Values, "user_id")
	session.Options = sessionCookieOptions()
	session.Options.MaxAge = -1
	session.Save(r, w)
}

// WithAuthenticatedUserID injects a user id into the request context (tests / invite handlers).
func WithAuthenticatedUserID(r *http.Request, userID string) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), UserIDContextKey, userID))
}

func bearerUserID(r *http.Request) string {
	authHeader := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(authHeader), "bearer ") {
		token := strings.TrimSpace(authHeader[len("bearer "):])
		if userID, err := auth.ValidateToken(token); err == nil && userID != "" {
			return userID
		}
	}
	return ""
}

func cookieUserID(r *http.Request) string {
	session, err := getStore().Get(r, "budget-session")
	if err != nil || session == nil {
		return ""
	}
	uid, _ := session.Values["user_id"].(string)
	return uid
}

// AuthenticatedUserID returns the signed-in user's id for the request.
// Prefers an explicit context value (set by RequireAuth or tests), then a Bearer token (the phone
// apps), then the session cookie (the web app).
func AuthenticatedUserID(r *http.Request) string {
	if v, ok := r.Context().Value(UserIDContextKey).(string); ok && v != "" {
		return v
	}
	if uid := bearerUserID(r); uid != "" {
		return uid
	}
	return cookieUserID(r)
}

// RequireAuth lets a request through only when it carries a valid sign-in, and makes that sign-in
// the only source of who the request acts as:
//
//   - a user_id in the path, the query string or a JSON body must be the signed-in user's own,
//     otherwise the request is refused (403);
//   - the X-User-ID header is overwritten with the signed-in user's id, so a client cannot set it;
//   - a request that changes something and is signed in by cookie must come from an allowed page.
func RequireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uid := bearerUserID(r)
		viaCookie := false
		if uid == "" {
			uid = cookieUserID(r)
			viaCookie = uid != ""
		}
		if uid == "" {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}

		// The browser attaches the cookie by itself, so a cookie alone does not prove the request
		// was made by our own page. Refuse changes that a browser says came from somewhere else.
		if viaCookie && !isSafeMethod(r.Method) && !fromAllowedPage(r) {
			http.Error(w, "Request origin not allowed", http.StatusForbidden)
			return
		}

		if !claimsOnlySelf(r, uid) {
			http.Error(w, "user_id does not match authenticated user", http.StatusForbidden)
			return
		}

		r.Header.Set("X-User-ID", uid)
		next.ServeHTTP(w, WithAuthenticatedUserID(r, uid))
	})
}

func isSafeMethod(method string) bool {
	return method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions
}

// fromAllowedPage reports whether a cookie-authenticated request was made by an allowed page.
// Browsers send Origin on every request that changes something; a client that sends none is not
// a browser being tricked by another site.
func fromAllowedPage(r *http.Request) bool {
	if origin := r.Header.Get("Origin"); origin != "" {
		return OriginAllowed(origin)
	}
	return r.Header.Get("Sec-Fetch-Site") != "cross-site"
}

// maxInspectedBody caps how much of a JSON body is read to look for user_id.
const maxInspectedBody = 4 << 20

// claimsOnlySelf reports whether every user_id the request names is the signed-in user's.
func claimsOnlySelf(r *http.Request, uid string) bool {
	if v, ok := mux.Vars(r)["user_id"]; ok && v != uid {
		return false
	}
	for _, v := range r.URL.Query()["user_id"] {
		if v != "" && v != uid {
			return false
		}
	}
	// The body is inspected whatever Content-Type the request declares: handlers decode JSON
	// without looking at that header, so trusting it would let a caller label a JSON body as
	// something else and skip this check.
	if r.Body == nil || r.Body == http.NoBody {
		return true
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxInspectedBody+1))
	// Hand the handler the body exactly as it arrived, including anything past the cap.
	r.Body = struct {
		io.Reader
		io.Closer
	}{io.MultiReader(bytes.NewReader(raw), r.Body), r.Body}
	if err != nil || len(raw) > maxInspectedBody {
		// Too large to inspect here; handlers that read user_id from such a body do not exist.
		return true
	}
	var claim struct {
		UserID json.RawMessage `json:"user_id"`
	}
	if json.Unmarshal(raw, &claim) != nil || len(claim.UserID) == 0 {
		return true
	}
	var claimed string
	if json.Unmarshal(claim.UserID, &claimed) != nil {
		// null, a number, an object: not an id a handler could act on as another user.
		return true
	}
	return claimed == "" || claimed == uid
}
