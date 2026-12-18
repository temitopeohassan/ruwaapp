import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { unauthorized } from '../lib/errors.ts';
import * as c from '../services/console.ts';
import * as support from '../services/support.ts';
import { uuid } from './schemas.ts';

async function staffOf(req: FastifyRequest): Promise<c.Staff> {
  try {
    const p = await req.jwtVerify<{ typ: string; sub: string; role: c.StaffRole; name: string; email: string }>();
    if (p.typ !== 'staff') throw new Error('wrong token type');
    return { id: p.sub, role: p.role, name: p.name, email: p.email };
  } catch {
    throw unauthorized();
  }
}

export async function consoleRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const page = z.object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    offset: z.coerce.number().int().min(0).optional(),
  });

  app.post('/auth/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = z.object({ email: z.string(), password: z.string() }).parse(req.body);
    const staff = await c.staffLogin(ctx, body.email, body.password);
    return {
      token: app.jwt.sign({ typ: 'staff', sub: staff.id, role: staff.role, name: staff.name, email: staff.email } as never, { expiresIn: '12h' }),
      staff,
    };
  });
  app.get('/me', async (req) => staffOf(req));

  app.get('/overview', async (req) => {
    await staffOf(req);
    return c.overview(ctx);
  });

  app.get('/customers', async (req) => {
    await staffOf(req);
    return c.listCustomers(ctx, page.extend({ search: z.string().optional() }).parse(req.query));
  });
  app.get('/customers/:id', async (req) => {
    await staffOf(req);
    return c.customerDetail(ctx, z.object({ id: uuid }).parse(req.params).id);
  });
  app.post('/customers/:id/status', async (req) => {
    const staff = await staffOf(req);
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ status: z.enum(['active', 'frozen']), reason: z.string() }).parse(req.body);
    return c.setCustomerStatus(ctx, staff, id, body.status, body.reason);
  });

  app.get('/transactions', async (req) => {
    await staffOf(req);
    return c.listTransactionsAll(
      ctx,
      page.extend({ status: z.string().optional(), type: z.string().optional(), search: z.string().optional() }).parse(req.query),
    );
  });

  app.get('/ledger', async (req) => {
    await staffOf(req);
    return c.ledgerView(ctx);
  });
  app.post('/reconciliation/run', async (req) => c.runReconciliation(ctx, await staffOf(req)));

  app.get('/kyc', async (req) => {
    await staffOf(req);
    return c.kycQueue(ctx);
  });
  app.post('/kyc/:id/decision', async (req) => {
    const staff = await staffOf(req);
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ decision: z.enum(['verified', 'rejected']), reason: z.string().optional() }).parse(req.body);
    return c.decideKyc(ctx, staff, id, body.decision, body.reason);
  });

  app.get('/tickets', async (req) => {
    await staffOf(req);
    return c.listAllTickets(ctx, z.object({ status: z.string().optional() }).parse(req.query).status);
  });
  app.get('/tickets/:id', async (req) => {
    await staffOf(req);
    return support.getTicket(ctx, z.object({ id: uuid }).parse(req.params).id);
  });
  app.post('/tickets/:id/messages', async (req) => {
    const staff = await staffOf(req);
    c.requireRole(staff, 'support');
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ body: z.string().min(1).max(4000) }).parse(req.body);
    return support.addMessage(ctx, id, body.body, { type: 'staff', staffId: staff.id });
  });
  app.post('/tickets/:id/status', async (req) => {
    const staff = await staffOf(req);
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z.object({ status: z.enum(['open', 'pending_customer', 'resolved', 'closed']) }).parse(req.body);
    await c.setTicketStatus(ctx, staff, id, body.status);
    return support.getTicket(ctx, id);
  });

  app.get('/flags', async (req) => {
    await staffOf(req);
    return c.listFlags(ctx);
  });
  app.post('/flags', async (req) => {
    const staff = await staffOf(req);
    const body = z.object({ key: z.string(), country: z.string(), enabled: z.boolean() }).parse(req.body);
    return c.setFlag(ctx, staff, body.key, body.country, body.enabled);
  });

  app.get('/audit', async (req) => {
    await staffOf(req);
    return c.auditTrail(ctx);
  });
}
