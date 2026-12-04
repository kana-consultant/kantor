-- Kasbon (HRIS): money the company lends an employee (kind 'employee') and
-- money the company owes an outside party (kind 'external'). Repayments are
-- recorded by hand, each with its proof (transfer receipt, payroll note).
-- New tables only: no existing table or row is changed.
CREATE TABLE debts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES tenants(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('employee', 'external')),
    -- RESTRICT: a loan is a financial record; the employee is set to
    -- resigned/terminated instead of being deleted.
    employee_id UUID REFERENCES employees (id) ON DELETE RESTRICT,
    counterparty_name TEXT NOT NULL DEFAULT '',
    counterparty_contact TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    principal_amount BIGINT NOT NULL CHECK (principal_amount > 0),
    planned_installments INT CHECK (planned_installments BETWEEN 1 AND 120),
    due_date DATE,
    notes TEXT NOT NULL DEFAULT '',
    -- employee: submitted -> approved -> active -> paid_off (or rejected /
    -- cancelled); external starts active (the company received the money).
    status TEXT NOT NULL CHECK (status IN ('submitted', 'approved', 'rejected', 'cancelled', 'active', 'paid_off')),
    requested_by UUID REFERENCES users (id) ON DELETE SET NULL,
    reviewed_by UUID REFERENCES users (id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT NOT NULL DEFAULT '',
    disbursed_on DATE,
    disbursed_by UUID REFERENCES users (id) ON DELETE SET NULL,
    disbursement_notes TEXT NOT NULL DEFAULT '',
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    paid_off_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_debts_party CHECK (
        (kind = 'employee' AND employee_id IS NOT NULL)
        OR (kind = 'external' AND employee_id IS NULL AND counterparty_name <> '')
    ),
    CONSTRAINT chk_debts_disbursed CHECK (status NOT IN ('active', 'paid_off') OR disbursed_on IS NOT NULL)
);

CREATE INDEX idx_debts_tenant_id ON debts (tenant_id);
CREATE INDEX idx_debts_kind_status ON debts (tenant_id, kind, status);
CREATE INDEX idx_debts_employee ON debts (employee_id) WHERE employee_id IS NOT NULL;

ALTER TABLE debts ENABLE ROW LEVEL SECURITY;
ALTER TABLE debts FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON debts
    USING (tenant_id = current_setting('app.current_tenant', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

CREATE TABLE debt_installments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES tenants(id) ON DELETE CASCADE,
    debt_id UUID NOT NULL REFERENCES debts (id) ON DELETE CASCADE,
    paid_on DATE NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    method TEXT NOT NULL CHECK (method IN ('transfer', 'payroll', 'cash', 'other')),
    notes TEXT NOT NULL DEFAULT '',
    attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
    recorded_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_debt_installments_tenant_id ON debt_installments (tenant_id);
CREATE INDEX idx_debt_installments_debt ON debt_installments (debt_id, paid_on);

ALTER TABLE debt_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE debt_installments FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON debt_installments
    USING (tenant_id = current_setting('app.current_tenant', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'kantor_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON debts TO kantor_app';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON debt_installments TO kantor_app';
    END IF;
END $$;
