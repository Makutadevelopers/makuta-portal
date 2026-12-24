import { describe, it, expect } from 'vitest';
import { hasAuditTools } from '../middleware/auditTools';

describe('hasAuditTools', () => {
  it('accepts the Audit login however the name is spaced or punctuated', () => {
    for (const name of ['G.Anjan Kumar', 'G Anjan Kumar', 'g. anjan kumar ']) {
      expect(hasAuditTools({ role: 'ho', name })).toBe(true);
    }
  });

  it('rejects other Head Office logins, other roles and no user', () => {
    expect(hasAuditTools({ role: 'ho', name: 'Raju S' })).toBe(false);
    expect(hasAuditTools({ role: 'ho', name: 'Anjan Kumar' })).toBe(false);
    expect(hasAuditTools({ role: 'mgmt', name: 'G.Anjan Kumar' })).toBe(false);
    expect(hasAuditTools(undefined)).toBe(false);
  });
});
