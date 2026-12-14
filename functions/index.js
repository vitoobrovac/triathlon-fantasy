import { createHash } from 'node:crypto';
import { defineSecret } from 'firebase-functions/params';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import nodemailer from 'nodemailer';

const inbox = 'triathlonfantasy@gmail.com';
const smtpPassword = defineSecret('SUPPORT_GMAIL_APP_PASSWORD');

function alertSupport(document, describe) {
  return onDocumentCreated({ document, secrets: [smtpPassword], maxInstances: 2 }, async event => {
    const data = event.data?.data();
    if (!data) return;
    const mailer = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: inbox, pass: smtpPassword.value() }
    });
    const eventId = createHash('sha256').update(event.id).digest('hex');
    await mailer.sendMail({
      from: { name: 'Triathlon Fantasy Support', address: inbox },
      to: inbox,
      messageId: '<' + eventId + '@gmail.com>',
      ...describe(data, event.params)
    });
  });
}

export const emailSupportRequest = alertSupport('supportRequests/{ticket}', (data, { ticket }) => ({
  subject: 'Triathlon Fantasy · New support request',
  replyTo: { address: data.email },
  text: 'Owner console reference: ' + ticket + '\nReply to: ' + data.email + '\n\n' + data.body
}));

export const emailChatReport = alertSupport('chatReports/{report}', (data, { report }) => ({
  subject: 'Triathlon Fantasy · Message reported',
  text: 'Moderation reference: ' + report + '\nReason: ' + data.reason + '\nReview the report in the owner console.'
}));

export const emailPlayerBlock = alertSupport('players/{uid}/blocked/{target}', (_data, { uid, target }) => ({
  subject: 'Triathlon Fantasy · Player blocked',
  text: 'Player account: ' + uid + '\nBlocked account: ' + target + '\nThe block is already applied in the app.'
}));

export const emailDeletionRequest = alertSupport('accountDeletionRequests/{uid}', (data, { uid }) => ({
  subject: 'Triathlon Fantasy · Account deletion requested',
  replyTo: { address: data.email },
  text: 'Owner console reference: ' + uid + '\nReview the request in the owner console.'
}));
