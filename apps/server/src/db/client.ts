import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { config } from '../config.js';
import type { Database } from './schema.js';

const pool = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 10,
});

export const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool }),
  // No query logging in production — could leak metadata
  log: config.NODE_ENV === 'development' ? ['query'] : [],
});
