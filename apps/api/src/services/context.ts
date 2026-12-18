import type { FastifyBaseLogger } from 'fastify';
import type { Config } from '../config.ts';
import type { Db, Queryable } from '../db/pool.ts';
import type { Providers } from '../providers/types.ts';

export interface Ctx {
  db: Db;
  config: Config;
  providers: Providers;
  log: Pick<FastifyBaseLogger, 'info' | 'warn' | 'error'>;
}

export async function audit(
  q: Queryable,
  entry: {
    actorType: 'customer' | 'staff' | 'system';
    actorId?: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
    data?: Record<string, unknown>;
  },
) {
  await q.query(
    `insert into audit_log (actor_type, actor_id, action, target_type, target_id, data) values ($1,$2,$3,$4,$5,$6)`,
    [
      entry.actorType,
      entry.actorId ?? null,
      entry.action,
      entry.targetType ?? null,
      entry.targetId ?? null,
      JSON.stringify(entry.data ?? {}),
    ],
  );
}

export async function notify(
  q: Queryable,
  userId: string,
  title: string,
  body: string,
  category: 'account' | 'transaction' | 'security' | 'support' = 'transaction',
) {
  await q.query('insert into notifications (user_id, title, body, category) values ($1,$2,$3,$4)', [
    userId,
    title,
    body,
    category,
  ]);
}

export async function flagsFor(q: Queryable, country: string): Promise<Record<string, boolean>> {
  const { rows } = await q.query<{ key: string; enabled: boolean }>(
    'select key, enabled from feature_flags where country = $1',
    [country],
  );
  return Object.fromEntries(rows.map((r) => [r.key, r.enabled]));
}
