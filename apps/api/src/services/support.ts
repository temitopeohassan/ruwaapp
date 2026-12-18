import { withTx } from '../db/pool.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { audit, notify, type Ctx } from './context.ts';

export async function listNotifications(ctx: Ctx, userId: string) {
  const { rows } = await ctx.db.query(
    `select id, title, body, category, read_at as "readAt", created_at as "createdAt"
     from notifications where user_id = $1 order by created_at desc limit 50`,
    [userId],
  );
  const unread = await ctx.db.query<{ n: string }>('select count(*) n from notifications where user_id = $1 and read_at is null', [userId]);
  return { items: rows, unread: Number(unread.rows[0]!.n) };
}

export async function markAllRead(ctx: Ctx, userId: string) {
  await ctx.db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [userId]);
}

export async function listTickets(ctx: Ctx, userId: string) {
  const { rows } = await ctx.db.query(
    `select t.id, t.subject, t.category, t.status, t.created_at as "createdAt", t.updated_at as "updatedAt",
            (select body from support_messages m where m.ticket_id = t.id order by created_at desc limit 1) as "lastMessage"
     from support_tickets t where user_id = $1 order by updated_at desc`,
    [userId],
  );
  return rows;
}

export async function getTicket(ctx: Ctx, ticketId: string, userId?: string) {
  const { rows } = await ctx.db.query(
    `select t.id, t.subject, t.category, t.status, t.priority, t.user_id as "userId", t.transaction_id as "transactionId",
            t.created_at as "createdAt", t.updated_at as "updatedAt",
            u.first_name || ' ' || u.last_name as "customerName", u.phone as "customerPhone"
     from support_tickets t join users u on u.id = t.user_id
     where t.id = $1 and ($2::uuid is null or t.user_id = $2)`,
    [ticketId, userId ?? null],
  );
  if (!rows[0]) throw notFound('Ticket');
  const messages = await ctx.db.query(
    `select m.id, m.author, m.body, m.created_at as "createdAt", s.name as "staffName"
     from support_messages m left join staff_users s on s.id = m.staff_id
     where ticket_id = $1 order by m.created_at`,
    [ticketId],
  );
  return { ...rows[0], messages: messages.rows };
}

export async function createTicket(
  ctx: Ctx,
  userId: string,
  input: { subject: string; category?: string; message: string; transactionId?: string },
) {
  if (!input.subject.trim() || !input.message.trim()) throw badRequest('INVALID_TICKET', 'Add a subject and a message');
  const id = await withTx(ctx.db, async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `insert into support_tickets (user_id, subject, category, transaction_id, priority)
       values ($1,$2,$3,$4,$5) returning id`,
      [userId, input.subject.trim(), input.category ?? 'general', input.transactionId ?? null, input.transactionId ? 'high' : 'normal'],
    );
    await tx.query(`insert into support_messages (ticket_id, author, body) values ($1,'customer',$2)`, [rows[0]!.id, input.message.trim()]);
    await notify(tx, userId, 'We got your message', 'A member of our team will reply soon. You will get a notification.', 'support');
    return rows[0]!.id;
  });
  return getTicket(ctx, id, userId);
}

export async function addMessage(
  ctx: Ctx,
  ticketId: string,
  body: string,
  author: { type: 'customer'; userId: string } | { type: 'staff'; staffId: string },
) {
  if (!body.trim()) throw badRequest('EMPTY_MESSAGE', 'Write a message');
  const ticket = await getTicket(ctx, ticketId, author.type === 'customer' ? author.userId : undefined);
  await withTx(ctx.db, async (tx) => {
    await tx.query('insert into support_messages (ticket_id, author, staff_id, body) values ($1,$2,$3,$4)', [
      ticketId,
      author.type,
      author.type === 'staff' ? author.staffId : null,
      body.trim(),
    ]);
    const status = author.type === 'staff' ? 'pending_customer' : 'open';
    await tx.query('update support_tickets set status = $2, updated_at = now() where id = $1', [ticketId, status]);
    if (author.type === 'staff') {
      await notify(tx, ticket.userId as string, 'Support replied', `New reply on "${ticket.subject as string}"`, 'support');
      await audit(tx, { actorType: 'staff', actorId: author.staffId, action: 'ticket.reply', targetType: 'ticket', targetId: ticketId });
    }
  });
  return getTicket(ctx, ticketId, author.type === 'customer' ? author.userId : undefined);
}
