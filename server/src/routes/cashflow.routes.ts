// cashflow.routes.ts
// GET /api/cashflow, /api/cashflow/payments — ho + mgmt + project_manager

import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/rbac';
import { getCashflow, getCashflowPayments } from '../controllers/cashflow.controller';

const router = Router();

router.use(authenticate);
router.get('/', requireRole(['ho', 'mgmt', 'project_manager']), getCashflow);
router.get('/payments', requireRole(['ho', 'mgmt', 'project_manager']), getCashflowPayments);

export default router;
