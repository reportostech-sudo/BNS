import pg from '../postgres.js';
import { applySchema } from '../schema-setup.js';
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in .env first.');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const client = await pool.connect();
  try {
    const result = await applySchema(client);
    console.log(
      `PostgreSQL schema ready: ${result.migrations} migrations applied. Business data was not imported.`,
    );
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
