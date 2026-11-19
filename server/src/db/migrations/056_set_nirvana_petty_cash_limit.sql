-- 056_set_nirvana_petty_cash_limit.sql
-- The MD asked (2026-11-19) for Nirvana's site accountants to be able to pay
-- invoices of up to ₹5,00,000 from petty cash. The per-project cap already
-- exists (055, editable in Project Master); Nirvana was still on the ₹50,000
-- default (NULL), so this sets it once.
--
-- Human edits are final: only fills the limit if nobody has set one by hand.
-- If HO/MD already set a value in Project Master, this is a no-op and that
-- value stands. Anyone can change it afterwards in Project Master as usual.

WITH updated AS (
  UPDATE sites
     SET petty_cash_payment_limit = 500000,
         updated_at = NOW()
   WHERE LOWER(name) = 'nirvana'
     AND petty_cash_payment_limit IS NULL
  RETURNING id, name
)
-- Same audit entry Project Master writes (sites.service.ts setPettyCashLimit),
-- with no user since this came from a migration rather than a login.
INSERT INTO audit_logs (user_id, action, metadata)
SELECT NULL,
       'Set petty cash payment limit for "' || name || '" to ₹5,00,000 (migration 056, requested by MD)',
       jsonb_build_object('siteId', id, 'name', name, 'pettyCashPaymentLimit', 500000, 'source', 'migration 056')
  FROM updated;
