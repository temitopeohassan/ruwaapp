/**
 * Money movements: deposits, withdrawals, transfers and bill payments.
 *
 * Pattern for anything that leaves Ruwa through a partner:
 *   1. In one DB transaction: check limits, write a pending transaction and
 *      debit the wallet into a clearing account. Funds are now reserved.
 *   2. Call the partner with our own reference (outside the DB transaction).
 *   3. Settle: success moves clearing -> settlement bank; failure reverses the
 *      debit. Settlement is idempotent and can be driven by the API call, a
 *      webhook, or the reconciliation worker, whichever arrives first.
 */
import { feeFromBps, formatMinor } from '@ruwa/money';
import { withTx, type Queryable, type Tx } from '../db/pool.ts';
import { postEntry, reverseEntry, walletAccountId } from '../ledger/ledger.ts';
import { newReference } from '../lib/crypto.ts';
import { AppError, badRequest, notFound } from '../lib/errors.ts';
import { normalizePhone } from '../lib/phone.ts';
import type { ProviderStatus } from '../providers/types.ts';
import { assertCanDebit, getUser } from './account.ts';
import { checkPin } from './auth.ts';
import { audit, flagsFor, notify, type Ctx } from './context.ts';

export interface TxRow {
  id: string;
  user_id: string;
  type: string;
  status: 'pending' | 'successful' | 'failed' | 'reversed';
  amount: string;
  fee: string;
  currency: string;
  reference: string;
  provider: string | null;
  provider_ref: string | null;
  narration: string | null;
  counterparty: Record<string, unknown>;
  metadata: Record<string, unknown>;
  journal_entry_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export const mapTx = (r: TxRow) => ({
  id: r.id,
  type: r.type,
  status: r.status,
  amount: r.amount,
  fee: r.fee,
  currency: r.currency,
  reference: r.reference,
  narration: r.narration,
  counterparty: r.counterparty,
  metadata: r.metadata,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Tiered transfer-out fee, close to the Nigerian NIP market rate. */
export function withdrawalFee(amount: bigint): bigint {
  if (amount <= 500_000n) return 1_000n;
  if (amount <= 5_000_000n) return 2_500n;
  return 5_000n;
}

const MIN_AMOUNT = 10_000n; // ₦100

async function requireFeature(ctx: Ctx, key: string) {
  const flags = await flagsFor(ctx.db, ctx.config.COUNTRY);
  if (!flags[key]) throw new AppError(403, 'FEATURE_DISABLED', 'This service is not available right now');
}

// ───────────────────────── Deposits ─────────────────────────

/**
 * Credits a wallet for money received into its dedicated account. Idempotent on
 * providerRef. The customer gets the full amount; a provider `fee` is Ruwa's cost.
 */
export async function creditDeposit(
  ctx: Ctx,
  input: { accountNumber: string; amount: bigint; fee?: bigint; providerRef: string; senderName?: string; senderBank?: string; at?: Date },
) {
  if (input.amount <= 0n) throw badRequest('INVALID_AMOUNT', 'Amount must be positive');
  const fee = input.fee ?? 0n;
  if (fee < 0n || fee >= input.amount) throw badRequest('INVALID_FEE', 'The fee must be less than the amount');
  return withTx(ctx.db, async (tx) => {
    const va = await tx.query<{ user_id: string }>('select user_id from virtual_accounts where account_number = $1', [
      input.accountNumber,
    ]);
    if (!va.rows[0]) throw notFound('Account number');
    const userId = va.rows[0].user_id;
    const findExisting = () => tx.query<TxRow>(`select * from transactions where provider_ref = $1 and type = 'deposit'`, [input.providerRef]);
    const dup = await findExisting();
    if (dup.rows[0]) return { transaction: mapTx(dup.rows[0]), duplicate: true };

    const wallet = await walletAccountId(tx, userId);
    const entry = await postEntry(tx, {
      kind: 'deposit',
      description: `Bank transfer from ${input.senderName ?? 'unknown sender'}`,
      idempotencyKey: `deposit:${input.providerRef}`,
      currency: 'NGN',
      createdAt: input.at,
      postings: [
        { account: 'NGN:settlement_bank', amount: input.amount - fee },
        ...(fee > 0n ? [{ account: 'NGN:provider_fees', amount: fee }] : []),
        { account: wallet, amount: -input.amount },
      ],
    });
    // Another delivery of the same deposit committed while this one waited.
    if (!entry.created) return { transaction: mapTx((await findExisting()).rows[0]!), duplicate: true };
    const { rows } = await tx.query<TxRow>(
      `insert into transactions (user_id, type, status, amount, reference, provider, provider_ref, narration, counterparty, journal_entry_id, created_at, updated_at)
       values ($1,'deposit','successful',$2,$3,$4,$5,$6,$7,$8, coalesce($9, now()), coalesce($9, now())) returning *`,
      [
        userId,
        input.amount.toString(),
        newReference(),
        ctx.providers.payments.name,
        input.providerRef,
        'Bank transfer',
        JSON.stringify({ name: input.senderName ?? null, bank: input.senderBank ?? null }),
        entry.id,
        input.at ?? null,
      ],
    );
    await notify(tx, userId, 'Money received', `${formatMinor(input.amount)} from ${input.senderName ?? 'a bank transfer'} is in your wallet.`);
    return { transaction: mapTx(rows[0]!), duplicate: false };
  });
}

// ───────────────────────── Withdrawals ─────────────────────────

export async function quoteWithdrawal(amount: bigint) {
  const fee = withdrawalFee(amount);
  return { amount: amount.toString(), fee: fee.toString(), total: (amount + fee).toString() };
}

export async function withdraw(
  ctx: Ctx,
  userId: string,
  input: { bankCode: string; accountNumber: string; amount: bigint; narration?: string; pin: string; saveBeneficiary?: boolean },
) {
  await requireFeature(ctx, 'withdrawals.bank');
  if (!ctx.providers.payments.canPayOut) throw new AppError(403, 'FEATURE_DISABLED', 'Withdrawals are not available right now');
  if (input.amount < MIN_AMOUNT) throw badRequest('AMOUNT_TOO_SMALL', `The minimum is ${formatMinor(MIN_AMOUNT)}`);
  await checkPin(ctx, userId, input.pin);
  const banks = await ctx.providers.payments.listBanks();
  const bank = banks.find((b) => b.code === input.bankCode);
  if (!bank) throw badRequest('INVALID_BANK', 'Choose a bank from the list');
  const resolved = await ctx.providers.payments.resolveAccount(input.bankCode, input.accountNumber);
  if (!resolved) throw badRequest('ACCOUNT_NOT_FOUND', 'We could not find that account. Check the number and bank.');
  const fee = withdrawalFee(input.amount);

  const pending = await withTx(ctx.db, async (tx) => {
    const user = await getUser(tx, userId);
    await assertCanDebit(tx, user, input.amount + fee);
    const wallet = await walletAccountId(tx, userId);
    const reference = newReference();
    const entry = await postEntry(tx, {
      kind: 'withdrawal',
      description: `Withdrawal to ${bank.name} ${input.accountNumber}`,
      idempotencyKey: `withdrawal:${reference}`,
      currency: 'NGN',
      postings: [
        { account: wallet, amount: input.amount + fee, guardNonNegative: true },
        { account: 'NGN:payout_clearing', amount: -input.amount },
        { account: 'NGN:fee_revenue', amount: -fee },
      ],
    });
    const { rows } = await tx.query<TxRow>(
      `insert into transactions (user_id, type, status, amount, fee, reference, provider, narration, counterparty, journal_entry_id)
       values ($1,'withdrawal','pending',$2,$3,$4,$5,$6,$7,$8) returning *`,
      [
        userId,
        input.amount.toString(),
        fee.toString(),
        reference,
        ctx.providers.payments.name,
        input.narration || 'Withdrawal',
        JSON.stringify({ name: resolved.accountName, bank: bank.name, bankCode: bank.code, accountNumber: input.accountNumber }),
        entry.id,
      ],
    );
    if (input.saveBeneficiary) {
      await tx.query(
        `insert into beneficiaries (user_id, bank_code, bank_name, account_number, account_name) values ($1,$2,$3,$4,$5)
         on conflict (user_id, bank_code, account_number) do nothing`,
        [userId, bank.code, bank.name, input.accountNumber, resolved.accountName],
      );
    }
    await audit(tx, { actorType: 'customer', actorId: userId, action: 'withdrawal.created', targetType: 'transaction', targetId: rows[0]!.id });
    return rows[0]!;
  });

  try {
    const result = await ctx.providers.payments.initiatePayout({
      reference: pending.reference,
      amount: input.amount,
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      accountName: resolved.accountName,
      narration: input.narration || 'Ruwa withdrawal',
    });
    return mapTx(await settle(ctx, pending.reference, result.status, { providerRef: result.providerRef, reason: result.reason }));
  } catch (err) {
    // Unknown outcome: funds stay reserved and the worker will ask the provider later.
    ctx.log.warn({ err, reference: pending.reference }, 'payout initiation failed; left pending');
    return mapTx(pending);
  }
}

// ───────────────────────── Transfers (Ruwa to Ruwa) ─────────────────────────

async function findRecipient(q: Queryable, recipient: string) {
  const value = recipient.trim();
  if (value.startsWith('@')) {
    const { rows } = await q.query<{ id: string; first_name: string; last_name: string; tag: string; status: string }>(
      'select id, first_name, last_name, tag, status from users where tag = $1',
      [value.slice(1).toLowerCase()],
    );
    return rows[0];
  }
  const { rows } = await q.query<{ id: string; first_name: string; last_name: string; tag: string; status: string }>(
    'select id, first_name, last_name, tag, status from users where phone = $1',
    [normalizePhone(value)],
  );
  return rows[0];
}

export async function lookupRecipient(ctx: Ctx, userId: string, recipient: string) {
  const r = await findRecipient(ctx.db, recipient);
  if (!r || r.status !== 'active') throw notFound('Ruwa user');
  if (r.id === userId) throw badRequest('SELF_TRANSFER', 'You cannot send money to yourself');
  return { name: `${r.first_name} ${r.last_name.charAt(0)}.`, tag: r.tag };
}

export async function transfer(ctx: Ctx, userId: string, input: { recipient: string; amount: bigint; narration?: string; pin: string }) {
  await requireFeature(ctx, 'transfers.p2p');
  if (input.amount < MIN_AMOUNT) throw badRequest('AMOUNT_TOO_SMALL', `The minimum is ${formatMinor(MIN_AMOUNT)}`);
  await checkPin(ctx, userId, input.pin);
  return withTx(ctx.db, async (tx) => {
    const sender = await getUser(tx, userId);
    const recipient = await findRecipient(tx, input.recipient);
    if (!recipient || recipient.status !== 'active') throw notFound('Ruwa user');
    if (recipient.id === userId) throw badRequest('SELF_TRANSFER', 'You cannot send money to yourself');
    await assertCanDebit(tx, sender, input.amount);

    const from = await walletAccountId(tx, userId);
    const to = await walletAccountId(tx, recipient.id);
    const reference = newReference();
    const entry = await postEntry(tx, {
      kind: 'transfer',
      description: `Transfer ${reference}`,
      idempotencyKey: `transfer:${reference}`,
      currency: 'NGN',
      postings: [
        { account: from, amount: input.amount, guardNonNegative: true },
        { account: to, amount: -input.amount },
      ],
    });
    const narration = input.narration || 'Ruwa transfer';
    const { rows } = await tx.query<TxRow>(
      `insert into transactions (user_id, type, status, amount, reference, narration, counterparty, journal_entry_id)
       values ($1,'transfer_out','successful',$2,$3,$4,$5,$6) returning *`,
      [userId, input.amount.toString(), reference, narration, JSON.stringify({ name: `${recipient.first_name} ${recipient.last_name}`, tag: recipient.tag }), entry.id],
    );
    await tx.query(
      `insert into transactions (user_id, type, status, amount, reference, narration, counterparty, journal_entry_id)
       values ($1,'transfer_in','successful',$2,$3,$4,$5,$6)`,
      [recipient.id, input.amount.toString(), `${reference}-IN`, narration, JSON.stringify({ name: `${sender.first_name} ${sender.last_name}`, tag: sender.tag }), entry.id],
    );
    await notify(tx, recipient.id, 'Money received', `${sender.first_name} ${sender.last_name} sent you ${formatMinor(input.amount)}.`);
    await notify(tx, userId, 'Money sent', `You sent ${formatMinor(input.amount)} to ${recipient.first_name} ${recipient.last_name}.`);
    return mapTx(rows[0]!);
  });
}

// ───────────────────────── Bills ─────────────────────────

export async function listBillers(ctx: Ctx, category?: string) {
  const flags = await flagsFor(ctx.db, ctx.config.COUNTRY);
  const billers = await ctx.providers.bills.listBillers();
  return billers.filter((b) => flags[`bills.${b.category}`] && (!category || b.category === category));
}

export async function validateBillCustomer(ctx: Ctx, billerId: string, customerId: string) {
  const biller = (await ctx.providers.bills.listBillers()).find((b) => b.id === billerId);
  if (!biller) throw notFound('Biller');
  if (!biller.requiresValidation) throw badRequest('VALIDATION_UNAVAILABLE', 'This biller cannot confirm the name. Check the number carefully.');
  const result = await ctx.providers.bills.validateCustomer(billerId, customerId);
  if (!result) throw badRequest('CUSTOMER_NOT_FOUND', 'We could not find that number with this biller');
  return result;
}

export async function payBill(
  ctx: Ctx,
  userId: string,
  input: { billerId: string; productId?: string; customerId: string; amount?: bigint; pin: string },
) {
  const biller = (await ctx.providers.bills.listBillers()).find((b) => b.id === input.billerId);
  if (!biller) throw notFound('Biller');
  await requireFeature(ctx, `bills.${biller.category}`);
  const product = input.productId ? biller.products.find((p) => p.id === input.productId) : undefined;
  if (input.productId && !product) throw badRequest('INVALID_PRODUCT', 'Choose a plan from the list');
  if (biller.products.length > 0 && !product) throw badRequest('PRODUCT_REQUIRED', 'Choose a plan');
  const amount = product?.amount ? BigInt(product.amount) : input.amount;
  if (!amount) throw badRequest('AMOUNT_REQUIRED', 'Enter an amount');
  if (amount < BigInt(biller.minAmount) || amount > BigInt(biller.maxAmount)) {
    throw badRequest('AMOUNT_OUT_OF_RANGE', `Enter between ${formatMinor(biller.minAmount)} and ${formatMinor(biller.maxAmount)}`);
  }
  let customerId = input.customerId;
  if (biller.category === 'airtime' || biller.category === 'data') customerId = normalizePhone(customerId).replace('+234', '0');
  let customerName: string | undefined;
  if (biller.requiresValidation) customerName = (await validateBillCustomer(ctx, biller.id, customerId)).customerName;
  await checkPin(ctx, userId, input.pin);

  const pending = await withTx(ctx.db, async (tx) => {
    const user = await getUser(tx, userId);
    await assertCanDebit(tx, user, amount);
    const wallet = await walletAccountId(tx, userId);
    const reference = newReference();
    const entry = await postEntry(tx, {
      kind: 'bill_payment',
      description: `${biller.name} ${customerId}`,
      idempotencyKey: `bill:${reference}`,
      currency: 'NGN',
      postings: [
        { account: wallet, amount, guardNonNegative: true },
        { account: 'NGN:bills_clearing', amount: -amount },
      ],
    });
    const { rows } = await tx.query<TxRow>(
      `insert into transactions (user_id, type, status, amount, reference, provider, narration, counterparty, metadata, journal_entry_id)
       values ($1,'bill_payment','pending',$2,$3,$4,$5,$6,$7,$8) returning *`,
      [
        userId,
        amount.toString(),
        reference,
        ctx.providers.bills.name,
        product ? `${biller.name} · ${product.name}` : biller.name,
        JSON.stringify({ name: customerName ?? null, biller: biller.name, billerId: biller.id, category: biller.category, customerId }),
        JSON.stringify({ productId: product?.id ?? null, commissionBps: biller.commissionBps }),
        entry.id,
      ],
    );
    return rows[0]!;
  });

  try {
    const result = await ctx.providers.bills.pay({ reference: pending.reference, billerId: biller.id, productId: product?.id, customerId, amount });
    return mapTx(await settle(ctx, pending.reference, result.status, { providerRef: result.providerRef, reason: result.reason, token: result.token, cost: result.cost }));
  } catch (err) {
    ctx.log.warn({ err, reference: pending.reference }, 'bill payment failed to reach provider; left pending');
    return mapTx(pending);
  }
}

// ───────────────────────── Settlement ─────────────────────────

/**
 * Applies a partner's final answer to a pending withdrawal or bill payment.
 * Safe to call any number of times, from any path.
 */
export async function settle(
  ctx: Ctx,
  reference: string,
  status: ProviderStatus,
  extra: { providerRef?: string; reason?: string; token?: string; cost?: bigint } = {},
): Promise<TxRow> {
  return withTx(ctx.db, async (tx) => {
    const { rows } = await tx.query<TxRow>('select * from transactions where reference = $1 for update', [reference]);
    const txn = rows[0];
    if (!txn) throw notFound('Transaction');
    if (txn.status !== 'pending' || status === 'pending') {
      if (extra.providerRef && !txn.provider_ref) {
        await tx.query('update transactions set provider_ref = $2 where id = $1', [txn.id, extra.providerRef]);
      }
      return txn;
    }
    return status === 'successful' ? completeTxn(tx, txn, extra) : failTxn(tx, txn, extra.reason);
  });
}

async function completeTxn(tx: Tx, txn: TxRow, extra: { providerRef?: string; token?: string; cost?: bigint }) {
  const amount = BigInt(txn.amount);
  if (txn.type === 'withdrawal') {
    await postEntry(tx, {
      kind: 'withdrawal.settled',
      description: `Payout ${txn.reference} settled`,
      idempotencyKey: `settle:${txn.reference}`,
      currency: 'NGN',
      postings: [
        { account: 'NGN:payout_clearing', amount },
        { account: 'NGN:settlement_bank', amount: -amount },
      ],
    });
    await notify(tx, txn.user_id, 'Withdrawal sent', `${formatMinor(amount)} is on its way to ${(txn.counterparty.name as string) ?? 'your bank'}.`);
  } else if (txn.type === 'bill_payment') {
    const cost = extra.cost ?? amount - feeFromBps(amount, Number(txn.metadata.commissionBps ?? 0));
    const margin = amount - cost; // negative when the provider's fee is more than its discount
    await postEntry(tx, {
      kind: 'bill_payment.settled',
      description: `Bill ${txn.reference} settled`,
      idempotencyKey: `settle:${txn.reference}`,
      currency: 'NGN',
      postings: [
        { account: 'NGN:bills_clearing', amount },
        { account: 'NGN:settlement_bank', amount: -cost },
        ...(margin !== 0n ? [{ account: margin > 0n ? 'NGN:bill_commission' : 'NGN:provider_fees', amount: -margin }] : []),
      ],
    });
    await notify(tx, txn.user_id, 'Payment successful', `${txn.narration} · ${formatMinor(amount)}${extra.token ? ` · Token ${extra.token}` : ''}`);
  }
  const { rows } = await tx.query<TxRow>(
    `update transactions set status = 'successful', provider_ref = coalesce($2, provider_ref),
       metadata = metadata || $3::jsonb, updated_at = now() where id = $1 returning *`,
    [txn.id, extra.providerRef ?? null, JSON.stringify(extra.token ? { token: extra.token } : {})],
  );
  return rows[0]!;
}

async function failTxn(tx: Tx, txn: TxRow, reason = 'The transaction could not be completed') {
  if (txn.journal_entry_id) await reverseEntry(tx, txn.journal_entry_id, `Refund for ${txn.reference}: ${reason}`);
  const { rows } = await tx.query<TxRow>(
    `update transactions set status = 'failed', metadata = metadata || $2::jsonb, updated_at = now() where id = $1 returning *`,
    [txn.id, JSON.stringify({ failureReason: reason, refunded: true })],
  );
  const total = BigInt(txn.amount) + BigInt(txn.fee);
  await notify(tx, txn.user_id, 'Transaction failed', `${txn.narration} did not go through. ${formatMinor(total)} is back in your wallet.`);
  await audit(tx, { actorType: 'system', action: 'transaction.failed', targetType: 'transaction', targetId: txn.id, data: { reason } });
  return rows[0]!;
}

// ───────────────────────── History ─────────────────────────

export async function listTransactions(ctx: Ctx, userId: string, opts: { limit?: number; before?: string; type?: string }) {
  const limit = Math.min(opts.limit ?? 20, 100);
  const { rows } = await ctx.db.query<TxRow>(
    `select * from transactions where user_id = $1
       and ($2::timestamptz is null or created_at < $2)
       and ($3::text is null or type = $3)
     order by created_at desc limit $4`,
    [userId, opts.before ?? null, opts.type ?? null, limit + 1],
  );
  const page = rows.slice(0, limit).map(mapTx);
  return { items: page, nextCursor: rows.length > limit ? page[page.length - 1]!.createdAt : null };
}

export async function getTransaction(ctx: Ctx, userId: string, id: string) {
  const { rows } = await ctx.db.query<TxRow>('select * from transactions where id = $1 and user_id = $2', [id, userId]);
  if (!rows[0]) throw notFound('Transaction');
  return mapTx(rows[0]);
}

/** After this long, a payment the provider has no record of is treated as never sent. */
const NOT_FOUND_REFUND_MS = 24 * 60 * 60 * 1000;

/** Asks the partner about one pending transaction and settles it if there is a final answer. */
async function checkPending(ctx: Ctx, txn: TxRow): Promise<boolean> {
  const partner = txn.type === 'withdrawal' ? ctx.providers.payments : ctx.providers.bills;
  // Only the partner that took the payment can say what happened to it.
  if (txn.provider !== partner.name) {
    ctx.log.warn({ reference: txn.reference, provider: txn.provider }, 'pending transaction belongs to a provider that is not connected');
    return false;
  }
  const result =
    txn.type === 'withdrawal'
      ? await ctx.providers.payments.payoutStatus(txn.reference)
      : await ctx.providers.bills.paymentStatus(txn.reference, txn.counterparty.billerId as string | undefined);
  if ('notFound' in result && result.notFound && Date.now() - txn.created_at.getTime() > NOT_FOUND_REFUND_MS) {
    await settle(ctx, txn.reference, 'failed', { reason: 'The payment did not reach the biller' });
    return true;
  }
  if (result.status === 'pending') return false;
  await settle(ctx, txn.reference, result.status, result);
  return true;
}

/** Re-checks one bill payment with the provider, e.g. after an unsigned webhook hint. */
export async function refreshBill(ctx: Ctx, reference: string) {
  const { rows } = await ctx.db.query<TxRow>(`select * from transactions where reference = $1 and type = 'bill_payment' and status = 'pending'`, [reference]);
  return rows[0] ? checkPending(ctx, rows[0]) : false;
}

/** Polls partners for anything still pending. Run by the worker. */
export async function reconcilePending(ctx: Ctx, olderThanSeconds = 30) {
  const { rows } = await ctx.db.query<TxRow>(
    `select * from transactions where status = 'pending' and created_at < now() - make_interval(secs => $1) order by created_at limit 100`,
    [olderThanSeconds],
  );
  let settled = 0;
  for (const txn of rows) {
    try {
      if (await checkPending(ctx, txn)) settled++;
    } catch (err) {
      ctx.log.error({ err, reference: txn.reference }, 'reconciliation lookup failed');
    }
  }
  return { checked: rows.length, settled };
}
