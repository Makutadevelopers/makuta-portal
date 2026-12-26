// creditNote.queries.ts
// SQL for editing a credit note and for the filtered credit note export.

import { query, withTransaction } from './query';

type Tx = Parameters<Parameters<typeof withTransaction>[0]>[0];

/** The columns a person can change on a saved credit note. */
export const EDITABLE_CREDIT_NOTE_FIELDS = [
  'cn_no', 'cn_date', 'vendor_id', 'vendor_name', 'site',
  'base_amount', 'cgst_pct', 'sgst_pct', 'igst_pct', 'total_amount', 'remarks',
] as const;

export type EditableCreditNoteField = (typeof EDITABLE_CREDIT_NOTE_FIELDS)[number];
export type CreditNoteChanges = Partial<Record<EditableCreditNoteField, string | number | null>>;

/** Editable values as stored, with the date as plain YYYY-MM-DD. */
export type CreditNoteSnapshot = Record<EditableCreditNoteField, string | null>;

const SNAPSHOT_COLUMNS = `cn_no, TO_CHAR(cn_date, 'YYYY-MM-DD') AS cn_date, vendor_id, vendor_name, site,
  base_amount::text, cgst_pct::text, sgst_pct::text, igst_pct::text, total_amount::text, remarks`;

/** Locks the row, which also holds off new allocations until the edit commits. */
export function lockCreditNote(tx: Tx, id: string): Promise<CreditNoteSnapshot | null> {
  return tx.queryOne<CreditNoteSnapshot>(
    `SELECT ${SNAPSHOT_COLUMNS} FROM credit_notes WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
    [id]
  );
}

export async function allocatedAmount(tx: Tx, id: string): Promise<number> {
  const row = await tx.queryOne<{ sum: string }>(
    'SELECT COALESCE(SUM(allocated_amount), 0)::text AS sum FROM credit_note_allocations WHERE credit_note_id = $1',
    [id]
  );
  return Number(row?.sum ?? 0);
}

export async function vendorNameById(tx: Tx, vendorId: string): Promise<string | null> {
  const row = await tx.queryOne<{ name: string }>('SELECT name FROM vendors WHERE id = $1', [vendorId]);
  return row?.name ?? null;
}

export function saveCreditNoteChanges(
  tx: Tx,
  id: string,
  changes: CreditNoteChanges
): Promise<CreditNoteSnapshot | null> {
  // Column names come from the fixed list above, never from the request.
  const fields = EDITABLE_CREDIT_NOTE_FIELDS.filter((f) => changes[f] !== undefined);
  const sets = fields.map((f, i) => `${f} = $${i + 2}`);
  return tx.queryOne<CreditNoteSnapshot>(
    `UPDATE credit_notes SET ${[...sets, 'updated_at = NOW()'].join(', ')} WHERE id = $1 RETURNING ${SNAPSHOT_COLUMNS}`,
    [id, ...fields.map((f) => changes[f])]
  );
}

export type CreditNoteAllocationStatus = 'none' | 'partial' | 'full';

export interface CreditNoteExportFilters {
  site?: string;
  vendorId?: string;
  status?: CreditNoteAllocationStatus;
  /** YYYY-MM */
  month?: string;
  /** YYYY-MM-DD, inclusive */
  from?: string;
  to?: string;
  search?: string;
}

export interface CreditNoteExportRow {
  cn_no: string;
  cn_date: string;
  vendor_name: string;
  site: string;
  base_amount: string;
  cgst_pct: string;
  sgst_pct: string;
  igst_pct: string;
  total_amount: string;
  allocated: string;
  remarks: string | null;
  created_at: string;
}

// Same half-paisa tolerance as the page (client/src/utils/creditNoteFilters.ts).
const STATUS_SQL: Record<CreditNoteAllocationStatus, string> = {
  none: 'a.allocated < 0.005',
  partial: 'a.allocated >= 0.005 AND cn.total_amount - a.allocated >= 0.005',
  full: 'a.allocated >= 0.005 AND cn.total_amount - a.allocated < 0.005',
};

/** Mirrors filterCreditNotes in client/src/utils/creditNoteFilters.ts, so a file matches the list. */
export function listCreditNotesForExport(filters: CreditNoteExportFilters): Promise<CreditNoteExportRow[]> {
  const params: string[] = [];
  const where = ['cn.deleted_at IS NULL'];
  const add = (value: string | undefined, sql: (p: string) => string) => {
    if (!value) return;
    params.push(value);
    where.push(sql(`$${params.length}`));
  };
  add(filters.site, (p) => `cn.site = ${p}`);
  add(filters.vendorId, (p) => `cn.vendor_id = ${p}::uuid`);
  add(filters.month, (p) => `TO_CHAR(cn.cn_date, 'YYYY-MM') = ${p}`);
  add(filters.from, (p) => `cn.cn_date >= ${p}::date`);
  add(filters.to, (p) => `cn.cn_date <= ${p}::date`);
  add(filters.search?.trim().toLowerCase(), (p) =>
    `(POSITION(${p} IN LOWER(cn.cn_no)) > 0 OR POSITION(${p} IN LOWER(cn.vendor_name)) > 0
      OR POSITION(${p} IN LOWER(COALESCE(cn.remarks, ''))) > 0)`);
  if (filters.status) where.push(STATUS_SQL[filters.status]);

  return query<CreditNoteExportRow>(
    `SELECT cn.cn_no,
            TO_CHAR(cn.cn_date, 'YYYY-MM-DD') AS cn_date,
            cn.vendor_name, cn.site,
            cn.base_amount::text, cn.cgst_pct::text, cn.sgst_pct::text, cn.igst_pct::text,
            cn.total_amount::text,
            a.allocated::text AS allocated,
            cn.remarks,
            TO_CHAR(cn.created_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS created_at
       FROM credit_notes cn
       CROSS JOIN LATERAL (
         SELECT COALESCE(SUM(allocated_amount), 0) AS allocated
           FROM credit_note_allocations
          WHERE credit_note_id = cn.id
       ) a
      WHERE ${where.join(' AND ')}
      ORDER BY cn.cn_date DESC, cn.created_at DESC`,
    params
  );
}
