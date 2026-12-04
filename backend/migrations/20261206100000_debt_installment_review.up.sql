-- Employees can send their own repayment proof; HR confirms it before it
-- counts toward the loan. Rows recorded so far were entered by HR, so they
-- stay counted ('confirmed'). Adding columns with constant defaults does not
-- rewrite the table.
ALTER TABLE debt_installments
    ADD COLUMN status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending', 'confirmed', 'rejected')),
    ADD COLUMN submitted_by UUID REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN reviewed_at TIMESTAMPTZ,
    ADD COLUMN review_notes TEXT NOT NULL DEFAULT '';

CREATE INDEX idx_debt_installments_pending ON debt_installments (debt_id) WHERE status = 'pending';
