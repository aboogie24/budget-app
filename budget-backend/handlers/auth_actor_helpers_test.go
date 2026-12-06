package handlers

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"

	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// asCaller signs a test request in as the user the request itself names (X-User-ID, the
// {user_id} path variable, ?user_id= or a JSON body's user_id), which is what RequireAuth does
// for a user's own request. Handlers take the acting user only from the sign-in, so a test that
// calls a handler directly has to supply one. A request that names no user stays signed out, and
// one that is already signed in is left alone.
func asCaller(r *http.Request) *http.Request {
	if actorID(r) != "" {
		return r
	}
	uid := r.Header.Get("X-User-ID")
	if uid == "" {
		uid = mux.Vars(r)["user_id"]
	}
	if uid == "" {
		uid = r.URL.Query().Get("user_id")
	}
	if uid == "" && r.Body != nil && r.Body != http.NoBody {
		raw, _ := io.ReadAll(r.Body)
		r.Body = io.NopCloser(bytes.NewReader(raw))
		var claim struct {
			UserID string `json:"user_id"`
		}
		_ = json.Unmarshal(raw, &claim)
		uid = claim.UserID
	}
	if uid == "" {
		return r
	}
	return middleware.WithAuthenticatedUserID(r, uid)
}

// signInNamedUser is asCaller as router middleware, for tests that go through a mux.Router.
func signInNamedUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		next.ServeHTTP(w, asCaller(r))
	})
}

// signedInAs signs a test request in as uid, as RequireAuth does for a valid sign-in.
func signedInAs(r *http.Request, uid string) *http.Request {
	return middleware.WithAuthenticatedUserID(r, uid)
}
