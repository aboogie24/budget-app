package mcpserver

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	"github.com/lib/pq"
)

type balanceRow struct {
	Name        string   `json:"name"`
	Institution string   `json:"institution,omitempty"`
	Type        string   `json:"type"`
	Subtype     string   `json:"subtype,omitempty"`
	Mask        string   `json:"mask,omitempty"`
	Current     float64  `json:"current"`
	Available   *float64 `json:"available,omitempty"`
	Currency    string   `json:"currency"`
	UpdatedAt   string   `json:"updated_at,omitempty"`
	Owner       string   `json:"owner"`
}

const maxBalanceRows = 100

// getBalances lists account balances for the token's user and for partners who
// share transactions (the app has no separate flag for bank accounts; this is
// the closest one). It selects named columns of account_balances only: no
// provider token, provider account id or account number leaves the database.
func getBalances(ctx context.Context, conn *sql.DB, sc *viewScope, raw json.RawMessage) (interface{}, error) {
	var args struct{}
	if err := decodeArgs(raw, &args); err != nil {
		return nil, err
	}
	rows, err := conn.QueryContext(ctx, `
		SELECT ab.user_id::text,
		       COALESCE(NULLIF(ab.name, ''), NULLIF(ab.official_name, ''), 'Account'),
		       COALESCE(ab.institution_name, ''), COALESCE(ab.type, ''), COALESCE(ab.subtype, ''),
		       COALESCE(ab.mask, ''), COALESCE(ab.current_balance, 0), ab.available_balance,
		       COALESCE(ab.iso_currency_code, 'USD'), ab.updated_at
		FROM account_balances ab
		WHERE ab.user_id = $1 OR ab.user_id::text = ANY($2)
		ORDER BY ab.type, ab.institution_name, ab.name
		LIMIT `+fmt.Sprint(maxBalanceRows+1), sc.UserID, pq.Array(sc.TxPartners))
	if err != nil {
		return nil, fmt.Errorf("query balances: %w", err)
	}
	defer rows.Close()

	accounts := []balanceRow{}
	totals := map[string]float64{}
	truncated := false
	for rows.Next() {
		var b balanceRow
		var ownerID string
		var available sql.NullFloat64
		var updated sql.NullTime
		if err := rows.Scan(&ownerID, &b.Name, &b.Institution, &b.Type, &b.Subtype, &b.Mask,
			&b.Current, &available, &b.Currency, &updated); err != nil {
			return nil, fmt.Errorf("scan balance: %w", err)
		}
		if len(accounts) == maxBalanceRows {
			truncated = true
			break
		}
		b.Current = round2(b.Current)
		if available.Valid {
			v := round2(available.Float64)
			b.Available = &v
		}
		if updated.Valid {
			b.UpdatedAt = updated.Time.UTC().Format(time.RFC3339)
		}
		b.Owner = sc.owner(ownerID)
		totals[b.Type] = round2(totals[b.Type] + b.Current)
		accounts = append(accounts, b)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := sc.header()
	out["accounts"] = accounts
	out["total_current_by_type"] = totals
	out["note"] = "Balances are as of each account's updated_at (last bank sync). For credit and loan accounts the balance is the amount owed."
	if truncated {
		out["truncated"] = true
	}
	if len(sc.HiddenTx) > 0 {
		out["not_shared_by"] = sc.HiddenTx
	}
	return out, nil
}
