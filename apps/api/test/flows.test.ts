import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createPool, type Db } from '../src/db/pool.ts';
import { trialBalance } from '../src/ledger/ledger.ts';
import { hmacSha512 } from '../src/lib/crypto.ts';
import { createStaff } from '../src/services/console.ts';
import { TEST_DB } from './global-setup.ts';

let app: FastifyInstance;
let db: Db;
const config = loadConfig({ DATABASE_URL: TEST_DB, NODE_ENV: 'test', SANDBOX: 'true' });
let n = 0;
const key = () => `test-key-${Date.now()}-${n++}`;

async function call(method: 'GET' | 'POST' | 'PATCH', url: string, opts: { token?: string; body?: unknown; idem?: string } = {}) {
  const res = await app.inject({
    method,
    url,
    payload: opts.body as object,
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.idem ? { 'idempotency-key': opts.idem } : {}),
    },
  });
  return { status: res.statusCode, body: res.json() };
}

async function signUp(phone: string, firstName: string) {
  await call('POST', '/v1/auth/otp', { body: { phone, purpose: 'signup' } });
  const v = await call('POST', '/v1/auth/otp/verify', { body: { phone, code: config.OTP_DEV_CODE } });
  expect(v.status).toBe(200);
  const s = await call('POST', '/v1/auth/signup', {
    body: { verificationToken: v.body.verificationToken, firstName, lastName: 'Tester', pin: '2580' },
  });
  expect(s.status).toBe(200);
  return s.body.accessToken as string;
}

let ada: string;
let bayo: string;

beforeAll(async () => {
  db = createPool(TEST_DB);
  app = await buildApp({ config, db, logger: false });
  await createStaff({ db, config, providers: app.ctx.providers, log: app.log }, {
    email: 'admin@ruwa.test',
    name: 'Admin',
    role: 'admin',
    password: 'correct horse battery',
  });
});
afterAll(async () => {
  await app.close();
  await db.end();
});

describe('MVP flows', () => {
  it('signs up and blocks money movement until BVN is verified', async () => {
    ada = await signUp('08031110001', 'Ada');
    bayo = await signUp('08031110002', 'Bayo');
    const me = await call('GET', '/v1/me', { token: ada });
    expect(me.body.kyc.tier).toBe(0);
    const send = await call('POST', '/v1/transfers', { token: ada, idem: key(), body: { recipient: '08031110002', amount: '10000', pin: '2580' } });
    expect(send.status).toBe(403);
    expect(send.body.error.code).toBe('KYC_REQUIRED');
  });

  it('rejects a weak PIN and a wrong login PIN', async () => {
    await call('POST', '/v1/auth/otp', { body: { phone: '08031110009', purpose: 'signup' } });
    const v = await call('POST', '/v1/auth/otp/verify', { body: { phone: '08031110009', code: config.OTP_DEV_CODE } });
    const s = await call('POST', '/v1/auth/signup', { body: { verificationToken: v.body.verificationToken, firstName: 'W', lastName: 'P', pin: '1111' } });
    expect(s.body.error.code).toBe('WEAK_PIN');
    const login = await call('POST', '/v1/auth/login', { body: { phone: '08031110001', pin: '9999' } });
    expect(login.status).toBe(401);
  });

  it('verifies BVN and issues a dedicated account', async () => {
    const r = await call('POST', '/v1/kyc/bvn', { token: ada, body: { bvn: '22212345678', dateOfBirth: '1994-03-02' } });
    expect(r.body.status).toBe('verified');
    expect(r.body.virtualAccount.accountNumber).toMatch(/^\d{10}$/);
    await call('POST', '/v1/kyc/bvn', { token: bayo, body: { bvn: '22287654321', dateOfBirth: '1990-01-01' } });
  });

  it('credits a signed deposit webhook exactly once', async () => {
    const w = await call('GET', '/v1/wallet', { token: ada });
    const payload = JSON.stringify({
      event: 'virtual_account.credited',
      id: 'evt_1',
      data: { accountNumber: w.body.virtualAccount.accountNumber, amount: '5000000', providerRef: 'dep_1', senderName: 'Ada Tester' },
    });
    const send = (sig: string) =>
      app.inject({ method: 'POST', url: '/webhooks/payments', payload, headers: { 'content-type': 'application/json', 'x-ruwa-signature': sig } });
    expect((await send('00')).statusCode).toBe(401);
    const sig = hmacSha512(config.WEBHOOK_SECRET, payload);
    expect((await send(sig)).statusCode).toBe(200);
    expect((await send(sig)).json().duplicate).toBe(true);
    const after = await call('GET', '/v1/wallet', { token: ada });
    expect(after.body.balances[0].available).toBe('5000000');
  });

  it('transfers between users with idempotency', async () => {
    const idem = key();
    const body = { recipient: '08031110002', amount: '250000', pin: '2580', narration: 'Lunch' };
    const first = await call('POST', '/v1/transfers', { token: ada, idem, body });
    expect(first.status).toBe(200);
    const replay = await call('POST', '/v1/transfers', { token: ada, idem, body });
    expect(replay.body.reference).toBe(first.body.reference);
    const different = await call('POST', '/v1/transfers', { token: ada, idem, body: { ...body, amount: '260000' } });
    expect(different.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect((await call('GET', '/v1/wallet', { token: ada })).body.balances[0].available).toBe('4750000');
    expect((await call('GET', '/v1/wallet', { token: bayo })).body.balances[0].available).toBe('250000');
  });

  it('rejects a wrong transaction PIN', async () => {
    const r = await call('POST', '/v1/transfers', { token: ada, idem: key(), body: { recipient: '08031110002', amount: '10000', pin: '0000' } });
    expect(r.body.error.code).toBe('WRONG_PIN');
  });

  it('withdraws with a fee, and refunds a failed payout', async () => {
    const ok = await call('POST', '/v1/withdrawals', {
      token: ada,
      idem: key(),
      body: { bankCode: '058', accountNumber: '0123456789', amount: '1000000', pin: '2580' },
    });
    expect(ok.body.status).toBe('successful');
    expect(ok.body.fee).toBe('2500');
    expect((await call('GET', '/v1/wallet', { token: ada })).body.balances[0].available).toBe('3747500');

    const fail = await call('POST', '/v1/withdrawals', {
      token: ada,
      idem: key(),
      body: { bankCode: '058', accountNumber: '0123456713', amount: '100000', pin: '2580' },
    });
    expect(fail.body.status).toBe('failed');
    expect((await call('GET', '/v1/wallet', { token: ada })).body.balances[0].available).toBe('3747500');
  });

  it('settles a pending payout through the reconciliation path', async () => {
    const pending = await call('POST', '/v1/withdrawals', {
      token: ada,
      idem: key(),
      body: { bankCode: '058', accountNumber: '0123456799', amount: '100000', pin: '2580' },
    });
    expect(pending.body.status).toBe('pending');
    const { reconcilePending } = await import('../src/services/money.ts');
    const r = await reconcilePending(app.ctx, 0);
    expect(r.settled).toBeGreaterThanOrEqual(1);
    const t = await call('GET', `/v1/transactions/${pending.body.id}`, { token: ada });
    expect(t.body.status).toBe('successful');
  });

  it('pays bills: fixed-price data, validated electricity with token', async () => {
    const data = await call('POST', '/v1/bills/pay', {
      token: ada,
      idem: key(),
      body: { billerId: 'data-mtn', productId: '2gb-7d', customerId: '08031110001', pin: '2580' },
    });
    expect(data.body.status).toBe('successful');
    expect(data.body.amount).toBe('100000');

    const v = await call('POST', '/v1/bills/validate', { token: ada, body: { billerId: 'electricity-ikedc', customerId: '45012345678' } });
    expect(v.body.customerName).toBeTruthy();
    const power = await call('POST', '/v1/bills/pay', {
      token: ada,
      idem: key(),
      body: { billerId: 'electricity-ikedc', productId: 'prepaid', customerId: '45012345678', amount: '500000', pin: '2580' },
    });
    expect(power.body.status).toBe('successful');
    expect(power.body.metadata.token).toMatch(/^\d{4}(-\d{4}){4}$/);
  });

  it('refuses to overspend', async () => {
    const r = await call('POST', '/v1/transfers', { token: bayo, idem: key(), body: { recipient: '08031110001', amount: '9999999', pin: '2580' } });
    expect(r.body.error.code).toMatch(/INSUFFICIENT_FUNDS|DAILY_LIMIT/);
  });

  it('runs a support conversation between customer and staff', async () => {
    const t = await call('POST', '/v1/support/tickets', { token: ada, body: { subject: 'Where is my money?', message: 'Withdrawal pending' } });
    expect(t.status).toBe(200);
    const login = await call('POST', '/console/auth/login', { body: { email: 'admin@ruwa.test', password: 'correct horse battery' } });
    const staff = login.body.token as string;
    const reply = await call('POST', `/console/tickets/${t.body.id}/messages`, { token: staff, body: { body: 'It has now settled.' } });
    expect(reply.body.messages).toHaveLength(2);
    expect(reply.body.status).toBe('pending_customer');
    // Customers cannot use staff endpoints.
    expect((await call('GET', '/console/overview', { token: ada })).status).toBe(401);
  });

  it('console overview and ledger stay balanced', async () => {
    const login = await call('POST', '/console/auth/login', { body: { email: 'admin@ruwa.test', password: 'correct horse battery' } });
    const o = await call('GET', '/console/overview', { token: login.body.token });
    expect(o.status).toBe(200);
    expect(o.body.ledger.balanced).toBe(true);
    expect(o.body.daily).toHaveLength(30);
    const tb = await trialBalance(db);
    expect(tb.balanced).toBe(true);
    expect(tb.driftedAccounts).toEqual([]);
  });

  it('disabling a feature flag stops the service', async () => {
    const login = await call('POST', '/console/auth/login', { body: { email: 'admin@ruwa.test', password: 'correct horse battery' } });
    await call('POST', '/console/flags', { token: login.body.token, body: { key: 'transfers.p2p', country: 'NG', enabled: false } });
    const r = await call('POST', '/v1/transfers', { token: ada, idem: key(), body: { recipient: '08031110002', amount: '10000', pin: '2580' } });
    expect(r.body.error.code).toBe('FEATURE_DISABLED');
    await call('POST', '/console/flags', { token: login.body.token, body: { key: 'transfers.p2p', country: 'NG', enabled: true } });
  });
});
