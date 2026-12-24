// The payments behind one figure on the Cashflow (Payments) tab. Each one links
// to its petty cash entry, or to its invoice for every other kind of payment.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getCashflowPayments } from '../../api/cashflow';
import { useAuth } from '../../hooks/useAuth';
import { CashflowDrill, CashflowFilters, CashflowPayment, SettlementMode } from '../../types/cashflow';
import { Role } from '../../types/user';
import { CashflowExtra, extraTotal } from '../../utils/cashflow';
import { formatDate, formatINR } from '../../utils/formatters';

const PAGE_SIZE = 200;

export const MODE_LABELS: Record<SettlementMode, string> = {
  online: 'Online',
  cheque: 'Cheque',
  cash: 'Cash',
  petty_cash: 'Petty Cash',
  credit_note: 'Credit Note',
};

interface Props {
  drill: CashflowDrill;
  filters: CashflowFilters;
  /** Counted in the total but without a payment to list. */
  extras: CashflowExtra[];
  monthLabel: (month: string) => string;
  onClose: () => void;
  /** Runs just before leaving for an invoice or petty cash entry. */
  onLeave: () => void;
}

// Each role opens the invoice on the page it has access to.
function paymentLink(p: CashflowPayment, role: Role | undefined): { to: string; label: string } | null {
  if (role === 'ho') {
    if (p.petty_cash_expense_id && p.petty_cash_site) {
      const params = new URLSearchParams({ site: p.petty_cash_site, entry: p.petty_cash_expense_id });
      return { to: `/petty-cash?${params.toString()}`, label: 'Open petty cash' };
    }
    return { to: `/invoices?view=${p.invoice_id}`, label: 'Open invoice' };
  }
  if (role === 'project_manager') return { to: `/pm-invoices?view=${p.invoice_id}`, label: 'Open invoice' };
  if (role === 'mgmt' && p.vendor_id) {
    return { to: `/vendors/${p.vendor_id}?view=${p.invoice_id}`, label: 'Open invoice' };
  }
  return null;
}

function paidBy(p: CashflowPayment): string {
  return p.mode === 'online' ? (p.payment_type ?? MODE_LABELS.online) : MODE_LABELS[p.mode];
}

export default function CashflowPaymentsModal({ drill, filters, extras, monthLabel, onClose, onLeave }: Props) {
  const { user } = useAuth();
  const [payments, setPayments] = useState<CashflowPayment[] | null>(null);
  const [error, setError] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const { site, category, vendor } = filters;

  useEffect(() => {
    let cancelled = false;
    setPayments(null);
    setError('');
    setVisibleCount(PAGE_SIZE);
    getCashflowPayments({ site, category, vendor }, drill)
      .then(rows => { if (!cancelled) setPayments(rows); })
      .catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load payments'); });
    return () => { cancelled = true; };
  }, [drill, site, category, vendor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const period = drill.from === drill.to
    ? monthLabel(drill.from)
    : `${monthLabel(drill.from)} – ${monthLabel(drill.to)}`;
  const title = [drill.mode ? MODE_LABELS[drill.mode] : (drill.group ?? 'All payments'), period].join(' · ');
  const scope = [site !== 'All' && site, category !== 'All' && category, vendor].filter(Boolean).join(' · ');
  const total = (payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);

  // The overall total also counts money with no payment behind it; spell it out so
  // the list still explains the figure that was clicked.
  const extraParts = drill.mode || drill.group !== undefined
    ? []
    : extras.map(e => ({ label: e.label, amount: extraTotal(e, drill.from, drill.to) })).filter(e => e.amount !== 0);
  const fullTotal = extraParts.reduce((sum, e) => sum + e.amount, total);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className="bg-white rounded-2xl w-full max-w-5xl max-h-[85vh] flex flex-col shadow-lg" onClick={e => e.stopPropagation()}>
        <div className="px-6 pt-5 pb-3 border-b border-gray-100 flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-medium text-gray-900">{title}</div>
            <div className="text-xs text-gray-500 mt-0.5">
              {payments && `${payments.length} ${payments.length === 1 ? 'payment' : 'payments'} · ${formatINR(total)}`}
              {payments && scope && ' · '}
              {scope}
            </div>
            {payments && extraParts.length > 0 && (
              <div className="text-xs text-gray-500 mt-0.5">
                {extraParts.map(e => `${e.label} ${formatINR(e.amount)}`).join(' · ')} · Cashflow total {formatINR(fullTotal)}
              </div>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" className="text-gray-400 hover:text-gray-600 text-2xl leading-none px-1">&times;</button>
        </div>
        <div className="overflow-auto flex-1">
          {error ? (
            <div className="text-red-600 text-sm py-12 text-center">{error}</div>
          ) : !payments ? (
            <div className="text-gray-500 text-sm py-12 text-center">Loading…</div>
          ) : (
            <table className="w-full text-[13px]">
              <thead className="bg-gray-50 sticky top-0 z-10">
                <tr>
                  {['Paid on', 'Vendor', 'Invoice', 'Site', 'Paid by', 'Amount', ''].map(h => (
                    <th key={h} className={`px-4 py-2.5 font-medium text-gray-500 whitespace-nowrap border-b border-gray-100 ${h === 'Amount' ? 'text-right' : 'text-left'}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {payments.slice(0, visibleCount).map(p => {
                  const link = paymentLink(p, user?.role);
                  return (
                    <tr key={p.id} className="border-t border-gray-50 hover:bg-gray-50/50">
                      <td className="px-4 py-3 whitespace-nowrap">{formatDate(p.paid_on)}</td>
                      <td className="px-4 py-3 text-gray-900">
                        {p.vendor_name}
                        <div className="text-xs text-gray-400">{p.purpose}</div>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{p.invoice_no || '—'}</td>
                      <td className="px-4 py-3 text-gray-700 whitespace-nowrap">{p.site}</td>
                      <td className="px-4 py-3 text-gray-700">
                        {paidBy(p)}
                        {p.payment_ref && <div className="text-xs text-gray-400">{p.payment_ref}</div>}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-gray-900 whitespace-nowrap">{formatINR(Number(p.amount))}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {link && (
                          <Link to={link.to} onClick={onLeave} className="text-xs font-medium text-blue-600 hover:underline">
                            {link.label}
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {payments.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-gray-400 text-sm">No payments found.</td></tr>
                )}
              </tbody>
            </table>
          )}
          {payments && payments.length > visibleCount && (
            <div className="py-3 text-center">
              <button onClick={() => setVisibleCount(c => c + PAGE_SIZE)} className="text-sm text-blue-600 hover:underline">
                Show more ({payments.length - visibleCount} left)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
