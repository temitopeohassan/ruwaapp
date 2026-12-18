import type { Db } from '../db/pool.ts';
import { sha256 } from '../lib/crypto.ts';
import { AppError, badRequest, conflict, unprocessable } from '../lib/errors.ts';

/**
 * Duplicate-request protection. The first request with a key runs; repeats with
 * the same key and body get the stored response; the same key with a different
 * body is rejected. A request that fails releases its key so it can be retried.
 */
export async function idempotent<T>(
  db: Db,
  userId: string,
  key: string | undefined,
  body: unknown,
  run: () => Promise<T>,
): Promise<T> {
  if (!key || key.length < 8 || key.length > 128) {
    throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Send a unique Idempotency-Key header (8-128 characters)');
  }
  const hash = sha256(JSON.stringify(body ?? {}));
  const inserted = await db.query(
    `insert into idempotency_keys (user_id, key, request_hash) values ($1,$2,$3) on conflict do nothing returning key`,
    [userId, key, hash],
  );
  if (inserted.rowCount === 0) {
    const { rows } = await db.query<{ request_hash: string; response: T | null }>(
      'select request_hash, response from idempotency_keys where user_id = $1 and key = $2',
      [userId, key],
    );
    const row = rows[0]!;
    if (row.request_hash !== hash) throw unprocessable('IDEMPOTENCY_KEY_REUSED', 'This request key was already used for a different request');
    if (row.response === null) throw conflict('REQUEST_IN_PROGRESS', 'This request is still being processed');
    return row.response;
  }
  try {
    const result = await run();
    await db.query('update idempotency_keys set response = $3, status_code = 200 where user_id = $1 and key = $2', [
      userId,
      key,
      JSON.stringify(result),
    ]);
    return result;
  } catch (err) {
    if (err instanceof AppError) {
      await db.query('delete from idempotency_keys where user_id = $1 and key = $2', [userId, key]);
    }
    throw err;
  }
}
