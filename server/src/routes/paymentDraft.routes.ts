// paymentDraft.routes.ts
// Mounted at /api/payment-drafts in index.ts.
// GET    /            — HO + MD (read only: every HO login needs to know what a draft holds back)
// POST   /            — Audit login only (save a payment as a draft)
// PATCH  /:id         — Audit login only (correct the reference, date or bank)
// POST   /:id/submit  — Audit login only (seen on the bank statement → record payment)
// DELETE /:id         — Audit login only (discard)

import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { requireAuditTools } from '../middleware/auditTools';
import {
  listPaymentDrafts, createPaymentDraft, updatePaymentDraft, submitPaymentDraft, discardPaymentDraft,
} from '../controllers/paymentDraft.controller';

const router = Router();

router.use(authenticate);

router.get('/', requireRole(['ho', 'mgmt']), listPaymentDrafts);
router.post('/', requireAuditTools, createPaymentDraft);
router.patch('/:id', requireAuditTools, updatePaymentDraft);
router.post('/:id/submit', requireAuditTools, submitPaymentDraft);
router.delete('/:id', requireAuditTools, discardPaymentDraft);

export default router;
