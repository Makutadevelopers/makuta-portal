import { CreditNote } from '../types/creditNote';

export type AllocationStatus = 'none' | 'partial' | 'full';

export const ALLOCATION_STATUS_LABEL: Record<AllocationStatus, string> = {
  none: 'Not allocated',
  partial: 'Partly allocated',
  full: 'Fully allocated',
};

export interface CreditNoteFilterState {
  search: string;
  site: string;
  vendorId: string;
  status: AllocationStatus | '';
  dateMode: 'month' | 'range';
  /** YYYY-MM */
  month: string;
  /** YYYY-MM-DD, inclusive */
  from: string;
  to: string;
}

export const NO_CREDIT_NOTE_FILTERS: CreditNoteFilterState = {
  search: '',
  site: '',
  vendorId: '',
  status: '',
  dateMode: 'month',
  month: '',
  from: '',
  to: '',
};

function allocationStatus(cn: CreditNote): AllocationStatus {
  const left = Number(cn.unallocated_balance);
  if (Number(cn.total_amount) - left < 0.005) return 'none';
  return left < 0.005 ? 'full' : 'partial';
}

/** Mirrored by listCreditNotesForExport on the server, so the export matches the list. */
export function filterCreditNotes(creditNotes: CreditNote[], f: CreditNoteFilterState): CreditNote[] {
  const search = f.search.trim().toLowerCase();
  return creditNotes.filter((cn) => {
    const day = cn.cn_date.slice(0, 10);
    if (f.site && cn.site !== f.site) return false;
    if (f.vendorId && cn.vendor_id !== f.vendorId) return false;
    if (f.status && allocationStatus(cn) !== f.status) return false;
    if (f.dateMode === 'month') {
      if (f.month && !day.startsWith(f.month)) return false;
    } else {
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    return !search || [cn.cn_no, cn.vendor_name, cn.remarks ?? ''].some((v) => v.toLowerCase().includes(search));
  });
}

/** The active filters as query parameters for the export. */
export function creditNoteFilterParams(f: CreditNoteFilterState): URLSearchParams {
  const values: Record<string, string> = {
    search: f.search.trim(),
    site: f.site,
    vendor_id: f.vendorId,
    status: f.status,
    ...(f.dateMode === 'month' ? { month: f.month } : { from: f.from, to: f.to }),
  };
  return new URLSearchParams(Object.entries(values).filter(([, v]) => v));
}
