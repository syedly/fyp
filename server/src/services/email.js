/**
 * Outgoing email (nodemailer). Configure in server/.env:
 *   Gmail:  SMTP_USER=you@gmail.com  SMTP_PASS=<16-letter Google App Password>  (SMTP_HOST may stay empty)
 *   Other:  SMTP_HOST, SMTP_PORT (465 = SSL, otherwise STARTTLS), SMTP_USER, SMTP_PASS
 *   EMAIL_FROM  optional sender, e.g. "Feham University <you@gmail.com>" (Gmail sends as SMTP_USER anyway).
 * Without SMTP_USER/SMTP_PASS nothing is sent: sendEmail() returns { sent: false } and, outside production,
 * prints the message to the server console so it can still be tested locally.
 */
const nodemailer = require('nodemailer');

let transporter = null;
let transporterKey = '';

function isEmailConfigured() {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env;
  return !!(SMTP_USER && SMTP_PASS && (SMTP_HOST || /@(gmail|googlemail)\.com$/i.test(SMTP_USER)));
}

function getTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  const key = [SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS].join('|');
  if (transporter && key === transporterKey) return transporter;
  const auth = { user: SMTP_USER, pass: (SMTP_PASS || '').replace(/\s+/g, '') }; // App Passwords are shown with spaces
  const port = parseInt(SMTP_PORT || '587', 10);
  // Short timeouts: a wrong setting should fail in seconds, not hold up an approval for minutes.
  const timeouts = { connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 };
  transporter = SMTP_HOST
    ? nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, auth, ...timeouts })
    : nodemailer.createTransport({ service: 'gmail', auth, ...timeouts });
  transporterKey = key;
  return transporter;
}

function fromAddress(name) {
  const { SMTP_HOST, SMTP_USER, EMAIL_FROM } = process.env;
  // Gmail always sends as the signed-in account, so use it as the sender (with the university as the name).
  const from = (!SMTP_HOST && SMTP_USER) ? SMTP_USER : (EMAIL_FROM || SMTP_USER || 'noreply@feham.app');
  if (/</.test(from) || !name) return from;
  return `"${String(name).replace(/["\\]/g, '')}" <${from}>`;
}

/**
 * Send one email. Never throws: returns { sent: true, id } or { sent: false, error }.
 * `fromName` is the display name (e.g. the university name).
 */
async function sendEmail({ to, subject, html, text, fromName }) {
  if (!isEmailConfigured()) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[email not configured] To: ${to}\nSubject: ${subject}\n${text || ''}\n`);
    }
    return { sent: false, error: 'Email is not configured on the server' };
  }
  try {
    const info = await getTransport().sendMail({ from: fromAddress(fromName), to, subject, html, text });
    return { sent: true, id: info.messageId };
  } catch (err) {
    console.error(`[email] sending "${subject}" to ${to} failed: ${err.message}`);
    return { sent: false, error: err.message };
  }
}

async function sendQuizShareEmail(toEmails, quizId, senderName) {
  const link = `${process.env.CLIENT_URL}/quiz/${quizId}/take`;
  await getTransport().sendMail({
    from: fromAddress('Feham'),
    to: toEmails.join(','),
    subject: `${senderName} shared a quiz with you on Feham`,
    html: `<p>${senderName} invited you to take a quiz.</p><p><a href="${link}">Click here to take the quiz</a></p>`,
  });
}

module.exports = { sendEmail, isEmailConfigured, sendQuizShareEmail };
