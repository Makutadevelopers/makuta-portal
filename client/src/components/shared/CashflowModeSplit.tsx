// Cashflow total split by how it was settled: online, cheque, cash, petty cash and
// credit note. Sits above the category table on the Cashflow (Payments) tab.
// Credit notes and petty cash count in full, with their two parts shown inside
// the amount; only the part that settled invoices has payments to open.
import { CashflowDrill, SettlementMode } from '../../types/cashflow';
import { CashflowExtra, extraTotal } from '../../utils/cashflow';
import { formatINR } from '../../utils/formatters';
import CashflowAmount from './CashflowAmount';

export interface CashflowModeRow {
  month: string;
  mode: SettlementMode;
  total: number;
}

interface Props {
  rows: CashflowModeRow[];
  /** Credit notes and petty cash that count in the total without an invoice. */
  extras: CashflowExtra[];
  months: string[];
  monthLabel: (month: string) => string;
  onDrill: (drill: CashflowDrill) => void;
}

const MODES: { key: SettlementMode; label: string; hint?: string }[] = [
  { key: 'online', label: 'Online', hint: 'NEFT, RTGS, IMPS, UPI' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'cash', label: 'Cash' },
  { key: 'petty_cash', label: 'Petty Cash', hint: 'total received' },
  { key: 'credit_note', label: 'Credit Note', hint: 'total' },
];

// What the two parts of a full amount are called: settled invoices, and the rest.
const PART_LABELS: Partial<Record<SettlementMode, [string, string]>> = {
  petty_cash: ['Paid', 'Balance'],
  credit_note: ['Allocated', 'Unallocated'],
};

export default function CashflowModeSplit({ rows, extras, months, monthLabel, onDrill }: Props) {
  function amount(mode: SettlementMode, month: string): number {
    return rows.reduce(
      (sum, r) => (r.mode === mode && r.month === month ? sum + Number(r.total) : sum),
      0,
    );
  }

  // One amount: plain when it is all payments, or with its two parts underneath.
  function cell(mode: SettlementMode, range: { from: string; to: string }, total: number, settled: number, rest: number, hasParts: boolean) {
    const open = settled !== 0 ? () => onDrill({ ...range, mode }) : undefined;
    if (!hasParts) return total !== 0 ? <CashflowAmount onClick={open}>{formatINR(total)}</CashflowAmount> : '—';
    const [settledLabel, restLabel] = PART_LABELS[mode] ?? ['', ''];
    return (
      <>
        {total !== 0 ? formatINR(total) : '—'}
        {(settled !== 0 || rest !== 0) && (
          <div className="mt-1 space-y-0.5 text-[11px] font-normal text-gray-500">
            <div><CashflowAmount onClick={open}>{settledLabel} {formatINR(settled)}</CashflowAmount></div>
            <div>{restLabel} {formatINR(rest)}</div>
          </div>
        )}
      </>
    );
  }

  const lines = MODES.map(m => {
    const extra = extras.find(e => e.mode === m.key);
    const settled = months.map(month => amount(m.key, month));
    const rest = months.map(month => (extra ? extraTotal(extra, month, month) : 0));
    const values = settled.map((v, i) => v + rest[i]);
    const sum = (list: number[]) => list.reduce((s, v) => s + v, 0);
    return {
      ...m,
      hint: m.key in PART_LABELS && !extra ? undefined : m.hint,
      hasParts: !!extra,
      settled, rest, values,
      settledTotal: sum(settled), restTotal: sum(rest), total: sum(values),
    };
  });
  const monthTotals = months.map((_, i) => lines.reduce((s, l) => s + l.values[i], 0));
  const grandTotal = monthTotals.reduce((s, v) => s + v, 0);
  const allMonths = { from: months[0], to: months[months.length - 1] };

  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto mb-4">
      <table className="w-full text-[13px] border-separate border-spacing-0">
        <thead>
          <tr>
            <th className="px-4 py-2.5 text-left font-medium text-gray-500 sticky left-0 bg-gray-50 z-10 border-b border-gray-200 whitespace-nowrap">
              Paid by
            </th>
            {months.map(m => (
              <th key={m} className="px-4 py-2.5 text-right font-medium text-gray-500 bg-gray-50 border-b border-gray-200 whitespace-nowrap">
                {monthLabel(m)}
              </th>
            ))}
            <th className="px-4 pl-6 py-2.5 text-right font-medium text-gray-900 sticky right-0 bg-gray-50 z-10 border-l border-b border-gray-200 whitespace-nowrap">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map(l => (
            <tr key={l.key} className="align-top">
              <td className="px-4 py-2.5 font-medium text-gray-900 sticky left-0 bg-white z-10 whitespace-nowrap border-t border-gray-50">
                {l.label}
                {l.hint && <span className="ml-1.5 text-xs font-normal text-gray-400">{l.hint}</span>}
              </td>
              {l.values.map((v, i) => (
                <td key={months[i]} className="px-4 py-2.5 text-right text-gray-700 whitespace-nowrap border-t border-gray-50">
                  {cell(l.key, { from: months[i], to: months[i] }, v, l.settled[i], l.rest[i], l.hasParts)}
                </td>
              ))}
              <td className="px-4 pl-6 py-2.5 text-right font-semibold text-gray-900 whitespace-nowrap sticky right-0 bg-white z-10 border-l border-t border-gray-100">
                {cell(l.key, allMonths, l.total, l.settledTotal, l.restTotal, l.hasParts)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td className="px-4 py-2.5 font-medium text-gray-900 sticky left-0 bg-gray-50 z-10 border-t-2 border-gray-200 whitespace-nowrap">
              Total
            </td>
            {monthTotals.map((t, i) => (
              <td key={months[i]} className="px-4 py-2.5 text-right font-semibold text-gray-900 bg-gray-50 border-t-2 border-gray-200 whitespace-nowrap">
                <CashflowAmount onClick={t !== 0 ? () => onDrill({ from: months[i], to: months[i] }) : undefined}>
                  {formatINR(t)}
                </CashflowAmount>
              </td>
            ))}
            <td className="px-4 pl-6 py-2.5 text-right font-bold text-gray-900 sticky right-0 bg-gray-50 z-10 border-l border-t-2 border-gray-200 whitespace-nowrap">
              <CashflowAmount onClick={() => onDrill(allMonths)}>{formatINR(grandTotal)}</CashflowAmount>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
