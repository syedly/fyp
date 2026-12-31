/**
 * Admission office. Prospective students apply through the public form (while System Settings
 * `admissionsOpen` is on) or the office enters an application. Submitted → UnderReview → Accepted or Rejected (the
 * decision, emailed) → Approved: the applicant came to the Admission department and gave the remaining details.
 * That last step (approve) creates the student account (one-time password, must change at first login) and enrolls the
 * student in every open offering of the chosen class section. Needs admission.applications.review and
 * admission.students.create.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const AdmissionApplication = require('../models/AdmissionApplication');
const EmailVerification = require('../models/EmailVerification');
const DegreeProgram = require('../models/DegreeProgram');
const AcademicSession = require('../models/AcademicSession');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const User = require('../models/User');
const { hasPermission } = require('../constants/permissions');
const { getSettings } = require('../services/settings');
const { generateTempPassword } = require('../services/passwords');
const autoEnroll = require('../services/autoEnroll');
const { officialEmailFor, splitName } = require('../services/officialEmail');
const { sendCsv } = require('../services/csv');
const { logRecord, snapshotOf } = require('../services/studentRecords');
const { sendEmail, isEmailConfigured } = require('../services/email');
const templates = require('../services/emailTemplates');
const { emailApplicant } = require('../services/admissionEmails');
const { notify, officeStaff } = require('../services/notify');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const FIELDS = ['name', 'email', 'phone', 'cnic', 'dateOfBirth', 'gender', 'address', 'previousQualification', 'marksPercent', 'programId', 'sessionId'];
const OFFICE_FIELDS = [...FIELDS, 'fatherName', 'guardianPhone', 'documents']; // only the office fills in the last three
const pick = (b, fields = FIELDS) => Object.fromEntries(fields.filter((k) => b[k] !== undefined && b[k] !== '').map((k) => [k, b[k]]));
const universityToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
const LABELS = { Submitted: 'New', UnderReview: 'Under review', Accepted: 'Approved (visit due)', Approved: 'Admitted', Rejected: 'Rejected' };
const newNo = () => `ADM-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const POPULATE = [
  { path: 'programId', select: 'name code departmentId' }, { path: 'sessionId', select: 'name' },
  { path: 'sectionId', select: 'name' }, { path: 'studentUserId', select: 'name email' }, { path: 'reviewedBy', select: 'name' }, { path: 'emails.by', select: 'name' },
];

async function checkProgram(body) {
  const program = await DegreeProgram.findById(body.programId).select('name status').lean();
  if (!program) return 'Program not found';
  if (body.sessionId && !(await AcademicSession.exists({ _id: body.sessionId }))) return 'Session not found';
  return null;
}

/* ───────── Public ───────── */

// Email verification for the online form: a 6-digit code, valid 10 minutes, 5 tries, one send a minute, 8 a day.
const CODE_MINUTES = 10;
const RESEND_SECONDS = 60;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_DAY = 8;
const codeHash = (email, code) => crypto.createHmac('sha256', process.env.JWT_SECRET).update(`admission:${email}:${code}`).digest('hex');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Send a verification code to the applicant's email. Only when the server can send email: without an email service
 * the form has no code step, and the office sees that the address was not checked.
 */
async function sendCode(req, res, next) {
  try {
    const settings = await getSettings();
    if (!settings.admissionsOpen) return fail(res, 403, 'Admissions are closed at the moment', 'ADMISSIONS_CLOSED');
    if (!isEmailConfigured()) return fail(res, 503, 'No email code is needed at the moment. Reload the page and send your application.', 'EMAIL_NOT_CONFIGURED');
    const email = req.body.email;
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const existing = await EmailVerification.findOne({ email, purpose: 'admission' }).lean();
    if (existing) {
      const wait = Math.ceil(RESEND_SECONDS - (now - existing.sentAt) / 1000);
      if (wait > 0) return res.status(429).json({ error: `Please wait ${wait} seconds before requesting a new code`, code: 'RESEND_TOO_SOON', retryAfter: wait });
      if (existing.sendsDay === day && existing.sendsToday >= MAX_SENDS_PER_DAY) {
        return fail(res, 429, 'Too many codes requested for this email today. Please try again tomorrow.', 'TOO_MANY_CODES');
      }
    }
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    const sendsToday = existing && existing.sendsDay === day ? existing.sendsToday + 1 : 1;
    await EmailVerification.findOneAndUpdate(
      { email, purpose: 'admission' },
      { codeHash: codeHash(email, code), expiresAt: new Date(now.getTime() + CODE_MINUTES * 60000), attempts: 0, sentAt: now, sendsToday, sendsDay: day },
      { upsert: true, setDefaultsOnInsert: true },
    );
    const msg = templates.verificationCode({ university: settings.universityName, contactEmail: settings.contactEmail, code, minutes: CODE_MINUTES });
    const result = await sendEmail({ to: email, subject: msg.subject, html: msg.html, text: msg.text, fromName: settings.universityName });
    if (!result.sent) {
      await EmailVerification.updateOne({ email, purpose: 'admission' }, { sentAt: new Date(0) }); // allow an immediate retry
      return fail(res, 502, 'We could not send an email to this address. Check it and try again.', 'EMAIL_FAILED');
    }
    res.json({ sent: true, expiresInMinutes: CODE_MINUTES, resendAfter: RESEND_SECONDS });
  } catch (err) { next(err); }
}

/** Check the code; returns a short-lived token that the application must carry. */
async function verifyCode(req, res, next) {
  try {
    const { email, code } = req.body;
    const now = new Date();
    // Count the try first (atomically), so guesses can't race past the limit.
    const rec = await EmailVerification.findOneAndUpdate(
      { email, purpose: 'admission', expiresAt: t({ $gt: now }), attempts: t({ $lt: MAX_ATTEMPTS }) },
      { $inc: { attempts: 1 } },
      { returnDocument: 'after' },
    );
    if (!rec) {
      const any = await EmailVerification.findOne({ email, purpose: 'admission' }).lean();
      if (any && any.expiresAt > now) return fail(res, 429, 'Too many wrong codes. Please request a new code.', 'TOO_MANY_ATTEMPTS');
      return fail(res, 400, 'This code has expired. Please request a new code.', 'CODE_EXPIRED');
    }
    if (!sameHash(rec.codeHash, codeHash(email, code))) {
      const left = MAX_ATTEMPTS - rec.attempts;
      return fail(res, 400, left > 0 ? `That code is not correct. ${left} attempt${left === 1 ? '' : 's'} left.` : 'That code is not correct. Please request a new code.', 'WRONG_CODE');
    }
    await EmailVerification.updateOne({ _id: rec._id }, { codeHash: 'used', expiresAt: now });
    const verificationToken = jwt.sign({ type: 'admission-email', email }, process.env.JWT_SECRET, { expiresIn: '2h' });
    res.json({ verified: true, verificationToken });
  } catch (err) { next(err); }
}

function emailVerifiedBy(token, email) {
  try {
    const p = jwt.verify(String(token || ''), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    return p.type === 'admission-email' && p.email === email;
  } catch { return false; }
}

async function publicInfo(req, res, next) {
  try {
    const settings = await getSettings();
    const programs = settings.admissionsOpen ? await DegreeProgram.find({}).select('name code').sort({ name: 1 }).lean() : [];
    res.json({ open: !!settings.admissionsOpen, emailCheck: isEmailConfigured(), university: settings.universityName, programs });
  } catch (err) { next(err); }
}

async function apply(req, res, next) {
  try {
    if (!(await getSettings()).admissionsOpen) return fail(res, 403, 'Admissions are closed at the moment', 'ADMISSIONS_CLOSED');
    const emailCheck = isEmailConfigured();
    if (emailCheck && !emailVerifiedBy(req.body.verificationToken, req.body.email)) {
      return fail(res, 400, 'Please verify your email with the code we sent before submitting.', 'EMAIL_NOT_VERIFIED');
    }
    // Without email the office can only call, so the phone number is needed.
    if (!emailCheck && String(req.body.phone || '').replace(/\D/g, '').length < 7) return fail(res, 400, 'phone: enter a number the Admission office can call', 'VALIDATION_ERROR');
    const problem = await checkProgram(req.body);
    if (problem) return fail(res, 400, problem, 'VALIDATION_ERROR');
    const dup = await AdmissionApplication.exists({ email: req.body.email.toLowerCase(), programId: req.body.programId, status: t({ $in: ['Submitted', 'UnderReview', 'Accepted'] }) });
    if (dup) return fail(res, 409, 'An application with this email for this program is already being processed', 'DUPLICATE_APPLICATION');
    const app = await AdmissionApplication.create({ ...pick(req.body), applicationNo: newNo(), source: 'online', emailVerified: emailCheck });
    const program = await DegreeProgram.findById(app.programId).select('name').lean();
    notify(req.app.get('io'), await officeStaff('Admission', 'admission.applications.view'), {
      type: 'admission', title: `New admission application: ${app.name}`, body: `${program?.name || 'Program'} · ${app.applicationNo}`, link: `/admin/admissions?open=${app._id}`,
    });
    const mail = await emailApplicant(app, 'Submitted');
    res.status(201).json({ applicationNo: app.applicationNo, status: app.status, emailSent: mail.sent });
  } catch (err) { next(err); }
}

/* ───────── Office ───────── */

async function list(req, res, next) {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.programId) filter.programId = req.query.programId;
    const q = String(req.query.q || '').trim();
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 60), 'i');
      filter.$or = [{ name: t({ $regex: rx }) }, { email: t({ $regex: rx }) }, { applicationNo: t({ $regex: rx }) }];
    }
    const [items, counts] = await Promise.all([
      AdmissionApplication.find(filter).populate(POPULATE).sort({ createdAt: -1 }).limit(500).lean(),
      AdmissionApplication.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    ]);
    res.json({ items, emailOn: isEmailConfigured(), counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
  } catch (err) { next(err); }
}

/** How many applications wait for a decision (the bell of the admin pages). */
async function pending(req, res, next) {
  try { res.json({ pending: await AdmissionApplication.countDocuments({ status: t({ $in: ['Submitted', 'UnderReview'] }) }) }); } catch (err) { next(err); }
}

async function exportCsv(req, res, next) {
  try {
    const items = await AdmissionApplication.find(req.query.status ? { status: req.query.status } : {}).populate(POPULATE).sort({ createdAt: -1 }).limit(10000).lean();
    sendCsv(res, 'admissions.csv', ['Application', 'Name', 'Email', 'Phone', 'Program', 'Qualification', 'Marks %', 'Status', 'Applied', 'Section', 'Remarks'],
      items.map((a) => [a.applicationNo, a.name, a.email, a.phone, a.programId?.code, a.previousQualification, a.marksPercent, LABELS[a.status] || a.status, new Date(a.createdAt).toISOString().slice(0, 10), a.sectionId?.name, a.remarks]));
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const problem = await checkProgram(req.body);
    if (problem) return fail(res, 400, problem, 'VALIDATION_ERROR');
    const app = await AdmissionApplication.create({ ...pick(req.body, OFFICE_FIELDS), applicationNo: newNo(), source: 'office' });
    const mail = await emailApplicant(app, 'Submitted');
    res.status(201).json({ item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean(), emailSent: mail.sent });
  } catch (err) { next(err); }
}

async function getOne(req, res, next) {
  try {
    const item = await AdmissionApplication.findById(req.params.id).populate(POPULATE).lean();
    if (!item) return fail(res, 404, 'Application not found');
    res.json({ item });
  } catch (err) { next(err); }
}

/** Mark under review, accept or reject (reason required) with an email, or edit details while still open. */
async function update(req, res, next) {
  try {
    const app = await AdmissionApplication.findById(req.params.id);
    if (!app) return fail(res, 404, 'Application not found');
    if (['Approved', 'Rejected'].includes(app.status)) return fail(res, 409, `This application is already ${app.status.toLowerCase()}`, 'APPLICATION_CLOSED');
    const { status, remarks } = req.body;
    if (status === 'Rejected' && !String(remarks || '').trim()) return fail(res, 400, 'remarks: give a reason for the rejection', 'VALIDATION_ERROR');
    if (req.body.programId) {
      const problem = await checkProgram(req.body);
      if (problem) return fail(res, 400, problem, 'VALIDATION_ERROR');
    }
    const before = app.status;
    const newVisit = status === 'Accepted' && before === 'Accepted' && !!req.body.visitDate; // another day for the visit
    if ((status === 'UnderReview' && before !== 'Submitted') || (status === 'Accepted' && before === 'Accepted' && !newVisit)) {
      return fail(res, 409, `This application is already ${LABELS[before].toLowerCase()}`, 'ALREADY_DONE');
    }
    if (status === 'Accepted') {
      const { visitDate = '', visitTime = '', requiredDocuments, otherDocuments = '' } = req.body;
      if (visitTime && !visitDate) return fail(res, 400, 'visitDate: choose the day of the visit too', 'VALIDATION_ERROR');
      if (visitDate && visitDate < universityToday()) return fail(res, 400, 'visitDate: this day has already passed', 'VALIDATION_ERROR');
      Object.assign(app, { visitDate, visitTime, requiredDocuments, otherDocuments });
    }
    Object.assign(app, pick(req.body, OFFICE_FIELDS));
    if (status) { app.status = status; app.reviewedBy = req.user.sub; app.reviewedAt = new Date(); }
    if (remarks !== undefined) app.remarks = remarks;
    await app.save();
    // Tell the applicant when the status changes (under review / accepted / rejected).
    const mail = status && (status !== before || newVisit) ? await emailApplicant(app, status, { newVisit }) : null;
    res.json({ item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean(), emailSent: mail ? mail.sent : undefined });
  } catch (err) { next(err); }
}

/** The office writes to the applicant, at the address on the application. Possible in every status. */
async function emailOne(req, res, next) {
  try {
    const app = await AdmissionApplication.findById(req.params.id);
    if (!app) return fail(res, 404, 'Application not found');
    if (!isEmailConfigured()) return fail(res, 503, 'This server has no email service yet. Write from your own email instead.', 'EMAIL_NOT_CONFIGURED');
    const mail = await emailApplicant(app, 'Message', { subject: req.body.subject, message: req.body.message, by: req.user.sub });
    if (!mail.sent) return fail(res, 502, `The email to ${app.email} could not be sent. Check the address and try again.`, 'EMAIL_FAILED');
    res.json({ emailSent: true, item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean() });
  } catch (err) { next(err); }
}

async function approve(req, res, next) {
  try {
    if (!hasPermission(req.authUser, 'admission.students.create')) return fail(res, 403, 'You cannot create student accounts', 'MISSING_PERMISSION');
    const app = await AdmissionApplication.findById(req.params.id);
    if (!app) return fail(res, 404, 'Application not found');
    if (['Approved', 'Rejected'].includes(app.status)) return fail(res, 409, `This application is already ${app.status.toLowerCase()}`, 'APPLICATION_CLOSED');
    const section = await ClassSection.findById(req.body.sectionId).lean();
    if (!section) return fail(res, 400, 'Section not found', 'VALIDATION_ERROR');
    if (String(section.programId) !== String(app.programId)) return fail(res, 400, 'That section belongs to another program', 'VALIDATION_ERROR');

    const program = await DegreeProgram.findById(app.programId).select('departmentId').lean();
    const tempPassword = generateTempPassword();
    // Official student email from the applicant's name; the address they applied with stays as their personal email.
    const officialEmail = await officialEmailFor('Student', splitName(app.name));
    const student = await User.create({
      name: app.name, email: officialEmail, personalEmail: app.email, passwordHash: await bcrypt.hash(tempPassword, 12), role: 'Student', status: 'Active',
      contact: {
        phone: app.phone || undefined, address: app.address ? app.address.slice(0, 300) : undefined,
        ...(app.guardianPhone ? { emergencyName: (app.fatherName || 'Father or guardian').slice(0, 100), emergencyRelation: 'Father / guardian', emergencyPhone: app.guardianPhone } : {}),
      },
      mustChangePassword: true, programId: app.programId, departmentId: program?.departmentId || null,
      sectionId: section._id, currentSemester: section.semesterNumber || 1,
    });

    // Every course of the section's semester (the curriculum is offered to the section first if needed).
    await autoEnroll.offerSectionCurriculum(section);
    const enrolled = (await autoEnroll.syncStudent(student._id, req.user.sub)).courses;

    await logRecord(student._id, 'Admitted', { to: snapshotOf(student), source: 'Admission', refId: app._id, by: req.user.sub, remarks: `Application ${app.applicationNo}; enrolled in ${enrolled} course(s)` });
    Object.assign(app, { status: 'Approved', remarks: req.body.remarks || app.remarks, reviewedBy: req.user.sub, reviewedAt: new Date(), studentUserId: student._id, sectionId: section._id, enrolledOfferings: enrolled });
    await app.save();
    const mail = await emailApplicant(app, 'Approved', {
      section: section.name, registrationNo: student.registrationNo, loginEmail: student.email, temporaryPassword: tempPassword,
    });
    res.json({
      item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean(),
      student: { _id: student._id, name: student.name, email: student.email, registrationNo: student.registrationNo },
      temporaryPassword: tempPassword, enrolledOfferings: enrolled, emailSent: mail.sent,
    });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'An account with this email already exists', 'EMAIL_TAKEN');
    next(err);
  }
}

/** Sections of the application's program, for the approve form. */
async function sectionsFor(req, res, next) {
  try {
    const app = await AdmissionApplication.findById(req.params.id).select('programId').lean();
    if (!app) return fail(res, 404, 'Application not found');
    const sections = await ClassSection.find({ programId: app.programId, status: 'Active' }).populate('semesterId', 'name').populate('sessionId', 'name').sort({ name: 1 }).lean();
    const counts = await Promise.all(sections.map((s) => CourseOffering.countDocuments({ $or: [{ sectionIds: s._id }, { sectionId: s._id }], status: t({ $in: ['Planned', 'Active'] }) })));
    res.json({ sections: sections.map((s, i) => ({ _id: s._id, name: s.name, semester: s.semesterId?.name, session: s.sessionId?.name, offerings: counts[i] })) });
  } catch (err) { next(err); }
}

module.exports = { publicInfo, sendCode, verifyCode, apply, list, pending, exportCsv, create, getOne, update, emailOne, approve, sectionsFor };
