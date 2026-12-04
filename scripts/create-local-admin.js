import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes, randomUUID, scryptSync } from 'node:crypto';
const path = new URL('../data/users.json', import.meta.url);
let saved = { users: [], project_members: [] };
try {
  saved = JSON.parse(await readFile(path, 'utf8'));
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
if (saved.users.some((u) => u.username === 'admin')) {
  console.log('An admin username already exists; no password was changed.');
  process.exit(0);
}
const password = 'Nirman!' + randomBytes(15).toString('base64url'),
  salt = randomBytes(16).toString('hex');
saved.users.push({
  id: randomUUID(),
  name: 'Administrator',
  username: 'admin',
  email: 'admin@nirman.local',
  role: 'director',
  active: true,
  permissions: null,
  password_hash: salt + ':' + scryptSync(password, salt, 64).toString('hex'),
});
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(path, JSON.stringify(saved));
console.log(JSON.stringify({ username: 'admin', email: 'admin@nirman.local', password }));
