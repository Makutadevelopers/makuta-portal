// Credit notes and petty cash count in full in the cashflow total, not only the
// part that has settled an invoice. This works out the rest: money that belongs
// in the total but has no invoice, and so no category, behind it.
import { MonthAmount, SettlementMode } from '../types/cashflow';

/** The part of a mode's cashflow that isn't tied to an invoice. */
export interface CashflowExtra {
  mode: SettlementMode;
  /** Row label in the category table. */
  label: string;
  /** Amount per YYYY-MM. Negative when bills were paid out of an earlier month's petty cash. */
  byMonth: Map<string, number>;
}

interface Source {
  cashflowByMode?: { month: string; mode: SettlementMode; total: number }[];
  /** Both are null when they don't apply to the current filters or role. */
  creditNotesUnallocated?: MonthAmount[] | null;
  pettyCashReceived?: MonthAmount[] | null;
}

function addTo(map: Map<string, number>, month: string, value: number) {
  // Work in paise so repeated adds and subtracts cancel out exactly.
  map.set(month, Math.round(((map.get(month) ?? 0) + value) * 100) / 100);
}

export function cashflowExtras({ cashflowByMode, creditNotesUnallocated, pettyCashReceived }: Source): CashflowExtra[] {
  const extras: CashflowExtra[] = [];
  if (creditNotesUnallocated?.length) {
    const byMonth = new Map<string, number>();
    for (const r of creditNotesUnallocated) addTo(byMonth, r.month, Number(r.total));
    extras.push({ mode: 'credit_note', label: 'Credit notes (unallocated)', byMonth });
  }
  if (pettyCashReceived?.length) {
    // Bills paid from petty cash are already in the total, so only the rest of
    // the cash received is added. Paid + rest = received.
    const byMonth = new Map<string, number>();
    for (const r of pettyCashReceived) addTo(byMonth, r.month, Number(r.total));
    for (const r of cashflowByMode ?? []) {
      if (r.mode === 'petty_cash') addTo(byMonth, r.month, -Number(r.total));
    }
    extras.push({ mode: 'petty_cash', label: 'Petty cash (not paid to bills)', byMonth });
  }
  return extras;
}

/** Sum over an inclusive YYYY-MM range. */
export function extraTotal(extra: CashflowExtra, from: string, to: string): number {
  let sum = 0;
  for (const [month, value] of extra.byMonth) if (month >= from && month <= to) sum += value;
  return sum;
}
