export interface PaymentDraftLine {
  invoice_id: string;
  invoice_no: string | null;
  vendor_name: string;
  site: string;
  invoice_deleted: boolean;
  amount: number;
  tds_pct: number;
  tds_amount: number;
  gst_added_pct: number;
  gst_added_amount: number;
  included_gst_pct: number;
}

// A payment saved before it shows on the bank statement. It changes no invoice
// status or balance until it is submitted.
export interface PaymentDraft {
  id: string;
  txn_type: string;
  txn_ref: string | null;
  txn_amount: number;
  txn_date: string;
  bank: string | null;
  remarks: string | null;
  created_at: string;
  created_by_name: string | null;
  lines: PaymentDraftLine[];
}

export interface PaymentDraftDetails {
  txn_ref: string | null;
  txn_date: string;
  bank: string | null;
}
