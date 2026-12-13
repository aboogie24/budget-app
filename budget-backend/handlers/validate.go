package handlers

import (
	"database/sql"
	"net/http"
	"regexp"
	"strings"
)

var emailRegex = regexp.MustCompile(`^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$`)

// validationError writes a 400 response with a JSON body.
func validationError(w http.ResponseWriter, msg string) {
	http.Error(w, msg, http.StatusBadRequest)
}

func isValidEmail(email string) bool {
	return emailRegex.MatchString(email)
}

func isValidBudgetType(t string) bool {
	t = strings.ToLower(t)
	return t == "income" || t == "expense"
}

func isValidFrequency(f string) bool {
	switch strings.ToLower(f) {
	case "", "one-time", "weekly", "biweekly", "monthly", "1st-15th":
		return true
	}
	return false
}

// ownershipCheck verifies the requesting user owns the resource (or is in the same household).
// table must be a trusted constant — never pass user input.
// Returns true if the user is authorized, false otherwise (and writes an HTTP error).
func ownershipCheck(w http.ResponseWriter, conn *sql.DB, table, resourceID, userID string) bool {
	var ownerID string
	var hhID sql.NullString
	err := conn.QueryRow(
		`SELECT user_id, household_id FROM `+table+` WHERE id = $1`, resourceID,
	).Scan(&ownerID, &hhID)
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "Not found", http.StatusNotFound)
		} else {
			http.Error(w, "DB error", http.StatusInternalServerError)
		}
		return false
	}
	// Direct owner
	if ownerID == userID {
		return true
	}
	// Same household
	if hhID.Valid && hhID.String != "" {
		var memberCount int
		_ = conn.QueryRow(
			`SELECT COUNT(*) FROM household_members WHERE household_id = $1 AND user_id = $2`,
			hhID.String, userID,
		).Scan(&memberCount)
		if memberCount > 0 {
			return true
		}
	}
	http.Error(w, "Forbidden", http.StatusForbidden)
	return false
}

// householdAccessCheck verifies the requesting user can edit a resource.
// For non-shared resources, only the owner can edit.
// For shared resources, any household member can edit.
// table must be a trusted constant — never pass user input.
// Returns true if the user is authorized, false otherwise (and writes an HTTP error).
func householdAccessCheck(w http.ResponseWriter, conn *sql.DB, table, resourceID, userID string) bool {
	var ownerID string
	var hhID sql.NullString
	var isShared bool
	err := conn.QueryRow(
		`SELECT user_id, household_id, COALESCE(is_shared, false) FROM `+table+` WHERE id = $1`, resourceID,
	).Scan(&ownerID, &hhID, &isShared)
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "Not found", http.StatusNotFound)
		} else {
			http.Error(w, "DB error", http.StatusInternalServerError)
		}
		return false
	}
	// Direct owner always allowed
	if ownerID == userID {
		return true
	}
	// For shared resources, check household membership
	if isShared && hhID.Valid && hhID.String != "" {
		var memberCount int
		_ = conn.QueryRow(
			`SELECT COUNT(*) FROM household_members WHERE household_id = $1 AND user_id = $2`,
			hhID.String, userID,
		).Scan(&memberCount)
		if memberCount > 0 {
			return true
		}
	}
	http.Error(w, "Forbidden", http.StatusForbidden)
	return false
}

// categoryAccessCheck verifies the requesting user may change a category. A category someone owns
// may be changed by its owner or by a member of the owner's household. A system category (no
// owner) is shared by every user: allowSystem says whether this change is permitted on one.
// Returns true if authorized, false otherwise (and writes an HTTP error).
func categoryAccessCheck(w http.ResponseWriter, conn *sql.DB, categoryID any, userID string, allowSystem bool) bool {
	system, ok := categoryAccess(w, conn, categoryID, userID)
	if !ok {
		return false
	}
	if system && !allowSystem {
		http.Error(w, "System categories cannot be changed", http.StatusForbidden)
		return false
	}
	return true
}

// categoryAccess is categoryAccessCheck that also says whether the category is a system one, so
// the caller can treat the shared row differently from one the user's household owns.
func categoryAccess(w http.ResponseWriter, conn *sql.DB, categoryID any, userID string) (system bool, ok bool) {
	var ownerID sql.NullString
	err := conn.QueryRow(`SELECT user_id::text FROM categories WHERE id = $1`, categoryID).Scan(&ownerID)
	if err != nil {
		if err == sql.ErrNoRows {
			http.Error(w, "Not found", http.StatusNotFound)
		} else {
			http.Error(w, "DB error", http.StatusInternalServerError)
		}
		return false, false
	}
	if !ownerID.Valid || ownerID.String == "" {
		return true, true
	}
	if ownerID.String == userID {
		return false, true
	}
	var sameHousehold bool
	_ = conn.QueryRow(`
		SELECT EXISTS(
			SELECT 1 FROM household_members mine
			JOIN household_members theirs ON theirs.household_id = mine.household_id
			WHERE mine.user_id = $1 AND theirs.user_id = $2)
	`, userID, ownerID.String).Scan(&sameHousehold)
	if sameHousehold {
		return false, true
	}
	http.Error(w, "Forbidden", http.StatusForbidden)
	return false, false
}
