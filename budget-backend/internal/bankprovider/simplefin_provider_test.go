package bankprovider

import (
	"testing"
	"time"
)

func TestSimplefinLookbackDays(t *testing.T) {
	now := time.Date(2026, 12, 5, 12, 0, 0, 0, time.UTC)
	ago := func(d time.Duration) *time.Time {
		v := now.Add(-d)
		return &v
	}
	day := 24 * time.Hour

	tests := []struct {
		name       string
		lastSynced *time.Time
		newest     *time.Time
		want       int
	}{
		// Incremental: days since the last sync (rounded up) + settling overlap.
		{"synced an hour ago", ago(time.Hour), ago(day), 1 + simplefinIncrementalOverlapDays},
		{"synced six hours ago", ago(6 * time.Hour), ago(day), 1 + simplefinIncrementalOverlapDays},
		{"synced three days ago", ago(3 * day), ago(3 * day), 3 + simplefinIncrementalOverlapDays},
		{"synced just now", ago(0), ago(day), simplefinIncrementalOverlapDays},
		{"last sync in the future (clock skew)", ago(-2 * time.Hour), nil, simplefinIncrementalOverlapDays},
		{"dormant for a year caps at the bridge limit", ago(365 * day), ago(365 * day), transactionLookbackDays - 1},
		// lastSynced wins even when stored transactions are much older.
		{"synced yesterday, newest row is old", ago(day), ago(60 * day), 1 + simplefinIncrementalOverlapDays},

		// No recorded sync, nothing stored: first sync pulls full history.
		{"first sync ever", nil, nil, transactionLookbackDays - 1},

		// No recorded sync but rows exist (pre-migration connection): old behaviour.
		{"legacy, recent rows", nil, ago(2 * day), simplefinRoutineLookbackDays},
		{"legacy, gap longer than routine window", nil, ago(60 * day), 60 + simplefinGapOverlapDays},
		{"legacy, very old rows cap at the bridge limit", nil, ago(400 * day), transactionLookbackDays - 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := simplefinLookbackDays(tt.lastSynced, tt.newest, now)
			if got != tt.want {
				t.Errorf("simplefinLookbackDays() = %d, want %d", got, tt.want)
			}
			if got < simplefinIncrementalOverlapDays || got > transactionLookbackDays-1 {
				t.Errorf("lookback %d outside [%d, %d]", got, simplefinIncrementalOverlapDays, transactionLookbackDays-1)
			}
		})
	}
}
