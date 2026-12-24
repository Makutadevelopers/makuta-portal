export interface CashflowRow {
  month: string;
  purpose: string;
  total_invoiced: number;
  total_paid: number;
  invoice_count: number;
}

export type SettlementMode = 'online' | 'cheque' | 'cash' | 'petty_cash' | 'credit_note';

/** One month's movement in or out of a running balance. */
export interface CashflowMovement {
  month: string;
  kind: string;
  total: number;
}

/** Which cashflow figure to list the payments for. */
export interface CashflowDrill {
  /** Inclusive YYYY-MM range. */
  from: string;
  to: string;
  mode?: SettlementMode;
  /** A row of the cashflow table: a category, or a vendor when a category is picked. */
  group?: string;
}

/** Page filters that also apply to the drilled-down list. */
export interface CashflowFilters {
  site: string;
  category: string;
  vendor?: string;
}

/** One payment (or applied credit note) behind a cashflow figure. */
export interface CashflowPayment {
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
