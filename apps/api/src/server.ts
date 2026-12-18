import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { migrate } from './db/migrate.ts';

const config = loadConfig();
if (process.env.MIGRATE_ON_START !== 'false') await migrate(config.DATABASE_URL);
const app = await buildApp({ config });

const shutdown = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
