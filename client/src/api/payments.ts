import { apiFetch } from './client';
import { Payment, CreatePaymentData } from '../types/payment';

export function getPayments(invoiceId: string): Promise<Payment[]> {
  return apiFetch<Payment[]>(`/invoices/${invoiceId}/payments`);
}

export function createPayment(invoiceId: string, data: CreatePaymentData): Promise<Payment> {
  return apiFetch<Payment>(`/invoices/${invoiceId}/payments`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function updatePayment(invoiceId: string, paymentId: string, data: CreatePaymentData): Promise<Payment & { invoice_payment_status?: string }> {
  return apiFetch<Payment & { invoice_payment_status?: string }>(`/invoices/${invoiceId}/payments/${paymentId}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

// Reverse ALL payments on an invoice (cheque bounce / wrong entry) → Not Paid,
// recording a reason in the audit log. Server hard-deletes the payments and
// re-tallies any shared cheque.
export function revertPayments(invoiceId: string, reason: string): Promise<{ invoice_payment_status: string; reverted_count: number }> {
  return apiFetch<{ invoice_payment_status: string; reverted_count: number }>(`/invoices/${invoiceId}/payments/revert`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export interface BulkRevertPreview {
  invoices: number;
  payments: number;
  cash_total: number;
  petty_cash_payments: number;
  credit_note_invoices: number;
  verified_refs: string[];
  shared_refs: string[];
}

// Read-only: what bulk "Mark as Not Paid" would undo for these invoices.
export function previewBulkRevert(ids: string[]): Promise<BulkRevertPreview> {
  return apiFetch<BulkRevertPreview>('/invoices/bulk-revert-payments/preview', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
}

// Reverse all payments on many invoices at once (HO only, all-or-nothing).
export function bulkRevertPayments(ids: string[], reason: string): Promise<{
  reverted_invoices: number; reverted_payments: number; skipped: number; still_partial: number;
}> {
  return apiFetch('/invoices/bulk-revert-payments', {
    method: 'POST',
    body: JSON.stringify({ ids, reason }),
  });
}
