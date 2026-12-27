/**
 * Background worker: polls partners for transactions whose outcome is still
 * unknown and checks the ledger for drift. Runs as its own process.
 */
import pino from 'pino';
import { loadConfig } from './config.ts';
import { createPool } from './db/pool.ts';
import { trialBalance } from './ledger/ledger.ts';
import { buildProviders } from './providers/index.ts';
import { reconcileKyc } from './services/account.ts';
import { reconcilePending } from './services/money.ts';

const config = loadConfig();
const log = pino({ level: 'info' });
const db = createPool(config.DATABASE_URL);
const ctx = { db, config, providers: buildProviders(config, log), log };

let stopping = false;
process.on('SIGTERM', () => (stopping = true));
process.on('SIGINT', () => (stopping = true));

let tick = 0;
while (!stopping) {
  try {
    const r = await reconcilePending(ctx);
    if (r.checked) log.info(r, 'reconciled pending transactions');
    if (tick % 30 === 0) await reconcileKyc(ctx);
    if (tick++ % 60 === 0) {
      const tb = await trialBalance(db);
      if (!tb.balanced || tb.driftedAccounts.length) log.error({ tb }, 'LEDGER OUT OF BALANCE');
    }
  } catch (err) {
    log.error({ err }, 'worker tick failed');
  }
  await new Promise((r) => setTimeout(r, 10_000));
}
await db.end();
