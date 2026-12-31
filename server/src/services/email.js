/**
 * Outgoing email. Two ways to send, set in server/.env (or the host's dashboard):
 *   Brevo:  BREVO_API_KEY, and BREVO_SENDER = an address verified in the Brevo account (default: the first one there).
 *           Goes over HTTPS, so it also works on hosts that block SMTP (Railway below the Pro plan). Used first.
 *   Gmail:  SMTP_USER=you@gmail.com  SMTP_PASS=<16-letter Google App Password>  (SMTP_HOST may stay empty)
 *   Other:  SMTP_HOST, SMTP_PORT (465 = SSL, otherwise STARTTLS), SMTP_USER, SMTP_PASS
 *   EMAIL_FROM  optional sender, e.g. "Feham University <you@gmail.com>" (Gmail sends as SMTP_USER anyway).
 * With neither, or with EMAIL_ENABLED=false, email is off: nothing is sent, and the pages do not promise any.
 */
const nodemailer = require('nodemailer');

let transporter = null;
let transporterKey = '';

const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const ADDRESS_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

/** 'you@x.com' or 'Name <you@x.com>' → the address, or '' when there is none. */
function addressOf(value) {
  const text = String(value || '').trim();
  const address = (/<([^<>]+)>\s*$/.exec(text)?.[1] || text).trim();
  return ADDRESS_RE.test(address) ? address : '';
}

const brevoKey = () => String(process.env.BREVO_API_KEY || '').trim();
const brevoSender = () => addressOf(process.env.BREVO_SENDER);
const usesBrevo = () => !!(brevoKey() && brevoSender());

function isEmailConfigured() {
  if (String(process.env.EMAIL_ENABLED || '').trim().toLowerCase() === 'false') return false;
  if (usesBrevo()) return true;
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

/** At server start: a key without BREVO_SENDER takes the first verified sender of the Brevo account. Never throws. */
async function findSender() {
  if (!brevoKey() || brevoSender() || String(process.env.EMAIL_ENABLED || '').trim().toLowerCase() === 'false') return;
  try {
    const url = (process.env.BREVO_API_URL || BREVO_URL).replace(/\/smtp\/email$/, '') + '/senders';
    const res = await fetch(url, { headers: { 'api-key': brevoKey(), accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => ({}));
    const sender = (data.senders || []).find((s) => s.active && addressOf(s.email));
    if (sender) process.env.BREVO_SENDER = sender.email;
    else console.warn(`[email] off: Brevo (${res.status}) has no verified sender for this key`);
  } catch (err) { console.warn(`[email] off: Brevo could not be asked for the sender (${err.message})`); }
}

async function sendWithBrevo({ to, subject, html, text, fromName }) {
  const res = await fetch(process.env.BREVO_API_URL || BREVO_URL, {
    method: 'POST',
    headers: { 'api-key': brevoKey(), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: brevoSender(), name: fromName || 'Feham' },
      replyTo: { email: brevoSender() }, // Brevo may show its own address as the sender; answers still come here
      to: [{ email: to }],
      subject,
      ...(html ? { htmlContent: html } : {}),
      ...(text ? { textContent: text } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Brevo answered ${res.status}: ${String(data.message || data.code || 'no reason given').slice(0, 150)}`);
  return data.messageId;
}

/**
 * Send one email. Never throws: returns { sent: true, id } or { sent: false, error }.
 * `fromName` is the display name (e.g. the university name).
 */
async function sendEmail({ to, subject, html, text, fromName }) {
  if (!isEmailConfigured()) return { sent: false, error: 'Email is not configured on the server' };
  try {
    if (usesBrevo()) return { sent: true, id: await sendWithBrevo({ to, subject, html, text, fromName }) };
    const info = await getTransport().sendMail({ from: fromAddress(fromName), to, subject, html, text });
    return { sent: true, id: info.messageId };
  } catch (err) {
    console.error(`[email] sending "${subject}" to ${to} failed: ${err.message}`);
    return { sent: false, error: err.message };
  }
}

const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** One email per person, so nobody sees the other addresses. True when every one of them was sent. */
async function sendQuizShareEmail(toEmails, quizId, senderName) {
  const link = `${process.env.CLIENT_URL}/quiz/${quizId}/take`;
  const results = await Promise.all(toEmails.map((to) => sendEmail({
    to,
    fromName: 'Feham',
    subject: `${senderName} shared a quiz with you on Feham`,
    text: `${senderName} invited you to take a quiz: ${link}`,
    html: `<p>${escapeHtml(senderName)} invited you to take a quiz.</p><p><a href="${link}">Click here to take the quiz</a></p>`,
  })));
  return results.every((r) => r.sent);
}

module.exports = { findSender, sendEmail, isEmailConfigured, sendQuizShareEmail, addressOf };
