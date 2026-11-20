-- 057_repair_orphaned_petty_cash_expenses.sql
--
-- Symptom: HO (dm) reported Nirvana's petty cash float "not tallying up" —
-- Ramana said he reverted an invoice payment made from petty cash, but the
-- amount never came back into the float.
--
-- Root cause: petty_cash_expenses.payment_id is `ON DELETE SET NULL`, not
-- cascade (019_create_petty_cash.sql). revertInvoicePayments()
-- (payment.controller.ts) hard-deletes the `payments` row when an invoice's
-- payments are reverted, but — before this migration's companion code fix —
-- never told the matching petty_cash_expenses row about it. The FK quietly
-- nulled out payment_id, leaving the expense row orphaned: still active
-- (deleted_at IS NULL), still debiting the site's float, no longer linked to
-- any payment or to the invoice being considered paid by anything. This has
-- been silently happening since July 2026 every time a petty-cash-paid
-- invoice's payment was reverted.
--
-- Scope is data-driven, not a hardcoded list: any petty_cash_expenses row
-- with invoice_id set, payment_id NULL, and deleted_at NULL. Normal inserts
-- (petty-cash.controller.ts createExpense) always set invoice_id and
-- payment_id together or leave both NULL — this combination can only arise
-- via the orphaning bug above, so there's no legitimate row this could
-- wrongly catch.
--
-- Fix: soft-delete these rows (deleted_at = NOW()), exactly what deleting the
-- expense by hand already does in the normal flow — this frees the amount
-- back into Σ(disbursements) − Σ(expenses) for that site immediately, since
-- every balance/ledger read already filters deleted_at IS NULL.
--
-- Reversible: pre-repair rows are snapshotted to
-- petty_cash_expenses_repair_snapshot under tag
-- '057_free_orphaned_petty_cash'. To roll a row back, clear deleted_at for
-- that id (the snapshot has the full pre-repair row if more is ever needed).
--
-- NOTE: runs inside the migrate.ts BEGIN/COMMIT, so the new table and all
-- writes are one atomic unit.

CREATE TABLE IF NOT EXISTS petty_cash_expenses_repair_snapshot (
  snapshot_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  repair_tag    TEXT NOT NULL,
  expense_id    UUID NOT NULL,
  site          TEXT,
  amount        NUMERIC(14,2),
  spent_on      DATE,
  purpose       TEXT,
  invoice_id    UUID,
  payment_id    UUID,
  recorded_by   UUID,
  remarks       TEXT,
  created_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pce_repair_expense ON petty_cash_expenses_repair_snapshot(expense_id);
CREATE INDEX IF NOT EXISTS idx_pce_repair_tag      ON petty_cash_expenses_repair_snapshot(repair_tag);

CREATE TEMP TABLE _orphaned_petty_cash_expenses ON COMMIT DROP AS
SELECT id
FROM petty_cash_expenses
WHERE invoice_id IS NOT NULL
  AND payment_id IS NULL
  AND deleted_at IS NULL;

-- 1. Snapshot the pre-repair state.
INSERT INTO petty_cash_expenses_repair_snapshot (
  repair_tag, expense_id, site, amount, spent_on, purpose,
  invoice_id, payment_id, recorded_by, remarks, created_at
)
SELECT
  '057_free_orphaned_petty_cash', e.id, e.site, e.amount, e.spent_on, e.purpose,
  e.invoice_id, e.payment_id, e.recorded_by, e.remarks, e.created_at
FROM petty_cash_expenses e
JOIN _orphaned_petty_cash_expenses t ON t.id = e.id;

-- 2. Free the amount back into the float.
UPDATE petty_cash_expenses e
SET deleted_at = NOW()
FROM _orphaned_petty_cash_expenses t
WHERE e.id = t.id;
