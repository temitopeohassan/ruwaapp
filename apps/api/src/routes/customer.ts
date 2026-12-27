import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { unauthorized } from '../lib/errors.ts';
import { appConfig, me, updateProfile, verifyBvn, wallet } from '../services/account.ts';
import * as auth from '../services/auth.ts';
import { idempotent } from '../services/idempotency.ts';
import * as money from '../services/money.ts';
import * as support from '../services/support.ts';
import { amount, phone, pin, uuid } from './schemas.ts';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { typ: 'customer' | 'staff' | 'phone'; sub?: string; phone?: string; purpose?: string; role?: string };
  }
}

async function customerId(req: FastifyRequest): Promise<string> {
  try {
    const payload = await req.jwtVerify<{ typ: string; sub: string }>();
    if (payload.typ !== 'customer') throw new Error('wrong token type');
    return payload.sub;
  } catch {
    throw unauthorized();
  }
}

export async function customerRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const signer: auth.TokenSigner = { sign: (payload, opts) => app.jwt.sign(payload as never, opts) };
  const phoneToken = (token: string) => {
    try {
      const p = app.jwt.verify<{ typ: string; phone: string; purpose: string }>(token);
      if (p.typ !== 'phone') throw new Error('wrong token');
      return p;
    } catch {
      throw unauthorized('Your verification expired. Request a new code.');
    }
  };
  const authLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  // ── Public ──
  app.get('/config', async () => appConfig(ctx));

  app.post('/auth/otp', authLimit, async (req) => {
    const body = z.object({ phone, purpose: z.enum(['signup', 'login', 'reset_pin']) }).parse(req.body);
    return auth.requestOtp(ctx, body.phone, body.purpose);
  });
  app.post('/auth/otp/verify', authLimit, async (req) => {
    const body = z.object({ phone, code: z.string().regex(/^\d{6}$/) }).parse(req.body);
    return auth.verifyOtp(ctx, signer, body.phone, body.code);
  });
  app.post('/auth/signup', authLimit, async (req) => {
    const body = z
      .object({
        verificationToken: z.string(),
        firstName: z.string().trim().min(1).max(50),
        lastName: z.string().trim().min(1).max(50),
        email: z.email().optional(),
        pin,
        deviceName: z.string().max(100).optional(),
      })
      .parse(req.body);
    return auth.signup(ctx, signer, phoneToken(body.verificationToken), body);
  });
  app.post('/auth/login', authLimit, async (req) => {
    const body = z.object({ phone, pin, deviceName: z.string().max(100).optional() }).parse(req.body);
    return auth.login(ctx, signer, body.phone, body.pin, body.deviceName);
  });
  app.post('/auth/refresh', async (req) => {
    const body = z.object({ refreshToken: z.string() }).parse(req.body);
    return auth.refresh(ctx, signer, body.refreshToken);
  });
  app.post('/auth/logout', async (req) => {
    const body = z.object({ refreshToken: z.string() }).parse(req.body);
    await auth.logout(ctx, body.refreshToken);
    return { ok: true };
  });
  app.post('/auth/reset-pin', authLimit, async (req) => {
    const body = z.object({ verificationToken: z.string(), pin }).parse(req.body);
    await auth.resetPin(ctx, phoneToken(body.verificationToken), body.pin);
    return { ok: true };
  });

  // ── Account ──
  app.get('/me', async (req) => me(ctx, await customerId(req)));
  app.patch('/me', async (req) => {
    const body = z.object({ email: z.email().optional(), tag: z.string().optional() }).parse(req.body);
    return updateProfile(ctx, await customerId(req), body);
  });
  app.post('/kyc/bvn', async (req) => {
    const body = z
      .object({ bvn: z.string(), dateOfBirth: z.string(), bankCode: z.string().optional(), accountNumber: z.string().regex(/^\d{10}$/, 'must be 10 digits').optional() })
      .parse(req.body);
    return verifyBvn(ctx, await customerId(req), body);
  });
  /** Banks a customer can pick when the BVN check needs a linked account. */
  app.get('/kyc/banks', async () => (ctx.providers.kyc.listBanks ? ctx.providers.kyc.listBanks() : ctx.providers.payments.listBanks()));
  app.get('/wallet', async (req) => wallet(ctx, await customerId(req)));

  // ── History ──
  app.get('/transactions', async (req) => {
    const q = z
      .object({ limit: z.coerce.number().int().min(1).max(100).optional(), before: z.string().optional(), type: z.string().optional() })
      .parse(req.query);
    return money.listTransactions(ctx, await customerId(req), q);
  });
  app.get('/transactions/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    return money.getTransaction(ctx, await customerId(req), id);
  });

  // ── Banks & withdrawals ──
  app.get('/banks', async () => ctx.providers.payments.listBanks());
  app.post('/banks/resolve', async (req) => {
    await customerId(req);
    const body = z.object({ bankCode: z.string(), accountNumber: z.string().regex(/^\d{10}$/) }).parse(req.body);
    const result = await ctx.providers.payments.resolveAccount(body.bankCode, body.accountNumber);
    if (!result) return { found: false as const };
    return { found: true as const, accountName: result.accountName };
  });
  app.get('/beneficiaries', async (req) => {
    const { rows } = await ctx.db.query(
      `select id, bank_code as "bankCode", bank_name as "bankName", account_number as "accountNumber", account_name as "accountName"
       from beneficiaries where user_id = $1 order by created_at desc`,
      [await customerId(req)],
    );
    return rows;
  });
  app.get('/fees/withdrawal', async (req) => {
    const q = z.object({ amount }).parse(req.query);
    return money.quoteWithdrawal(q.amount);
  });
  app.post('/withdrawals', async (req) => {
    const userId = await customerId(req);
    const body = z
      .object({
        bankCode: z.string(),
        accountNumber: z.string().regex(/^\d{10}$/),
        amount,
        narration: z.string().max(100).optional(),
        pin,
        saveBeneficiary: z.boolean().optional(),
      })
      .parse(req.body);
    const { pin: _pin, ...fingerprint } = body;
    return idempotent(ctx.db, userId, req.headers['idempotency-key'] as string | undefined, { ...fingerprint, amount: body.amount.toString() }, () =>
      money.withdraw(ctx, userId, body),
    );
  });

  // ── Transfers ──
  app.post('/transfers/lookup', async (req) => {
    const body = z.object({ recipient: z.string().min(3) }).parse(req.body);
    return money.lookupRecipient(ctx, await customerId(req), body.recipient);
  });
  app.post('/transfers', async (req) => {
    const userId = await customerId(req);
    const body = z.object({ recipient: z.string().min(3), amount, narration: z.string().max(100).optional(), pin }).parse(req.body);
    const { pin: _pin, ...fingerprint } = body;
    return idempotent(ctx.db, userId, req.headers['idempotency-key'] as string | undefined, { ...fingerprint, amount: body.amount.toString() }, () =>
      money.transfer(ctx, userId, body),
    );
  });

  // ── Bills ──
  app.get('/bills/billers', async (req) => {
    const q = z.object({ category: z.enum(['airtime', 'data', 'electricity', 'tv']).optional() }).parse(req.query);
    return money.listBillers(ctx, q.category);
  });
  app.post('/bills/validate', async (req) => {
    await customerId(req);
    const body = z.object({ billerId: z.string(), customerId: z.string().min(5) }).parse(req.body);
    return money.validateBillCustomer(ctx, body.billerId, body.customerId);
  });
  app.post('/bills/pay', async (req) => {
    const userId = await customerId(req);
    const body = z
      .object({ billerId: z.string(), productId: z.string().optional(), customerId: z.string().min(5), amount: amount.optional(), pin })
      .parse(req.body);
    const { pin: _pin, ...fingerprint } = body;
    return idempotent(ctx.db, userId, req.headers['idempotency-key'] as string | undefined, { ...fingerprint, amount: body.amount?.toString() }, () =>
      money.payBill(ctx, userId, body),
    );
  });

  // ── Notifications ──
  app.get('/notifications', async (req) => support.listNotifications(ctx, await customerId(req)));
  app.post('/notifications/read-all', async (req) => {
    await support.markAllRead(ctx, await customerId(req));
    return { ok: true };
  });

  // ── Support ──
  app.get('/support/tickets', async (req) => support.listTickets(ctx, await customerId(req)));
  app.post('/support/tickets', async (req) => {
    const body = z
      .object({
        subject: z.string().min(3).max(120),
        category: z.enum(['general', 'payment', 'account', 'kyc', 'bills']).optional(),
        message: z.string().min(1).max(4000),
        transactionId: uuid.optional(),
      })
      .parse(req.body);
    return support.createTicket(ctx, await customerId(req), body);
  });
  app.get('/support/tickets/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    return support.getTicket(ctx, id, await customerId(req));
  });
  app.post('/support/tickets/:id/messages', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ body: z.string().min(1).max(4000) }).parse(req.body);
    return support.addMessage(ctx, id, body.body, { type: 'customer', userId: await customerId(req) });
  });

  // ── Sandbox helpers (never registered in live mode) ──
  if (ctx.config.SANDBOX) {
    app.post('/dev/fund', async (req) => {
      const userId = await customerId(req);
      const body = z.object({ amount }).parse(req.body);
      const va = await ctx.db.query<{ account_number: string }>('select account_number from virtual_accounts where user_id = $1', [userId]);
      if (!va.rows[0]) throw unauthorized('Verify your BVN first to get an account number');
      return money.creditDeposit(ctx, {
        accountNumber: va.rows[0].account_number,
        amount: body.amount,
        providerRef: `sandbox_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        senderName: 'Sandbox Bank Transfer',
        senderBank: 'Sandbox Bank',
      });
    });
  }
}
