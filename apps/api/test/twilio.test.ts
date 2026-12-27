/** Sign-in codes through Twilio against a fake network, using the shapes in its API reference. */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { createPool, type Db } from '../src/db/pool.ts';
import { buildProviders } from '../src/providers/index.ts';
import { sandboxProviders } from '../src/providers/sandbox.ts';
import { TwilioSms } from '../src/providers/twilio.ts';
import { TEST_DB } from './global-setup.ts';

const hex = '0123456789abcdef'.repeat(2);
const keys = { TWILIO_ACCOUNT_SID: `AC${hex}`, TWILIO_API_KEY_SID: `SK${hex}`, TWILIO_API_KEY_SECRET: 'secret', TWILIO_SENDER: 'Ruwa' };

const sent: { url: string; headers: Headers; form: URLSearchParams }[] = [];
const warnings: unknown[] = [];
const accepted = () => new Response(JSON.stringify({ sid: 'SM1', status: 'queued' }), { status: 201 });
let reply: () => Response = accepted;
const refuse = (status: number, code: number) => () => new Response(JSON.stringify({ code, message: 'Refused +2348035550001', status }), { status });
const fetchFn = (async (url: URL, init: RequestInit) => {
  const req = new Request(url, init);
  sent.push({ url: req.url, headers: req.headers, form: new URLSearchParams(await req.text()) });
  return reply();
}) as unknown as typeof fetch;
const twilio = (sender = 'Ruwa') =>
  new TwilioSms({ accountSid: keys.TWILIO_ACCOUNT_SID, apiKeySid: keys.TWILIO_API_KEY_SID, apiKeySecret: 'secret', sender, fetch: fetchFn, log: { warn: (o) => warnings.push(o) } });

let app: FastifyInstance;
let db: Db;
const config = loadConfig({ DATABASE_URL: TEST_DB, NODE_ENV: 'test', SANDBOX: 'true' });

async function post(url: string, payload: object) {
  const res = await app.inject({ method: 'POST', url, payload });
  return { status: res.statusCode, body: res.json() };
}
const request = (phone: string) => post('/v1/auth/otp', { phone, purpose: 'signup' });
const verify = (phone: string, code: string) => post('/v1/auth/otp/verify', { phone, code });
const lastCode = () => sent.at(-1)!.form.get('Body')!.match(/\d{6}/)![0];

beforeAll(async () => {
  db = createPool(TEST_DB);
  app = await buildApp({ config, db, providers: { ...sandboxProviders(), sms: twilio() }, logger: false });
});
afterAll(async () => {
  await app.close();
  await db.end();
});

describe('Twilio sign-in codes', () => {
  it('texts a random code that then works', async () => {
    const phone = '08035550001';
    expect((await request(phone)).status).toBe(200);
    const { url, headers, form } = sent.at(-1)!;
    expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${keys.TWILIO_ACCOUNT_SID}/Messages.json`);
    expect(headers.get('content-type')).toMatch(/^application\/x-www-form-urlencoded/);
    expect(headers.get('authorization')).toBe(`Basic ${btoa(`${keys.TWILIO_API_KEY_SID}:secret`)}`);
    expect(Object.fromEntries(form)).toMatchObject({ To: '+2348035550001', From: 'Ruwa', ValidityPeriod: '600' });
    expect(form.get('Body')!.length).toBeLessThanOrEqual(160);
    // Real texts are never paired with the sandbox's fixed code.
    expect(lastCode()).not.toBe(config.OTP_DEV_CODE);
    expect((await verify(phone, config.OTP_DEV_CODE)).body.error.code).toBe('OTP_INVALID');
    expect((await verify(phone, lastCode())).body.verificationToken).toBeTruthy();
  });

  it('sends through a Messaging Service when given one', async () => {
    await twilio(`MG${hex}`).sendOtp('+2348035550001', '654321');
    expect(sent.at(-1)!.form.get('MessagingServiceSid')).toBe(`MG${hex}`);
    expect(sent.at(-1)!.form.has('From')).toBe(false);
  });

  it('tells the customer when their number cannot get texts, without logging it', async () => {
    reply = refuse(400, 21614);
    const r = await request('08035550002');
    expect(r).toMatchObject({ status: 422, body: { error: { code: 'SMS_NUMBER_UNREACHABLE' } } });
    expect(warnings.at(-1)).toMatchObject({ httpStatus: 400, twilioCode: 21614 });
    expect(JSON.stringify(warnings)).not.toMatch(/8035550002|8035550001/);
    reply = accepted;
  });

  it('keeps the earlier code working when Twilio refuses a new one', async () => {
    const phone = '08035550003';
    await request(phone);
    const first = lastCode();
    reply = refuse(401, 20003);
    expect(await request(phone)).toMatchObject({ status: 503, body: { error: { code: 'SMS_UNAVAILABLE' } } });
    reply = accepted;
    expect((await verify(phone, first)).status).toBe(200);
  });

  it('accepts a code whose text arrived even though Twilio timed out', async () => {
    const phone = '08035550004';
    reply = () => {
      throw new DOMException('timed out', 'TimeoutError');
    };
    expect((await request(phone)).status).toBe(503);
    reply = accepted;
    expect((await verify(phone, lastCode())).status).toBe(200);
  });

  it('counts failed sends towards the limit', async () => {
    const phone = '08035550005';
    reply = refuse(400, 21408);
    // A fresh app, so the per-IP limit from the tests above does not interfere.
    const own = await buildApp({ config, db, providers: { ...sandboxProviders(), sms: twilio() }, logger: false });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await own.inject({ method: 'POST', url: '/v1/auth/otp', payload: { phone, purpose: 'signup' } })).statusCode);
    await own.close();
    reply = accepted;
    expect(statuses).toEqual([503, 503, 503, 503, 503, 429]);
  });
});

describe('Twilio configuration', () => {
  const log = { info: () => undefined, warn: () => undefined };

  it('refuses half a setup and malformed values', () => {
    expect(() => loadConfig({ TWILIO_ACCOUNT_SID: keys.TWILIO_ACCOUNT_SID })).toThrow(/partly set up.*TWILIO_SENDER/);
    expect(() => loadConfig({ ...keys, TWILIO_SENDER: 'Ruwa Money App' })).toThrow(/sender name/);
    expect(() => loadConfig({ ...keys, TWILIO_API_KEY_SID: 'AC123' })).toThrow(/API key SID/);
  });

  it('starts in live mode once every partner is set', () => {
    const live = { ...keys, SANDBOX: 'false', PAYSTACK_SECRET_KEY: 'sk_live_x', RELOADLY_CLIENT_ID: 'id', RELOADLY_CLIENT_SECRET: 's' };
    const providers = buildProviders(loadConfig(live), log);
    expect(providers.sms).toBeInstanceOf(TwilioSms);
    // Deposits and withdrawals stay off until a partner is chosen.
    expect(providers.payments).toMatchObject({ canReceive: false, canPayOut: false });
    expect(() => buildProviders(loadConfig({ ...live, TWILIO_ACCOUNT_SID: '', TWILIO_API_KEY_SID: '', TWILIO_API_KEY_SECRET: '', TWILIO_SENDER: '' }), log)).toThrow(/Missing: Twilio/);
  });
});
