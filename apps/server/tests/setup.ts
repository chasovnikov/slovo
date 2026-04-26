import { config as dotenv } from 'dotenv';
dotenv();

// Override DB to use a test-specific schema so tests don't pollute dev data
process.env['DATABASE_URL'] =
  process.env['TEST_DATABASE_URL'] ?? process.env['DATABASE_URL'] ?? '';
