/** Read models and actions for the staff console. */
import { withTx } from '../db/pool.ts';
import { trialBalance } from '../ledger/ledger.ts';
import { hashSecret, verifySecret } from '../lib/crypto.ts';
import { badRequest, forbidden, notFound, unauthorized } from '../lib/errors.ts';
import { me, ensureVirtualAccount, getUser, wallet } from './account.ts';
import { audit, notify, type Ctx } from './context.ts';
import { mapTx, reconcilePending, type TxRow } from './money.ts';

export type StaffRole = 'admin' | 'support' | 'compliance' | 'finance';
export interface Staff {
  id: string;
  role: StaffRole;
  name: string;
  email: string;
}

export function requireRole(staff: Staff, ...roles: StaffRole[]) {
  if (staff.role !== 'admin' && !roles.includes(staff.role)) forbiddenRole();
}
const forbiddenRole = () => {
  throw forbidden('Your role does not allow this action');
};

export async function createStaff(ctx: Ctx, input: { email: string; name: string; role: StaffRole; password: string }) {
  await ctx.db.query(
    `insert into staff_users (email, name, role, password_hash) values ($1,$2,$3,$4)
     on conflict (email) do update set name = excluded.name, role = excluded.role, password_hash = excluded.password_hash`,
    [input.email.toLowerCase(), input.name, input.role, await hashSecret(input.password)],
  );
}

export async function staffLogin(ctx: Ctx, email: string, password: string): Promise<Staff> {
  const { rows } = await ctx.db.query<Staff & { password_hash: string }>(
    'select id, email, name, role, password_hash from staff_users where email = $1',
    [email.toLowerCase()],
  );
  const staff = rows[0];
  if (!staff || !(await verifySecret(password, staff.password_hash))) throw unauthorized('Email or password is not correct');
  await audit(ctx.db, { actorType: 'staff', actorId: staff.id, action: 'staff.login' });
  return { id: staff.id, email: staff.email, name: staff.name, role: staff.role };
}

export async function overview(ctx: Ctx) {
  const q = (sql: string, params: unknown[] = []) => ctx.db.query(sql, params).then((r) => r.rows[0]);
  const [customers, liabilities, revenue, activity, queues] = await Promise.all([
    q(`select count(*)::int total,
              count(*) filter (where kyc_tier >= 1)::int verified,
              count(*) filter (where created_at > now() - interval '7 days')::int "newThisWeek",
              count(*) filter (where status = 'frozen')::int frozen
       from users`),
    q(`select coalesce(-sum(b.balance), 0)::text total from account_balances b
       join ledger_accounts a on a.id = b.account_id where a.user_id is not null and a.currency = 'NGN'`),
    q(`select coalesce(-sum(b.balance) filter (where a.code = 'NGN:fee_revenue'), 0)::text fees,
              coalesce(-sum(b.balance) filter (where a.code = 'NGN:bill_commission'), 0)::text commission
       from account_balances b join ledger_accounts a on a.id = b.account_id`),
    q(`select count(distinct user_id) filter (where type in ('withdrawal','transfer_out','bill_payment','deposit') and status = 'successful')::int "monthlyActiveMovers",
              count(*) filter (where status = 'successful')::int successful,
              count(*) filter (where status = 'failed')::int failed,
              count(*) filter (where status = 'pending')::int pending,
              coalesce(sum(amount) filter (where status = 'successful' and type <> 'transfer_in'), 0)::text volume
       from transactions where created_at > now() - interval '30 days'`),
    q(`select (select count(*) from kyc_checks where status = 'manual_review')::int "kycReview",
              (select count(*) from support_tickets where status in ('open'))::int "openTickets"`),
  ]);

  const daily = await ctx.db.query(
    `select to_char(d, 'YYYY-MM-DD') as day,
            coalesce(sum(t.amount) filter (where t.type = 'deposit'), 0)::text deposits,
            coalesce(sum(t.amount) filter (where t.type = 'withdrawal'), 0)::text withdrawals,
            coalesce(sum(t.amount) filter (where t.type = 'transfer_out'), 0)::text transfers,
            coalesce(sum(t.amount) filter (where t.type = 'bill_payment'), 0)::text bills,
            count(t.id)::int count
     from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d
     left join transactions t on date_trunc('day', t.created_at) = d and t.status = 'successful'
     group by d order by d`,
  );
  const billMix = await ctx.db.query(
    `select counterparty->>'category' as category, count(*)::int count, sum(amount)::text amount
     from transactions where type = 'bill_payment' and status = 'successful' and created_at > now() - interval '30 days'
     group by 1 order by sum(amount) desc`,
  );
  const tb = await trialBalance(ctx.db);
  return {
    customers,
    walletLiabilities: liabilities!.total,
    revenue,
    activity,
    queues,
    daily: daily.rows,
    billMix: billMix.rows,
    ledger: { balanced: tb.balanced, driftedAccounts: tb.driftedAccounts.length },
  };
}

export async function listCustomers(ctx: Ctx, opts: { search?: string; limit?: number; offset?: number }) {
  const search = opts.search?.trim() ? `%${opts.search.trim().toLowerCase()}%` : null;
  const { rows } = await ctx.db.query(
    `select u.id, u.first_name as "firstName", u.last_name as "lastName", u.phone, u.email, u.tag, u.status,
            u.kyc_tier as "kycTier", u.created_at as "createdAt",
            coalesce(-b.balance, 0)::text as balance,
            count(*) over()::int as total
     from users u
     left join ledger_accounts a on a.user_id = u.id and a.currency = 'NGN'
     left join account_balances b on b.account_id = a.id
     where $1::text is null or lower(u.first_name || ' ' || u.last_name) like $1 or u.phone like $1 or u.tag like $1
     order by u.created_at desc limit $2 offset $3`,
    [search, Math.min(opts.limit ?? 25, 100), opts.offset ?? 0],
  );
  return { items: rows.map(({ total: _t, ...r }) => r), total: rows[0]?.total ?? 0 };
}

export async function customerDetail(ctx: Ctx, userId: string) {
  const profile = await me(ctx, userId);
  const w = await wallet(ctx, userId);
  const txns = await ctx.db.query<TxRow>('select * from transactions where user_id = $1 order by created_at desc limit 50', [userId]);
  const kyc = await ctx.db.query(
    `select id, type, reference_last4 as "last4", status, reason, created_at as "createdAt" from kyc_checks where user_id = $1 order by created_at desc`,
    [userId],
  );
  const tickets = await ctx.db.query(
    `select id, subject, status, created_at as "createdAt" from support_tickets where user_id = $1 order by created_at desc`,
    [userId],
  );
  const auditRows = await ctx.db.query(
    `select action, actor_type as "actorType", created_at as "createdAt", data from audit_log
     where (actor_id = $1 or target_id = $1) order by created_at desc limit 30`,
    [userId],
  );
  return { profile, wallet: w, transactions: txns.rows.map(mapTx), kyc: kyc.rows, tickets: tickets.rows, audit: auditRows.rows };
}

export async function setCustomerStatus(ctx: Ctx, staff: Staff, userId: string, status: 'active' | 'frozen', reason: string) {
  requireRole(staff, 'compliance');
  if (!reason.trim()) throw badRequest('REASON_REQUIRED', 'Give a reason');
  await getUser(ctx.db, userId);
  await withTx(ctx.db, async (tx) => {
    await tx.query('update users set status = $2, updated_at = now() where id = $1', [userId, status]);
    await audit(tx, { actorType: 'staff', actorId: staff.id, action: `customer.${status === 'frozen' ? 'frozen' : 'unfrozen'}`, targetType: 'user', targetId: userId, data: { reason } });
    await notify(
      tx,
      userId,
      status === 'frozen' ? 'Account restricted' : 'Account restored',
      status === 'frozen' ? 'Some features are paused on your account. Contact support to learn more.' : 'Your account is fully active again.',
      'security',
    );
  });
  return customerDetail(ctx, userId);
}

export async function listTransactionsAll(ctx: Ctx, opts: { status?: string; type?: string; search?: string; limit?: number; offset?: number }) {
  const { rows } = await ctx.db.query(
    `select t.*, u.first_name || ' ' || u.last_name as customer, count(*) over()::int as total
     from transactions t join users u on u.id = t.user_id
     where ($1::text is null or t.status = $1) and ($2::text is null or t.type = $2)
       and ($3::text is null or t.reference ilike $3 or (u.first_name || ' ' || u.last_name) ilike $3)
     order by t.created_at desc limit $4 offset $5`,
    [opts.status ?? null, opts.type ?? null, opts.search ? `%${opts.search}%` : null, Math.min(opts.limit ?? 25, 100), opts.offset ?? 0],
  );
  return {
    items: rows.map((r) => ({ ...mapTx(r as TxRow), customer: r.customer as string, userId: r.user_id as string })),
    total: (rows[0]?.total as number) ?? 0,
  };
}

export async function ledgerView(ctx: Ctx) {
  const accounts = await ctx.db.query(
    `select a.code, a.name, a.type, a.currency, b.balance::text as balance
     from ledger_accounts a join account_balances b on b.account_id = a.id
     where a.user_id is null order by a.currency, a.type, a.code`,
  );
  const entries = await ctx.db.query(
    `select e.id, e.kind, e.description, e.created_at as "createdAt",
            json_agg(json_build_object('account', a.code, 'amount', p.amount::text) order by p.id) as postings
     from journal_entries e join postings p on p.entry_id = e.id join ledger_accounts a on a.id = p.account_id
     group by e.id order by e.created_at desc limit 40`,
  );
  return { trialBalance: await trialBalance(ctx.db), systemAccounts: accounts.rows, recentEntries: entries.rows };
}

export async function kycQueue(ctx: Ctx) {
  const { rows } = await ctx.db.query(
    `select k.id, k.type, k.reference_last4 as "last4", k.status, k.reason, k.created_at as "createdAt",
            u.id as "userId", u.first_name || ' ' || u.last_name as customer, u.phone
     from kyc_checks k join users u on u.id = k.user_id
     order by (k.status = 'manual_review') desc, k.created_at desc limit 100`,
  );
  return rows;
}

export async function decideKyc(ctx: Ctx, staff: Staff, checkId: string, decision: 'verified' | 'rejected', reason?: string) {
  requireRole(staff, 'compliance');
  const { rows } = await ctx.db.query<{ user_id: string; status: string; type: string }>(
    'select user_id, status, type from kyc_checks where id = $1',
    [checkId],
  );
  const check = rows[0];
  if (!check) throw notFound('KYC check');
  if (check.status !== 'manual_review') throw badRequest('NOT_IN_REVIEW', 'This check is not waiting for review');
  await withTx(ctx.db, async (tx) => {
    await tx.query('update kyc_checks set status = $2, reason = $3, reviewed_by = $4, updated_at = now() where id = $1', [
      checkId,
      decision,
      reason ?? null,
      staff.id,
    ]);
    if (decision === 'verified' && check.type === 'bvn') {
      await tx.query('update users set kyc_tier = greatest(kyc_tier, 1) where id = $1', [check.user_id]);
    }
    await notify(
      tx,
      check.user_id,
      decision === 'verified' ? 'BVN verified' : 'We could not verify your BVN',
      decision === 'verified' ? 'Your account is now Tier 1.' : (reason ?? 'Contact support for help.'),
      'account',
    );
    await audit(tx, { actorType: 'staff', actorId: staff.id, action: `kyc.${decision}`, targetType: 'kyc_check', targetId: checkId, data: { reason } });
  });
  if (decision === 'verified') await ensureVirtualAccount(ctx, await getUser(ctx.db, check.user_id));
  return kycQueue(ctx);
}

export async function listAllTickets(ctx: Ctx, status?: string) {
  const { rows } = await ctx.db.query(
    `select t.id, t.subject, t.category, t.status, t.priority, t.created_at as "createdAt", t.updated_at as "updatedAt",
            u.first_name || ' ' || u.last_name as customer, u.id as "userId",
            (select count(*) from support_messages m where m.ticket_id = t.id)::int as messages
     from support_tickets t join users u on u.id = t.user_id
     where $1::text is null or t.status = $1
     order by case t.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end, t.updated_at desc`,
    [status ?? null],
  );
  return rows;
}

export async function setTicketStatus(ctx: Ctx, staff: Staff, ticketId: string, status: string) {
  requireRole(staff, 'support');
  const { rowCount } = await ctx.db.query('update support_tickets set status = $2, updated_at = now() where id = $1', [ticketId, status]);
  if (!rowCount) throw notFound('Ticket');
  await audit(ctx.db, { actorType: 'staff', actorId: staff.id, action: 'ticket.status', targetType: 'ticket', targetId: ticketId, data: { status } });
}

export async function listFlags(ctx: Ctx) {
  const { rows } = await ctx.db.query(
    'select key, country, enabled, description, updated_at as "updatedAt" from feature_flags order by country, key',
  );
  return rows;
}

export async function setFlag(ctx: Ctx, staff: Staff, key: string, country: string, enabled: boolean) {
  requireRole(staff);
  const { rowCount } = await ctx.db.query('update feature_flags set enabled = $3, updated_at = now() where key = $1 and country = $2', [
    key,
    country,
    enabled,
  ]);
  if (!rowCount) throw notFound('Feature flag');
  await audit(ctx.db, { actorType: 'staff', actorId: staff.id, action: 'flag.changed', targetType: 'feature_flag', targetId: `${country}:${key}`, data: { enabled } });
  return listFlags(ctx);
}

export async function auditTrail(ctx: Ctx, limit = 100) {
  const { rows } = await ctx.db.query(
    `select l.id, l.actor_type as "actorType", l.actor_id as "actorId", l.action, l.target_type as "targetType",
            l.target_id as "targetId", l.data, l.created_at as "createdAt",
            coalesce(s.name, u.first_name || ' ' || u.last_name) as "actorName"
     from audit_log l
     left join staff_users s on l.actor_type = 'staff' and s.id::text = l.actor_id
     left join users u on l.actor_type = 'customer' and u.id::text = l.actor_id
     order by l.id desc limit $1`,
    [limit],
  );
  return rows;
}

export async function runReconciliation(ctx: Ctx, staff: Staff) {
  requireRole(staff, 'finance');
  const pending = await reconcilePending(ctx, 0);
  const tb = await trialBalance(ctx.db);
  await audit(ctx.db, { actorType: 'staff', actorId: staff.id, action: 'reconciliation.run', data: { ...pending, balanced: tb.balanced } });
  return { pending, trialBalance: tb };
}
