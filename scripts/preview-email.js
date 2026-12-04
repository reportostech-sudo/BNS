import { createEmailService } from '../email.js';
import { loadEmailEnvironment } from '../email-settings.js';

const env = await loadEmailEnvironment();
if (env.EMAIL_TRANSPORT !== 'preview') {
  console.error('Set EMAIL_TRANSPORT=preview before running this development-only command.');
  process.exitCode = 1;
} else {
  try {
    const email = await createEmailService({ env });
    if (!email.enabled) throw Error('Email is disabled');
    try {
      for (const [subject, text] of [
        [
          'Approval reminder — development sample',
          'A sample daily report is awaiting independent review. Sign in to your development workspace to review it.',
        ],
        [
          'Account invitation — development sample',
          'You have been invited to Nirman. This sample contains no working invitation token.',
        ],
        [
          'Password reset — development sample',
          'A password reset was requested. This sample contains no working reset token and changes no account.',
        ],
        [
          'Purchase order — development sample',
          'A sample purchase order is ready for review. This preview contains no company records or attachments.',
        ],
      ])
        await email.send({ to: 'developer@nirman.test', subject, text });
      console.log(
        'Saved four sample emails to data/email-preview/. No external mail was sent. These are transport previews, not completed application workflows.',
      );
    } finally {
      email.close();
    }
  } catch {
    console.error('Preview failed. Check development email configuration and folder permissions.');
    process.exitCode = 1;
  }
}
