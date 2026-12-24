import { useState, useEffect, useMemo, useCallback } from 'react';
import { useSites } from '../../hooks/useSites';
import { apiFetch } from '../../api/client';
import { useVendors } from '../../hooks/useVendors';
import { useAuth } from '../../hooks/useAuth';
import { formatINR } from '../../utils/formatters';
import { cashflowExtras } from '../../utils/cashflow';
import AppShell from '../../components/layout/AppShell';
import CashflowModeSplit, { type CashflowModeRow } from '../../components/shared/CashflowModeSplit';
import CashflowAmount from '../../components/shared/CashflowAmount';
import CashflowPaymentsModal from '../../components/shared/CashflowPaymentsModal';
import { useCashflowView } from '../../hooks/useCashflowView';
import { CashflowDrill, MonthAmount } from '../../types/cashflow';
import { useStickyHeaderHeight } from '../../hooks/useStickyHeaderHeight';
import { useReloadOnFocus } from '../../hooks/useReloadOnFocus';

interface PivotRow {
  month: string;
  purpose: string;
  total: number;
}

interface CashflowResponse {
  expenditure: PivotRow[];
  cashflow: PivotRow[];
  cashflowByMode?: CashflowModeRow[];
  creditNotesUnallocated?: MonthAmount[] | null;
  pettyCashReceived?: MonthAmount[] | null;
}

export default function MgmtCashflow() {
  // Projects come from the DB-backed Project Master (HO manages them at
  // /projects). useSites falls back to the static seed list while the request
  // is in flight, so this dropdown is never empty.
  const { names: SITES } = useSites();
  const { user } = useAuth();
  // Project managers only see their assigned sites in the picker; other roles
  // see all. The server scopes the data to the PM's sites regardless.
  const visibleSites = user?.role === 'project_manager' && user.sites?.length ? user.sites : SITES;
  const [data, setData] = useState<CashflowResponse>({ expenditure: [], cashflow: [] });
  const [allCategories, setAllCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { vendors } = useVendors();

  const { saved, saveView } = useCashflowView();
  const [activeTab, setActiveTab] = useState<'expenditure' | 'cashflow'>(saved?.tab ?? 'expenditure');
  const [fSite, setFSite] = useState(saved?.site ?? 'All');
  const [fCategory, setFCategory] = useState(saved?.category ?? 'All');
  // The cashflow figure whose payments are being listed, if any.
  const [drill, setDrill] = useState<CashflowDrill | null>(saved?.drill ?? null);
  const [fVendor, setFVendor] = useState(saved?.vendor ?? '');
  const { ref: stickyHeaderRef } = useStickyHeaderHeight();

  const drillByVendor = fCategory !== 'All';

  useEffect(() => {
    apiFetch<CashflowResponse>('/cashflow').then(res => {
      const cats = new Set(res.expenditure.map(r => r.purpose));
      setAllCategories(Array.from(cats).sort());
    });
  }, []);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (fSite !== 'All') params.set('site', fSite);
    if (fCategory !== 'All') params.set('category', fCategory);
    if (fVendor) params.set('vendor', fVendor);
    const qs = params.toString();
    apiFetch<CashflowResponse>(`/cashflow${qs ? `?${qs}` : ''}`)
      .then(setData)
      .finally(() => setLoading(false));
  }, [fSite, fCategory, fVendor]);

  const closeDrill = useCallback(() => setDrill(null), []);

  // Silent refresh on focus so figures reflect edits made elsewhere (no spinner).
  useReloadOnFocus(() => {
    const params = new URLSearchParams();
    if (fSite !== 'All') params.set('site', fSite);
    if (fCategory !== 'All') params.set('category', fCategory);
    if (fVendor) params.set('vendor', fVendor);
    const qs = params.toString();
    apiFetch<CashflowResponse>(`/cashflow${qs ? `?${qs}` : ''}`).then(setData).catch(() => {});
  });

  const filteredRows = activeTab === 'expenditure' ? data.expenditure : data.cashflow;

  // Credit notes and petty cash that count in the total without an invoice.
  const extras = useMemo(() => (activeTab === 'cashflow' ? cashflowExtras(data) : []), [activeTab, data]);

  const months = useMemo(() => {
    const set = new Set(filteredRows.map(r => r.month));
    for (const e of extras) for (const m of e.byMonth.keys()) set.add(m);
    return Array.from(set).sort();
  }, [filteredRows, extras]);

  const pivot = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const r of filteredRows) {
      if (!map.has(r.purpose)) map.set(r.purpose, new Map());
      map.get(r.purpose)!.set(r.month, (map.get(r.purpose)!.get(r.month) ?? 0) + Number(r.total));
    }
    for (const e of extras) map.set(e.label, e.byMonth);
    return map;
  }, [filteredRows, extras]);

  function monthLabel(ym: string): string {
    const [y, m] = ym.split('-');
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${names[parseInt(m, 10) - 1]} ${y.slice(2)}`;
  }

  // Rows without an invoice go last, after the real categories.
  const extraLabels = extras.map(e => e.label);
  const cats = [...Array.from(pivot.keys()).filter(c => !extraLabels.includes(c)).sort(), ...extraLabels];
  const totals = months.map(m => cats.reduce((s, c) => s + (pivot.get(c)?.get(m) ?? 0), 0));
  const grandTotal = totals.reduce((s, v) => s + v, 0);
  const allMonths = { from: months[0], to: months[months.length - 1] };
  // Only the Cashflow tab is made of payments; Expenditure figures stay plain text.
  // The server sends the split, and allows listing payments, for the Audit login only.
  const drillInto = (target: CashflowDrill, value: number) =>
    activeTab === 'cashflow' && data.cashflowByMode && value > 0 ? () => setDrill(target) : undefined;
  const isEmpty = cats.length === 0 || grandTotal === 0;

  return (
    <AppShell>
      <div
        ref={stickyHeaderRef}
        className="sticky top-0 z-30 bg-gray-50 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-4 sm:-mt-6 pt-4 sm:pt-6 pb-2 mb-4"
      >
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <div className="text-lg font-medium text-gray-900">Cashflow & Expenditure</div>
            <div className="text-xs text-gray-500 mt-1">Monthly breakdown by accounting month</div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <select value={fSite} onChange={e => setFSite(e.target.value)} className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
              <option value="All">All Sites</option>
              {visibleSites.map(s => <option key={s}>{s}</option>)}
            </select>
            <select value={fCategory} onChange={e => setFCategory(e.target.value)} className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
              <option value="All">All Categories</option>
              {allCategories.map(c => <option key={c}>{c}</option>)}
            </select>
            <select value={fVendor} onChange={e => setFVendor(e.target.value)} className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
              <option value="">All Vendors</option>
              {vendors.map(v => <option key={v.id} value={v.name}>{v.name}</option>)}
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-gray-500 text-sm py-12 text-center">Loading...</div>
      ) : (
        <>
          <div className="flex items-center gap-1 mb-4">
            <button
              onClick={() => setActiveTab('expenditure')}
              className={`px-4 py-2 text-sm font-medium rounded-lg ${
                activeTab === 'expenditure'
                  ? 'bg-[#1a3c5e] text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              Expenditure
            </button>
            <button
              onClick={() => setActiveTab('cashflow')}
              className={`px-4 py-2 text-sm font-medium rounded-lg ${
                activeTab === 'cashflow'
                  ? 'bg-[#1a3c5e] text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              Cashflow (Payments)
            </button>
          </div>

          {activeTab === 'cashflow' && !isEmpty && data.cashflowByMode && (
            <CashflowModeSplit
              rows={data.cashflowByMode}
              extras={extras}
              months={months}
              monthLabel={monthLabel}
              onDrill={setDrill}
            />
          )}

          <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto max-h-[70vh] overflow-y-auto relative
            [&_th:first-child]:shadow-[2px_0_4px_-2px_rgba(0,0,0,0.1)] [&_td:first-child]:shadow-[2px_0_4px_-2px_rgba(0,0,0,0.1)]
            [&_th:last-child]:shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.1)] [&_td:last-child]:shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.1)]">
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50 sticky top-0 z-20">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium text-gray-500 sticky left-0 bg-gray-50 z-30">{drillByVendor ? 'Vendor' : 'Category'}</th>
                  {months.map(m => (
                    <th key={m} className="px-4 py-2.5 text-right font-medium text-gray-500 whitespace-nowrap">{monthLabel(m)}</th>
                  ))}
                  <th className="px-4 pl-6 py-2.5 text-right font-medium text-gray-900 sticky right-0 bg-gray-50 z-30 border-l border-gray-200">Total</th>
                </tr>
              </thead>
              <tbody>
                {isEmpty ? (
                  <tr>
                    <td colSpan={months.length + 2} className="px-4 py-10 text-center text-gray-400 text-sm">
                      {activeTab === 'cashflow' ? 'No payments recorded yet for selected filters.' : 'No data for selected filters.'}
                    </td>
                  </tr>
                ) : (
                  cats.map(c => {
                    const row = pivot.get(c)!;
                    const rowTotal = months.reduce((s, m) => s + (row.get(m) ?? 0), 0);
                    return (
                      <tr key={c} className="border-t border-gray-50 hover:bg-gray-50/50">
                        <td className="px-4 py-3 font-medium text-gray-900 sticky left-0 bg-white z-10 whitespace-nowrap">{c}</td>
                        {months.map(m => {
                          const v = row.get(m) ?? 0;
                          return <td key={m} className="px-4 py-3 text-right text-gray-700 whitespace-nowrap">{v !== 0 ? <CashflowAmount onClick={extraLabels.includes(c) ? undefined : drillInto({ from: m, to: m, group: c }, v)}>{formatINR(v)}</CashflowAmount> : '—'}</td>;
                        })}
                        <td className="px-4 pl-6 py-3 text-right font-semibold text-gray-900 whitespace-nowrap sticky right-0 bg-white z-10 border-l border-gray-100"><CashflowAmount onClick={extraLabels.includes(c) ? undefined : drillInto({ ...allMonths, group: c }, rowTotal)}>{formatINR(rowTotal)}</CashflowAmount></td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {!isEmpty && (
                <tfoot className="border-t-2 border-gray-200 bg-gray-50">
                  <tr>
                    <td className="px-4 py-2.5 font-medium text-gray-900 sticky left-0 bg-gray-50 z-10">Total</td>
                    {totals.map((t, i) => (
                      <td key={months[i]} className="px-4 py-2.5 text-right font-semibold text-gray-900 whitespace-nowrap"><CashflowAmount onClick={drillInto({ from: months[i], to: months[i] }, t)}>{formatINR(t)}</CashflowAmount></td>
                    ))}
                    <td className="px-4 pl-6 py-2.5 text-right font-bold text-gray-900 whitespace-nowrap sticky right-0 bg-gray-50 z-10 border-l border-gray-200"><CashflowAmount onClick={drillInto(allMonths, grandTotal)}>{formatINR(grandTotal)}</CashflowAmount></td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          <div className="mt-3 text-xs text-gray-400">
            {activeTab === 'expenditure' ? 'Invoice amounts' : 'Payments made'} · {fSite === 'All' ? 'All Sites' : fSite}
            {fCategory !== 'All' && ` · ${fCategory}`}
            {fVendor && ` · ${fVendor}`}
          </div>
        </>
      )}

      {drill && (
        <CashflowPaymentsModal
          drill={drill}
          filters={{ site: fSite, category: fCategory, vendor: fVendor }}
          extras={extras}
          monthLabel={monthLabel}
          onClose={closeDrill}
          onLeave={() => saveView({ tab: activeTab, site: fSite, category: fCategory, vendor: fVendor, drill })}
        />
      )}
    </AppShell>
  );
}
