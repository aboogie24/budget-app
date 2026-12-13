package routes

import (
	"github.com/aboogie/budget-backend/handlers"
	"github.com/aboogie/budget-backend/middleware"
	"github.com/gorilla/mux"
)

// MountAccount attaches the signed-in user's own account routes on /auth: profile, password
// and deletion.
func MountAccount(r *mux.Router) {
	auth := r.PathPrefix("/auth").Subrouter()
	auth.Use(middleware.RequireAuth)
	auth.HandleFunc("/account", handlers.GetAccount).Methods("GET")
	auth.HandleFunc("/account", handlers.UpdateAccount).Methods("PATCH")
	auth.HandleFunc("/account/password", handlers.ChangePassword).Methods("POST")
	// POST, not DELETE: the confirmation and password travel in the body.
	auth.HandleFunc("/account/delete", handlers.DeleteAccount).Methods("POST")
}
