import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hmacSha512, safeEqualHex, sha256 } from '../lib/crypto.ts';
import { badRequest, notFound, unauthorized } from '../lib/errors.ts';
import type { Paystack } from '../providers/paystack.ts';
import { applyKycResult } from '../services/account.ts';
import type { Ctx } from '../services/context.ts';
import { creditDeposit, refreshBill, settle } from '../services/money.ts';

const event = z.discriminatedUnion('event', [
  z.object({
    event: z.literal('virtual_account.credited'),
    id: z.string(),
    data: z.object({
      accountNumber: z.string(),
      amount: z.string().regex(/^\d+$/),
      providerRef: z.string(),
      senderName: z.string().optional(),
      senderBank: z.string().optional(),
    }),
  }),
  z.object({
    event: z.enum(['payout.successful', 'payout.failed', 'bill.successful', 'bill.failed']),
    id: z.string(),
    data: z.object({ reference: z.string(), providerRef: z.string().optional(), reason: z.string().optional(), token: z.string().optional() }),
  }),
]);

/**
 * Partner webhooks. Each request is signed with HMAC-SHA512 over the raw body
 * (header x-ruwa-signature), stored once per (provider, event id), then applied.
 * Replays are acknowledged without being applied again.
 */
export async function webhookRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, { raw: body as string, json: JSON.parse(body as string) });
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.post('/payments', async (req, reply) => {
    const { raw, json } = req.body as { raw: string; json: unknown };
    const signature = String(req.headers['x-ruwa-signature'] ?? '');
    if (!safeEqualHex(signature, hmacSha512(ctx.config.WEBHOOK_SECRET, raw))) throw unauthorized('Bad signature');
    const evt = event.parse(json);

    const stored = await ctx.db.query(
      `insert into webhook_events (provider, event_id, payload) values ('payments', $1, $2) on conflict do nothing returning id`,
      [evt.id, raw],
    );
    if (!stored.rowCount) {
      const prior = await ctx.db.query<{ processed_at: Date | null }>(
        `select processed_at from webhook_events where provider = 'payments' and event_id = $1`,
        [evt.id],
      );
      if (prior.rows[0]?.processed_at) return reply.send({ ok: true, duplicate: true });
    }

    if (evt.event === 'virtual_account.credited') {
      await creditDeposit(ctx, { ...evt.data, amount: BigInt(evt.data.amount) });
    } else {
      const status = evt.event.endsWith('successful') ? 'successful' : 'failed';
      await settle(ctx, evt.data.reference, status, evt.data);
    }
    await ctx.db.query(`update webhook_events set processed_at = now() where provider = 'payments' and event_id = $1`, [evt.id]);
    return reply.send({ ok: true });
  });

  // ── Paystack: BVN results and deposits ──
  app.post('/paystack', async (req, reply) => {
    const { paystack } = ctx.providers;
    if (!paystack) throw notFound('Webhook');
    const { raw, json } = req.body as { raw: string; json: unknown };
    if (!paystack.verifyWebhook(req.headers, raw)) throw unauthorized('Bad signature');
    const { event: name, data } = z.object({ event: z.string(), data: z.unknown() }).parse(json);

    // Kept as a record only. Paystack events carry no id, so every delivery is
    // applied, and each handler below ignores work that is already done.
    const eventId = `${name}:${sha256(raw)}`;
    await ctx.db.query(`insert into webhook_events (provider, event_id, payload) values ('paystack', $1, $2) on conflict do nothing`, [eventId, raw]);

    if (name === 'customeridentification.success' || name === 'customeridentification.failed') {
      const d = z.object({ customer_code: z.string(), reason: z.string().nullish() }).parse(data);
      await applyKycResult(ctx, d.customer_code, name.endsWith('success'), d.reason ?? undefined);
    } else if (name === 'charge.success') {
      await creditPaystackDeposit(ctx, paystack, data);
    }
    await ctx.db.query(`update webhook_events set processed_at = now() where provider = 'paystack' and event_id = $1`, [eventId]);
    return reply.send({ ok: true });
  });

  // ── Reloadly: a hint that a payment finished ──
  // The body is not trusted. It only names a reference; the outcome is read
  // back from Reloadly, so a forged call cannot settle or refund anything.
  app.post('/reloadly', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { json } = req.body as { json: unknown };
    const ref = z.string().nullish();
    const body = z
      .object({ data: z.object({ transaction: z.object({ customIdentifier: ref, referenceId: ref }).nullish() }) })
      .safeParse(json);
    const t = body.data?.data.transaction;
    const reference = t?.customIdentifier ?? t?.referenceId;
    if (reference) {
      // Reloadly cuts callbacks off after 3 seconds, so answer first. The worker covers any failure.
      refreshBill(ctx, reference).catch((err) => ctx.log.error({ err, reference }, 'Reloadly webhook check failed'));
    }
    return reply.send({ ok: true });
  });
}

const deposit = z.object({
  reference: z.string(),
  authorization: z.object({
    channel: z.string().nullish(),
    receiver_bank_account_number: z.string().nullish(),
    sender_name: z.string().nullish(),
    sender_bank: z.string().nullish(),
  }),
});

async function creditPaystackDeposit(ctx: Ctx, paystack: Paystack, data: unknown) {
  const parsed = deposit.safeParse(data);
  // Card and other charges on the same Paystack account are not wallet deposits.
  if (!parsed.success || parsed.data.authorization.channel !== 'dedicated_nuban') return;
  const { reference, authorization: from } = parsed.data;
  if (!from.receiver_bank_account_number) throw badRequest('INVALID_DEPOSIT', 'The deposit has no receiving account');
  const paid = await paystack.verifyTransaction(reference);
  if (!paid.successful || paid.currency !== 'NGN' || paid.reference !== reference) {
    throw badRequest('DEPOSIT_NOT_CONFIRMED', 'Paystack did not confirm this deposit');
  }
  await creditDeposit(ctx, {
    accountNumber: from.receiver_bank_account_number,
    amount: paid.amount,
    fee: paid.fee,
    providerRef: reference,
    senderName: from.sender_name ?? undefined,
    senderBank: from.sender_bank ?? undefined,
  });
}
