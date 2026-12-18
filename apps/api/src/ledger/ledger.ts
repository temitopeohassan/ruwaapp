/**
 * Double-entry ledger. This is the source of truth for every balance.
 *
 * Conventions
 *  - Postings are signed bigint minor units: debit > 0, credit < 0.
 *  - Every journal entry sums to zero per currency. The database enforces this
 *    with a deferred constraint trigger, and postEntry checks it first.
 *  - Ledger rows are append-only (enforced by triggers). Mistakes are fixed with
 *    a reversing entry, never by editing.
 *  - account_balances holds the running signed sum, updated in the same database
 *    transaction as the postings. Rows are locked in a fixed order (by id) so two
 *    concurrent entries touching the same accounts cannot deadlock.
 *  - A customer wallet is a liability: Ruwa owes the customer. Its customer-facing
 *    balance is therefore the negated signed sum.
 */
import type { Currency } from '@ruwa/money';
import type { Queryable, Tx } from '../db/pool.ts';
import { AppError, badRequest } from '../lib/errors.ts';

export type AccountType = 'asset' | 'liability' | 'revenue' | 'expense' | 'equity';

export interface PostingInput {
  /** Either a ledger account id or a system account code such as "NGN:fee_revenue". */
  account: string;
  amount: bigint;
  /** If set, the account's customer-facing (credit-normal) balance may not go below zero after this entry. */
  guardNonNegative?: boolean;
}

export interface EntryInput {
  kind: string;
  description: string;
  idempotencyKey: string;
  currency: Currency;
  postings: PostingInput[];
  reversesId?: string;
  metadata?: Record<string, unknown>;
  /** Only used by the seed script to backdate demo history. */
  createdAt?: Date;
}

export interface PostedEntry {
  id: string;
  created: boolean;
}

export class InsufficientFundsError extends AppError {
  constructor() {
    super(422, 'INSUFFICIENT_FUNDS', 'You do not have enough money in your wallet for this');
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveAccounts(tx: Queryable, refs: string[]) {
  const ids = refs.filter((r) => UUID.test(r));
  const codes = refs.filter((r) => !UUID.test(r));
  const { rows } = await tx.query<{ id: string; code: string; currency: string; type: AccountType }>(
    'select id, code, currency, type from ledger_accounts where id = any($1::uuid[]) or code = any($2::text[])',
    [ids, codes],
  );
  const map = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    map.set(row.id, row);
    map.set(row.code, row);
  }
  for (const ref of refs) if (!map.has(ref)) throw new Error(`Unknown ledger account ${ref}`);
  return map;
}

/**
 * Posts a balanced journal entry. Must run inside a database transaction.
 * Idempotent: posting the same idempotencyKey twice returns the first entry and
 * changes nothing.
 */
export async function postEntry(tx: Tx, input: EntryInput): Promise<PostedEntry> {
  if (input.postings.length < 2) throw badRequest('LEDGER_INVALID', 'An entry needs at least two postings');
  const total = input.postings.reduce((sum, p) => sum + p.amount, 0n);
  if (total !== 0n) throw new Error(`Journal entry ${input.kind} does not balance (off by ${total})`);
  if (input.postings.some((p) => p.amount === 0n)) throw new Error('Zero-amount posting');

  const inserted = await tx.query<{ id: string }>(
    `insert into journal_entries (kind, description, idempotency_key, reverses_id, metadata, created_at)
     values ($1, $2, $3, $4, $5, coalesce($6, now()))
     on conflict (idempotency_key) do nothing
     returning id`,
    [
      input.kind,
      input.description,
      input.idempotencyKey,
      input.reversesId ?? null,
      JSON.stringify(input.metadata ?? {}),
      input.createdAt ?? null,
    ],
  );
  if (inserted.rows.length === 0) {
    const existing = await tx.query<{ id: string }>('select id from journal_entries where idempotency_key = $1', [
      input.idempotencyKey,
    ]);
    return { id: existing.rows[0]!.id, created: false };
  }
  const entryId = inserted.rows[0]!.id;

  const accounts = await resolveAccounts(
    tx,
    input.postings.map((p) => p.account),
  );

  // Collapse postings per account, then lock balances in id order.
  const perAccount = new Map<string, { amount: bigint; guard: boolean }>();
  for (const p of input.postings) {
    const acc = accounts.get(p.account)!;
    if (acc.currency !== input.currency) throw new Error(`Account ${acc.code} is ${acc.currency}, entry is ${input.currency}`);
    const cur = perAccount.get(acc.id) ?? { amount: 0n, guard: false };
    cur.amount += p.amount;
    cur.guard ||= Boolean(p.guardNonNegative);
    perAccount.set(acc.id, cur);
  }

  for (const p of input.postings) {
    await tx.query(
      'insert into postings (entry_id, account_id, amount, currency, created_at) values ($1, $2, $3, $4, coalesce($5, now()))',
      [entryId, accounts.get(p.account)!.id, p.amount.toString(), input.currency, input.createdAt ?? null],
    );
  }

  const ordered = [...perAccount.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [accountId, { amount, guard }] of ordered) {
    if (amount === 0n) continue;
    const { rows } = await tx.query<{ balance: string }>(
      `update account_balances set balance = balance + $2, updated_at = now()
       where account_id = $1 returning balance`,
      [accountId, amount.toString()],
    );
    if (rows.length === 0) throw new Error(`Missing balance row for ${accountId}`);
    if (guard && -BigInt(rows[0]!.balance) < 0n) throw new InsufficientFundsError();
  }

  return { id: entryId, created: true };
}

/** Posts the exact mirror of an earlier entry. */
export async function reverseEntry(tx: Tx, entryId: string, reason: string): Promise<PostedEntry> {
  const { rows } = await tx.query<{ account_id: string; amount: string; currency: Currency; kind: string }>(
    `select p.account_id, p.amount, p.currency, e.kind
     from postings p join journal_entries e on e.id = p.entry_id where p.entry_id = $1`,
    [entryId],
  );
  if (rows.length === 0) throw new Error(`Entry ${entryId} not found`);
  return postEntry(tx, {
    kind: `${rows[0]!.kind}.reversal`,
    description: reason,
    idempotencyKey: `reversal:${entryId}`,
    currency: rows[0]!.currency,
    reversesId: entryId,
    postings: rows.map((r) => ({ account: r.account_id, amount: -BigInt(r.amount) })),
  });
}

/** Returns (creating if needed) the customer's wallet account for a currency. */
export async function walletAccountId(tx: Queryable, userId: string, currency: Currency = 'NGN'): Promise<string> {
  const existing = await tx.query<{ id: string }>(
    'select id from ledger_accounts where user_id = $1 and currency = $2',
    [userId, currency],
  );
  if (existing.rows[0]) return existing.rows[0].id;
  const created = await tx.query<{ id: string }>(
    `insert into ledger_accounts (code, name, type, currency, user_id)
     values ($1, $2, 'liability', $3, $4)
     on conflict do nothing returning id`,
    [`${currency}:wallet:${userId}`, `Customer wallet ${currency}`, currency, userId],
  );
  if (created.rows[0]) {
    await tx.query('insert into account_balances (account_id) values ($1)', [created.rows[0].id]);
    return created.rows[0].id;
  }
  return walletAccountId(tx, userId, currency);
}

/** Customer-facing wallet balance in minor units. */
export async function walletBalance(tx: Queryable, userId: string, currency: Currency = 'NGN'): Promise<bigint> {
  const { rows } = await tx.query<{ balance: string }>(
    `select b.balance from account_balances b join ledger_accounts a on a.id = b.account_id
     where a.user_id = $1 and a.currency = $2`,
    [userId, currency],
  );
  return rows[0] ? -BigInt(rows[0].balance) : 0n;
}

export interface TrialBalanceRow {
  code: string;
  name: string;
  type: AccountType;
  currency: string;
  balance: string;
  postingsSum: string;
}

/**
 * Trial balance by account type, plus a check that every cached balance equals
 * the sum of its postings. Used by reconciliation and the staff console.
 */
export async function trialBalance(tx: Queryable) {
  const { rows } = await tx.query<{
    type: AccountType;
    currency: string;
    accounts: string;
    balance: string;
    postings_sum: string;
  }>(
    `select a.type, a.currency, count(*)::text as accounts,
            coalesce(sum(b.balance), 0)::text as balance,
            coalesce(sum(p.total), 0)::text as postings_sum
     from ledger_accounts a
     join account_balances b on b.account_id = a.id
     left join (select account_id, sum(amount) total from postings group by account_id) p on p.account_id = a.id
     group by a.type, a.currency order by a.currency, a.type`,
  );
  const drift = await tx.query<{ code: string; balance: string; postings_sum: string }>(
    `select a.code, b.balance::text, coalesce(p.total, 0)::text as postings_sum
     from ledger_accounts a join account_balances b on b.account_id = a.id
     left join (select account_id, sum(amount) total from postings group by account_id) p on p.account_id = a.id
     where b.balance <> coalesce(p.total, 0)`,
  );
  const byCurrency = new Map<string, bigint>();
  for (const r of rows) byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0n) + BigInt(r.postings_sum));
  return {
    groups: rows.map((r) => ({
      type: r.type,
      currency: r.currency,
      accounts: Number(r.accounts),
      balance: r.balance,
    })),
    balanced: [...byCurrency.values()].every((v) => v === 0n),
    driftedAccounts: drift.rows,
  };
}
