// Package mcpserver is CoupleFlow's read-only MCP (Model Context Protocol)
// endpoint: a small streamable-HTTP JSON-RPC server with five read tools, and
// the long-lived read tokens that authenticate it.
//
// Nothing in this package writes financial data, and it calls no existing HTTP
// handler: every tool runs its own SELECT, for the user the token belongs to.
package mcpserver

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/google/uuid"
)

// TokenPrefix marks a value as a CoupleFlow read token, so one that leaks into
// a log or a repository is recognisable (and so it can never parse as a login JWT).
const TokenPrefix = "cfro_"

// ScopeRead is the only scope a token can have.
const ScopeRead = "read"

// MaxActiveTokensPerUser bounds how many unrevoked tokens one user may hold.
const MaxActiveTokensPerUser = 10

const maxLabelLen = 80

var (
	ErrTooManyTokens = errors.New("too many active tokens")
	ErrTokenNotFound = errors.New("token not found")
)

// TokenInfo is what the owner can see about a token. It never holds the value.
type TokenInfo struct {
	ID         string     `json:"id"`
	Label      string     `json:"label"`
	Scope      string     `json:"scope"`
	CreatedAt  time.Time  `json:"created_at"`
	LastUsedAt *time.Time `json:"last_used_at"`
	RevokedAt  *time.Time `json:"revoked_at"`
}

// hashToken is the stored form of a token. The value is 32 random bytes, so a
// plain SHA-256 is enough: there is nothing to guess that a slow hash would protect.
func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func newTokenValue() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return TokenPrefix + base64.RawURLEncoding.EncodeToString(buf), nil
}

// CreateToken stores a new read token for userID and returns its value. The
// value exists only in this return; the database keeps the hash.
func CreateToken(ctx context.Context, conn *sql.DB, userID, label string) (string, TokenInfo, error) {
	label = strings.TrimSpace(label)
	if len(label) > maxLabelLen {
		label = label[:maxLabelLen]
	}
	var active int
	if err := conn.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM mcp_access_tokens WHERE user_id = $1 AND revoked_at IS NULL`, userID).Scan(&active); err != nil {
		return "", TokenInfo{}, err
	}
	if active >= MaxActiveTokensPerUser {
		return "", TokenInfo{}, ErrTooManyTokens
	}
	raw, err := newTokenValue()
	if err != nil {
		return "", TokenInfo{}, err
	}
	info := TokenInfo{ID: uuid.New().String(), Label: label, Scope: ScopeRead}
	if err := conn.QueryRowContext(ctx, `
		INSERT INTO mcp_access_tokens (id, user_id, token_hash, scope, label)
		VALUES ($1, $2, $3, $4, $5)
		RETURNING created_at`, info.ID, userID, hashToken(raw), ScopeRead, label).Scan(&info.CreatedAt); err != nil {
		return "", TokenInfo{}, err
	}
	return raw, info, nil
}

// ListTokens returns userID's tokens, newest first, revoked ones included.
func ListTokens(ctx context.Context, conn *sql.DB, userID string) ([]TokenInfo, error) {
	rows, err := conn.QueryContext(ctx, `
		SELECT id::text, label, scope, created_at, last_used_at, revoked_at
		FROM mcp_access_tokens
		WHERE user_id = $1
		ORDER BY created_at DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []TokenInfo{}
	for rows.Next() {
		var t TokenInfo
		var used, revoked sql.NullTime
		if err := rows.Scan(&t.ID, &t.Label, &t.Scope, &t.CreatedAt, &used, &revoked); err != nil {
			return nil, err
		}
		if used.Valid {
			t.LastUsedAt = &used.Time
		}
		if revoked.Valid {
			t.RevokedAt = &revoked.Time
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// RevokeToken revokes one of userID's own tokens. A token of another user, an
// unknown id and an already revoked token all report ErrTokenNotFound.
func RevokeToken(ctx context.Context, conn *sql.DB, userID, tokenID string) error {
	if _, err := uuid.Parse(tokenID); err != nil {
		return ErrTokenNotFound
	}
	res, err := conn.ExecContext(ctx, `
		UPDATE mcp_access_tokens SET revoked_at = NOW()
		WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`, tokenID, userID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrTokenNotFound
	}
	return nil
}

// AuthenticateToken returns the user a presented token belongs to, or "" when
// the token is unknown or revoked. It also records the use.
func AuthenticateToken(ctx context.Context, conn *sql.DB, raw string) (string, error) {
	if !strings.HasPrefix(raw, TokenPrefix) || len(raw) > 200 {
		return "", nil
	}
	var userID string
	err := conn.QueryRowContext(ctx, `
		UPDATE mcp_access_tokens SET last_used_at = NOW()
		WHERE token_hash = $1 AND revoked_at IS NULL AND scope = 'read'
		RETURNING user_id::text`, hashToken(raw)).Scan(&userID)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return userID, nil
}
