-- Built-in categories (categories.user_id IS NULL) are shared by every household, so a monthly
-- limit or rollover switch stored on the row itself showed up for everyone. Each household now
-- keeps its own values here; categories a household owns still use their own columns.
CREATE TABLE IF NOT EXISTS household_category_settings (
  household_id UUID NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  limit_amount NUMERIC NOT NULL DEFAULT 0,
  rollover_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (household_id, category_id)
);

-- Every household saw the shared values until now, so each keeps a copy of what it saw.
INSERT INTO household_category_settings (household_id, category_id, limit_amount, rollover_enabled)
SELECT h.id, c.id, COALESCE(c.limit_amount, 0), COALESCE(c.rollover_enabled, FALSE)
FROM categories c
CROSS JOIN households h
WHERE c.user_id IS NULL
  AND (COALESCE(c.limit_amount, 0) <> 0 OR COALESCE(c.rollover_enabled, FALSE))
ON CONFLICT (household_id, category_id) DO NOTHING;

UPDATE categories
SET limit_amount = 0, rollover_enabled = FALSE
WHERE user_id IS NULL;

-- A built-in category could be linked to one budget in the whole database, so one household
-- linking it unlinked it for another. Each budget still lists a category once (the primary key);
-- the handlers keep it to one link per category per household.
ALTER TABLE budget_categories DROP CONSTRAINT IF EXISTS budget_categories_category_id_key;
CREATE INDEX IF NOT EXISTS idx_budget_categories_category_id ON budget_categories (category_id);
