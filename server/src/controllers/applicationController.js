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
const { SUB_ADMIN_OFFICES, hasPermission, isSuperAdmin } = require('../constants/permissions');
const { notify, officeStaff } = require('../services/notify');
const { applyApprovedLeave } = require('../services/classAttendance');
const User = require('../models/User');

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
const officesOf = (u) => (isDesk(u) ? SUB_ADMIN_OFFICES : u.adminType === 'SubAdmin' && u.subAdminOffice ? [u.subAdminOffice] : []);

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
    res.status(201).json({ application: app });
  } catch (err) { next(err); }
}

async function mine(req, res, next) {
  try {
    const apps = await Application.find({ studentId: req.user.sub }).sort({ createdAt: -1 }).limit(200).lean();
    res.json({ applications: apps });
  } catch (err) { next(err); }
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
    res.json({ application: app });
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
    res.json({ applications: apps, offices, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])), canForward: isDesk(me) });
  } catch (err) { next(err); }
}

async function getOne(req, res, next) {
  try {
    const me = req.authUser;
    const app = await Application.findById(req.params.id).populate('studentId', 'name email').lean();
    if (!app) return fail(res, 404, 'Application not found');
    const own = String(app.studentId?._id) === String(me._id);
    if (!own && !canHandle(me, app)) return fail(res, 403, 'You cannot view this application', 'FORBIDDEN');
    res.json({ application: app });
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
      notify(req.app.get('io'), impact.teacherIds, {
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
      return res.json({ application: app });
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
    res.json({ application: app });
  } catch (err) { next(err); }
}

module.exports = { create, mine, withdraw, officeList, getOne, decide, routeOffice };
