import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { productionUpdate } from '../production-updates.js';

test('production queues only the displayed tested digest and coalesces repeated clicks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bns-updates-'));
  try {
    process.env.UPDATE_CHANNEL_DIR = dir;
    const fail = (message) => {
      throw Error(message);
    };
    const call = (method, body = {}) => productionUpdate(method, body, { id: 'director' }, fail);
    process.env.NODE_ENV = 'development';
    assert.equal((await call('GET')).status, 'disabled');
    await assert.rejects(call('POST'), /disabled/);
    process.env.NODE_ENV = 'production';
    await mkdir(join(dir, 'inbox'));
    const digest = 'sha256:' + 'a'.repeat(64);
    await writeFile(join(dir, 'status.json'), JSON.stringify({ status: 'available', digest }));
    await assert.rejects(call('POST', { digest: 'other' }), /Refresh/);
    await Promise.all([call('POST', { digest }), call('POST', { digest })]);
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'inbox/request.json'))), {
      digest,
      actor: 'director',
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
