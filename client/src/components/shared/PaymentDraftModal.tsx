import { useState } from 'react';
import { submitPaymentDraft, updatePaymentDraft } from '../../api/paymentDrafts';
import { PaymentDraft } from '../../types/paymentDraft';
import { formatINRPaisa } from '../../utils/formatters';
import BankSelect from './BankSelect';

interface Props {
  draft: PaymentDraft;
  onClose: () => void;
  onDone: (message: string) => void;
}

/** Check one draft against the bank statement, then submit it as a real payment. */
export default function PaymentDraftModal({ draft, onClose, onDone }: Props) {
  const [txnRef, setTxnRef] = useState(draft.txn_ref ?? '');
  const [txnDate, setTxnDate] = useState(draft.txn_date);
  const [bank, setBank] = useState(draft.bank ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function run(action: 'save' | 'submit') {
    const ref = txnRef.trim();
    if (!txnDate) { setError('Enter the date'); return; }
    if (action === 'submit' && !ref) { setError('Enter the cheque / transaction reference from the bank statement'); return; }
    setSaving(true);
    setError('');
    const details = { txn_ref: ref || null, txn_date: txnDate, bank: bank.trim() || null };
    try {
      if (action === 'submit') {
        await submitPaymentDraft(draft.id, details);
        onDone('Payment submitted');
      } else {
        await updatePaymentDraft(draft.id, details);
        onDone('Draft updated');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setSaving(false);
    }
  }

  const inputClass = 'w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-200';

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4"
      onClick={() => !saving && onClose()} role="dialog" aria-modal="true">
      <div className="bg-white rounded-xl shadow-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-medium text-gray-900">Submit payment</div>
            <div className="text-xs text-gray-500 mt-0.5">
              Check {formatINRPaisa(draft.txn_amount)} and the details below against the bank statement.
            </div>
          </div>
          <button onClick={onClose} disabled={saving} aria-label="Close" className="text-gray-400 hover:text-gray-600 text-lg">×</button>
        </div>

        {error && <div className="mt-4 p-3 bg-red-50 text-red-700 rounded-lg text-sm">{error}</div>}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-4">
          <label className="block text-xs text-gray-500">
            <span className="block mb-1">{draft.txn_type === 'Cheque' ? 'Cheque No' : `${draft.txn_type} reference`}</span>
            <input value={txnRef} onChange={e => setTxnRef(e.target.value)} placeholder="As on the statement" className={inputClass} />
          </label>
          <label className="block text-xs text-gray-500">
            <span className="block mb-1">Date on bank statement</span>
            <input type="date" value={txnDate} onChange={e => setTxnDate(e.target.value)} className={inputClass} />
          </label>
          <div className="text-xs text-gray-500">
            <span className="block mb-1">Bank</span>
            <BankSelect value={bank} onChange={setBank} className={inputClass} />
          </div>
        </div>

        <div className="border border-gray-100 rounded-lg overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Invoice No</th>
                <th className="text-left px-3 py-2 font-medium">Vendor</th>
                <th className="text-left px-3 py-2 font-medium">Site</th>
                <th className="text-right px-3 py-2 font-medium">TDS</th>
                <th className="text-right px-3 py-2 font-medium">Bank amount</th>
              </tr>
            </thead>
            <tbody>
              {draft.lines.map(l => (
                <tr key={l.invoice_id} className="border-t border-gray-50">
                  <td className="px-3 py-2 font-medium text-gray-900">
                    {l.invoice_no || '—'}
                    {l.invoice_deleted && <span className="ml-1 text-red-600">in Bin</span>}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{l.vendor_name}</td>
                  <td className="px-3 py-2 text-gray-600">{l.site}</td>
                  <td className="px-3 py-2 text-right text-gray-600">{l.tds_amount > 0 ? formatINRPaisa(l.tds_amount) : '—'}</td>
                  <td className="px-3 py-2 text-right font-medium text-gray-900">{formatINRPaisa(l.amount + l.gst_added_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {draft.remarks && <div className="mt-2 text-xs text-gray-500">Remarks: {draft.remarks}</div>}

        <div className="flex items-center justify-end gap-2 mt-5 flex-wrap">
          <button onClick={onClose} disabled={saving} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900">Cancel</button>
          <button onClick={() => run('save')} disabled={saving}
            className="px-4 py-2 border border-gray-200 text-gray-700 text-sm font-medium rounded-lg hover:bg-gray-50 disabled:opacity-50">
            Save changes, keep as draft
          </button>
          <button onClick={() => run('submit')} disabled={saving}
            className="px-4 py-2 bg-green-600 text-white text-sm font-medium rounded-lg hover:bg-green-700 disabled:opacity-50">
            {saving ? 'Saving...' : 'Submit payment'}
          </button>
        </div>
      </div>
    </div>
  );
}
