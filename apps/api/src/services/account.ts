import type { Queryable } from '../db/pool.ts';
import { withTx } from '../db/pool.ts';
import { walletBalance } from '../ledger/ledger.ts';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { audit, flagsFor, notify, type Ctx } from './context.ts';

/** Daily outgoing limits in kobo per KYC tier (CBN-style tiered accounts). */
export const TIER_LIMITS: Record<number, { dailyDebit: bigint; maxBalance: bigint | null; label: string }> = {
  0: { dailyDebit: 0n, maxBalance: 0n, label: 'Unverified' },
  1: { dailyDebit: 5_000_000n, maxBalance: 30_000_000n, label: 'Tier 1 · BVN verified' },
  2: { dailyDebit: 20_000_000n, maxBalance: 50_000_000n, label: 'Tier 2 · ID verified' },
  3: { dailyDebit: 500_000_000n, maxBalance: null, label: 'Tier 3 · Address verified' },
};

export interface UserRow {
  id: string;
  phone: string;
  email: string | null;
  first_name: string;
  last_name: string;
  tag: string | null;
  status: 'active' | 'frozen' | 'closed';
  kyc_tier: number;
  country: string;
  created_at: Date;
}

export async function getUser(q: Queryable, userId: string): Promise<UserRow> {
  const { rows } = await q.query<UserRow>('select * from users where id = $1', [userId]);
  if (!rows[0]) throw notFound('Account');
  return rows[0];
}

export async function usedToday(q: Queryable, userId: string): Promise<bigint> {
  const { rows } = await q.query<{ total: string }>(
    `select coalesce(sum(amount + fee), 0)::text total from transactions
     where user_id = $1 and type in ('withdrawal','transfer_out','bill_payment')
       and status in ('pending','successful')
       and created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'`,
    [userId],
  );
  return BigInt(rows[0]!.total);
}

/** Throws unless the customer may move `total` kobo out of their wallet right now. */
export async function assertCanDebit(q: Queryable, user: UserRow, total: bigint) {
  if (user.status !== 'active') throw forbidden('Your account is restricted. Contact support.');
  const limits = TIER_LIMITS[user.kyc_tier]!;
  if (user.kyc_tier < 1) throw new AppError(403, 'KYC_REQUIRED', 'Verify your BVN to send money and pay bills');
  const used = await usedToday(q, user.id);
  if (used + total > limits.dailyDebit) {
    throw new AppError(422, 'DAILY_LIMIT', 'This would go over your daily limit. Upgrade your account to raise it.', {
      remaining: (limits.dailyDebit - used).toString(),
    });
  }
}

export async function me(ctx: Ctx, userId: string) {
  const user = await getUser(ctx.db, userId);
  const kyc = await ctx.db.query<{ type: string; status: string; reason: string | null }>(
    `select distinct on (type) type, status, reason from kyc_checks where user_id = $1 order by type, created_at desc`,
    [userId],
  );
  const limits = TIER_LIMITS[user.kyc_tier]!;
  return {
    id: user.id,
    phone: user.phone,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    tag: user.tag,
    status: user.status,
    country: user.country,
    createdAt: user.created_at,
    kyc: {
      tier: user.kyc_tier,
      label: limits.label,
      checks: Object.fromEntries(kyc.rows.map((r) => [r.type, { status: r.status, reason: r.reason }])),
    },
    limits: {
      dailyDebit: limits.dailyDebit.toString(),
      usedToday: (await usedToday(ctx.db, userId)).toString(),
      maxBalance: limits.maxBalance?.toString() ?? null,
    },
  };
}

export async function updateProfile(ctx: Ctx, userId: string, input: { email?: string; tag?: string }) {
  if (input.tag !== undefined && !/^[a-z][a-z0-9_]{2,19}$/.test(input.tag)) {
    throw badRequest('INVALID_TAG', 'Tags are 3-20 lowercase letters, numbers or underscores');
  }
  try {
    await ctx.db.query(
      'update users set email = coalesce($2, email), tag = coalesce($3, tag), updated_at = now() where id = $1',
      [userId, input.email ?? null, input.tag ?? null],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw conflict('TAG_TAKEN', 'That tag is taken');
    throw err;
  }
  return me(ctx, userId);
}

export async function appConfig(ctx: Ctx, country = ctx.config.COUNTRY) {
  const features = await flagsFor(ctx.db, country);
  if (!ctx.providers.payments.canReceive) features['funding.bank'] = false;
  if (!ctx.providers.payments.canPayOut) features['withdrawals.bank'] = false;
  return {
    country,
    currency: 'NGN',
    sandbox: ctx.config.SANDBOX,
    features,
    kyc: { requiresBankAccount: ctx.providers.kyc.requiresBankAccount ?? false },
    support: { email: 'help@ruwa.app', phone: '+234 201 000 0000', hours: 'Every day, 7am – 10pm WAT' },
    howYourMoneyIsHeld:
      'Your naira balance is held for you by our licensed banking partner in a customer account kept separate from Ruwa’s own money. Ruwa records every naira you own in a double-entry ledger that is reconciled with the partner every day.',
  };
}

export async function verifyBvn(ctx: Ctx, userId: string, input: { bvn: string; dateOfBirth: string; bankCode?: string; accountNumber?: string }) {
  if (!/^\d{11}$/.test(input.bvn)) throw badRequest('INVALID_BVN', 'A BVN is 11 digits');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) throw badRequest('INVALID_DOB', 'Use the format YYYY-MM-DD');
  const user = await getUser(ctx.db, userId);
  if (user.kyc_tier >= 1) throw conflict('ALREADY_VERIFIED', 'Your BVN is already verified');

  const { kyc } = ctx.providers;
  if (kyc.requiresBankAccount && (!input.bankCode || !input.accountNumber)) {
    throw badRequest('BANK_ACCOUNT_REQUIRED', 'Enter a bank account linked to your BVN');
  }

  const checkId = await openBvnCheck(ctx, userId, input.bvn.slice(-4));
  let result: Awaited<ReturnType<typeof kyc.verifyBvn>>;
  try {
    result = await kyc.verifyBvn({
      bvn: input.bvn,
      firstName: user.first_name,
      lastName: user.last_name,
      dateOfBirth: input.dateOfBirth,
      customerRef: await customerRef(ctx, user),
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
    });
  } catch (err) {
    // The provider never took the check, so the customer can try again straight away.
    await ctx.db.query(`update kyc_checks set status = 'rejected', reason = 'Provider unavailable', updated_at = now() where id = $1 and status = 'pending'`, [checkId]);
    ctx.log.error({ err }, 'BVN check could not be started');
    throw new AppError(503, 'KYC_UNAVAILABLE', 'We cannot check BVNs right now. Try again shortly.');
  }

  if (result.result === 'pending') {
    await ctx.db.query('update kyc_checks set provider_ref = $2 where id = $1', [checkId, result.providerRef]);
    await audit(ctx.db, { actorType: 'customer', actorId: userId, action: 'kyc.bvn.pending', targetType: 'user', targetId: userId });
    return { status: 'pending' as const, reason: null, virtualAccount: null };
  }
  const status = result.result === 'match' ? 'verified' : result.result === 'review' ? 'manual_review' : 'rejected';
  await finishBvnCheck(ctx, userId, status, { providerRef: result.providerRef, reason: result.reason, actor: 'customer' });
  let virtualAccount = null;
  if (status === 'verified') {
    // The check itself passed, so a failure here is not the customer's problem: the worker tries again.
    virtualAccount = await ensureVirtualAccount(ctx, user).catch((err) => {
      ctx.log.error({ err, userId }, 'could not open an account number');
      return null;
    });
  }
  return { status, reason: result.reason ?? null, virtualAccount };
}

/** After this long without an answer the customer may submit their BVN again. */
const PENDING_KYC_MINUTES = 15;

async function openBvnCheck(ctx: Ctx, userId: string, last4: string): Promise<string> {
  return withTx(ctx.db, async (tx) => {
    await tx.query(
      `update kyc_checks set status = 'rejected', reason = 'No answer from the provider', updated_at = now()
       where user_id = $1 and type = 'bvn' and status = 'pending' and created_at < now() - make_interval(mins => $2)`,
      [userId, PENDING_KYC_MINUTES],
    );
    const { rows } = await tx.query<{ id: string }>(
      `insert into kyc_checks (user_id, type, reference_last4, status) values ($1,'bvn',$2,'pending')
       on conflict (user_id, type) where status = 'pending' do nothing returning id`,
      [userId, last4],
    );
    if (!rows[0]) throw conflict('KYC_PENDING', 'We are still checking your BVN. This usually takes a few minutes.');
    return rows[0].id;
  });
}

/**
 * Records the answer to a customer's latest BVN check. Safe to call again:
 * a repeat changes nothing. A pass also overrides an earlier automatic
 * rejection, because the provider's answers can arrive out of order, but it
 * never overrides a decision made by staff.
 */
export async function finishBvnCheck(
  ctx: Ctx,
  userId: string,
  status: 'verified' | 'rejected' | 'manual_review',
  extra: { providerRef?: string; reason?: string; actor: 'customer' | 'system' },
): Promise<boolean> {
  return withTx(ctx.db, async (tx) => {
    const { rows } = await tx.query<{ id: string; status: string; reviewed_by: string | null }>(
      `select id, status, reviewed_by from kyc_checks where user_id = $1 and type = 'bvn' order by created_at desc limit 1 for update`,
      [userId],
    );
    const check = rows[0];
    const open = check?.status === 'pending' || (status === 'verified' && check?.status === 'rejected' && !check.reviewed_by);
    if (!check || !open) return false;
    await tx.query('update kyc_checks set status = $2, reason = $3, provider_ref = coalesce($4, provider_ref), updated_at = now() where id = $1', [
      check.id,
      status,
      extra.reason ?? null,
      extra.providerRef ?? null,
    ]);
    if (status === 'verified') {
      await tx.query('update users set kyc_tier = greatest(kyc_tier, 1), updated_at = now() where id = $1', [userId]);
      await notify(tx, userId, 'BVN verified', 'Your account is now Tier 1.', 'account');
    } else if (status === 'manual_review') {
      await notify(tx, userId, 'We are checking your details', 'Our team will finish verifying your BVN within one working day.', 'account');
    } else if (extra.actor === 'system') {
      await notify(tx, userId, 'We could not verify your BVN', extra.reason ?? 'Check your details and try again.', 'account');
    }
    await audit(tx, { actorType: extra.actor, actorId: extra.actor === 'customer' ? userId : null, action: `kyc.bvn.${status}`, targetType: 'user', targetId: userId });
    return true;
  });
}

/** Applies a provider's later answer about one of its customers. */
export async function applyKycResult(ctx: Ctx, ref: string, passed: boolean, reason?: string) {
  const { rows } = await ctx.db.query<{ user_id: string }>('select user_id from provider_customers where provider = $1 and customer_ref = $2', [
    ctx.providers.kyc.name,
    ref,
  ]);
  if (!rows[0]) return;
  const userId = rows[0].user_id;
  await finishBvnCheck(ctx, userId, passed ? 'verified' : 'rejected', { reason, actor: 'system' });
  if (!passed) return;
  const user = await getUser(ctx.db, userId);
  if (user.kyc_tier >= 1) await ensureVirtualAccount(ctx, user);
}

/** Catches up on missed KYC webhooks and account numbers that failed to open. Run by the worker. */
export async function reconcileKyc(ctx: Ctx, olderThanSeconds = 60) {
  const { kyc } = ctx.providers;
  if (kyc.isIdentified) {
    const pending = await ctx.db.query<{ customer_ref: string }>(
      `select p.customer_ref from kyc_checks k join provider_customers p on p.user_id = k.user_id and p.provider = $1
       where k.type = 'bvn' and k.status = 'pending' and k.created_at < now() - make_interval(secs => $2) order by k.created_at limit 50`,
      [kyc.name, olderThanSeconds],
    );
    for (const { customer_ref: ref } of pending.rows) {
      try {
        if (await kyc.isIdentified(ref)) await applyKycResult(ctx, ref, true);
      } catch (err) {
        ctx.log.error({ err, customerRef: ref }, 'KYC lookup failed');
      }
    }
    // Still no answer: let the customer try again. A late pass is still honoured.
    const expired = await ctx.db.query<{ user_id: string }>(
      `select user_id from kyc_checks where type = 'bvn' and status = 'pending' and created_at < now() - make_interval(mins => $1) limit 50`,
      [PENDING_KYC_MINUTES],
    );
    for (const { user_id: id } of expired.rows) {
      await finishBvnCheck(ctx, id, 'rejected', { reason: 'We did not get an answer about your BVN. Please try again.', actor: 'system' });
    }
  }
  if (!ctx.providers.payments.canReceive) return;
  const missing = await ctx.db.query<UserRow>(
    `select u.* from users u left join virtual_accounts v on v.user_id = u.id
     where u.kyc_tier >= 1 and u.status = 'active' and v.user_id is null order by u.updated_at limit 50`,
  );
  for (const user of missing.rows) {
    try {
      await ensureVirtualAccount(ctx, user);
    } catch (err) {
      ctx.log.error({ err, userId: user.id }, 'could not open an account number');
    }
  }
}

type CustomerUser = Pick<UserRow, 'id' | 'first_name' | 'last_name' | 'phone'>;

/** The user's customer record at the KYC provider, created on first use. */
async function customerRef(ctx: Ctx, user: CustomerUser): Promise<string | undefined> {
  const { kyc } = ctx.providers;
  if (!kyc.ensureCustomer) return undefined;
  const { rows } = await ctx.db.query<{ customer_ref: string }>('select customer_ref from provider_customers where provider = $1 and user_id = $2', [
    kyc.name,
    user.id,
  ]);
  if (rows[0]) return rows[0].customer_ref;
  const created = await kyc.ensureCustomer({ userId: user.id, firstName: user.first_name, lastName: user.last_name, phone: user.phone });
  await ctx.db.query('insert into provider_customers (provider, user_id, customer_ref) values ($1,$2,$3) on conflict do nothing', [
    kyc.name,
    user.id,
    created.customerRef,
  ]);
  return created.customerRef;
}

export async function ensureVirtualAccount(ctx: Ctx, user: CustomerUser) {
  const find = () => ctx.db.query('select bank_name, account_number, account_name from virtual_accounts where user_id = $1', [user.id]);
  const existing = await find();
  if (existing.rows[0]) return mapVirtualAccount(existing.rows[0]);
  const { payments, kyc } = ctx.providers;
  if (!payments.canReceive) return null;
  const va = await payments.createVirtualAccount({
    userId: user.id,
    firstName: user.first_name,
    lastName: user.last_name,
    phone: user.phone,
    // Only useful when the same partner checked the customer's identity.
    customerRef: payments.name === kyc.name ? await customerRef(ctx, user) : undefined,
  });
  await ctx.db.query(
    `insert into virtual_accounts (user_id, bank_name, account_number, account_name, provider_ref)
     values ($1,$2,$3,$4,$5) on conflict (user_id) do nothing`,
    [user.id, va.bankName, va.accountNumber, va.accountName, va.providerRef],
  );
  return mapVirtualAccount((await find()).rows[0]);
}

const mapVirtualAccount = (r: { bank_name: string; account_number: string; account_name: string }) => ({
  bankName: r.bank_name,
  accountNumber: r.account_number,
  accountName: r.account_name,
});

export async function wallet(ctx: Ctx, userId: string) {
  const flags = await flagsFor(ctx.db, ctx.config.COUNTRY);
  const va = await ctx.db.query('select bank_name, account_number, account_name from virtual_accounts where user_id = $1', [userId]);
  const balances = [{ currency: 'NGN', available: (await walletBalance(ctx.db, userId, 'NGN')).toString() }];
  if (flags['wallet.usd']) balances.push({ currency: 'USD', available: (await walletBalance(ctx.db, userId, 'USD')).toString() });
  return { balances, virtualAccount: va.rows[0] ? mapVirtualAccount(va.rows[0]) : null };
}
