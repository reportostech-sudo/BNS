import { mkdtemp, mkdir, writeFile, readFile, lstat } from 'node:fs/promises';
import { resolve, join, sep, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { verifyLocalArchive } from './local-backups.js';
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
export async function runRecoveryDrill(bytes, { parent = tmpdir() } = {}) {
  const integrity = await verifyLocalArchive(bytes),
    archive = JSON.parse(gunzipSync(bytes));
  for (const entry of archive.files) {
    if (
      entry.path !== 'runtime-snapshot.json' &&
      !/^data\/(?:[a-z0-9-]+\.json|(?:report-media|task-files)\/[a-zA-Z0-9_./-]+)$/.test(entry.path)
    )
      throw Error('Unsupported recovery path');
    if (entry.path.split('/').some((part) => !part || part === '.' || part === '..'))
      throw Error('Unsafe recovery path');
  }
  const snapshot = JSON.parse(
    Buffer.from(archive.files.find((f) => f.path === 'runtime-snapshot.json').data, 'base64'),
  );
  if (
    !snapshot ||
    typeof snapshot !== 'object' ||
    Array.isArray(snapshot) ||
    Object.values(snapshot).some((rows) => !Array.isArray(rows))
  )
    throw Error('Invalid runtime business tables');
  const root = await mkdtemp(join(resolve(parent), 'nirman-recovery-drill-'));
  for (const entry of archive.files) {
    const target = resolve(root, ...entry.path.split('/'));
    if (!target.startsWith(root + sep)) throw Error('Recovery path escapes destination');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.from(entry.data, 'base64'), { flag: 'wx', mode: 0o600 });
    const restored = await readFile(target),
      info = await lstat(target);
    if (
      !info.isFile() ||
      info.isSymbolicLink() ||
      info.size !== entry.size ||
      hash(restored) !== entry.sha256
    )
      throw Error('Recovered file verification failed');
  }
  return {
    ...integrity,
    destination: root,
    file_recovery_tested: true,
    application_restore_tested: false,
    database_restore_tested: false,
    inventory: Object.entries(snapshot).map(([table, rows]) => ({ table, count: rows.length })),
  };
}
