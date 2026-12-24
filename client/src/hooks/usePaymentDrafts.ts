import { useMemo } from 'react';
import { getPaymentDrafts } from '../api/paymentDrafts';
import { PaymentDraft } from '../types/paymentDraft';
import { useAuth } from './useAuth';
import { invalidateQuery, useCachedQuery } from './useCachedQuery';

const KEY = '/payment-drafts';
const NONE: PaymentDraft[] = [];

/** Refetch the drafts everywhere they are shown. Call after any change. */
export function refreshPaymentDrafts(): void {
  invalidateQuery(KEY);
}

export function usePaymentDrafts() {
  const { user } = useAuth();
  const enabled = user?.role === 'ho' || user?.role === 'mgmt';
  const { data, error } = useCachedQuery(KEY, getPaymentDrafts, { enabled });
  const drafts = data ?? NONE;

  // Invoice id → amount (cash + TDS) already held by drafts. The server
  // subtracts the same figure before accepting another payment.
  const draftedByInvoice = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of drafts) {
      for (const l of d.lines) {
        map.set(l.invoice_id, (map.get(l.invoice_id) ?? 0) + l.amount + l.tds_amount);
      }
    }
    return map;
  }, [drafts]);

  return { drafts, draftedByInvoice, error };
}
