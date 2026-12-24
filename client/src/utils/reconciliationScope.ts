import type { BankReconciliationRow, BankTxnAllocation } from '../api/reconciliation';

/** The part of a bank transaction that belongs to the selected project. */
export interface ReconciliationScope {
  allocations: BankTxnAllocation[];
  /** Project's share of the cheque amount. */
  txnAmount: number;
  allocatedTotal: number;
  /** True when the cheque also paid other projects, so amounts are a share. */
  isSplit: boolean;
}

/**
 * Narrow a transaction to one project ('All' = the whole transaction).
 *
 * A cheque that paid only this project keeps its full bank amount, so a real
 * mismatch still shows. For a cheque shared between projects, the share is what
 * was allocated to this project's invoices; any un-allocated balance can't be
 * attributed to one project. Balance and tally stay properties of the whole
 * cheque and are deliberately not recomputed here.
 */
export function scopeToSite(row: BankReconciliationRow, site: string): ReconciliationScope {
  const allocations = site === 'All' ? row.allocations : row.allocations.filter(a => a.site === site);
  if (allocations.length === row.allocations.length) {
    return { allocations, txnAmount: row.txn_amount, allocatedTotal: row.allocated_total, isSplit: false };
  }
  const paise = allocations.reduce((s, a) => s + Math.round(a.allocated_amount * 100), 0);
  const share = paise / 100;
  return { allocations, txnAmount: share, allocatedTotal: share, isSplit: true };
}
