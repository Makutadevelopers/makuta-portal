// Site petty-cash console.
// Current balance card · "Log Expense" form · own-site ledger.

import { useEffect, useMemo, useState, useCallback, FormEvent } from 'react';
import AppShell from '../../components/layout/AppShell';
import { useAuth } from '../../hooks/useAuth';
import { useInvoices } from '../../hooks/useInvoices';
import { formatINR, formatDate } from '../../utils/formatters';
import { getSiteBalance, createExpense, listDisbursements, listExpenses } from '../../api/pettyCash';
import { PettyCashBalance, PettyCashDisbursement, PettyCashExpense } from '../../types/pettyCash';
import ActionsMenu from '../../components/shared/ActionsMenu';
import PeriodFilter from '../../components/shared/PeriodFilter';
import PettyCashEditModal, { PettyCashEditTarget } from '../../components/shared/PettyCashEditModal';
import PettyCashDeleteModal, { PettyCashDeleteTarget } from '../../components/shared/PettyCashDeleteModal';
import {
  mergePettyCashActivity,
  matchesPeriod,
  DEFAULT_PERIOD_FILTER,
  PeriodFilter as PeriodFilterValue,
} from '../../utils/pettyCashActivity';
import { useToast } from '../../context/ToastContext';
import { useStickyHeaderHeight } from '../../hooks/useStickyHeaderHeight';
import { useReloadOnFocus } from '../../hooks/useReloadOnFocus';
import { useTypeaheadKeyboard } from '../../hooks/useTypeaheadKeyboard';

const DEFAULT_MINOR_LIMIT = 50000;

export default function SitePettyCash() {
  const { user } = useAuth();
  // Multi-site accountants get one petty-cash float per assigned site (it's a
  // physical cash handoff, not pooled) — mirrors the "view one site at a time"
  // selector pattern already used on SiteDashboard's trend chart.
  const userSites = user?.sites && user.sites.length > 0 ? user.sites : (user?.site ? [user.site] : []);
  const [selectedSite, setSelectedSite] = useState<string>('');
  const site = selectedSite || userSites[0] || '';
  const { notify } = useToast();
  const { invoices, refresh: refreshInvoices } = useInvoices();
  const today = new Date().toISOString().split('T')[0];

  const [balance, setBalance] = useState<PettyCashBalance | null>(null);
  const [disbursements, setDisbursements] = useState<PettyCashDisbursement[]>([]);
  const [expenses, setExpenses] = useState<PettyCashExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<PeriodFilterValue>(DEFAULT_PERIOD_FILTER);
  const [editTarget, setEditTarget] = useState<PettyCashEditTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PettyCashDeleteTarget | null>(null);
  const { ref: stickyHeaderRef, height: stickyHeaderHeight } = useStickyHeaderHeight();

  // Log Expense form
  const [showForm, setShowForm] = useState(false);
  const [fAmount, setFAmount]   = useState('');
  const [fSpentOn, setFSpentOn] = useState(today);
  const [fPurpose, setFPurpose] = useState('');
  const [fRemarks, setFRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Pay Invoice from Petty Cash form
  const [showPay, setShowPay]       = useState(false);
  const [pInvoiceId, setPInvoiceId] = useState('');
  const [pInvoiceSearch, setPInvoiceSearch] = useState('');
  const [pInvoiceDropdownOpen, setPInvoiceDropdownOpen] = useState(false);
  const [pAmount, setPAmount]       = useState('');
  const [pSpentOn, setPSpentOn]     = useState(today);
  const [pRemarks, setPRemarks]     = useState('');
  const [paying, setPaying]         = useState(false);

  const refresh = useCallback(async (opts?: { background?: boolean }) => {
    if (!site) return;
    if (!opts?.background) setLoading(true);
    try {
      const [b, d, e] = await Promise.all([getSiteBalance(site), listDisbursements(site), listExpenses(site)]);
      setBalance(b);
      setDisbursements(d);
      setExpenses(e);
    } catch (err) {
      if (!opts?.background) notify(err instanceof Error ? err.message : 'Failed to load petty cash', 'error');
    } finally {
      if (!opts?.background) setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site]);

  const activity = useMemo(
    () => mergePettyCashActivity(disbursements, expenses).filter(a => matchesPeriod(a.date, period)),
    [disbursements, expenses, period]
  );

  function handleChanged() {
    refresh();
  }

  useEffect(() => { refresh(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [site]);

  // Silent refresh on focus so the balance reflects expenses logged elsewhere.
  useReloadOnFocus(() => { refresh({ background: true }); });

  async function handleLog(e: FormEvent) {
    e.preventDefault();
    const amt = Number(fAmount);
    if (!(amt > 0)) { notify('Amount must be greater than zero', 'error'); return; }
    if (!fPurpose.trim()) { notify('Purpose is required', 'error'); return; }
    setSubmitting(true);
    try {
      await createExpense({
        site,
        amount: amt,
        spent_on: fSpentOn,
        purpose: fPurpose.trim(),
        remarks: fRemarks.trim() || null,
      });
      notify(`₹${amt.toLocaleString('en-IN')} expense logged`);
      setShowForm(false);
      setFAmount(''); setFPurpose(''); setFRemarks('');
      refresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to log expense', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  // Invoices payable from petty cash: own-site, not yet finalised (pushed).
  // Compared case/whitespace-insensitively — `site` comes from the user's
  // assigned sites[], which (pre-normalisation) could drift from invoices.site
  // by casing or stray whitespace and silently empty this list.
  const payableInvoices = useMemo(() => {
    const target = site.trim().toLowerCase();
    return invoices.filter(i => i.site.trim().toLowerCase() === target && !i.pushed);
  }, [invoices, site]);
  const selectedInvoice = payableInvoices.find(i => i.id === pInvoiceId);
  const selectedMissingPoNumber = !!selectedInvoice && (!selectedInvoice.po_number || !selectedInvoice.po_number.trim());

  // Typeahead over payableInvoices — searches vendor name, invoice number,
  // and amount, since a busy site can have too many drafts to scan a plain
  // dropdown for "the ₹47,200 one" or a half-remembered invoice number.
  const invoiceMatches = useMemo(() => {
    const q = pInvoiceSearch.trim().toLowerCase();
    if (!q) return payableInvoices;
    return payableInvoices.filter(i =>
      i.vendor_name.toLowerCase().includes(q) ||
      (i.invoice_no ?? '').toLowerCase().includes(q) ||
      String(i.invoice_amount).includes(q)
    );
  }, [payableInvoices, pInvoiceSearch]);

  function outstandingOf(i: typeof payableInvoices[number]) {
    return Number(i.balance ?? i.invoice_amount);
  }
  // A leftover under ₹1 (e.g. ₹0.68 after HO paid net of TDS rounding) counts
  // as paid here: the Amount box only takes whole rupees, so it could never be
  // paid from this form anyway — picking it only led to "exceeds outstanding
  // invoice balance of ₹0.68".
  function isSettled(i: typeof payableInvoices[number]) {
    return outstandingOf(i) < 1;
  }

  function invoiceLabel(i: typeof payableInvoices[number]) {
    const due = outstandingOf(i);
    const total = Number(i.invoice_amount);
    return due < total
      ? `${i.vendor_name} · ${i.invoice_no} · due ${formatINR(due)} of ${formatINR(total)}`
      : `${i.vendor_name} · ${i.invoice_no} · ${formatINR(total)}`;
  }

  function selectPayableInvoice(i: typeof payableInvoices[number]) {
    if (isSettled(i)) return;
    setPInvoiceId(i.id);
    setPInvoiceSearch(invoiceLabel(i));
    // Fill in what is still due (not the full invoice amount — a part-paid
    // invoice would be refused), capped at the site's per-payment limit and
    // the cash on hand. Whole rupees, like the Amount box.
    const due = Math.floor(outstandingOf(i));
    setPAmount(String(Math.max(0, Math.min(due, minorLimit, Math.floor(currentBalance)))));
    setPInvoiceDropdownOpen(false);
  }

  const invoiceKbd = useTypeaheadKeyboard({
    items: invoiceMatches,
    open: pInvoiceDropdownOpen,
    onSelect: selectPayableInvoice,
    onClose: () => setPInvoiceDropdownOpen(false),
  });

  async function handlePay(e: FormEvent) {
    e.preventDefault();
    const amt = Number(pAmount);
    if (!pInvoiceId) { notify('Pick an invoice', 'error'); return; }
    if (!(amt > 0)) { notify('Amount must be greater than zero', 'error'); return; }
    if (amt > minorLimit) { notify(`Site accountants can only pay up to ₹${minorLimit.toLocaleString('en-IN')}`, 'error'); return; }
    if (selectedMissingPoNumber) { notify('This invoice has no PO / Work Order number. Add one before paying it from petty cash.', 'error'); return; }
    setPaying(true);
    try {
      await createExpense({
        site,
        amount: amt,
        spent_on: pSpentOn,
        purpose: selectedInvoice ? `Payment: ${selectedInvoice.vendor_name} · ${selectedInvoice.invoice_no}` : 'Invoice payment',
        invoice_id: pInvoiceId,
        remarks: pRemarks.trim() || null,
      });
      notify(`Paid ₹${amt.toLocaleString('en-IN')} from petty cash`);
      setShowPay(false);
      setPInvoiceId(''); setPInvoiceSearch(''); setPAmount(''); setPRemarks('');
      refresh();
      refreshInvoices();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to pay from petty cash', 'error');
    } finally {
      setPaying(false);
    }
  }

  const currentBalance = Number(balance?.balance ?? 0);
  const minorLimit = balance?.payment_limit != null ? Number(balance.payment_limit) : DEFAULT_MINOR_LIMIT;
  const low = currentBalance > 0 && currentBalance < 1000;
  const empty = currentBalance <= 0;

  return (
    <AppShell>
      <div
        ref={stickyHeaderRef}
        className="sticky top-0 z-30 bg-gray-50 -mx-4 sm:-mx-6 px-4 sm:px-6 -mt-4 sm:-mt-6 pt-4 sm:pt-6 pb-2 mb-4"
      >
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div>
            <div className="text-lg font-medium text-gray-900">Petty Cash</div>
            <div className="text-xs text-gray-500 mt-1">
              Your site's cash float · Log site-level expenses here
            </div>
          </div>
          <div className="flex items-center gap-2">
            {userSites.length > 1 && (
              <select
                value={site}
                onChange={e => setSelectedSite(e.target.value)}
                className="border border-gray-200 rounded-lg text-sm px-2 py-2 text-gray-700"
                title="Each site has its own petty cash float"
              >
                {userSites.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
            <button onClick={() => setShowPay(true)}
              disabled={empty || payableInvoices.length === 0}
              title={payableInvoices.length === 0 ? 'No draft invoices to pay' : empty ? 'No petty cash available' : ''}
              className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">
              Pay Invoice
            </button>
            <button onClick={() => setShowForm(true)}
              disabled={empty}
              className="px-4 py-2 bg-[#1a3c5e] text-white text-sm font-medium rounded-lg hover:bg-[#15304d] disabled:opacity-50">
              + Log Expense
            </button>
          </div>
        </div>
      </div>

      {/* Balance card */}
      <div className={`p-5 rounded-xl border mb-5 ${
        empty ? 'border-red-200 bg-red-50' :
        low   ? 'border-orange-200 bg-orange-50' :
                'border-gray-100 bg-white'
      }`}>
        <div className="text-[11px] uppercase tracking-wide text-gray-500">{site} — Current Balance</div>
        <div className="text-2xl font-semibold text-gray-900 mt-1">{formatINR(currentBalance)}</div>
        <div className="text-[11px] text-gray-400 mt-2">
          Total received {formatINR(Number(balance?.total_in ?? 0))} · Total spent {formatINR(Number(balance?.total_out ?? 0))}
        </div>
        {empty && (
          <div className="text-xs text-red-700 mt-2">No float available. Ask Head Office for a top-up.</div>
        )}
        {low && !empty && (
          <div className="text-xs text-orange-700 mt-2">Running low — consider requesting a top-up from HO.</div>
        )}
      </div>

      {/* Pay Invoice from Petty Cash modal */}
      {showPay && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowPay(false)}>
          <form onSubmit={handlePay} onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-6 shadow-lg space-y-3">
            <div className="text-base font-medium text-gray-900 mb-1">Pay Invoice from Petty Cash</div>
            <div className="text-xs text-gray-500 mb-2">
              Balance available: <span className="font-medium text-gray-700">{formatINR(currentBalance)}</span>
              {' · '}
              Site limit per payment: <span className="font-medium text-gray-700">{formatINR(minorLimit)}</span>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">Invoice</label>
              <div className="relative">
                <input
                  value={pInvoiceSearch}
                  onChange={e => {
                    setPInvoiceSearch(e.target.value);
                    setPInvoiceId('');
                    setPInvoiceDropdownOpen(true);
                  }}
                  onKeyDown={invoiceKbd.onKeyDown}
                  onFocus={() => setPInvoiceDropdownOpen(true)}
                  onBlur={() => setTimeout(() => setPInvoiceDropdownOpen(false), 150)}
                  required
                  placeholder="Search by vendor, invoice no. or amount…"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-200"
                />
                {pInvoiceDropdownOpen && (
                  <div className="absolute z-10 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                    {invoiceMatches.map((i, idx) => (
                      <div
                        key={i.id}
                        ref={invoiceKbd.itemRef(idx)}
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => selectPayableInvoice(i)}
                        className={`px-3 py-2 flex items-center justify-between gap-2 ${isSettled(i) ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'} ${invoiceKbd.isActive(idx) ? 'bg-blue-50' : 'hover:bg-blue-50'}`}
                      >
                        <span className="text-sm text-gray-900 truncate">{i.vendor_name} · {i.invoice_no}</span>
                        <span className="text-xs text-gray-400 whitespace-nowrap">
                          {isSettled(i) ? 'Paid' : `Due ${formatINR(outstandingOf(i))} of ${formatINR(Number(i.invoice_amount))}`}
                        </span>
                      </div>
                    ))}
                    {invoiceMatches.length === 0 && (
                      <div className="px-3 py-2 text-xs text-gray-400">No matching draft invoices</div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Amount (₹)</label>
                <input type="number" min="1" step="1" value={pAmount}
                  onChange={e => setPAmount(e.target.value)} required
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Date</label>
                <input type="date" value={pSpentOn}
                  onChange={e => setPSpentOn(e.target.value)} required
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">Remarks (optional)</label>
              <input value={pRemarks} onChange={e => setPRemarks(e.target.value)}
                placeholder="e.g. Paid in cash to delivery boy"
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>

            <div className="text-[11px] text-gray-400 leading-snug">
              The invoice payment status will update automatically once HO reconciles.
              If the invoice has already been partly paid, the server will reject an amount that exceeds the remaining balance.
            </div>

            {selectedMissingPoNumber && (
              <div className="p-2 bg-red-50 text-red-700 rounded text-xs">
                This invoice has no PO / Work Order number. Add one before paying it from petty cash.
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowPay(false)}
                className="px-3 py-2 text-sm text-gray-600">Cancel</button>
              <button type="submit" disabled={paying || selectedMissingPoNumber}
                className="px-4 py-2 bg-[#1a3c5e] text-white text-sm rounded-lg hover:bg-[#15304d] disabled:opacity-50">
                {paying ? 'Paying…' : 'Pay from Petty Cash'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Log Expense modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowForm(false)}>
          <form onSubmit={handleLog} onClick={e => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-6 shadow-lg space-y-3">
            <div className="text-base font-medium text-gray-900 mb-1">Log Petty Cash Expense</div>
            <div className="text-xs text-gray-500 mb-2">
              Balance available: <span className="font-medium text-gray-700">{formatINR(currentBalance)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Amount (₹)</label>
                <input type="number" min="1" step="1" value={fAmount}
                  onChange={e => setFAmount(e.target.value)} required
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Date</label>
                <input type="date" value={fSpentOn}
                  onChange={e => setFSpentOn(e.target.value)} required
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">Purpose</label>
              <input value={fPurpose} onChange={e => setFPurpose(e.target.value)} required
                placeholder="e.g. Tea for workers, Auto fare, Stationery"
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>

            <div>
              <label className="block text-xs text-gray-500 mb-1">Remarks (optional)</label>
              <input value={fRemarks} onChange={e => setFRemarks(e.target.value)}
                className="w-full px-3 py-2.5 border border-gray-200 rounded-lg text-sm" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowForm(false)}
                className="px-3 py-2 text-sm text-gray-600">Cancel</button>
              <button type="submit" disabled={submitting}
                className="px-4 py-2 bg-[#1a3c5e] text-white text-sm rounded-lg hover:bg-[#15304d] disabled:opacity-50">
                {submitting ? 'Saving…' : 'Log'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activity */}
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <PeriodFilter value={period} onChange={setPeriod} />
        <div className="text-xs text-gray-400">{activity.length} {activity.length === 1 ? 'entry' : 'entries'}</div>
      </div>

      {loading ? (
        <div className="text-gray-500 text-sm py-12 text-center">Loading…</div>
      ) : (
        <div
          className="bg-white rounded-xl border border-gray-100 overflow-y-auto overflow-x-hidden"
          style={{ maxHeight: `calc(100vh - ${stickyHeaderHeight + 160}px)` }}
        >
          <table className="w-full table-fixed text-[13px]">
            <colgroup>
              <col style={{ width: '13%' }} />{/* Transaction Date */}
              <col style={{ width: '38%' }} />{/* Description */}
              <col style={{ width: '15%' }} />{/* By */}
              <col style={{ width: '12%' }} />{/* Amount Received */}
              <col style={{ width: '12%' }} />{/* Amount Spent */}
              <col style={{ width: '10%' }} />{/* Actions */}
            </colgroup>
            <thead className="bg-gray-50">
              <tr>
                {['Transaction Date','Description','By','Amount Received','Amount Spent',''].map(h => (
                  <th
                    key={h}
                    className={`px-4 py-2.5 font-medium text-gray-500 whitespace-nowrap bg-gray-50 sticky top-0 z-20 border-b border-gray-100 ${h.startsWith('Amount') ? 'text-right' : 'text-left'}`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activity.map(a => (
                <tr key={`${a.type}-${a.row.id}`} className="border-t border-gray-50 hover:bg-gray-50/50">
                  <td className="px-4 py-3 whitespace-nowrap">{formatDate(a.date)}</td>
                  <td className="px-4 py-3 text-gray-700 truncate">
                    {a.type === 'in'
                      ? `Received via ${a.row.mode}${a.row.reference ? ` — ${a.row.reference}` : ''}`
                      : a.row.purpose}
                  </td>
                  <td className="px-4 py-3 text-gray-500 truncate">{a.type === 'in' ? (a.row.given_by_name ?? '—') : (a.row.recorded_by_name ?? '—')}</td>
                  <td className="px-4 py-3 text-right font-medium text-green-700">
                    {a.type === 'in' ? formatINR(Number(a.row.amount)) : ''}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-orange-700">
                    {a.type === 'out' ? formatINR(Number(a.row.amount)) : ''}
                  </td>
                  <td className="px-2 py-3 text-right">
                    {a.type === 'out' && (
                      <ActionsMenu items={[
                        { label: 'Edit', color: 'text-gray-700', onClick: () => setEditTarget({ kind: 'expense', row: a.row }) },
                        { label: 'Delete', color: 'text-red-600', onClick: () => setDeleteTarget({ kind: 'expense', row: a.row }) },
                      ]} />
                    )}
                  </td>
                </tr>
              ))}
              {activity.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-gray-400 text-sm">No petty cash activity for this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <PettyCashEditModal target={editTarget} onClose={() => setEditTarget(null)} onSaved={handleChanged} />
      <PettyCashDeleteModal target={deleteTarget} onClose={() => setDeleteTarget(null)} onDeleted={handleChanged} />
    </AppShell>
  );
}
