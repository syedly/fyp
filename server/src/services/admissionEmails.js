/**
 * Emails to an admission applicant at each step, logged on the application (emails[]). Never throws, so an
 * email problem never blocks the Admission office's action.
 */
const AdmissionApplication = require('../models/AdmissionApplication');
const DegreeProgram = require('../models/DegreeProgram');
const { getSettings } = require('./settings');
const { sendEmail, isEmailConfigured } = require('./email');
const templates = require('./emailTemplates');

const KINDS = { Submitted: 'applicationReceived', UnderReview: 'underReview', Rejected: 'rejected', Accepted: 'accepted', Approved: 'approved', Message: 'officeMessage' };

/**
 * Returns { sent, error }; `sent` is undefined when the server has no email service, so that the pages can tell
 * "email is off" from "this email failed".
 * kind: Submitted | UnderReview | Rejected | Accepted | Approved | Message (subject, message, by). extra: approval details (section, registrationNo, …).
 */
async function emailApplicant(app, kind, extra = {}) {
  if (!isEmailConfigured()) return { sent: undefined };
  try {
    const build = templates[KINDS[kind]];
    if (!build) return { sent: false, error: `unknown email ${kind}` };
    const settings = await getSettings();
    const program = extra.program || (await DegreeProgram.findById(app.programId?._id || app.programId).select('name code').lean())?.name || 'your program';
    const loginUrl = `${(process.env.CLIENT_URL || '').split(',')[0].replace(/\/+$/, '')}/login`;
    const msg = build({ university: settings.universityName, contactEmail: settings.contactEmail, contactPhone: settings.contactPhone, address: settings.address, app, program, loginUrl, ...extra });
    const result = await sendEmail({ to: app.email, subject: msg.subject, html: msg.html, text: msg.text, fromName: settings.universityName });
    await AdmissionApplication.updateOne({ _id: app._id }, {
      $push: { emails: { $each: [{ kind, at: new Date(), sent: result.sent, error: result.sent ? '' : String(result.error || '').slice(0, 200), ...(kind === 'Message' ? { subject: extra.subject, message: extra.message, by: extra.by } : {}) }], $slice: -20 } },
    });
    return result;
  } catch (err) {
    console.error(`[admission email] ${kind} for ${app?.applicationNo}: ${err.message}`);
    return { sent: false, error: err.message };
  }
}

module.exports = { emailApplicant };
