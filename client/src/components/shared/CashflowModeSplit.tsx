// Cashflow total split by how it was settled: online, cheque, cash, petty cash and
// credit note. Sits above the category table on the Cashflow (Payments) tab.
import { CashflowDrill, SettlementMode } from '../../types/cashflow';
import { formatINR } from '../../utils/formatters';
import CashflowAmount from './CashflowAmount';

export interface CashflowModeRow {
  month: string;
  mode: SettlementMode;
  total: number;
}

interface Props {
  rows: CashflowModeRow[];
  months: string[];
  monthLabel: (month: string) => string;
  onDrill: (drill: CashflowDrill) => void;
}

const MODES: { key: SettlementMode; label: string; hint?: string }[] = [
  { key: 'online', label: 'Online', hint: 'NEFT, RTGS, IMPS, UPI' },
  { key: 'cheque', label: 'Cheque' },
  { key: 'cash', label: 'Cash' },
  { key: 'petty_cash', label: 'Petty Cash' },
  { key: 'credit_note', label: 'Credit Note' },
];

export default function CashflowModeSplit({ rows, months, monthLabel, onDrill }: Props) {
  function amount(mode: SettlementMode, month: string): number {
    return rows.reduce(
      (sum, r) => (r.mode === mode && r.month === month ? sum + Number(r.total) : sum),
      0,
    );
  }

  const lines = MODES.map(m => {
    const values = months.map(month => amount(m.key, month));
    return { ...m, values, total: values.reduce((s, v) => s + v, 0) };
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
            <tr key={l.key}>
              <td className="px-4 py-2.5 font-medium text-gray-900 sticky left-0 bg-white z-10 whitespace-nowrap border-t border-gray-50">
                {l.label}
                {l.hint && <span className="ml-1.5 text-xs font-normal text-gray-400">{l.hint}</span>}
              </td>
              {l.values.map((v, i) => (
                <td key={months[i]} className="px-4 py-2.5 text-right text-gray-700 whitespace-nowrap border-t border-gray-50">
                  {v !== 0
                    ? <CashflowAmount onClick={() => onDrill({ from: months[i], to: months[i], mode: l.key })}>{formatINR(v)}</CashflowAmount>
                    : '—'}
                </td>
              ))}
              <td className="px-4 pl-6 py-2.5 text-right font-semibold text-gray-900 whitespace-nowrap sticky right-0 bg-white z-10 border-l border-t border-gray-100">
                <CashflowAmount onClick={l.total !== 0 ? () => onDrill({ ...allMonths, mode: l.key }) : undefined}>
                  {formatINR(l.total)}
                </CashflowAmount>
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
