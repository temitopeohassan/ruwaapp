/**
 * Seeds a sandbox database with staff accounts and ~30 days of customer
 * activity, all posted through the real services so the ledger is consistent.
 *
 *   pnpm db:seed
 *
 * Staff logins (sandbox only): admin@ruwa.app / ruwa-admin-2026, plus
 * support@, compliance@ and finance@ with the same password.
 * Customer logins: any seeded phone with PIN 2580, e.g. 08030000001.
 */
import pino from 'pino';
import { loadConfig } from '../config.ts';
import { walletAccountId } from '../ledger/ledger.ts';
import { hashSecret } from '../lib/crypto.ts';
import { sandboxProviders } from '../providers/sandbox.ts';
import { ensureVirtualAccount, getUser } from '../services/account.ts';
import { createStaff } from '../services/console.ts';
import type { Ctx } from '../services/context.ts';
import { creditDeposit, payBill, transfer, withdraw } from '../services/money.ts';
import { addMessage, createTicket } from '../services/support.ts';
import { migrate } from './migrate.ts';
import { createPool } from './pool.ts';

const config = loadConfig();
if (!config.SANDBOX) throw new Error('Refusing to seed a live database');
const log = pino({ level: 'warn' });
const db = createPool(config.DATABASE_URL);
const ctx: Ctx = { db, config, providers: sandboxProviders(), log };

let seed = 20261218;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
const between = (a: number, b: number) => Math.floor(a + rand() * (b - a + 1));

const FIRST = ['Adaeze', 'Babatunde', 'Chiamaka', 'Emeka', 'Fatima', 'Ibrahim', 'Kemi', 'Ngozi', 'Oluwaseun', 'Yusuf', 'Zainab', 'Tunde', 'Amaka', 'Segun', 'Halima', 'Chidi', 'Funke', 'Musa', 'Ifeoma', 'Dayo', 'Aisha', 'Obinna', 'Bisi', 'Kelechi', 'Hauwa', 'Femi', 'Nkechi', 'Sani', 'Yemi', 'Uche', 'Lola', 'Gbenga', 'Rukayat', 'Ebuka', 'Simi', 'Abdul'];
const LAST = ['Okafor', 'Adeyemi', 'Eze', 'Nwosu', 'Bello', 'Musa', 'Adebayo', 'Obi', 'Afolabi', 'Abdullahi', 'Okonkwo', 'Balogun', 'Ibe', 'Lawal', 'Danjuma', 'Okoro'];

async function backdate(reference: string, at: Date) {
  await db.query('update transactions set created_at = $2, updated_at = $2 where reference = $1 or reference = $1 || $3', [reference, at, '-IN']);
}

async function main() {
  await migrate(config.DATABASE_URL, () => undefined);
  const existing = await db.query('select count(*)::int n from users');
  if (existing.rows[0].n > 0) {
    console.log('database already has customers; skipping seed');
    return;
  }

  for (const [role, name] of [
    ['admin', 'Temi Admin'],
    ['support', 'Joy Support'],
    ['compliance', 'Kunle Compliance'],
    ['finance', 'Ada Finance'],
  ] as const) {
    await createStaff(ctx, { email: `${role}@ruwa.app`, name, role, password: 'ruwa-admin-2026' });
  }

  const pinHash = await hashSecret('2580');
  const users: string[] = [];
  const now = Date.now();
  const DAY = 86_400_000;

  for (let i = 0; i < 36; i++) {
    const first = FIRST[i]!;
    const last = pick(LAST);
    const joined = new Date(now - between(1, 60) * DAY - between(0, 80_000_000));
    const tier = i < 3 ? 0 : i < 28 ? pick([1, 2, 2, 3]) : 3;
    const { rows } = await db.query<{ id: string }>(
      `insert into users (phone, email, first_name, last_name, tag, pin_hash, kyc_tier, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [`+23480300000${String(i + 1).padStart(2, '0')}`, `${first.toLowerCase()}@example.com`, first, last, `${first.toLowerCase()}${i + 1}`, pinHash, tier, joined],
    );
    const id = rows[0]!.id;
    await walletAccountId(db, id);
    await db.query(`insert into notifications (user_id, title, body, category, created_at) values ($1, 'Welcome to Ruwa', 'Verify your BVN to start adding and sending money.', 'account', $2)`, [id, joined]);
    if (tier >= 1) {
      await db.query(
        `insert into kyc_checks (user_id, type, reference_last4, status, provider_ref, created_at) values ($1,'bvn',$2,'verified','seed',$3)`,
        [id, String(between(1000, 9999)), joined],
      );
      await ensureVirtualAccount(ctx, await getUser(db, id));
      users.push(id);
    } else if (i === 1) {
      await db.query(
        `insert into kyc_checks (user_id, type, reference_last4, status, provider_ref, reason) values ($1,'bvn','4471','manual_review','seed','Name partially matches BVN record')`,
        [id],
      );
    }
  }
  // Temporarily lift limits so history can be generated quickly.
  await db.query('update users set kyc_tier = 3 where kyc_tier between 1 and 2');
  const realTiers = await db.query<{ id: string }>('select id from users where kyc_tier = 3');

  for (let day = 29; day >= 0; day--) {
    const base = now - day * DAY;
    const actions = between(8, 18) + Math.floor((29 - day) / 3);
    for (let a = 0; a < actions; a++) {
      const userId = pick(users);
      const at = new Date(base - between(0, 12) * 3_600_000 - between(0, 3_000_000));
      const va = await db.query<{ account_number: string }>('select account_number from virtual_accounts where user_id = $1', [userId]);
      const roll = rand();
      try {
        if (roll < 0.3) {
          const r = await creditDeposit(ctx, {
            accountNumber: va.rows[0]!.account_number,
            amount: BigInt(pick([5000, 10000, 20000, 25000, 50000, 75000, 100000, 150000]) * 100),
            providerRef: `seed_${day}_${a}_${userId.slice(0, 6)}`,
            senderName: `${pick(FIRST)} ${pick(LAST)}`,
            senderBank: pick(['GTBank', 'Access Bank', 'Zenith Bank', 'UBA', 'First Bank', 'OPay']),
            at,
          });
          await backdate(r.transaction.reference, at);
        } else if (roll < 0.55) {
          const billers = [
            ['airtime-mtn', undefined, () => BigInt(pick([200, 500, 1000, 2000]) * 100), '0803' + between(1000000, 9999999)],
            ['airtime-airtel', undefined, () => BigInt(pick([100, 500, 1000]) * 100), '0802' + between(1000000, 9999999)],
            ['data-mtn', pick(['1gb-1d', '2gb-7d', '6gb-30d', '20gb-30d']), () => undefined, '0803' + between(1000000, 9999999)],
            ['data-glo', pick(['2gb-7d', '6gb-30d']), () => undefined, '0805' + between(1000000, 9999999)],
            ['electricity-ikedc', 'prepaid', () => BigInt(pick([5000, 10000, 20000]) * 100), '450' + between(10000000, 99999999)],
            ['electricity-ekedc', 'prepaid', () => BigInt(pick([5000, 10000]) * 100), '620' + between(10000000, 99999999)],
            ['tv-dstv', pick(['padi', 'yanga', 'compact']), () => undefined, '70' + between(10000000, 99999999)],
            ['tv-gotv', pick(['jinja', 'jolli', 'max']), () => undefined, '20' + between(10000000, 99999999)],
          ] as const;
          const [billerId, productId, amt, customerId] = pick(billers);
          const t = await payBill(ctx, userId, { billerId, productId, customerId, amount: amt(), pin: '2580' });
          await backdate(t.reference, at);
        } else if (roll < 0.8) {
          const to = pick(users.filter((u) => u !== userId));
          const toUser = await getUser(db, to);
          const t = await transfer(ctx, userId, {
            recipient: toUser.phone,
            amount: BigInt(pick([1000, 2500, 5000, 7500, 10000, 20000]) * 100),
            narration: pick(['Lunch', 'Rent share', 'Thanks!', 'Transport', 'Contribution', 'Ajo', 'Birthday']),
            pin: '2580',
          });
          await backdate(t.reference, at);
        } else {
          const t = await withdraw(ctx, userId, {
            bankCode: pick(['058', '044', '057', '033', '011', '999992']),
            accountNumber: String(between(1000000000, 9999999999)).replace(/13$/, '14').replace(/99$/, '98'),
            amount: BigInt(pick([5000, 10000, 20000, 30000, 50000]) * 100),
            pin: '2580',
          });
          await backdate(t.reference, at);
        }
      } catch (err) {
        const code = (err as { code?: string }).code;
        if (code !== 'INSUFFICIENT_FUNDS' && code !== 'DAILY_LIMIT') throw err;
      }
    }
  }
  // Restore real tiers.
  await db.query(`update users set kyc_tier = 2 where id = any($1::uuid[]) and created_at > now() - interval '20 days'`, [realTiers.rows.map((r) => r.id).slice(0, 15)]);

  // A failed withdrawal and a pending one, for the console to show.
  const demo = users[0]!;
  await creditDeposit(ctx, { accountNumber: (await db.query('select account_number from virtual_accounts where user_id = $1', [demo])).rows[0].account_number, amount: 50_000_000n, providerRef: 'seed_demo_topup', senderName: 'Salary · Paystack Ltd' });
  await withdraw(ctx, demo, { bankCode: '058', accountNumber: '0123456713', amount: 2_500_000n, pin: '2580' });
  await withdraw(ctx, demo, { bankCode: '044', accountNumber: '0123456799', amount: 1_500_000n, pin: '2580' });

  // Support tickets.
  const t1 = await createTicket(ctx, users[2]!, { subject: 'Electricity token not received', category: 'bills', message: 'I paid for IKEDC prepaid but the token did not show on my meter.' });
  await addMessage(ctx, t1.id as string, 'Sorry about that. The token is in your receipt: open Activity, tap the payment, and you will see it under Token.', { type: 'staff', staffId: (await db.query(`select id from staff_users where role = 'support'`)).rows[0].id });
  await createTicket(ctx, users[4]!, { subject: 'How do I raise my daily limit?', category: 'account', message: 'I want to send more than ₦50,000 a day.' });
  await createTicket(ctx, users[6]!, { subject: 'Withdrawal still pending', category: 'payment', message: 'My withdrawal to Access Bank has been pending for 20 minutes.' });
  await createTicket(ctx, users[9]!, { subject: 'Change my phone number', category: 'account', message: 'I have a new line. How do I move my account?' });

  const count = await db.query('select count(*)::int n from transactions');
  console.log(`seeded ${users.length + 3} customers, ${count.rows[0].n} transactions, 4 staff users`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.end());
