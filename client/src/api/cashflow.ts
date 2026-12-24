import { apiFetch } from './client';
import { CashflowDrill, CashflowFilters, CashflowPayment, CashflowRow } from '../types/cashflow';

export function getCashflow(): Promise<CashflowRow[]> {
  return apiFetch<CashflowRow[]>('/cashflow');
}

export function getCashflowPayments(filters: CashflowFilters, drill: CashflowDrill): Promise<CashflowPayment[]> {
  const params = new URLSearchParams({ from: drill.from, to: drill.to });
  if (drill.mode) params.set('mode', drill.mode);
  if (drill.group !== undefined) params.set('group', drill.group);
  if (filters.site !== 'All') params.set('site', filters.site);
  if (filters.category !== 'All') params.set('category', filters.category);
  if (filters.vendor) params.set('vendor', filters.vendor);
  return apiFetch<CashflowPayment[]>(`/cashflow/payments?${params.toString()}`);
}
