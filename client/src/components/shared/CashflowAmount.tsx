// A figure in the cashflow tables. With onClick it opens the payments behind it.
import { ReactNode } from 'react';

interface Props {
  children: ReactNode;
  onClick?: () => void;
}

export default function CashflowAmount({ children, onClick }: Props) {
  if (!onClick) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={onClick}
      title="See the payments"
      className="hover:text-blue-600 hover:underline focus-visible:text-blue-600 focus-visible:underline"
    >
      {children}
    </button>
  );
}
