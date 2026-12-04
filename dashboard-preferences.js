import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeDashboardLayout } from './public/dashboard-layout.js';

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
export async function createDashboardPreferences({
  pool,
  memory = {},
  root = fileURLToPath(new URL('./data/', import.meta.url)),
  ephemeral = process.env.COMMERCE_EPHEMERAL === 'true',
} = {}) {
  const path = join(resolve(root), 'dashboard-layouts.json');
  memory.user_dashboard_layouts ??= [];
  if (!pool && !ephemeral) {
    try {
      memory.user_dashboard_layouts = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  let queue = Promise.resolve();
  const present = (row) => ({
    version: row?.version || 0,
    widgets: normalizeDashboardLayout(row?.widgets),
  });
  return {
    async get(userId) {
      const row = pool
        ? (
            await pool.query(
              'SELECT version,widgets FROM user_dashboard_layouts WHERE user_id=$1',
              [userId],
            )
          ).rows[0]
        : memory.user_dashboard_layouts.find((row) => row.user_id === userId);
      return present(row);
    },
    async save(userId, body) {
      if (!Number.isSafeInteger(body.version) || body.version < 0)
        fail('Reload your dashboard before saving.');
      let widgets;
      try {
        widgets = normalizeDashboardLayout(body.widgets);
      } catch (error) {
        fail(error.message);
      }
      if (!Array.isArray(body.widgets)) fail('Choose your dashboard sections.');
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
            'dashboard-layout:' + userId,
          ]);
          const current = (
            await client.query(
              'SELECT version FROM user_dashboard_layouts WHERE user_id=$1 FOR UPDATE',
              [userId],
            )
          ).rows[0];
          if ((current?.version || 0) !== body.version)
            fail('Your dashboard was changed in another tab or device. Reload and try again.', 409);
          const result = await client.query(
            `INSERT INTO user_dashboard_layouts(user_id,widgets,version) VALUES($1,$2,1)
            ON CONFLICT(user_id) DO UPDATE SET widgets=EXCLUDED.widgets,version=user_dashboard_layouts.version+1,updated_at=now()
            RETURNING version,widgets`,
            [userId, JSON.stringify(widgets)],
          );
          await client.query('COMMIT');
          return present(result.rows[0]);
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      }
      const operation = queue
        .catch(() => {})
        .then(async () => {
          const rows = memory.user_dashboard_layouts;
          const current = rows.find((row) => row.user_id === userId);
          if ((current?.version || 0) !== body.version)
            fail('Your dashboard was changed in another tab. Reload and try again.', 409);
          const row = {
            user_id: userId,
            version: body.version + 1,
            widgets,
            updated_at: new Date().toISOString(),
          };
          const next = [...rows.filter((row) => row.user_id !== userId), row];
          if (!ephemeral) {
            await mkdir(resolve(root), { recursive: true });
            await writeFile(path + '.tmp', JSON.stringify(next), { mode: 0o600 });
            await rename(path + '.tmp', path);
          }
          memory.user_dashboard_layouts = next;
          return present(row);
        });
      queue = operation;
      return operation;
    },
  };
}
