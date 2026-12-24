// auditTools.ts
// The tools released on 2026-12-24 (draft payments, bulk Mark as Not Paid, bank
// edit, GST split in Bulk Pay, full cashflow) are for one login only: the Audit
// user, G.Anjan Kumar. Other Head Office logins share the same 'ho' role, so the
// role alone can't tell them apart. The name comes from the signed token, and
// only the MD can change it (Employees).
// Mirrored in client/src/utils/auditTools.ts — keep the two in step.

import { Request, Response, NextFunction } from 'express';
import { JwtPayload } from './auth';

const AUDIT_LOGIN = 'ganjankumar';

export function hasAuditTools(user: Pick<JwtPayload, 'role' | 'name'> | undefined): boolean {
  return user?.role === 'ho' && user.name.toLowerCase().replace(/[^a-z]/g, '') === AUDIT_LOGIN;
}

/** Use after `authenticate`. */
export function requireAuditTools(req: Request, res: Response, next: NextFunction): void {
  if (!hasAuditTools(req.user)) {
    res.status(403).json({ error: 'Forbidden', message: 'This is available to the Audit login only' });
    return;
  }
  next();
}
