/* eslint no-control-regex: "off" -- remove control characters from user-supplied names */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
const root = new URL('./data/task-files/', import.meta.url);
const fail = (m) => {
  throw Object.assign(Error(m), { status: 400 });
};
export function validateTaskFiles(input) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 5) fail('Attach up to 5 files');
  let total = 0;
  return input.map((f) => {
    if (!f || typeof f.data !== 'string' || !f.data || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data))
      fail('Invalid task file');
    const bytes = Buffer.from(f.data, 'base64');
    total += bytes.length;
    if (!bytes.length || bytes.length > 5 * 1024 * 1024 || total > 10 * 1024 * 1024)
      fail('Each file must be at most 5 MB; total at most 10 MB');
    let type, ext;
    if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))) {
      type = 'image/jpeg';
      ext = 'jpg';
    } else if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      type = 'image/png';
      ext = 'png';
    } else if (
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP'
    ) {
      type = 'image/webp';
      ext = 'webp';
    } else if (bytes.toString('ascii', 0, 5) === '%PDF-') {
      type = 'application/pdf';
      ext = 'pdf';
    } else fail('Use JPG, PNG, WebP photos or PDF documents');
    const id = randomUUID();
    return {
      bytes,
      meta: {
        id,
        name: String(f.name || 'Task attachment')
          .replace(/[\x00-\x1f]/g, '')
          .slice(0, 160),
        type,
        size: bytes.length,
        file: id + '.' + ext,
      },
    };
  });
}
export async function saveTaskFiles(input, created = []) {
  if (input == null) return [];
  const files = validateTaskFiles(input);
  await mkdir(root, { recursive: true });
  for (const f of files) {
    created.push(f.meta);
    await writeFile(new URL(f.meta.file, root), f.bytes, { flag: 'wx' });
  }
  return files.map((f) => f.meta);
}
export async function removeTaskFiles(files) {
  for (const f of files) await unlink(new URL(f.file, root)).catch(() => {});
}
export async function readTaskFile(meta) {
  return readFile(new URL(meta.file, root));
}
