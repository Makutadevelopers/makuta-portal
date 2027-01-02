import { Fragment, ReactNode, useEffect, useMemo, useState } from 'react';
import { useSites } from '../../hooks/useSites';
import AppShell from '../../components/layout/AppShell';
import ExportButton from '../../components/shared/ExportButton';
import BankSelect from '../../components/shared/BankSelect';
import { getBankReconciliation, verifyBankTxn, updateBankTxnDate, updateBankTxnRef, updateBankTxnBank, revertBankTxn, BankReconciliationRow, BankTxnAllocation } from '../../api/reconciliation';
import PaymentDraftsPanel from '../../components/shared/PaymentDraftsPanel';
import { formatINR, formatDate } from '../../utils/formatters';
import { scopeToSite, ReconciliationScope } from '../../utils/reconciliationScope';
import { useStickyHeaderHeight } from '../../hooks/useStickyHeaderHeight';
import { useAuth } from '../../hooks/useAuth';
import { hasAuditTools } from '../../utils/auditTools';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileCard, CardField } from '../../components/ui/MobileCard';

const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-05-12" → "May-2026" (the app's accounting-month label). */
function monthLabel(ym: string): string {
  const [y, mo] = ym.split('-');
  return `${MONTH_ABBR[parseInt(mo, 10) - 1] ?? mo}-${y}`;
}

/** A cheque can pay several vendors. Show the first + "+N" when it spans more. */
function vendorSummary(allocations: BankTxnAllocation[]): string {
  const names = [...new Set(allocations.map(a => a.vendor_name).filter(Boolean))];
  if (names.length === 0) return '—';
  if (names.length === 1) return names[0];
  return `${names[0]} +${names.length - 1}`;
}

type ScopedRow = BankReconciliationRow & { scope: ReconciliationScope };

export default function BankReconciliation() {
  // Projects come from the DB-backed Project Master (HO manages them at
  // /projects). useSites falls back to the static seed list while the request
  // is in flight, so this dropdown is never empty.
  const { names: SITES } = useSites();
  const [rows, setRows] = useState<BankReconciliationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [fType, setFType] = useState('All');
  const [fSite, setFSite] = useState('All');
  const [fMonth, setFMonth] = useState('All');
  const [fVerified, setFVerified] = useState('All');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [draftDate, setDraftDate] = useState('');
  const [dateError, setDateError] = useState<string | null>(null);
  // Inline cheque / reference edit — mirrors the date edit above.
  const [editingRefId, setEditingRefId] = useState<string | null>(null);
  const [draftRef, setDraftRef] = useState('');
  const [refError, setRefError] = useState<string | null>(null);
  // Inline bank edit — same pattern.
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [draftBank, setDraftBank] = useState('');
  const [bankError, setBankError] = useState<string | null>(null);
  // Whole-cheque reversal: the row awaiting confirmation + the typed reason.
  const [revertFor, setRevertFor] = useState<BankReconciliationRow | null>(null);
  const [revertReason, setRevertReason] = useState('');
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState<string | null>(null);
  const { user } = useAuth();
  const canEditDate = user?.role === 'ho';
  // Draft payments, bank edit and amounts that follow the project filter.
  const auditTools = hasAuditTools(user);
  const isMobile = useIsMobile();
  const { ref: stickyHeaderRef, height: stickyHeaderHeight } = useStickyHeaderHeight();

  // `silent` re-fetches in the background without flashing the page spinner /
  // blanking the table — used when the page regains focus.
  async function load(opts?: { silent?: boolean }) {
    if (!opts?.silent) setLoading(true);
    try {
      const data = await getBankReconciliation();
      setRows(data);
    } catch {
      if (!opts?.silent) setRows([]);
    }
    if (!opts?.silent) setLoading(false);
  }

  // Initial load, then keep the page fresh. Payment amounts are edited on other
  // screens; the backend updates bank_transactions immediately, but this page
  // only held its first snapshot — so a returning user saw stale cheque/balance
  // amounts until a manual browser reload. Re-fetch whenever the tab/window
  // regains focus so coming back from an edit shows current figures.
  useEffect(() => {
    load();
    const refresh = () => { if (document.visibilityState === 'visible') load({ silent: true }); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  // Save an edited cheque date. The backend updates every linked payment's
  // date too, so we re-fetch the list to refresh the derived "Paid Date" on
  // invoice rows elsewhere.
  async function saveDate(r: BankReconciliationRow) {
    setDateError(null);
    if (!draftDate || !/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) {
      setDateError('Enter a valid date');
      return;
    }
    const isoOld = (r.txn_date ?? '').slice(0, 10);
    if (draftDate === isoOld) {
      setEditingDateId(null);
      return;
    }
    setSavingId(r.id);
    setRows(prev => prev.map(x => x.id === r.id ? { ...x, txn_date: draftDate } : x));
    try {
      await updateBankTxnDate(r.id, draftDate);
      setEditingDateId(null);
      load({ silent: true });
    } catch (err) {
      setRows(prev => prev.map(x => x.id === r.id ? { ...x, txn_date: r.txn_date } : x));
      setDateError(err instanceof Error ? err.message : 'Save failed');
    }
    setSavingId(null);
  }

  // Save a corrected cheque / transaction reference. The backend rewrites
  // payment_ref on every linked payment, so re-fetch to keep the page in step.
  async function saveRef(r: BankReconciliationRow) {
    setRefError(null);
    const next = draftRef.trim();
    if (!next) { setRefError('Reference cannot be empty'); return; }
    if (next === r.txn_ref) { setEditingRefId(null); return; }
    setSavingId(r.id);
    try {
      await updateBankTxnRef(r.id, next);
      setEditingRefId(null);
      load({ silent: true });
    } catch (err) {
      setRefError(err instanceof Error ? err.message : 'Save failed');
    }
    setSavingId(null);
  }

  // Save a corrected bank. The backend rewrites the bank on every linked
  // payment, so re-fetch to keep the page in step.
  async function saveBank(r: BankReconciliationRow) {
    setBankError(null);
    if (!draftBank) { setBankError('Select a bank'); return; }
    if (draftBank === r.bank) { setEditingBankId(null); return; }
    setSavingId(r.id);
    try {
      const res = await updateBankTxnBank(r.id, draftBank);
      setRows(prev => prev.map(x => x.id === r.id ? { ...x, bank: res.bank } : x));
      setEditingBankId(null);
      load({ silent: true });
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Save failed');
    }
    setSavingId(null);
  }

  // Reverse an entire cheque — every payment under it is deleted and each
  // invoice recomputed. Destructive, so it goes through a reason prompt.
  async function confirmRevert() {
    if (!revertFor) return;
    const reason = revertReason.trim();
    if (reason.length < 3) { setRevertError('Give a reason (min 3 characters)'); return; }
    setReverting(true);
    setRevertError(null);
    try {
      await revertBankTxn(revertFor.id, reason);
      setRevertFor(null);
      setRevertReason('');
      load({ silent: true });
    } catch (err) {
      setRevertError(err instanceof Error ? err.message : 'Revert failed');
    }
    setReverting(false);
  }

  // Tick / un-tick a transaction as verified against the bank statement.
  // Optimistic: flip the row immediately, revert if the save fails.
  async function toggleVerified(r: BankReconciliationRow) {
    if (savingId) return;
    const next = !r.verified_at;
    setSavingId(r.id);
    setRows(prev => prev.map(x => x.id === r.id
      ? { ...x, verified_at: next ? new Date().toISOString() : null, verified_by_name: next ? (user?.name ?? null) : null }
      : x));
    try {
      const res = await verifyBankTxn(r.id, next);
      setRows(prev => prev.map(x => x.id === r.id ? { ...x, verified_at: res.verified_at, verified_by: res.verified_by } : x));
    } catch {
      setRows(prev => prev.map(x => x.id === r.id ? { ...x, verified_at: r.verified_at, verified_by_name: r.verified_by_name } : x));
    }
    setSavingId(null);
  }

  // Distinct transaction months (YYYY-MM), newest first — driven by the data.
  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      const ym = r.txn_date?.slice(0, 7);
      if (ym) set.add(ym);
    }
    return [...set].sort().reverse();
  }, [rows]);

  // `scope` is the selected project's part of each transaction. The row itself is
  // left whole because edit, verify and revert always act on the entire cheque.
  const filtered = useMemo(() => rows.map(r => ({ ...r, scope: scopeToSite(r, auditTools ? fSite : 'All') })).filter(r => {
    if (fType !== 'All' && r.txn_type !== fType) return false;
    if (fMonth !== 'All' && r.txn_date?.slice(0, 7) !== fMonth) return false;
    if (fVerified === 'Verified' && !r.verified_at) return false;
    if (fVerified === 'Pending' && r.verified_at) return false;
    // A transaction matches a site filter when any of its allocations
    // settles an invoice for that site (a cheque can span sites).
    if (fSite !== 'All' && !r.allocations.some(a => a.site === fSite)) return false;
    if (search) {
      const q = search.toLowerCase();
      const vendors = r.scope.allocations.map(a => a.vendor_name).join(' ');
      if (!`${r.txn_ref} ${r.bank ?? ''} ${vendors}`.toLowerCase().includes(q)) return false;
    }
    return true;
  }), [rows, search, fType, fSite, fMonth, fVerified, auditTools]);

  const totalTxn = filtered.reduce((s, r) => s + r.scope.txnAmount, 0);
  const totalAlloc = filtered.reduce((s, r) => s + r.scope.allocatedTotal, 0);
  const untally = filtered.filter(r => !r.tally_ok).length;
  const verifiedCount = filtered.filter(r => r.verified_at).length;

  // ---- Per-row rendering shared by the desktop table and the mobile cards ----
  // Enter edit mode for a row's cheque date (same state the table uses).
  function beginEditDate(r: BankReconciliationRow) {
    if (editingDateId === r.id) return;
    setEditingDateId(r.id);
    setDraftDate((r.txn_date ?? '').slice(0, 10));
    setDateError(null);
  }

  // The floating date-editor popover. Rendered inside a `relative` wrapper by
  // both layouts so its `absolute` positioning/logic stays exactly as before.
  function renderDateEditor(r: BankReconciliationRow): ReactNode {
    if (editingDateId !== r.id) return null;
    return (
      <div
        className="absolute z-40 left-2 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg p-2 w-max"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            autoFocus
            value={draftDate}
            disabled={savingId === r.id}
            onChange={e => setDraftDate(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); saveDate(r); }
              if (e.key === 'Escape') { setEditingDateId(null); setDateError(null); }
            }}
            className="px-2 py-1 border border-gray-300 rounded text-xs focus:outline-none focus:ring-2 focus:ring-blue-200"
          />
          <button
            onClick={() => saveDate(r)}
            disabled={savingId === r.id}
            className="px-3 py-1 text-xs rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {savingId === r.id ? '…' : 'Save'}
          </button>
          <button
            onClick={() => { setEditingDateId(null); setDateError(null); }}
            className="px-1.5 py-1 text-xs text-gray-500 hover:text-gray-700"
            title="Cancel"
          >
            ✕
          </button>
        </div>
        {dateError && (
          <div className="mt-1 text-[11px] text-red-600 max-w-[240px] whitespace-normal">{dateError}</div>
        )}
      </div>
    );
  }

  // Bank name with an Edit link (Audit login only) and its popover. The caller supplies
  // the `relative` wrapper, which must not clip overflow.
  function renderBank(r: BankReconciliationRow): ReactNode {
    if (!auditTools) return r.bank ?? '—';
    return (
      <>
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate" title={r.bank ?? undefined}>{r.bank ?? '—'}</span>
          <button
            type="button"
            onClick={e => { e.stopPropagation(); setEditingBankId(r.id); setDraftBank(r.bank ?? ''); setBankError(null); }}
            className="flex-shrink-0 text-xs text-blue-600 hover:underline"
            title="Change the bank. Linked payments will follow"
          >
            Edit
          </button>
        </span>
        {editingBankId === r.id && (
          <div
            // Keeps the whole popover visible on the last rows of the scrolling
            // table, and again when an error message makes it taller.
            ref={el => { el?.scrollIntoView({ block: 'nearest' }); }}
            className="absolute right-0 sm:right-auto sm:left-2 top-full z-40 mt-1 w-56 whitespace-normal rounded-lg border border-gray-200 bg-white p-2 text-left shadow-lg"
            onClick={e => e.stopPropagation()}
            onKeyDown={e => { if (e.key === 'Escape') setEditingBankId(null); }}
          >
            <BankSelect
              value={draftBank}
              onChange={setDraftBank}
              className="w-full rounded-md border border-gray-200 bg-white px-2 py-1 text-sm"
            />
            {r.allocation_count > 1 && (
              <div className="mt-1 text-[11px] text-gray-500">Changes the bank on all {r.allocation_count} invoices paid by this transaction.</div>
            )}
            {bankError && <div className="mt-1 text-[11px] text-red-600">{bankError}</div>}
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingBankId(null)} className="text-xs text-gray-500">Cancel</button>
              <button
                type="button"
                onClick={() => saveBank(r)}
                disabled={savingId === r.id}
                className="rounded bg-[#1a3c5e] px-2 py-1 text-xs text-white disabled:opacity-50"
              >
                {savingId === r.id ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Cheque amount, or the selected project's share with the real bank amount
  // underneath, which is what the bank statement shows.
  function renderTxnAmount(r: ScopedRow): ReactNode {
    return (
      <>
        {formatINR(r.scope.txnAmount)}
        {r.scope.isSplit && (
          <div className="text-[11px] font-normal text-gray-400">of {formatINR(r.txn_amount)}</div>
        )}
      </>
    );
  }

  // The Tallied / Mismatch pill.
  function renderTallyBadge(r: BankReconciliationRow): ReactNode {
    return r.tally_ok ? (
      <span className="inline-flex items-center px-2 py-0.5 text-[11px] rounded-full bg-green-50 text-green-700">Tallied</span>
    ) : (
      <span className="inline-flex items-center px-2 py-0.5 text-[11px] rounded-full bg-amber-50 text-amber-700">Mismatch</span>
    );
  }

  // The verified checkbox — shares toggleVerified() with the table.
  function renderVerifiedCheckbox(r: BankReconciliationRow): ReactNode {
    return (
      <label
        className="inline-flex items-center justify-center cursor-pointer"
        title={r.verified_at
          ? `Verified${r.verified_by_name ? ` by ${r.verified_by_name}` : ''} on ${formatDate(r.verified_at)}`
          : 'Tick once checked against the bank statement'}
        onClick={e => e.stopPropagation()}
      >
        <input
          type="checkbox"
          checked={!!r.verified_at}
          disabled={savingId === r.id}
          onChange={() => toggleVerified(r)}
          className="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-200 cursor-pointer disabled:opacity-50"
        />
      </label>
    );
  }

  // The expanded per-invoice allocations block (identical for table + card).
  function renderAllocations(r: ScopedRow): ReactNode {
    return (
      <>
        <div className="text-xs font-medium text-gray-500 mb-2">Invoices paid by this transaction</div>
        {r.allocations.length === 0 ? (
          <div className="text-xs text-gray-400">No linked invoices.</div>
        ) : (
          <table className="w-full text-xs bg-white rounded-lg border border-gray-100">
            <thead className="text-gray-500">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Invoice No</th>
                <th className="text-left px-3 py-2 font-medium">Vendor</th>
                <th className="text-left px-3 py-2 font-medium">Site</th>
                <th className="text-right px-3 py-2 font-medium">Invoice Amount</th>
                <th className="text-right px-3 py-2 font-medium">Allocated</th>
                <th className="text-center px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {/* A cheque can span sites, so the transaction row stays visible
                  when any one allocation matches the project filter — but the
                  breakdown underneath should only show that project's own
                  invoices, not every site the cheque happened to touch. */}
              {r.scope.allocations.filter(a => fSite === 'All' || a.site === fSite).map(a => (
                <tr key={a.payment_id} className="border-t border-gray-50">
                  <td className="px-3 py-2 font-medium text-gray-900">{a.invoice_no}</td>
                  <td className="px-3 py-2 text-gray-700">{a.vendor_name}</td>
                  <td className="px-3 py-2 text-gray-600">{a.site}</td>
                  <td className="px-3 py-2 text-right text-gray-700">{formatINR(a.invoice_amount)}</td>
                  <td className="px-3 py-2 text-right font-medium text-gray-900">
                    {formatINR(a.allocated_amount)}
                    {a.gst_added_amount > 0 && (
                      <div className="text-[10px] font-normal text-green-600">incl. {formatINR(a.gst_added_amount)} GST added</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className={`inline-flex px-2 py-0.5 text-[10px] rounded-full ${
                      a.payment_status === 'Paid' ? 'bg-green-50 text-green-700' :
                      a.payment_status === 'Partial' ? 'bg-amber-50 text-amber-700' :
                      'bg-gray-50 text-gray-600'
                    }`}>{a.payment_status}</span>
                  </td>
                </tr>
              ))}
              {r.scope.isSplit && (
                <>
                  <tr className="border-t-2 border-gray-200 bg-gray-50/60">
                    <td colSpan={4} className="px-3 py-2 text-right font-medium text-gray-700">{fSite} Total</td>
                    <td className="px-3 py-2 text-right font-medium text-gray-900">{formatINR(r.scope.allocatedTotal)}</td>
                    <td></td>
                  </tr>
                  <tr className="bg-gray-50/60">
                    <td colSpan={4} className="px-3 py-2 text-right text-gray-500">Other Projects</td>
                    <td className="px-3 py-2 text-right font-medium text-gray-900">{formatINR(r.allocated_total - r.scope.allocatedTotal)}</td>
                    <td></td>
                  </tr>
                </>
              )}
              <tr className={`bg-gray-50/60 ${r.scope.isSplit ? '' : 'border-t-2 border-gray-200'}`}>
                <td colSpan={4} className="px-3 py-2 text-right text-gray-500">{r.scope.isSplit ? 'Full ' : ''}Cheque / Txn Amount</td>
                <td className="px-3 py-2 text-right font-medium text-gray-900">{formatINR(r.txn_amount)}</td>
                <td></td>
              </tr>
              <tr className="bg-gray-50/60">
                <td colSpan={4} className="px-3 py-2 text-right text-gray-500">Allocated Total{r.scope.isSplit ? ' (all projects)' : ''}</td>
                <td className="px-3 py-2 text-right font-medium text-gray-900">{formatINR(r.allocated_total)}</td>
                <td></td>
              </tr>
              <tr className="bg-gray-50/60">
                <td colSpan={4} className="px-3 py-2 text-right text-gray-500">Balance (un-allocated)</td>
                <td className={`px-3 py-2 text-right font-medium ${r.tally_ok ? 'text-green-700' : 'text-amber-700'}`}>{formatINR(r.balance)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
        )}
        {r.remarks && (
          <div className="mt-3 text-xs text-gray-500"><span className="font-medium">Remarks:</span> {r.remarks}</div>
        )}
      </>
    );
  }

  return (
    <AppShell>
      <div
        ref={stickyHeaderRef}
        className="sticky top-0 z-30 bg-gray-50 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-4 sm:-mt-6 pt-4 sm:pt-6 pb-1 mb-4"
      >
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <div className="text-lg font-medium text-gray-900">Bank Reconciliation</div>
          <div className="text-xs text-gray-500">Cheque &amp; transaction allocations across invoices</div>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton
            buildPath={(format) => {
              const v = fVerified === 'Verified' ? 'verified' : fVerified === 'Pending' ? 'unverified' : 'All';
              return `/export/bank-transactions?format=${format}&verified=${v}`;
            }}
            filenameBase="bank-transactions"
            noun="transaction"
          />
          <button
            type="button"
            onClick={() => load({ silent: true })}
            className="px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white text-gray-600 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-200"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3 mb-0 flex-wrap">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search cheque no, txn id, bank, vendor..."
          className="px-3 py-2 border border-gray-200 rounded-lg text-sm w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-blue-200" />
        <select value={fType} onChange={e => setFType(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
          <option value="All">All Types</option>
          <option>Cheque</option><option>NEFT</option><option>RTGS</option><option>UPI</option><option>Cash</option>
        </select>
        <select value={fSite} onChange={e => setFSite(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
          <option value="All">All Sites</option>
          {SITES.map(s => <option key={s}>{s}</option>)}
        </select>
        <select value={fMonth} onChange={e => setFMonth(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
          <option value="All">All Months</option>
          {monthOptions.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <select value={fVerified} onChange={e => setFVerified(e.target.value)}
          className="px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white text-gray-600">
          <option value="All">All</option>
          <option value="Verified">Verified</option>
          <option value="Pending">Pending check</option>
        </select>
        <span className="text-xs text-gray-400 ml-auto">{filtered.length} records</span>
      </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 mb-5">
        <Kpi label="Transactions" value={String(filtered.length)} />
        <Kpi label="Total cheque / txn amount" value={formatINR(totalTxn)} />
        <Kpi label="Total allocated" value={formatINR(totalAlloc)} />
        <Kpi label="Un-tallied" value={String(untally)} tone={untally > 0 ? 'warn' : 'ok'} />
        <Kpi label="Verified vs statement" value={`${verifiedCount} / ${filtered.length}`} tone={filtered.length > 0 && verifiedCount === filtered.length ? 'ok' : 'neutral'} />
      </div>

      {auditTools && <PaymentDraftsPanel site={fSite} onSubmitted={() => load({ silent: true })} />}

      {/* Mobile: card list. Desktop: the wide table below. */}
      {isMobile ? (
        <div className="space-y-2">
          {loading ? (
            <div className="px-4 py-10 text-center text-sm text-gray-400">Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-gray-400">No transactions yet</div>
          ) : filtered.map(r => {
            const isOpen = expanded === r.id;
            return (
              <MobileCard
                key={r.id}
                selected={isOpen}
                accentClass={!r.tally_ok ? 'border-l-4 border-amber-400' : undefined}
                header={
                  <>
                    <button
                      type="button"
                      className="min-w-0 text-left"
                      onClick={() => setExpanded(isOpen ? null : r.id)}
                    >
                      <div className="font-medium text-gray-900 truncate">{r.txn_ref}</div>
                      <div className="text-xs text-gray-500 truncate">{vendorSummary(r.scope.allocations)}</div>
                    </button>
                    <div className="font-medium text-gray-900 text-right flex-shrink-0">{renderTxnAmount(r)}</div>
                  </>
                }
              >
                <div className="relative">
                  <CardField
                    label="Transaction Date"
                    value={
                      <span
                        className={canEditDate ? 'cursor-pointer hover:underline decoration-dotted underline-offset-2' : undefined}
                        onClick={canEditDate ? (e => { e.stopPropagation(); beginEditDate(r); }) : undefined}
                      >
                        {formatDate(r.txn_date)}
                      </span>
                    }
                  />
                  {renderDateEditor(r)}
                </div>
                <CardField label="Payment Type" value={r.txn_type} />
                <div className="relative">
                  <CardField label="Bank" value={renderBank(r)} />
                </div>
                <CardField label="Allocated" value={formatINR(r.scope.allocatedTotal)} />
                <CardField
                  label="Balance"
                  value={formatINR(r.balance)}
                  valueClass={r.tally_ok ? 'text-gray-400' : 'text-amber-600 font-medium'}
                />
                <CardField label="Tally" value={renderTallyBadge(r)} />
                <div className="flex items-center justify-between gap-3 text-xs pt-1">
                  <button
                    type="button"
                    className="text-blue-600"
                    onClick={() => setExpanded(isOpen ? null : r.id)}
                  >
                    {r.scope.allocations.length} {r.scope.allocations.length === 1 ? 'invoice' : 'invoices'} {isOpen ? '▲' : '▼'}
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-gray-400">
                    Verified {renderVerifiedCheckbox(r)}
                  </span>
                </div>
                {isOpen && (
                  <div className="mt-2 rounded-lg bg-gray-50/80 p-3">
                    {renderAllocations(r)}
                  </div>
                )}
              </MobileCard>
            );
          })}
        </div>
      ) : (
      <div
        className="bg-white border border-gray-100 rounded-xl overflow-y-auto overflow-x-hidden"
        style={{ maxHeight: `calc(100vh - ${stickyHeaderHeight + 120}px)` }}
      >
        <div>
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col style={{ width: '5%' }} />{/* S.No */}
              <col style={{ width: '9%' }} />{/* Transaction Date */}
              <col style={{ width: '8%' }} />{/* Payment Type */}
              <col style={{ width: '11%' }} />{/* Cheque / Txn ID */}
              <col style={{ width: '17%' }} />{/* Vendor */}
              <col style={{ width: '11%' }} />{/* Bank */}
              <col style={{ width: '9%' }} />{/* Cheque Amount */}
              <col style={{ width: '9%' }} />{/* Allocated */}
              <col style={{ width: '8%' }} />{/* Balance */}
              <col style={{ width: '5%' }} />{/* Invoices */}
              <col style={{ width: '4%' }} />{/* Tally */}
              <col style={{ width: '4%' }} />{/* Verified */}
            </colgroup>
            <thead className="bg-gray-50 text-gray-500 text-xs">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium w-12 bg-gray-50 sticky top-0 z-20 border-b border-gray-100">S.No</th>
                <th className="text-left px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Transaction Date</th>
                <th className="text-left px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Payment Type</th>
                <th className="text-left px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Cheque / Txn ID</th>
                <th className="text-left px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Vendor</th>
                <th className="text-left px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Bank</th>
                <th className="text-right px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Cheque Amount</th>
                <th className="text-right px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Allocated</th>
                <th className="text-right px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Balance</th>
                <th className="text-center px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Invoices</th>
                <th className="text-center px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Tally</th>
                <th className="text-center px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Verified</th>
                {canEditDate && (
                  <th className="text-center px-4 py-2.5 font-medium bg-gray-50 sticky top-0 z-20 border-b border-gray-100">Actions</th>
                )}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={12} className="px-4 py-10 text-center text-sm text-gray-400">Loading...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={12} className="px-4 py-10 text-center text-sm text-gray-400">No transactions yet</td></tr>
              ) : filtered.map((r, idx) => {
                const isOpen = expanded === r.id;
                return (
                  <Fragment key={r.id}>
                    <tr
                      className={`border-t border-gray-50 hover:bg-gray-50/50 cursor-pointer ${isOpen ? 'bg-blue-50/40' : ''}`}
                      onClick={() => setExpanded(isOpen ? null : r.id)}>
                      <td className="px-4 py-3 text-gray-500">{idx + 1}</td>
                      <td
                        className="px-4 py-3 text-gray-700 relative"
                        onClick={canEditDate ? (e => { e.stopPropagation(); beginEditDate(r); }) : undefined}
                        title={canEditDate ? 'Click to change the cheque date — linked payments will follow' : undefined}
                      >
                        {/* The date stays in the cell so the column never reflows; the
                            editor floats above as a popover instead of being crammed
                            into this narrow fixed-width column. */}
                        <span className={canEditDate ? 'cursor-pointer hover:underline decoration-dotted underline-offset-2' : undefined}>
                          {formatDate(r.txn_date)}
                        </span>
                        {renderDateEditor(r)}
                      </td>
                      <td className="px-4 py-3 text-gray-700">{r.txn_type}</td>
                      <td
                        className="px-4 py-3 font-medium text-gray-900 truncate relative"
                        onClick={canEditDate ? (e => { e.stopPropagation(); setEditingRefId(r.id); setDraftRef(r.txn_ref); setRefError(null); }) : undefined}
                        title={canEditDate ? 'Click to correct the cheque / reference number — linked payments will follow' : undefined}
                      >
                        <span className={canEditDate ? 'cursor-pointer hover:underline decoration-dotted underline-offset-2' : undefined}>
                          {r.txn_ref}
                        </span>
                        {editingRefId === r.id && (
                          <div
                            className="absolute left-2 top-full z-30 mt-1 w-56 rounded-lg border border-gray-200 bg-white p-2 shadow-lg"
                            onClick={e => e.stopPropagation()}
                          >
                            <input
                              autoFocus
                              value={draftRef}
                              onChange={e => setDraftRef(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') saveRef(r); if (e.key === 'Escape') setEditingRefId(null); }}
                              className="w-full rounded-md border border-gray-200 px-2 py-1 text-sm"
                            />
                            {refError && <div className="mt-1 text-[11px] text-red-600">{refError}</div>}
                            <div className="mt-2 flex justify-end gap-2">
                              <button onClick={() => setEditingRefId(null)} className="text-xs text-gray-500">Cancel</button>
                              <button
                                onClick={() => saveRef(r)}
                                disabled={savingId === r.id}
                                className="rounded bg-[#1a3c5e] px-2 py-1 text-xs text-white disabled:opacity-50"
                              >
                                {savingId === r.id ? 'Saving…' : 'Save'}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-700 truncate">{vendorSummary(r.scope.allocations)}</td>
                      <td className="px-4 py-3 text-gray-600 relative">{renderBank(r)}</td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900">{renderTxnAmount(r)}</td>
                      <td className="px-4 py-3 text-right text-gray-700">{formatINR(r.scope.allocatedTotal)}</td>
                      <td className={`px-4 py-3 text-right font-medium ${r.tally_ok ? 'text-gray-400' : 'text-amber-600'}`}>{formatINR(r.balance)}</td>
                      <td className="px-4 py-3 text-center text-gray-600">{r.scope.allocations.length}</td>
                      <td className="px-4 py-3 text-center">
                        {renderTallyBadge(r)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {renderVerifiedCheckbox(r)}
                      </td>
                      {canEditDate && (
                        <td className="px-4 py-3 text-center">
                          <button
                            onClick={e => { e.stopPropagation(); setRevertFor(r); setRevertReason(''); setRevertError(null); }}
                            className="text-xs text-red-600 hover:underline"
                            title="Reverse this entire cheque — deletes every payment under it"
                          >
                            Revert
                          </button>
                        </td>
                      )}
                    </tr>
                    {isOpen && (
                      <tr className="bg-gray-50/80">
                        <td colSpan={canEditDate ? 13 : 12} className="px-6 py-4">
                          {renderAllocations(r)}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Whole-cheque reversal — destructive, so it demands a typed reason. */}
      {revertFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !reverting && setRevertFor(null)}>
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="text-lg font-medium text-gray-900">Revert this entire cheque?</div>
            <div className="mt-2 text-sm text-gray-600">
              <strong>{revertFor.txn_ref}</strong> · {formatINR(revertFor.txn_amount)} · {revertFor.allocation_count} invoice(s)
            </div>
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              Every payment recorded under this cheque will be deleted and each invoice's status recomputed.
              The bank transaction itself is removed. This cannot be undone.
            </div>
            <label className="mt-4 block text-xs font-medium text-gray-600">Reason *</label>
            <input
              autoFocus
              value={revertReason}
              onChange={e => setRevertReason(e.target.value)}
              placeholder="e.g. cheque bounced / entered in error"
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm"
            />
            {revertError && <div className="mt-2 text-xs text-red-600">{revertError}</div>}
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setRevertFor(null)} disabled={reverting} className="px-4 py-2 text-sm text-gray-600">Cancel</button>
              <button
                onClick={confirmRevert}
                disabled={reverting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700 disabled:opacity-50"
              >
                {reverting ? 'Reverting…' : 'Revert cheque'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function Kpi({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'neutral' | 'ok' | 'warn' }) {
  const toneClass = tone === 'warn' ? 'text-amber-700' : tone === 'ok' ? 'text-green-700' : 'text-gray-900';
  return (
    <div className="bg-white border border-gray-100 rounded-xl p-4">
      <div className="text-xs text-gray-500">{label}</div>
      <div className={`text-xl font-medium mt-1 ${toneClass}`}>{value}</div>
    </div>
  );
}
