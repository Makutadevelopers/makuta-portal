import { describe, it, expect } from 'vitest';
import { splitInclusiveGst, lacksGstSplit } from '../utils/gst';

describe('splitInclusiveGst', () => {
  it('takes the basic value out of a GST-inclusive total', () => {
    expect(splitInclusiveGst(118000, 18)).toEqual({ baseAmount: 100000, cgstPct: 9, sgstPct: 9, igstPct: 0 });
  });

  it('gives TDS on the basic value, not the total', () => {
    const { baseAmount } = splitInclusiveGst(87950, 18);
    expect(baseAmount).toBe(74533.9);
    expect(Math.round(baseAmount * 1) / 100).toBe(745.34);
  });

  it('uses IGST only for a vendor registered outside Telangana', () => {
    expect(splitInclusiveGst(118, 18, '29AABCS1429B1Z5').igstPct).toBe(18);
    expect(splitInclusiveGst(118, 18, '36AABCS1429B1Z5').cgstPct).toBe(9);
    expect(splitInclusiveGst(118, 18, null).cgstPct).toBe(9);
  });

  it('keeps half rates exact for 5% GST', () => {
    expect(splitInclusiveGst(105, 5)).toEqual({ baseAmount: 100, cgstPct: 2.5, sgstPct: 2.5, igstPct: 0 });
  });
});

describe('lacksGstSplit', () => {
  const flat = { invoice_amount: '118.00', base_amount: '118.00', cgst_pct: '0.00', sgst_pct: '0.00', igst_pct: '0.00' };
  it('is true for a flat total or a missing base', () => {
    expect(lacksGstSplit(flat)).toBe(true);
    expect(lacksGstSplit({ ...flat, base_amount: null })).toBe(true);
  });
  it('is false once a split or an additional charge is recorded', () => {
    expect(lacksGstSplit({ ...flat, base_amount: '100.00', cgst_pct: '9.00', sgst_pct: '9.00' })).toBe(false);
    expect(lacksGstSplit({ ...flat, base_amount: '100.00' })).toBe(false);
  });
});
