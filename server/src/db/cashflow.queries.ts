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

/** One month's movement in or out of a running balance. */
export interface MovementRow {
  month: string;
  kind: string;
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
}

function buildSource({ site, category, vendor, allowedSites }: CashflowFilters): CashflowSource {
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
  };
}

// One row per settlement, by payment_month (matches Google Sheet Cashflow Summary).
// Combines both settlement paths that reduce a vendor's payable — actual
// payments (cash/cheque/NEFT/RTGS/IMPS/UPI/petty_cash all live in one
// `payments` table regardless of type, so no type filter is needed here)
// and credit note allocations, which settle part of an invoice without any
// money moving and previously fell out of this total entirely. A credit
// note has no payment_date of its own, so allocated_at (when HO applied
// the credit) stands in for it.
//
// Everything that isn't cheque, cash or petty cash is a bank transfer (NEFT,
// RTGS, IMPS, UPI), so 'online' is the catch-all. That guarantees the modes
// always add up to the cashflow total.
function settlementsSql({ whereClause, vendorJoin, groupExpr, labelExpr }: CashflowSource): string {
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
           TO_CHAR(cna.allocated_at, 'YYYY-MM') AS month,
           ${groupExpr} AS grp,
           ${labelExpr} AS raw_label,
           'credit_note' AS mode,
           cna.allocated_amount AS amount,
           cna.id AS id,
           NULL AS payment_type,
           cn.cn_no AS payment_ref,
           TO_CHAR(cna.allocated_at, 'YYYY-MM-DD') AS paid_on,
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

/** Site conditions shared by the balance queries, whose tables carry `site` directly. */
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
 * Every credit note by its own date ('received') and every allocation by the
 * date it was applied ('allocated'). Received − allocated = unallocated credit.
 * Scoped on the credit note's site, so balances agree with the Credit Notes page.
 */
export function getCreditNoteMovements(filters: CashflowFilters): Promise<MovementRow[]> {
  const { sql, params } = siteScope(filters, 'cn.site');
  let where = `cn.deleted_at IS NULL${sql}`;
  if (filters.vendor) {
    params.push(filters.vendor);
    where += ` AND LOWER(TRIM(cn.vendor_name)) = LOWER(TRIM($${params.length}))`;
  }
  return query<MovementRow>(
    `SELECT TO_CHAR(cn.cn_date, 'YYYY-MM') AS month, 'received' AS kind, SUM(cn.total_amount) AS total
       FROM credit_notes cn
      WHERE ${where}
      GROUP BY 1
     UNION ALL
     SELECT TO_CHAR(a.allocated_at, 'YYYY-MM') AS month, 'allocated' AS kind, SUM(a.allocated_amount) AS total
       FROM credit_note_allocations a
       JOIN credit_notes cn ON cn.id = a.credit_note_id
      WHERE ${where}
      GROUP BY 1
     ORDER BY 1, 2`,
    params
  );
}

/**
 * Petty cash given to sites ('received') and spent from it, split into bills
 * paid ('bills') and everything else ('other'). Received − bills − other = the
 * same balance the Petty Cash page shows.
 */
export function getPettyCashMovements(filters: CashflowFilters): Promise<MovementRow[]> {
  const { sql, params } = siteScope(filters, 'site');
  return query<MovementRow>(
    `SELECT TO_CHAR(given_on, 'YYYY-MM') AS month, 'received' AS kind, SUM(amount) AS total
       FROM petty_cash_disbursements
      WHERE deleted_at IS NULL${sql}
      GROUP BY 1
     UNION ALL
     SELECT TO_CHAR(spent_on, 'YYYY-MM') AS month,
            CASE WHEN invoice_id IS NOT NULL THEN 'bills' ELSE 'other' END AS kind,
            SUM(amount) AS total
       FROM petty_cash_expenses
      WHERE deleted_at IS NULL${sql}
      GROUP BY 1, 2
     ORDER BY 1, 2`,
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
