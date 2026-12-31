/**
 * Branded HTML emails (admission). Built for email clients (Gmail, Outlook, phones): table layout, inline styles,
 * no external CSS, one small image (the logo, with "Feham" as its text), and a plain-text version of every message. Every value that comes from a user is escaped.
 */

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const C = { brand: '#0f5a56', accent: '#14a89a', ink: '#1e2f4d', muted: '#5a6b7d', line: '#e3ecea', soft: '#f3f8f7' };
const FONT = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

// The logo is read from the website, so its address must be public: a localhost address would show nothing in Gmail.
const LIVE_SITE = 'https://feham-university.vercel.app';
const logoUrl = () => {
  const site = (process.env.CLIENT_URL || '').split(',')[0].trim().replace(/\/+$/, '');
  return `${site.startsWith('https://') ? site : LIVE_SITE}/feham-email-logo.png`;
};

const TONES = {
  info: { bg: '#e0f2fe', fg: '#075985' },
  success: { bg: '#dcfce7', fg: '#166534' },
  warn: { bg: '#fef3c7', fg: '#92400e' },
  danger: { bg: '#fee2e2', fg: '#991b1b' },
};

function badge(label, tone = 'info') {
  const t = TONES[tone] || TONES.info;
  return `<span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${t.bg};color:${t.fg};font-size:12px;font-weight:700;letter-spacing:.3px;">${esc(label)}</span>`;
}

/** Label/value rows, e.g. [['Application no.', 'ADM-2026-…'], …]. Values are escaped unless {html}. */
function details(rows) {
  const tr = rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v], i) => `
    <tr>
      <td style="padding:10px 14px;${i ? `border-top:1px solid ${C.line};` : ''}color:${C.muted};font-size:13px;width:42%;vertical-align:top;">${esc(k)}</td>
      <td style="padding:10px 14px;${i ? `border-top:1px solid ${C.line};` : ''}color:${C.ink};font-size:14px;font-weight:600;vertical-align:top;word-break:break-word;">${v && v.html ? v.html : esc(v)}</td>
    </tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:10px;border-collapse:separate;background:#ffffff;margin:18px 0;">${tr}</table>`;
}

function button(label, href) {
  if (!href) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr><td style="border-radius:8px;background:${C.brand};">
    <a href="${esc(href)}" style="display:inline-block;padding:12px 26px;font-family:${FONT};font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(label)}</a>
  </td></tr></table>`;
}

const p = (html, style = '') => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${C.ink};${style}">${html}</p>`;
const note = (html) => `<div style="margin:18px 0 0;padding:12px 14px;border-radius:8px;background:${C.soft};border-left:4px solid ${C.accent};font-size:13px;line-height:1.55;color:${C.muted};">${html}</div>`;

/** The shared layout: header band, white card, footer. */
function layout({ university, preheader, title, status, body, contactEmail, canReply }) {
  const uni = esc(university || 'Feham University');
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:${C.soft};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader || title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.soft};"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;font-family:${FONT};">
    <tr><td style="background:${C.brand};background-image:linear-gradient(135deg,${C.brand},${C.accent});border-radius:14px 14px 0 0;padding:22px 28px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="width:60px;vertical-align:middle;padding-right:14px;">
          <img src="${esc(logoUrl())}" width="60" height="60" alt="Feham" style="display:block;width:60px;height:60px;border:0;border-radius:12px;background:#ffffff;">
        </td>
        <td style="vertical-align:middle;">
          <div style="font-size:20px;font-weight:800;letter-spacing:.5px;color:#ffffff;text-transform:uppercase;">${uni}</div>
          <div style="font-size:12px;color:#cdeee9;letter-spacing:.4px;margin-top:2px;">Admission Office · Online Admission</div>
        </td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#ffffff;padding:30px 28px 26px;border-left:1px solid ${C.line};border-right:1px solid ${C.line};">
      ${status ? `<div style="margin:0 0 14px;">${status}</div>` : ''}
      <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${C.ink};font-weight:800;">${esc(title)}</h1>
      ${body}
      ${p(`Regards,<br><strong>Admission Office</strong><br>${uni}`, 'margin-top:22px;')}
    </td></tr>
    <tr><td style="background:#ffffff;border:1px solid ${C.line};border-top:0;border-radius:0 0 14px 14px;padding:16px 28px;font-size:12px;line-height:1.6;color:${C.muted};">
      ${canReply ? 'This message is about your admission application. You can reply to this email.' : "This is an automated message about your admission application, so please don't reply to it."}${contactEmail ? ` For help, write to <a href="mailto:${esc(contactEmail)}" style="color:${C.brand};">${esc(contactEmail)}</a>.` : ''}<br>
      © ${year} ${uni}
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const plain = (lines) => lines.filter((l) => l !== null && l !== undefined).join('\n');

/* ───────── Messages ───────── */

function verificationCode({ university, contactEmail, code, minutes }) {
  const digits = String(code).split('').map((d) => `<td style="width:44px;height:54px;border:1px solid ${C.line};border-radius:8px;background:${C.soft};text-align:center;font-size:26px;font-weight:800;color:${C.brand};font-family:Consolas,Menlo,monospace;">${esc(d)}</td><td style="width:6px;"></td>`).join('');
  return {
    subject: `${code} is your ${university} verification code`,
    html: layout({
      university, contactEmail, title: 'Verify your email', preheader: `Your verification code is ${code}`,
      body: p('Use this code to verify your email address and continue your admission application:')
        + `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px 0 18px;"><tr>${digits}</tr></table>`
        + p(`The code expires in <strong>${esc(minutes)} minutes</strong>.`)
        + note("Didn't request this? Someone may have typed your email by mistake. You can safely ignore this message: no application is made without the code."),
    }),
    text: plain([`${university} - Verify your email`, '', `Your verification code is: ${code}`, `It expires in ${minutes} minutes.`, '', "If you didn't request this, ignore this email."]),
  };
}

function applicationReceived({ university, contactEmail, app, program }) {
  return {
    subject: `Application received - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, title: 'We have received your application', preheader: `Application ${app.applicationNo} for ${program} has been received.`,
      status: badge('Submitted', 'info'),
      body: p(`Dear ${esc(app.name)},`)
        + p(`Thank you for applying to <strong>${esc(university)}</strong>. Your application has been received and will be reviewed by the Admission Office.`)
        + details([['Application no.', app.applicationNo], ['Program', program], ['Submitted on', new Date(app.createdAt || Date.now()).toDateString()], ['Email', app.email]])
        + p('<strong>What happens next?</strong>', 'margin-bottom:6px;')
        + `<ol style="margin:0 0 14px;padding-left:20px;font-size:14px;line-height:1.7;color:${C.ink};"><li>The Admission Office reviews your documents and marks.</li><li>You get an email when your application is under review.</li><li>You get an email with the decision. If you are approved, you then visit the Admission department with your documents, and your student login is made there.</li></ol>`
        + note('Please keep your application number for any communication with the Admission Office.'),
    }),
    text: plain([`Dear ${app.name},`, '', `Your application to ${university} has been received.`, `Application no.: ${app.applicationNo}`, `Program: ${program}`, '', 'You will receive an email when the status changes.', '', 'Admission Office', university]),
  };
}

function underReview({ university, contactEmail, app, program }) {
  return {
    subject: `Your application is under review - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, title: 'Your application is under review', preheader: `The Admission Office has started reviewing application ${app.applicationNo}.`,
      status: badge('Under review', 'warn'),
      body: p(`Dear ${esc(app.name)},`)
        + p('Good news: the Admission Office has started reviewing your application. No action is needed from you right now.')
        + details([['Application no.', app.applicationNo], ['Program', program], ['Status', 'Under review']])
        + (app.remarks ? note(`<strong>Note from the Admission Office:</strong><br>${esc(app.remarks)}`) : '')
        + p("We'll email you as soon as a decision is made.", 'margin-top:14px;'),
    }),
    text: plain([`Dear ${app.name},`, '', `Your application ${app.applicationNo} (${program}) is now under review.`, app.remarks ? `Note: ${app.remarks}` : null, '', "We'll email you when a decision is made.", '', 'Admission Office', university]),
  };
}

function rejected({ university, contactEmail, app, program }) {
  return {
    subject: `Update on your application - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, title: 'Decision on your application', preheader: `An update on application ${app.applicationNo}.`,
      status: badge('Not approved', 'danger'),
      body: p(`Dear ${esc(app.name)},`)
        + p(`Thank you for your interest in <strong>${esc(university)}</strong>. After careful review, we are unable to offer you admission to this program at this time.`)
        + details([['Application no.', app.applicationNo], ['Program', program], ['Decision', 'Not approved']])
        + (app.remarks ? note(`<strong>Reason:</strong><br>${esc(app.remarks)}`) : '')
        + p('You are welcome to apply again in a future admission round, or for another program that suits your qualifications.', 'margin-top:14px;'),
    }),
    text: plain([`Dear ${app.name},`, '', `We are unable to offer you admission to ${program} at this time (application ${app.applicationNo}).`, app.remarks ? `Reason: ${app.remarks}` : null, '', 'You are welcome to apply again in a future admission round.', '', 'Admission Office', university]),
  };
}

const VISIT_DOCUMENTS = {
  'CNIC or B-Form': 'CNIC or B-Form', 'Matric result': 'Matric result card', 'Intermediate result': 'Intermediate result card',
  Photo: 'Passport size photos', Domicile: 'Domicile certificate',
};
/** '2027-01-04' + '10:00' → 'Monday, 4 January 2027 at 10:00 AM'. '' without a date. */
function visitText(date, time) {
  if (!date) return '';
  const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  if (!time) return day;
  const [h, m] = time.split(':').map(Number);
  return `${day} at ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The decision: approved, now come in on this day with these documents. The login follows when the admission is complete. */
function accepted({ university, contactEmail, contactPhone, address, app, program, newVisit }) {
  const when = visitText(app.visitDate, app.visitTime);
  const bring = [...(app.requiredDocuments || Object.keys(VISIT_DOCUMENTS)).map((d) => VISIT_DOCUMENTS[d] || d), ...(app.otherDocuments ? [app.otherDocuments] : [])];
  const come = `Please come to the Admission office${when ? ` on ${when}` : ' during office hours'}${bring.length ? ' with the required documents below' : ''}.`;
  const title = newVisit ? 'New time for your visit' : 'Your application is approved';
  return {
    subject: `${title} - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, canReply: true, title, preheader: come,
      status: badge('Approved', 'success'),
      body: p(`Dear ${esc(app.name)},`)
        + p(newVisit ? `The time of your visit for <strong>${esc(program)}</strong> has changed.` : `Congratulations! Your application for <strong>${esc(program)}</strong> has been <strong style="color:#166534;">approved</strong>.`)
        + p(`<strong>${esc(come)}</strong> We will take your remaining details there and make your student login.`)
        + details([['Date and time', when || 'Any working day, in office hours'], ['Where', ['Admission office', address].filter(Boolean).join(', ')], ['Phone', contactPhone], ['Application no.', app.applicationNo], ['Program', program]])
        + (bring.length ? p('<strong>Required documents (original and copy):</strong>', 'margin:18px 0 6px;')
          + `<ul style="margin:0 0 14px;padding-left:20px;font-size:14px;line-height:1.7;color:${C.ink};">${bring.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '')
        + (app.remarks ? note(`<strong>Message from the Admission office:</strong><br>${esc(app.remarks).replace(/\n/g, '<br>')}`) : ''),
    }),
    text: plain([`Dear ${app.name},`, '', newVisit ? `The time of your visit has changed (application ${app.applicationNo}, ${program}).` : `Congratulations! Your application ${app.applicationNo} for ${program} has been approved.`, '', `${come} We will take your remaining details there and make your student login.`, address ? `Address: ${address}` : null, contactPhone ? `Phone: ${contactPhone}` : null, ...(bring.length ? ['', 'Required documents (original and copy):', ...bring.map((b) => `- ${b}`)] : []), app.remarks ? `\nMessage: ${app.remarks}` : null, '', 'Admission Office', university]),
  };
}

function approved({ university, contactEmail, app, program, section, registrationNo, loginEmail, temporaryPassword, loginUrl }) {
  return {
    subject: `Admission complete: your student login - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, title: `Welcome to ${university}!`, preheader: 'Your admission is complete. Your student login is inside.',
      status: badge('Admitted', 'success'),
      body: p(`Dear ${esc(app.name)},`)
        + p(`Congratulations! Your admission to <strong>${esc(program)}</strong> is <strong style="color:#166534;">complete</strong>. Your student account is ready, and you have been enrolled in your class courses.`)
        + details([['Roll no.', registrationNo], ['Program', program], ['Class section', section], ['Login email', loginEmail],
          ['Temporary password', temporaryPassword ? { html: `<span style="font-family:Consolas,Menlo,monospace;font-size:15px;background:${C.soft};padding:2px 8px;border-radius:6px;">${esc(temporaryPassword)}</span>` } : '']])
        + button('Log in to the student portal', loginUrl)
        + note('For your security you will be asked to choose a new password the first time you log in. Never share your password with anyone: university staff will never ask for it.'),
    }),
    text: plain([`Dear ${app.name},`, '', `Congratulations! Your admission to ${program} is complete.`, '', `Roll no.: ${registrationNo || '-'}`, section ? `Class section: ${section}` : null, `Login email: ${loginEmail}`, temporaryPassword ? `Temporary password: ${temporaryPassword}` : null, loginUrl ? `Log in: ${loginUrl}` : null, '', 'You will be asked to choose a new password at first login.', '', 'Admission Office', university]),
  };
}

/** A message the Admission office wrote itself. */
function officeMessage({ university, contactEmail, app, program, subject, message }) {
  const paragraphs = String(message).trim().split(/\n{2,}/).map((x) => p(esc(x).replace(/\n/g, '<br>'))).join('');
  return {
    subject: `${subject} - ${app.applicationNo}`,
    html: layout({
      university, contactEmail, canReply: true, title: subject, preheader: `A message about application ${app.applicationNo}.`,
      body: p(`Dear ${esc(app.name)},`) + paragraphs + details([['Application no.', app.applicationNo], ['Program', program]]),
    }),
    text: plain([`Dear ${app.name},`, '', String(message).trim(), '', `Application no.: ${app.applicationNo}`, `Program: ${program}`, '', 'Admission Office', university]),
  };
}

module.exports = { officeMessage, verificationCode, applicationReceived, underReview, rejected, accepted, approved, esc };
