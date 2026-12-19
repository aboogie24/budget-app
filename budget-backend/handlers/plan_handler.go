package handlers

import (
	"database/sql"
	"encoding/json"
	"log"
	"net/http"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/models"
	"github.com/gorilla/mux"
)

// planDBFactory allows swapping the DB in tests.
var planDBFactory = func() (db.DBTX, error) {
	return db.New()
}

// ─── Create Plan ──────────────────────────────────────────────

func CreatePlan(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserIDFromRequest(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	var req models.CreatePlanRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}
	if req.Name == "" {
		http.Error(w, "Plan name is required", http.StatusBadRequest)
		return
	}
	if req.PlanType == "" {
		req.PlanType = "combined"
	}

	conn, err := planDBFactory()
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	householdID := db.ResolveHouseholdID(conn.Raw(), userID)
	var hhArg interface{}
	if householdID != "" {
		hhArg = householdID
	}

	// Insert plan
	var plan models.FinancialPlan
	err = conn.QueryRow(`
		INSERT INTO financial_plans (household_id, created_by, name, plan_type, monthly_contribution, start_date)
		VALUES ($1, $2, $3, $4, $5, CURRENT_DATE)
		RETURNING id, COALESCE(household_id::text, ''), created_by, name, plan_type, status,
		          COALESCE(framework_level, ''), monthly_contribution,
		          COALESCE(start_date::text, ''), COALESCE(projected_end_date::text, ''),
		          COALESCE(ai_analysis::text, '{}'), COALESCE(scenarios::text, '{}'),
		          created_at, updated_at
	`, hhArg, userID, req.Name, req.PlanType, req.MonthlyContribution).Scan(
		&plan.ID, &plan.HouseholdID, &plan.CreatedBy, &plan.Name, &plan.PlanType, &plan.Status,
		&plan.FrameworkLevel, &plan.MonthlyContribution,
		&plan.StartDate, &plan.ProjectedEndDate,
		&plan.AIAnalysis, &plan.Scenarios,
		&plan.CreatedAt, &plan.UpdatedAt,
	)
	if err != nil {
		log.Printf("CreatePlan insert error: %v", err)
		http.Error(w, "Failed to create plan", http.StatusInternalServerError)
		return
	}

	// Create allocations — auto-suggested in the couple's PRIORITY order, with the
	// pot distributed (dated savings first, then payoff/fill cascading down the
	// ranking). Sum is guaranteed <= monthly_contribution.
	plan.Allocations = []models.PlanAllocation{}
	for _, s := range suggestAllocations(conn.Raw(), userID, req.MonthlyContribution, req.GoalIDs) {
		var alloc models.PlanAllocation
		err := conn.QueryRow(`
			INSERT INTO plan_allocations (plan_id, target_id, target_type, monthly_amount, priority_order)
			VALUES ($1, $2, $3, $4, $5)
			RETURNING id, plan_id, target_id, target_type, monthly_amount, priority_order
		`, plan.ID, s.TargetID, s.TargetType, s.MonthlyAmount, s.PriorityOrder).Scan(
			&alloc.ID, &alloc.PlanID, &alloc.TargetID, &alloc.TargetType,
			&alloc.MonthlyAmount, &alloc.PriorityOrder,
		)
		if err != nil {
			log.Printf("CreatePlan allocation insert error: %v", err)
			continue
		}
		plan.Allocations = append(plan.Allocations, alloc)
	}

	plan.Milestones = []models.PlanMilestone{}

	// ── Couple Collaboration: create approval rows ──
	plan.Approvals = []models.PlanApproval{}
	if householdID != "" {
		// Creator auto-approves
		var selfApproval models.PlanApproval
		err = conn.QueryRow(`
			INSERT INTO plan_approvals (plan_id, user_id, status, responded_at)
			VALUES ($1, $2, 'approved', NOW())
			RETURNING id, plan_id, user_id, status, feedback, responded_at, created_at
		`, plan.ID, userID).Scan(
			&selfApproval.ID, &selfApproval.PlanID, &selfApproval.UserID,
			&selfApproval.Status, &selfApproval.Feedback, &selfApproval.RespondedAt, &selfApproval.CreatedAt,
		)
		if err != nil {
			log.Printf("CreatePlan self-approval error: %v", err)
		} else {
			_ = conn.QueryRow(`SELECT COALESCE(full_name, email) FROM users WHERE id = $1`, userID).Scan(&selfApproval.UserName)
			plan.Approvals = append(plan.Approvals, selfApproval)
		}

		// Create pending approvals for other household members
		memberRows, mErr := conn.Query(`
			SELECT user_id FROM household_members
			WHERE household_id = $1 AND user_id != $2
		`, householdID, userID)
		if mErr == nil {
			defer memberRows.Close()
			for memberRows.Next() {
				var memberID string
				if err := memberRows.Scan(&memberID); err != nil {
					continue
				}
				var memberApproval models.PlanApproval
				err = conn.QueryRow(`
					INSERT INTO plan_approvals (plan_id, user_id, status)
					VALUES ($1, $2, 'pending')
					RETURNING id, plan_id, user_id, status, feedback, responded_at, created_at
				`, plan.ID, memberID).Scan(
					&memberApproval.ID, &memberApproval.PlanID, &memberApproval.UserID,
					&memberApproval.Status, &memberApproval.Feedback, &memberApproval.RespondedAt, &memberApproval.CreatedAt,
				)
				if err != nil {
					log.Printf("CreatePlan partner approval error: %v", err)
					continue
				}
				_ = conn.QueryRow(`SELECT COALESCE(full_name, email) FROM users WHERE id = $1`, memberID).Scan(&memberApproval.UserName)
				plan.Approvals = append(plan.Approvals, memberApproval)
			}
		}

		// Notify household (excluding creator)
		var userName string
		_ = conn.QueryRow(`SELECT COALESCE(full_name, email) FROM users WHERE id = $1`, userID).Scan(&userName)
		SendHouseholdNotification(householdID, userID,
			"New Plan", userName+" created a new plan: "+plan.Name+". Review?",
			map[string]string{"type": "plan_created", "plan_id": plan.ID},
		)

		// The creator's approval is the only one a one-person household needs, so
		// the plan is already fully approved and should not wait as a draft.
		if activateFullyApprovedPlans(conn.Raw(), householdID, plan.ID) > 0 {
			plan.Status = "active"
		}
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(plan)
}

// activateFullyApprovedPlans makes active every draft plan of the household that each
// member has approved, and returns how many it changed. planID narrows it to one plan;
// "" means all of them, which also frees drafts left behind before CreatePlan did this.
func activateFullyApprovedPlans(q *sql.DB, householdID, planID string) int64 {
	res, err := q.Exec(`
		UPDATE financial_plans p
		SET status = 'active', start_date = CURRENT_DATE, updated_at = NOW()
		WHERE p.household_id::text = $1
		  AND p.status = 'draft'
		  AND ($2 = '' OR p.id::text = $2)
		  AND EXISTS (SELECT 1 FROM household_members m WHERE m.household_id = p.household_id)
		  AND NOT EXISTS (
			SELECT 1 FROM household_members m
			WHERE m.household_id = p.household_id
			  AND NOT EXISTS (
				SELECT 1 FROM plan_approvals a
				WHERE a.plan_id = p.id AND a.user_id = m.user_id AND a.status = 'approved'
			  )
		  )
	`, householdID, planID)
	if err != nil {
		log.Printf("activateFullyApprovedPlans error: %v", err)
		return 0
	}
	n, _ := res.RowsAffected()
	return n
}

// ─── List Plans ───────────────────────────────────────────────

func ListPlans(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserIDFromRequest(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	conn, err := planDBFactory()
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	householdID := db.ResolveHouseholdID(conn.Raw(), userID)

	var rows *sql.Rows
	if householdID != "" {
		activateFullyApprovedPlans(conn.Raw(), householdID, "")
		rows, err = conn.Query(`
			SELECT id, COALESCE(household_id::text, ''), created_by, name, plan_type, status,
			       COALESCE(framework_level, ''), monthly_contribution,
			       COALESCE(start_date::text, ''), COALESCE(projected_end_date::text, ''),
			       created_at, updated_at
			FROM financial_plans
			WHERE household_id::text = $1
			ORDER BY updated_at DESC
		`, householdID)
	} else {
		rows, err = conn.Query(`
			SELECT id, COALESCE(household_id::text, ''), created_by, name, plan_type, status,
			       COALESCE(framework_level, ''), monthly_contribution,
			       COALESCE(start_date::text, ''), COALESCE(projected_end_date::text, ''),
			       created_at, updated_at
			FROM financial_plans
			WHERE created_by = $1
			ORDER BY updated_at DESC
		`, userID)
	}
	if err != nil {
		log.Printf("ListPlans query error: %v", err)
		http.Error(w, "Query error", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	var plans []models.FinancialPlan
	for rows.Next() {
		var p models.FinancialPlan
		if err := rows.Scan(
			&p.ID, &p.HouseholdID, &p.CreatedBy, &p.Name, &p.PlanType, &p.Status,
			&p.FrameworkLevel, &p.MonthlyContribution,
			&p.StartDate, &p.ProjectedEndDate,
			&p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			log.Printf("ListPlans scan error: %v", err)
			continue
		}
		plans = append(plans, p)
	}

	if plans == nil {
		plans = []models.FinancialPlan{}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(plans)
}

// ─── Get Plan ─────────────────────────────────────────────────

func GetPlan(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserIDFromRequest(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	planID := mux.Vars(r)["id"]
	if planID == "" {
		http.Error(w, "Missing plan ID", http.StatusBadRequest)
		return
	}

	conn, err := planDBFactory()
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	// Fetch plan and verify ownership
	var plan models.FinancialPlan
	err = conn.QueryRow(`
		SELECT id, COALESCE(household_id::text, ''), created_by, name, plan_type, status,
		       COALESCE(framework_level, ''), monthly_contribution,
		       COALESCE(start_date::text, ''), COALESCE(projected_end_date::text, ''),
		       COALESCE(ai_analysis::text, '{}'), COALESCE(scenarios::text, '{}'),
		       created_at, updated_at
		FROM financial_plans WHERE id = $1
	`, planID).Scan(
		&plan.ID, &plan.HouseholdID, &plan.CreatedBy, &plan.Name, &plan.PlanType, &plan.Status,
		&plan.FrameworkLevel, &plan.MonthlyContribution,
		&plan.StartDate, &plan.ProjectedEndDate,
		&plan.AIAnalysis, &plan.Scenarios,
		&plan.CreatedAt, &plan.UpdatedAt,
	)
	if err != nil {
		http.Error(w, "Plan not found", http.StatusNotFound)
		return
	}

	// Ownership check: either created_by or same household
	if plan.CreatedBy != userID {
		householdID := db.ResolveHouseholdID(conn.Raw(), userID)
		if householdID == "" || householdID != plan.HouseholdID {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
	}

	// Fetch milestones
	plan.Milestones = []models.PlanMilestone{}
	mRows, err := conn.Query(`
		SELECT id, plan_id, title, COALESCE(target_amount, 0), COALESCE(target_date::text, ''),
		       status, completed_at
		FROM plan_milestones WHERE plan_id = $1
		ORDER BY target_date ASC NULLS LAST
	`, planID)
	if err == nil {
		defer mRows.Close()
		for mRows.Next() {
			var m models.PlanMilestone
			if err := mRows.Scan(&m.ID, &m.PlanID, &m.Title, &m.TargetAmount, &m.TargetDate, &m.Status, &m.CompletedAt); err != nil {
				continue
			}
			plan.Milestones = append(plan.Milestones, m)
		}
	}

	// Fetch allocations
	plan.Allocations = []models.PlanAllocation{}
	aRows, err := conn.Query(`
		SELECT id, plan_id, target_id, target_type, monthly_amount, priority_order
		FROM plan_allocations WHERE plan_id = $1
		ORDER BY priority_order ASC
	`, planID)
	if err == nil {
		defer aRows.Close()
		for aRows.Next() {
			var a models.PlanAllocation
			if err := aRows.Scan(&a.ID, &a.PlanID, &a.TargetID, &a.TargetType, &a.MonthlyAmount, &a.PriorityOrder); err != nil {
				continue
			}
			plan.Allocations = append(plan.Allocations, a)
		}
	}

	// Fetch approvals
	plan.Approvals = []models.PlanApproval{}
	apRows, err := conn.Query(`
		SELECT pa.id, pa.plan_id, pa.user_id, COALESCE(u.full_name, u.email, ''),
		       pa.status, pa.feedback, pa.responded_at, pa.created_at
		FROM plan_approvals pa
		JOIN users u ON u.id = pa.user_id
		WHERE pa.plan_id = $1
		ORDER BY pa.created_at ASC
	`, planID)
	if err == nil {
		defer apRows.Close()
		for apRows.Next() {
			var a models.PlanApproval
			if err := apRows.Scan(
				&a.ID, &a.PlanID, &a.UserID, &a.UserName,
				&a.Status, &a.Feedback, &a.RespondedAt, &a.CreatedAt,
			); err != nil {
				continue
			}
			plan.Approvals = append(plan.Approvals, a)
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(plan)
}

// ─── Update Plan ──────────────────────────────────────────────

func UpdatePlan(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserIDFromRequest(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	planID := mux.Vars(r)["id"]
	if planID == "" {
		http.Error(w, "Missing plan ID", http.StatusBadRequest)
		return
	}

	var body struct {
		Name                *string  `json:"name"`
		Status              *string  `json:"status"`
		FrameworkLevel      *string  `json:"framework_level"`
		MonthlyContribution *float64 `json:"monthly_contribution"`
		ProjectedEndDate    *string  `json:"projected_end_date"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	conn, err := planDBFactory()
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	// Verify ownership
	var ownerID string
	err = conn.QueryRow(`SELECT created_by FROM financial_plans WHERE id = $1`, planID).Scan(&ownerID)
	if err != nil {
		http.Error(w, "Plan not found", http.StatusNotFound)
		return
	}
	if ownerID != userID {
		householdID := db.ResolveHouseholdID(conn.Raw(), userID)
		var planHH string
		_ = conn.QueryRow(`SELECT COALESCE(household_id::text, '') FROM financial_plans WHERE id = $1`, planID).Scan(&planHH)
		if householdID == "" || householdID != planHH {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
	}

	// Build dynamic update
	res, err := conn.Exec(`
		UPDATE financial_plans SET
			name = COALESCE($2, name),
			status = COALESCE($3, status),
			framework_level = COALESCE($4, framework_level),
			monthly_contribution = COALESCE($5, monthly_contribution),
			projected_end_date = COALESCE($6::date, projected_end_date),
			updated_at = NOW()
		WHERE id = $1
	`, planID, body.Name, body.Status, body.FrameworkLevel, body.MonthlyContribution, body.ProjectedEndDate)
	if err != nil {
		log.Printf("UpdatePlan error: %v", err)
		http.Error(w, "Update failed", http.StatusInternalServerError)
		return
	}

	affected, _ := res.RowsAffected()
	if affected == 0 {
		http.Error(w, "Plan not found", http.StatusNotFound)
		return
	}

	// If the pot changed, re-derive allocations across the plan's existing targets
	// in priority order so they stay consistent with the new monthly_contribution
	// (the old code left stale amounts that no longer summed to the total). Manual
	// per-line overrides are re-set here; use the allocation edit endpoint to
	// adjust individual lines afterward.
	if body.MonthlyContribution != nil {
		trows, qerr := conn.Query(`SELECT target_id::text FROM plan_allocations WHERE plan_id = $1 ORDER BY priority_order`, planID)
		if qerr == nil {
			var targetIDs []string
			for trows.Next() {
				var id string
				if trows.Scan(&id) == nil {
					targetIDs = append(targetIDs, id)
				}
			}
			trows.Close()
			if len(targetIDs) > 0 {
				if _, derr := conn.Exec(`DELETE FROM plan_allocations WHERE plan_id = $1`, planID); derr == nil {
					for _, s := range suggestAllocations(conn.Raw(), userID, *body.MonthlyContribution, targetIDs) {
						if _, ierr := conn.Exec(`
							INSERT INTO plan_allocations (plan_id, target_id, target_type, monthly_amount, priority_order)
							VALUES ($1, $2, $3, $4, $5)`,
							planID, s.TargetID, s.TargetType, s.MonthlyAmount, s.PriorityOrder); ierr != nil {
							log.Printf("UpdatePlan rebalance insert error: %v", ierr)
						}
					}
				}
			}
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"id":      planID,
		"updated": true,
	})
}

// ─── Delete Plan ──────────────────────────────────────────────

func DeletePlan(w http.ResponseWriter, r *http.Request) {
	userID, err := getUserIDFromRequest(r)
	if err != nil {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	planID := mux.Vars(r)["id"]
	if planID == "" {
		http.Error(w, "Missing plan ID", http.StatusBadRequest)
		return
	}

	conn, err := planDBFactory()
	if err != nil {
		http.Error(w, "Database error", http.StatusInternalServerError)
		return
	}
	defer conn.Close()

	// Verify ownership
	var ownerID string
	err = conn.QueryRow(`SELECT created_by FROM financial_plans WHERE id = $1`, planID).Scan(&ownerID)
	if err != nil {
		http.Error(w, "Plan not found", http.StatusNotFound)
		return
	}
	if ownerID != userID {
		householdID := db.ResolveHouseholdID(conn.Raw(), userID)
		var planHH string
		_ = conn.QueryRow(`SELECT COALESCE(household_id::text, '') FROM financial_plans WHERE id = $1`, planID).Scan(&planHH)
		if householdID == "" || householdID != planHH {
			http.Error(w, "Forbidden", http.StatusForbidden)
			return
		}
	}

	// CASCADE handles milestones + allocations
	res, err := conn.Exec(`DELETE FROM financial_plans WHERE id = $1`, planID)
	if err != nil {
		log.Printf("DeletePlan error: %v", err)
		http.Error(w, "Delete failed", http.StatusInternalServerError)
		return
	}

	affected, _ := res.RowsAffected()
	if affected == 0 {
		http.Error(w, "Plan not found", http.StatusNotFound)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

// resolveTargetType checks whether a target ID is a debt_account or
// savings_goal that the user can reach — their own OR a shared household one.
// (The old version only matched user_id, so shared goals silently failed to
// attach to a plan.)
func resolveTargetType(conn *sql.DB, userID, targetID string) string {
	hh := db.ResolveHouseholdID(conn, userID)
	var hhArg interface{}
	if hh != "" {
		hhArg = hh
	}
	var exists bool
	err := conn.QueryRow(`
		SELECT EXISTS(SELECT 1 FROM debt_accounts
			WHERE id = $1 AND (user_id = $2 OR ($3::uuid IS NOT NULL AND household_id = $3)))
	`, targetID, userID, hhArg).Scan(&exists)
	if err == nil && exists {
		return "debt"
	}
	err = conn.QueryRow(`
		SELECT EXISTS(SELECT 1 FROM savings_goals
			WHERE id = $1 AND (user_id = $2 OR ($3::uuid IS NOT NULL AND household_id = $3)))
	`, targetID, userID, hhArg).Scan(&exists)
	if err == nil && exists {
		return "savings_goal"
	}
	return ""
}
