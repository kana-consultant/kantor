-- Without the status column every row would count as paid, so proofs that
-- were never confirmed (pending or rejected) are removed first.
DELETE FROM debt_installments WHERE status <> 'confirmed';
DROP INDEX IF EXISTS idx_debt_installments_pending;
ALTER TABLE debt_installments
    DROP COLUMN IF EXISTS review_notes,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS submitted_by,
    DROP COLUMN IF EXISTS status;
