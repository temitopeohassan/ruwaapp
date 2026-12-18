import pg from 'pg';
import { migrate } from '../src/db/migrate.ts';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://ruwa:ruwa@localhost:5432/ruwa_test';

/** Rebuilds the test database schema once per test run. */
export default async function setup() {
  const client = new pg.Client({ connectionString: TEST_DB });
  await client.connect();
  await client.query('drop schema if exists public cascade');
  await client.query('create schema public');
  await client.end();
  await migrate(TEST_DB, () => undefined);
}
