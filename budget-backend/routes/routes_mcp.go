package routes

import (
	"github.com/aboogie/budget-backend/internal/mcpserver"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// MountMCP attaches the read-only MCP endpoint and the endpoints that manage
// its tokens.
//
// The two use different credentials on purpose. /auth/mcp-tokens sits behind
// the login session like every other /auth route, and a read token is not a
// login session, so it cannot reach /auth. /mcp accepts read tokens only and is
// deliberately not behind RequireAuth: a login session is not accepted there.
func MountMCP(r *mux.Router) {
	auth := r.PathPrefix("/auth").Subrouter()
	auth.Use(middleware.RequireAuth)
	auth.HandleFunc("/mcp-tokens", mcpserver.CreateTokenHandler).Methods("POST")
	auth.HandleFunc("/mcp-tokens", mcpserver.ListTokensHandler).Methods("GET")
	auth.HandleFunc("/mcp-tokens/{id}", mcpserver.RevokeTokenHandler).Methods("DELETE")

	r.Handle("/mcp", mcpserver.Handler())
}
