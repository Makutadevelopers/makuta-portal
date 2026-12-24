// cashflow.routes.ts
// GET /api/cashflow          — ho + mgmt + project_manager
// GET /api/cashflow/payments — Audit login only

import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { requireAuditTools } from '../middleware/auditTools';
import { getCashflow, getCashflowPayments } from '../controllers/cashflow.controller';

const router = Router();

router.use(authenticate);
router.get('/', requireRole(['ho', 'mgmt', 'project_manager']), getCashflow);
router.get('/payments', requireAuditTools, getCashflowPayments);

export default router;
