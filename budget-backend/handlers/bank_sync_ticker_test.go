package handlers

import (
	"testing"
	"time"
)

func TestBankSyncInterval(t *testing.T) {
	tests := []struct {
		env  string
		want time.Duration
	}{
		{"", defaultBankSyncInterval},
		{"12", 12 * time.Hour},
		{"0.5", 30 * time.Minute},
		{"0", 0},
		{"-1", 0},
		{"soon", defaultBankSyncInterval},
	}
	for _, tt := range tests {
		t.Run("env="+tt.env, func(t *testing.T) {
			t.Setenv("BANK_SYNC_INTERVAL_HOURS", tt.env)
			if got := bankSyncInterval(); got != tt.want {
				t.Errorf("bankSyncInterval() = %s, want %s", got, tt.want)
			}
		})
	}
}
