import { createEmailService } from '../email.js';
import { loadEmailEnvironment } from '../email-settings.js';

// Checks authentication/TLS without delivering a message or exposing provider errors.
try {
  const email = await createEmailService({ env: await loadEmailEnvironment() });
  if (!email.enabled) throw Error('Email disabled');
  try {
    await email.verify();
    console.log(
      email.mode === 'preview'
        ? 'Development email preview folder is ready. No SMTP connection or email delivery was attempted.'
        : 'SMTP connection, TLS and authentication verified. No email was sent.',
    );
  } finally {
    email.close();
  }
} catch {
  console.error(
    'Email check failed. Check EMAIL_ENABLED, EMAIL_FROM, SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASSWORD, plus provider access and network settings. Credentials were not printed.',
  );
  process.exitCode = 1;
}
