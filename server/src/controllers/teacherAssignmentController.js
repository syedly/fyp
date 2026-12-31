/**
 * Teacher Course Assignment: one page for the whole flow.
 *   Academic year → term → faculty → program → semester → curriculum courses → section → ranked teachers → assign.
 * The rules (eligibility, duplicates, workload limit and override, primary / assistant) live in services/teacherAcademics.
 */
const mongoose = require('mongoose');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const ClassSection = require('../models/ClassSection');
const ProgramCourse = require('../models/ProgramCourse');
const CatalogCourse = require('../models/CatalogCourse');
const CourseOffering = require('../models/CourseOffering');
const CourseAllocation = require('../models/CourseAllocation');
const FacultyMember = require('../models/FacultyMember');
const autoEnroll = require('../services/autoEnroll');
const ta = require('../services/teacherAcademics');
const { notify } = require('../services/notify');
const scope = require('../services/adminScope');

const t = mongoose.trusted;
const OPEN = ['Upcoming', 'Active', 'Completed'];
const COURSE_FIELDS = 'code title shortName description category courseType facultyId departmentId creditHours theoryCreditHours labCreditHours status';

function fail(res, err, next) {
  if (err instanceof ta.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
  return next(err);
}

/** A Coordinator or Dean only assigns teachers to the courses of their own departments. */
const outOfScope = (req, course) => !scope.inScope(req.adminUser, course.departmentId);

const credits = (c) => ({
  theory: Number(c?.theoryCreditHours) || 0,
  practical: Number(c?.labCreditHours) || 0,
  total: Number(c?.creditHours) || 0,
});

/** Years, terms and the structure for the cascading selects (all from the database; a Dean gets their own faculty). */
async function options(req, res, next) {
  try {
    const dean = req.adminUser.adminType === 'FacultyDean';
    const faculty = dean ? { _id: t({ $in: await scope.facultyIdsOf(req.adminUser) }) } : {};
    const [sessions, terms, faculties, departments, programs] = await Promise.all([
      AcademicSession.find({ status: t({ $in: OPEN }) }).select('name sessionId status startDate').sort({ startDate: -1 }).lean(),
      Semester.find({ status: t({ $in: OPEN }) }).select('name semesterId sessionId status startDate').sort({ startDate: -1 }).lean(),
      AcademicFaculty.find({ status: 'Active', ...faculty }).select('name code').sort({ name: 1 }).lean(),
      Department.find({ status: 'Active', ...(dean ? scope.deptFilter(req.adminUser, '_id') : {}) }).select('name code facultyId').sort({ name: 1 }).lean(),
      DegreeProgram.find({ status: 'Active', ...(dean ? scope.deptFilter(req.adminUser) : {}) }).select('name code departmentId totalSemesters degreeLevel').sort({ name: 1 }).lean(),
    ]);
    const facOfDept = new Map(departments.map((d) => [String(d._id), String(d.facultyId)]));
    res.json({
      sessions,
      terms,
      faculties,
      departments,
      programs: programs.map((p) => ({ ...p, facultyId: facOfDept.get(String(p.departmentId)) || null })),
    });
  } catch (err) { next(err); }
}

/**
 * Curriculum courses of a program semester with credit hours, and for each section of that program semester in
 * the term: its offering and current teachers.
 */
async function courses(req, res, next) {
  try {
    const { semesterId, programId } = req.query;
    const semesterNumber = Number(req.query.semesterNumber);
    const [term, program] = await Promise.all([
      Semester.findById(semesterId).select('name sessionId status').lean(),
      DegreeProgram.findById(programId).select('name code departmentId totalSemesters').lean(),
    ]);
    if (!term) return res.status(404).json({ error: 'Term not found', code: 'NOT_FOUND' });
    if (!program) return res.status(404).json({ error: 'Degree program not found', code: 'NOT_FOUND' });

    const [rows, sections] = await Promise.all([
      ProgramCourse.find({ programId, semesterNumber, status: 'Active' }).sort({ sortOrder: 1 })
        .populate({ path: 'catalogCourseId', select: COURSE_FIELDS, populate: [{ path: 'facultyId', select: 'name code' }, { path: 'departmentId', select: 'name code' }] })
        .lean(),
      ClassSection.find({ programId, semesterId, semesterNumber, status: 'Active' }).select('name sectionId maxCapacity shift').sort({ name: 1 }).lean(),
    ]);
    const courseIds = rows.map((r) => r.catalogCourseId?._id).filter(Boolean);
    const offerings = sections.length && courseIds.length
      ? await CourseOffering.find({
        semesterId, catalogCourseId: t({ $in: courseIds }), status: t({ $nin: ['Cancelled', 'Archived'] }),
        $or: [{ sectionId: t({ $in: sections.map((s) => s._id) }) }, { sectionIds: t({ $in: sections.map((s) => s._id) }) }],
      }).select('offeringId catalogCourseId sectionId sectionIds status teacherId').lean()
      : [];
    const allocations = offerings.length
      ? await CourseAllocation.find({ offeringId: t({ $in: offerings.map((o) => o._id) }), status: 'Active' })
        .populate('teacherId', 'name email').sort({ createdAt: 1 }).lean()
      : [];
    const byOffering = new Map();
    for (const a of allocations) {
      const k = String(a.offeringId);
      if (!byOffering.has(k)) byOffering.set(k, []);
      byOffering.get(k).push({
        _id: a._id, role: a.instructorRole || 'Primary', creditHours: a.creditHours || null,
        teacher: a.teacherId ? { _id: a.teacherId._id, name: a.teacherId.name, email: a.teacherId.email } : null,
        override: a.workloadOverride ? { reason: a.workloadOverride.reason, newLoad: a.workloadOverride.newLoad, limit: a.workloadOverride.limit } : null,
      });
    }
    const offeringFor = (courseId, sectionId) => offerings.find((o) => String(o.catalogCourseId) === String(courseId)
      && [o.sectionId, ...(o.sectionIds || [])].some((s) => String(s) === String(sectionId)));

    res.json({
      term: { _id: term._id, name: term.name },
      program,
      semesterNumber,
      sections,
      courses: rows.filter((r) => r.catalogCourseId).map((r) => {
        const c = r.catalogCourseId;
        return {
          _id: c._id,
          code: c.code,
          title: c.title,
          courseType: r.courseType || c.courseType,
          status: c.status,
          faculty: c.facultyId ? { _id: c.facultyId._id, name: c.facultyId.name } : null,
          department: c.departmentId ? { _id: c.departmentId._id, name: c.departmentId.name } : null,
          credits: credits(c),
          // Another department's courses are listed (they are part of the program) but not open to a Coordinator or Dean.
          locked: outOfScope(req, c),
          sections: sections.map((s) => {
            const o = offeringFor(c._id, s._id);
            return {
              sectionId: s._id,
              name: s.name,
              offering: o ? { _id: o._id, offeringId: o.offeringId, status: o.status } : null,
              assignments: o ? (byOffering.get(String(o._id)) || []) : [],
            };
          }),
        };
      }),
    });
  } catch (err) { next(err); }
}

/** Teachers who may teach the course, ranked by specialty match, availability and workload. */
async function teachers(req, res, next) {
  try {
    const course = await CatalogCourse.findById(req.query.catalogCourseId).select(COURSE_FIELDS).lean();
    if (!course) return res.status(404).json({ error: 'Course not found', code: 'NOT_FOUND' });
    if (outOfScope(req, course)) return res.status(403).json({ error: 'This course belongs to another department', code: 'FORBIDDEN' });
    const result = await ta.eligibleTeachers(course, { q: req.query.q, page: req.query.page, limit: req.query.limit });
    res.json({ ...result, course: { _id: course._id, code: course.code, title: course.title, credits: credits(course) } });
  } catch (err) { next(err); }
}

/** One teacher's current workload (active assignments in planned / active offerings). */
async function workload(req, res, next) {
  try {
    if (req.adminUser.adminType === 'FacultyDean' && !(await scope.mayUse(req.adminUser, 'teacher', req.params.id))) return scope.deny(res);
    const profile = await FacultyMember.findOne({ userId: req.params.id }).select('maxCreditHours').lean();
    const w = (await ta.workloadFor([req.params.id])).get(String(req.params.id)) || { creditHours: 0, courses: 0, rows: [] };
    res.json({ ...w, limit: await ta.limitFor(profile) });
  } catch (err) { next(err); }
}

/** Assigns a teacher to a curriculum course of one section in a term (creates the offering if needed). */
async function assign(req, res, next) {
  try {
    const { semesterId, sectionId, catalogCourseId, teacherId, instructorRole = 'Primary', overrideWorkload, overrideReason } = req.body;
    const [section, course] = await Promise.all([
      ClassSection.findById(sectionId).lean(),
      CatalogCourse.findById(catalogCourseId).select(COURSE_FIELDS).lean(),
    ]);
    if (!section || section.status !== 'Active') return res.status(404).json({ error: 'Section not found', code: 'NOT_FOUND' });
    if (String(section.semesterId) !== String(semesterId)) {
      return res.status(400).json({ error: 'This section does not belong to the selected term', code: 'VALIDATION_ERROR' });
    }
    if (!course) return res.status(404).json({ error: 'Course not found', code: 'NOT_FOUND' });
    if (outOfScope(req, course)) return res.status(403).json({ error: 'This course belongs to another department', code: 'FORBIDDEN' });
    const inCurriculum = await ProgramCourse.exists({
      programId: section.programId, semesterNumber: section.semesterNumber || 1, catalogCourseId, status: 'Active',
    });
    if (!inCurriculum) {
      return res.status(400).json({ error: `${course.code} is not in this program semester's curriculum`, code: 'NOT_IN_CURRICULUM' });
    }

    const findOffering = () => CourseOffering.findOne({
      semesterId, catalogCourseId, status: t({ $nin: ['Cancelled', 'Archived'] }),
      $or: [{ sectionId: section._id }, { sectionIds: section._id }],
    });
    let offering = await findOffering();
    if (!offering) {
      await autoEnroll.offerSectionCurriculum(section, semesterId);
      offering = await findOffering();
    }
    if (!offering) return res.status(409).json({ error: 'Could not prepare the course offering for this section', code: 'NO_OFFERING' });

    const result = await ta.assignTeacher({
      offeringId: offering._id, teacherId, role: instructorRole, override: overrideWorkload === true, reason: overrideReason, actor: req.authUser,
    });
    notify(req.app.get('io'), [teacherId], {
      type: 'allocation',
      title: `New course assignment: ${course.code} ${course.title}`,
      body: `${result.allocation.instructorRole === 'Assistant' ? 'Assistant' : 'Primary'} teacher · section ${section.name} · ${course.creditHours} credit hours`,
      link: '/teacher/dashboard',
    });
    res.status(201).json({
      item: {
        _id: result.allocation._id,
        allocationId: result.allocation.allocationId,
        role: result.allocation.instructorRole,
        offeringId: offering._id,
        section: section.name,
        course: { code: course.code, title: course.title, credits: credits(course) },
        teacher: { _id: result.teacher._id, name: result.teacher.name },
        override: !!result.allocation.workloadOverride,
        promoted: !!result.promoted,
      },
      workload: result.workload,
    });
  } catch (err) { fail(res, err, next); }
}

async function cancel(req, res, next) {
  try {
    const existing = await CourseAllocation.findById(req.params.id).populate({ path: 'offeringId', select: 'catalogCourseId', populate: { path: 'catalogCourseId', select: 'departmentId' } }).lean();
    if (!existing) return res.status(404).json({ error: 'Assignment not found', code: 'NOT_FOUND' });
    if (existing.offeringId?.catalogCourseId && outOfScope(req, existing.offeringId.catalogCourseId)) {
      return res.status(403).json({ error: 'This course belongs to another department', code: 'FORBIDDEN' });
    }
    if (existing.status !== 'Active') return res.status(400).json({ error: 'This assignment is no longer active', code: 'NOT_ACTIVE' });
    const item = await ta.cancelAssignment(req.params.id, req.user.sub);
    res.json({ item: { _id: item._id, status: item.status } });
  } catch (err) { fail(res, err, next); }
}

/** Signed-in teacher: their active assignments (read-only; the office changes them). */
async function mine(req, res, next) {
  try {
    const rows = await CourseAllocation.find({ teacherId: req.user.sub, status: 'Active' })
      .populate({
        path: 'offeringId',
        select: 'offeringId status catalogCourseId sectionId semesterId programId lmsCourseId',
        populate: [
          { path: 'catalogCourseId', select: 'code title creditHours theoryCreditHours labCreditHours' },
          { path: 'sectionId', select: 'name semesterNumber' },
          { path: 'semesterId', select: 'name' },
          { path: 'programId', select: 'code name' },
        ],
      })
      .sort({ createdAt: -1 })
      .lean();
    const items = rows.filter((a) => a.offeringId && ta.LIVE.includes(a.offeringId.status)).map((a) => {
      const o = a.offeringId;
      const c = o.catalogCourseId || {};
      return {
        _id: a._id,
        offeringId: o._id,
        lmsCourseId: a.instructorRole === 'Assistant' ? null : (o.lmsCourseId || null),
        code: c.code || '',
        title: c.title || '',
        program: o.programId?.code || '',
        programName: o.programId?.name || '',
        semesterNumber: o.sectionId?.semesterNumber ?? null,
        section: o.sectionId?.name || '',
        term: o.semesterId?.name || '',
        role: a.instructorRole || 'Primary',
        credits: credits(c),
      };
    });
    const profile = await FacultyMember.findOne({ userId: req.user.sub }).select('maxCreditHours').lean();
    res.json({ items, totalCreditHours: items.reduce((n, i) => n + i.credits.total, 0), limit: await ta.limitFor(profile) });
  } catch (err) { next(err); }
}

module.exports = { options, courses, teachers, workload, assign, cancel, mine };
