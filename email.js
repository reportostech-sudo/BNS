// Workflow callers must enforce recipient/project permissions.
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function validEmailRecipient(value) {
  return (
    typeof value === 'string' &&
    value.length <= 254 &&
    /^[^\s<>@,;:()"\\]+@[^\s<>@,;:()"\\]+\.[^\s<>@,;:()"\\]+$/.test(value)
  );
}

export function emailConfiguration(env = process.env) {
  if (env.EMAIL_ENABLED !== 'true') return null;
  const mode = env.EMAIL_TRANSPORT || 'smtp';
  if (!['smtp', 'preview'].includes(mode)) throw Error('EMAIL_TRANSPORT must be smtp or preview.');
  if (mode === 'preview' && env.NODE_ENV === 'production')
    throw Error('Email preview is for development only.');
  const host = String(env.SMTP_HOST || '').trim();
  const port = Number(env.SMTP_PORT || 587);
  const user = String(env.SMTP_USER || '').trim();
  const pass = env.SMTP_PASSWORD || '';
  const from = String(env.EMAIL_FROM || '').trim();
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(from))
    throw Error('EMAIL_FROM must be a single sender email address.');
  if (mode === 'preview') return { from, mode };
  if (!host || /[\s/@:]/.test(host)) throw Error('Set SMTP_HOST to a mail server hostname.');
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('SMTP_PORT must be between 1 and 65535.');
  if (!user || !pass) throw Error('Set SMTP_USER and SMTP_PASSWORD in server secrets.');
  return {
    from,
    transport: {
      host,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user, pass },
      tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      disableFileAccess: true,
      disableUrlAccess: true,
      logger: false,
      debug: false,
    },
  };
}

export async function createEmailService({
  env = process.env,
  createTransport,
  previewRoot = fileURLToPath(new URL('./data/email-preview/', import.meta.url)),
} = {}) {
  const configuration = emailConfiguration(env);
  if (!configuration) return { enabled: false };
  let transport;
  if (configuration.mode === 'preview') {
    const prepare = () => mkdir(previewRoot, { recursive: true, mode: 0o700 });
    transport = {
      verify: prepare,
      async sendMail(message) {
        await prepare();
        const messageId = randomUUID();
        await writeFile(
          join(previewRoot, messageId + '.json'),
          JSON.stringify(
            { ...message, messageId, preview: true, created_at: new Date().toISOString() },
            null,
            2,
          ),
          { flag: 'wx', mode: 0o600 },
        );
        return { messageId, preview: true };
      },
      close() {},
    };
  } else {
    const factory = createTransport || (await import('nodemailer')).default.createTransport;
    transport = factory(configuration.transport);
  }
  async function sendMessage({ to, subject, text }, attachment) {
    if (!validEmailRecipient(to)) throw Error('Provide one valid recipient email address.');
    if (!subject || /[\r\n]/.test(subject) || subject.length > 200)
      throw Error('Provide a subject of up to 200 characters without line breaks.');
    if (typeof text !== 'string' || !text.trim() || text.length > 100000)
      throw Error('Provide an email body of up to 100000 characters.');
    return transport.sendMail({
      from: configuration.from,
      to,
      subject,
      text,
      ...(attachment ? { attachments: [attachment] } : {}),
    });
  }
  return {
    enabled: true,
    mode: configuration.mode || 'smtp',
    verify: () => transport.verify(),
    send: (message) => sendMessage(message),
    async sendPdf(message, file) {
      if (!Buffer.isBuffer(file?.buffer) || !/^[a-zA-Z0-9_-]+\.pdf$/.test(file.filename))
        throw Error('Provide a generated PDF attachment.');
      return sendMessage(message, {
        filename: file.filename,
        content: file.buffer,
        contentType: 'application/pdf',
      });
    },
    close: () => transport.close(),
  };
}
