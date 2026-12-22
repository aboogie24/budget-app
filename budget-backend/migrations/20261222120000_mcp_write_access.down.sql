DROP TABLE IF EXISTS mcp_change_log;
ALTER TABLE ai_pending_actions DROP COLUMN IF EXISTS mcp_token_id;
ALTER TABLE ai_pending_actions DROP COLUMN IF EXISTS source;
-- Write tokens cannot exist under the old rule.
DELETE FROM mcp_access_tokens WHERE scope <> 'read';
ALTER TABLE mcp_access_tokens DROP CONSTRAINT IF EXISTS mcp_access_tokens_scope_check;
ALTER TABLE mcp_access_tokens ADD CONSTRAINT mcp_access_tokens_scope_check CHECK (scope = 'read');
