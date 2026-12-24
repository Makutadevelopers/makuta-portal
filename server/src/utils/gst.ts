// gst.ts
// Pull the basic (pre-GST) value out of an invoice total that already
// includes GST. Used at payment time for invoices saved without a GST split,
// so TDS lands on the basic value (Sec. 194C) and not on the total.

export interface GstSplit {
  baseAmount: number;
  cgstPct: number;
  sgstPct: number;
  igstPct: number;
}

// First two digits of a GSTIN are the state code; the company is in Telangana.
const HOME_STATE_CODE = '36';

// A vendor registered in another state charges IGST; everyone else (including
// vendors with no GSTIN on record) is treated as local: CGST + SGST, half each.
export function splitInclusiveGst(total: number, gstPct: number, vendorGstin?: string | null): GstSplit {
  const baseAmount = Math.round((total / (1 + gstPct / 100)) * 100) / 100;
  const stateCode = vendorGstin?.trim().slice(0, 2) ?? '';
  const interState = /^\d{2}$/.test(stateCode) && stateCode !== HOME_STATE_CODE;
  if (interState) return { baseAmount, cgstPct: 0, sgstPct: 0, igstPct: gstPct };
  return { baseAmount, cgstPct: gstPct / 2, sgstPct: gstPct / 2, igstPct: 0 };
}

// True when an invoice carries no GST breakup: no tax rates, and a basic value
// that is missing or simply equal to the total.
export function lacksGstSplit(inv: {
  invoice_amount: string | number;
  base_amount: string | number | null;
  cgst_pct: string | number;
  sgst_pct: string | number;
  igst_pct: string | number;
}): boolean {
  const rates = Number(inv.cgst_pct) + Number(inv.sgst_pct) + Number(inv.igst_pct);
  return rates === 0 && Number(inv.base_amount ?? inv.invoice_amount) === Number(inv.invoice_amount);
}
