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
  return {
    country,
    currency: 'NGN',
    sandbox: ctx.config.SANDBOX,
    features: await flagsFor(ctx.db, country),
    support: { email: 'help@ruwa.app', phone: '+234 201 000 0000', hours: 'Every day, 7am – 10pm WAT' },
    howYourMoneyIsHeld:
      'Your naira balance is held for you by our licensed banking partner in a customer account kept separate from Ruwa’s own money. Ruwa records every naira you own in a double-entry ledger that is reconciled with the partner every day.',
  };
}

export async function verifyBvn(ctx: Ctx, userId: string, input: { bvn: string; dateOfBirth: string }) {
  if (!/^\d{11}$/.test(input.bvn)) throw badRequest('INVALID_BVN', 'A BVN is 11 digits');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dateOfBirth)) throw badRequest('INVALID_DOB', 'Use the format YYYY-MM-DD');
  const user = await getUser(ctx.db, userId);
  if (user.kyc_tier >= 1) throw conflict('ALREADY_VERIFIED', 'Your BVN is already verified');

  const result = await ctx.providers.kyc.verifyBvn({
    bvn: input.bvn,
    firstName: user.first_name,
    lastName: user.last_name,
    dateOfBirth: input.dateOfBirth,
  });
  const status = result.result === 'match' ? 'verified' : result.result === 'review' ? 'manual_review' : 'rejected';

  let virtualAccount = null;
  if (status === 'verified') virtualAccount = await ensureVirtualAccount(ctx, user);

  await withTx(ctx.db, async (tx) => {
    await tx.query(
      `insert into kyc_checks (user_id, type, reference_last4, status, provider_ref, reason) values ($1,'bvn',$2,$3,$4,$5)`,
      [userId, input.bvn.slice(-4), status, result.providerRef, result.reason ?? null],
    );
    if (status === 'verified') {
      await tx.query('update users set kyc_tier = greatest(kyc_tier, 1), updated_at = now() where id = $1', [userId]);
      await notify(tx, userId, 'BVN verified', 'Your account is now Tier 1. You can add money, send money and pay bills.', 'account');
    } else if (status === 'manual_review') {
      await notify(tx, userId, 'We are checking your details', 'Our team will finish verifying your BVN within one working day.', 'account');
    }
    await audit(tx, { actorType: 'customer', actorId: userId, action: `kyc.bvn.${status}`, targetType: 'user', targetId: userId });
  });

  return { status, reason: result.reason ?? null, virtualAccount };
}

export async function ensureVirtualAccount(ctx: Ctx, user: Pick<UserRow, 'id' | 'first_name' | 'last_name'>) {
  const existing = await ctx.db.query('select bank_name, account_number, account_name from virtual_accounts where user_id = $1', [user.id]);
  if (existing.rows[0]) return mapVirtualAccount(existing.rows[0]);
  const va = await ctx.providers.payments.createVirtualAccount({
    userId: user.id,
    firstName: user.first_name,
    lastName: user.last_name,
  });
  await ctx.db.query(
    `insert into virtual_accounts (user_id, bank_name, account_number, account_name, provider_ref)
     values ($1,$2,$3,$4,$5) on conflict (user_id) do nothing`,
    [user.id, va.bankName, va.accountNumber, va.accountName, va.providerRef],
  );
  return { bankName: va.bankName, accountNumber: va.accountNumber, accountName: va.accountName };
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
