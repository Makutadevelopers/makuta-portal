import { useMemo, useState } from 'react';
import { CreditNote } from '../../types/creditNote';
import { formatDate } from '../../utils/formatters';
import {
  ALLOCATION_STATUS_LABEL,
  AllocationStatus,
  CreditNoteFilterState,
  NO_CREDIT_NOTE_FILTERS,
} from '../../utils/creditNoteFilters';

const FIELD = 'px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-200';

/** Search box, Filters popover and removable chips for the Credit Notes list. */
export default function CreditNoteFilters({
  creditNotes,
  filters,
  onChange,
}: {
  creditNotes: CreditNote[];
  filters: CreditNoteFilterState;
  onChange: (next: CreditNoteFilterState) => void;
}) {
  const [open, setOpen] = useState(false);
  const set = (patch: Partial<CreditNoteFilterState>) => onChange({ ...filters, ...patch });
  // Keeps the search box, which has its own visible control.
  const clearAll = () => onChange({ ...NO_CREDIT_NOTE_FILTERS, search: filters.search });

  // Only sites and vendors that have a credit note, archived projects included.
  const sites = useMemo(() => [...new Set(creditNotes.map((cn) => cn.site))].sort(), [creditNotes]);
  const vendors = useMemo(
    () => [...new Map(creditNotes.map((cn) => [cn.vendor_id, cn.vendor_name]))]
      .sort((a, b) => a[1].localeCompare(b[1])),
    [creditNotes]
  );

  const chips: { label: string; clear: Partial<CreditNoteFilterState> }[] = [];
  if (filters.site) chips.push({ label: `Site: ${filters.site}`, clear: { site: '' } });
  if (filters.vendorId) {
    const name = vendors.find(([id]) => id === filters.vendorId)?.[1] ?? 'selected';
    chips.push({ label: `Vendor: ${name}`, clear: { vendorId: '' } });
  }
  if (filters.status) chips.push({ label: ALLOCATION_STATUS_LABEL[filters.status], clear: { status: '' } });
  if (filters.dateMode === 'month' && filters.month) {
    chips.push({ label: `CN month: ${formatDate(`${filters.month}-01`).slice(3)}`, clear: { month: '' } });
  }
  if (filters.dateMode === 'range' && (filters.from || filters.to)) {
    chips.push({
      label: `CN date: ${filters.from ? formatDate(filters.from) : '…'} – ${filters.to ? formatDate(filters.to) : '…'}`,
      clear: { from: '', to: '' },
    });
  }

  return (
    <>
      <div className="flex items-center gap-3 flex-wrap">
        <input
          value={filters.search}
          onChange={(e) => set({ search: e.target.value })}
          placeholder="Search CN no, vendor, remarks..."
          className={`${FIELD} w-full sm:w-64`}
        />
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-sm transition-colors ${
              chips.length > 0 ? 'border-[#1a3c5e] text-[#1a3c5e] bg-[#1a3c5e]/5' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18M6 12h12M10 20h4" />
            </svg>
            Filters
            {chips.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[11px] font-semibold text-white bg-[#1a3c5e] rounded-full">
                {chips.length}
              </span>
            )}
          </button>
          {open && (
            <>
              <div className="fixed inset-0 z-40 bg-black/20 sm:bg-transparent" onClick={() => setOpen(false)} />
              <div className="fixed inset-x-2 bottom-2 z-50 w-auto max-h-[80vh] overflow-y-auto sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-11 sm:w-80 sm:max-h-none sm:overflow-visible bg-white border border-gray-200 rounded-xl shadow-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium text-gray-900">Filters</div>
                  {chips.length > 0 && (
                    <button onClick={clearAll} className="text-xs text-gray-500 hover:text-gray-700 hover:underline">Clear all</button>
                  )}
                </div>
                <label className="block">
                  <span className="text-xs text-gray-500">Site</span>
                  <select value={filters.site} onChange={(e) => set({ site: e.target.value })} className={`mt-1 w-full ${FIELD}`}>
                    <option value="">All Sites</option>
                    {sites.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-gray-500">Vendor</span>
                  <select value={filters.vendorId} onChange={(e) => set({ vendorId: e.target.value })} className={`mt-1 w-full ${FIELD}`}>
                    <option value="">All Vendors</option>
                    {vendors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs text-gray-500">Allocation</span>
                  <select
                    value={filters.status}
                    onChange={(e) => set({ status: e.target.value as AllocationStatus | '' })}
                    className={`mt-1 w-full ${FIELD}`}
                  >
                    <option value="">All</option>
                    {Object.entries(ALLOCATION_STATUS_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </label>
                <div>
                  <span className="text-xs text-gray-500">CN Date</span>
                  <div className="mt-1 flex items-center gap-1.5">
                    <select
                      value={filters.dateMode}
                      onChange={(e) => set({ dateMode: e.target.value as 'month' | 'range' })}
                      aria-label="CN date filter type"
                      className="px-2 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600"
                    >
                      <option value="month">Month</option>
                      <option value="range">Range</option>
                    </select>
                    {filters.dateMode === 'month' && (
                      <input type="month" value={filters.month} onChange={(e) => set({ month: e.target.value })}
                        aria-label="CN month" className={`flex-1 min-w-0 ${FIELD}`} />
                    )}
                  </div>
                  {filters.dateMode === 'range' && (
                    <div className="mt-1.5 flex items-center gap-1">
                      <input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })}
                        aria-label="CN date from" className={`flex-1 min-w-0 ${FIELD} !px-2`} />
                      <span className="text-xs text-gray-400">–</span>
                      <input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })}
                        aria-label="CN date to" className={`flex-1 min-w-0 ${FIELD} !px-2`} />
                    </div>
                  )}
                </div>
                <div className="pt-1 flex justify-end">
                  <button onClick={() => setOpen(false)} className="px-4 py-1.5 text-sm font-medium bg-[#1a3c5e] text-white rounded-lg hover:bg-[#15304d]">Done</button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap mt-3">
          {chips.map((c) => (
            <span key={c.label} className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 bg-gray-100 text-gray-700 text-xs rounded-full">
              {c.label}
              <button onClick={() => set(c.clear)} title="Remove filter" aria-label={`Remove filter ${c.label}`}
                className="w-4 h-4 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-300">✕</button>
            </span>
          ))}
          <button onClick={clearAll} className="text-xs text-gray-500 hover:text-gray-700 hover:underline ml-1">Clear all</button>
        </div>
      )}
    </>
  );
}
