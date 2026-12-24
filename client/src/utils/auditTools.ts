import { User } from '../types/user';

const AUDIT_LOGIN = 'ganjankumar';

/**
 * True for the one login (Audit, G.Anjan Kumar) that gets the tools released on
 * 2026-12-24. This only decides what to show; the server enforces it. Mirrors
 * server/src/middleware/auditTools.ts — keep the two in step.
 */
export function hasAuditTools(user: Pick<User, 'role' | 'name'> | null): boolean {
  return user?.role === 'ho' && user.name.toLowerCase().replace(/[^a-z]/g, '') === AUDIT_LOGIN;
}
