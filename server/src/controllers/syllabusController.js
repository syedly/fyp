/**
 * Course syllabus (spec v2, Phase 9). The syllabus (chapters -> topics) belongs to the catalog course and is edited by
 * admins; progress is per course offering (SyllabusProgress) and updated by the offering's teacher.
 */
const mongoose = require('mongoose');
const CatalogCourse = require('../models/CatalogCourse');
const CourseOffering = require('../models/CourseOffering');
const CourseEnrollment = require('../models/CourseEnrollment');
const SyllabusProgress = require('../models/SyllabusProgress');
const MakeupSession = require('../models/MakeupSession');
const { hasPermission, isSuperAdmin } = require('../constants/permissions');
const { currentSemesters } = require('./timetableController');
const scope = require('../services/adminScope');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json({ error, code });
const isId = (v) => mongoose.isValidObjectId(v) && String(new mongoose.Types.ObjectId(String(v))) === String(v);

/** Flat topic list of a catalog course (works for lean objects and Mongoose documents). */
function topicsOf(course) {
  const plain = course?.toObject ? course.toObject() : course;
  return (plain?.syllabus?.chapters || []).flatMap((c) => (c.topics || []).map((tp) => ({ ...tp, chapter: c.title })));
}

/** Totals for an offering: { total, completed, inProgress, notStarted, remaining, percent }. */
function statsOf(course, rows) {
  const topics = topicsOf(course);
  const byTopic = new Map(rows.map((r) => [String(r.topicId), r.status]));
  const completed = topics.filter((tp) => byTopic.get(String(tp._id)) === 'Completed').length;
  const inProgress = topics.filter((tp) => byTopic.get(String(tp._id)) === 'In Progress').length;
  return { total: topics.length, completed, inProgress, notStarted: topics.length - completed - inProgress, remaining: topics.length - completed, percent: topics.length ? Math.round((completed / topics.length) * 100) : 0 };
}

/** Progress totals for many offerings at once: Map offeringId -> stats. */
async function statsFor(offerings) {
  const rows = await SyllabusProgress.find({ offeringId: t({ $in: offerings.map((o) => o._id) }) }).select('offeringId topicId status').lean();
  const byOffering = new Map();
  for (const r of rows) {
    const k = String(r.offeringId);
    if (!byOffering.has(k)) byOffering.set(k, []);
    byOffering.get(k).push(r);
  }
  return new Map(offerings.map((o) => [String(o._id), statsOf(o.catalogCourseId, byOffering.get(String(o._id)) || [])]));
}

/* ───────── Syllabus content (admin) ───────── */

async function getCourseSyllabus(req, res, next) {
  try {
    const course = await CatalogCourse.findById(req.params.id).select('code title description category level courseType creditHours theoryCreditHours labCreditHours recommendedSemester prerequisites objectives learningOutcomes recommendedBooks referenceMaterials assessmentCriteria syllabus departmentId facultyId programIds updatedAt')
      .populate('departmentId', 'name code').populate('facultyId', 'name code').populate('programIds', 'name code').populate('prerequisites', 'code title').lean();
    if (!course) return fail(res, 404, 'Course not found', 'NOT_FOUND');
    res.json({ course, totalTopics: topicsOf(course).length });
  } catch (err) { next(err); }
}

async function saveCourseSyllabus(req, res, next) {
  try {
    const course = await CatalogCourse.findById(req.params.id);
    if (!course) return fail(res, 404, 'Course not found', 'NOT_FOUND');
    if (!scope.inScope(req.adminUser, course.departmentId)) return scope.deny(res);
    const { chapters, weeklyPlan, practicalWork, description, objectives, learningOutcomes, recommendedBooks, referenceMaterials, assessmentCriteria } = req.body;
    if (Array.isArray(chapters)) {
      // Keep the ids of existing topics so teachers' progress stays attached to them.
      course.syllabus.chapters = chapters.filter((c) => c && String(c.title || '').trim()).map((c) => ({
        ...(isId(c._id) ? { _id: c._id } : {}),
        title: String(c.title).trim(),
        topics: (c.topics || []).filter((tp) => tp && String(tp.title || '').trim()).map((tp) => ({
          ...(isId(tp._id) ? { _id: tp._id } : {}), title: String(tp.title).trim(), week: tp.week ? Number(tp.week) : null,
        })),
      }));
    }
    if (weeklyPlan != null) course.syllabus.weeklyPlan = weeklyPlan;
    if (practicalWork != null) course.syllabus.practicalWork = practicalWork;
    if (description != null) course.description = description;
    if (objectives != null) course.objectives = objectives;
    if (Array.isArray(learningOutcomes)) course.learningOutcomes = learningOutcomes.filter((x) => String(x).trim());
    if (recommendedBooks != null) course.recommendedBooks = recommendedBooks;
    if (referenceMaterials != null) course.referenceMaterials = referenceMaterials;
    if (assessmentCriteria != null) course.assessmentCriteria = assessmentCriteria;
    await course.save();
    const saved = course.toObject();
    res.json({ course: saved, totalTopics: topicsOf(saved).length });
  } catch (err) { next(err); }
}

/* ───────── Offering progress ───────── */

/** Who may read an offering's syllabus progress: its teacher, its enrolled students, and admins with syllabus/offering rights. */
async function canRead(user, offering) {
  if (user.role === 'Teacher') return String(offering.teacherId?._id || offering.teacherId || '') === String(user._id);
  if (user.role === 'Student') return !!(await CourseEnrollment.exists({ offeringId: offering._id, studentId: user._id, status: t({ $in: ['Enrolled', 'Completed'] }) }));
  const may = isSuperAdmin(user) || hasPermission(user, 'admin.syllabus.view', 'admin.offerings.view', 'admin.makeup.view', ...(scope.isScoped(user) ? ['dept.syllabus.view'] : []));
  return may && scope.offeringInScope(user, offering);
}

async function offeringSyllabus(req, res, next) {
  try {
    const offering = await CourseOffering.findById(req.params.id).populate('catalogCourseId', 'code title description creditHours theoryCreditHours labCreditHours objectives learningOutcomes recommendedBooks referenceMaterials assessmentCriteria syllabus departmentId')
      .populate('teacherId', 'name').populate('programId', 'code departmentId').populate('sectionId', 'name').lean();
    if (!offering) return fail(res, 404, 'Offering not found', 'NOT_FOUND');
    if (!(await canRead(req.authUser, offering))) return fail(res, 403, 'You cannot view this course syllabus', 'FORBIDDEN');
    const rows = await SyllabusProgress.find({ offeringId: offering._id }).populate('makeupSessionId', 'date').lean();
    const byTopic = new Map(rows.map((r) => [String(r.topicId), r]));
    const course = offering.catalogCourseId || {};
    const chapters = (course.syllabus?.chapters || []).map((c) => ({
      _id: c._id, title: c.title,
      topics: (c.topics || []).map((tp) => {
        const r = byTopic.get(String(tp._id));
        return { _id: tp._id, title: tp.title, week: tp.week, status: r?.status || 'Not Started', updatedAt: r?.updatedAt || null, inMakeup: r?.makeupSessionId ? r.makeupSessionId.date : null };
      }),
    }));
    res.json({
      offering: { _id: offering._id, teacher: offering.teacherId?.name || '', section: offering.sectionId?.name || '', program: offering.programId?.code || '' },
      course: { _id: course._id, code: course.code, title: course.title, description: course.description, objectives: course.objectives, learningOutcomes: course.learningOutcomes, recommendedBooks: course.recommendedBooks, referenceMaterials: course.referenceMaterials || '', assessmentCriteria: course.assessmentCriteria || '', creditHours: course.creditHours, theoryCreditHours: course.theoryCreditHours, labCreditHours: course.labCreditHours, weeklyPlan: course.syllabus?.weeklyPlan || '', practicalWork: course.syllabus?.practicalWork || '' },
      chapters,
      stats: statsOf(course, rows),
      canEdit: req.user.role === 'Teacher' && String(offering.teacherId?._id || '') === String(req.user.sub),
    });
  } catch (err) { next(err); }
}

async function setTopicStatus(req, res, next) {
  try {
    const offering = await CourseOffering.findById(req.params.id).populate('catalogCourseId', 'syllabus').lean();
    if (!offering) return fail(res, 404, 'Offering not found', 'NOT_FOUND');
    if (String(offering.teacherId || '') !== String(req.user.sub)) return fail(res, 403, 'Only the teacher of this course updates its syllabus', 'FORBIDDEN');
    if (!topicsOf(offering.catalogCourseId).some((tp) => String(tp._id) === req.params.topicId)) return fail(res, 404, 'Topic not found in this syllabus', 'NOT_FOUND');
    const { status, makeupSessionId } = req.body;
    let session = null;
    if (makeupSessionId) {
      session = await MakeupSession.findOne({ _id: makeupSessionId, offeringId: offering._id }).select('_id').lean();
      if (!session) return fail(res, 400, 'Makeup session not found for this course', 'VALIDATION_ERROR');
    }
    const item = await SyllabusProgress.findOneAndUpdate(
      { offeringId: offering._id, topicId: req.params.topicId },
      { $set: { status, updatedBy: req.user.sub, ...(session ? { makeupSessionId: session._id } : {}) } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean();
    const rows = await SyllabusProgress.find({ offeringId: offering._id }).select('topicId status').lean();
    res.json({ item, stats: statsOf(offering.catalogCourseId, rows) });
  } catch (err) { next(err); }
}

/** Syllabus completion of every offering in the current (or given) semester: for admins and coordinators. */
async function progressReport(req, res, next) {
  try {
    const sems = req.query.semesterId ? [{ _id: req.query.semesterId }] : await currentSemesters();
    const q = { semesterId: t({ $in: sems.map((s) => s._id) }), status: t({ $in: ['Planned', 'Active', 'Completed'] }) };
    if (req.query.teacherId) q.teacherId = req.query.teacherId;
    let offerings = await CourseOffering.find(q).populate('catalogCourseId', 'code title syllabus departmentId').populate('teacherId', 'name')
      .populate('sectionId', 'name').populate('programId', 'code departmentId').lean();
    offerings = offerings.filter((o) => scope.offeringInScope(req.adminUser, o));
    if (req.query.departmentId) offerings = offerings.filter((o) => scope.offeringDepts(o).includes(String(req.query.departmentId)));
    const stats = await statsFor(offerings);
    const items = offerings.map((o) => ({
      offeringId: o._id, course: { code: o.catalogCourseId?.code, title: o.catalogCourseId?.title }, teacher: o.teacherId?.name || '—',
      section: o.sectionId?.name || '', program: o.programId?.code || '', ...stats.get(String(o._id)),
    })).sort((a, b) => a.percent - b.percent || String(a.course.code).localeCompare(String(b.course.code)));
    res.json({ items });
  } catch (err) { next(err); }
}

/** The signed-in teacher's or student's current offerings with syllabus completion. */
async function mySyllabus(req, res, next) {
  try {
    const sems = await currentSemesters();
    const semIds = sems.map((s) => s._id);
    let offerings;
    if (req.user.role === 'Teacher') {
      offerings = await CourseOffering.find({ teacherId: req.user.sub, semesterId: t({ $in: semIds }), status: t({ $in: ['Planned', 'Active', 'Completed'] }) });
    } else {
      const ids = await CourseEnrollment.find({ studentId: req.user.sub, semesterId: t({ $in: semIds }), status: t({ $in: ['Enrolled', 'Completed'] }) }).distinct('offeringId');
      offerings = await CourseOffering.find({ _id: t({ $in: ids }) });
    }
    offerings = await CourseOffering.populate(offerings.map((o) => o.toObject()), [{ path: 'catalogCourseId', select: 'code title syllabus' }, { path: 'teacherId', select: 'name' }, { path: 'sectionId', select: 'name' }]);
    const stats = await statsFor(offerings);
    res.json({ items: offerings.map((o) => ({ offeringId: o._id, course: { code: o.catalogCourseId?.code, title: o.catalogCourseId?.title }, teacher: o.teacherId?.name || '', section: o.sectionId?.name || '', ...stats.get(String(o._id)) })) });
  } catch (err) { next(err); }
}

module.exports = { getCourseSyllabus, saveCourseSyllabus, offeringSyllabus, setTopicStatus, progressReport, mySyllabus, statsFor, statsOf, topicsOf };
