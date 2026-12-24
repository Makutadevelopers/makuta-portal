import { useState } from 'react';
import { discardPaymentDraft } from '../../api/paymentDrafts';
import { refreshPaymentDrafts, usePaymentDrafts } from '../../hooks/usePaymentDrafts';
import { PaymentDraft } from '../../types/paymentDraft';
import { useToast } from '../../context/ToastContext';
import { useConfirm } from '../ui/ConfirmDialog';
import { formatDate, formatINR } from '../../utils/formatters';
import PaymentDraftModal from './PaymentDraftModal';

interface Props {
  /** Selected project; 'All' shows every draft. */
  site: string;
  /** MD sees the list without the actions. */
  canEdit: boolean;
  /** Called after a draft becomes a real payment. */
  onSubmitted: () => void;
}

function uniqueSummary(values: (string | null)[]): string {
  const names = [...new Set(values.filter((v): v is string => !!v))];
  if (names.length === 0) return '—';
  return names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;
}

/** Draft payments waiting to appear on the bank statement. Hidden when empty. */
export default function PaymentDraftsPanel({ site, canEdit, onSubmitted }: Props) {
  const { drafts, error } = usePaymentDrafts();
  const { notify } = useToast();
  const { confirm, dialog } = useConfirm();
  const [reviewing, setReviewing] = useState<PaymentDraft | null>(null);

  // As in the table below: a draft spanning projects shows this project's share.
  const rows = drafts
    .map(d => {
      const lines = site === 'All' ? d.lines : d.lines.filter(l => l.site === site);
      const share = lines.reduce((s, l) => s + l.amount + l.gst_added_amount, 0);
      return { draft: d, lines, isSplit: lines.length < d.lines.length, amount: lines.length < d.lines.length ? share : d.txn_amount };
    })
    .filter(r => site === 'All' || r.lines.length > 0);

  if (error && drafts.length === 0) {
    return <div className="mb-5 p-3 bg-red-50 text-red-700 rounded-lg text-sm">Could not load draft payments. Refresh the page to try again.</div>;
  }
  if (rows.length === 0) return null;

  async function discard(d: PaymentDraft) {
    const ok = await confirm({
      title: 'Discard this draft payment?',
      message: `${d.txn_type} ${d.txn_ref ?? ''} for ${formatINR(d.txn_amount)} will be removed. The invoices stay unpaid.`,
      confirmLabel: 'Discard draft',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await discardPaymentDraft(d.id);
      notify('Draft discarded');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not discard the draft', 'error');
    }
    refreshPaymentDrafts();
  }

  const total = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <div className="mb-5 bg-white border border-blue-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 bg-blue-50 flex items-baseline justify-between gap-3 flex-wrap">
        <div>
          <div className="text-sm font-medium text-gray-900">Draft payments waiting for bank confirmation</div>
          <div className="text-xs text-gray-600 mt-0.5">Not counted as paid until submitted.</div>
        </div>
        <div className="text-sm font-medium text-gray-900">{rows.length} · {formatINR(total)}</div>
      </div>
      <div className="overflow-x-auto max-h-80 overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-gray-500">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Date</th>
              <th className="text-left px-4 py-2 font-medium">Type</th>
              <th className="text-left px-4 py-2 font-medium">Cheque / Txn ID</th>
              <th className="text-left px-4 py-2 font-medium">Bank</th>
              <th className="text-left px-4 py-2 font-medium">Vendor</th>
              <th className="text-left px-4 py-2 font-medium">Invoices</th>
              <th className="text-left px-4 py-2 font-medium">Saved by</th>
              <th className="text-right px-4 py-2 font-medium">Amount</th>
              {canEdit && <th className="px-4 py-2"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ draft: d, lines, isSplit, amount }) => (
              <tr key={d.id} className="border-t border-gray-100">
                <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(d.txn_date)}</td>
                <td className="px-4 py-2.5">{d.txn_type}</td>
                <td className="px-4 py-2.5 font-medium text-gray-900">{d.txn_ref || <span className="font-normal text-gray-400">Not entered</span>}</td>
                <td className="px-4 py-2.5 text-gray-600">{d.bank ?? '—'}</td>
                <td className="px-4 py-2.5">{uniqueSummary(lines.map(l => l.vendor_name))}</td>
                <td className="px-4 py-2.5 text-gray-600" title={lines.map(l => l.invoice_no || '—').join(', ')}>
                  {uniqueSummary(lines.map(l => l.invoice_no))}
                  {lines.some(l => l.invoice_deleted) && <span className="ml-1 text-xs text-red-600">in Bin</span>}
                </td>
                <td className="px-4 py-2.5 text-gray-600">{d.created_by_name ?? '—'}</td>
                <td className="px-4 py-2.5 text-right font-medium text-gray-900 whitespace-nowrap">
                  {formatINR(amount)}
                  {isSplit && <div className="text-[11px] font-normal text-gray-400">of {formatINR(d.txn_amount)}</div>}
                </td>
                {canEdit && (
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button onClick={() => setReviewing(d)}
                      className="px-3 py-1.5 bg-green-600 text-white text-xs font-medium rounded-lg hover:bg-green-700">
                      Check and submit
                    </button>
                    <button onClick={() => discard(d)} className="ml-3 text-xs text-gray-500 hover:text-red-600">Discard</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {reviewing && (
        <PaymentDraftModal
          draft={reviewing}
          onClose={() => { setReviewing(null); refreshPaymentDrafts(); }}
          onDone={message => {
            setReviewing(null);
            notify(message);
            refreshPaymentDrafts();
            onSubmitted();
          }}
        />
      )}
      {dialog}
    </div>
  );
}
