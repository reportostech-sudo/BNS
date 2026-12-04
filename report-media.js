/* eslint no-control-regex: "off" -- remove control characters from user-supplied names */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, unlink, readFile } from 'node:fs/promises';
const root = new URL('./data/report-media/', import.meta.url);
const fail = (m) => {
  throw Object.assign(Error(m), { status: 400 });
};
export async function saveReportMedia(input, created) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 6) fail('Attach up to 6 photos/videos at a time');
  let total = 0;
  const prepared = input.map((f) => {
    if (
      !f ||
      typeof f.data !== 'string' ||
      !f.data.length ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(f.data)
    )
      fail('Invalid attachment');
    const bytes = Buffer.from(f.data, 'base64');
    total += bytes.length;
    if (bytes.length > 20 * 1024 * 1024 || !bytes.length || total > 20 * 1024 * 1024)
      fail('Attachments must total at most 20 MB');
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
    } else if (
      bytes.toString('ascii', 4, 8) === 'ftyp' &&
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'MSNV'].includes(
        bytes.toString('ascii', 8, 12),
      )
    ) {
      type = 'video/mp4';
      ext = 'mp4';
    } else if (
      bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])) &&
      bytes.subarray(0, 4096).includes(Buffer.from('webm'))
    ) {
      type = 'video/webm';
      ext = 'webm';
    } else fail('Use JPG, PNG, WebP photos or MP4/WebM videos');
    const id = randomUUID();
    return {
      bytes,
      meta: {
        id,
        name: String(f.name || 'Site attachment')
          .replace(/[\x00-\x1f]/g, '')
          .slice(0, 160),
        type,
        size: bytes.length,
        file: id + '.' + ext,
        created_at: new Date().toISOString(),
      },
    };
  });
  await mkdir(root, { recursive: true });
  for (const f of prepared) {
    created.push(f.meta);
    await writeFile(new URL(f.meta.file, root), f.bytes, { flag: 'wx' });
  }
  return prepared.map((f) => f.meta);
}
export async function removeReportMedia(files) {
  for (const f of files) await unlink(new URL(f.file, root)).catch(() => {});
}
export async function readReportMedia(meta) {
  return readFile(new URL(meta.file, root));
}
