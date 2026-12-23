-- A bill payment found in bank history was saved with the moment it was found
-- as its paid_date, not the day the money left the account. The budget summary
-- counts a bill's payments by the month of paid_date, so accepting a suggested
-- bill put every earlier month's payment into the current month.
--
-- Give those payments the date of the transaction they point at. Payments
-- marked by hand ('manual') already carry the date the person chose.
UPDATE bill_payments bp
SET paid_date = t.date
FROM transactions t
WHERE bp.transaction_id = t.id
  AND bp.source IN ('backfilled', 'auto_detected')
  AND bp.paid_date IS DISTINCT FROM t.date;
