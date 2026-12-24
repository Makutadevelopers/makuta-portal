// cashflow.queries.ts
// SQL for the Cashflow (Payments) view: the monthly totals and the list of
// payments behind any one total. Both read the same `settlements` source, so a
// list always adds up to the figure it was opened from.

import { query } from './query';

export const SETTLEMENT_MODES = ['online', 'cheque', 'cash', 'petty_cash', 'credit_note'] as const;
export type SettlementMode = (typeof SETTLEMENT_MODES)[number];

export interface CashflowFilters {
  site: string;      // 'All' = every site
  category: string;  // 'All' = every category
  vendor: string;    // '' = every vendor
  /** Sites the caller is restricted to; undefined = unrestricted. */
  allowedSites?: string[];
  /**
   * Month an applied credit note counts in: the note's own date, or the day it
   * was applied to the invoice.
   */
  creditNotesBy: 'note_date' | 'allocated_date';
}

export interface PivotRow {
  month: string;
  purpose: string;
  total: number;
}

export interface ModeRow {
  month: string;
  mode: SettlementMode;
  total: number;
}

export interface MonthAmountRow {
  month: string;
  total: number;
}

export interface PaymentListFilters {
  /** Inclusive YYYY-MM range. */
  from: string;
  to: string;
  mode?: SettlementMode;
  /** A row of the cashflow table: a category, or a vendor when a category is picked. */
  group?: string;
}

export interface CashflowPaymentRow {
  id: string;
  mode: SettlementMode;
  payment_type: string | null;
  payment_ref: string | null;
  paid_on: string;
  amount: string;
  invoice_id: string;
  invoice_no: string | null;
  vendor_id: string | null;
  vendor_name: string;
  site: string;
  purpose: string;
  petty_cash_expense_id: string | null;
  petty_cash_site: string | null;
}

interface CashflowSource {
  params: (string | string[])[];
  whereClause: string;
  vendorJoin: string;
  groupExpr: string;
  labelExpr: string;
  byVendor: boolean;
  creditNoteDate: 'cn.cn_date' | 'cna.allocated_at';
}

function buildSource({ site, category, vendor, allowedSites, creditNotesBy }: CashflowFilters): CashflowSource {
  const conditions: string[] = [];
  const params: (string | string[])[] = [];

  if (site !== 'All') {
    params.push(site);
    conditions.push(`i.site = $${params.length}`);
  }
  if (category !== 'All') {
    params.push(category);
    conditions.push(`i.purpose = $${params.length}`);
  }
  if (vendor) {
    // Case-insensitive so a vendor picked from the dropdown matches its
    // invoices regardless of stored casing variants.
    params.push(vendor);
    conditions.push(`LOWER(TRIM(i.vendor_name)) = LOWER(TRIM($${params.length}))`);
  }
  if (allowedSites) {
    params.push(allowedSites);
    conditions.push(`i.site = ANY($${params.length}::text[])`);
  }
  // Always exclude soft-deleted invoices
  conditions.push('i.deleted_at IS NULL');

  // Drill into vendors when a category is picked; otherwise group by category.
  // When vendor is picked alone, keep category grouping so the user sees the
  // vendor's spend broken down by category.
  //
  // For the vendor breakdown, group on the CANONICAL identity rather than the
  // raw vendor_name text: prefer the linked Vendor Master name, fall back to
  // the denormalised text, and collapse case/whitespace variants. This mirrors
  // Vendor Master's aggregation so one vendor never splits into two rows over
  // a casing difference (e.g. "ROBO SILICON..." vs "Robo Silicon..."). The
  // displayed label picks a representative canonical name via MAX().
  const byVendor = category !== 'All';
  return {
    params,
    whereClause: `WHERE ${conditions.join(' AND ')}`,
    vendorJoin: byVendor ? 'LEFT JOIN vendors v ON v.id = i.vendor_id' : '',
    groupExpr: byVendor ? 'LOWER(TRIM(COALESCE(v.name, i.vendor_name)))' : 'i.purpose',
    labelExpr: byVendor ? 'COALESCE(v.name, i.vendor_name)' : 'i.purpose',
    byVendor,
    creditNoteDate: creditNotesBy === 'note_date' ? 'cn.cn_date' : 'cna.allocated_at',
  };
}

// One row per settlement, by payment_month (matches Google Sheet Cashflow Summary).
// Combines both settlement paths that reduce a vendor's payable — actual
// payments (cash/cheque/NEFT/RTGS/IMPS/UPI/petty_cash all live in one
// `payments` table regardless of type, so no type filter is needed here)
// and credit note allocations, which settle part of an invoice without any
// money moving and previously fell out of this total entirely. With
// creditNotesBy = 'note_date' an allocation counts in the month of its credit
// note's own date, so the allocated and unallocated parts of a credit note stay
// in one month.
//
// Everything that isn't cheque, cash or petty cash is a bank transfer (NEFT,
// RTGS, IMPS, UPI), so 'online' is the catch-all. That guarantees the modes
// always add up to the cashflow total.
function settlementsSql({ whereClause, vendorJoin, groupExpr, labelExpr, creditNoteDate }: CashflowSource): string {
  const invoiceColumns = `
           i.id AS invoice_id,
           i.invoice_no,
           i.vendor_id,
           i.vendor_name,
           i.site,
           i.purpose`;
  return `
         SELECT
           TO_CHAR(COALESCE(p.payment_month, p.payment_date), 'YYYY-MM') AS month,
           ${groupExpr} AS grp,
           ${labelExpr} AS raw_label,
           CASE LOWER(TRIM(p.payment_type))
             WHEN 'cheque' THEN 'cheque'
             WHEN 'cash' THEN 'cash'
             WHEN 'petty_cash' THEN 'petty_cash'
             ELSE 'online'
           END AS mode,
           p.amount AS amount,
           p.id AS id,
           p.payment_type AS payment_type,
           p.payment_ref AS payment_ref,
           TO_CHAR(p.payment_date, 'YYYY-MM-DD') AS paid_on,
           ${invoiceColumns}
         FROM payments p
         JOIN invoices i ON i.id = p.invoice_id
         ${vendorJoin}
         ${whereClause}
         UNION ALL
         SELECT
           TO_CHAR(${creditNoteDate}, 'YYYY-MM') AS month,
           ${groupExpr} AS grp,
           ${labelExpr} AS raw_label,
           'credit_note' AS mode,
           cna.allocated_amount AS amount,
           cna.id AS id,
           NULL AS payment_type,
           cn.cn_no AS payment_ref,
           TO_CHAR(${creditNoteDate}, 'YYYY-MM-DD') AS paid_on,
           ${invoiceColumns}
         FROM credit_note_allocations cna
         JOIN credit_notes cn ON cn.id = cna.credit_note_id
         JOIN invoices i ON i.id = cna.invoice_id
         ${vendorJoin}
         ${whereClause}`;
}

/** Invoiced amounts by accounting month. */
export function getExpenditureTotals(filters: CashflowFilters): Promise<PivotRow[]> {
  const src = buildSource(filters);
  return query<PivotRow>(
    `SELECT
       TO_CHAR(i.month, 'YYYY-MM') AS month,
       ${src.byVendor ? `MAX(${src.labelExpr})` : src.labelExpr} AS purpose,
       SUM(i.invoice_amount) AS total
     FROM invoices i
     ${src.vendorJoin}
     ${src.whereClause}
     GROUP BY TO_CHAR(i.month, 'YYYY-MM'), ${src.groupExpr}
     ORDER BY month, purpose`,
    src.params
  );
}

/** Payments by payment month, per category (or per vendor when a category is picked). */
export function getCashflowTotals(filters: CashflowFilters): Promise<PivotRow[]> {
  const src = buildSource(filters);
  return query<PivotRow>(
    `SELECT month, ${src.byVendor ? 'MAX(raw_label)' : 'grp'} AS purpose, SUM(amount) AS total
     FROM (${settlementsSql(src)}) combined
     GROUP BY month, grp
     ORDER BY month, purpose`,
    src.params
  );
}

/** The same payments split by how they were settled. */
export function getCashflowModeTotals(filters: CashflowFilters): Promise<ModeRow[]> {
  const src = buildSource(filters);
  return query<ModeRow>(
    `SELECT month, mode, SUM(amount) AS total
     FROM (${settlementsSql(src)}) combined
     GROUP BY month, mode
     ORDER BY month, mode`,
    src.params
  );
}

/** Site conditions shared by the queries below, whose tables carry `site` directly. */
function siteScope({ site, allowedSites }: CashflowFilters, column: string): { sql: string; params: (string | string[])[] } {
  const params: (string | string[])[] = [];
  let sql = '';
  if (site !== 'All') {
    params.push(site);
    sql += ` AND ${column} = $${params.length}`;
  }
  if (allowedSites) {
    params.push(allowedSites);
    sql += ` AND ${column} = ANY($${params.length}::text[])`;
  }
  return { sql, params };
}

/**
 * What is still unallocated on each month's credit notes, by credit note date.
 * Allocations are in the settlements above under that same date, so the two add
 * up to the full value of the credit notes.
 */
export function getUnallocatedCreditNotes(filters: CashflowFilters): Promise<MonthAmountRow[]> {
  const { sql, params } = siteScope(filters, 'cn.site');
  let where = `cn.deleted_at IS NULL${sql}`;
  if (filters.vendor) {
    params.push(filters.vendor);
    where += ` AND LOWER(TRIM(cn.vendor_name)) = LOWER(TRIM($${params.length}))`;
  }
  return query<MonthAmountRow>(
    `SELECT TO_CHAR(cn.cn_date, 'YYYY-MM') AS month,
            SUM(cn.total_amount - COALESCE(a.allocated, 0)) AS total
       FROM credit_notes cn
       LEFT JOIN (
         SELECT credit_note_id, SUM(allocated_amount) AS allocated
           FROM credit_note_allocations
          GROUP BY credit_note_id
       ) a ON a.credit_note_id = cn.id
      WHERE ${where}
      GROUP BY 1
      ORDER BY 1`,
    params
  );
}

/** Petty cash handed to sites, by the date it was given. */
export function getPettyCashReceived(filters: CashflowFilters): Promise<MonthAmountRow[]> {
  const { sql, params } = siteScope(filters, 'site');
  return query<MonthAmountRow>(
    `SELECT TO_CHAR(given_on, 'YYYY-MM') AS month, SUM(amount) AS total
       FROM petty_cash_disbursements
      WHERE deleted_at IS NULL${sql}
      GROUP BY 1
      ORDER BY 1`,
    params
  );
}

/** The individual payments behind one cashflow figure, newest first. */
export function listCashflowPayments(
  filters: CashflowFilters,
  { from, to, mode, group }: PaymentListFilters
): Promise<CashflowPaymentRow[]> {
  const src = buildSource(filters);
  const params = [...src.params, from, to];
  const conditions = [`s.month BETWEEN $${params.length - 1} AND $${params.length}`];
  if (mode) {
    params.push(mode);
    conditions.push(`s.mode = $${params.length}`);
  }
  if (group !== undefined) {
    params.push(group);
    conditions.push(src.byVendor ? `s.grp = LOWER(TRIM($${params.length}))` : `s.grp = $${params.length}`);
  }
  return query<CashflowPaymentRow>(
    `SELECT s.id, s.mode, s.payment_type, s.payment_ref, s.paid_on, s.amount::TEXT AS amount,
            s.invoice_id, s.invoice_no, s.vendor_id, s.vendor_name, s.site, s.purpose,
            pc.id AS petty_cash_expense_id, pc.site AS petty_cash_site
     FROM (${settlementsSql(src)}) s
     LEFT JOIN LATERAL (
       SELECT e.id, e.site
         FROM petty_cash_expenses e
        WHERE s.mode = 'petty_cash' AND e.payment_id = s.id AND e.deleted_at IS NULL
        LIMIT 1
     ) pc ON TRUE
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.paid_on DESC, s.vendor_name, s.id`,
    params
  );
}
