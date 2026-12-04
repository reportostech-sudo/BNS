import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function productionUpdate(method, body, user, fail) {
  const directory = process.env.UPDATE_CHANNEL_DIR;
  if (!directory || process.env.NODE_ENV !== 'production')
    return method === 'GET' ? { status: 'disabled' } : fail('Updates are disabled', 409);
  const state = JSON.parse(
    await readFile(join(directory, 'status.json'), 'utf8').catch(() => '{}'),
  );
  if (method === 'GET') return { status: 'waiting', ...state };
  if (method !== 'POST') return fail('Method unavailable', 405);
  if (
    state.status !== 'available' ||
    !/^sha256:[a-f0-9]{64}$/.test(state.digest) ||
    body.digest !== state.digest
  )
    return fail('Refresh to check the available release', 409);
  try {
    await writeFile(
      join(directory, 'inbox', 'request.json'),
      JSON.stringify({ digest: state.digest, actor: user.id }),
      { flag: 'wx', mode: 0o600 },
    );
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  return { status: 'queued' };
}
