-- One-time codes for resetting a forgotten password. A code is six digits, sent
-- by email, valid for a short time and for a few attempts. Only a hash of the
-- code is stored. A user has at most one live code: asking again replaces it.
CREATE TABLE IF NOT EXISTS password_resets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets(user_id);
