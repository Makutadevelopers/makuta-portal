import { useLocation, useNavigate } from 'react-router-dom';
import { CashflowDrill } from '../types/cashflow';

/** What the user was looking at on a cashflow page. */
export interface CashflowView {
  tab: 'expenditure' | 'cashflow';
  site: string;
  category: string;
  vendor?: string;
  showAllMonths?: boolean;
  drill: CashflowDrill | null;
}

/**
 * Keeps the cashflow view on its browser-history entry, so Back from an invoice
 * or petty cash entry returns to the same tab, filters and payment list.
 */
export function useCashflowView() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const saved = (state as { cashflowView?: CashflowView } | null)?.cashflowView;

  function saveView(view: CashflowView) {
    navigate('.', { replace: true, state: { cashflowView: view } });
  }

  return { saved, saveView };
}
