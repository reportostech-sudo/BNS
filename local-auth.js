import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
export async function initializeLocalAuth(memory, hash) {
  const ephemeral = process.env.COMMERCE_EPHEMERAL === 'true';
  if (!ephemeral) {
    try {
      const saved = JSON.parse(
        await readFile(new URL('./data/users.json', import.meta.url), 'utf8'),
      );
      memory.users = saved.users;
      memory.project_members = saved.project_members;
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }
  let pending = Promise.resolve();
  async function persist() {
    if (ephemeral) return;
    const snapshot = JSON.stringify({
      users: memory.users,
      project_members: memory.project_members,
    });
    pending = pending
      .catch(() => {})
      .then(async () => {
        await mkdir(new URL('./data/', import.meta.url), { recursive: true });
        await writeFile(new URL('./data/users.tmp', import.meta.url), snapshot);
        await rename(
          new URL('./data/users.tmp', import.meta.url),
          new URL('./data/users.json', import.meta.url),
        );
      });
    await pending;
  }
  if (!memory.users.some((u) => u.role === 'director') && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length < 12)
      throw Error('Administrator password must contain 12+ characters');
    memory.users.push({
      id: randomUUID(),
      name: 'Administrator',
      email: (process.env.ADMIN_EMAIL || 'admin@nirman.local').toLowerCase(),
      username: process.env.ADMIN_USERNAME || 'admin',
      role: 'director',
      active: true,
      permissions: null,
      password_hash: await hash(process.env.ADMIN_PASSWORD),
    });
    await persist();
  }
  return persist;
}
