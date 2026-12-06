-- When a linked account last completed a transaction sync. Lets providers
-- that poll (SimpleFIN) fetch only the days since the previous sync instead
-- of a fixed rolling window, and lets the background sync skip fresh accounts.
ALTER TABLE linked_accounts ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;
