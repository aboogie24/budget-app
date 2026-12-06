-- Long-lived, read-only access tokens for the /mcp endpoint (a personal
-- assistant reading household balances, transactions and budgets).
-- Only a SHA-256 hash of the token is stored; the value is shown once, when it
-- is created. These tokens are accepted by /mcp only, never by /auth routes.
CREATE TABLE IF NOT EXISTS mcp_access_tokens (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'read' CHECK (scope = 'read'),
  label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS mcp_access_tokens_hash_idx ON mcp_access_tokens(token_hash);
CREATE INDEX IF NOT EXISTS mcp_access_tokens_user_idx ON mcp_access_tokens(user_id);
