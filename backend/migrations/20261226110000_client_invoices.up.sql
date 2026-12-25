-- Client invoices: billed to a client (legal_parties), usually from the
-- milestones of a SOW, and followed until they are paid.
-- New tables, plus one widened CHECK on email_deliveries (every existing row
-- stays valid).
CREATE TABLE client_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES tenants(id) ON DELETE CASCADE,
    -- RESTRICT: a client with invoices cannot be deleted.
    party_id UUID NOT NULL REFERENCES legal_parties (id) ON DELETE RESTRICT,
    sow_document_id UUID REFERENCES legal_documents (id) ON DELETE SET NULL,
    project_id UUID REFERENCES projects (id) ON DELETE SET NULL,
    -- draft -> issued -> paid, or cancelled. Partly paid and overdue follow
    -- from the payments and the due date, so they are not stored.
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'issued', 'paid', 'cancelled')),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    seq_no INT,
    invoice_number TEXT,
    issue_date DATE,
    due_date DATE,
    currency TEXT NOT NULL DEFAULT 'IDR' CHECK (currency IN ('IDR', 'USD', 'SGD')),
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- Tax in hundredths of a percent: 1100 is 11%.
    tax_rate_bp INT NOT NULL DEFAULT 0 CHECK (tax_rate_bp BETWEEN 0 AND 10000),
    subtotal BIGINT NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    tax_amount BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total BIGINT NOT NULL DEFAULT 0 CHECK (total >= 0),
    -- The company's own account the client pays into, printed on the invoice.
    payment_bank TEXT NOT NULL DEFAULT '' CHECK (length(payment_bank) <= 100),
    payment_account_number TEXT NOT NULL DEFAULT '' CHECK (length(payment_account_number) <= 50),
    payment_account_name TEXT NOT NULL DEFAULT '' CHECK (length(payment_account_name) <= 200),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
    -- Names and addresses as they were when the invoice was issued.
    bill_to JSONB,
    issuer JSONB,
    issued_at TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    last_sent_at TIMESTAMPTZ,
    reminded_on DATE,
    created_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_client_invoices_number CHECK ((seq_no IS NULL) = (invoice_number IS NULL)),
    CONSTRAINT chk_client_invoices_issued CHECK (
        status NOT IN ('issued', 'paid')
        OR (invoice_number IS NOT NULL AND issue_date IS NOT NULL AND due_date IS NOT NULL AND bill_to IS NOT NULL)
    ),
    CONSTRAINT uq_client_invoices_number UNIQUE (tenant_id, invoice_number)
);

CREATE INDEX idx_client_invoices_tenant_id ON client_invoices (tenant_id);
CREATE INDEX idx_client_invoices_status_due ON client_invoices (tenant_id, status, due_date);
CREATE INDEX idx_client_invoices_party ON client_invoices (party_id);
CREATE INDEX idx_client_invoices_sow ON client_invoices (sow_document_id) WHERE sow_document_id IS NOT NULL;
CREATE INDEX idx_client_invoices_project ON client_invoices (project_id) WHERE project_id IS NOT NULL;

ALTER TABLE client_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_invoices FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON client_invoices
    USING (tenant_id = current_setting('app.current_tenant', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

CREATE TABLE client_invoice_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL DEFAULT current_setting('app.current_tenant')::uuid REFERENCES tenants(id) ON DELETE CASCADE,
    invoice_id UUID NOT NULL REFERENCES client_invoices (id) ON DELETE CASCADE,
    paid_on DATE NOT NULL,
    amount BIGINT NOT NULL CHECK (amount > 0),
    -- withholding: income tax the client withheld (PPh 23), proven by a tax
    -- slip instead of a transfer.
    method TEXT NOT NULL CHECK (method IN ('transfer', 'cash', 'withholding', 'other')),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    recorded_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_client_invoice_payments_tenant_id ON client_invoice_payments (tenant_id);
CREATE INDEX idx_client_invoice_payments_invoice ON client_invoice_payments (invoice_id, paid_on);

ALTER TABLE client_invoice_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_invoice_payments FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON client_invoice_payments
    USING (tenant_id = current_setting('app.current_tenant', true)::uuid)
    WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'kantor_app') THEN
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON client_invoices TO kantor_app';
        EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON client_invoice_payments TO kantor_app';
    END IF;
END $$;

-- Invoices are e-mailed like legal documents: one more delivery kind.
ALTER TABLE email_deliveries DROP CONSTRAINT IF EXISTS chk_email_deliveries_kind;
ALTER TABLE email_deliveries
    ADD CONSTRAINT chk_email_deliveries_kind CHECK (kind IN ('contract', 'payslip', 'test', 'legal', 'invoice'));
