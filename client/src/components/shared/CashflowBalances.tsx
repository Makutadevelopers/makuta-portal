// Running balances shown with the Cashflow (Payments) totals: credit notes
// (received, allocated, unallocated) and petty cash (received, spent, left).
// These explain where the money stands; they are not added to the cashflow total,
// which already counts credit notes when allocated and petty cash when it pays a bill.
import { CashflowMovement } from '../../types/cashflow';
import { formatINR } from '../../utils/formatters';

interface Line {
  kind: string;
  label: string;
  /** +1 adds to the balance, -1 reduces it. */
  sign: 1 | -1;
}

interface BalanceTableProps {
  title: string;
  openingLabel: string;
  closingLabel: string;
  lines: Line[];
  movements: CashflowMovement[];
  months: string[];
  monthLabel: (month: string) => string;
}

const CREDIT_NOTE_LINES: Line[] = [
  { kind: 'received', label: 'Total credit notes', sign: 1 },
  { kind: 'allocated', label: 'Less: allocated to invoices', sign: -1 },
];

const PETTY_CASH_LINES: Line[] = [
  { kind: 'received', label: 'Total received', sign: 1 },
  { kind: 'bills', label: 'Less: paid against bills', sign: -1 },
  { kind: 'other', label: 'Less: other expenses', sign: -1 },
];

const labelCell = 'px-4 py-2.5 text-left sticky left-0 z-10 whitespace-nowrap';
const valueCell = 'px-4 py-2.5 text-right whitespace-nowrap';
const totalCell = 'px-4 pl-6 py-2.5 text-right sticky right-0 z-10 border-l whitespace-nowrap';

function BalanceTable({ title, openingLabel, closingLabel, lines, movements, months, monthLabel }: BalanceTableProps) {
  const sum = (kind: string, inRange: (month: string) => boolean) =>
    movements.reduce((s, r) => (r.kind === kind && inRange(r.month) ? s + Number(r.total) : s), 0);
  const balance = (inRange: (month: string) => boolean) =>
    lines.reduce((s, l) => s + l.sign * sum(l.kind, inRange), 0);

  const first = months[0];
  const last = months[months.length - 1];
  const show = (v: number) => (Math.round(v) !== 0 ? formatINR(v) : '—');

  return (
    <div className="bg-white rounded-xl border border-gray-100 overflow-x-auto mb-4">
      <table className="w-full text-[13px] border-separate border-spacing-0">
        <thead>
          <tr className="font-medium text-gray-500">
            <th className={`${labelCell} font-medium bg-gray-50 border-b border-gray-200`}>{title}</th>
            {months.map(m => (
              <th key={m} className={`${valueCell} font-medium bg-gray-50 border-b border-gray-200`}>{monthLabel(m)}</th>
            ))}
            <th className={`${totalCell} font-medium text-gray-900 bg-gray-50 border-b border-gray-200`}>Total</th>
          </tr>
        </thead>
        <tbody>
          <tr className="text-gray-500">
            <td className={`${labelCell} bg-white`}>{openingLabel}</td>
            {months.map(m => <td key={m} className={valueCell}>{show(balance(x => x < m))}</td>)}
            <td className={`${totalCell} bg-white border-gray-100`}>{show(balance(x => x < first))}</td>
          </tr>
          {lines.map(l => (
            <tr key={l.kind}>
              <td className={`${labelCell} font-medium text-gray-900 bg-white border-t border-gray-50`}>{l.label}</td>
              {months.map(m => (
                <td key={m} className={`${valueCell} text-gray-700 border-t border-gray-50`}>{show(sum(l.kind, x => x === m))}</td>
              ))}
              <td className={`${totalCell} font-semibold text-gray-900 bg-white border-t border-gray-100`}>
                {show(sum(l.kind, x => x >= first && x <= last))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-gray-900">
            <td className={`${labelCell} font-medium bg-gray-50 border-t-2 border-gray-200`}>{closingLabel}</td>
            {months.map(m => (
              <td key={m} className={`${valueCell} bg-gray-50 border-t-2 border-gray-200`}>{formatINR(balance(x => x <= m))}</td>
            ))}
            <td className={`${totalCell} font-bold bg-gray-50 border-t-2 border-gray-200`}>{formatINR(balance(x => x <= last))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

interface Props {
  creditNotes?: CashflowMovement[] | null;
  pettyCash?: CashflowMovement[] | null;
  months: string[];
  monthLabel: (month: string) => string;
}

export default function CashflowBalances({ creditNotes, pettyCash, months, monthLabel }: Props) {
  return (
    <>
      {creditNotes && creditNotes.length > 0 && (
        <BalanceTable
          title="Credit notes"
          openingLabel="Unallocated from earlier months"
          closingLabel="Unallocated balance"
          lines={CREDIT_NOTE_LINES}
          movements={creditNotes}
          months={months}
          monthLabel={monthLabel}
        />
      )}
      {pettyCash && pettyCash.length > 0 && (
        <BalanceTable
          title="Petty cash"
          openingLabel="Balance from earlier months"
          closingLabel="Balance left"
          lines={PETTY_CASH_LINES}
          movements={pettyCash}
          months={months}
          monthLabel={monthLabel}
        />
      )}
    </>
  );
}
