// paymentDraft.routes.ts
// Mounted at /api/payment-drafts in index.ts.
// GET    /            — HO + MD (payments waiting for bank confirmation)
// POST   /            — HO only (save a payment as a draft)
// PATCH  /:id         — HO only (correct the reference, date or bank)
// POST   /:id/submit  — HO only (seen on the bank statement → record payment)
// DELETE /:id         — HO only (discard)

import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import {
  listPaymentDrafts, createPaymentDraft, updatePaymentDraft, submitPaymentDraft, discardPaymentDraft,
} from '../controllers/paymentDraft.controller';

const router = Router();

router.use(authenticate);

router.get('/', requireRole(['ho', 'mgmt']), listPaymentDrafts);
router.post('/', requireRole(['ho']), createPaymentDraft);
router.patch('/:id', requireRole(['ho']), updatePaymentDraft);
router.post('/:id/submit', requireRole(['ho']), submitPaymentDraft);
router.delete('/:id', requireRole(['ho']), discardPaymentDraft);

export default router;
