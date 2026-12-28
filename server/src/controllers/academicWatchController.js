/**
 * Early warning (at-risk students). Mounted at /api/watch.
 * - Student: only their own live courses.
 * - Teacher: only students of their own live offerings.
 * - Admin: every live offering (Super Admin, or admin.attendance.view / admin.reports.view), or the offerings of
 *   their own department (Department Coordinator with dept.attendance.view / dept.reports.view).
 * Warnings are in-app notifications; a student gets at most one warning per course per day.
 */
const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');
const Notification = require('../models/Notification');
const User = require('../models/User');
const CourseEnrollment = require('../models/CourseEnrollment');
const { riskFor, worstLevel, LEVELS } = require('../services/riskSignals');
const { notify } = require('../services/notify');
const { OFFERING_POP, offeringView, officeAccess, scopedOfferings, canSeeOffering } = require('../services/offeringScope');

const t = mongoose.trusted;
const LIVE = ['Planned', 'Active'];
const WARNING_TYPE = 'academic-warning';
const DAY_MS = 24 * 60 * 60 * 1000;
const accessOf = (u) => officeAccess(u, ['admin.attendance.view', 'admin.reports.view'], ['dept.attendance.view', 'dept.reports.view']);
const countLevels = (rows) => Object.fromEntries(LEVELS.map((l) => [l, rows.filter((r) => r.level === l).length]));
const publicRow = (r) => ({
  attendance: r.attendance, coursework: r.coursework, scores: r.scores, average: r.average, level: r.level, riskScore: r.riskScore, reasons: r.reasons,
});

/* ───────── Student ───────── */

async function myStanding(req, res, next) {
  try {
    const me = req.user.sub;
    const enrolledIn = await require('../models/CourseEnrollment').find({ studentId: me, status: 'Enrolled' }).distinct('offeringId');
    // The course details and the risk figures are read together (riskFor needs only the offering ids); risk rows of
    // offerings that are no longer live are dropped below.
    const [offerings, risk] = await Promise.all([
      CourseOffering.find({ _id: t({ $in: enrolledIn }), status: t({ $in: LIVE }) }).populate(OFFERING_POP).lean(),
      riskFor(enrolledIn.map((id) => ({ _id: id })), { studentIds: [me] }),
    ]);
    const byOff = new Map(offerings.map((o) => [String(o._id), o]));
    const { policy, passing } = risk;
    const rows = risk.rows.filter((r) => byOff.has(String(r.offeringId)));
    const courses = rows.map((r) => ({ offering: offeringView(byOff.get(r.offeringId)), ...publicRow(r) }))
      .sort((a, b) => b.riskScore - a.riskScore || a.offering.code.localeCompare(b.offering.code));
    res.json({ policy, passing, level: worstLevel(rows), counts: countLevels(rows), courses });
  } catch (err) { next(err); }
}

/* ───────── Teacher ───────── */

async function teacherWatch(req, res, next) {
  try {
    const mine = { teacherId: req.user.sub, status: t({ $in: LIVE }) };
    let ids = (await CourseOffering.find(mine).distinct('_id')).map(String);
    if (req.query.offeringId) {
      ids = ids.filter((id) => id === req.query.offeringId);
      if (!ids.length) return res.status(404).json({ error: 'Offering not found among your classes' });
    }
    // Course details, risk figures and the enrolled students' names are read together (each sequential round trip
    // to the database costs ~75 ms). The risk rows are exactly the enrolled students of these offerings.
    const [all, risk, users] = await Promise.all([
      CourseOffering.find(mine).populate(OFFERING_POP).sort({ offeringId: 1 }).lean(),
      riskFor(ids.map((id) => ({ _id: id }))),
      CourseEnrollment.find({ offeringId: t({ $in: ids }), status: 'Enrolled' }).distinct('studentId')
        .then((studentIds) => User.find({ _id: t({ $in: studentIds }) }).select('name rollNumber email').lean()),
    ]);
    const offerings = all.filter((o) => ids.includes(String(o._id)));
    const { policy, passing, rows } = risk;
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const byOff = new Map(offerings.map((o) => [String(o._id), o]));
    const level = LEVELS.includes(req.query.level) ? req.query.level : null;
    const students = rows.filter((r) => (level ? r.level === level : r.level !== 'OK') && userById.has(r.studentId))
      .map((r) => {
        const u = userById.get(r.studentId);
        return { student: { _id: u._id, name: u.name, rollNumber: u.rollNumber || '', email: u.email }, offering: offeringView(byOff.get(r.offeringId)), ...publicRow(r) };
      })
      .sort((a, b) => b.riskScore - a.riskScore || a.student.name.localeCompare(b.student.name));
    res.json({
      policy, passing,
      offerings: all.map((o) => {
        const own = rows.filter((r) => r.offeringId === String(o._id));
        return { ...offeringView(o), students: own.length, counts: countLevels(own) };
      }),
      counts: countLevels(rows), students,
    });
  } catch (err) { next(err); }
}

/* ───────── Admin ───────── */

async function adminWatch(req, res, next) {
  try {
    const access = accessOf(req.authUser);
    if (!access.any) return res.status(403).json({ error: 'You do not have permission to view at-risk students', code: 'MISSING_PERMISSION' });
    const offerings = await scopedOfferings(access, req.query);
    const { policy, passing, rows } = await riskFor(offerings);
    const byOff = new Map(offerings.map((o) => [String(o._id), o]));

    // One row per student: their worst level, total risk score and every flagged course.
    const perStudent = new Map();
    for (const r of rows) {
      if (!perStudent.has(r.studentId)) perStudent.set(r.studentId, []);
      perStudent.get(r.studentId).push(r);
    }
    const users = await User.find({ _id: t({ $in: [...perStudent.keys()] }) }).select('name rollNumber email programId sectionId')
      .populate('programId', 'code').populate('sectionId', 'name').lean();
    const needle = String(req.query.q || '').trim().toLowerCase();
    const level = LEVELS.includes(req.query.level) ? req.query.level : null;
    let list = users.map((u) => {
      const own = perStudent.get(String(u._id));
      return {
        student: { _id: u._id, name: u.name, rollNumber: u.rollNumber || '', email: u.email, program: u.programId?.code || '', section: u.sectionId?.name || '' },
        level: worstLevel(own),
        riskScore: own.reduce((n, r) => n + r.riskScore, 0),
        courses: own.filter((r) => r.level !== 'OK').map((r) => ({ offering: offeringView(byOff.get(r.offeringId)), ...publicRow(r) }))
          .sort((a, b) => b.riskScore - a.riskScore),
        totalCourses: own.length,
      };
    });
    const counts = countLevels(list);
    list = list.filter((s) => (level ? s.level === level : s.level !== 'OK'));
    if (needle) list = list.filter((s) => `${s.student.name} ${s.student.rollNumber} ${s.student.email}`.toLowerCase().includes(needle));
    list.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || b.riskScore - a.riskScore || a.student.name.localeCompare(b.student.name));

    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(pages, Math.max(1, Number(req.query.page) || 1));
    res.json({ policy, passing, counts, students: list.slice((page - 1) * limit, page * limit), total, page, pages, limit, offerings: offerings.length });
  } catch (err) { next(err); }
}

/* ───────── Warnings ───────── */

/**
 * POST { offeringId, studentIds[] }: sends an in-app academic warning to each listed student who is enrolled in the
 * offering AND is currently flagged (High or Watch) in it. Teacher: own offering only. Admin: within their scope.
 */
async function sendWarnings(req, res, next) {
  try {
    const user = req.authUser;
    const offering = await CourseOffering.findOne({ _id: req.body.offeringId, status: t({ $in: LIVE }) }).populate(OFFERING_POP).lean();
    if (!offering) return res.status(404).json({ error: 'Offering not found' });
    if (user.role === 'Teacher') {
      if (String(offering.teacherId?._id || '') !== String(user._id)) return res.status(403).json({ error: 'You can warn students of your own classes only', code: 'FORBIDDEN' });
    } else if (!canSeeOffering(accessOf(user), offering)) {
      return res.status(403).json({ error: 'You do not have permission for this class', code: 'MISSING_PERMISSION' });
    }
    const wanted = [...new Set(req.body.studentIds.map(String))];
    const { rows } = await riskFor([offering], { studentIds: wanted });
    const flagged = rows.filter((r) => r.level !== 'OK');
    const course = `${offering.catalogCourseId?.code || ''} ${offering.catalogCourseId?.title || ''}`.trim();
    const title = `Academic warning: ${course}`;
    const recent = await Notification.find({
      userId: t({ $in: flagged.map((r) => r.studentId) }), type: WARNING_TYPE, title, createdAt: t({ $gte: new Date(Date.now() - DAY_MS) }),
    }).distinct('userId');
    const already = new Set(recent.map(String));
    let sent = 0;
    for (const r of flagged) {
      if (already.has(r.studentId)) continue;
      const body = `${r.reasons.map((x) => x.text).join('. ')}. Please talk to your teacher about how to catch up.`;
      sent += await notify(req.app.get('io'), [r.studentId], { type: WARNING_TYPE, title, body, link: '/student/standing' });
    }
    res.json({
      sent,
      alreadyWarnedToday: flagged.filter((r) => already.has(r.studentId)).length,
      notFlagged: wanted.length - flagged.length,
    });
  } catch (err) { next(err); }
}

module.exports = { myStanding, teacherWatch, adminWatch, sendWarnings };
