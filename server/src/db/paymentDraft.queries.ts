// paymentDraft.queries.ts
// SQL for draft payments (migration 058). A draft holds back part of an
// invoice's balance but is not a payment: it lives outside `payments`, so
// statuses, balances, cashflow and exports never include it.

import { query } from './query';

type TxClient = {
  query: <R>(sql: string, params?: unknown[]) => Promise<R[]>;
  queryOne: <R>(sql: string, params?: unknown[]) => Promise<R | null>;
};

export interface DraftHeader {
  txn_type: string;
  txn_ref: string | null;
  txn_amount: number;
  txn_date: string;
  bank: string | null;
  remarks: string | null;
}

export interface DraftLine {
  invoice_id: string;
  amount: number;
  tds_pct: number;
  tds_amount: number;
  gst_added_pct: number;
  gst_added_amount: number;
  included_gst_pct: number;
}

export interface DraftLineView extends DraftLine {
  invoice_no: string | null;
  vendor_name: string;
  site: string;
  invoice_deleted: boolean;
}

export interface DraftView extends DraftHeader {
  id: string;
  created_at: string;
  created_by_name: string | null;
  lines: DraftLineView[];
}

const HEADER_COLUMNS = `d.id, d.txn_type, d.txn_ref, d.txn_amount::float8 AS txn_amount,
  to_char(d.txn_date, 'YYYY-MM-DD') AS txn_date, d.bank, d.remarks`;

const LINE_COLUMNS = `l.invoice_id, l.amount::float8 AS amount,
  l.tds_pct::float8 AS tds_pct, l.tds_amount::float8 AS tds_amount,
  l.gst_added_pct::float8 AS gst_added_pct, l.gst_added_amount::float8 AS gst_added_amount,
  l.included_gst_pct::float8 AS included_gst_pct`;

export async function listDrafts(): Promise<DraftView[]> {
  const drafts = await query<Omit<DraftView, 'lines'>>(
    `SELECT ${HEADER_COLUMNS}, d.created_at, u.name AS created_by_name
       FROM payment_drafts d
       LEFT JOIN users u ON u.id = d.created_by
      ORDER BY d.txn_date, d.created_at`,
  );
  const lines = await query<DraftLineView & { draft_id: string }>(
    `SELECT l.draft_id, ${LINE_COLUMNS}, i.invoice_no, i.vendor_name, i.site,
            i.deleted_at IS NOT NULL AS invoice_deleted
       FROM payment_draft_lines l
       JOIN invoices i ON i.id = l.invoice_id
      ORDER BY i.invoice_no`,
  );
  const byDraft = new Map<string, DraftLineView[]>();
  for (const { draft_id, ...line } of lines) {
    const list = byDraft.get(draft_id);
    if (list) list.push(line);
    else byDraft.set(draft_id, [line]);
  }
  return drafts.map(d => ({ ...d, lines: byDraft.get(d.id) ?? [] }));
}

/** Loads and locks one draft, so two people cannot submit it at once. */
export async function lockDraft(
  tx: TxClient,
  id: string,
): Promise<(DraftHeader & { id: string; lines: DraftLine[] }) | null> {
  const draft = await tx.queryOne<DraftHeader & { id: string }>(
    `SELECT ${HEADER_COLUMNS} FROM payment_drafts d WHERE d.id = $1 FOR UPDATE`,
    [id],
  );
  if (!draft) return null;
  const lines = await tx.query<DraftLine>(
    `SELECT ${LINE_COLUMNS} FROM payment_draft_lines l WHERE l.draft_id = $1 ORDER BY l.invoice_id`,
    [id],
  );
  return { ...draft, lines };
}

export async function insertDraft(
  tx: TxClient,
  header: DraftHeader,
  lines: DraftLine[],
  userId: string,
): Promise<string> {
  const row = await tx.queryOne<{ id: string }>(
    `INSERT INTO payment_drafts (txn_type, txn_ref, txn_amount, txn_date, bank, remarks, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [header.txn_type, header.txn_ref, header.txn_amount, header.txn_date, header.bank, header.remarks, userId],
  );
  if (!row) throw new Error('Failed to save draft payment');
  for (const l of lines) {
    await tx.query(
      `INSERT INTO payment_draft_lines
         (draft_id, invoice_id, amount, tds_pct, tds_amount, gst_added_pct, gst_added_amount, included_gst_pct)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [row.id, l.invoice_id, l.amount, l.tds_pct, l.tds_amount, l.gst_added_pct, l.gst_added_amount, l.included_gst_pct],
    );
  }
  return row.id;
}

export async function updateDraftDetails(
  tx: TxClient,
  id: string,
  d: Pick<DraftHeader, 'txn_ref' | 'txn_date' | 'bank'>,
): Promise<void> {
  await tx.query(
    `UPDATE payment_drafts SET txn_ref = $2, txn_date = $3, bank = $4, updated_at = NOW() WHERE id = $1`,
    [id, d.txn_ref, d.txn_date, d.bank],
  );
}

export async function deleteDraft(tx: TxClient, id: string): Promise<void> {
  await tx.query(`DELETE FROM payment_drafts WHERE id = $1`, [id]);
}

/**
 * How much of an invoice's balance is already spoken for by draft payments
 * (cash + TDS). Every path that records a payment subtracts this, so an invoice
 * can't be paid again while a draft for it waits on the bank. Call it while
 * holding the invoice's FOR UPDATE lock. `exceptDraftId` is the draft being
 * submitted.
 */
export async function draftedAmount(
  tx: TxClient,
  invoiceId: string,
  exceptDraftId: string | null = null,
): Promise<number> {
  const row = await tx.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(amount + tds_amount), 0)::float8 AS total
       FROM payment_draft_lines
      WHERE invoice_id = $1 AND ($2::uuid IS NULL OR draft_id <> $2::uuid)`,
    [invoiceId, exceptDraftId],
  );
  return row?.total ?? 0;
}

/** Links a submitted draft to a cheque / transfer that is already recorded. */
export async function findBankTxn(
  tx: TxClient,
  t: { txn_type: string; txn_ref: string; bank: string | null; txn_date: string },
): Promise<{ id: string } | null> {
  return tx.queryOne<{ id: string }>(
    `SELECT id FROM bank_transactions
      WHERE txn_type = $1 AND txn_ref = $2 AND bank IS NOT DISTINCT FROM $3 AND txn_date = $4
      ORDER BY created_at, id LIMIT 1 FOR UPDATE`,
    [t.txn_type, t.txn_ref, t.bank, t.txn_date],
  );
}

export async function markBankTxnVerified(tx: TxClient, id: string, userId: string): Promise<void> {
  await tx.query(
    `UPDATE bank_transactions SET verified_at = NOW(), verified_by = $2 WHERE id = $1`,
    [id, userId],
  );
}

/** Suffix for balance errors when part of the balance is held by a draft. */
export function draftNote(drafted: number): string {
  return drafted > 0
    ? ` (₹${drafted.toLocaleString('en-IN')} is already in a draft payment waiting for bank confirmation)`
    : '';
}
