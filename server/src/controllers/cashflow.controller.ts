// cashflow.controller.ts
// GET /api/cashflow?site=All&category=All&vendor= — ho + mgmt + project_manager
// Returns expenditure (by invoice_date month) and cashflow (by payment_date month).
// The Audit login also gets cashflowByMode (the same cashflow split by how it was settled), plus the
// unallocated credit notes and petty cash received that also count in the total.
// Those two are null when they don't apply to the filters.
//
// GET /api/cashflow/payments?from=YYYY-MM&to=YYYY-MM&mode=&group= (+ the filters above)
// Returns the individual payments behind one cashflow figure. Audit login only.

import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { scopedSites } from '../middleware/auth';
import { hasAuditTools } from '../middleware/auditTools';
import {
  CashflowFilters,
  SETTLEMENT_MODES,
  getCashflowModeTotals,
  getUnallocatedCreditNotes,
  getPettyCashReceived,
  getCashflowTotals,
  getExpenditureTotals,
  listCashflowPayments,
} from '../db/cashflow.queries';

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');

const paymentsQuerySchema = z.object({
  from: month,
  to: month,
  mode: z.enum(SETTLEMENT_MODES).optional(),
  group: z.string().optional(),
});

/** Reads the shared filters, or sends a 403 and returns null for a site outside the caller's scope. */
function readFilters(req: Request, res: Response): CashflowFilters | null {
  const site = (req.query.site as string) || 'All';
  // Project managers are hard-capped to their assigned sites; ho/mgmt are not.
  const allowedSites = scopedSites(req.user);
  if (allowedSites && site !== 'All' && !allowedSites.includes(site)) {
    res.status(403).json({ error: 'Forbidden', message: 'You are not assigned to this site' });
    return null;
  }
  return {
    site,
    category: (req.query.category as string) || 'All',
    vendor: (req.query.vendor as string) || '',
    creditNotesBy: hasAuditTools(req.user) ? 'note_date' : 'allocated_date',
    allowedSites,
  };
}

export async function getCashflow(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = readFilters(req, res);
    if (!filters) return;

    if (!hasAuditTools(req.user)) {
      const [expenditure, cashflow] = await Promise.all([getExpenditureTotals(filters), getCashflowTotals(filters)]);
      res.json({ expenditure, cashflow });
      return;
    }

    // Neither credit notes nor petty cash received has a category, and petty cash
    // received has no vendor.
    const noCategory = filters.category === 'All';
    const showPettyCash = noCategory && !filters.vendor;

    const [expenditure, cashflow, cashflowByMode, creditNotesUnallocated, pettyCashReceived] = await Promise.all([
      getExpenditureTotals(filters),
      getCashflowTotals(filters),
      getCashflowModeTotals(filters),
      noCategory ? getUnallocatedCreditNotes(filters) : null,
      showPettyCash ? getPettyCashReceived(filters) : null,
    ]);

    res.json({ expenditure, cashflow, cashflowByMode, creditNotesUnallocated, pettyCashReceived });
  } catch (err) {
    next(err);
  }
}

export async function getCashflowPayments(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = readFilters(req, res);
    if (!filters) return;

    res.json(await listCashflowPayments(filters, paymentsQuerySchema.parse(req.query)));
  } catch (err) {
    next(err);
  }
}
