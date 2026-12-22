-- Write access for the /mcp endpoint.
--
-- 1. A token can now be 'read' or 'write'. Existing tokens stay 'read'.
ALTER TABLE mcp_access_tokens DROP CONSTRAINT IF EXISTS mcp_access_tokens_scope_check;
ALTER TABLE mcp_access_tokens ADD CONSTRAINT mcp_access_tokens_scope_check CHECK (scope IN ('read', 'write'));

-- 2. Changes an outside assistant proposes wait in the same approval queue as
--    the in-app advisor's, marked with where they came from.
ALTER TABLE ai_pending_actions ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'advisor';
ALTER TABLE ai_pending_actions ADD COLUMN IF NOT EXISTS mcp_token_id UUID REFERENCES mcp_access_tokens(id) ON DELETE SET NULL;

-- 3. One row per write tool call made with a token: which token, what, when,
--    and how it ended. 'proposed' rows point at the approval they are waiting on.
CREATE TABLE IF NOT EXISTS mcp_change_log (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_id UUID REFERENCES mcp_access_tokens(id) ON DELETE SET NULL,
  token_label TEXT NOT NULL DEFAULT '',
  tool_name TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}',
  summary TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL CHECK (outcome IN ('started', 'applied', 'proposed', 'failed')),
  detail TEXT NOT NULL DEFAULT '',
  pending_action_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS mcp_change_log_user_idx ON mcp_change_log(user_id, created_at DESC);
