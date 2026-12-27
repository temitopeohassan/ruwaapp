/** Paystack and Reloadly against a fake network, using the shapes in their API references. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createPool, type Db } from '../src/db/pool.ts';
import { trialBalance } from '../src/ledger/ledger.ts';
import { hmacSha512 } from '../src/lib/crypto.ts';
import { Paystack } from '../src/providers/paystack.ts';
import { buildProviders, noPayments } from '../src/providers/index.ts';
import { ReloadlyBills } from '../src/providers/reloadly.ts';
import { sandboxProviders } from '../src/providers/sandbox.ts';
import { reconcileKyc } from '../src/services/account.ts';
import { reconcilePending } from '../src/services/money.ts';
import { TEST_DB } from './global-setup.ts';

const SECRET = 'sk_test_example';
const SIGNING = 'whsec_example';

interface Call {
  method: string;
  url: URL;
  body: any;
  auth: string | null;
}
type Reply = { status?: number; json: unknown } | Error;

/** Routes "METHOD host/path" to a reply. Unlisted calls fail the test. */
function network(routes: Record<string, (c: Call) => Reply>) {
  const calls: Call[] = [];
  const fetch = (async (input: URL, init: RequestInit) => {
    const call = { method: init.method!, url: input, body: init.body ? JSON.parse(init.body as string) : undefined, auth: new Headers(init.headers).get('authorization') };
    calls.push(call);
    const route = routes[`${call.method} ${input.host}${input.pathname}`];
    if (!route) throw new Error(`unexpected call ${call.method} ${input}`);
    const reply = route(call);
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply.json), { status: reply.status ?? 200 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls, routes, to: (path: string) => calls.filter((c) => c.url.pathname === path) };
}

const customers = new Map<string, { code: string; identified: boolean; account?: any }>();
const byCode = (code: string) => [...customers.values()].find((c) => c.code === code)!;
const payments = new Map<string, { amount: number; fees: number; status: string }>();
let accountsOpened = 0;
let dvaDown = false;

const paystackNet = network({
  'GET api.paystack.co/bank': () => ({ json: { status: true, data: [{ code: '058', name: 'Guaranty Trust Bank' }] } }),
  'GET api.paystack.co/bank/resolve': () => ({ status: 422, json: { status: false, message: 'Could not resolve account name' } }),
  'POST api.paystack.co/customer': ({ body }) => {
    if (!customers.has(body.email)) {
      const code = `CUS_${customers.size + 1}`;
      customers.set(body.email, { code, identified: false });
      for (const suffix of ['', '/identification']) {
        paystackNet.routes[`${suffix ? 'POST' : 'GET'} api.paystack.co/customer/${code}${suffix}`] = suffix
          ? (c) =>
              c.body.bvn === '00000000000'
                ? { status: 400, json: { status: false, message: 'Invalid BVN' } }
                : { status: 202, json: { status: true, message: 'Customer Identification in progress' } }
          : () => ({ json: { status: true, data: { customer_code: code, identified: byCode(code).identified, dedicated_account: byCode(code).account ?? null } } });
      }
    }
    return { json: { status: true, data: { customer_code: customers.get(body.email)!.code, identified: false } } };
  },
  'POST api.paystack.co/dedicated_account': ({ body }) => {
    if (dvaDown) return { status: 500, json: { status: false } };
    const account = { id: ++accountsOpened, account_name: 'RUWA/TESTER', account_number: `993000000${accountsOpened}`, bank: { name: 'Test Bank' } };
    byCode(body.customer).account = account;
    return { json: { status: true, data: account } };
  },
});

const topups = new Map<string, any>();
const bills = new Map<string, any>();
const operator = { bundle: false, data: false, pin: false, comboProduct: false, localDiscount: 3, fixedAmounts: [] };
let walletCurrency = 'NGN';
let tokenCount = 0;
const reloadlyRoutes: Record<string, (c: Call) => Reply> = {
  'POST auth.reloadly.com/oauth/token': () => ({ json: { access_token: `tok${++tokenCount}`, expires_in: 86400 } }),
  'GET topups-sandbox.reloadly.com/accounts/balance': () => ({ json: { balance: 1000, currencyCode: walletCurrency } }),
  'GET topups-sandbox.reloadly.com/operators/countries/NG': () => ({
    json: [
      { ...operator, operatorId: 341, name: 'MTN Nigeria', denominationType: 'RANGE', minAmount: 50, maxAmount: 50000 },
      { ...operator, operatorId: 345, name: 'MTN Nigeria Data', data: true, denominationType: 'FIXED', fixedAmounts: [350, 1000.5], fixedAmountsDescriptions: { '350.00': '1GB for 1 day', '1000.50': '2GB for 7 days' } },
      { ...operator, operatorId: 999, name: 'PIN only', pin: true, denominationType: 'FIXED', fixedAmounts: [100] },
    ],
  }),
  'GET utilities-sandbox.reloadly.com/billers': () => {
    const b = { localAmountSupported: true, localTransactionCurrencyCode: 'NGN', requiresInvoice: false, localDiscountPercentage: 1 };
    return {
      json: {
        content: [
          { ...b, id: 5, name: 'Ikeja Electricity Prepaid', type: 'ELECTRICITY_BILL_PAYMENT', denominationType: 'RANGE', minLocalTransactionAmount: 1000, maxLocalTransactionAmount: 300000 },
          { ...b, id: 7, name: 'GOtv', type: 'TV_BILL_PAYMENT', denominationType: 'FIXED', localFixedAmounts: [{ id: 12, amount: 1900, description: 'Smallie' }] },
          { ...b, id: 8, name: 'Water', type: 'WATER_BILL_PAYMENT', minLocalTransactionAmount: 1, maxLocalTransactionAmount: 2 },
        ],
      },
    };
  },
  'POST topups-sandbox.reloadly.com/topups': ({ body }) => {
    const t = { transactionId: topups.size + 1, status: 'SUCCESSFUL', customIdentifier: body.customIdentifier, requestedAmount: Number(body.amount), requestedAmountCurrencyCode: 'NGN', discount: Number(body.amount) * 0.03, fee: 0 };
    if (body.recipientPhone.number.endsWith('13')) return { status: 400, json: { message: 'Insufficient wallet balance' } };
    topups.set(body.customIdentifier, t);
    if (body.recipientPhone.number.endsWith('99')) return new DOMException('timed out', 'TimeoutError');
    return { json: t };
  },
  'GET topups-sandbox.reloadly.com/topups/reports/transactions': ({ url }) => {
    const t = topups.get(url.searchParams.get('customIdentifier')!);
    return { json: { content: t ? [t] : [] } };
  },
  'POST utilities-sandbox.reloadly.com/pay': ({ body }) => {
    bills.set(body.referenceId, { code: null, message: null, transaction: { id: 108, status: 'PROCESSING', referenceId: body.referenceId, balanceInfo: { cost: body.amount + 100, currencyCode: 'NGN' }, billDetails: {} } });
    return { json: { id: 108, status: 'PROCESSING', referenceId: body.referenceId } };
  },
  'GET utilities-sandbox.reloadly.com/transactions': ({ url }) => {
    const t = bills.get(url.searchParams.get('referenceId')!);
    return { json: { content: t ? [t] : [] } };
  },
};
const reloadlyNet = network(reloadlyRoutes);
const newReloadly = (fetch = reloadlyNet.fetch) => new ReloadlyBills({ clientId: 'id', clientSecret: 'secret', live: false, fetch });

let app: FastifyInstance;
let db: Db;
let token: string;
let userId: string;
let n = 0;
const config = loadConfig({ DATABASE_URL: TEST_DB, NODE_ENV: 'test', SANDBOX: 'true' });

async function call(method: 'GET' | 'POST', url: string, body?: unknown) {
  const res = await app.inject({ method, url, payload: body as object, headers: { authorization: `Bearer ${token}`, 'idempotency-key': `providers-${Date.now()}-${n++}` } });
  return { status: res.statusCode, body: res.json() };
}
const balance = async () => BigInt((await call('GET', '/v1/wallet')).body.balances[0].available);
const systemBalance = async (code: string) =>
  BigInt((await db.query('select b.balance from account_balances b join ledger_accounts a on a.id = b.account_id where a.code = $1', [code])).rows[0].balance);

function paystackEvent(event: string, data: unknown, opts: { at?: number; secret?: string } = {}) {
  const raw = JSON.stringify({ event, data });
  const t = Math.floor((opts.at ?? Date.now()) / 1000);
  return app.inject({
    method: 'POST',
    url: '/webhooks/paystack',
    payload: raw,
    headers: { 'content-type': 'application/json', 'paystack-signature': `t=${t},v1=whk_old:${'0'.repeat(128)},v1=whk_1:${hmacSha512(opts.secret ?? SIGNING, `${t}.${raw}`)}` },
  });
}
async function signUp(phone: string) {
  await call('POST', '/v1/auth/otp', { phone, purpose: 'signup' });
  const v = await call('POST', '/v1/auth/otp/verify', { phone, code: config.OTP_DEV_CODE });
  const s = await call('POST', '/v1/auth/signup', { verificationToken: v.body.verificationToken, firstName: 'Uchenna', lastName: 'Okoro', pin: '2580' });
  token = s.body.accessToken;
  userId = (await call('GET', '/v1/me')).body.id;
}
const bvn = (over = {}) => call('POST', '/v1/kyc/bvn', { bvn: '22222222222', dateOfBirth: '1990-01-01', bankCode: '058', accountNumber: '0111111111', ...over });
const code = () => customers.get(`${userId}@customers.ruwa.app`)!.code;

beforeAll(async () => {
  db = createPool(TEST_DB);
  const paystack = new Paystack({ secretKey: SECRET, webhookSecret: SIGNING, preferredBank: 'test-bank', emailDomain: 'customers.ruwa.app', fetch: paystackNet.fetch });
  app = await buildApp({ config, db, logger: false, providers: { ...sandboxProviders(), payments: paystack, kyc: paystack, paystack, bills: newReloadly() } });
  token = '';
  await signUp('08031119901');
});
afterAll(async () => {
  await app.close();
  await db.end();
});

describe('Paystack KYC', () => {
  it('asks for a bank account and tells the app so', async () => {
    const cfg = await call('GET', '/v1/config');
    expect(cfg.body.kyc.requiresBankAccount).toBe(true);
    expect((await bvn({ bankCode: undefined })).body.error.code).toBe('BANK_ACCOUNT_REQUIRED');
  });

  it('rejects bad details at once and lets the customer retry', async () => {
    expect((await bvn({ bvn: '00000000000' })).body.status).toBe('rejected');
  });

  it('waits for the webhook, one check at a time', async () => {
    expect((await bvn()).body.status).toBe('pending');
    expect((await bvn()).body.error.code).toBe('KYC_PENDING');
    expect((await call('GET', '/v1/me')).body.kyc).toMatchObject({ tier: 0, checks: { bvn: { status: 'pending' } } });
    await paystackEvent('customeridentification.failed', { customer_code: code(), reason: 'Account name or BVN is incorrect' });
    expect((await call('GET', '/v1/me')).body.kyc.checks.bvn).toEqual({ status: 'rejected', reason: 'Account name or BVN is incorrect' });
    expect((await bvn()).body.status).toBe('pending');
  });

  it('refuses forged, stale and wrongly signed webhooks', async () => {
    const data = { customer_code: code() };
    expect((await paystackEvent('customeridentification.success', data, { secret: 'whsec_other' })).statusCode).toBe(401);
    expect((await paystackEvent('customeridentification.success', data, { at: Date.now() - 301_000 })).statusCode).toBe(401);
    expect((await call('GET', '/v1/me')).body.kyc.tier).toBe(0);
  });

  it('verifies, survives an account-number outage and opens only one account', async () => {
    dvaDown = true;
    expect((await paystackEvent('customeridentification.success', { customer_code: code() })).statusCode).toBe(500);
    expect((await call('GET', '/v1/me')).body.kyc.tier).toBe(1);
    dvaDown = false;
    expect((await paystackEvent('customeridentification.success', { customer_code: code() })).statusCode).toBe(200);
    await paystackEvent('customeridentification.success', { customer_code: code() });
    expect((await call('GET', '/v1/wallet')).body.virtualAccount).toEqual({ bankName: 'Test Bank', accountNumber: '9930000001', accountName: 'RUWA/TESTER' });
    expect(accountsOpened).toBe(1);
  });

  it('never stores the full BVN', async () => {
    const { rows } = await db.query(`select (select string_agg(k::text, '') from kyc_checks k) || (select string_agg(a::text, '') from audit_log a) as all`);
    expect(rows[0].all).not.toContain('22222222222');
  });

  it('catches up when the webhook is lost', async () => {
    const first = { token, userId };
    await signUp('08031119902');
    await bvn();
    customers.get(`${userId}@customers.ruwa.app`)!.identified = true;
    await reconcileKyc(app.ctx, 0);
    expect((await call('GET', '/v1/me')).body.kyc.tier).toBe(1);
    expect((await call('GET', '/v1/wallet')).body.virtualAccount.accountNumber).toBe('9930000002');
    ({ token, userId } = first);
  });
});

describe('Paystack for BVN checks only', () => {
  it('verifies a customer with deposits and withdrawals off, and expires unanswered checks', async () => {
    const saved = { token, userId, payments: app.ctx.providers.payments };
    app.ctx.providers.payments = noPayments;
    try {
      const opened = accountsOpened;
      await signUp('08031119903');
      const { features } = (await call('GET', '/v1/config')).body;
      expect([features['funding.bank'], features['withdrawals.bank']]).toEqual([false, false]);
      expect((await call('GET', '/v1/kyc/banks')).body).toEqual([{ code: '058', name: 'Guaranty Trust Bank' }]);

      await bvn();
      await db.query(`update kyc_checks set created_at = now() - interval '16 minutes' where user_id = $1`, [userId]);
      await reconcileKyc(app.ctx, 0);
      expect((await call('GET', '/v1/me')).body.kyc.checks.bvn).toMatchObject({ status: 'rejected', reason: expect.stringMatching(/try again/) });

      expect((await bvn()).body.status).toBe('pending');
      expect((await paystackEvent('customeridentification.success', { customer_code: code() })).statusCode).toBe(200);
      await reconcileKyc(app.ctx, 0);
      expect((await call('GET', '/v1/me')).body.kyc.tier).toBe(1);
      expect((await call('GET', '/v1/wallet')).body.virtualAccount).toBeNull();
      expect(accountsOpened).toBe(opened);
    } finally {
      app.ctx.providers.payments = saved.payments;
      ({ token, userId } = saved);
    }
  });

  it('is the default: deposits need PAYSTACK_DEPOSITS', () => {
    const log = { info: () => undefined, warn: () => undefined };
    const only = buildProviders(loadConfig({ PAYSTACK_SECRET_KEY: SECRET }), log);
    expect([only.kyc.name, only.payments.name]).toEqual(['paystack', 'sandbox-payments']);
    expect(buildProviders(loadConfig({ PAYSTACK_SECRET_KEY: SECRET, PAYSTACK_DEPOSITS: 'true' }), log).payments.name).toBe('paystack');
  });
});

describe('Paystack deposits', () => {
  const authorization = { channel: 'dedicated_nuban', receiver_bank_account_number: '9930000001', sender_name: 'ADA OBI', sender_bank: 'GTBank' };
  const pay = (reference: string, amount: number, fees: number, status = 'success') => {
    payments.set(reference, { amount, fees, status });
    paystackNet.routes[`GET api.paystack.co/transaction/verify/${reference}`] = () => ({ json: { status: true, data: { reference, currency: 'NGN', ...payments.get(reference) } } });
  };

  it('credits the full amount once, even when deliveries overlap, and books the fee', async () => {
    pay('dep1', 10_000_000, 30_000);
    const [bank, fees] = [await systemBalance('NGN:settlement_bank'), await systemBalance('NGN:provider_fees')];
    // The webhook's own amount is ignored in favour of the verified one.
    const res = await Promise.all([1, 2, 3].map(() => paystackEvent('charge.success', { reference: 'dep1', amount: 999_999_999, authorization })));
    expect(res.map((r) => r.statusCode)).toEqual([200, 200, 200]);
    expect(await balance()).toBe(10_000_000n);
    expect((await systemBalance('NGN:settlement_bank')) - bank).toBe(9_970_000n);
    expect((await systemBalance('NGN:provider_fees')) - fees).toBe(30_000n);
    expect((await call('GET', '/v1/transactions')).body.items).toHaveLength(1);
  });

  it('ignores card charges and unconfirmed deposits', async () => {
    expect((await paystackEvent('charge.success', { reference: 'card1', authorization: { channel: 'card' } })).statusCode).toBe(200);
    pay('dep2', 5000, 0, 'failed');
    expect((await paystackEvent('charge.success', { reference: 'dep2', authorization })).statusCode).toBe(400);
    expect(await balance()).toBe(10_000_000n);
  });

  it('keeps withdrawals off without touching the wallet', async () => {
    expect((await call('GET', '/v1/config')).body.features['withdrawals.bank']).toBe(false);
    const r = await call('POST', '/v1/withdrawals', { bankCode: '058', accountNumber: '0123456789', amount: '100000', pin: '2580' });
    expect(r.body.error.code).toBe('FEATURE_DISABLED');
    expect(await balance()).toBe(10_000_000n);
  });

  it('checks the older signature when no signing secret is set', () => {
    const p = new Paystack({ secretKey: SECRET, preferredBank: 'x', emailDomain: 'x' });
    expect(p.verifyWebhook({ 'x-paystack-signature': hmacSha512(SECRET, '{}') }, '{}')).toBe(true);
    expect(p.verifyWebhook({ 'x-paystack-signature': hmacSha512('other', '{}') }, '{}')).toBe(false);
    expect(p.verifyWebhook({}, '{}')).toBe(false);
  });
});

describe('Reloadly bills', () => {
  const pay = (body: object) => call('POST', '/v1/bills/pay', { pin: '2580', ...body });
  const status = async (id: string) => (await call('GET', `/v1/transactions/${id}`)).body;

  it('lists only what the app can sell, priced in kobo', async () => {
    const { body } = await call('GET', '/v1/bills/billers');
    expect(body.map((b: any) => b.id)).toEqual(['airtime-341', 'data-345', 'electricity-5', 'tv-7']);
    expect(body[0]).toMatchObject({ name: 'MTN Airtime', minAmount: '5000', maxAmount: '5000000', commissionBps: 300 });
    expect(body[1].name).toBe('MTN Data');
    expect(body[1].products).toEqual([
      { id: 'amount-35000', name: '1GB for 1 day', amount: '35000' },
      { id: 'amount-100050', name: '2GB for 7 days', amount: '100050' },
    ]);
    expect(body[3].products).toEqual([{ id: 'plan-12', name: 'Smallie', amount: '190000' }]);
  });

  it('refuses a wallet that is not in naira', async () => {
    walletCurrency = 'USD';
    await expect(newReloadly().listBillers()).rejects.toThrow(/must be in NGN/);
    walletCurrency = 'NGN';
  });

  it('buys airtime and books the actual cost', async () => {
    const [before, commission] = [await balance(), await systemBalance('NGN:bill_commission')];
    const r = await pay({ billerId: 'airtime-341', customerId: '08031110001', amount: '100000' });
    expect(r.body.status).toBe('successful');
    expect(reloadlyNet.to('/topups').at(-1)!.body).toEqual({
      operatorId: '341', amount: '1000', useLocalAmount: false, customIdentifier: r.body.reference, recipientPhone: { countryCode: 'NG', number: '2348031110001' },
    });
    expect(before - (await balance())).toBe(100_000n);
    expect(commission - (await systemBalance('NGN:bill_commission'))).toBe(3_000n);
  });

  it('refunds a rejected top-up without leaking why', async () => {
    const before = await balance();
    const r = await pay({ billerId: 'airtime-341', customerId: '08031110013', amount: '100000' });
    expect(r.body.status).toBe('failed');
    expect(JSON.stringify(r.body)).not.toMatch(/wallet balance/i);
    expect(await balance()).toBe(before);
  });

  it('holds the money on a timeout, then settles by reference without paying twice', async () => {
    const sent = reloadlyNet.to('/topups').length;
    const r = await pay({ billerId: 'data-345', productId: 'amount-35000', customerId: '08031110099' });
    expect(r.body.status).toBe('pending');
    await reconcilePending(app.ctx, 0);
    expect((await status(r.body.id)).status).toBe('successful');
    expect(reloadlyNet.to('/topups').length - sent).toBe(1);
  });

  it('settles electricity from an unsigned webhook only once Reloadly confirms it', async () => {
    const fees = await systemBalance('NGN:provider_fees');
    const r = await pay({ billerId: 'electricity-5', customerId: '45012345678', amount: '500000' });
    expect(r.body.status).toBe('pending');
    const hook = () =>
      app.inject({ method: 'POST', url: '/webhooks/reloadly', payload: { type: 'x', data: { status: 'SUCCESSFUL', transaction: { referenceId: r.body.reference } } } });
    expect((await hook()).statusCode).toBe(200);
    await new Promise((res) => setTimeout(res, 200));
    expect((await status(r.body.id)).status).toBe('pending');

    const t = bills.get(r.body.reference).transaction;
    t.status = 'SUCCESSFUL';
    t.billDetails = { pinDetails: { token: '1234-5678' } };
    await hook();
    await expect.poll(async () => (await status(r.body.id)).status).toBe('successful');
    expect((await status(r.body.id)).metadata.token).toBe('1234-5678');
    // Reloadly charged ₦100 more than the bill; that is Ruwa's expense.
    expect((await systemBalance('NGN:provider_fees')) - fees).toBe(10_000n);
  });

  it('sends the plan id for fixed-price TV and refunds a failed payment', async () => {
    const before = await balance();
    const r = await pay({ billerId: 'tv-7', productId: 'plan-12', customerId: '2012345678' });
    expect(reloadlyNet.to('/pay').at(-1)!.body).toMatchObject({ billerId: 7, amountId: 12, amount: 1900, useLocalAmount: true });
    bills.get(r.body.reference).transaction.status = 'REFUNDED';
    await reconcilePending(app.ctx, 0);
    expect((await status(r.body.id)).status).toBe('failed');
    expect(await balance()).toBe(before);
  });

  it('refunds a payment Reloadly never received only after a day', async () => {
    const before = await balance();
    const r = await pay({ billerId: 'electricity-5', customerId: '45012345678', amount: '500000' });
    bills.delete(r.body.reference);
    await reconcilePending(app.ctx, 0);
    expect((await status(r.body.id)).status).toBe('pending');
    await db.query(`update transactions set created_at = now() - interval '25 hours' where id = $1`, [r.body.id]);
    await reconcilePending(app.ctx, 0);
    expect((await status(r.body.id)).status).toBe('failed');
    expect(await balance()).toBe(before);
  });

  it('says when a biller cannot confirm a name', async () => {
    const r = await call('POST', '/v1/bills/validate', { billerId: 'electricity-5', customerId: '45012345678' });
    expect(r.body.error.code).toBe('VALIDATION_UNAVAILABLE');
  });

  it('signs in again once when a token is rejected', async () => {
    let rejected = 0;
    const net = network({
      ...reloadlyRoutes,
      'GET topups-sandbox.reloadly.com/accounts/balance': () => (rejected++ ? { json: { currencyCode: 'NGN' } } : { status: 401, json: {} }),
    });
    await newReloadly(net.fetch).listBillers();
    expect(net.to('/accounts/balance')).toHaveLength(2);
    expect(net.to('/accounts/balance')[0]!.auth).not.toBe(net.to('/accounts/balance')[1]!.auth);
  });

  it('leaves the ledger balanced', async () => {
    const tb = await trialBalance(db);
    expect(tb.balanced).toBe(true);
    expect(tb.driftedAccounts).toEqual([]);
  });
});

describe('configuration', () => {
  it('keeps test keys and live keys apart, and refuses live mode without providers', async () => {
    expect(() => loadConfig({ SANDBOX: 'true', PAYSTACK_SECRET_KEY: 'sk_live_x' })).toThrow(/test key/);
    expect(() => loadConfig({ SANDBOX: 'false', PAYSTACK_SECRET_KEY: 'sk_test_x' })).toThrow(/live key/);
    expect(() => loadConfig({ PAYSTACK_SECRET_KEY: 'pk_test_x' })).toThrow(/secret key/);
    await expect(buildApp({ config: loadConfig({ SANDBOX: 'false' }), db, logger: false })).rejects.toThrow(/Paystack.*Reloadly.*SMS/);
  });
});
