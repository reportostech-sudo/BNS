import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createEmailService, emailConfiguration } from './email.js';

const defaultRoot = fileURLToPath(new URL('./data/', import.meta.url));
const fields = [
  'EMAIL_ENABLED',
  'EMAIL_TRANSPORT',
  'EMAIL_FROM',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
];
const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};

export async function loadEmailEnvironment(env = process.env, root = defaultRoot) {
  let saved = {};
  try {
    const data = JSON.parse(await readFile(join(root, 'email-settings.json'), 'utf8'));
    saved = Object.fromEntries(
      fields.filter((key) => typeof data[key] === 'string').map((key) => [key, data[key]]),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { ...env, ...saved };
}

export function createEmailSettings({
  env = process.env,
  root = defaultRoot,
  ephemeral = env.COMMERCE_EPHEMERAL === 'true',
  serviceFactory = createEmailService,
} = {}) {
  let temporary = {},
    queue = Promise.resolve();
  const attempts = new Map();
  const authorize = (user) => {
    if (user?.role !== 'director') fail('Only directors can configure email.', 403);
  };
  const current = () =>
    ephemeral ? Promise.resolve({ ...env, ...temporary }) : loadEmailEnvironment(env, root);
  const publicSettings = (value) => ({
    enabled: value.EMAIL_ENABLED === 'true',
    transport: value.EMAIL_TRANSPORT || 'smtp',
    from: value.EMAIL_FROM || '',
    host: value.SMTP_HOST || '',
    port: Number(value.SMTP_PORT || 587),
    username: value.SMTP_USER || '',
    password_configured: Boolean(value.SMTP_PASSWORD),
    preview_available: env.NODE_ENV !== 'production',
  });
  async function exercise(user, send) {
    authorize(user);
    const now = Date.now();
    if (attempts.get(user.id) > now) fail('Wait 10 seconds before testing email again.', 429);
    for (const [key, until] of attempts) if (until <= now) attempts.delete(key);
    attempts.set(user.id, now + 10000);
    const settings = await current();
    let service;
    try {
      service = await serviceFactory({ env: settings, previewRoot: join(root, 'email-preview') });
      if (!service.enabled) fail('Enable and save email settings before testing.');
      if (send)
        await service.send({
          to: user.email,
          subject: 'Nirman email configuration test',
          text: 'This is a test of your Nirman email configuration. No business records or account changes are included.',
        });
      else await service.verify();
      return {
        ok: true,
        transport: service.mode,
        message:
          service.mode === 'preview'
            ? send
              ? 'Test email saved to the private development preview folder. No external email was sent.'
              : 'Development preview folder is ready. No SMTP connection was attempted.'
            : send
              ? 'SMTP server accepted the test email for your account address. Inbox delivery is not guaranteed.'
              : 'SMTP connection, TLS and authentication verified. No email was sent.',
      };
    } catch (error) {
      if (!service?.enabled && error.status === 400) throw error;
      fail(
        'Email test failed. Check the saved sender, SMTP credentials, provider access and network settings.',
      );
    } finally {
      service?.close?.();
    }
  }
  return {
    async get(user) {
      authorize(user);
      return publicSettings(await current());
    },
    async save(user, body) {
      authorize(user);
      const operation = queue
        .catch(() => {})
        .then(async () => {
          const previous = await current();
          if (typeof body.enabled !== 'boolean') fail('Choose whether email is enabled.');
          if (!['smtp', 'preview'].includes(body.transport))
            fail('Choose SMTP or development preview.');
          if (body.transport === 'preview' && env.NODE_ENV === 'production')
            fail('Preview is for development only.');
          const clean = (key, max) => {
            if (
              typeof body[key] !== 'string' ||
              body[key].length > max ||
              /[\r\n]/.test(body[key]) ||
              body[key].includes('\0')
            )
              fail('Invalid email configuration field.');
            return body[key].trim();
          };
          const next = {
            EMAIL_ENABLED: String(body.enabled),
            EMAIL_TRANSPORT: body.transport,
            EMAIL_FROM: clean('from', 254),
            SMTP_HOST: clean('host', 253),
            SMTP_PORT: String(body.port),
            SMTP_USER: clean('username', 320),
            SMTP_PASSWORD: previous.SMTP_PASSWORD || '',
          };
          if (
            body.password !== undefined &&
            (typeof body.password !== 'string' ||
              body.password.length > 4096 ||
              /[\r\n]/.test(body.password) ||
              body.password.includes('\0'))
          )
            fail('Invalid SMTP password.');
          if (body.clear_password === true) next.SMTP_PASSWORD = '';
          else if (body.password) next.SMTP_PASSWORD = body.password;
          if (
            body.enabled &&
            body.transport === 'smtp' &&
            !body.password &&
            (next.SMTP_HOST !== (previous.SMTP_HOST || '') ||
              next.SMTP_USER !== (previous.SMTP_USER || ''))
          )
            fail('Enter the SMTP password when changing the server or username.');
          if (
            !Number.isInteger(Number(body.port)) ||
            Number(body.port) < 1 ||
            Number(body.port) > 65535
          )
            fail('Use a valid SMTP port.');
          try {
            emailConfiguration({ ...env, ...next });
          } catch (error) {
            fail(error.message);
          }
          if (ephemeral) temporary = next;
          else {
            await mkdir(root, { recursive: true });
            const path = join(root, 'email-settings.' + randomUUID() + '.tmp');
            await writeFile(path, JSON.stringify(next), { mode: 0o600, flag: 'wx' });
            await rename(path, join(root, 'email-settings.json'));
          }
          return publicSettings({ ...env, ...next });
        });
      queue = operation;
      return operation;
    },
    verify: (user) => exercise(user, false),
    sendTest: (user) => exercise(user, true),
    async documentMode() {
      const settings = await current();
      if (settings.EMAIL_ENABLED !== 'true') return 'disabled';
      return settings.EMAIL_TRANSPORT === 'preview' ? 'preview' : 'smtp';
    },
    async sendDocument({ to, subject, text, file }) {
      let service;
      try {
        service = await serviceFactory({
          env: await current(),
          previewRoot: join(root, 'email-preview'),
        });
        if (!service.enabled)
          fail('Company email is disabled. Download the PDF and attach it in your email app.', 409);
        await service.sendPdf({ to, subject, text }, file);
        return {
          preview: service.mode === 'preview',
          message:
            service.mode === 'preview'
              ? 'Email saved as a development preview. To send it to the recipient, download the PDF and attach it in your email app.'
              : 'The mail server accepted the purchase order email.',
        };
      } catch (error) {
        if (error.status === 409) throw error;
        fail(
          'Email could not be sent. Check the company email settings or download the PDF to attach it manually.',
          502,
        );
      } finally {
        service?.close?.();
      }
    },
  };
}
