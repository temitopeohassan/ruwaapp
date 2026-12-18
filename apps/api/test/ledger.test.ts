import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, withTx, type Db } from '../src/db/pool.ts';
import { postEntry, reverseEntry, trialBalance, walletAccountId, walletBalance } from '../src/ledger/ledger.ts';
import { TEST_DB } from './global-setup.ts';

let db: Db;
let userA: string;
let userB: string;

async function makeUser(phone: string) {
  const { rows } = await db.query<{ id: string }>(
    `insert into users (phone, first_name, last_name) values ($1, 'Test', 'User') returning id`,
    [phone],
  );
  return rows[0]!.id;
}

async function fund(userId: string, amount: bigint, key: string) {
  return withTx(db, async (tx) => {
    const wallet = await walletAccountId(tx, userId);
    return postEntry(tx, {
      kind: 'deposit',
      description: 'test deposit',
      idempotencyKey: key,
      currency: 'NGN',
      postings: [
        { account: 'NGN:settlement_bank', amount },
        { account: wallet, amount: -amount },
      ],
    });
  });
}

beforeAll(async () => {
  db = createPool(TEST_DB);
  userA = await makeUser('+2348000000001');
  userB = await makeUser('+2348000000002');
});
afterAll(() => db.end());

describe('ledger', () => {
  it('credits a wallet with a balanced entry', async () => {
    await fund(userA, 500000n, 'ledger-test-1');
    expect(await walletBalance(db, userA)).toBe(500000n);
  });

  it('is idempotent on the idempotency key', async () => {
    const again = await fund(userA, 500000n, 'ledger-test-1');
    expect(again.created).toBe(false);
    expect(await walletBalance(db, userA)).toBe(500000n);
  });

  it('rejects unbalanced entries in code', async () => {
    await expect(
      withTx(db, (tx) =>
        postEntry(tx, {
          kind: 'bad',
          description: 'unbalanced',
          idempotencyKey: 'ledger-test-bad',
          currency: 'NGN',
          postings: [
            { account: 'NGN:settlement_bank', amount: 100n },
            { account: 'NGN:fee_revenue', amount: -99n },
          ],
        }),
      ),
    ).rejects.toThrow(/does not balance/);
  });

  it('rejects unbalanced entries in the database even if code is bypassed', async () => {
    await expect(
      withTx(db, async (tx) => {
        const { rows } = await tx.query<{ id: string }>(
          `insert into journal_entries (kind, description, idempotency_key) values ('raw','raw','raw-1') returning id`,
        );
        const acc = await tx.query<{ id: string }>(`select id from ledger_accounts where code = 'NGN:fee_revenue'`);
        await tx.query(`insert into postings (entry_id, account_id, amount, currency) values ($1, $2, 100, 'NGN')`, [
          rows[0]!.id,
          acc.rows[0]!.id,
        ]);
      }),
    ).rejects.toThrow(/does not balance/);
  });

  it('refuses to overdraw a guarded wallet and rolls back', async () => {
    const before = await walletBalance(db, userA);
    await expect(
      withTx(db, async (tx) => {
        const from = await walletAccountId(tx, userA);
        const to = await walletAccountId(tx, userB);
        return postEntry(tx, {
          kind: 'transfer',
          description: 'too much',
          idempotencyKey: 'ledger-test-overdraw',
          currency: 'NGN',
          postings: [
            { account: from, amount: before + 1n, guardNonNegative: true },
            { account: to, amount: -(before + 1n) },
          ],
        });
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });
    expect(await walletBalance(db, userA)).toBe(before);
    expect(await walletBalance(db, userB)).toBe(0n);
  });

  it('keeps balances correct under concurrent transfers', async () => {
    // A has 5,000.00. Fire 20 concurrent transfers of 400.00: only 12 can succeed.
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        withTx(db, async (tx) => {
          const from = await walletAccountId(tx, userA);
          const to = await walletAccountId(tx, userB);
          return postEntry(tx, {
            kind: 'transfer',
            description: 'race',
            idempotencyKey: `race-${i}`,
            currency: 'NGN',
            postings: [
              { account: from, amount: 40000n, guardNonNegative: true },
              { account: to, amount: -40000n },
            ],
          });
        }),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    expect(ok).toBe(12);
    expect(await walletBalance(db, userA)).toBe(20000n);
    expect(await walletBalance(db, userB)).toBe(480000n);
  });

  it('reverses an entry exactly once', async () => {
    const entry = await fund(userB, 1000n, 'ledger-test-rev');
    await withTx(db, (tx) => reverseEntry(tx, entry.id, 'test reversal'));
    const again = await withTx(db, (tx) => reverseEntry(tx, entry.id, 'test reversal'));
    expect(again.created).toBe(false);
    expect(await walletBalance(db, userB)).toBe(480000n);
  });

  it('forbids editing posted rows', async () => {
    await expect(db.query('update postings set amount = 1')).rejects.toThrow(/append-only/);
    await expect(db.query('delete from journal_entries')).rejects.toThrow(/append-only/);
  });

  it('trial balance sums to zero with no drift', async () => {
    const tb = await trialBalance(db);
    expect(tb.balanced).toBe(true);
    expect(tb.driftedAccounts).toEqual([]);
  });
});
