import { useEffect, useState } from 'react';
import { bulkRevertPayments, previewBulkRevert, BulkRevertPreview } from '../../api/payments';
import { useToast } from '../../context/ToastContext';
import { formatINR } from '../../utils/formatters';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function refList(refs: string[]): string {
  const shown = refs.slice(0, 5).join(', ');
  return refs.length > 5 ? `${shown} +${refs.length - 5} more` : shown;
}

/**
 * Bulk version of RevertPaymentModal. Removing payments cannot be undone from
 * the app, so it first loads a summary of everything that would change and only
 * then lets the user confirm with a reason. Mount only while open.
 */
export default function BulkRevertPaymentModal({
  ids,
  onClose,
  onReverted,
}: {
  ids: string[];
  onClose: () => void;
  onReverted: () => void;
}) {
  const { notify } = useToast();
  const [preview, setPreview] = useState<BulkRevertPreview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    previewBulkRevert(ids)
      .then(p => { if (!cancelled) setPreview(p); })
      .catch(err => { if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load the payments'); });
    return () => { cancelled = true; };
  }, [ids]);

  const trimmed = reason.trim();
  const canSubmit = !!preview && preview.invoices > 0 && trimmed.length >= 3 && !saving;

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const res = await bulkRevertPayments(ids, trimmed);
      const done = res.reverted_invoices - res.still_partial;
      notify(
        `${plural(done, 'invoice')} marked Not Paid` +
        (res.still_partial > 0 ? ` · ${res.still_partial} still covered by credit notes` : '')
      );
      onReverted();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to mark invoices as Not Paid', 'error');
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={() => !saving && onClose()}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-xl bg-white shadow-lg" onClick={(e) => e.stopPropagation()}>
        <div className="px-5 pt-5 pb-2">
          <div className="text-base font-semibold text-gray-900">
            Mark {plural(preview?.invoices ?? ids.length, 'invoice')} as Not Paid?
          </div>

          {!preview && !loadError && <div className="mt-2 text-sm text-gray-500">Checking payments…</div>}
          {loadError && <div className="mt-2 text-sm text-red-600">{loadError}</div>}

          {preview && preview.invoices === 0 && (
            <div className="mt-2 text-sm text-gray-600">These invoices have no payments to remove.</div>
          )}
          {preview && preview.invoices > 0 && (
            <>
              <div className="mt-2 text-sm text-gray-600">
                This removes <span className="font-medium">{plural(preview.payments, 'payment')}</span> totalling{' '}
                <span className="font-medium">{formatINR(preview.cash_total)}</span>, plus any TDS recorded with
                them. It cannot be undone; the payments would have to be entered again.
              </div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-700">
                {preview.verified_refs.length > 0 && (
                  <li>
                    Already verified in Bank Reconciliation: {refList(preview.verified_refs)}. These will be removed or
                    reduced there.
                  </li>
                )}
                {preview.shared_refs.length > 0 && (
                  <li>
                    Also pays invoices you did not select: {refList(preview.shared_refs)}. Those invoices stay paid and
                    the cheque amount is reduced.
                  </li>
                )}
                {preview.petty_cash_payments > 0 && (
                  <li>{plural(preview.petty_cash_payments, 'petty cash payment')} will go back to the site float.</li>
                )}
                {preview.credit_note_invoices > 0 && (
                  <li>
                    {plural(preview.credit_note_invoices, 'invoice')} also covered by credit notes. Credit notes are kept,
                    so the status may stay Partial.
                  </li>
                )}
              </ul>
              <label htmlFor="bulk-revert-reason" className="mt-4 block text-xs font-medium text-gray-500">
                Reason (required)
              </label>
              <textarea
                id="bulk-revert-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                autoFocus
                placeholder="e.g. Imported as paid by mistake"
                className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-200"
              />
            </>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 px-5 pb-5 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg px-4 py-2 text-sm text-gray-600 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-200 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-200 disabled:opacity-50"
          >
            {saving ? 'Removing payments…' : 'Mark as Not Paid'}
          </button>
        </div>
      </div>
    </div>
  );
}
