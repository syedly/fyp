/**
 * Role dashboards (UMS Phase 7). One read-only call per role, so each dashboard loads with a single request.
 * - /student: the student portal (profile, courses + teachers + online class links, timetable, attendance,
 *   exams, results, applications, calendar). Only the caller's own data.
 * - /teacher: the teacher's own offerings, today's classes, grading and marks to enter, upcoming exams.
 * - /admin: university-wide figures for the Super Admin (and report viewers), plus one widget per office
 *   permission the Sub Admin holds. Each widget is built only when the caller has that module's permission.
 * Teachers also set the online class link of their own offering here.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const ClassSection = require('../models/ClassSection');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const AcademicFaculty = require('../models/AcademicFaculty');
const Semester = require('../models/Semester');
const ClassSchedule = require('../models/ClassSchedule');
const MakeupSession = require('../models/MakeupSession');
const MergedClass = require('../models/MergedClass');
const { clock } = require('../constants/timetable');
const Exam = require('../models/Exam');
const SyllabusProgress = require('../models/SyllabusProgress');
const Assignment = require('../models/Assignment');
const Submission = require('../models/Submission');
const Application = require('../models/Application');
const AdmissionApplication = require('../models/AdmissionApplication');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { threshold, attendanceCounts, row } = require('../services/attendanceStats');
const classAtt = require('../services/classAttendance');
const { transcriptFor } = require('../services/results');
const { officeEvents, termItems } = require('../services/calendarFeed');
const { plansFor } = require('../services/classPlan');
const missed = require('../services/missedClasses');
const MissedClass = require('../models/MissedClass');
const scope = require('../services/adminScope');

const t = mongoose.trusted;
const OPEN_OFFERING = ['Planned', 'Active'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** Next events from the University Calendar for this person (the one calendar; see architecture/13). */
async function upcomingCalendar(user, limit = 6) {
  const today = new Date(new Date().toISOString().slice(0, 10));
  const until = new Date(today.getTime() + 400 * DAY_MS);
  const [events, terms] = await Promise.all([officeEvents(user, today, until), termItems(user, today, until)]);
  return [...events, ...terms.map((e) => ({ ...e, startDate: new Date(e.start), endDate: new Date(e.end) }))]
    .sort((a, b) => a.startDate - b.startDate).slice(0, limit)
    .map((e) => ({ title: e.title, type: e.type, startDate: e.startDate, endDate: e.endDate }));
}

const courseName = (o) => `${o.catalogCourseId?.code || ''} ${o.catalogCourseId?.title || ''}`.trim();
const sectionNames = (o) => [o.sectionId, ...(o.sectionIds || [])].filter((s) => s && s.name).map((s) => s.name)
  .filter((n, i, all) => all.indexOf(n) === i);

const OFFERING_POPULATE = [
  { path: 'catalogCourseId', select: 'code title creditHours' },
  { path: 'teacherId', select: 'name email' },
  { path: 'semesterId', select: 'name' },
  { path: 'sectionId', select: 'name' },
  { path: 'sectionIds', select: 'name' },
  { path: 'mergedClassId', select: 'mergedClassCode title label status lmsCourseId hostOfferingId courseOfferingIds teacherIds' },
];
/** Active merged class populated on an offering, else null. */
const mergeOf = (o) => (o?.mergedClassId?.status === 'Active' ? o.mergedClassId : null);
const combinedTag = (o) => { const m = mergeOf(o); return m ? { _id: m._id, code: m.mergedClassCode, title: m.title, label: m.label } : null; };

function examItem(e, offeringsById) {
  const o = offeringsById[String(e.offeringId)];
  return {
    _id: e._id, title: e.title, type: e.type, startsAt: e.startsAt, endsAt: e.endsAt, room: e.room,
    totalMarks: e.totalMarks, course: o ? courseName(o) : '', marksStatus: e.marksStatus,
  };
}

/* ───────── The 14 classes of each course ───────── */

/** Plans of a person's offerings (populated for the dashboard; the whole terms are read here). */
async function plansOf(offerings) {
  if (!offerings.length) return new Map();
  const terms = new Map((await Semester.find({ _id: t({ $in: [...new Set(offerings.map((o) => String(o.semesterId?._id)))] }) }).lean()).map((s) => [String(s._id), s]));
  return plansFor(offerings.filter((o) => terms.has(String(o.semesterId?._id))).map((o) => ({ ...o, semesterId: terms.get(String(o.semesterId._id)) })));
}

/** Classes of the last two weeks and the coming ones that are not held, each once (a merged class is one class). */
function cancelledOf(plans, offeringsById) {
  const from = new Date(Date.now() - 14 * DAY_MS).toISOString().slice(0, 10);
  const seen = new Set();
  const out = [];
  for (const [id, p] of plans) {
    const o = offeringsById[id];
    for (const c of p.classes) {
      if (!['Cancelled', 'Holiday'].includes(c.state) || c.date < from) continue;
      const key = String(c.missedId || `${id}|${c.number}`);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ _id: key, offeringId: id, code: o?.catalogCourseId?.code || '', course: o?.catalogCourseId?.title || '', number: c.number, date: c.date, time: p.slot?.time || '', kind: c.state, reason: c.reason || '', makeup: c.makeup, makeupClass: c.makeupClass });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/* ───────── Student ───────── */

/** The student's next classes with their dates: weekly classes that are held and makeup classes. */
function nextClasses(regular, makeups, plans, limit = 6) {
  const today = new Date().toISOString().slice(0, 10);
  const out = makeups.map((m) => ({ ...m }));
  for (const r of regular) {
    const coming = (plans.get(String(r.offeringId))?.classes || []).filter((c) => c.state === 'Scheduled' && c.date >= today);
    out.push(...coming.slice(0, limit).map((c) => ({ ...r, date: c.date, number: c.number })));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startMin - b.startMin).slice(0, limit);
}

async function student(req, res, next) {
  try {
    const sid = req.user.sub;
    const now = new Date();
    // Round 1: everything that only needs the student's id.
    // (Each sequential round trip to the database costs ~75 ms, so independent reads share a round.)
    const [me, enrollments, lmsCourses, submissions, transcript, apps, limit, policy, calendar] = await Promise.all([
      User.findById(sid).select('name email departmentId programId sectionId currentSemester registrationNo rollNumber batchId createdAt').populate('batchId', 'batchCode').lean(),
      CourseEnrollment.find({ studentId: sid, status: t({ $in: ['Enrolled', 'Completed'] }) }).select('offeringId status sectionId programId semesterId').lean(),
      Course.find({ enrolledStudents: sid }).select('title teacherId').populate('teacherId', 'name').lean(),
      Submission.find({ studentId: sid }).select('assignmentId').lean(),
      transcriptFor(sid),
      Application.find({ studentId: sid }).select('applicationNo type subject status updatedAt').sort({ updatedAt: -1 }).lean(),
      threshold(),
      classAtt.policy(),
      upcomingCalendar(req.authUser),
    ]);
    const current = enrollments.filter((e) => e.status === 'Enrolled');
    const sectionId = me.sectionId || current[0]?.sectionId || enrollments[0]?.sectionId || null;
    const programId = me.programId || current[0]?.programId || null;
    const courseIds = lmsCourses.map((c) => c._id);

    // Round 2: what depends on the enrollments and courses.
    const currentIds = current.map((e) => e.offeringId);
    const [offerings, section, program, department, counts, exams, assignments, official, makeups, entries, semesters] = await Promise.all([
      CourseOffering.find({ _id: t({ $in: enrollments.map((e) => e.offeringId) }) }).populate(OFFERING_POPULATE).lean(),
      sectionId ? ClassSection.findById(sectionId).select('name semesterId').populate('semesterId', 'name').lean() : null,
      programId ? DegreeProgram.findById(programId).select('name code departmentId').populate('departmentId', 'name code').lean() : null,
      me.departmentId ? Department.findById(me.departmentId).select('name code').lean() : null,
      attendanceCounts(courseIds),
      Exam.find({ offeringId: t({ $in: current.map((e) => e.offeringId) }), endsAt: t({ $gte: now }) }).sort({ startsAt: 1 }).limit(8).lean(),
      Assignment.find({ courseId: t({ $in: courseIds }), dueAt: t({ $gte: now }) }).select('title dueAt courseId').sort({ dueAt: 1 }).limit(20).lean(),
      hostsFor(currentIds).then((hosts) => ClassSchedule.find({ offeringId: t({ $in: [...currentIds, ...hosts] }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber building').lean()),
      missed.groupIds(currentIds).then((ids) => MakeupSession.find({ offeringId: t({ $in: ids }), status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber building').lean()),
      // Official attendance of the current offerings (registers, MAKEUP classes, code check-ins; spec v2 Phase 10).
      classAtt.entriesFor(currentIds, { studentIds: [sid] }),
      Semester.find({ _id: t({ $in: [...new Set(current.map((e) => String(e.semesterId)))] }) }).select('name startDate endDate').sort({ startDate: 1 }).lean(),
    ]);
    // The department comes from the account, else from the program (populated above).
    const dept = department || (program?.departmentId?.name ? program.departmentId : null);
    const offeringsById = Object.fromEntries(offerings.map((o) => [String(o._id), o]));
    // A merged class's shared slot sits on its host offering; show it as the student's own course.
    for (const o of offerings) {
      const m = mergeOf(o);
      for (const id of m ? [m.hostOfferingId, ...m.courseOfferingIds] : []) if (!offeringsById[String(id)]) offeringsById[String(id)] = o;
    }
    const plans = await plansOf(current.map((e) => offeringsById[String(e.offeringId)]).filter(Boolean));
    // While a class is merged, its lectures, materials, assignments and quizzes are in the combined course.
    const courseOf = (o) => mergeOf(o)?.lmsCourseId || o.lmsCourseId || null;

    // The weekly slot of each course (the student's own offering id, also when the slot sits on a merged host).
    const slotItem = (s) => {
      const o = offeringsById[String(s.offeringId)];
      return {
        _id: s._id, offeringId: o?._id || s.offeringId, day: s.day, startMin: s.startMin, endMin: s.endMin, time: `${clock(s.startMin)}–${clock(s.endMin)}`,
        room: s.roomId?.roomNumber || '', building: s.roomId?.building || '', title: o?.catalogCourseId?.code || '', course: o?.catalogCourseId?.title || '', teacher: o?.teacherId?.name || '',
      };
    };
    const regular = official.map((s) => ({ ...slotItem(s), kind: 'regular', semesterId: s.semesterId }));
    const makeupItems = makeups.filter((m) => m.status === 'Scheduled' && m.date >= new Date(now.toISOString().slice(0, 10)) && m.date - now < 7 * DAY_MS)
      .map((m) => ({ ...slotItem({ ...m, day: m.date.getUTCDay() }), kind: 'makeup', date: m.date.toISOString().slice(0, 10), title: 'MAKEUP CLASS' }));
    const slotOf = new Map(regular.map((s) => [String(s.offeringId), s]));

    // Courses: academic offerings first, then any LMS course the student joined directly.
    const lmsOfOffering = new Set(offerings.flatMap((o) => [String(o.lmsCourseId || ''), String(mergeOf(o)?.lmsCourseId || '')]));
    const courses = current.map((e) => offeringsById[String(e.offeringId)]).filter(Boolean).map((o) => ({
      offeringId: o._id, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || '', creditHours: o.catalogCourseId?.creditHours ?? null,
      teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name } : null, courseId: courseOf(o), combined: combinedTag(o),
      onlineClassUrl: o.onlineClassUrl || '', scheduleNote: o.scheduleNote || '', semester: o.semesterId?.name || '', sections: sectionNames(o), slot: slotOf.get(String(o._id)) || null,
      progress: plans.get(String(o._id))?.summary || null,
    }));
    lmsCourses.filter((c) => !lmsOfOffering.has(String(c._id))).forEach((c) => courses.push({
      offeringId: null, code: '', title: c.title, creditHours: null, teacher: c.teacherId ? { _id: c.teacherId._id, name: c.teacherId.name } : null,
      courseId: c._id, onlineClassUrl: '', scheduleNote: '', semester: '', sections: [],
    }));

    const titleOf = Object.fromEntries(lmsCourses.map((c) => [String(c._id), c.title]));
    // Official attendance per current offering, then any LMS course the student joined directly (code check-ins only).
    const perOffering = classAtt.summarize(entries, (e) => e.offeringId);
    const attendance = current.map((e) => offeringsById[String(e.offeringId)]).filter(Boolean).map((o) => {
      const c = perOffering.get(String(o._id)) || classAtt.emptyCounts();
      return { courseId: courseOf(o), offeringId: o._id, code: o.catalogCourseId?.code || '', title: o.catalogCourseId?.title || 'Course', ...classAtt.withPercent(c, policy), makeupHeld: entries.filter((x) => x.kind === 'makeup' && x.offeringId === String(o._id)).length };
    });
    lmsCourses.filter((c) => !lmsOfOffering.has(String(c._id))).forEach((c) => attendance.push({ courseId: c._id, title: c.title, ...row(counts[String(c._id)], sid, limit) }));
    const overallCounts = entries.reduce((c, e) => classAtt.addStatus(c, e.status), classAtt.emptyCounts());
    const lmsOnly = attendance.filter((a) => !a.offeringId);
    const ratio = classAtt.ratioOf(overallCounts, policy);
    const held = ratio.den + lmsOnly.reduce((n, a) => n + a.held, 0);
    const attended = ratio.num + lmsOnly.reduce((n, a) => n + a.attended, 0);
    const submitted = new Set(submissions.map((s) => String(s.assignmentId)));
    const openApps = apps.filter((a) => ['Submitted', 'InReview'].includes(a.status));

    res.json({
      profile: {
        name: me.name, email: me.email, joined: me.createdAt, registrationNo: me.rollNumber || me.registrationNo || '', rollNumber: me.rollNumber || me.registrationNo || '', batch: me.batchId?.batchCode || '', currentSemester: me.currentSemester || null,
        program: program ? `${program.code ? `${program.code} · ` : ''}${program.name}` : '',
        department: dept?.name || '', section: section?.name || '', semester: section?.semesterId?.name || offerings[0]?.semesterId?.name || '',
      },
      courses,
      timetable: [...regular, ...makeupItems].sort((a, b) => a.day - b.day || a.startMin - b.startMin),
      // How many of the enrolled courses already have a published class time and room.
      timetableStatus: { courses: current.length, scheduled: slotOf.size },
      nextClasses: nextClasses(regular, makeupItems, plans),
      cancelledClasses: cancelledOf(plans, offeringsById),
      terms: semesters.map((s) => ({ _id: s._id, name: s.name, startDate: s.startDate, endDate: s.endDate })),
      attendance: { threshold: limit, policy, overall: held ? Math.round((attended / held) * 1000) / 10 : null, counts: overallCounts, courses: attendance, short: attendance.filter((a) => a.short).length },
      exams: exams.map((e) => examItem(e, offeringsById)),
      assignmentsDue: assignments.filter((a) => !submitted.has(String(a._id))).slice(0, 6)
        .map((a) => ({ _id: a._id, title: a.title, dueAt: a.dueAt, courseId: a.courseId, course: titleOf[String(a.courseId)] || '' })),
      results: {
        cgpa: transcript?.cgpa ?? null,
        creditsEarned: transcript?.semesters?.reduce((n, s) => n + (s.creditsEarned || 0), 0) ?? 0,
        semesters: (transcript?.semesters || []).map((s) => ({ name: s.name, gpa: s.gpa, cgpaToDate: s.cgpaToDate })),
      },
      applications: { open: openApps.length, total: apps.length, recent: apps.slice(0, 3) },
      calendar,
    });
  } catch (err) { next(err); }
}

/**
 * One of the student's own courses, with everything about it on one page: the catalog details, teacher, section,
 * weekly classes and rooms, attendance, syllabus progress, exams and makeup classes. Only offerings the student is
 * enrolled in (404 otherwise, so other students' courses cannot be probed).
 */
async function studentCourse(req, res, next) {
  try {
    const sid = req.user.sub;
    const enrollment = await CourseEnrollment.findOne({ studentId: sid, offeringId: req.params.offeringId, status: t({ $in: ['Enrolled', 'Completed'] }) }).lean();
    if (!enrollment) return res.status(404).json({ error: 'Course not found', code: 'NOT_FOUND' });
    const o = await CourseOffering.findById(enrollment.offeringId).populate([
      ...OFFERING_POPULATE.filter((p) => p.path !== 'catalogCourseId'),
      { path: 'catalogCourseId', select: 'code title creditHours theoryCreditHours labCreditHours description courseType category objectives learningOutcomes recommendedBooks referenceMaterials assessmentCriteria prerequisites syllabus', populate: { path: 'prerequisites', select: 'code title' } },
    ]).lean();
    if (!o) return res.status(404).json({ error: 'Course not found', code: 'NOT_FOUND' });

    const ids = [o._id, ...(await hostsFor([o._id]))];
    const now = new Date();
    const [slots, makeups, exams, progress, entries, policy] = await Promise.all([
      ClassSchedule.find({ offeringId: t({ $in: ids }), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber building').sort({ day: 1, startMin: 1 }).lean(),
      missed.groupIds([o._id]).then((g) => MakeupSession.find({ offeringId: t({ $in: g }), status: t({ $ne: 'Cancelled' }) }).populate('roomId', 'roomNumber').sort({ date: 1 }).lean()),
      Exam.find({ offeringId: o._id }).sort({ startsAt: 1 }).lean(),
      SyllabusProgress.find({ offeringId: o._id }).select('topicId status').lean(),
      classAtt.entriesFor([o._id], { studentIds: [sid] }),
      classAtt.policy(),
    ]);
    const counts = classAtt.summarize(entries, (e) => e.offeringId).get(String(o._id)) || classAtt.emptyCounts();
    const cat = o.catalogCourseId || {};
    const statusOf = new Map(progress.map((p) => [String(p.topicId), p.status]));
    const m = mergeOf(o);

    res.json({
      course: {
        offeringId: o._id, offeringCode: o.offeringId, code: cat.code || '', title: cat.title || '', creditHours: cat.creditHours ?? null,
        theoryCreditHours: cat.theoryCreditHours ?? null, labCreditHours: cat.labCreditHours ?? null, courseType: cat.courseType || '',
        description: cat.description || '', objectives: cat.objectives || '', learningOutcomes: cat.learningOutcomes || [],
        recommendedBooks: cat.recommendedBooks || '', referenceMaterials: cat.referenceMaterials || '', assessmentCriteria: cat.assessmentCriteria || '',
        prerequisites: (cat.prerequisites || []).map((p) => `${p.code} ${p.title}`.trim()),
        teacher: o.teacherId ? { _id: o.teacherId._id, name: o.teacherId.name, email: o.teacherId.email } : null,
        session: o.semesterId?.name || '', sections: sectionNames(o), status: o.status, teachingType: o.teachingType || '',
        courseId: m?.lmsCourseId || o.lmsCourseId || null, combined: combinedTag(o),
        onlineClassUrl: o.onlineClassUrl || '', scheduleNote: o.scheduleNote || '', enrollmentStatus: enrollment.status,
      },
      schedule: slots.map((s) => ({ _id: s._id, day: s.day, time: `${clock(s.startMin)}–${clock(s.endMin)}`, room: s.roomId?.roomNumber || '', building: s.roomId?.building || '' })),
      makeups: makeups.map((x) => ({ _id: x._id, date: x.date, time: `${clock(x.startMin)}–${clock(x.endMin)}`, room: x.roomId?.roomNumber || '', status: x.status })),
      attendance: { ...classAtt.withPercent(counts, policy) },
      syllabus: (cat.syllabus?.chapters || []).map((ch) => ({
        title: ch.title,
        topics: (ch.topics || []).map((tp) => ({ title: tp.title, week: tp.week ?? null, status: statusOf.get(String(tp._id)) || 'Not Started' })),
      })),
      exams: exams.map((e) => ({ _id: e._id, title: e.title, type: e.type, startsAt: e.startsAt, endsAt: e.endsAt, room: e.room, totalMarks: e.totalMarks, upcoming: e.endsAt >= now })),
    });
  } catch (err) { next(err); }
}

/* ───────── Teacher ───────── */

/** Host offerings of the active merged classes these offerings belong to (their shared timetable slot). */
async function hostsFor(offeringIds) {
  if (!offeringIds.length) return [];
  return MergedClass.find({ courseOfferingIds: t({ $in: offeringIds }), status: 'Active' }).distinct('hostOfferingId');
}

/** The teacher's active merged classes as dashboard cards (`owner` is set by the caller from its own offerings). */
async function combinedForTeacher(me) {
  const classes = await MergedClass.find({ teacherIds: me, status: 'Active' }).lean();
  if (!classes.length) return [];
  const ids = classes.flatMap((m) => m.courseOfferingIds);
  const [members, counts, teachers] = await Promise.all([
    CourseOffering.find({ _id: t({ $in: ids }) }).populate(OFFERING_POPULATE).populate('programId', 'code').lean(),
    CourseEnrollment.find({ offeringId: t({ $in: ids }), status: 'Enrolled' }).select('offeringId studentId').lean(),
    User.find({ _id: t({ $in: classes.flatMap((m) => m.teacherIds) }) }).select('name').lean(),
  ]);
  const byId = new Map(members.map((o) => [String(o._id), o]));
  const nameOf = new Map(teachers.map((u) => [String(u._id), u.name]));
  return classes.map((m) => {
    const os = m.courseOfferingIds.map((id) => byId.get(String(id))).filter(Boolean);
    const students = new Set(counts.filter((e) => m.courseOfferingIds.some((id) => String(id) === String(e.offeringId))).map((e) => String(e.studentId)));
    const first = os[0] || {};
    return {
      _id: m._id, code: m.mergedClassCode, title: m.title, label: m.label, course: courseName(first), creditHours: first.catalogCourseId?.creditHours ?? null,
      semester: first.semesterId?.name || '', teachers: m.teacherIds.map((id) => nameOf.get(String(id))).filter(Boolean),
      programs: [...new Set(os.map((o) => o.programId?.code).filter(Boolean))],
      groups: os.map((o) => ({ offeringId: o._id, program: o.programId?.code || '', sections: sectionNames(o), students: counts.filter((e) => String(e.offeringId) === String(o._id)).length })),
      students: students.size, courseId: m.lmsCourseId, hostOfferingId: m.hostOfferingId,
    };
  });
}

/** Today's official classes of these offerings: regular ones (when today is a teaching day of their semester) + makeup sessions. */
async function officialToday(offeringIds, offeringsById, now) {
  const { noClass, todayUTC } = require('../services/timetable');
  const today = todayUTC();
  const [regular, makeups, off] = await Promise.all([
    ClassSchedule.find({ offeringId: t({ $in: offeringIds }), day: today.getUTCDay(), ...ClassSchedule.visible() }).populate('roomId', 'roomNumber').populate('semesterId').lean(),
    MakeupSession.find({ offeringId: t({ $in: await missed.groupIds(offeringIds) }), status: 'Scheduled', date: today }).populate('roomId', 'roomNumber').lean(),
    missed.offOn(today),
  ]);
  const name = (id) => courseName(offeringsById[String(id)] || {});
  return [
    ...regular.filter((s) => !noClass(s.semesterId, today) && !off.has(String(s.offeringId))).map((s) => ({ _id: s._id, kind: 'regular', startMin: s.startMin, time: `${clock(s.startMin)}–${clock(s.endMin)}`, room: s.roomId?.roomNumber || '', title: name(s.offeringId), course: name(s.offeringId) })),
    ...makeups.map((m) => ({ _id: m._id, kind: 'makeup', startMin: m.startMin, time: `${clock(m.startMin)}–${clock(m.endMin)}`, room: m.roomId?.roomNumber || '', title: `MAKEUP CLASS · ${name(m.offeringId)}`, course: name(m.offeringId) })),
  ].sort((a, b) => a.startMin - b.startMin);
}

async function teacher(req, res, next) {
  try {
    const me = req.user.sub;
    const now = new Date();
    // Round 1 (each sequential round trip to the database costs ~75 ms): the teacher's offerings, merged classes,
    // LMS courses and calendar, all independent of each other.
    const [offerings, combinedRaw, courses, calendar] = await Promise.all([
      CourseOffering.find({ teacherId: me, status: t({ $in: OPEN_OFFERING }) }).populate(OFFERING_POPULATE).lean(),
      combinedForTeacher(me),
      Course.find({ teacherId: me }).select('title enrolledStudents').lean(),
      upcomingCalendar(req.authUser),
    ]);
    const offeringIds = offerings.map((o) => o._id);
    const combined = combinedRaw.map((c) => ({ ...c, owner: offerings.some((o) => String(o._id) === String(c.hostOfferingId)) }));
    const offeringsById = Object.fromEntries(offerings.map((o) => [String(o._id), o]));
    const courseIds = courses.map((c) => c._id);
    for (const o of offerings) {
      const m = mergeOf(o);
      for (const id of m ? [m.hostOfferingId, ...m.courseOfferingIds] : []) if (!offeringsById[String(id)]) offeringsById[String(id)] = o;
    }
    const todayIds = [...offeringIds, ...combined.map((c) => c.hostOfferingId)];

    // Round 2: everything that needs those ids.
    const [enrolCounts, upcoming, heldDraft, pendingRows, todayList, plans] = await Promise.all([
      CourseEnrollment.aggregate([
        { $match: { offeringId: { $in: offeringIds }, status: 'Enrolled' } },
        { $group: { _id: '$offeringId', n: { $sum: 1 } } },
      ]),
      Exam.find({ offeringId: t({ $in: offeringIds }), startsAt: t({ $gte: now }) }).sort({ startsAt: 1 }).limit(8).lean(),
      Exam.find({ offeringId: t({ $in: offeringIds }), endsAt: t({ $lt: now }), marksStatus: 'Draft' }).sort({ startsAt: 1 }).lean(),
      Submission.aggregate([
        { $match: { courseId: { $in: courseIds }, status: 'Submitted' } },
        { $group: { _id: '$assignmentId', pending: { $sum: 1 }, courseId: { $first: '$courseId' } } },
        // The assignment title comes along (no extra round trip).
        { $lookup: { from: Assignment.collection.name, localField: '_id', foreignField: '_id', as: 'a', pipeline: [{ $project: { title: 1 } }] } },
      ]),
      officialToday(todayIds, offeringsById, now),
      plansOf(offerings),
    ]);
    const cancelledClasses = cancelledOf(plans, offeringsById);
    const nOf = Object.fromEntries(enrolCounts.map((r) => [String(r._id), r.n]));
    const titleOf = Object.fromEntries(courses.map((c) => [String(c._id), c.title]));
    const assignments = pendingRows.map((r) => ({ _id: r._id, title: r.a?.[0]?.title }));
    const aTitle = Object.fromEntries(assignments.map((a) => [String(a._id), a.title]));

    res.json({
      stats: {
        offerings: offerings.length,
        students: new Set(courses.flatMap((c) => c.enrolledStudents.map(String))).size,
        todayClasses: todayList.length,
        pendingGrading: pendingRows.reduce((n, r) => n + r.pending, 0),
        marksToEnter: heldDraft.length,
        upcomingExams: upcoming.length,
        makeupsRequired: cancelledClasses.filter((c) => c.makeup === 'Makeup Required').length,
      },
      cancelledClasses,
      offerings: offerings.map((o) => ({
        _id: o._id, offeringId: o.offeringId, course: courseName(o), creditHours: o.catalogCourseId?.creditHours ?? null,
        semester: o.semesterId?.name || '', sections: sectionNames(o), students: nOf[String(o._id)] || 0, status: o.status,
        courseId: o.lmsCourseId || null, onlineClassUrl: o.onlineClassUrl || '', scheduleNote: o.scheduleNote || '',
        combined: combinedTag(o), progress: plans.get(String(o._id))?.summary || null,
      })),
      // One card per merged class (its member offerings are listed inside it, not as separate cards).
      combined,
      today: todayList,
      grading: pendingRows.map((r) => ({ assignmentId: r._id, title: aTitle[String(r._id)] || 'Assignment', courseId: r.courseId, course: titleOf[String(r.courseId)] || '', pending: r.pending }))
        .sort((a, b) => b.pending - a.pending).slice(0, 6),
      marksToEnter: heldDraft.map((e) => examItem(e, offeringsById)),
      exams: upcoming.map((e) => examItem(e, offeringsById)),
      calendar,
    });
  } catch (err) { next(err); }
}

async function setOnlineClass(req, res, next) {
  try {
    const offering = await CourseOffering.findById(req.params.id).select('teacherId onlineClassUrl');
    if (!offering) return res.status(404).json({ error: 'Offering not found', code: 'NOT_FOUND' });
    if (String(offering.teacherId) !== String(req.user.sub)) {
      return res.status(403).json({ error: 'You can only change your own classes', code: 'NOT_YOUR_OFFERING' });
    }
    offering.onlineClassUrl = (req.body.url || '').trim();
    await offering.save();
    res.json({ onlineClassUrl: offering.onlineClassUrl });
  } catch (err) { next(err); }
}

/* ───────── Admin ───────── */

const sumBy = (rows) => Object.fromEntries(rows.map((r) => [r._id, r.n]));
const countBy = (Model, field, match = {}) => Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]).then(sumBy);

const WIDGETS = [
  {
    key: 'department', title: (user) => (user.adminType === 'FacultyDean' ? 'My faculty' : 'My department'), link: '/admin/reports', perms: ['dept.dashboard.view'],
    // Coordinators and Deans only: their own department or faculty.
    async build(user) {
      if (!scope.isScoped(user) || !scope.scopeDepts(user).length) return null;
      const [studentsOf, teacherIds, area, programs] = await Promise.all([
        scope.studentFilter(user), scope.teacherIdsOf(user), scope.offeringFilter(user), DegreeProgram.countDocuments(scope.deptFilter(user)),
      ]);
      const [students, teachers, offerings] = await Promise.all([
        User.countDocuments({ role: 'Student', status: 'Active', ...studentsOf }),
        User.countDocuments({ role: 'Teacher', status: 'Active', _id: t({ $in: teacherIds }) }),
        CourseOffering.countDocuments({ status: t({ $in: OPEN_OFFERING }), $and: [area] }),
      ]);
      return [['Students', students], ['Teachers', teachers], ['Programs', programs], ['Open offerings', offerings]];
    },
  },
  {
    key: 'makeup', title: 'Makeup classes', link: '/admin/makeup?view=missed', perms: ['admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', 'dept.makeup.review'],
    async build(user) {
      const [terms, ids] = await Promise.all([Semester.find({ status: t({ $in: ['Upcoming', 'Active'] }) }).distinct('_id'), scope.offeringIdsOf(user)]);
      const by = await countBy(MissedClass, 'status', { semesterId: { $in: terms }, ...(ids ? { offeringId: { $in: ids.map((x) => new mongoose.Types.ObjectId(x)) } } : {}) });
      return [['Makeup required', by['Makeup Required'] || 0], ['Makeup scheduled', by['Makeup Scheduled'] || 0], ['Makeup completed', by['Makeup Completed'] || 0]];
    },
  },
  {
    key: 'admissions', title: 'Admissions', link: '/admin/admissions', perms: ['admission.applications.view', 'admission.applications.review'],
    async build() {
      const by = await countBy(AdmissionApplication, 'status');
      return [
        ['New applications', by.Submitted || 0], ['Under review', by.UnderReview || 0],
        ['Approved, visit due', by.Accepted || 0], ['Admitted', by.Approved || 0], ['Rejected', by.Rejected || 0],
      ];
    },
  },
  {
    key: 'exams', title: 'Examinations', link: '/admin/exams', perms: ['exam.schedule.view', 'exam.schedule.manage', 'exam.marks.view', 'exam.marks.review', 'exam.results.publish'],
    async build() {
      const now = new Date();
      const [upcoming, by, awaitingEntry] = await Promise.all([
        Exam.countDocuments({ startsAt: t({ $gte: now, $lte: new Date(now.getTime() + 14 * DAY_MS) }) }),
        countBy(Exam, 'marksStatus'),
        Exam.countDocuments({ endsAt: t({ $lt: now }), marksStatus: 'Draft' }),
      ]);
      return [
        ['Exams in next 14 days', upcoming], ['Marks awaiting teachers', awaitingEntry],
        ['Marks to review', by.Submitted || 0], ['Published', by.Published || 0],
      ];
    },
  },
  {
    key: 'applications', title: 'Student applications', link: '/admin/applications', perms: ['student_affairs.applications.view', 'student_affairs.applications.review', 'student_affairs.complaints.manage', 'student_affairs.certificates.issue'],
    async build() {
      const [by, complaints] = await Promise.all([
        countBy(Application, 'status'),
        Application.countDocuments({ type: 'Complaint', status: t({ $in: ['Submitted', 'InReview'] }) }),
      ]);
      return [['New', by.Submitted || 0], ['In review', by.InReview || 0], ['Open complaints', complaints], ['Approved', by.Approved || 0]];
    },
  },
  {
    key: 'coordination', title: 'Classes & allocation', link: '/admin/offerings', perms: ['admin.offerings.view', 'admin.sections.view', 'admin.allocation.view'],
    async build(user) {
      const [area, programs] = await Promise.all([scope.offeringFilter(user), scope.programIdsOf(user)]);
      const mine = area ? { $and: [area] } : {};
      const [offerings, unassigned, sections, enrolled] = await Promise.all([
        CourseOffering.countDocuments({ status: t({ $in: OPEN_OFFERING }), ...mine }),
        CourseOffering.countDocuments({ status: t({ $in: OPEN_OFFERING }), teacherId: null, ...mine }),
        ClassSection.countDocuments({ status: 'Active', ...(programs ? { programId: t({ $in: programs }) } : {}) }),
        CourseEnrollment.countDocuments({ status: 'Enrolled', ...(programs ? { programId: t({ $in: programs }) } : {}) }),
      ]);
      return [['Open offerings', offerings], ['Without a teacher', unassigned], ['Active sections', sections], ['Enrollments', enrolled]];
    },
  },
];

/** Active students per department: the student's own department, else the department of a program they are enrolled in. */
async function studentDepartments() {
  const [students, enrolled, programs] = await Promise.all([
    User.find({ role: 'Student', status: 'Active' }).select('departmentId programId').lean(),
    CourseEnrollment.aggregate([{ $match: { status: 'Enrolled' } }, { $group: { _id: '$studentId', programId: { $first: '$programId' } } }]),
    DegreeProgram.find().select('departmentId').lean(),
  ]);
  const deptOfProgram = Object.fromEntries(programs.map((p) => [String(p._id), String(p.departmentId)]));
  const programOf = Object.fromEntries(enrolled.map((e) => [String(e._id), e.programId && String(e.programId)]));
  const out = {};
  for (const s of students) {
    const dep = s.departmentId ? String(s.departmentId) : deptOfProgram[String(s.programId || programOf[String(s._id)] || '')];
    if (dep) out[dep] = (out[dep] || 0) + 1;
  }
  return out;
}

/** University figures; for a Dean or Coordinator the same figures of their own area. */
async function universityStats(user) {
  const since30d = new Date(Date.now() - 30 * DAY_MS);
  const [studentsOf, teacherIds, faculties_, area, programIds] = await Promise.all([
    scope.studentFilter(user), scope.teacherIdsOf(user), scope.facultyIdsOf(user), scope.offeringFilter(user), scope.programIdsOf(user),
  ]);
  const [students, newStudents, teachers, faculties, departments, programs, catalog, offerings, enrollments, activeSemester, studentsByDept] = await Promise.all([
    User.countDocuments({ role: 'Student', status: 'Active', ...studentsOf }),
    User.countDocuments({ role: 'Student', createdAt: t({ $gte: since30d }), ...studentsOf }),
    User.countDocuments({ role: 'Teacher', status: 'Active', ...(teacherIds ? { _id: t({ $in: teacherIds }) } : {}) }),
    AcademicFaculty.countDocuments({ status: 'Active', ...(faculties_ ? { _id: t({ $in: faculties_ }) } : {}) }),
    Department.find({ status: 'Active', ...scope.deptFilter(user, '_id') }).select('name code').lean(),
    DegreeProgram.countDocuments({ status: 'Active', ...scope.deptFilter(user) }),
    CatalogCourse.countDocuments({ status: 'Active', ...scope.deptFilter(user) }),
    CourseOffering.countDocuments({ status: t({ $in: OPEN_OFFERING }), ...(area ? { $and: [area] } : {}) }),
    CourseEnrollment.countDocuments({ status: 'Enrolled', ...(programIds ? { programId: t({ $in: programIds }) } : {}) }),
    Semester.findOne({ status: 'Active' }).select('name startDate endDate').sort({ startDate: -1 }).lean(),
    studentDepartments(),
  ]);
  const perDept = studentsByDept;
  return {
    students, newStudents, teachers, faculties, departments: departments.length, programs, catalog, offerings, enrollments,
    activeSemester,
    byDepartment: departments.map((d) => ({ name: d.name, code: d.code, students: perDept[String(d._id)] || 0 }))
      .sort((a, b) => b.students - a.students),
  };
}

async function admin(req, res, next) {
  try {
    const user = req.authUser;
    const showUniversity = isSuperAdmin(user) || hasPermission(user, 'admin.reports.view', ...(scope.isScoped(user) ? ['dept.dashboard.view'] : []));
    const widgets = [];
    for (const w of WIDGETS) {
      if (!hasPermission(user, ...w.perms)) continue;
      const items = await w.build(user);
      if (items) widgets.push({ key: w.key, title: typeof w.title === 'function' ? w.title(user) : w.title, link: w.link, items: items.map(([label, value]) => ({ label, value })) });
    }
    res.json({
      university: showUniversity ? await universityStats(user) : null,
      widgets,
      calendar: await upcomingCalendar(user),
    });
  } catch (err) { next(err); }
}

module.exports = { student, studentCourse, teacher, admin, setOnlineClass };
