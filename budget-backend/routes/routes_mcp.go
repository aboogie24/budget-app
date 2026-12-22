package routes

import (
	"github.com/aboogie/budget-backend/internal/mcpserver"
	"github.com/aboogie/budget-backend/internal/mcpwrite"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// MountMCP attaches the MCP endpoint and the endpoints that manage its tokens
// and show what was done with them.
//
// The two use different credentials on purpose. The /auth routes sit behind
// the login session like every other /auth route, and an MCP token is not a
// login session, so it cannot reach /auth: a token can neither mint a token nor
// approve its own proposal. /mcp accepts MCP tokens only and is deliberately
// not behind RequireAuth: a login session is not accepted there.
//
// The tools that change data are installed here; only a token created with the
// write scope can list or call them.
func MountMCP(r *mux.Router) {
	auth := r.PathPrefix("/auth").Subrouter()
	auth.Use(middleware.RequireAuth)
	auth.HandleFunc("/mcp-tokens", mcpserver.CreateTokenHandler).Methods("POST")
	auth.HandleFunc("/mcp-tokens", mcpserver.ListTokensHandler).Methods("GET")
	auth.HandleFunc("/mcp-tokens/{id}", mcpserver.RevokeTokenHandler).Methods("DELETE")

	auth.HandleFunc("/mcp-proposals", mcpwrite.ListProposalsHandler).Methods("GET")
	auth.HandleFunc("/mcp-changes", mcpwrite.ListChangesHandler).Methods("GET")

	mcpserver.SetWriteTools(mcpwrite.Tools())
	r.Handle("/mcp", mcpserver.Handler())
}
