-- Back to one budget link per category: keep the link to the most recently updated budget.
DELETE FROM budget_categories bc
USING budgets b
WHERE b.id = bc.budget_id
  AND EXISTS (
    SELECT 1
    FROM budget_categories o
    JOIN budgets ob ON ob.id = o.budget_id
    WHERE o.category_id = bc.category_id
      AND o.budget_id <> bc.budget_id
      AND (COALESCE(ob.updated_at, 'epoch'::timestamp), ob.id) > (COALESCE(b.updated_at, 'epoch'::timestamp), b.id)
  );

DROP INDEX IF EXISTS idx_budget_categories_category_id;
ALTER TABLE budget_categories ADD CONSTRAINT budget_categories_category_id_key UNIQUE (category_id);

-- Back to one shared value per built-in category: the most recently saved household's wins.
UPDATE categories c
SET limit_amount = s.limit_amount, rollover_enabled = s.rollover_enabled
FROM (
  SELECT DISTINCT ON (category_id) category_id, limit_amount, rollover_enabled
  FROM household_category_settings
  ORDER BY category_id, updated_at DESC, household_id
) s
WHERE c.id = s.category_id AND c.user_id IS NULL;

DROP TABLE IF EXISTS household_category_settings;
