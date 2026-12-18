import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hmacSha512, safeEqualHex } from '../lib/crypto.ts';
import { unauthorized } from '../lib/errors.ts';
import { creditDeposit, settle } from '../services/money.ts';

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
}
