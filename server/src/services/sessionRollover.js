/**
 * End of a session: every student moves on by themselves.
 *
 * When a Fall/Spring session ends (its end date has passed, or the office ends it early), each active student whose
 * class section belongs to it goes up one program semester in the next session: Fall 2027 semester 1 →
 * Spring 2028 semester 2, Spring → Fall of the same year. They are placed in a section of that
 * semester (opened if needed) and enrolled in its curriculum courses. Their finished courses are kept as Completed.
 * Students already in their program's last semester stay put and are listed for graduation.
 *
 * The next session is created (with the usual dates) if the office has not added it yet. A session rolls over once.
 * The server checks every hour (startScheduler); the office can also run it from Academics → Sessions.
 */
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const User = require('../models/User');
const autoEnroll = require('./autoEnroll');
const { logRecord, snapshotOf } = require('./studentRecords');
const { notify } = require('./notify');

const t = mongoose.trusted;
const terms = require('./academicTerms');
const HOUR = 60 * 60 * 1000;

/** The calendar year a term starts in (older sessions only have the academic-year start). */
const yearOf = (session) => session.year || terms.yearFromAcademic(session.season, session.startYear);

/** The session after this one: Fall 2027 → Spring 2028 → Fall 2028. */
function nextSeason(session) {
  return terms.nextOf({ season: session.season, year: yearOf(session) });
}

/** The next session and its term, created with the usual dates when missing. */
async function ensureNextSession(session) {
  const next = nextSeason(session);
  const { sessionId, name, startYear } = terms.identity(next.season, next.year);
  let item = await AcademicSession.findOne({ sessionId });
  let created = false;
  if (!item) {
    const dates = await terms.datesFor(next.season, next.year);
    // Never start before the old session ends.
    if (dates.startDate <= session.endDate) dates.startDate = new Date(session.endDate.getTime() + 24 * HOUR);
    if (dates.endDate <= dates.startDate) dates.endDate = new Date(dates.startDate.getTime() + 150 * 24 * HOUR);
    item = await AcademicSession.create({ sessionId, name, season: next.season, year: next.year, startYear, ...dates, status: 'Upcoming', generated: true });
    created = true;
  }
  let term = await Semester.findOne({ sessionId: item._id }).sort({ startDate: 1 });
  if (!term) {
    const old = await Semester.findOne({ sessionId: session._id }).lean();
    term = await Semester.create({
      semesterId: await Semester.exists({ semesterId: sessionId }) ? `${sessionId}-${Date.now() % 10000}` : sessionId,
      name, sessionId: item._id, semesterNumber: 1, startDate: item.startDate, endDate: item.endDate, status: item.status,
      totalWeeks: old?.totalWeeks || 14, midtermEndWeek: old?.midtermEndWeek || 7,
    });
  }
  return { session: item, term, created };
}

/** Who would move, before anything changes (for the confirm box). */
async function previewRollover(sessionDoc) {
  const termRows = await Semester.find({ sessionId: sessionDoc._id }).select('_id').lean();
  const sections = await ClassSection.find({ semesterId: t({ $in: termRows.map((x) => x._id) }) }).select('_id').lean();
  const students = await User.find({ role: 'Student', status: 'Active', academicStatus: t({ $in: [null, 'Active'] }), sectionId: t({ $in: sections.map((s) => s._id) }) })
    .select('currentSemester programId').populate('programId', 'totalSemesters').lean();
  const finalYear = students.filter((s) => (s.currentSemester || 1) >= (s.programId?.totalSemesters || 8)).length;
  const next = nextSeason(sessionDoc);
  return { students: students.length, promote: students.length - finalYear, finalSemester: finalYear, next: terms.identity(next.season, next.year) };
}

/**
 * Rolls one session over. Returns a summary. Safe to call twice: the second call does nothing (rolledOverAt).
 * io: the socket server for notifications (optional); by: the admin who ran it (null = the scheduler).
 */
async function rolloverSession(sessionId, { io = null, by = null } = {}) {
  const session = await AcademicSession.findOneAndUpdate(
    { _id: sessionId, season: t({ $in: ['Fall', 'Spring'] }), rolledOverAt: null },
    { $set: { rolledOverAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!session) return { skipped: true, reason: 'Already ended, or not a Fall/Spring session' };
  try {
    const { session: nextSession, term: nextTerm, created } = await ensureNextSession(session);
    const termRows = await Semester.find({ sessionId: session._id }).select('_id').lean();
    const termIds = termRows.map((x) => x._id);
    const sections = await ClassSection.find({ semesterId: t({ $in: termIds }) }).select('_id').lean();
    const students = await User.find({ role: 'Student', status: 'Active', academicStatus: t({ $in: [null, 'Active'] }), sectionId: t({ $in: sections.map((s) => s._id) }) })
      .populate('programId', 'code name totalSemesters');

    // The finished session's courses are kept as completed (history, results), never dropped.
    const offeringIds = await CourseOffering.find({ semesterId: t({ $in: termIds }) }).distinct('_id');
    await CourseEnrollment.updateMany({ offeringId: t({ $in: offeringIds }), status: 'Enrolled' }, { $set: { status: 'Completed' } });
    await CourseOffering.updateMany({ _id: t({ $in: offeringIds }), status: t({ $in: ['Planned', 'Active'] }) }, { $set: { status: 'Completed' } });

    // The new session becomes the running one, so placement and the dashboards use it.
    await AcademicSession.updateOne({ _id: session._id }, { $set: { status: 'Completed', rolledOverTo: nextSession._id } });
    await Semester.updateMany({ sessionId: session._id }, { $set: { status: 'Completed' } });
    await AcademicSession.updateOne({ _id: nextSession._id }, { $set: { status: 'Active' } });
    await Semester.updateOne({ _id: nextTerm._id }, { $set: { status: 'Active' } });
    const term = (await Semester.findById(nextTerm._id).lean());

    const promoted = []; const finalSemester = []; const problems = [];
    for (const s of students) {
      const total = s.programId?.totalSemesters || 8;
      const sem = s.currentSemester || 1;
      if (!s.programId) { problems.push({ name: s.name, reason: 'No degree program' }); continue; }
      if (sem >= total) { finalSemester.push({ _id: s._id, name: s.name }); continue; }
      const placed = await autoEnroll.placeStudent(s.programId._id, sem + 1, { ignoreStudentId: s._id, terms: [term] });
      if (placed.error) { problems.push({ name: s.name, reason: placed.error }); continue; }
      const before = snapshotOf({ ...s.toObject(), programId: s.programId._id });
      const updated = await User.findOneAndUpdate(
        { _id: s._id, currentSemester: s.currentSemester ?? null },
        { $set: { currentSemester: sem + 1, sectionId: placed.section._id } },
        { returnDocument: 'after' },
      );
      if (!updated) { problems.push({ name: s.name, reason: 'Changed by someone else just now' }); continue; }
      await autoEnroll.offerSectionCurriculum(placed.section._id);
      const sync = await autoEnroll.syncStudent(s._id, by);
      await logRecord(s._id, 'Promoted', {
        from: before, to: snapshotOf(updated), source: 'Session ended', by,
        remarks: `${session.name} ended → ${nextSession.name}, semester ${sem + 1}, section ${placed.section.name}; ${sync.courses} course(s)`,
      });
      promoted.push({ _id: s._id, name: s.name, semester: sem + 1, section: placed.section.name });
      if (io) notify(io, [s._id], { type: 'academic', title: `Welcome to semester ${sem + 1}`, body: `${session.name} has ended. You are now in semester ${sem + 1} (${placed.section.name}) for ${nextSession.name}; your new courses are in My Courses.`, link: '/student/courses' });
    }

    const summary = {
      session: session.name, next: nextSession.name, nextCreated: created,
      promoted: promoted.length, finalSemester: finalSemester.length, problems, completedCourses: offeringIds.length,
    };
    await AcademicSession.updateOne({ _id: session._id }, { $set: { rolloverSummary: summary } });
    console.log(`[rollover] ${session.name} → ${nextSession.name}: ${promoted.length} promoted, ${finalSemester.length} in final semester, ${problems.length} problem(s)`);
    return { ...summary, items: promoted, finalSemesterStudents: finalSemester };
  } catch (err) {
    // Let a later run try again.
    await AcademicSession.updateOne({ _id: session._id }, { $set: { rolledOverAt: null } });
    throw err;
  }
}

/** Sessions whose end date has passed and that have not rolled over yet, oldest first. */
async function rolloverDue(io = null) {
  const due = await AcademicSession.find({
    season: t({ $in: ['Fall', 'Spring'] }), rolledOverAt: null, status: t({ $in: ['Upcoming', 'Active'] }), endDate: t({ $lt: new Date() }),
  }).sort({ endDate: 1 }).select('_id').lean();
  const out = [];
  for (const s of due) out.push(await rolloverSession(s._id, { io }));
  return out;
}

/** Checks soon after start-up, then every hour. */
function startScheduler(app) {
  const run = () => {
    if (mongoose.connection.readyState !== 1) return;
    rolloverDue(app?.get?.('io') || null)
      .then(() => require('./termGenerator').ensureTermsAhead())
      .then(() => require('./missedClasses').syncTerms({ io: app?.get?.('io') || null, quiet: true })) // holidays → cancelled classes
      .catch((err) => console.error('[rollover] failed:', err.message));
  };
  setTimeout(run, 30 * 1000).unref?.();
  setInterval(run, HOUR).unref?.();
}

module.exports = { rolloverSession, rolloverDue, previewRollover, startScheduler, nextSeason, ensureNextSession };
