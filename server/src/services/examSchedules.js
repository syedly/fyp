/**
 * Who sees which exam schedule.
 *   Student : schedules of their own faculty / department / program / class section, for their shift; Published only.
 *   Teacher : the same, for every class and program they teach this term; Published only.
 *   Admin   : exam.schedule.view / exam.schedule.manage see everything (Draft too); other admins see Published only.
 * The match is one function (appliesTo) used by the list, the dashboards and the calendar, so they never disagree.
 */
const mongoose = require('mongoose');
const ExamSchedule = require('../models/ExamSchedule');
const User = require('../models/User');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const DegreeProgram = require('../models/DegreeProgram');
const Department = require('../models/Department');
const Semester = require('../models/Semester');
const { hasPermission } = require('../constants/permissions');
const { examDateProblem } = require('./termPlan');

const t = mongoose.trusted;
const DAY = 24 * 60 * 60 * 1000;
const todayUTC = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };

/** Upcoming / Ongoing / Completed from the dates (Cancelled and Draft keep their own label). */
function phaseOf(s, today = todayUTC()) {
  if (s.status === 'Cancelled') return 'Cancelled';
  if (s.status === 'Draft') return 'Draft';
  if (today < new Date(s.startDate)) return 'Upcoming';
  if (today > new Date(s.endDate)) return 'Completed';
  return 'Ongoing';
}

/** Turns a list of sections into "audience" tuples: where a person sits in the structure. */
async function audienceOfSections(sectionIds) {
  const ids = [...new Set((sectionIds || []).map(String))].filter((id) => mongoose.isValidObjectId(id)).map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return [];
  // Section → program → department in one round trip.
  const rows = await ClassSection.aggregate([
    { $match: { _id: { $in: ids } } },
    { $project: { programId: 1, shift: 1 } },
    { $lookup: { from: DegreeProgram.collection.name, localField: 'programId', foreignField: '_id', as: 'p', pipeline: [{ $project: { departmentId: 1 } }] } },
    { $lookup: { from: Department.collection.name, localField: 'p.departmentId', foreignField: '_id', as: 'd', pipeline: [{ $project: { facultyId: 1 } }] } },
  ]);
  return rows.map((s) => {
    const p = s.p?.[0];
    const d = s.d?.[0];
    return { sectionId: String(s._id), programId: String(s.programId || ''), departmentId: String(p?.departmentId || ''), facultyId: String(d?.facultyId || ''), shift: s.shift || 'Regular' };
  });
}

/** The places a user belongs to: a student has one, a teacher one per class they teach. */
async function audienceOf(user) {
  if (user.role === 'Student') {
    // The token-loaded account has no class fields: read them.
    if (user.sectionId === undefined && user.programId === undefined) user = { ...user, ...(await User.findById(user._id).select('sectionId programId').lean()) };
    const sec = user.sectionId ? await audienceOfSections([user.sectionId]) : [];
    if (sec.length) return sec;
    // A student without a section still belongs to a program.
    const p = user.programId ? await DegreeProgram.findById(user.programId).select('departmentId').lean() : null;
    const d = p ? await Department.findById(p.departmentId).select('facultyId').lean() : null;
    return user.programId ? [{ sectionId: '', programId: String(user.programId), departmentId: String(p?.departmentId || ''), facultyId: String(d?.facultyId || ''), shift: 'Regular' }] : [];
  }
  if (user.role === 'Teacher') {
    const offs = await CourseOffering.find({ teacherId: user._id, status: t({ $in: ['Planned', 'Active'] }) }).select('sectionId sectionIds').lean();
    const ids = new Set();
    offs.forEach((o) => { if (o.sectionId) ids.add(String(o.sectionId)); (o.sectionIds || []).forEach((x) => ids.add(String(x))); });
    return audienceOfSections([...ids]);
  }
  return [];
}

/** Does a schedule apply to somebody sitting in any of these places? */
function appliesTo(schedule, places) {
  const sc = schedule.scope || {};
  // A university-wide schedule for all classes concerns every student and teacher, even a teacher with no class yet.
  if ((sc.level || 'university') === 'university' && (!schedule.shift || schedule.shift === 'All')) return true;
  return places.some((p) => {
    if (schedule.shift && schedule.shift !== 'All' && schedule.shift !== p.shift) return false;
    switch (sc.level || 'university') {
      case 'university': return true;
      case 'faculty': return String(sc.facultyId) === p.facultyId;
      case 'department': return String(sc.departmentId) === p.departmentId;
      case 'program': return String(sc.programId) === p.programId;
      case 'class': return String(sc.sectionId) === p.sectionId;
      default: return false;
    }
  });
}

const staffSeesAll = (user) => hasPermission(user, 'exam.schedule.view') || hasPermission(user, 'exam.schedule.manage');

/**
 * Schedules a signed-in user may see. `user` is the full account (role, sectionId, programId, permissions).
 * filter: { sessionId, type, status } (status filters Draft/Published/Cancelled for staff).
 */
async function visibleFor(user, filter = {}) {
  const q = {};
  if (filter.sessionId) q.sessionId = filter.sessionId;
  if (filter.type) q.type = filter.type;
  const all = user.role === 'Admin' && staffSeesAll(user);
  if (all && filter.status) q.status = filter.status;
  if (!all) {
    q.status = 'Published';
    q.$or = [{ announcementDate: null }, { announcementDate: t({ $lte: new Date() }) }];
  }
  // The schedules and where this person belongs are read together.
  const [rows, places] = await Promise.all([
    ExamSchedule.find(q).sort({ startDate: -1 })
      .populate('sessionId', 'name sessionId status').populate('scope.facultyId', 'name').populate('scope.departmentId', 'name')
      .populate('scope.programId', 'name code').populate('scope.sectionId', 'name').lean(),
    all || user.role === 'Admin' ? [] : audienceOf(user),
  ]);
  if (all) return rows;
  // A non-exam admin (e.g. a department head) sees the university-wide Published ones only.
  if (user.role === 'Admin') return rows.filter((s) => (s.scope?.level || 'university') === 'university');
  return rows.filter((s) => appliesTo({ ...s, scope: { ...s.scope, facultyId: s.scope?.facultyId?._id, departmentId: s.scope?.departmentId?._id, programId: s.scope?.programId?._id, sectionId: s.scope?.sectionId?._id } }, places));
}

/**
 * Midterms come after class 7 and finals after class 14 (services/termPlan.js). Returns the message when this Midterm or
 * Final schedule would start before its classes are over, or null. Weekend-only schedules are not checked.
 */
async function tooEarly(schedule) {
  if (!['Midterm', 'Final'].includes(schedule.type) || schedule.shift === 'Weekend') return null;
  const term = await Semester.findOne({ sessionId: schedule.sessionId }).sort({ startDate: 1 }).lean();
  if (!term) return null;
  const p = schedule.type === 'Midterm' ? 'midterm' : 'final';
  return examDateProblem({ ...term, [`${p}ExamStart`]: schedule.startDate, [`${p}ExamEnd`]: schedule.endDate })?.message || null;
}

/** Keeps Semester midterm/final dates (read by the timetable) in step with the university-wide schedule of that type. */
async function mirrorToSemester(schedule) {
  if (!['Midterm', 'Final'].includes(schedule.type)) return;
  if ((schedule.scope?.level || 'university') !== 'university' || schedule.shift !== 'All' || schedule.status !== 'Published') return;
  const p = schedule.type === 'Midterm' ? 'midterm' : 'final';
  await Semester.updateMany({ sessionId: schedule.sessionId }, { $set: { [`${p}ExamStart`]: schedule.startDate, [`${p}ExamEnd`]: schedule.endDate } });
}

/** True if a Published schedule of this type exists for the term (the calendar then uses schedules, not Semester dates). */
async function hasPublished(sessionIds, type) {
  const rows = await ExamSchedule.find({ sessionId: t({ $in: sessionIds }), type, status: 'Published' }).distinct('sessionId');
  return new Set(rows.map(String));
}

module.exports = { phaseOf, audienceOf, appliesTo, visibleFor, mirrorToSemester, tooEarly, hasPublished, staffSeesAll, todayUTC, DAY };
