/**
 * Admission office. Prospective students apply through the public form (while System Settings
 * `admissionsOpen` is on) or the office enters an application. Submitted → UnderReview → Approved / Rejected.
 * Approving creates the student account (one-time password, must change at first login) and enrolls the
 * student in every open offering of the chosen class section. Needs admission.applications.review and
 * admission.students.create.
 */
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const AdmissionApplication = require('../models/AdmissionApplication');
const DegreeProgram = require('../models/DegreeProgram');
const AcademicSession = require('../models/AcademicSession');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const Course = require('../models/Course');
const User = require('../models/User');
const { hasPermission } = require('../constants/permissions');
const { getSettings } = require('../services/settings');
const { generateTempPassword } = require('../services/passwords');
const { nextSimpleId } = require('../services/idGen');
const { sendCsv } = require('../services/csv');
const { logRecord, snapshotOf } = require('../services/studentRecords');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const FIELDS = ['name', 'email', 'phone', 'cnic', 'dateOfBirth', 'gender', 'address', 'previousQualification', 'marksPercent', 'programId', 'sessionId'];
const pick = (b) => Object.fromEntries(FIELDS.filter((k) => b[k] !== undefined && b[k] !== '').map((k) => [k, b[k]]));
const newNo = () => `ADM-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const POPULATE = [
  { path: 'programId', select: 'name code departmentId' }, { path: 'sessionId', select: 'name' },
  { path: 'sectionId', select: 'name' }, { path: 'studentUserId', select: 'name email' }, { path: 'reviewedBy', select: 'name' },
];

async function checkProgram(body) {
  const program = await DegreeProgram.findById(body.programId).select('name status').lean();
  if (!program) return 'Program not found';
  if (body.sessionId && !(await AcademicSession.exists({ _id: body.sessionId }))) return 'Session not found';
  return null;
}

/* ───────── Public ───────── */

async function publicInfo(req, res, next) {
  try {
    const settings = await getSettings();
    const programs = settings.admissionsOpen ? await DegreeProgram.find({}).select('name code').sort({ name: 1 }).lean() : [];
    res.json({ open: !!settings.admissionsOpen, university: settings.universityName, programs });
  } catch (err) { next(err); }
}

async function apply(req, res, next) {
  try {
    if (!(await getSettings()).admissionsOpen) return fail(res, 403, 'Admissions are closed at the moment', 'ADMISSIONS_CLOSED');
    const problem = await checkProgram(req.body);
    if (problem) return fail(res, 400, problem, 'VALIDATION_ERROR');
    const dup = await AdmissionApplication.exists({ email: req.body.email.toLowerCase(), programId: req.body.programId, status: t({ $in: ['Submitted', 'UnderReview'] }) });
    if (dup) return fail(res, 409, 'An application with this email for this program is already being processed', 'DUPLICATE_APPLICATION');
    const app = await AdmissionApplication.create({ ...pick(req.body), applicationNo: newNo(), source: 'online' });
    res.status(201).json({ applicationNo: app.applicationNo, status: app.status });
  } catch (err) { next(err); }
}

/** Applicant checks their status with the application number and email. */
async function trackStatus(req, res, next) {
  try {
    const app = await AdmissionApplication.findOne({ applicationNo: String(req.query.applicationNo || ''), email: String(req.query.email || '').toLowerCase() })
      .populate('programId', 'name').select('applicationNo status remarks programId createdAt').lean();
    if (!app) return fail(res, 404, 'No application matches that number and email');
    res.json({ application: app });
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
    res.json({ items, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) });
  } catch (err) { next(err); }
}

async function exportCsv(req, res, next) {
  try {
    const items = await AdmissionApplication.find(req.query.status ? { status: req.query.status } : {}).populate(POPULATE).sort({ createdAt: -1 }).limit(10000).lean();
    sendCsv(res, 'admissions.csv', ['Application', 'Name', 'Email', 'Phone', 'Program', 'Qualification', 'Marks %', 'Status', 'Applied', 'Section', 'Remarks'],
      items.map((a) => [a.applicationNo, a.name, a.email, a.phone, a.programId?.code, a.previousQualification, a.marksPercent, a.status, new Date(a.createdAt).toISOString().slice(0, 10), a.sectionId?.name, a.remarks]));
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  try {
    const problem = await checkProgram(req.body);
    if (problem) return fail(res, 400, problem, 'VALIDATION_ERROR');
    const app = await AdmissionApplication.create({ ...pick(req.body), applicationNo: newNo(), source: 'office' });
    res.status(201).json({ item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean() });
  } catch (err) { next(err); }
}

async function getOne(req, res, next) {
  try {
    const item = await AdmissionApplication.findById(req.params.id).populate(POPULATE).lean();
    if (!item) return fail(res, 404, 'Application not found');
    res.json({ item });
  } catch (err) { next(err); }
}

/** Mark under review, reject (reason required), or edit details while still open. */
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
    Object.assign(app, pick(req.body));
    if (status) { app.status = status; app.reviewedBy = req.user.sub; app.reviewedAt = new Date(); }
    if (remarks !== undefined) app.remarks = remarks;
    await app.save();
    res.json({ item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean() });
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
    if (await User.exists({ email: app.email })) return fail(res, 409, 'An account with this email already exists', 'EMAIL_TAKEN');

    const program = await DegreeProgram.findById(app.programId).select('departmentId').lean();
    const tempPassword = generateTempPassword();
    const student = await User.create({
      name: app.name, email: app.email, passwordHash: await bcrypt.hash(tempPassword, 12), role: 'Student', status: 'Active',
      mustChangePassword: true, programId: app.programId, departmentId: program?.departmentId || null,
      sectionId: section._id, currentSemester: section.semesterNumber || 1,
    });

    // Enroll in every open offering taught to the section (merged classes included), one at a time (ids are sequential).
    const offerings = await CourseOffering.find({ $or: [{ sectionIds: section._id }, { sectionId: section._id }], status: t({ $in: ['Planned', 'Active'] }) }).lean();
    let enrolled = 0;
    for (const o of offerings) {
      if (await CourseEnrollment.exists({ studentId: student._id, offeringId: o._id, status: 'Enrolled' })) continue;
      await CourseEnrollment.create({
        enrollmentId: await nextSimpleId(CourseEnrollment, 'enrollmentId', 'ENR'), studentId: student._id, offeringId: o._id,
        sessionId: o.sessionId, semesterId: o.semesterId, programId: section.programId, sectionId: section._id, status: 'Enrolled', enrolledBy: req.user.sub,
      });
      if (o.lmsCourseId) {
        await Course.updateOne({ _id: o.lmsCourseId }, { $addToSet: { enrolledStudents: student._id } });
        await User.updateOne({ _id: student._id }, { $addToSet: { enrolledCourses: o.lmsCourseId } });
      }
      enrolled += 1;
    }

    await logRecord(student._id, 'Admitted', { to: snapshotOf(student), source: 'Admission', refId: app._id, by: req.user.sub, remarks: `Application ${app.applicationNo}; enrolled in ${enrolled} course(s)` });
    Object.assign(app, { status: 'Approved', remarks: req.body.remarks || app.remarks, reviewedBy: req.user.sub, reviewedAt: new Date(), studentUserId: student._id, sectionId: section._id, enrolledOfferings: enrolled });
    await app.save();
    res.json({
      item: await AdmissionApplication.findById(app._id).populate(POPULATE).lean(),
      student: { _id: student._id, name: student.name, email: student.email },
      temporaryPassword: tempPassword, enrolledOfferings: enrolled,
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
    const sections = await ClassSection.find({ programId: app.programId }).populate('semesterId', 'name').populate('sessionId', 'name').sort({ name: 1 }).lean();
    const counts = await Promise.all(sections.map((s) => CourseOffering.countDocuments({ $or: [{ sectionIds: s._id }, { sectionId: s._id }], status: t({ $in: ['Planned', 'Active'] }) })));
    res.json({ sections: sections.map((s, i) => ({ _id: s._id, name: s.name, semester: s.semesterId?.name, session: s.sessionId?.name, offerings: counts[i] })) });
  } catch (err) { next(err); }
}

module.exports = { publicInfo, apply, trackStatus, list, exportCsv, create, getOne, update, approve, sectionsFor };
