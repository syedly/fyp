// Emails the assistant drafts in chat. A draft is stored on its chat message and sent from the user's
// connected Gmail only when the user clicks Send (controllers/emailController.js).
const { attachmentIds } = require('./emailAttachments');

const MAX_RECIPIENTS = 10;
const MAX_SUBJECT_CHARS = 250;
const MAX_BODY_CHARS = 20000;
const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

// A list of valid, distinct addresses, or null when any entry is not an address.
function addressList(value, { required = false } = {}) {
  if (value === undefined || value === null) return required ? null : [];
  if (!Array.isArray(value)) return null;
  const addresses = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    const address = item.trim();
    if (address.length > 254 || !ADDRESS.test(address)) return null;
    if (!addresses.some((existing) => existing.toLowerCase() === address.toLowerCase())) addresses.push(address);
  }
  if ((required && !addresses.length) || addresses.length > MAX_RECIPIENTS) return null;
  return addresses;
}

// A clean { to, cc, bcc, subject, body, attachmentIds } draft, or null when the value is not a valid draft.
// Attachments arrive as Workspace item ids ([id] or [{ id }]); emailAttachments.js resolves them.
function emailDraft(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const to = addressList(value.to, { required: true });
  const cc = addressList(value.cc);
  const bcc = addressList(value.bcc);
  if (!to || !cc || !bcc) return null;
  if (value.subject !== undefined && typeof value.subject !== 'string') return null;
  if (typeof value.body !== 'string') return null;
  const subject = (value.subject || '').replace(/\s+/g, ' ').trim();
  const body = value.body.replace(/\r\n/g, '\n').trim();
  if (subject.length > MAX_SUBJECT_CHARS || !body || body.length > MAX_BODY_CHARS) return null;
  const ids = attachmentIds(value.attachments);
  if (!ids) return null;
  return { to, cc, bcc, subject, body, attachmentIds: ids };
}

module.exports = { MAX_BODY_CHARS, MAX_RECIPIENTS, MAX_SUBJECT_CHARS, emailDraft };
