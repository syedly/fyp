/**
 * Student records (spec v2 Phase 14): admission, course enrollments, promotions, semester / section / program
 * changes, standing and graduation, as a timeline per student (JSON or PDF), a register for the office (JSON, CSV,
 * Excel or PDF), bulk promotion and graduation, and the teacher's class performance report (PDF, Excel, CSV).
 *
 * Access: admin.students.view / admin.students.manage (Super Admin, Academic office); a Department Coordinator
 * with dept.students.view sees students of their own department; a student sees only their own record; a teacher
 * only the classes they teach.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const DegreeProgram = require('../models/DegreeProgram');
const ClassSection = require('../models/ClassSection');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const StudentRecordEvent = require('../models/StudentRecordEvent');
const { hasPermission } = require('../constants/permissions');
const { logRecord, snapshotOf } = require('../services/studentRecords');
const { classPerformance } = require('../services/studentRecord');
const { notify } = require('../services/notify');
const scope = require('../services/adminScope');
const autoEnroll = require('../services/autoEnroll');
const { getSettings } = require('../services/settings');
const { sendCsv } = require('../services/csv');
const { sendXlsx } = require('../services/xlsx');
const { sendTablePdf } = require('../services/reportPdf');

const t = (v) => mongoose.trusted(v);
const fail = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

const TYPE_LABEL = {
  Admitted: 'Admitted', Promoted: 'Promoted', SemesterChanged: 'Semester changed', SectionChanged: 'Section changed',
  ProgramChanged: 'Program changed', StatusChanged: 'Standing changed', Graduated: 'Graduated',
};

/** Can this user see this student's record? */
function canSee(user, student) {
  if (String(user._id) === String(student._id)) return true;
  if (scope.isScoped(user)) return hasPermission(user, 'dept.students.view', 'admin.students.view') && scope.inScope(user, student.programId?.departmentId || student.departmentId);
  return hasPermission(user, 'admin.students.view', 'admin.students.manage');
}

async function namesFor(events) {
  const sectionIds = new Set(); const programIds = new Set();
  for (const e of events) for (const s of [e.from, e.to]) { if (s?.sectionId) sectionIds.add(String(s.sectionId)); if (s?.programId) programIds.add(String(s.programId)); }
  const [sections, programs] = await Promise.all([
    ClassSection.find({ _id: t({ $in: [...sectionIds] }) }).select('name').lean(),
    DegreeProgram.find({ _id: t({ $in: [...programIds] }) }).select('name code').lean(),
  ]);
  return { section: new Map(sections.map((s) => [String(s._id), s.name])), program: new Map(programs.map((p) => [String(p._id), p.code || p.name])) };
}

/** A short "what changed" line for an event. */
function describe(e, names) {
  const sec = (s) => (s?.sectionId ? names.section.get(String(s.sectionId)) || 'section' : 'no section');
  const prog = (s) => (s?.programId ? names.program.get(String(s.programId)) || 'program' : 'no program');
  switch (e.type) {
    case 'Admitted': return `Semester ${e.to?.semester || 1}, ${sec(e.to)}, ${prog(e.to)}`;
    case 'Promoted': case 'SemesterChanged': return `Semester ${e.from?.semester ?? '-'} to ${e.to?.semester ?? '-'}${String(e.from?.sectionId || '') !== String(e.to?.sectionId || '') ? `; ${sec(e.from)} to ${sec(e.to)}` : ''}`;
    case 'SectionChanged': return `${sec(e.from)} to ${sec(e.to)}`;
    case 'ProgramChanged': return `${prog(e.from)} to ${prog(e.to)}`;
    case 'StatusChanged': return `${e.from?.status || 'Active'} to ${e.to?.status || 'Active'}`;
    case 'Graduated': return `After semester ${e.from?.semester ?? e.to?.semester ?? '-'}`;
    default: return '';
  }
}

async function timelineOf(studentId) {
  const [events, enrollments] = await Promise.all([
    StudentRecordEvent.find({ studentId }).populate('by', 'name').sort({ createdAt: 1 }).lean(),
    CourseEnrollment.find({ studentId }).populate({ path: 'offeringId', select: 'catalogCourseId semesterId', populate: [{ path: 'catalogCourseId', select: 'code title creditHours' }, { path: 'semesterId', select: 'name' }] })
      .select('enrollmentId offeringId status createdAt updatedAt').sort({ createdAt: 1 }).lean(),
  ]);
  const names = await namesFor(events);
  const items = [
    ...events.map((e) => ({ at: e.createdAt, kind: e.type, title: TYPE_LABEL[e.type], detail: describe(e, names), remarks: e.remarks, source: e.source, by: e.by?.name || '' })),
    ...enrollments.map((e) => ({
      at: e.createdAt, kind: 'Enrolled', title: 'Enrolled in a course',
      detail: `${e.offeringId?.catalogCourseId?.code || ''} ${e.offeringId?.catalogCourseId?.title || 'Course'} (${e.offeringId?.semesterId?.name || ''})`.trim(),
      remarks: e.status === 'Enrolled' ? '' : `Now ${e.status.toLowerCase()}`, source: e.enrollmentId, by: '',
    })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const courses = enrollments.map((e) => ({
    enrollmentId: e.enrollmentId, code: e.offeringId?.catalogCourseId?.code || '', title: e.offeringId?.catalogCourseId?.title || '',
    creditHours: e.offeringId?.catalogCourseId?.creditHours || null, semester: e.offeringId?.semesterId?.name || '', status: e.status, enrolledAt: e.createdAt,
  }));
  return { items, courses };
}

const STUDENT_FIELDS = 'name email registrationNo role departmentId programId sectionId currentSemester academicStatus graduatedAt createdAt';

async function loadStudent(id) {
  return User.findById(id).select(STUDENT_FIELDS).populate('programId', 'name code totalSemesters departmentId').populate('sectionId', 'name').populate('departmentId', 'name').lean();
}
const studentView = (s) => ({
  _id: s._id, name: s.name, email: s.email, registrationNo: s.registrationNo || null, program: s.programId?.name || null, programCode: s.programId?.code || null,
  totalSemesters: s.programId?.totalSemesters || null, department: s.departmentId?.name || null, section: s.sectionId?.name || null,
  semester: s.currentSemester || null, standing: s.academicStatus || 'Active', graduatedAt: s.graduatedAt || null, since: s.createdAt,
});

async function sendRecord(req, res, student) {
  const { items, courses } = await timelineOf(student._id);
  if (req.query.format !== 'pdf') return res.json({ student: studentView(student), timeline: items, courses });
  const s = await getSettings();
  const v = studentView(student);
  return sendTablePdf(res, {
    filename: `record-${v.registrationNo || String(v._id).slice(-6)}.pdf`, university: s.universityName,
    title: `Academic record: ${v.name}${v.registrationNo ? ` (${v.registrationNo})` : ''}`,
    subtitle: `${v.program || 'No program'} · ${v.section || 'no section'} · semester ${v.semester || '-'} · ${v.standing}${v.graduatedAt ? ` on ${fmt(v.graduatedAt)}` : ''}`,
    columns: [{ label: 'Date', width: 1 }, { label: 'Event', width: 1.3 }, { label: 'Details', width: 3.5 }, { label: 'Remarks / ref.', width: 2.2 }, { label: 'By', width: 1.2 }],
    rows: items.map((i) => [fmt(i.at), i.title, i.detail, [i.remarks, i.source].filter(Boolean).join(' · '), i.by]),
    summary: [['Courses', courses.length], ['Completed', courses.filter((c) => c.status === 'Completed').length]],
  });
}

async function myRecord(req, res, next) {
  try {
    const student = await loadStudent(req.authUser._id);
    if (!student || student.role !== 'Student') return fail(res, 404, 'Student record not found');
    return await sendRecord(req, res, student);
  } catch (err) { return next(err); }
}

async function studentRecordFor(req, res, next) {
  try {
    const student = await loadStudent(req.params.id);
    if (!student || student.role !== 'Student') return fail(res, 404, 'Student not found');
    if (!canSee(req.authUser, student)) return fail(res, 403, 'You can only view students of your own department', 'FORBIDDEN');
    return await sendRecord(req, res, student);
  } catch (err) { return next(err); }
}

/* ───────── Register (office) ───────── */

async function register(req, res, next) {
  try {
    const q = req.query;
    const filter = {};
    if (q.type) filter.type = q.type;
    if (q.from || q.to) filter.createdAt = t({ ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(`${q.to}T23:59:59.999Z`) } : {}) });
    if (q.programId || scope.isScoped(req.authUser)) {
      const ids = await User.find({ role: 'Student', ...(q.programId ? { programId: q.programId } : {}), ...(await scope.studentFilter(req.authUser)) }).distinct('_id');
      filter.studentId = t({ $in: ids });
    }
    const exporting = ['csv', 'xlsx', 'pdf'].includes(q.format);
    const page = Math.max(1, Number(q.page) || 1);
    const limit = exporting ? 5000 : Math.min(100, Number(q.limit) || 25);
    const [events, total, counts] = await Promise.all([
      StudentRecordEvent.find(filter).populate('studentId', 'name registrationNo').populate('by', 'name').sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      StudentRecordEvent.countDocuments(filter),
      StudentRecordEvent.aggregate([{ $match: filter }, { $group: { _id: '$type', n: { $sum: 1 } } }]),
    ]);
    const names = await namesFor(events);
    const items = events.map((e) => ({
      _id: e._id, at: e.createdAt, type: e.type, label: TYPE_LABEL[e.type], student: e.studentId ? { _id: e.studentId._id, name: e.studentId.name, registrationNo: e.studentId.registrationNo || '' } : null,
      detail: describe(e, names), remarks: e.remarks, source: e.source, by: e.by?.name || '',
    }));
    const byType = Object.fromEntries(counts.map((c) => [c._id, c.n]));
    if (!exporting) return res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)), byType });

    const columns = [{ label: 'Date', width: 1 }, { label: 'Student', width: 2 }, { label: 'Reg. no.', width: 1.4 }, { label: 'Event', width: 1.2 }, { label: 'Details', width: 3 }, { label: 'Remarks', width: 2 }, { label: 'By', width: 1.2 }];
    const rows = items.map((i) => [fmt(i.at), i.student?.name || '', i.student?.registrationNo || '', i.label, i.detail, [i.remarks, i.source].filter(Boolean).join(' · '), i.by]);
    const summary = Object.entries(byType).map(([k, n]) => [TYPE_LABEL[k], n]);
    const s = await getSettings();
    const title = `Student records register${q.type ? `: ${TYPE_LABEL[q.type]}` : ''}`;
    if (q.format === 'csv') return sendCsv(res, 'student-records.csv', columns.map((c) => c.label), rows);
    if (q.format === 'xlsx') return sendXlsx(res, { filename: 'student-records.xlsx', university: s.universityName, title, columns, rows, summary, sheet: 'Student records' });
    return sendTablePdf(res, { filename: 'student-records.pdf', university: s.universityName, title, columns, rows, summary });
  } catch (err) { return next(err); }
}

/* ───────── Promotion, graduation, standing ───────── */

/** Students of a section or program with what may happen to each (for the promotion screen). */
async function candidates(req, res, next) {
  try {
    const q = { role: 'Student' };
    if (req.query.sectionId) q.sectionId = req.query.sectionId;
    if (req.query.programId) q.programId = req.query.programId;
    if (req.query.semester) q.currentSemester = Number(req.query.semester);
    if (!req.query.sectionId && !req.query.programId) return fail(res, 400, 'Choose a program or a section', 'VALIDATION_ERROR');
    const list = await User.find(q).select(STUDENT_FIELDS).populate('programId', 'name code totalSemesters').populate('sectionId', 'name').sort({ name: 1 }).limit(500).lean();
    res.json({ items: list.map((s) => ({ ...studentView(s), ...eligibility(s) })) });
  } catch (err) { next(err); }
}

function eligibility(s) {
  const standing = s.academicStatus || 'Active';
  const total = s.programId?.totalSemesters || 8;
  const sem = s.currentSemester || 1;
  if (standing !== 'Active') return { canPromote: false, canGraduate: false, reason: `Standing is ${standing.toLowerCase()}` };
  if (sem >= total) return { canPromote: false, canGraduate: true, reason: `In the final semester (${sem} of ${total})` };
  return { canPromote: true, canGraduate: false, reason: '' };
}

async function promote(req, res, next) {
  try {
    const { studentIds, toSectionId = null, remarks = '' } = req.body;
    let section = null;
    if (toSectionId) {
      section = await ClassSection.findById(toSectionId).select('name programId semesterNumber').lean();
      if (!section) return fail(res, 400, 'Section not found', 'VALIDATION_ERROR');
    }
    const students = await User.find({ _id: t({ $in: studentIds }), role: 'Student' }).populate('programId', 'name totalSemesters');
    const promoted = []; const skipped = [];
    for (const s of students) {
      const e = eligibility(s);
      if (!e.canPromote) { skipped.push({ _id: s._id, name: s.name, reason: e.reason }); continue; }
      if (section && String(section.programId) !== String(s.programId?._id)) { skipped.push({ _id: s._id, name: s.name, reason: 'The new section belongs to another program' }); continue; }
      const before = snapshotOf({ ...s.toObject(), programId: s.programId?._id });
      // No section chosen: a section of the next semester with free seats (opened if needed), so the courses follow.
      let target = section;
      if (!target && s.programId?._id) {
        const placed = await autoEnroll.placeStudent(s.programId._id, (s.currentSemester || 1) + 1, { ignoreStudentId: s._id });
        if (!placed.error) target = placed.section;
      }
      // Conditional update: a student promoted twice at the same moment moves up only once.
      const updated = await User.findOneAndUpdate(
        { _id: s._id, currentSemester: s.currentSemester ?? null },
        { $set: { currentSemester: (s.currentSemester || 1) + 1, ...(target ? { sectionId: target._id } : {}) } },
        { returnDocument: 'after' },
      );
      if (!updated) { skipped.push({ _id: s._id, name: s.name, reason: 'Changed by someone else just now' }); continue; }
      if (target) {
        await autoEnroll.offerSectionCurriculum(target._id);
        await autoEnroll.syncStudent(s._id, req.user.sub);
      }
      await logRecord(s._id, 'Promoted', { from: before, to: snapshotOf(updated), remarks, source: 'Promotion', by: req.user.sub });
      promoted.push({ _id: s._id, name: s.name, semester: updated.currentSemester });
    }
    for (const id of studentIds) if (!students.some((s) => String(s._id) === String(id))) skipped.push({ _id: id, name: '', reason: 'Not a student' });
    if (promoted.length) {
      for (const p of promoted) {
        notify(req.app.get('io'), [p._id], { type: 'academic', title: 'Promoted', body: `You have been promoted to semester ${p.semester}${section ? `, section ${section.name}` : ''}.`, link: '/student/records' });
      }
    }
    res.json({ promoted: promoted.length, skipped, items: promoted });
  } catch (err) { next(err); }
}

async function graduate(req, res, next) {
  try {
    const { studentIds, remarks = '' } = req.body;
    const students = await User.find({ _id: t({ $in: studentIds }), role: 'Student' }).populate('programId', 'name totalSemesters');
    const graduated = []; const skipped = [];
    for (const s of students) {
      const e = eligibility(s);
      if (!e.canGraduate) { skipped.push({ _id: s._id, name: s.name, reason: e.reason || `Not in the final semester (${s.currentSemester || 1} of ${s.programId?.totalSemesters || 8})` }); continue; }
      const before = snapshotOf({ ...s.toObject(), programId: s.programId?._id });
      const updated = await User.findOneAndUpdate(
        { _id: s._id, academicStatus: t({ $in: [null, 'Active'] }) },
        { $set: { academicStatus: 'Graduated', graduatedAt: new Date() } },
        { new: true },
      );
      if (!updated) { skipped.push({ _id: s._id, name: s.name, reason: 'Changed by someone else just now' }); continue; }
      await logRecord(s._id, 'Graduated', { from: before, to: snapshotOf(updated), remarks, source: 'Graduation', by: req.user.sub });
      graduated.push({ _id: s._id, name: s.name });
      notify(req.app.get('io'), [s._id], { type: 'academic', title: 'Congratulations, you have graduated', body: `Your degree in ${s.programId?.name || 'your program'} is recorded as completed.`, link: '/student/records' });
    }
    res.json({ graduated: graduated.length, skipped, items: graduated });
  } catch (err) { next(err); }
}

async function setStanding(req, res, next) {
  try {
    const s = await User.findById(req.params.id);
    if (!s || s.role !== 'Student') return fail(res, 404, 'Student not found');
    const to = req.body.academicStatus;
    const from = s.academicStatus || 'Active';
    if (from === to) return fail(res, 409, `The student is already ${to.toLowerCase()}`, 'NO_CHANGE');
    if (from === 'Graduated') return fail(res, 409, 'A graduated student\'s standing cannot be changed here', 'GRADUATED');
    const before = snapshotOf(s);
    s.academicStatus = to;
    await s.save();
    await logRecord(s._id, 'StatusChanged', { from: before, to: snapshotOf(s), remarks: req.body.remarks, source: to === 'Active' ? 'Reinstated' : to, by: req.user.sub });
    notify(req.app.get('io'), [s._id], { type: 'academic', title: `Academic standing: ${to}`, body: req.body.remarks, link: '/student/records' });
    res.json({ student: studentView(await loadStudent(s._id)) });
  } catch (err) { next(err); }
}

/* ───────── Teacher: class performance report ───────── */

async function myClasses(req, res, next) {
  try {
    const list = await CourseOffering.find({ teacherId: req.authUser._id, status: t({ $ne: 'Cancelled' }) })
      .populate('catalogCourseId', 'code title').populate('semesterId', 'name').sort({ createdAt: -1 }).lean();
    res.json({ items: list.map((o) => ({ _id: o._id, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', semester: o.semesterId?.name || '', status: o.status })) });
  } catch (err) { next(err); }
}

async function classReport(req, res, next) {
  try {
    const o = await CourseOffering.findById(req.params.id).select('teacherId').lean();
    if (!o) return fail(res, 404, 'Course offering not found');
    if (String(o.teacherId) !== String(req.authUser._id)) return fail(res, 403, 'You can only download reports for classes you teach', 'FORBIDDEN');
    const data = await classPerformance(req.params.id);
    const f = req.query.format;
    if (!['csv', 'xlsx', 'pdf'].includes(f)) return res.json(data);
    const one = (v) => (v == null ? '' : `${v}%`);
    const columns = [{ label: 'Reg. no.', width: 1.4 }, { label: 'Student', width: 2 }, { label: 'Section', width: 0.8 }, { label: 'Attendance', width: 1, align: 'right' },
      { label: 'Classes', width: 0.7, align: 'right' }, { label: 'Quiz avg (n)', width: 1, align: 'right' }, { label: 'Assignment avg (n)', width: 1.2, align: 'right' },
      { label: 'Exams', width: 0.8, align: 'right' }, { label: 'Result', width: 1 }];
    const rows = data.rows.map((r) => [
      r.registrationNo || '', r.name, r.section, f === 'pdf' ? `${one(r.attendance)}${r.short ? ' (short)' : ''}` : r.attendance, r.classes,
      f === 'pdf' ? (r.quizAverage == null ? '' : `${r.quizAverage}% (${r.quizzes})`) : r.quizAverage,
      f === 'pdf' ? (r.assignmentAverage == null ? '' : `${r.assignmentAverage}% (${r.assignments})`) : r.assignmentAverage,
      f === 'pdf' ? one(r.examPercent) : r.examPercent, r.result ? `${r.result.grade} (${r.result.percentage}%)` : '',
    ]);
    const short = data.rows.filter((r) => r.short).length;
    const summary = [['Students', data.rows.length], ['Below attendance threshold', `${short} (threshold ${data.threshold}%)`]];
    const s = await getSettings();
    const title = `Class performance: ${data.offering.code} ${data.offering.title} (${data.offering.semester})`;
    const name = `class-${data.offering.code || 'report'}`.replace(/[^A-Za-z0-9-]+/g, '-');
    if (f === 'csv') return sendCsv(res, `${name}.csv`, columns.map((c) => c.label), rows);
    if (f === 'xlsx') return sendXlsx(res, { filename: `${name}.xlsx`, university: s.universityName, title, columns, rows, summary, sheet: data.offering.code || 'Class' });
    return sendTablePdf(res, { filename: `${name}.pdf`, university: s.universityName, title, columns, rows, summary });
  } catch (err) { return next(err); }
}

module.exports = { myRecord, studentRecordFor, register, candidates, promote, graduate, setStanding, myClasses, classReport, TYPE_LABEL };
