import test from 'node:test';
import assert from 'node:assert/strict';
import { createEmailService, emailConfiguration } from '../email.js';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = {
  EMAIL_ENABLED: 'true',
  SMTP_HOST: 'smtp.example.com',
  SMTP_USER: 'mailer',
  SMTP_PASSWORD: 'test-only-secret',
  EMAIL_FROM: 'notifications@example.com',
};

test('development preview persists messages without SMTP and is forbidden in production', async () => {
  const previewRoot = await mkdtemp(join(tmpdir(), 'nirman-email-'));
  const previewEnv = {
    EMAIL_ENABLED: 'true',
    EMAIL_TRANSPORT: 'preview',
    EMAIL_FROM: 'notifications@nirman.test',
  };
  try {
    assert.throws(() => emailConfiguration({ ...previewEnv, NODE_ENV: 'production' }));
    assert.throws(() => emailConfiguration({ ...previewEnv, EMAIL_TRANSPORT: 'invalid' }));
    const email = await createEmailService({
      env: previewEnv,
      previewRoot,
      createTransport: () => {
        throw Error('Must not create SMTP transport');
      },
    });
    await email.verify();
    const result = await email.send({
      to: 'developer@nirman.test',
      subject: 'Sample',
      text: 'Preview body',
    });
    assert.equal(result.preview, true);
    const files = await readdir(previewRoot);
    assert.equal(files.length, 1);
    const saved = JSON.parse(await readFile(join(previewRoot, files[0]), 'utf8'));
    assert.equal(saved.text, 'Preview body');
    assert.equal(saved.from, previewEnv.EMAIL_FROM);
    assert.equal(saved.preview, true);
    email.close();
  } finally {
    await rm(previewRoot, { recursive: true, force: true });
  }
});

test('email stays disabled until explicitly enabled', async () => {
  assert.equal(emailConfiguration({}), null);
  assert.deepEqual(await createEmailService({ env: {} }), { enabled: false });
});

test('SMTP requires credentials and a valid sender and enforces TLS', () => {
  for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'])
    assert.throws(() => emailConfiguration({ ...env, [key]: '' }));
  assert.throws(() => emailConfiguration({ ...env, SMTP_PORT: '0' }));
  assert.throws(() =>
    emailConfiguration({ ...env, EMAIL_FROM: 'x@example.com\r\nBcc: y@example.com' }),
  );
  const normal = emailConfiguration(env).transport;
  assert.equal(normal.requireTLS, true);
  assert.equal(normal.tls.rejectUnauthorized, true);
  assert.equal(normal.disableFileAccess, true);
  assert.equal(normal.disableUrlAccess, true);
  assert.equal(emailConfiguration({ ...env, SMTP_PORT: '465' }).transport.secure, true);
});

test('service verifies without sending and restricts outbound message fields', async () => {
  const sent = [];
  let verified = false;
  const service = await createEmailService({
    env,
    createTransport: () => ({
      verify: async () => {
        verified = true;
      },
      sendMail: async (message) => {
        sent.push(message);
        return { messageId: 'test' };
      },
      close: () => {},
    }),
  });
  await service.verify();
  assert.equal(verified, true);
  assert.equal(sent.length, 0);
  await assert.rejects(
    service.send({ to: 'a@example.com,b@example.com', subject: 'Hello', text: 'Test' }),
  );
  await assert.rejects(
    service.send({ to: 'a@example.com', subject: 'Hello\r\nBcc: b@example.com', text: 'Test' }),
  );
  await service.send({
    to: 'a@example.com',
    subject: 'Hello',
    text: 'Test',
    from: 'spoof@example.com',
    attachments: [{ path: '/etc/passwd' }],
  });
  assert.deepEqual(sent, [
    { from: env.EMAIL_FROM, to: 'a@example.com', subject: 'Hello', text: 'Test' },
  ]);
});
