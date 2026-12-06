package bankprovider

import (
	"database/sql"
	"fmt"
	"log"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/aboogie/budget-backend/internal/categories"
	"github.com/aboogie/budget-backend/internal/simplefin"
	"github.com/gofrs/uuid"
)

// SimpleFINProvider implements the Provider interface for SimpleFIN Bridge.
// The linked account's AccessToken IS the SimpleFIN access URL (with embedded
// basic-auth credentials) obtained by claiming the user's setup token.
type SimpleFINProvider struct{}

// NewSimpleFINProvider creates a new SimpleFINProvider instance.
func NewSimpleFINProvider() *SimpleFINProvider { return &SimpleFINProvider{} }

func (s *SimpleFINProvider) Name() string { return "simplefin" }

// The bridge recommends transaction requests stay within 45 days ("in the
// future, this may be capped"), so a sync with no recorded previous sync uses
// one day inside that. Upserts dedupe on external id, so re-reading days that
// were already stored is harmless.
const simplefinRoutineLookbackDays = 44

// simplefinGapOverlapDays extends a gap-recovery window a few days past the
// newest stored transaction, per SimpleFIN's own guidance to overlap ranges.
const simplefinGapOverlapDays = 5

// simplefinIncrementalOverlapDays is how far before the previous successful
// sync an incremental sync reaches. Pending transactions can take several
// days to post (and change amount/description when they do), so the overlap
// re-reads that settling period. It is also the smallest window ever asked for.
const simplefinIncrementalOverlapDays = 10

// simplefinLookbackDays decides how many days of transactions to request.
//
//   - lastSynced set: this connection has synced before, so only the days
//     since then plus the settling overlap are needed. This is the routine
//     case and keeps the bridge response (and the upsert loop) small.
//   - lastSynced nil, newest nil: first sync for the user — full history, one
//     day inside the bridge's hard 90-day cap.
//   - lastSynced nil, newest set: a connection from before last_synced_at
//     existed (or a second connection for the same user) — the 44-day routine
//     window, extended if the newest stored row is older than that.
//
// The result is always within [simplefinIncrementalOverlapDays, 89].
func simplefinLookbackDays(lastSynced, newest *time.Time, now time.Time) int {
	maxDays := transactionLookbackDays - 1
	if lastSynced != nil {
		since := int(math.Ceil(now.Sub(*lastSynced).Hours() / 24))
		if since < 0 {
			since = 0
		}
		return min(since+simplefinIncrementalOverlapDays, maxDays)
	}
	if newest == nil {
		return maxDays
	}
	lookback := simplefinRoutineLookbackDays
	if stale := int(now.Sub(*newest).Hours()/24) + simplefinGapOverlapDays; stale > lookback {
		lookback = min(stale, maxDays)
	}
	return lookback
}

// SyncTransactions pulls transactions for every account behind the SimpleFIN
// connection and upserts them, running the deterministic categorizer inline —
// same shape as the Teller provider.
func (s *SimpleFINProvider) SyncTransactions(conn *sql.DB, account LinkedAccount) (int, error) {
	if account.AccessToken == "" {
		return 0, fmt.Errorf("simplefin: linked account has no access url")
	}

	// A scan error here (e.g. the last_synced_at migration has not run yet)
	// just leaves lastSynced nil, which falls back to the wider window.
	var lastSyncedAt, newestTx sql.NullTime
	_ = conn.QueryRow(`
		SELECT last_synced_at FROM linked_accounts WHERE id = $1
	`, account.ID).Scan(&lastSyncedAt)
	_ = conn.QueryRow(`
		SELECT MAX(date) FROM transactions WHERE user_id = $1 AND source = 'simplefin'
	`, account.UserID).Scan(&newestTx)
	var lastSynced, newest *time.Time
	if lastSyncedAt.Valid {
		lastSynced = &lastSyncedAt.Time
	}
	if newestTx.Valid {
		newest = &newestTx.Time
	}
	syncStarted := time.Now()
	lookback := simplefinLookbackDays(lastSynced, newest, syncStarted)
	start := syncStarted.AddDate(0, 0, -lookback)
	set, err := simplefin.FetchAccounts(account.AccessToken, start, false)
	if err != nil {
		return 0, fmt.Errorf("simplefin fetch accounts: %w", err)
	}
	for _, e := range append(set.Errors, set.ErrList...) {
		log.Printf("simplefin: bridge warning: %s", e)
	}

	type resolution struct {
		catID, conf string
		ruleID      *string
	}
	resolved := map[string]resolution{}

	synced := 0
	for _, acct := range set.Accounts {
		// SimpleFIN exposes no account type, so credit-card payments can't be
		// distinguished from income here; the cross-account transfer detector
		// pairs them after sync (same approach as unlabeled Plaid accounts).
		for _, tx := range acct.Transactions {
			amt, perr := strconv.ParseFloat(tx.Amount, 64)
			if perr != nil {
				log.Printf("simplefin: skipping transaction %s — bad amount %q: %v", tx.ID, tx.Amount, perr)
				continue
			}
			txType := "expense"
			if amt > 0 {
				txType = "income"
			}
			amount := math.Abs(amt)

			// Posted is 0 while pending; fall back to transacted_at, then now.
			epoch := tx.Posted
			if epoch == 0 {
				epoch = tx.TransactedAt
			}
			txDate := time.Now().UTC()
			if epoch > 0 {
				txDate = time.Unix(epoch, 0).UTC()
			}

			merchantNorm := categories.NormalizeMerchant(tx.Description, "")
			var resolvedCatID, matchConfidence, matchedRuleID *string
			// The resolver's answer depends only on the merchant within one
			// sync, and merchants repeat heavily, so resolve each one once.
			res, cached := resolved[merchantNorm]
			if !cached {
				var resolveErr error
				res.catID, res.conf, res.ruleID, resolveErr = categories.ResolveCategory(
					conn, account.UserID, account.HouseholdID, merchantNorm, nil)
				if resolveErr != nil {
					log.Printf("simplefin: category resolve error (non-fatal): %v", resolveErr)
				} else {
					resolved[merchantNorm] = res
				}
			}
			catID, conf, ruleID := res.catID, res.conf, res.ruleID
			if catID != "" {
				resolvedCatID = &catID
			}
			if conf != "" {
				matchConfidence = &conf
			}
			if ruleID != nil {
				matchedRuleID = ruleID
			}
			userVerified := conf == "exact"

			// External id is scoped per bridge account so the same id from two
			// different accounts can't collide.
			externalID := acct.ID + ":" + tx.ID

			_, err := conn.Exec(`
				INSERT INTO transactions
					(id, user_id, household_id, type, amount, category_id, note, date,
					 source, external_id, merchant_normalized, match_confidence, matched_rule_id, user_verified, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'simplefin', $9, $10, $11, $12, $13, NOW())
				ON CONFLICT (user_id, source, external_id) WHERE external_id IS NOT NULL
				DO UPDATE SET
					type = CASE
						WHEN transactions.transfer_pair_id IS NOT NULL THEN transactions.type
						ELSE EXCLUDED.type
					END,
					amount = EXCLUDED.amount,
					note = EXCLUDED.note,
					date = EXCLUDED.date,
					merchant_normalized = EXCLUDED.merchant_normalized,
					updated_at = NOW()
			`,
				uuid.Must(uuid.NewV4()).String(),
				account.UserID,
				nilIfEmpty(account.HouseholdID),
				txType,
				amount,
				resolvedCatID,
				tx.Description,
				txDate,
				nilIfEmpty(externalID),
				nilIfEmpty(merchantNorm),
				matchConfidence,
				matchedRuleID,
				userVerified,
			)
			if err != nil {
				log.Printf("simplefin: failed to upsert transaction %s: %v", tx.ID, err)
				continue
			}
			synced++
		}
	}

	// Record the sync so the next one only asks for what is new. Stamped with
	// the time the fetch began, so nothing posted mid-sync falls in a gap.
	if account.ID != "" {
		if _, err := conn.Exec(`
			UPDATE linked_accounts SET last_synced_at = $1 WHERE id = $2
		`, syncStarted.UTC(), account.ID); err != nil {
			log.Printf("simplefin: could not record last_synced_at for %s: %v", account.ID, err)
		}
	}

	log.Printf("simplefin: synced %d transactions (%d-day window) for linked account %s", synced, lookback, account.ID)
	return synced, nil
}

// SyncBalances upserts a balance row per account behind the connection.
func (s *SimpleFINProvider) SyncBalances(conn *sql.DB, account LinkedAccount) (int, error) {
	if account.AccessToken == "" {
		return 0, fmt.Errorf("simplefin: linked account has no access url")
	}

	set, err := simplefin.FetchAccounts(account.AccessToken, time.Now(), true)
	if err != nil {
		return 0, fmt.Errorf("simplefin fetch balances: %w", err)
	}

	updated := 0
	for _, acct := range set.Accounts {
		current, perr := strconv.ParseFloat(acct.Balance, 64)
		if perr != nil {
			log.Printf("simplefin: skipping balance for %s — bad amount %q", acct.ID, acct.Balance)
			continue
		}
		var availablePtr *float64
		if avail, aerr := strconv.ParseFloat(acct.AvailableBalance, 64); aerr == nil {
			availablePtr = &avail
		}

		// SimpleFIN has no account type; a negative balance almost always
		// means a credit/loan account — good enough for net-worth bucketing.
		acctType := "depository"
		if current < 0 {
			acctType = "credit"
		}

		currency := acct.Currency
		if strings.HasPrefix(currency, "http") || currency == "" {
			currency = "USD" // custom-currency URLs aren't ISO codes
		}

		_, err = conn.Exec(`
			INSERT INTO account_balances
				(id, user_id, household_id, linked_account_id, plaid_account_id,
				 name, type, subtype, current_balance, available_balance,
				 iso_currency_code, institution_name, mask, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, NOW(), NOW())
			ON CONFLICT (user_id, plaid_account_id) DO UPDATE SET
				current_balance = EXCLUDED.current_balance,
				available_balance = EXCLUDED.available_balance,
				name = EXCLUDED.name,
				type = EXCLUDED.type,
				institution_name = EXCLUDED.institution_name,
				updated_at = NOW()
		`,
			uuid.Must(uuid.NewV4()).String(),
			account.UserID,
			nilIfEmpty(account.HouseholdID),
			account.ID,
			acct.ID, // SimpleFIN account id stored in the plaid_account_id column
			acct.Name,
			acctType,
			nil,
			current,
			availablePtr,
			currency,
			nilIfEmpty(set.InstitutionFor(acct)),
			nil,
		)
		if err != nil {
			log.Printf("simplefin: failed to upsert balance for %s: %v", acct.ID, err)
			continue
		}
		updated++
	}

	log.Printf("simplefin: updated %d balances for linked account %s", updated, account.ID)
	SyncLinkedGoalBalances(conn, account)
	SyncLinkedDebtBalances(conn, account)
	return updated, nil
}

// SyncInvestments is a no-op — SimpleFIN has no investment data.
func (s *SimpleFINProvider) SyncInvestments(conn *sql.DB, account LinkedAccount) (int, error) {
	return 0, nil
}

// SyncLiabilities is a no-op — SimpleFIN has no liability data.
func (s *SimpleFINProvider) SyncLiabilities(conn *sql.DB, account LinkedAccount) (int, error) {
	return 0, nil
}
