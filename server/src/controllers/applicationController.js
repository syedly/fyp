/**
 * Student applications (leave, complaint, certificate, general), routed to a Sub Admin office.
 * Routing: Leave → Student Affairs; Certificate → Examination for a transcript or degree, otherwise Student
 * Affairs; Complaint and General → the office the student picks (default Student Affairs).
 * Who handles them:
 * - Super Admin, and the Student Affairs desk (student_affairs.applications.view / .review): every office.
 * - Any other Sub Admin: applications routed to their own office.
 * Workflow: Submitted → InReview → Approved / Rejected (a rejection needs remarks). Decided applications are
 * closed. The student may withdraw while still Submitted. Every step is kept in `history`.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const Application = require('../models/Application');
const { SUB_ADMIN_OFFICES, LEGACY_OFFICES, hasPermission, isSuperAdmin } = require('../constants/permissions');
const { notify, officeStaff } = require('../services/notify');
const { applyApprovedLeave } = require('../services/classAttendance');
const User = require('../models/User');
const CourseEnrollment = require('../models/CourseEnrollment');
const DegreeProgram = require('../models/DegreeProgram');
const Department = require('../models/Department');
const ClassSection = require('../models/ClassSection');
const { LEAVE_TYPES } = require('../models/Application');
const { LEAVE_TEMPLATES, templateOf, MAX_LEAVE_FILES, MAX_LEAVE_FILE_MB, LEAVE_FILE_EXTS, MAX_LEAVE_DAYS } = require('../constants/leaveTemplates');
const { saveUpload, removeStored, sendStoredFile, fileInfo } = require('../services/fileStorage');
const { sendLeavePdf, leaveDays } = require('../services/leavePdf');
const { getSettings } = require('../services/settings');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });
const CLOSED = ['Approved', 'Rejected', 'Withdrawn'];

function routeOffice({ type, certificateType, office }) {
  if (type === 'Leave') return 'Student Affairs';
  if (type === 'Certificate') return ['Transcript', 'Degree'].includes(certificateType) ? 'Examination' : 'Student Affairs';
  return SUB_ADMIN_OFFICES.includes(office) ? office : 'Student Affairs';
}

const isDesk = (u) => isSuperAdmin(u) || hasPermission(u, 'student_affairs.applications.view', 'student_affairs.applications.review');
const canHandle = (u, app) => u.role === 'Admin' && (isDesk(u) || (u.adminType === 'SubAdmin' && u.subAdminOffice === app.office));
/** An application for the client: attachments without their stored file names. */
function view(app) {
  if (!app) return app;
  const a = app.toObject ? app.toObject() : { ...app };
  a.attachments = (a.attachments || []).map((f, i) => ({ index: i, ...fileInfo(f) }));
  return a;
}
// The desk also sees applications kept from offices that were removed (Accounts, HR, Library, IT).
const officesOf = (u) => (isDesk(u) ? [...SUB_ADMIN_OFFICES, ...LEGACY_OFFICES] : u.adminType === 'SubAdmin' && u.subAdminOffice ? [u.subAdminOffice] : []);

/* ───────── Student ───────── */

async function create(req, res, next) {
  try {
    const me = req.authUser;
    const { type, subject, details, fromDate, toDate, certificateType, leaveType } = req.body;
    if (type === 'Leave') {
      if (!fromDate || !toDate) return fail(res, 400, 'fromDate and toDate are required for leave', 'VALIDATION_ERROR');
      if (new Date(toDate) < new Date(fromDate)) return fail(res, 400, 'toDate must be on or after fromDate', 'VALIDATION_ERROR');
    }
    if (type === 'Certificate' && !certificateType) return fail(res, 400, 'certificateType: is required for a certificate', 'VALIDATION_ERROR');
    const office = routeOffice(req.body);
    const app = await Application.create({
      applicationNo: `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      studentId: me._id, type, office, subject, details,
      fromDate: type === 'Leave' ? fromDate : undefined, toDate: type === 'Leave' ? toDate : undefined,
      leaveType: type === 'Leave' ? leaveType || 'Other' : null,
      certificateType: type === 'Certificate' ? certificateType : null,
      history: [{ status: 'Submitted', office, by: me._id, byName: me.name }],
    });
    notify(req.app.get('io'), await officeStaff(office, null), {
      type: 'application', title: `New ${type.toLowerCase()} application`, body: `${me.name}: ${subject}`, link: '/admin/applications',
    });
    res.status(201).json({ application: view(app) });
  } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const apps = await Application.find({ studentId: req.user.sub }).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ applications: apps.map(view) });
  } catch (err) { next(err); }
}

/* ───────── Leave letter (spec v2 Phase 11) ───────── */

/** The student's details printed on the letter: from their account, else their latest enrolment. */
async function letterDetails(userId) {
  // Two rounds instead of four: the account and latest enrollment together, then program (with its department),
  // the account's own department and the section together.
  const [me, enr] = await Promise.all([
    User.findById(userId).select('name email registrationNo programId departmentId sectionId currentSemester').lean(),
    CourseEnrollment.findOne({ studentId: userId }).sort({ createdAt: -1 }).select('programId sectionId').lean(),
  ]);
  const [program, ownDept, section] = await Promise.all([
    (me.programId || enr?.programId) ? DegreeProgram.findById(me.programId || enr.programId).select('name code departmentId').populate('departmentId', 'name').lean() : null,
    me.departmentId ? Department.findById(me.departmentId).select('name').lean() : null,
    (me.sectionId || enr?.sectionId) ? ClassSection.findById(me.sectionId || enr.sectionId).select('name semesterNumber').lean() : null,
  ]);
  const dept = ownDept || (program?.departmentId?.name ? program.departmentId : null);
  const semNo = me.currentSemester || section?.semesterNumber;
  return {
    name: me.name, email: me.email, registrationNo: me.registrationNo || '', program: program ? `${program.code ? `${program.code} · ` : ''}${program.name}` : '',
    department: dept?.name || '', semester: semNo ? `Semester ${semNo}` : '', section: section?.name || '',
  };
}

async function leaveForm(req, res, next) {
  try {
    const [student, s] = await Promise.all([letterDetails(req.authUser._id), getSettings()]);
    res.json({
      templates: LEAVE_TEMPLATES, leaveTypes: LEAVE_TYPES, student, today: new Date().toISOString().slice(0, 10),
      university: { name: s.universityName, shortName: s.universityShortName, address: s.address },
      limits: { files: MAX_LEAVE_FILES, fileMb: MAX_LEAVE_FILE_MB, exts: LEAVE_FILE_EXTS, maxDays: MAX_LEAVE_DAYS, pastDays: 30 },
    });
  } catch (err) { next(err); }
}

async function createLeave(req, res, next) {
  const saved = [];
  try {
    const me = req.authUser;
    const { template: key, leaveType, leaveReason, fromDate, toDate, details } = req.body;
    const tpl = templateOf(key);
    if (!tpl) return fail(res, 400, 'template: choose one of the leave templates', 'VALIDATION_ERROR');
    const from = new Date(`${String(fromDate).slice(0, 10)}T00:00:00Z`);
    const to = new Date(`${String(toDate).slice(0, 10)}T00:00:00Z`);
    if (to < from) return fail(res, 400, 'The leave ends before it starts', 'VALIDATION_ERROR');
    const days = leaveDays(from, to);
    if (days > MAX_LEAVE_DAYS) return fail(res, 400, `A leave application can cover at most ${MAX_LEAVE_DAYS} days`, 'VALIDATION_ERROR');
    const today = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    if (today - from > 30 * 86400000) return fail(res, 400, 'Leave can be applied for at most 30 days after it started', 'VALIDATION_ERROR');
    for (const f of req.files || []) saved.push(await saveUpload('applications', f));
    const letter = { ...(await letterDetails(me._id)), date: new Date() };
    const app = await Application.create({
      applicationNo: `APP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      studentId: me._id, type: 'Leave', office: 'Student Affairs', subject: tpl.subject, details,
      fromDate: from, toDate: to, leaveType: leaveType || tpl.leaveType, leaveReason, template: tpl.key, letter,
      attachments: saved.filter(Boolean),
      history: [{ status: 'Submitted', office: 'Student Affairs', by: me._id, byName: me.name }],
    });
    notify(req.app.get('io'), await officeStaff('Student Affairs', null), {
      type: 'application', title: 'New leave application', body: `${me.name}${letter.registrationNo ? ` (${letter.registrationNo})` : ''}: ${app.leaveType}, ${days} day(s) — ${leaveReason}`, link: '/admin/applications',
    });
    res.status(201).json({ application: view(app) });
  } catch (err) {
    for (const f of saved) await removeStored('applications', f);
    next(err);
  }
}

/** Loads an application the caller may see (the student, or an office that handles it). */
async function accessible(req, res) {
  const app = await Application.findById(req.params.id).populate('decidedBy', 'name').lean();
  if (!app) { fail(res, 404, 'Application not found'); return null; }
  const own = String(app.studentId) === String(req.authUser._id);
  if (!own && !canHandle(req.authUser, app)) { fail(res, 403, 'You cannot view this application', 'FORBIDDEN'); return null; }
  return app;
}

async function leavePdf(req, res, next) {
  try {
    const app = await accessible(req, res);
    if (!app) return undefined;
    if (app.type !== 'Leave') return fail(res, 400, 'Only leave applications have a letter', 'VALIDATION_ERROR');
    if (!app.letter?.name) app.letter = { ...(await letterDetails(app.studentId)), date: app.createdAt };
    const s = await getSettings();
    return sendLeavePdf(res, app, { name: s.universityName, address: s.address });
  } catch (err) { return next(err); }
}

async function attachment(req, res, next) {
  try {
    const app = await accessible(req, res);
    if (!app) return undefined;
    const file = (app.attachments || [])[Number(req.params.index)];
    if (!file) return fail(res, 404, 'File not found', 'NOT_FOUND');
    return sendStoredFile(res, 'applications', file);
  } catch (err) { return next(err); }
}

async function withdraw(req, res, next) {
  try {
    const me = req.authUser;
    const app = await Application.findOne({ _id: req.params.id, studentId: me._id });
    if (!app) return fail(res, 404, 'Application not found');
    if (app.status !== 'Submitted') return fail(res, 409, 'Only a submitted application can be withdrawn', 'APPLICATION_CLOSED');
    app.status = 'Withdrawn';
    app.history.push({ status: 'Withdrawn', office: app.office, by: me._id, byName: me.name });
    await app.save();
    res.json({ application: view(app) });
  } catch (err) { next(err); }
}

/* ───────── Office ───────── */

async function officeList(req, res, next) {
  try {
    const me = req.authUser;
    const offices = officesOf(me);
    if (!offices.length) return fail(res, 403, 'You do not handle applications', 'MISSING_PERMISSION');
    const filter = { office: req.query.office && offices.includes(req.query.office) ? req.query.office : t({ $in: offices }) };
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.type) filter.type = String(req.query.type);
    const apps = await Application.find(filter).populate('studentId', 'name email').sort({ createdAt: -1 }).limit(300).lean();
    const counts = await Application.aggregate([{ $match: { office: { $in: offices } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
    res.json({ applications: apps.map(view), offices, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])), canForward: isDesk(me) });
  } catch (err) { next(err); }
}

async function getOne(req, res, next) {
  try {
    const me = req.authUser;
    const app = await Application.findById(req.params.id).populate('studentId', 'name email').lean();
    if (!app) return fail(res, 404, 'Application not found');
    const own = String(app.studentId?._id) === String(me._id);
    if (!own && !canHandle(me, app)) return fail(res, 403, 'You cannot view this application', 'FORBIDDEN');
    res.json({ application: view(app) });
  } catch (err) { next(err); }
}

/**
 * An approved leave marks the student "Approved Leave" in every class and makeup session of the leave period
 * (spec v2 Phase 10) and tells their teachers. A failure here never undoes the approval; registers also pick up
 * approved leave when they are opened.
 */
async function leaveToAttendance(req, app) {
  try {
    const impact = await applyApprovedLeave(app);
    app.leaveImpact = { classes: impact.classes, makeups: impact.makeups, teachers: impact.teacherIds.length, appliedAt: new Date() };
    await app.save();
    if (impact.teacherIds.length) {
      const st = await User.findById(app.studentId).select('name registrationNo').lean();
      const days = app.fromDate.toISOString().slice(0, 10) === app.toDate.toISOString().slice(0, 10)
        ? app.fromDate.toISOString().slice(0, 10) : `${app.fromDate.toISOString().slice(0, 10)} to ${app.toDate.toISOString().slice(0, 10)}`;
      await notify(req.app.get('io'), impact.teacherIds, {
        type: 'attendance', title: `Approved leave: ${st?.name || 'a student'}${st?.registrationNo ? ` (${st.registrationNo})` : ''}`,
        body: `${days} · ${app.leaveType || 'Leave'}: ${app.subject}`, link: '/teacher/attendance',
      });
    }
  } catch (err) {
    console.error('[leave] could not apply approved leave to attendance', err);
  }
}

async function decide(req, res, next) {
  try {
    const me = req.authUser;
    const app = await Application.findById(req.params.id);
    if (!app) return fail(res, 404, 'Application not found');
    if (!canHandle(me, app)) return fail(res, 403, 'This application belongs to another office', 'FORBIDDEN');
    if (CLOSED.includes(app.status)) return fail(res, 409, `This application is already ${app.status.toLowerCase()}`, 'APPLICATION_CLOSED');
    const { status, remarks = '', office } = req.body;
    if (office && office !== app.office) {
      // Forward to another office (desk / Super Admin, or the office currently holding it).
      if (!SUB_ADMIN_OFFICES.includes(office)) return fail(res, 400, 'office: unknown office', 'VALIDATION_ERROR');
      app.office = office;
      app.status = 'Submitted';
      app.history.push({ status: 'Forwarded', office, remarks, by: me._id, byName: me.name });
      await app.save();
      notify(req.app.get('io'), await officeStaff(office, null), { type: 'application', title: `Application forwarded to ${office}`, body: app.subject, link: '/admin/applications' });
      return res.json({ application: view(app) });
    }
    if (!status) return fail(res, 400, 'status or office is required', 'VALIDATION_ERROR');
    if (status === 'Rejected' && !remarks.trim()) return fail(res, 400, 'remarks: give a reason for the rejection', 'VALIDATION_ERROR');
    app.status = status;
    if (remarks) app.remarks = remarks;
    if (status === 'Approved' || status === 'Rejected') { app.decidedBy = me._id; app.decidedAt = new Date(); }
    app.history.push({ status, office: app.office, remarks, by: me._id, byName: me.name });
    await app.save();
    if (app.type === 'Leave' && status === 'Approved') await leaveToAttendance(req, app);
    const label = status === 'InReview' ? 'is being reviewed' : status.toLowerCase();
    notify(req.app.get('io'), [app.studentId], { type: 'application', title: `Your application ${app.applicationNo} ${label}`, body: remarks || app.subject, link: '/student/applications' });
    res.json({ application: view(app) });
  } catch (err) { next(err); }
}

module.exports = { create, mine, withdraw, officeList, getOne, decide, routeOffice, leaveForm, createLeave, leavePdf, attachment };
