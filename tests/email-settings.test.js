import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEmailSettings, loadEmailEnvironment } from '../email-settings.js';

const director = { id: 'director', role: 'director', email: 'director@nirman.test' };
const preview = {
  enabled: true,
  transport: 'preview',
  from: 'notifications@nirman.test',
  host: '',
  port: 587,
  username: '',
  password: '',
};

test('email settings persist with restricted permissions and never expose saved passwords', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nirman-email-settings-'));
  try {
    const env = { EMAIL_ENABLED: 'false' };
    const service = createEmailSettings({ env, root });
    await assert.rejects(service.get({ role: 'accountant' }), (error) => error.status === 403);
    await assert.rejects(
      service.save({ role: 'accountant' }, preview),
      (error) => error.status === 403,
    );
    await assert.rejects(service.verify({ role: 'accountant' }), (error) => error.status === 403);
    await assert.rejects(service.sendTest({ role: 'accountant' }), (error) => error.status === 403);
    const saved = await service.save(director, { ...preview, password: 'private-test-password' });
    assert.equal(saved.password_configured, true);
    assert.equal(JSON.stringify(saved).includes('private-test-password'), false);
    assert.equal((await stat(join(root, 'email-settings.json'))).mode & 0o777, 0o600);
    const reloaded = createEmailSettings({ env, root });
    assert.deepEqual(await reloaded.get(director), saved);
    await reloaded.save(director, preview);
    assert.equal((await loadEmailEnvironment(env, root)).SMTP_PASSWORD, 'private-test-password');
    await reloaded.save(director, { ...preview, clear_password: true });
    assert.equal((await reloaded.get(director)).password_configured, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('email tests use saved settings, fixed recipient and redact provider errors', async () => {
  let received,
    closed = 0;
  const service = createEmailSettings({
    env: {},
    ephemeral: true,
    serviceFactory: async () => ({
      enabled: true,
      mode: 'preview',
      verify: async () => {},
      send: async (message) => {
        received = message;
      },
      close: () => {
        closed++;
      },
    }),
  });
  await service.save(director, preview);
  assert.equal((await service.verify(director)).ok, true);
  await assert.rejects(service.sendTest(director), (error) => error.status === 429);
  await service.sendTest({ ...director, id: 'second' });
  assert.equal(received.to, director.email);
  assert.equal(closed, 2);
  const failing = createEmailSettings({
    env: {},
    ephemeral: true,
    serviceFactory: async () => ({
      enabled: true,
      verify: async () => {
        throw Error('private SMTP server password');
      },
      close: () => {},
    }),
  });
  await failing.save(director, preview);
  await assert.rejects(
    failing.verify(director),
    (error) => error.status === 400 && !error.message.includes('private SMTP'),
  );
});

test('invalid settings and production preview cannot be persisted', async () => {
  const service = createEmailSettings({ env: {}, ephemeral: true });
  await assert.rejects(service.save(director, { ...preview, from: 'bad\r\nheader' }));
  await assert.rejects(service.save(director, { ...preview, port: 0 }));
  await assert.rejects(service.save(director, { ...preview, transport: 'smtp' }));
  const prod = createEmailSettings({ env: { NODE_ENV: 'production' }, ephemeral: true });
  await assert.rejects(prod.save(director, preview), /development/);
  const env = {
    EMAIL_ENABLED: 'true',
    EMAIL_TRANSPORT: 'smtp',
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'old-user',
    SMTP_PASSWORD: 'env-secret',
    EMAIL_FROM: 'n@example.com',
  };
  const smtp = createEmailSettings({ env, ephemeral: true });
  await assert.rejects(
    smtp.save(director, {
      ...preview,
      transport: 'smtp',
      host: 'smtp.other.com',
      username: 'new-user',
    }),
    /Enter the SMTP password/,
  );
  assert.equal((await smtp.get(director)).host, 'smtp.example.com');
});

test('purchase order email preview contains the generated PDF attachment', async () => {
  const root = await mkdtemp(join(tmpdir(), 'nirman-email-po-'));
  try {
    const service = createEmailSettings({ env: {}, root });
    await service.save(director, preview);
    const message = {
      to: 'buyer@example.test',
      subject: 'Purchase order PO-42',
      text: 'Please find the purchase order attached.',
      file: { filename: 'PO-42.pdf', buffer: Buffer.from('%PDF-1.7 test') },
    };
    const result = await service.sendDocument(message);
    assert.equal(result.preview, true);
    const previewRoot = join(root, 'email-preview');
    const [name] = await readdir(previewRoot);
    const saved = JSON.parse(await readFile(join(previewRoot, name), 'utf8'));
    assert.equal(saved.to, message.to);
    assert.equal(saved.subject, message.subject);
    assert.equal(saved.attachments[0].filename, message.file.filename);
    assert.equal(saved.attachments[0].contentType, 'application/pdf');
    assert.deepEqual(Buffer.from(saved.attachments[0].content.data), message.file.buffer);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
