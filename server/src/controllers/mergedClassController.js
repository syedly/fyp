/**
 * Merged classes (cross-listed / combined course sections). Mounted at /api/merged-classes.
 *
 * - Office (admin.merged.view / admin.merged.manage; co-teaching needs admin.merged.coteach): list, choose
 *   offerings, preview the validation and student count, merge, edit, unmerge.
 * - Teacher of the class: the combined class page: students with program/section filters, one attendance register
 *   for everyone (saved as each offering's own register), attendance reports, and combined exam marks entry (saved
 *   per original offering's exam). Lectures, materials, assignments and quizzes live in the combined LMS course.
 */
const mongoose = require('mongoose');
const MergedClass = require('../models/MergedClass');
const CourseOffering = require('../models/CourseOffering');
const ClassAttendance = require('../models/ClassAttendance');
const Exam = require('../models/Exam');
const ExamMark = require('../models/ExamMark');
const Semester = require('../models/Semester');
const User = require('../models/User');
const merged = require('../services/mergedClasses');
const ca = require('../services/classAttendance');
const att = require('./classAttendanceController');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const scope = require('../services/adminScope');
const { notify } = require('../services/notify');
const { sendCsv } = require('../services/csv');
const { dayDate, isoDay, todayUTC } = require('../services/timetable');
const { clock, DAY_NAMES } = require('../constants/timetable');

const t = mongoose.trusted;
const str = (v) => (v == null ? '' : String(v._id || v));
const fail = (res, status, error, code, extra = {}) => res.status(status).json({ error, code, ...extra });
const LIVE = ['Planned', 'Active'];
const isId = (v) => mongoose.isValidObjectId(v) && String(v).length === 24;

function mergeFail(res, err, next) {
  if (err instanceof merged.MergeError) return fail(res, err.status, err.message, err.code, err.extra);
  return next(err);
}

/** 'office' (may view; `manage` when allowed to change), 'teacher' (teaches the class) or null. */
function accessTo(user, mc) {
  if (!user || !mc) return null;
  if (user.role === 'Teacher') return (mc.teacherIds || []).some((id) => str(id) === str(user._id)) ? 'teacher' : null;
  if (user.role === 'Admin' && (isSuperAdmin(user) || hasPermission(user, 'admin.merged.view', 'admin.merged.manage'))) return 'office';
  return null;
}

async function loadClass(req, res) {
  const mc = isId(req.params.id) ? await MergedClass.findById(req.params.id) : null;
  const access = accessTo(req.authUser, mc);
  if (access === 'office' && scope.isScoped(req.authUser)) {
    const mine = new Set(await scope.offeringIdsOf(req.authUser));
    if (![...mc.courseOfferingIds, ...(mc.formerOfferingIds || [])].some((id) => mine.has(str(id)))) { scope.deny(res); return {}; }
  }
  if (!mc || !access) { fail(res, 404, 'Merged class not found', 'NOT_FOUND'); return {}; }
  return { mc, access };
}

const evaluationView = (ev) => ({
  ok: ev.ok, problems: ev.problems, warnings: ev.warnings, offerings: ev.cards, totalStudents: ev.totalStudents,
  breakdown: ev.breakdown, label: ev.label, hostOfferingId: ev.host?._id || null,
  schedule: ev.schedule ? ev.cards.find((c) => str(c._id) === str(ev.schedule.offeringId))?.schedule || null : null,
  teachers: [...new Map(ev.cards.filter((c) => c.teacher).map((c) => [str(c.teacher._id), c.teacher])).values()],
});

async function classView(mc, { roster = null } = {}) {
  const loaded = await merged.loadOfferings(mc.courseOfferingIds);
  const cards = loaded.map((l) => l.card);
  const people = roster || await merged.rosterOf(mc.courseOfferingIds, { statuses: ['Enrolled'] });
  const total = new Set(people.map((r) => str(r._id))).size;
  const host = cards.find((c) => str(c._id) === str(mc.hostOfferingId));
  const users = await User.find({ _id: t({ $in: [mc.createdBy, mc.dissolvedBy, ...(mc.history || []).map((h) => h.by)].filter(Boolean) }) }).select('name').lean();
  const nameOf = new Map(users.map((u) => [str(u), u.name]));
  const teachers = await User.find({ _id: t({ $in: mc.teacherIds }) }).select('name email').lean();
  return {
    _id: mc._id, mergedClassCode: mc.mergedClassCode, title: mc.title, status: mc.status, label: mc.label,
    term: cards[0]?.term || null, session: cards[0]?.session || null,
    course: cards[0] ? { code: [...new Set(cards.map((c) => c.code))].join(' / '), title: cards[0].title, creditHours: cards[0].creditHours, theory: cards[0].theory, practical: cards[0].practical } : null,
    offerings: cards, teachers, hostOfferingId: mc.hostOfferingId, lmsCourseId: mc.lmsCourseId,
    schedule: host?.schedule || null, totalStudents: total, breakdown: merged.breakdownOf(cards, people),
    coTeaching: mc.coTeaching?.approved ? { reason: mc.coTeaching.reason } : null,
    equivalence: mc.equivalence?.confirmed ? { reason: mc.equivalence.reason } : null,
    createdBy: nameOf.get(str(mc.createdBy)) || '', createdAt: mc.createdAt, updatedAt: mc.updatedAt,
    dissolvedAt: mc.dissolvedAt || null, dissolvedBy: nameOf.get(str(mc.dissolvedBy)) || '', dissolveReason: mc.dissolveReason || '',
    history: (mc.history || []).map((h) => ({ action: h.action, note: h.note, by: nameOf.get(str(h.by)) || '', at: h.at })),
    formerOfferingIds: mc.formerOfferingIds || [],
  };
}

async function tell(req, mc, title, body, studentsToo = true) {
  const io = req.app.get('io');
  const students = studentsToo ? (await merged.rosterOf(mc.courseOfferingIds, { statuses: ['Enrolled'] })).map((r) => r._id) : [];
  await Promise.all([
    notify(io, mc.teacherIds, { type: 'merged-class', title, body, link: `/teacher/merged-classes/${mc._id}` }),
    notify(io, students, { type: 'merged-class', title, body, link: '/student/courses' }),
  ]);
}

/* ───────── Office ───────── */

async function options(req, res, next) {
  try {
    const semesters = await Semester.find({ status: t({ $ne: 'Archived' }) }).populate('sessionId', 'name').sort({ startDate: -1 }).limit(40).lean();
    res.json({
      semesters: semesters.map((s) => ({ _id: s._id, name: s.name, status: s.status, session: s.sessionId ? { _id: s.sessionId._id, name: s.sessionId.name } : null })),
      canManage: hasPermission(req.authUser, 'admin.merged.manage'),
      canCoTeach: hasPermission(req.authUser, 'admin.merged.coteach'),
    });
  } catch (err) { next(err); }
}

/** Offerings of a term that could be merged, with a quick compatibility note against `baseOfferingId`. */
async function offerings(req, res, next) {
  try {
    const area = await scope.offeringFilter(req.authUser);
    const q = { semesterId: req.query.semesterId, ...(area ? { $and: [area] } : {}) };
    const rows = await CourseOffering.find(q).select('_id').lean();
    let cards = (await merged.loadOfferings(rows.map((r) => r._id))).map((l) => l.card);
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      cards = cards.filter((c) => [c.code, c.title, c.label, c.teacher?.name, c.program?.code, c.department?.name, c.offeringId].some((v) => String(v || '').toLowerCase().includes(needle)));
    }
    const base = req.query.baseOfferingId ? cards.find((c) => str(c._id) === String(req.query.baseOfferingId))
      || (await merged.loadOfferings([req.query.baseOfferingId]))[0]?.card : null;
    const normTitle = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const issuesOf = (c) => {
      const out = [];
      if (!LIVE.includes(c.status)) out.push(`Offering is ${String(c.status).toLowerCase()}`);
      if (c.mergedClassId && (!base || c.mergedClassId !== base.mergedClassId)) out.push('Already in a merged class');
      if (!c.teacher) out.push('No teacher assigned');
      if (base && base._id !== c._id) {
        if (str(base.term?._id) !== str(c.term?._id)) out.push('Different term');
        if (base.teacher && c.teacher && str(base.teacher._id) !== str(c.teacher._id)) out.push('Different teacher (needs co-teaching approval)');
        if (str(base.catalogCourseId) !== str(c.catalogCourseId) && normTitle(base.title) !== normTitle(c.title)) out.push('Different course content');
        if (`${base.creditHours}|${base.theory}|${base.practical}` !== `${c.creditHours}|${c.theory}|${c.practical}`) out.push('Different credit hours');
        if (base.schedule && c.schedule && (base.schedule.day !== c.schedule.day || base.schedule.startMin !== c.schedule.startMin || str(base.schedule.room?._id) !== str(c.schedule.room?._id))) out.push('Different timetable slot or room');
      }
      return out;
    };
    let items = cards.map((c) => ({ ...c, issues: issuesOf(c) }));
    if (base) items = items.filter((c) => str(c._id) !== str(base._id));
    items.sort((a, b) => a.issues.length - b.issues.length || a.code.localeCompare(b.code) || a.label.localeCompare(b.label));
    res.json({ items, base: base ? { ...base, issues: issuesOf(base) } : null });
  } catch (err) { next(err); }
}

async function preview(req, res, next) {
  try {
    const mine = await scope.offeringIdsOf(req.authUser);
    if (mine && req.body.offeringIds.some((id) => !mine.includes(String(id)))) return scope.deny(res);
    const ev = await merged.evaluate(req.body.offeringIds, {
      coTeaching: req.body.coTeaching, equivalence: req.body.equivalence, actor: req.authUser, mergeId: req.body.mergedClassId || null,
    });
    res.json(evaluationView(ev));
  } catch (err) { mergeFail(res, err, next); }
}

async function create(req, res, next) {
  try {
    const { mergedClass: mc, evaluation } = await merged.createMerge({
      offeringIds: req.body.offeringIds, title: req.body.title, coTeaching: req.body.coTeaching, equivalence: req.body.equivalence, actor: req.authUser,
    });
    await tell(req, mc, `Combined class: ${mc.title}`, `${mc.label} are now taught together as ${mc.mergedClassCode}. Your records stay in your own course.`);
    res.status(201).json({ item: await classView(mc), warnings: evaluation.warnings });
  } catch (err) { mergeFail(res, err, next); }
}

async function list(req, res, next) {
  try {
    const q = {};
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.status) q.status = req.query.status;
    const mine = await scope.offeringIdsOf(req.authUser);
    if (mine) q.courseOfferingIds = t({ $in: mine });
    let rows = await MergedClass.find(q).populate('semesterId', 'name').populate('sessionId', 'name').populate('teacherIds', 'name').sort({ status: 1, createdAt: -1 }).limit(300).lean();
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      rows = rows.filter((m) => [m.mergedClassCode, m.title, m.label, ...(m.teacherIds || []).map((x) => x.name)].some((v) => String(v || '').toLowerCase().includes(needle)));
    }
    const ids = rows.flatMap((m) => m.courseOfferingIds);
    const counts = ids.length ? await require('../models/CourseEnrollment').aggregate([
      { $match: { offeringId: { $in: ids }, status: 'Enrolled' } }, { $group: { _id: '$offeringId', s: { $addToSet: '$studentId' } } },
    ]) : [];
    const studentsOf = new Map(counts.map((c) => [str(c._id), c.s.map(String)]));
    const offs = await CourseOffering.find({ _id: t({ $in: ids }) }).select('catalogCourseId programId').populate('catalogCourseId', 'code title creditHours').populate('programId', 'code').lean();
    const offById = new Map(offs.map((o) => [str(o), o]));
    res.json({
      items: rows.map((m) => {
        const os = m.courseOfferingIds.map((id) => offById.get(str(id))).filter(Boolean);
        return {
          _id: m._id, mergedClassCode: m.mergedClassCode, title: m.title, label: m.label, status: m.status,
          term: m.semesterId?.name || '', session: m.sessionId?.name || '', teachers: (m.teacherIds || []).map((x) => x.name),
          offerings: m.courseOfferingIds.length, programs: [...new Set(os.map((o) => o.programId?.code).filter(Boolean))],
          course: os[0]?.catalogCourseId ? `${[...new Set(os.map((o) => o.catalogCourseId?.code))].join(' / ')} ${os[0].catalogCourseId.title}` : '',
          creditHours: os[0]?.catalogCourseId?.creditHours ?? null,
          students: m.status === 'Active' ? new Set(m.courseOfferingIds.flatMap((id) => studentsOf.get(str(id)) || [])).size : m.totalStudents,
          scheduled: !!m.scheduleId, createdAt: m.createdAt, dissolvedAt: m.dissolvedAt || null,
        };
      }),
    });
  } catch (err) { next(err); }
}

/** Office or the class's teacher. Query: offeringId / programId / sectionId / q filter the student list. */
async function detail(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    const ids = mc.status === 'Active' ? mc.courseOfferingIds : [...mc.courseOfferingIds, ...(mc.formerOfferingIds || [])];
    const all = await merged.rosterOf(ids, { statuses: mc.status === 'Active' ? ['Enrolled'] : ['Enrolled', 'Completed', 'Dropped', 'Withdrawn'] });
    let students = all;
    if (req.query.offeringId) students = students.filter((r) => str(r.offeringId) === String(req.query.offeringId));
    if (req.query.programId) students = students.filter((r) => str(r.program?._id) === String(req.query.programId));
    if (req.query.sectionId) students = students.filter((r) => str(r.section?._id) === String(req.query.sectionId));
    if (req.query.q) {
      const needle = String(req.query.q).toLowerCase();
      students = students.filter((r) => [r.name, r.email, r.registrationNo].some((v) => String(v || '').toLowerCase().includes(needle)));
    }
    res.json({
      item: await classView(mc, { roster: mc.status === 'Active' ? all : null }),
      access,
      canManage: access === 'office' && hasPermission(req.authUser, 'admin.merged.manage'),
      students,
      filters: {
        programs: [...new Map(all.filter((r) => r.program).map((r) => [str(r.program._id), r.program])).values()],
        sections: [...new Map(all.filter((r) => r.section).map((r) => [str(r.section._id), r.section])).values()],
      },
    });
  } catch (err) { next(err); }
}

async function update(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    if (access !== 'office') return fail(res, 404, 'Merged class not found', 'NOT_FOUND');
    const before = mc.courseOfferingIds.map(str);
    await merged.updateMerge(mc, {
      title: req.body.title, addOfferingIds: req.body.addOfferingIds || [], removeOfferingIds: req.body.removeOfferingIds || [],
      coTeaching: req.body.coTeaching, equivalence: req.body.equivalence, actor: req.authUser,
    });
    if (before.join() !== mc.courseOfferingIds.map(str).join()) await tell(req, mc, `Combined class changed: ${mc.title}`, `Now ${mc.label}.`);
    res.json({ item: await classView(mc) });
  } catch (err) { mergeFail(res, err, next); }
}

async function unmerge(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    if (access !== 'office') return fail(res, 404, 'Merged class not found', 'NOT_FOUND');
    if (req.body.confirm !== true) return fail(res, 400, 'Confirm the unmerge', 'CONFIRM_REQUIRED');
    const { needsSchedule } = await merged.dissolveMerge(mc, { reason: req.body.reason, actor: req.authUser });
    await tell(req, mc, `Combined class ended: ${mc.title}`, `${mc.label} are taught separately again. All attendance, marks and submissions are kept.`);
    res.json({ item: await classView(mc), needsSchedule });
  } catch (err) { mergeFail(res, err, next); }
}

/* ───────── Teacher ───────── */

async function mine(req, res, next) {
  try {
    const rows = await MergedClass.find({ teacherIds: req.authUser._id, status: 'Active' }).sort({ createdAt: -1 }).lean();
    const items = [];
    for (const mc of rows) items.push(await classView(mc));
    res.json({ items });
  } catch (err) { next(err); }
}

/** Member offerings populated the way the attendance module needs them. */
const memberOfferings = (mc) => CourseOffering.find({ _id: t({ $in: mc.courseOfferingIds }) }).populate(att.OFFERING_POP).lean();

/** One register for the whole combined class on a date: every member offering's register, row by row. */
async function attendanceSheet(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    const date = dayDate(req.query.date || todayUTC());
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const [offs, info] = await Promise.all([memberOfferings(mc), merged.rosterOf(mc.courseOfferingIds)]);
    const infoOf = new Map(info.map((r) => [`${str(r._id)}|${str(r.offeringId)}`, r]));
    const rows = [];
    const registers = [];
    let meeting = null;
    let blocked = null;
    for (const o of offs) {
      const [sheet, m] = await Promise.all([
        ClassAttendance.findOne({ offeringId: o._id, date }).populate('takenBy', 'name').lean(),
        ca.meetingOn(o, date),
      ]);
      if (m.schedule && !meeting) meeting = m.schedule;
      if (m.code && !blocked) blocked = { code: m.code, error: m.error };
      const roster = await ca.rosterOf(o._id);
      const [leaves, checkedIn] = await Promise.all([ca.approvedLeaves(roster.map((s) => s._id), date, date), att.checkInsOn(o, date)]);
      for (const r of att.registerRows(roster, sheet, ca.leaveIndex(leaves), date, checkedIn)) {
        const extra = infoOf.get(`${str(r.student._id)}|${str(o._id)}`);
        rows.push({ ...r, offeringId: o._id, program: extra?.program || null, section: extra?.section || null });
      }
      registers.push({ offeringId: o._id, label: merged.sectionLabel(o), status: sheet?.status || null, takenBy: sheet?.takenBy?.name || '', submittedAt: sheet?.submittedAt || null });
    }
    if (!blocked && date > todayUTC()) blocked = { code: 'TOO_EARLY', error: 'Attendance opens on the day of the class' };
    if (!blocked && mc.status !== 'Active') blocked = { code: 'MERGE_DISSOLVED', error: 'This class was unmerged; take attendance in each course' };
    rows.sort((a, b) => (a.program?.code || '').localeCompare(b.program?.code || '') || (a.section?.name || '').localeCompare(b.section?.name || '') || a.student.name.localeCompare(b.student.name));
    res.json({
      mergedClass: { _id: mc._id, code: mc.mergedClassCode, title: mc.title, label: mc.label },
      date: isoDay(date), day: DAY_NAMES[date.getUTCDay()],
      meeting: meeting ? { time: `${clock(meeting.startMin)}–${clock(meeting.endMin)}`, room: meeting.roomId?.roomNumber || '' } : null,
      rows, registers, counts: att.countBy(rows), enrolled: rows.length,
      canEdit: access === 'teacher' && !blocked, blocked, statuses: ['Present', 'Absent', 'Late'],
    });
  } catch (err) { next(err); }
}

/** Saves the combined register: each student's mark goes to the register of their own offering. */
async function saveAttendance(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    if (access !== 'teacher') return fail(res, 403, 'Only the teacher of this class marks attendance', 'NOT_YOUR_CLASS');
    if (mc.status !== 'Active') return fail(res, 409, 'This class was unmerged; take attendance in each course', 'MERGE_DISSOLVED');
    const date = dayDate(req.body.date);
    if (!date) return fail(res, 400, 'date: must be a date', 'VALIDATION_ERROR');
    const records = req.body.records || [];
    const members = new Set(mc.courseOfferingIds.map(str));
    const roster = await merged.rosterOf(mc.courseOfferingIds);
    const offeringsOf = new Map();
    for (const r of roster) {
      if (!offeringsOf.has(str(r._id))) offeringsOf.set(str(r._id), []);
      offeringsOf.get(str(r._id)).push(str(r.offeringId));
    }
    const groups = new Map();
    for (const r of records) {
      const options = offeringsOf.get(str(r.studentId)) || [];
      let off = r.offeringId ? str(r.offeringId) : (options.length === 1 ? options[0] : null);
      if (r.offeringId && (!members.has(off) || !options.includes(off))) off = null;
      if (!off) {
        return fail(res, 400, options.length > 1 ? 'This student is in two of the merged offerings; send offeringId with the mark' : 'Only students of this combined class can be marked', options.length > 1 ? 'OFFERING_REQUIRED' : 'NOT_ENROLLED', { studentId: r.studentId });
      }
      if (!groups.has(off)) groups.set(off, []);
      groups.get(off).push({ studentId: r.studentId, status: r.status });
    }
    if (!groups.size) return fail(res, 400, 'Mark at least one student', 'VALIDATION_ERROR');
    const offs = new Map((await memberOfferings(mc)).map((o) => [str(o), o]));
    const me = req.authUser;
    // Validate every register first so that nothing is saved when one of them is wrong.
    for (const [id, list] of groups) {
      const check = await att.writeRegister({ me, offering: offs.get(id), date, records: list, submit: !!req.body.submit, dryRun: true });
      if (check.error) {
        const [status, error, code, extra] = check.error;
        return fail(res, status, `${merged.sectionLabel(offs.get(id))}: ${error}`, code, { ...extra, offeringId: id });
      }
    }
    const results = [];
    for (const [id, list] of groups) {
      const out = await att.writeRegister({ me, offering: offs.get(id), date, records: list, submit: !!req.body.submit });
      if (out.error) {
        const [status, error, code, extra] = out.error;
        return fail(res, status, error, code, { ...extra, offeringId: id, saved: results });
      }
      results.push({ offeringId: id, label: merged.sectionLabel(offs.get(id)), ...out.result });
    }
    res.json({ registers: results, marked: results.reduce((n, r) => n + r.marked, 0), submitted: !!req.body.submit });
  } catch (err) { next(err); }
}

/** Attendance per student (by their own offering), per original course and for the whole class. */
async function attendanceReport(req, res, next) {
  try {
    const { mc } = await loadClass(req, res);
    if (!mc) return;
    const ids = [...mc.courseOfferingIds, ...(mc.formerOfferingIds || [])];
    const [roster, entries, policy, loaded] = await Promise.all([
      merged.rosterOf(ids), ca.entriesFor(ids), ca.policy(), merged.loadOfferings(ids),
    ]);
    const per = ca.summarize(entries, (e) => `${e.studentId}|${e.offeringId}`);
    let students = roster.map((r) => ({ ...r, ...ca.withPercent(per.get(`${str(r._id)}|${str(r.offeringId)}`) || ca.emptyCounts(), policy) }));
    const byOffering = ca.summarize(entries, (e) => e.offeringId);
    const courses = loaded.map((l) => ({
      offeringId: l.card._id, code: l.card.code, label: l.card.label, program: l.card.program?.code || '', current: mc.courseOfferingIds.map(str).includes(str(l.card._id)),
      students: roster.filter((r) => str(r.offeringId) === str(l.card._id)).length,
      ...ca.withPercent(byOffering.get(str(l.card._id)) || ca.emptyCounts(), policy),
    }));
    const overall = ca.withPercent(entries.reduce((c, e) => ca.addStatus(c, e.status), ca.emptyCounts()), policy);
    if (req.query.offeringId) students = students.filter((r) => str(r.offeringId) === String(req.query.offeringId));
    if (req.query.programId) students = students.filter((r) => str(r.program?._id) === String(req.query.programId));
    if (req.query.sectionId) students = students.filter((r) => str(r.section?._id) === String(req.query.sectionId));
    if (['csv', 'xlsx'].includes(req.query.format)) {
      return sendCsv(res, `attendance-${mc.mergedClassCode}.csv`, ['Registration no', 'Student', 'Program', 'Section', 'Course offering', 'Held', 'Present', 'Late', 'Absent', 'Approved leave', 'Attendance %', 'Short'],
        students.map((s) => [s.registrationNo, s.name, s.program?.code || '', s.section?.name || '', s.offeringCode, s.held, s.present, s.late, s.absent, s.leave, s.percent ?? '', s.short ? 'Yes' : '']));
    }
    res.json({ mergedClass: { _id: mc._id, code: mc.mergedClassCode, title: mc.title }, students, courses, overall, policy, shortCount: students.filter((s) => s.short).length });
  } catch (err) { next(err); }
}

/* ───────── Combined marks entry (exams of the member offerings, matched by type + title) ───────── */

const groupKey = (e) => `${e.type}|${String(e.title || '').toLowerCase().replace(/\s+/g, ' ').trim()}`;

async function examGroups(mc) {
  const exams = await Exam.find({ offeringId: t({ $in: mc.courseOfferingIds }) }).sort({ startsAt: 1 }).lean();
  const groups = new Map();
  for (const e of exams) {
    const k = groupKey(e);
    if (!groups.has(k)) groups.set(k, { key: k, type: e.type, title: e.title, startsAt: e.startsAt, exams: [] });
    groups.get(k).exams.push(e);
  }
  const now = new Date();
  return [...groups.values()].map((g) => ({
    ...g,
    covers: new Set(g.exams.map((e) => str(e.offeringId))).size, offerings: mc.courseOfferingIds.length,
    totals: [...new Set(g.exams.map((e) => e.totalMarks))],
    status: g.exams.every((e) => e.marksStatus === g.exams[0].marksStatus) ? g.exams[0].marksStatus : 'Mixed',
    canEdit: g.exams.every((e) => e.marksStatus === 'Draft' && new Date(e.startsAt) <= now),
  }));
}

async function exams(req, res, next) {
  try {
    const { mc } = await loadClass(req, res);
    if (!mc) return;
    const groups = await examGroups(mc);
    res.json({ items: groups.map(({ exams: list, ...g }) => ({ ...g, exams: list.map((e) => ({ _id: e._id, offeringId: e.offeringId, totalMarks: e.totalMarks, marksStatus: e.marksStatus })) })) });
  } catch (err) { next(err); }
}

async function marksSheet(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    const g = (await examGroups(mc)).find((x) => x.key === String(req.query.key || ''));
    if (!g) return fail(res, 404, 'Exam not found in this class', 'NOT_FOUND');
    const roster = await merged.rosterOf(g.exams.map((e) => e.offeringId));
    const marks = await ExamMark.find({ examId: t({ $in: g.exams.map((e) => e._id) }) }).lean();
    const examOf = new Map(g.exams.map((e) => [str(e.offeringId), e]));
    const markOf = new Map(marks.map((m) => [`${str(m.examId)}|${str(m.studentId)}`, m]));
    const rows = roster.map((r) => {
      const e = examOf.get(str(r.offeringId));
      const m = e ? markOf.get(`${str(e._id)}|${str(r._id)}`) : null;
      return { student: { _id: r._id, name: r.name, registrationNo: r.registrationNo }, offeringId: r.offeringId, program: r.program, section: r.section, examId: e?._id || null, totalMarks: e?.totalMarks ?? null, marks: m?.marks ?? null, absent: !!m?.absent };
    });
    res.json({ group: { key: g.key, type: g.type, title: g.title, status: g.status, totals: g.totals, covers: g.covers, offerings: g.offerings }, rows, canEdit: access === 'teacher' && g.canEdit });
  } catch (err) { next(err); }
}

async function saveMarks(req, res, next) {
  try {
    const { mc, access } = await loadClass(req, res);
    if (!mc) return;
    if (access !== 'teacher') return fail(res, 403, 'Only the teacher of this class enters marks', 'NOT_YOUR_CLASS');
    const g = (await examGroups(mc)).find((x) => x.key === String(req.body.key || ''));
    if (!g) return fail(res, 404, 'Exam not found in this class', 'NOT_FOUND');
    if (!g.canEdit) return fail(res, 409, 'Marks for this exam are locked, or the exam has not started yet', 'MARKS_LOCKED');
    const roster = await merged.rosterOf(g.exams.map((e) => e.offeringId));
    const examOf = new Map(g.exams.map((e) => [str(e.offeringId), e]));
    const placesOf = new Map();
    for (const r of roster) {
      if (!placesOf.has(str(r._id))) placesOf.set(str(r._id), []);
      placesOf.get(str(r._id)).push(str(r.offeringId));
    }
    const writes = [];
    for (const row of req.body.marks || []) {
      const places = placesOf.get(str(row.studentId)) || [];
      const off = row.offeringId && places.includes(str(row.offeringId)) ? str(row.offeringId) : places.length === 1 ? places[0] : null;
      const exam = off && examOf.get(off);
      if (!exam) return fail(res, 400, 'A student in the list is not in this exam', 'VALIDATION_ERROR', { studentId: row.studentId });
      if (row.marks != null && (row.marks < 0 || row.marks > exam.totalMarks)) return fail(res, 400, `Marks must be between 0 and ${exam.totalMarks}`, 'VALIDATION_ERROR', { studentId: row.studentId });
      writes.push({ exam, row });
    }
    // Stored against each student's own offering's exam (their original enrollment).
    await Promise.all(writes.map(({ exam, row }) => ExamMark.findOneAndUpdate(
      { examId: exam._id, studentId: row.studentId },
      { $set: { offeringId: exam.offeringId, marks: row.absent ? null : (row.marks ?? null), absent: !!row.absent, enteredBy: req.authUser._id } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    )));
    if (req.body.submit) {
      const saved = await ExamMark.find({ examId: t({ $in: g.exams.map((e) => e._id) }) }).lean();
      const done = new Set(saved.filter((m) => m.absent || m.marks != null).map((m) => `${str(m.examId)}|${str(m.studentId)}`));
      const missing = roster.filter((r) => examOf.get(str(r.offeringId)) && !done.has(`${str(examOf.get(str(r.offeringId))._id)}|${str(r._id)}`));
      if (missing.length) return fail(res, 400, `Enter marks (or mark absent) for every student before submitting. Missing: ${missing.slice(0, 10).map((s) => s.name).join(', ')}${missing.length > 10 ? ' …' : ''}`, 'MARKS_INCOMPLETE');
      await Exam.updateMany({ _id: t({ $in: g.exams.map((e) => e._id) }), marksStatus: 'Draft' }, { $set: { marksStatus: 'Submitted', submittedAt: new Date(), submittedBy: req.authUser._id } });
    }
    res.json({ saved: writes.length, submitted: !!req.body.submit });
  } catch (err) { next(err); }
}

module.exports = {
  options, offerings, preview, create, list, detail, update, unmerge, mine,
  attendanceSheet, saveAttendance, attendanceReport, exams, marksSheet, saveMarks, accessTo,
};
