-- The email_deliveries CHECK stays widened, as in 20261023100000: narrowing it
-- would fail on deliveries of invoices, and older code never writes 'invoice'.
DROP TABLE IF EXISTS client_invoice_payments;
DROP TABLE IF EXISTS client_invoices;
