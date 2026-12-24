-- 058_create_payment_drafts.sql
-- Payments saved as a draft until they show up on the bank statement.
--
-- Kept in their own tables, NOT as a flag on `payments`: every balance, status,
-- cashflow, aging and export query sums `payments`, so a draft can never leak
-- into them. Submitting a draft writes the real payment rows and removes the
-- draft; discarding just removes it. Both are recorded in audit_logs.
--
-- One draft = one cheque / transfer, covering one or many invoices.

CREATE TABLE IF NOT EXISTS payment_drafts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  txn_type    TEXT NOT NULL,
  -- Often unknown until the bank processes it (e.g. a UTR). Required on submit.
  txn_ref     TEXT,
  txn_amount  NUMERIC(14,2) NOT NULL CHECK (txn_amount > 0),
  txn_date    DATE NOT NULL,
  bank        TEXT,
  remarks     TEXT,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_draft_lines (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id          UUID NOT NULL REFERENCES payment_drafts(id) ON DELETE CASCADE,
  invoice_id        UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount            NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  tds_pct           NUMERIC(5,2) NOT NULL DEFAULT 0,
  tds_amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
  gst_added_pct     NUMERIC(5,2) NOT NULL DEFAULT 0,
  gst_added_amount  NUMERIC(14,2) NOT NULL DEFAULT 0,
  included_gst_pct  NUMERIC(5,2) NOT NULL DEFAULT 0,
  UNIQUE (draft_id, invoice_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_draft_lines_invoice ON payment_draft_lines(invoice_id);
