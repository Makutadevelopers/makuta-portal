// paymentDraft.controller.ts
// Draft payments: saved when a cheque / transfer is issued, submitted once it
// appears on the bank statement. A draft changes no invoice status or balance;
// it only holds its amount back so the invoice can't be paid twice. Submitting
// goes through the same validation and writes as Bulk Pay.

import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db/query';
import { logAudit } from '../services/audit.service';
import {
  auditGstSplits, bulkPayFields, isoDate, prepareBulkPayment, writeBulkPayment,
} from './reconciliation.controller';
import {
  DraftHeader, DraftLine, deleteDraft, insertDraft, listDrafts, lockDraft, updateDraftDetails,
} from '../db/paymentDraft.queries';

const createDraftSchema = bulkPayFields
  .refine(d => d.txn_type.trim().toLowerCase() !== 'cash', {
    path: ['txn_type'],
    message: 'Cash payments never reach the bank statement. Record them directly.',
  })
  .refine(d => new Set(d.allocations.map(a => a.invoice_id)).size === d.allocations.length, {
    path: ['allocations'],
    message: 'The same invoice is listed twice',
  })
  .refine(d => d.allocations.every(a => !a.gst_tds_pct), {
    path: ['allocations'],
    message: 'GST-TDS is not supported on draft payments',
  });

const detailsSchema = z.object({
  txn_ref: z.string().trim().max(100).nullable(),
  txn_date: isoDate,
  bank: z.string().trim().max(100).nullable(),
});

const submitSchema = detailsSchema.extend({
  txn_ref: z.string().trim().min(1, 'Enter the cheque / transaction reference from the bank statement').max(100),
});

const NOT_FOUND = {
  ok: false as const,
  status: 404,
  body: { error: 'Not Found', message: 'This draft was already submitted or discarded. Refresh the page.' },
};

const rupees = (n: number): string => `₹${n.toLocaleString('en-IN')}`;

function describe(d: DraftHeader, count: number): string {
  return `${d.txn_type}${d.txn_ref ? ` ${d.txn_ref}` : ''} ${rupees(d.txn_amount)} across ${count} invoice(s)`;
}

// A single-invoice draft is logged against that invoice so it shows in its history.
function audit(userId: string, action: string, draftId: string, draft: DraftHeader, lines: DraftLine[]): Promise<void> {
  return logAudit({
    userId,
    action,
    invoiceId: lines.length === 1 ? lines[0].invoice_id : undefined,
    metadata: {
      draftId, txn_type: draft.txn_type, txn_ref: draft.txn_ref, txn_amount: draft.txn_amount,
      txn_date: draft.txn_date, bank: draft.bank, lines,
    },
  }).catch(err => console.error('[audit] payment draft log failed:', err));
}

function parseId(req: Request, res: Response): string | null {
  const parsed = z.string().uuid().safeParse(req.params.id);
  if (parsed.success) return parsed.data;
  res.status(400).json({ error: 'Bad Request', message: 'Invalid draft id' });
  return null;
}

export async function listPaymentDrafts(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json(await listDrafts());
  } catch (err) {
    next(err);
  }
}

export async function createPaymentDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const data = createDraftSchema.parse(req.body);
    const userId = req.user!.id;
    const header: DraftHeader = {
      txn_type: data.txn_type,
      txn_ref: data.txn_ref?.trim() || null,
      txn_amount: data.txn_amount,
      txn_date: data.txn_date,
      bank: data.bank ?? null,
      remarks: data.remarks ?? null,
    };

    const result = await withTransaction(async (tx) => {
      const check = await prepareBulkPayment(tx, data);
      if (!check.ok) return check;
      const lines: DraftLine[] = check.prepared.map((p, i) => ({
        invoice_id: p.invoice.id,
        amount: p.amount,
        tds_pct: p.tdsPctVal,
        tds_amount: p.tdsAmount,
        gst_added_pct: p.gstAddedPctVal,
        gst_added_amount: p.gstAddedAmount,
        included_gst_pct: data.allocations[i].included_gst_pct ?? 0,
      }));
      const id = await insertDraft(tx, header, lines, userId);
      return { ok: true as const, id, lines };
    });

    if (!result.ok) {
      res.status(result.status).json(result.body);
      return;
    }
    await audit(userId, `Saved draft payment: ${describe(header, result.lines.length)}`, result.id, header, result.lines);
    res.status(201).json({ id: result.id });
  } catch (err) {
    next(err);
  }
}

export async function updatePaymentDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = parseId(req, res);
    if (!id) return;
    const input = detailsSchema.parse(req.body);
    const details = { ...input, txn_ref: input.txn_ref || null, bank: input.bank || null };
    const userId = req.user!.id;

    const draft = await withTransaction(async (tx) => {
      const found = await lockDraft(tx, id);
      if (found) await updateDraftDetails(tx, id, details);
      return found;
    });
    if (!draft) {
      res.status(NOT_FOUND.status).json(NOT_FOUND.body);
      return;
    }
    const updated = { ...draft, ...details };
    await audit(userId, `Updated draft payment: ${describe(updated, draft.lines.length)}`, id, updated, draft.lines);
    res.json({ id });
  } catch (err) {
    next(err);
  }
}

export async function submitPaymentDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = parseId(req, res);
    if (!id) return;
    const input = submitSchema.parse(req.body);
    const details = { ...input, bank: input.bank || null };
    const userId = req.user!.id;

    const result = await withTransaction(async (tx) => {
      const draft = await lockDraft(tx, id);
      if (!draft) return NOT_FOUND;

      const data = {
        ...draft,
        ...details,
        allocations: draft.lines.map(l => ({
          invoice_id: l.invoice_id,
          amount: l.amount,
          tds_pct: l.tds_pct,
          gst_added_pct: l.gst_added_pct,
          included_gst_pct: l.included_gst_pct,
        })),
      };
      const check = await prepareBulkPayment(tx, data, id);
      if (!check.ok) return check;

      // The amounts follow the invoice's basic value. If someone edited the
      // invoice since, record nothing the user hasn't seen.
      const changed = check.prepared.find((p, i) =>
        Math.abs(p.tdsAmount - draft.lines[i].tds_amount) >= 0.01 ||
        Math.abs(p.gstAddedAmount - draft.lines[i].gst_added_amount) >= 0.01);
      if (changed) {
        return {
          ok: false as const,
          status: 409,
          body: {
            error: 'Conflict',
            message: `Invoice ${changed.invoice.invoice_no} was changed after this draft was saved, so its TDS or GST is different now. Discard the draft and enter the payment again.`,
          },
        };
      }

      const written = await writeBulkPayment(tx, data, check.prepared, userId, { bankConfirmed: true });
      await deleteDraft(tx, id);
      return { ok: true as const, draft: { ...draft, ...details }, ...written };
    });

    if (!result.ok) {
      res.status(result.status).json(result.body);
      return;
    }
    const { draft } = result;
    await audit(userId, `Submitted draft payment after bank confirmation: ${describe(draft, draft.lines.length)}`, id, draft, draft.lines);
    await auditGstSplits(result.splitsSaved, userId);
    res.json({ allocations: result.allocations });
  } catch (err) {
    next(err);
  }
}

export async function discardPaymentDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = parseId(req, res);
    if (!id) return;
    const userId = req.user!.id;
    const draft = await withTransaction(async (tx) => {
      const found = await lockDraft(tx, id);
      if (found) await deleteDraft(tx, id);
      return found;
    });
    if (!draft) {
      res.status(NOT_FOUND.status).json(NOT_FOUND.body);
      return;
    }
    await audit(userId, `Discarded draft payment: ${describe(draft, draft.lines.length)}`, id, draft, draft.lines);
    res.json({ id });
  } catch (err) {
    next(err);
  }
}
