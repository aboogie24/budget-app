package handlers

import (
	"database/sql"
	"log"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/aboogie/budget-backend/db"
	"github.com/aboogie/budget-backend/internal/bankprovider"
	"github.com/aboogie/budget-backend/internal/transfers"
)

// Background bank sync.
//
// SimpleFIN has no webhooks: data only arrives when we ask for it, and the
// bridge is slow to answer. Without this, the only sync is the one the app
// triggers, so the user waits on the bridge. The ticker polls on a schedule
// instead, so screens read what is already stored.
//
// Only SimpleFIN is polled here. Plaid is pushed via webhooks, and the other
// providers keep their on-demand sync.

const (
	// defaultBankSyncInterval is how often each connection is refreshed. The
	// bridge itself only refreshes from the banks about once a day and asks
	// clients to stay under roughly 24 requests a day per connection; every
	// 6 hours is 8 requests a day (transactions + balances), leaving room for
	// manual syncs from the app.
	defaultBankSyncInterval = 6 * time.Hour

	// bankSyncCheckEvery is how often the ticker looks for connections that
	// are due. Due-ness comes from last_synced_at, so a restart does not
	// trigger a burst of bridge requests.
	bankSyncCheckEvery = 15 * time.Minute

	// bankSyncStartupDelay lets the server finish starting (and migrations
	// settle) before the first pass.
	bankSyncStartupDelay = time.Minute

	bankSyncConcurrency = 4
)

// bankSyncInterval reads BANK_SYNC_INTERVAL_HOURS. Unset or invalid uses the
// default; 0 (or a negative number) turns background sync off.
func bankSyncInterval() time.Duration {
	raw := os.Getenv("BANK_SYNC_INTERVAL_HOURS")
	if raw == "" {
		return defaultBankSyncInterval
	}
	hours, err := strconv.ParseFloat(raw, 64)
	if err != nil {
		log.Printf("bank sync: ignoring invalid BANK_SYNC_INTERVAL_HOURS=%q", raw)
		return defaultBankSyncInterval
	}
	if hours <= 0 {
		return 0
	}
	return time.Duration(hours * float64(time.Hour))
}

// StartBankSyncTicker starts the background sync loop. Safe to call once at
// startup; it returns immediately.
func StartBankSyncTicker() {
	interval := bankSyncInterval()
	if interval <= 0 {
		log.Printf("bank sync: background sync disabled (BANK_SYNC_INTERVAL_HOURS<=0)")
		return
	}
	log.Printf("bank sync: background sync every %s", interval)

	go func() {
		time.Sleep(bankSyncStartupDelay)
		RunBankSync(interval)

		ticker := time.NewTicker(bankSyncCheckEvery)
		defer ticker.Stop()
		for range ticker.C {
			RunBankSync(interval)
		}
	}()
}

// RunBankSync syncs every SimpleFIN connection whose last successful sync is
// older than interval (or that has never synced), then runs the same
// follow-ups a manual sync does for each affected user. Returns how many
// connections were synced successfully.
func RunBankSync(interval time.Duration) int {
	client, err := db.New()
	if err != nil {
		log.Printf("bank sync: db error: %v", err)
		return 0
	}
	defer client.Close()

	accounts, err := dueBankSyncAccounts(client.Conn, interval)
	if err != nil {
		log.Printf("bank sync: could not list due connections: %v", err)
		return 0
	}
	if len(accounts) == 0 {
		return 0
	}

	var (
		mu          sync.Mutex
		ok          int
		usersSynced = map[string]bool{}
		wg          sync.WaitGroup
		sem         = make(chan struct{}, bankSyncConcurrency)
	)
	for _, acct := range accounts {
		wg.Add(1)
		go func(acct bankprovider.LinkedAccount) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()

			provider := bankprovider.GetProvider(acct.Provider)
			synced, syncErr := provider.SyncTransactions(client.Conn, acct)
			if syncErr != nil {
				recordSyncFailure(client.Conn, acct.ID, acct.Provider, syncErr)
				log.Printf("bank sync: connection %s (provider=%s) error: %v", acct.ID, acct.Provider, syncErr)
				return
			}
			if _, berr := provider.SyncBalances(client.Conn, acct); berr != nil {
				log.Printf("bank sync: connection %s balance error: %v", acct.ID, berr)
			}

			mu.Lock()
			ok++
			if synced > 0 {
				usersSynced[acct.UserID] = true
			}
			mu.Unlock()
		}(acct)
	}
	wg.Wait()

	// Same follow-ups as the manual sync: pair internal transfers, then
	// settle bills against the fresh transactions. Both are idempotent.
	for userID := range usersSynced {
		if _, terr := transfers.DetectPairs(client.Conn, userID); terr != nil {
			log.Printf("bank sync: transfer detection error for user %s (non-fatal): %v", userID, terr)
		}
		detectBillPayments(client.Conn, userID)
	}

	log.Printf("bank sync: %d of %d due connection(s) synced", ok, len(accounts))
	return ok
}

// dueBankSyncAccounts lists SimpleFIN connections that have not completed a
// sync within interval. Connections still mid-claim are skipped.
func dueBankSyncAccounts(conn *sql.DB, interval time.Duration) ([]bankprovider.LinkedAccount, error) {
	rows, err := conn.Query(`
		SELECT id, user_id, household_id, item_id, access_token, institution_name, provider
		FROM linked_accounts
		WHERE provider = 'simplefin'
		  AND access_token IS NOT NULL
		  AND access_token NOT IN ('', 'pending-claim')
		  AND (last_synced_at IS NULL OR last_synced_at < NOW() - make_interval(secs => $1))
	`, interval.Seconds())
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var accounts []bankprovider.LinkedAccount
	for rows.Next() {
		var acct bankprovider.LinkedAccount
		var householdID, institution *string
		if err := rows.Scan(
			&acct.ID, &acct.UserID, &householdID, &acct.ItemID, &acct.AccessToken,
			&institution, &acct.Provider,
		); err != nil {
			log.Printf("bank sync: scan error: %v", err)
			continue
		}
		if householdID != nil {
			acct.HouseholdID = *householdID
		}
		if institution != nil {
			acct.InstitutionName = *institution
		}
		accounts = append(accounts, acct)
	}
	return accounts, rows.Err()
}
