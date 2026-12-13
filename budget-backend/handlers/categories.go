package handlers

import (
	"database/sql"
	"encoding/json"
	"io"
	"log"
	"net/http"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/models"
	"github.com/gofrs/uuid"
	"github.com/gorilla/mux"
)

// scanCategory scans a single category row including the new hierarchy columns.
func scanCategory(rows *sql.Rows) (models.Category, error) {
	var c models.Category
	var hhID sql.NullString
	var budgetID sql.NullString
	var parentID sql.NullString
	var icon sql.NullString

	err := rows.Scan(
		&c.ID, &c.Name, &c.UserID, &c.Type, &c.Color,
		&hhID, &budgetID, &c.LimitAmount, &c.RolloverEnabled,
		&parentID, &icon, &c.SortOrder,
	)
	if err != nil {
		return c, err
	}

	if hhID.Valid {
		if uuidVal, err := uuid.FromString(hhID.String); err == nil {
			c.HouseholdID = &uuidVal
		}
	}
	if budgetID.Valid {
		if uuidVal, err := uuid.FromString(budgetID.String); err == nil {
			c.BudgetID = &uuidVal
		}
	}
	if parentID.Valid {
		c.ParentID = &parentID.String
	}
	if icon.Valid {
		c.Icon = &icon.String
	}

	return c, nil
}

// buildCategoryTree groups flat category rows into a parent->children tree.
// Top-level categories (parent_id IS NULL) become roots; children are nested.
func buildCategoryTree(flat []models.Category) []models.Category {
	byID := make(map[string]*models.Category, len(flat))
	var roots []*models.Category

	// First pass: index all by ID
	for i := range flat {
		cat := &flat[i]
		cat.Subcategories = nil // ensure empty slice is omitted in JSON
		byID[cat.ID.String()] = cat
	}

	// Second pass: attach children to parents
	for i := range flat {
		cat := &flat[i]
		if cat.ParentID != nil {
			if parent, ok := byID[*cat.ParentID]; ok {
				parent.Subcategories = append(parent.Subcategories, *cat)
			} else {
				// orphan — treat as root
				roots = append(roots, cat)
			}
		} else {
			roots = append(roots, cat)
		}
	}

	result := make([]models.Category, 0, len(roots))
	for _, r := range roots {
		result = append(result, *r)
	}
	return result
}

// categoryListSelect lists categories as one user sees them: $1 is the user, $2 their household
// ("" when they have none). A built-in category (no owner) is one row shared by every household,
// so its limit and rollover come from that household's own settings, and the budget shown is the
// one of the caller's budgets it is linked to, never another household's.
const categoryListSelect = `
	SELECT c.id, c.name, c.user_id, c.type, c.color, c.household_id,
		bc.budget_id,
		CASE WHEN c.user_id IS NULL THEN COALESCE(hcs.limit_amount, 0) ELSE c.limit_amount END,
		CASE WHEN c.user_id IS NULL THEN COALESCE(hcs.rollover_enabled, FALSE) ELSE c.rollover_enabled END,
		c.parent_id, c.icon, COALESCE(c.sort_order, 0)
	FROM categories c
	LEFT JOIN LATERAL (
		SELECT l.budget_id
		FROM budget_categories l
		JOIN budgets b ON b.id = l.budget_id
		WHERE l.category_id = c.id
		  AND (b.user_id = NULLIF($1, '')::uuid OR b.household_id = NULLIF($2, '')::uuid)
		ORDER BY b.updated_at DESC NULLS LAST, b.id
		LIMIT 1
	) bc ON TRUE
	LEFT JOIN household_category_settings hcs
		ON hcs.category_id = c.id AND hcs.household_id = NULLIF($2, '')::uuid`

func GetCategories(w http.ResponseWriter, r *http.Request) {
	categoryType := r.URL.Query().Get("type")

	log.Printf("GetCategories request received. Type: %s", categoryType)

	if categoryType != "income" && categoryType != "expense" {
		http.Error(w, "Invalid category type", http.StatusBadRequest)
		log.Print("Invalid category type")
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		log.Print("DB connection error")
		return
	}
	defer conn.Close()

	actor := actorID(r)
	hh := db.ResolveHouseholdID(conn.Conn, actor)

	rows, err := conn.Query(categoryListSelect+`
		WHERE c.type = $3 AND c.user_id IS NULL
		ORDER BY c.parent_id NULLS FIRST, COALESCE(c.sort_order, 0), c.name ASC
	`, actor, hh, categoryType)
	if err != nil {
		http.Error(w, "Failed to fetch categories", http.StatusInternalServerError)
		log.Printf("Query error: %v", err)
		return
	}
	defer rows.Close()

	var flat []models.Category
	for rows.Next() {
		cat, err := scanCategory(rows)
		if err != nil {
			log.Printf("Scan error: %v", err)
			continue
		}
		flat = append(flat, cat)
	}

	tree := buildCategoryTree(flat)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(tree)
}

func CreateCategory(w http.ResponseWriter, r *http.Request) {
	var category models.Category

	if err := json.NewDecoder(r.Body).Decode(&category); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		log.Printf("Invalid JSON: %v", err)
		return
	}

	// A category made through the API always belongs to the signed-in user. Without this a caller
	// could file one under another user, or (with no user_id) create a system category for everyone.
	claimed := ""
	if category.UserID != nil {
		claimed = category.UserID.String()
	}
	actor, ok := actingUser(w, r, claimed)
	if !ok {
		return
	}
	actorUUID, err := uuid.FromString(actor)
	if err != nil {
		http.Error(w, "Invalid user", http.StatusBadRequest)
		return
	}
	category.UserID = &actorUUID

	if category.ID == uuid.Nil || category.Name == "" || category.Type == "" {
		http.Error(w, "Missing required fields", http.StatusBadRequest)
		log.Print("Missing required category fields")
		return
	}

	if category.Type != "income" && category.Type != "expense" {
		http.Error(w, "Invalid category type", http.StatusBadRequest)
		log.Print("Invalid category type")
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		log.Print("DB connection error")
		return
	}
	defer conn.Close()

	// Validate parent_id if provided
	if category.ParentID != nil && *category.ParentID != "" {
		var parentParentID sql.NullString
		var parentType string
		err := conn.QueryRow(`SELECT parent_id, type FROM categories WHERE id = $1`, *category.ParentID).
			Scan(&parentParentID, &parentType)
		if err != nil {
			http.Error(w, "Parent category not found", http.StatusBadRequest)
			log.Printf("Parent lookup error: %v", err)
			return
		}
		// Enforce max depth = 2: parent must not itself have a parent
		if parentParentID.Valid {
			http.Error(w, "Cannot nest deeper than 2 levels", http.StatusBadRequest)
			log.Print("Attempted to create category at depth > 2")
			return
		}
		// Inherit type from parent if not explicitly set differently
		if category.Type == "" {
			category.Type = parentType
		}
	}

	if category.UserID != nil {
		if hhStr := db.ResolveHouseholdID(conn.Conn, category.UserID.String()); hhStr != "" {
			hhUUID, err := uuid.FromString(hhStr)
			if err == nil {
				category.HouseholdID = &hhUUID
			}
		}
	}

	_, err = conn.Exec(`
		INSERT INTO categories (id, name, user_id, household_id, type, color, limit_amount, rollover_enabled, parent_id, icon, sort_order)
		VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7,0), COALESCE($8,false), $9, $10, COALESCE($11,0))
	`, category.ID, category.Name, category.UserID, category.HouseholdID, category.Type, category.Color,
		category.LimitAmount, category.RolloverEnabled, category.ParentID, category.Icon, category.SortOrder)
	if err != nil {
		http.Error(w, "Failed to insert category", http.StatusInternalServerError)
		log.Printf("Insert error: %v", err)
		return
	}
	if category.BudgetID != nil {
		if budgetBelongsToCaller(conn.Conn, category.BudgetID, actor) {
			linkCategoryToBudget(conn.Conn, category.ID, category.BudgetID, actor)
		} else {
			category.BudgetID = nil
		}
	}

	log.Printf("Category created: %s", category.Name)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(category)
}

func GetCategoriesForUser(userID string) ([]models.Category, error) {
	conn, err := db.New()
	if err != nil {
		log.Printf("DB connection error: %v", err)
		return nil, err
	}
	defer conn.Close()

	hh := db.ResolveHouseholdID(conn.Conn, userID)

	rows, err := conn.Query(categoryListSelect+`
		WHERE c.user_id IS NULL
		   OR c.user_id = NULLIF($1, '')::uuid
		   OR c.household_id = NULLIF($2, '')::uuid
		   OR c.user_id IN (SELECT user_id FROM household_members WHERE household_id = NULLIF($2, '')::uuid)
		ORDER BY c.parent_id NULLS FIRST, COALESCE(c.sort_order, 0), c.name ASC
	`, userID, hh)
	if err != nil {
		log.Printf("Query error: %v", err)
		return nil, err
	}
	defer rows.Close()

	var flat []models.Category
	for rows.Next() {
		c, err := scanCategory(rows)
		if err != nil {
			log.Printf("Scan error: %v", err)
			continue
		}
		flat = append(flat, c)
	}

	tree := buildCategoryTree(flat)
	return tree, nil
}

func GetCategoriesByUserID(w http.ResponseWriter, r *http.Request) {
	userID, ok := actingUser(w, r)
	if !ok {
		return
	}

	categories, err := GetCategoriesForUser(userID)
	if err != nil {
		http.Error(w, "Failed to fetch categories", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(categories)
}

func UpdateCategory(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	id := vars["id"]

	raw, err := io.ReadAll(r.Body)
	if err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	var category models.Category
	if err := json.Unmarshal(raw, &category); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		log.Printf("Invalid JSON: %v", err)
		return
	}
	// Which optional fields the request actually named. One left out keeps its stored value;
	// a rename must not unlink the category from its budget or reset its place in the list.
	sent := sentJSONFields(raw)
	var sortOrder *int
	if sent["sort_order"] {
		sortOrder = &category.SortOrder
	}

	uid, err := uuid.FromString(id)
	if err != nil {
		http.Error(w, "Invalid category ID", http.StatusBadRequest)
		log.Printf("Invalid UUID format: %v", err)
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		log.Print("DB connection error")
		return
	}
	defer conn.Close()

	// A category someone owns can only be changed by that person or their household. A system
	// category is one row shared by every household, so nothing is written to it: its limit and
	// rollover are stored per household, and its name, colour, icon and order stay as they are.
	actor, ok := actingUser(w, r)
	if !ok {
		return
	}
	system, ok := categoryAccess(w, conn.Conn, uid, actor)
	if !ok {
		return
	}
	if sent["budget_id"] && category.BudgetID != nil && !budgetBelongsToCaller(conn.Conn, category.BudgetID, actor) {
		http.Error(w, "Budget not found", http.StatusForbidden)
		return
	}

	if system {
		if category.LimitAmount != nil || category.RolloverEnabled != nil {
			hh, err := db.EnsureHouseholdForUser(conn.Conn, actor)
			if err != nil {
				http.Error(w, "Failed to update category", http.StatusInternalServerError)
				log.Printf("Household lookup error: %v", err)
				return
			}
			_, err = conn.Exec(`
				INSERT INTO household_category_settings AS hcs (household_id, category_id, limit_amount, rollover_enabled)
				VALUES ($1, $2, COALESCE($3::numeric, 0), COALESCE($4::boolean, FALSE))
				ON CONFLICT (household_id, category_id) DO UPDATE
				SET limit_amount = COALESCE($3::numeric, hcs.limit_amount),
				    rollover_enabled = COALESCE($4::boolean, hcs.rollover_enabled),
				    updated_at = NOW()
			`, hh, uid, category.LimitAmount, category.RolloverEnabled)
			if err != nil {
				http.Error(w, "Failed to update category", http.StatusInternalServerError)
				log.Printf("Household category settings error: %v", err)
				return
			}
		}
		// Reply with the name and colour the shared row really has, not the ones asked for.
		_ = conn.QueryRow(`SELECT name, color, type FROM categories WHERE id = $1`, uid).
			Scan(&category.Name, &category.Color, &category.Type)
	} else {
		_, err = conn.Exec(`
			UPDATE categories
			SET name = $1, color = $2, limit_amount = COALESCE($3, limit_amount),
			    rollover_enabled = COALESCE($4, rollover_enabled),
			    icon = COALESCE($5, icon), sort_order = COALESCE($6, sort_order)
			WHERE id = $7
		`, category.Name, category.Color, category.LimitAmount, category.RolloverEnabled,
			category.Icon, sortOrder, uid)
		if err != nil {
			http.Error(w, "Failed to update category", http.StatusInternalServerError)
			log.Printf("Update error: %v", err)
			return
		}
	}
	// "budget_id": null unlinks; a value links; leaving the field out changes nothing. Only the
	// caller's own budgets are touched, so another household's link to a system category stays.
	if sent["budget_id"] {
		if category.BudgetID != nil {
			linkCategoryToBudget(conn.Conn, uid, category.BudgetID, actor)
		} else {
			unlinkCategoryFromCallerBudgets(conn.Conn, uid, actor)
		}
	}

	category.ID = uid
	log.Printf("Category updated: %s", category.Name)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(category)
}

// sentJSONFields reports which top-level keys a JSON object body contains.
func sentJSONFields(raw []byte) map[string]bool {
	var keys map[string]json.RawMessage
	sent := map[string]bool{}
	if err := json.Unmarshal(raw, &keys); err != nil {
		return sent
	}
	for k := range keys {
		sent[k] = true
	}
	return sent
}

func DeleteCategory(w http.ResponseWriter, r *http.Request) {
	vars := mux.Vars(r)
	id := vars["id"]

	uid, err := uuid.FromString(id)
	if err != nil {
		http.Error(w, "Invalid category ID", http.StatusBadRequest)
		log.Printf("Invalid UUID format: %v", err)
		return
	}

	conn, err := db.New()
	if err != nil {
		http.Error(w, "DB connection error", http.StatusInternalServerError)
		log.Print("DB connection error")
		return
	}
	defer conn.Close()

	actor, ok := actingUser(w, r)
	if !ok {
		return
	}
	if !categoryAccessCheck(w, conn.Conn, uid, actor, false) {
		return
	}

	// Reject deletion if category has children
	var childCount int
	err = conn.QueryRow(`SELECT COUNT(*) FROM categories WHERE parent_id = $1`, uid).Scan(&childCount)
	if err != nil {
		http.Error(w, "Failed to check subcategories", http.StatusInternalServerError)
		log.Printf("Child count error: %v", err)
		return
	}
	if childCount > 0 {
		http.Error(w, "Cannot delete category with subcategories. Delete subcategories first.", http.StatusConflict)
		log.Printf("Rejected delete of category %s: has %d children", uid, childCount)
		return
	}

	_, err = conn.Exec(`DELETE FROM categories WHERE id = $1`, uid)
	if err != nil {
		http.Error(w, "Failed to delete category", http.StatusInternalServerError)
		log.Printf("Delete error: %v", err)
		return
	}

	log.Printf("Category deleted: %s", uid)
	w.WriteHeader(http.StatusNoContent)
}
