import { apiFetch } from './client';
import { BulkPayInput } from './reconciliation';
import { PaymentDraft, PaymentDraftDetails } from '../types/paymentDraft';

export function getPaymentDrafts(): Promise<PaymentDraft[]> {
  return apiFetch<PaymentDraft[]>('/payment-drafts');
}

// Same body as Bulk Pay; one allocation for a single payment.
export function savePaymentDraft(data: BulkPayInput): Promise<{ id: string }> {
  return apiFetch('/payment-drafts', { method: 'POST', body: JSON.stringify(data) });
}

export function updatePaymentDraft(id: string, details: PaymentDraftDetails): Promise<{ id: string }> {
  return apiFetch(`/payment-drafts/${id}`, { method: 'PATCH', body: JSON.stringify(details) });
}

// Confirmed on the bank statement: records the real payment(s).
export function submitPaymentDraft(id: string, details: PaymentDraftDetails): Promise<{
  allocations: { invoice_id: string; amount: number; invoice_no: string }[];
}> {
  return apiFetch(`/payment-drafts/${id}/submit`, { method: 'POST', body: JSON.stringify(details) });
}

export function discardPaymentDraft(id: string): Promise<{ id: string }> {
  return apiFetch(`/payment-drafts/${id}`, { method: 'DELETE' });
}
