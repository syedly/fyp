/**
 * Reports: department, teacher and student summaries (attendance, results, fees), as JSON, CSV or PDF
 * (?format=csv|xlsx|pdf). Access: admin.reports.view (all), finance.reports.view (all), dept.reports.view
 * (a Department Coordinator: their own department only).
 * Attendance % = official attendance (registers, makeup classes, code check-ins) under the attendance policy in
 * System Settings; see services/classAttendance.
 * CGPA counts a repeated course once (latest result), like the transcript.
 */
const mongoose = require('mongoose');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseResult = require('../models/CourseResult');
const Exam = require('../models/Exam');
const FeeVoucher = require('../models/FeeVoucher');
const User = require('../models/User');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { threshold } = require('../services/attendanceStats');
const ca = require('../services/classAttendance');
const { voucherView } = require('../services/finance');
const { transcriptFor } = require('../services/results');
const { getSettings } = require('../services/settings');
const { sendCsv } = require('../services/csv');
const { sendTablePdf } = require('../services/reportPdf');
const { sendXlsx } = require('../services/xlsx');
const { feeRecordOf } = require('./financeController');

const t = mongoose.trusted;
const LIVE_ENROLLMENT = ['Enrolled', 'Completed'];
const OFFERING_STATUSES = ['Planned', 'Active', 'Completed'];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const fail = (res, status, error, code) => res.status(status).json(code ? { error, code } : { error });

/** Department ids the admin may report on, or null for all. */
function scopeOf(user) {
  if (isSuperAdmin(user) || hasPermission(user, 'admin.reports.view', 'finance.reports.view')) return null;
  return user.departmentId ? [String(user.departmentId)] : [];
}

/**
 * Attendance totals for a set of offerings: { [offeringId]: { held, attended, possible, perStudent: { [sid]: {...} } } }.
 * held = classes held; attended / possible = weighted attended and counted classes under the policy, so
 * pct(attended, possible) is the policy percentage. Per student also: counts, percent and short.
 */
async function offeringAttendance(offerings, enrollments) {
  const [entries, p] = await Promise.all([ca.entriesFor(offerings.map((o) => o._id)), ca.policy()]);
  const per = ca.summarize(entries, (e) => `${e.offeringId}|${e.studentId}`);
  const sessions = ca.summarize(entries, (e) => `${e.offeringId}|${e.kind}|${e.date.toISOString().slice(0, 10)}`);
  const byOffering = {};
  for (const o of offerings) {
    const id = String(o._id);
    const studs = [...new Set(enrollments.filter((e) => String(e.offeringId) === id).map((e) => String(e.studentId)))];
    const perStudent = {};
    let attended = 0;
    let possible = 0;
    for (const s of studs) {
      const c = per.get(`${id}|${s}`) || ca.emptyCounts();
      const { num, den } = ca.ratioOf(c, p);
      perStudent[s] = { ...ca.withPercent(c, p), attendedWeighted: num, possible: den };
      attended += num;
      possible += den;
    }
    const held = [...sessions.keys()].filter((k) => k.startsWith(`${id}|`)).length;
    byOffering[id] = { held, attended, possible, perStudent };
  }
  return byOffering;
}

function cgpaOf(results) {
  const latest = new Map();
  for (const r of [...results].sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt))) latest.set(String(r.catalogCourseId), r);
  const counted = [...latest.values()];
  const credits = counted.reduce((n, r) => n + r.creditHours, 0);
  return { cgpa: credits ? r2(counted.reduce((n, r) => n + r.gradePoints * r.creditHours, 0) / credits) : null, creditsEarned: counted.filter((r) => r.passed).reduce((n, r) => n + r.creditHours, 0) };
}

function respond(req, res, { name, title, columns, rows, json, summary = [] }) {
  const format = req.query.format;
  if (format === 'csv') return sendCsv(res, `${name}.csv`, columns.map((c) => c.label), rows);
  if (format === 'xlsx') {
    return getSettings().then((s) => sendXlsx(res, { filename: `${name}.xlsx`, university: s.universityName, title, columns, rows, summary, sheet: title }));
  }
  if (format === 'pdf') {
    return getSettings().then((s) => sendTablePdf(res, { filename: `${name}.pdf`, university: s.universityName, title, columns, rows, summary }));
  }
  return res.json(json);
}

/* ───────── Department report ───────── */

async function departments(req, res, next) {
  try {
    const scope = scopeOf(req.authUser);
    const deps = await Department.find(scope ? { _id: t({ $in: scope }) } : {}).select('name code').sort({ name: 1 }).lean();
    const depIds = deps.map((d) => d._id);
    const [programs, catalogs] = await Promise.all([
      DegreeProgram.find({ departmentId: t({ $in: depIds }) }).select('departmentId code').lean(),
      CatalogCourse.find({ departmentId: t({ $in: depIds }) }).select('departmentId').lean(),
    ]);
    const offerings = await CourseOffering.find({ catalogCourseId: t({ $in: catalogs.map((c) => c._id) }), status: t({ $in: OFFERING_STATUSES }) }).select('catalogCourseId teacherId lmsCourseId status').lean();
    const enrollments = await CourseEnrollment.find({ offeringId: t({ $in: offerings.map((o) => o._id) }), status: t({ $in: LIVE_ENROLLMENT }) }).select('studentId offeringId programId').lean();
    const [att, results, vouchers] = await Promise.all([
      offeringAttendance(offerings, enrollments),
      CourseResult.find({ offeringId: t({ $in: offerings.map((o) => o._id) }) }).select('offeringId passed gradePoints').lean(),
      FeeVoucher.find({ programId: t({ $in: programs.map((p) => p._id) }), status: t({ $ne: 'Cancelled' }) }).lean(),
    ]);
    const catDep = Object.fromEntries(catalogs.map((c) => [String(c._id), String(c.departmentId)]));
    const progDep = Object.fromEntries(programs.map((p) => [String(p._id), String(p.departmentId)]));
    const rowsJson = deps.map((d) => {
      const id = String(d._id);
      const offs = offerings.filter((o) => catDep[String(o.catalogCourseId)] === id);
      const offIds = new Set(offs.map((o) => String(o._id)));
      const students = new Set(enrollments.filter((e) => progDep[String(e.programId)] === id).map((e) => String(e.studentId)));
      const teachers = new Set(offs.map((o) => o.teacherId && String(o.teacherId)).filter(Boolean));
      const a = offs.reduce((acc, o) => { const x = att[String(o._id)]; acc.attended += x.attended; acc.possible += x.possible; return acc; }, { attended: 0, possible: 0 });
      const res_ = results.filter((r) => offIds.has(String(r.offeringId)));
      const vs = vouchers.filter((v) => progDep[String(v.programId)] === id).map((v) => voucherView(v));
      return {
        _id: d._id, name: d.name, code: d.code, programs: programs.filter((p) => String(p.departmentId) === id).length,
        students: students.size, teachers: teachers.size, offerings: offs.length, activeOfferings: offs.filter((o) => o.status !== 'Completed').length,
        attendancePercent: pct(a.attended, a.possible), results: res_.length, passRate: pct(res_.filter((r) => r.passed).length, res_.length),
        avgGradePoints: res_.length ? r2(res_.reduce((n, r) => n + r.gradePoints, 0) / res_.length) : null,
        feesBilled: vs.reduce((n, v) => n + v.payable, 0), feesPaid: vs.reduce((n, v) => n + v.paidAmount, 0), feesOutstanding: vs.reduce((n, v) => n + v.outstanding, 0),
      };
    });
    const columns = [
      { label: 'Department', width: 2.2 }, { label: 'Programs' }, { label: 'Students' }, { label: 'Teachers' }, { label: 'Offerings' },
      { label: 'Attendance %', align: 'right' }, { label: 'Results' }, { label: 'Pass rate %', align: 'right' }, { label: 'Avg GP', align: 'right' },
      { label: 'Fees billed', align: 'right', width: 1.3 }, { label: 'Fees paid', align: 'right', width: 1.3 }, { label: 'Outstanding', align: 'right', width: 1.3 },
    ];
    const rows = rowsJson.map((d) => [`${d.name}${d.code ? ` (${d.code})` : ''}`, d.programs, d.students, d.teachers, d.offerings, d.attendancePercent ?? '-', d.results, d.passRate ?? '-', d.avgGradePoints ?? '-', d.feesBilled, d.feesPaid, d.feesOutstanding]);
    respond(req, res, { name: 'department-report', title: 'Department report: attendance, results and fees', columns, rows, json: { items: rowsJson, scoped: !!scope } });
  } catch (err) { next(err); }
}

/* ───────── Teacher report ───────── */

async function teachers(req, res, next) {
  try {
    const scope = scopeOf(req.authUser);
    const offFilter = { teacherId: t({ $ne: null }), status: t({ $in: OFFERING_STATUSES }) };
    if (scope) offFilter.catalogCourseId = t({ $in: await CatalogCourse.distinct('_id', { departmentId: t({ $in: scope }) }) });
    const offerings = await CourseOffering.find(offFilter).select('teacherId lmsCourseId status').lean();
    const offIds = offerings.map((o) => o._id);
    const [enrollments, results, exams, users] = await Promise.all([
      CourseEnrollment.find({ offeringId: t({ $in: offIds }), status: t({ $in: LIVE_ENROLLMENT }) }).select('studentId offeringId').lean(),
      CourseResult.find({ offeringId: t({ $in: offIds }) }).select('offeringId passed').lean(),
      Exam.find({ offeringId: t({ $in: offIds }) }).select('offeringId marksStatus startsAt').lean(),
      User.find({ _id: t({ $in: [...new Set(offerings.map((o) => String(o.teacherId)))] }) }).select('name email status').sort({ name: 1 }).lean(),
    ]);
    const att = await offeringAttendance(offerings, enrollments);
    const now = new Date();
    const rowsJson = users.map((u) => {
      const offs = offerings.filter((o) => String(o.teacherId) === String(u._id));
      const ids = new Set(offs.map((o) => String(o._id)));
      const a = offs.reduce((acc, o) => { const x = att[String(o._id)]; acc.attended += x.attended; acc.possible += x.possible; acc.held += x.held; return acc; }, { attended: 0, possible: 0, held: 0 });
      const ex = exams.filter((e) => ids.has(String(e.offeringId)));
      const rs = results.filter((r) => ids.has(String(r.offeringId)));
      return {
        _id: u._id, name: u.name, email: u.email, offerings: offs.length, students: new Set(enrollments.filter((e) => ids.has(String(e.offeringId))).map((e) => String(e.studentId))).size,
        sessionsHeld: a.held, attendancePercent: pct(a.attended, a.possible), exams: ex.length,
        marksPending: ex.filter((e) => e.marksStatus === 'Draft' && new Date(e.startsAt) <= now).length, marksPublished: ex.filter((e) => e.marksStatus === 'Published').length,
        results: rs.length, passRate: pct(rs.filter((r) => r.passed).length, rs.length),
      };
    });
    const columns = [
      { label: 'Teacher', width: 1.8 }, { label: 'Email', width: 2 }, { label: 'Offerings' }, { label: 'Students' }, { label: 'Sessions held' },
      { label: 'Attendance %', align: 'right' }, { label: 'Exams' }, { label: 'Marks pending' }, { label: 'Published' }, { label: 'Pass rate %', align: 'right' },
    ];
    const rows = rowsJson.map((x) => [x.name, x.email, x.offerings, x.students, x.sessionsHeld, x.attendancePercent ?? '-', x.exams, x.marksPending, x.marksPublished, x.passRate ?? '-']);
    respond(req, res, { name: 'teacher-report', title: 'Teacher report: classes, attendance and results', columns, rows, json: { items: rowsJson } });
  } catch (err) { next(err); }
}

/* ───────── Student report ───────── */

async function students(req, res, next) {
  try {
    const scope = scopeOf(req.authUser);
    const progFilter = scope ? { departmentId: t({ $in: scope }) } : {};
    if (req.query.departmentId) progFilter.departmentId = scope && !scope.includes(req.query.departmentId) ? null : req.query.departmentId;
    let programIds = await DegreeProgram.distinct('_id', progFilter);
    if (req.query.programId) programIds = programIds.filter((p) => String(p) === req.query.programId);
    const enrollments = await CourseEnrollment.find({ programId: t({ $in: programIds }), status: t({ $in: LIVE_ENROLLMENT }) }).select('studentId offeringId programId status').lean();
    const offerings = await CourseOffering.find({ _id: t({ $in: [...new Set(enrollments.map((e) => String(e.offeringId)))] }) }).select('lmsCourseId status').lean();
    const studentIds = [...new Set(enrollments.map((e) => String(e.studentId)))];
    const [users, programs, results, vouchers, att, limit] = await Promise.all([
      User.find({ _id: t({ $in: studentIds }) }).select('name email status').sort({ name: 1 }).lean(),
      DegreeProgram.find({ _id: t({ $in: programIds }) }).select('code').lean(),
      CourseResult.find({ studentId: t({ $in: studentIds }) }).select('studentId catalogCourseId gradePoints creditHours passed publishedAt').lean(),
      FeeVoucher.find({ studentId: t({ $in: studentIds }), status: t({ $ne: 'Cancelled' }) }).lean(),
      offeringAttendance(offerings, enrollments),
      threshold(),
    ]);
    const progCode = Object.fromEntries(programs.map((p) => [String(p._id), p.code]));
    const liveOff = new Set(offerings.filter((o) => o.status !== 'Completed').map((o) => String(o._id)));
    const rowsJson = users.map((u) => {
      const id = String(u._id);
      const mine = enrollments.filter((e) => String(e.studentId) === id);
      let held = 0; let attended = 0; let short = 0;
      for (const e of mine) {
        const x = att[String(e.offeringId)]?.perStudent[id];
        if (!x || !x.possible) continue;
        held += x.possible; attended += x.attendedWeighted;
        if (x.percent !== null && x.percent < limit) short += 1;
      }
      const { cgpa, creditsEarned } = cgpaOf(results.filter((r) => String(r.studentId) === id));
      const vs = vouchers.filter((v) => String(v.studentId) === id).map((v) => voucherView(v));
      return {
        _id: u._id, name: u.name, email: u.email, program: progCode[String(mine[0]?.programId)] || '', currentCourses: mine.filter((e) => liveOff.has(String(e.offeringId))).length,
        attendancePercent: pct(attended, held), shortCourses: short, cgpa, creditsEarned,
        feesOutstanding: vs.reduce((n, v) => n + v.outstanding, 0), overdueVouchers: vs.filter((v) => v.overdue).length,
      };
    });
    const columns = [
      { label: 'Student', width: 1.8 }, { label: 'Email', width: 2.2 }, { label: 'Program' }, { label: 'Courses' }, { label: 'Attendance %', align: 'right' },
      { label: 'Short in' }, { label: 'CGPA', align: 'right' }, { label: 'Credits' }, { label: 'Fees due', align: 'right', width: 1.2 }, { label: 'Overdue' },
    ];
    const rows = rowsJson.map((x) => [x.name, x.email, x.program, x.currentCourses, x.attendancePercent ?? '-', x.shortCourses, x.cgpa ?? '-', x.creditsEarned, x.feesOutstanding, x.overdueVouchers]);
    respond(req, res, { name: 'student-report', title: 'Student report: attendance, results and fees', columns, rows, json: { items: rowsJson, threshold: limit }, summary: [['Students', rowsJson.length], ['Attendance threshold', `${limit}%`]] });
  } catch (err) { next(err); }
}

/** One student: attendance per course, transcript, fees. */
async function studentDetail(req, res, next) {
  try {
    const scope = scopeOf(req.authUser);
    const student = await User.findOne({ _id: req.params.id, role: 'Student' }).select('name email status programId').lean();
    if (!student) return fail(res, 404, 'Student not found');
    const enrollments = await CourseEnrollment.find({ studentId: student._id, status: t({ $in: LIVE_ENROLLMENT }) }).populate({ path: 'offeringId', select: 'lmsCourseId status catalogCourseId', populate: { path: 'catalogCourseId', select: 'code title departmentId' } }).populate('programId', 'code name departmentId').lean();
    if (scope && !enrollments.some((e) => scope.includes(String(e.programId?.departmentId)))) return fail(res, 403, 'This student is not in your department', 'FORBIDDEN');
    const offerings = enrollments.map((e) => e.offeringId).filter(Boolean);
    const [att, transcript, fees, limit] = await Promise.all([
      offeringAttendance(offerings, enrollments.map((e) => ({ studentId: e.studentId, offeringId: e.offeringId?._id }))),
      transcriptFor(student._id), feeRecordOf(student), threshold(),
    ]);
    const attendance = enrollments.filter((e) => e.offeringId).map((e) => {
      const x = att[String(e.offeringId._id)]?.perStudent[String(student._id)] || { held: 0, attended: 0, percent: null };
      return { code: e.offeringId.catalogCourseId?.code, title: e.offeringId.catalogCourseId?.title, status: e.offeringId.status, held: x.held, attended: x.attended,
        present: x.present || 0, late: x.late || 0, absent: x.absent || 0, leave: x.leave || 0, percent: x.percent, short: x.percent != null && x.percent < limit };
    });
    res.json({ student, program: enrollments[0]?.programId || null, attendance, threshold: limit, transcript, fees: { totals: fees.totals, vouchers: fees.vouchers.map((v) => ({ _id: v._id, voucherNo: v.voucherNo, title: v.title, payable: v.payable, paidAmount: v.paidAmount, outstanding: v.outstanding, displayStatus: v.displayStatus, dueDate: v.dueDate })) } });
  } catch (err) { next(err); }
}

/** Options for the report filters. */
async function filters(req, res, next) {
  try {
    const scope = scopeOf(req.authUser);
    const [departments_, programs] = await Promise.all([
      Department.find(scope ? { _id: t({ $in: scope }) } : {}).select('name code').sort({ name: 1 }).lean(),
      DegreeProgram.find(scope ? { departmentId: t({ $in: scope }) } : {}).select('name code departmentId').sort({ name: 1 }).lean(),
    ]);
    res.json({ departments: departments_, programs, scoped: !!scope });
  } catch (err) { next(err); }
}

module.exports = { departments, teachers, students, studentDetail, filters };
