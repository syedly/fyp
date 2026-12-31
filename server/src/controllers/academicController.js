const mongoose = require('mongoose');
const AcademicFaculty = require('../models/AcademicFaculty');
const Department = require('../models/Department');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const AcademicSession = require('../models/AcademicSession');
const Semester = require('../models/Semester');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const CourseAllocation = require('../models/CourseAllocation');
const teacherAcademics = require('../services/teacherAcademics');
const { ensureLmsCourse } = teacherAcademics;
const CourseEnrollment = require('../models/CourseEnrollment');
const Course = require('../models/Course');
const ProgramCourse = require('../models/ProgramCourse');
const AdmissionBatch = require('../models/AdmissionBatch');
const FacultyMember = require('../models/FacultyMember');
const ExamSchedule = require('../models/ExamSchedule');
const CourseResult = require('../models/CourseResult');
const Exam = require('../models/Exam');
const ClassAttendance = require('../models/ClassAttendance');
const ClassSchedule = require('../models/ClassSchedule');
const MakeupRequest = require('../models/MakeupRequest');
const User = require('../models/User');
const { nextCodedId, nextSimpleId } = require('../services/idGen');
const { listPage } = require('../services/listPage');
const autoEnroll = require('../services/autoEnroll');
const mergedClasses = require('../services/mergedClasses');
const { calendarChanged } = require('../services/calendarBus');
const scope = require('../services/adminScope');
const { offeringConditions } = require('../services/offeringScope');
const missed = require('../services/missedClasses');
const { notify } = require('../services/notify');

/** True when any of the [Model, filter] pairs has a record: the item is then archived instead of deleted (no broken references). */
async function inUse(...uses) {
  const found = await Promise.all(uses.map(([Model, filter]) => Model.exists(filter)));
  return found.some(Boolean);
}

function escapeRegex(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const inIds = (ids) => mongoose.trusted({ $in: ids });

/* ───────── Faculties ───────── */

async function listFaculties(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { code: r }, { facultyId: r }, { deanName: r }]);
    }
    const mine = await scope.facultyIdsOf(req.adminUser);
    if (mine) q._id = inIds(mine);
    const items = await AcademicFaculty.find(q).sort({ name: 1 }).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createFaculty(req, res, next) {
  try {
    const { name, code, description, deanName, status } = req.body || {};
    if (!name?.trim() || !code?.trim()) return res.status(400).json({ error: 'Name and code are required' });
    const facultyId = await nextCodedId(AcademicFaculty, 'facultyId', 'FAC');
    const item = await AcademicFaculty.create({
      facultyId,
      name: name.trim(),
      code: code.trim().toUpperCase(),
      description: (description || '').trim(),
      deanName: (deanName || '').trim(),
      status: status || 'Active',
    });
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Faculty code already exists' });
    next(err);
  }
}

async function updateFaculty(req, res, next) {
  try {
    const item = await AcademicFaculty.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Faculty not found' });
    const { name, code, description, deanName, status } = req.body || {};
    if (name != null) item.name = name.trim();
    if (code != null) item.code = code.trim().toUpperCase();
    if (description != null) item.description = description.trim();
    if (deanName != null) item.deanName = deanName.trim();
    if (status) item.status = status;
    await item.save();
    res.json({ item });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Faculty code already exists' });
    next(err);
  }
}

async function deleteFaculty(req, res, next) {
  try {
    const item = await AcademicFaculty.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Faculty not found' });
    if (await inUse([Department, { facultyId: item._id }], [CatalogCourse, { facultyId: item._id }], [FacultyMember, { 'facultyDepartmentAssignments.facultyId': item._id }])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Faculty has departments, courses or teachers — archived instead of deleted' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Departments ───────── */

async function listDepartments(req, res, next) {
  try {
    const q = { ...scope.deptFilter(req.adminUser, '_id') };
    if (req.query.facultyId) q.facultyId = req.query.facultyId;
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { code: r }, { departmentId: r }]);
    }
    const items = await Department.find(q)
      .populate('facultyId', 'name code facultyId')
      .populate('coordinatorId', 'name email')
      .sort({ name: 1 })
      .lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createDepartment(req, res, next) {
  try {
    const { name, code, facultyId, description, coordinatorId, status } = req.body || {};
    if (!name?.trim() || !code?.trim() || !facultyId) {
      return res.status(400).json({ error: 'Name, code, and faculty are required' });
    }
    const faculty = await AcademicFaculty.findById(facultyId);
    if (!faculty) return res.status(400).json({ error: 'Faculty not found' });
    const departmentId = await nextCodedId(Department, 'departmentId', 'DEP');
    const item = await Department.create({
      departmentId,
      name: name.trim(),
      code: code.trim().toUpperCase(),
      facultyId,
      description: (description || '').trim(),
      coordinatorId: coordinatorId || null,
      status: status || 'Active',
    });
    const populated = await Department.findById(item._id)
      .populate('facultyId', 'name code facultyId')
      .populate('coordinatorId', 'name email')
      .lean();
    res.status(201).json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Department code already exists in this faculty' });
    next(err);
  }
}

async function updateDepartment(req, res, next) {
  try {
    const item = await Department.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Department not found' });
    const { name, code, facultyId, description, coordinatorId, status } = req.body || {};
    if (name != null) item.name = name.trim();
    if (code != null) item.code = code.trim().toUpperCase();
    if (facultyId) item.facultyId = facultyId;
    if (description != null) item.description = description.trim();
    if (coordinatorId !== undefined) item.coordinatorId = coordinatorId || null;
    if (status) item.status = status;
    await item.save();
    const populated = await Department.findById(item._id)
      .populate('facultyId', 'name code facultyId')
      .populate('coordinatorId', 'name email')
      .lean();
    res.json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Department code already exists in this faculty' });
    next(err);
  }
}

async function deleteDepartment(req, res, next) {
  try {
    const item = await Department.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Department not found' });
    if (await inUse([DegreeProgram, { departmentId: item._id }], [CatalogCourse, { departmentId: item._id }], [User, { departmentId: item._id }], [FacultyMember, { 'facultyDepartmentAssignments.departmentIds': item._id }])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Department has programs, courses or people — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Programs ───────── */

async function listPrograms(req, res, next) {
  try {
    const q = {};
    if (req.query.departmentId) q.departmentId = req.query.departmentId;
    else if (req.query.facultyId) {
      // Only a faculty chosen: the programs of that faculty's departments.
      const deptIds = await Department.find({ facultyId: req.query.facultyId }).distinct('_id');
      q.departmentId = mongoose.trusted({ $in: deptIds });
    }
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { code: r }, { programId: r }]);
    }
    if (!req.query.departmentId) Object.assign(q, scope.deptFilter(req.adminUser));
    const items = await DegreeProgram.find(q)
      .populate({ path: 'departmentId', populate: { path: 'facultyId', select: 'name code' } })
      .sort({ name: 1 })
      .lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createProgram(req, res, next) {
  try {
    const {
      name, code, departmentId, degreeLevel, durationYears, totalSemesters, description, status,
    } = req.body || {};
    if (!name?.trim() || !code?.trim() || !departmentId) {
      return res.status(400).json({ error: 'Name, code, and department are required' });
    }
    const dept = await Department.findById(departmentId);
    if (!dept) return res.status(400).json({ error: 'Department not found' });
    const programId = await nextCodedId(DegreeProgram, 'programId', 'PRG');
    const item = await DegreeProgram.create({
      programId,
      name: name.trim(),
      code: code.trim().toUpperCase(),
      departmentId,
      degreeLevel: degreeLevel || 'BS',
      durationYears: Number(durationYears) || 4,
      totalSemesters: Number(totalSemesters) || 8,
      description: (description || '').trim(),
      status: status || 'Active',
    });
    const populated = await DegreeProgram.findById(item._id)
      .populate({ path: 'departmentId', populate: { path: 'facultyId', select: 'name code' } })
      .lean();
    res.status(201).json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Program code already exists in this department' });
    next(err);
  }
}

async function updateProgram(req, res, next) {
  try {
    const item = await DegreeProgram.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Program not found' });
    const body = req.body || {};
    ['name', 'description', 'degreeLevel', 'status'].forEach((k) => {
      if (body[k] != null) item[k] = typeof body[k] === 'string' ? body[k].trim() : body[k];
    });
    if (body.code) item.code = body.code.trim().toUpperCase();
    if (body.departmentId) item.departmentId = body.departmentId;
    if (body.durationYears != null) item.durationYears = Number(body.durationYears) || 4;
    if (body.totalSemesters != null) item.totalSemesters = Number(body.totalSemesters) || 8;
    await item.save();
    const populated = await DegreeProgram.findById(item._id)
      .populate({ path: 'departmentId', populate: { path: 'facultyId', select: 'name code' } })
      .lean();
    res.json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Program code already exists' });
    next(err);
  }
}

async function deleteProgram(req, res, next) {
  try {
    const item = await DegreeProgram.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Program not found' });
    const mine = { programId: item._id };
    if (await inUse([CatalogCourse, { programIds: item._id }], [ProgramCourse, mine], [ClassSection, mine], [CourseOffering, mine], [User, mine], [AdmissionBatch, mine])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Program in use — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Catalog Courses ───────── */

async function listCatalogCourses(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    else if (req.query.archived === '1') q.status = 'Archived';
    else if (req.query.archived !== 'all') q.status = mongoose.trusted({ $in: ['Active', 'Inactive'] });

    if (req.query.facultyId) q.facultyId = req.query.facultyId;
    if (req.query.departmentId) q.departmentId = req.query.departmentId;
    if (req.query.programId) q.programIds = req.query.programId;
    if (req.query.semester) q.recommendedSemester = Number(req.query.semester);
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ title: r }, { code: r }, { courseId: r }, { shortName: r }]);
    }
    if (!req.query.departmentId) Object.assign(q, scope.deptFilter(req.adminUser));

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(5, Number(req.query.limit) || 20));
    const total = await CatalogCourse.countDocuments(q);
    const items = await CatalogCourse.find(q)
      .populate('facultyId', 'name code')
      .populate('departmentId', 'name code')
      .populate('programIds', 'name code')
      .populate('prerequisites', 'code title')
      .sort({ code: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean();
    res.json({ items, total, page, pages: Math.ceil(total / limit) || 1 });
  } catch (err) { next(err); }
}

async function getCatalogCourse(req, res, next) {
  try {
    const item = await CatalogCourse.findById(req.params.id)
      .populate('facultyId', 'name code facultyId')
      .populate('departmentId', 'name code departmentId')
      .populate('programIds', 'name code programId')
      .populate('prerequisites', 'code title courseId')
      .lean();
    if (!item) return res.status(404).json({ error: 'Course not found' });
    const usedIn = await CourseOffering.countDocuments({ catalogCourseId: item._id });
    res.json({ item, offeringsCount: usedIn });
  } catch (err) { next(err); }
}

function parseCourseBody(body = {}) {
  return {
    code: (body.code || '').trim().toUpperCase(),
    title: (body.title || '').trim(),
    shortName: (body.shortName || '').trim(),
    description: (body.description || '').trim(),
    category: (body.category || 'General').trim(),
    level: body.level || 'Undergraduate',
    courseType: body.courseType || 'Core',
    facultyId: body.facultyId,
    departmentId: body.departmentId,
    programIds: Array.isArray(body.programIds) ? body.programIds.filter(Boolean) : [],
    recommendedSemester: Number(body.recommendedSemester) || 1,
    creditHours: Number(body.creditHours) || 0,
    theoryCreditHours: Number(body.theoryCreditHours) || 0,
    labCreditHours: Number(body.labCreditHours) || 0,
    durationWeeks: Number(body.durationWeeks) || 14,
    prerequisites: Array.isArray(body.prerequisites) ? body.prerequisites.filter(Boolean) : [],
    learningOutcomes: Array.isArray(body.learningOutcomes)
      ? body.learningOutcomes.map((s) => String(s).trim()).filter(Boolean)
      : [],
    objectives: (body.objectives || '').trim(),
    assessmentCriteria: (body.assessmentCriteria || '').trim(),
    recommendedBooks: (body.recommendedBooks || '').trim(),
    referenceMaterials: (body.referenceMaterials || '').trim(),
    status: body.status || 'Active',
  };
}

/** The department must exist and belong to the chosen faculty. Returns a message, or '' when it fits. */
async function structureProblem({ facultyId, departmentId }) {
  const dep = await Department.findById(departmentId).select('facultyId').lean();
  if (!dep) return 'Department not found';
  return String(dep.facultyId) === String(facultyId) ? '' : 'That department belongs to another faculty';
}

async function createCatalogCourse(req, res, next) {
  try {
    const data = parseCourseBody(req.body);
    if (!data.code || !data.title || !data.facultyId || !data.departmentId) {
      return res.status(400).json({ error: 'Code, title, faculty, and department are required' });
    }
    const problem = await structureProblem(data);
    if (problem) return res.status(400).json({ error: problem, code: 'VALIDATION_ERROR' });
    const courseId = await nextCodedId(CatalogCourse, 'courseId', 'CRS');
    const item = await CatalogCourse.create({ ...data, courseId });
    const populated = await CatalogCourse.findById(item._id)
      .populate('facultyId', 'name code')
      .populate('departmentId', 'name code')
      .populate('programIds', 'name code')
      .populate('prerequisites', 'code title')
      .lean();
    res.status(201).json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Course code already exists' });
    next(err);
  }
}

async function updateCatalogCourse(req, res, next) {
  try {
    const item = await CatalogCourse.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Course not found' });
    const data = parseCourseBody({ ...item.toObject(), ...req.body });
    if (req.body?.facultyId || req.body?.departmentId) {
      const problem = await structureProblem(data);
      if (problem) return res.status(400).json({ error: problem, code: 'VALIDATION_ERROR' });
    }
    Object.assign(item, data);
    await item.save();
    const populated = await CatalogCourse.findById(item._id)
      .populate('facultyId', 'name code')
      .populate('departmentId', 'name code')
      .populate('programIds', 'name code')
      .populate('prerequisites', 'code title')
      .lean();
    res.json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Course code already exists' });
    next(err);
  }
}

async function archiveCatalogCourse(req, res, next) {
  try {
    const item = await CatalogCourse.findByIdAndUpdate(
      req.params.id,
      { status: 'Archived' },
      { returnDocument: 'after' },
    );
    if (!item) return res.status(404).json({ error: 'Course not found' });
    res.json({ item });
  } catch (err) { next(err); }
}

async function duplicateCatalogCourse(req, res, next) {
  try {
    const src = await CatalogCourse.findById(req.params.id).lean();
    if (!src) return res.status(404).json({ error: 'Course not found' });
    const courseId = await nextCodedId(CatalogCourse, 'courseId', 'CRS');
    const code = `${src.code}-COPY`;
    const item = await CatalogCourse.create({
      ...src,
      _id: undefined,
      courseId,
      code,
      title: `${src.title} (Copy)`,
      status: 'Inactive',
      createdAt: undefined,
      updatedAt: undefined,
    });
    res.status(201).json({ item });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Duplicate code conflict — rename source code first' });
    next(err);
  }
}

async function deleteCatalogCourse(req, res, next) {
  try {
    const item = await CatalogCourse.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Course not found' });
    if (await inUse([CourseOffering, { catalogCourseId: item._id }], [ProgramCourse, { catalogCourseId: item._id }], [CatalogCourse, { prerequisites: item._id }], [CourseResult, { catalogCourseId: item._id }])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Course has offerings or is in a curriculum — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Sessions / Semesters / Sections ───────── */

// Fall / Spring terms: the ID (F27) and name (Fall 2027) come from the season and the calendar year (services/academicTerms).
const terms = require('../services/academicTerms');
const termGen = require('../services/termGenerator');
const { examDateProblem, dateProblemCode, planView, isoDay } = require('../services/termPlan');
const SEASON_CODE = { Fall: 'F', Spring: 'S' };

/** The dates people plan by, as text: what changed is told to the teachers and students of the term. */
const PLAN_LINES = [
  ['Classes begin', (p) => p.classesStart],
  ['Midterm exams', (p) => `${p.midterm.start}|${p.midterm.end}`],
  ['Classes begin again', (p) => p.finalClassesStart],
  ['Final exams', (p) => `${p.final.start}|${p.final.end}`],
];
const planDates = (term) => { const p = planView(term); return p && Object.fromEntries(PLAN_LINES.map(([label, f]) => [label, f(p)])); };
const showDates = (v) => v.split('|').map((d) => missed.nice(d)).join(' – ');

/** Puts calendar fields into a term. Holidays announced on the University Calendar are not in the form and stay. */
function applyCalendar(term, fields) {
  if (fields.holidays) {
    const announced = (term.holidays || []).filter((h) => h.eventId).map((h) => ({ date: h.date, name: h.name, eventId: h.eventId }));
    const known = new Set(announced.map((h) => `${isoDay(h.date)}|${h.name}`));
    fields.holidays = [...fields.holidays.filter((h) => !known.has(`${isoDay(h.date)}|${h.name || 'Holiday'}`) && !known.has(`${isoDay(h.date)}|${h.name || ''}`)), ...announced];
  }
  return Object.assign(term, fields);
}

/**
 * After a term's dates or status changed: classes that now fall on a holiday (or no longer do) are cancelled / restored,
 * and the people of the term are told about the new dates. `before` = planDates() of the term before the change.
 */
async function termChanged(req, termId, before = null) {
  const io = req.app.get('io');
  const term = await Semester.findById(termId).lean();
  if (!term) return;
  await missed.syncTerm(term._id, { io });
  const after = planDates(term);
  if (!before || !after || !['Upcoming', 'Active'].includes(term.status)) return;
  const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
  if (!changed.length || !(await ClassSchedule.exists({ semesterId: term._id, ...ClassSchedule.visible() }))) return;
  const offerings = await CourseOffering.find({ semesterId: term._id, status: mongoose.trusted({ $in: ['Planned', 'Active'] }) }).select('teacherId').lean();
  const students = await CourseEnrollment.find({ offeringId: inIds(offerings.map((o) => o._id)), status: 'Enrolled' }).distinct('studentId');
  await notify(io, [...offerings.map((o) => o.teacherId), ...students], {
    type: 'calendar', title: `${term.name}: academic calendar updated`, link: '/calendar',
    body: changed.map((k) => `${k}: ${showDates(after[k])}`).join(' · '),
  });
}

/** Term (Semester record) fields that follow a Fall/Spring session. */
function termFieldsFrom(body) {
  const out = calendarFields(body);
  if (body.registrationStart !== undefined) out.registrationStart = body.registrationStart ? new Date(body.registrationStart) : null;
  if (body.registrationEnd !== undefined) out.registrationEnd = body.registrationEnd ? new Date(body.registrationEnd) : null;
  return out;
}

async function listSessions(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { sessionId: r }]);
    }
    const items = await AcademicSession.find(q).sort({ startDate: -1 }).lean();
    // Each Fall/Spring session carries its term (calendar, exams, holidays) and how much uses it.
    const terms = await Semester.find({ sessionId: mongoose.trusted({ $in: items.map((s) => s._id) }) }).sort({ startDate: 1 }).lean();
    const termIds = terms.map((t) => t._id);
    const [sections, offerings] = await Promise.all([
      ClassSection.aggregate([{ $match: { semesterId: { $in: termIds } } }, { $group: { _id: '$semesterId', n: { $sum: 1 } } }]),
      CourseOffering.aggregate([{ $match: { semesterId: { $in: termIds } } }, { $group: { _id: '$semesterId', n: { $sum: 1 } } }]),
    ]);
    const count = (list, idv) => list.find((x) => String(x._id) === String(idv))?.n || 0;
    for (const s of items) {
      const term = terms.find((t) => String(t.sessionId) === String(s._id));
      s.term = term ? { ...term, plan: planView(term), sections: count(sections, term._id), offerings: count(offerings, term._id) } : null;
    }
    res.json({ items });
  } catch (err) { next(err); }
}

async function createSeasonSession(req, res) {
  const body = req.body || {};
  const { season, status } = body;
  const year = body.year || (body.startYear ? terms.yearFromAcademic(season, body.startYear) : null);
  if (!SEASON_CODE[season] || !year) return res.status(400).json({ error: 'Choose Fall or Spring and the year', code: 'VALIDATION_ERROR' });
  const cal = termFieldsFrom(body);
  if ((cal.midtermEndWeek || 7) >= (cal.totalWeeks || 14)) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
  try {
    const { session, term } = await termGen.createTerm({
      season, year, startDate: body.startDate, endDate: body.endDate, status: status || 'Upcoming',
      description: body.description || '', admissionStatus: body.admissionStatus || 'Closed', calendar: cal,
    });
    await termChanged(req, term._id);
    calendarChanged(req);
    return res.status(201).json({ item: { ...session.toObject(), term: (await Semester.findById(term._id).lean()) || term.toObject() } });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    throw err;
  }
}

/** Generate the next terms (Upcoming, never activated automatically) — Super Admin / sessions.create. */
async function generateTerms(req, res, next) {
  try {
    const { created, skipped } = await termGen.generateTerms(req.body?.count || 1);
    await missed.syncTerms({ io: req.app.get('io') }); // holidays already on the calendar
    calendarChanged(req);
    res.status(201).json({ items: created, skipped });
  } catch (err) { next(err); }
}

/** Activate / deactivate / cancel / postpone one term. History is kept: a term is never overwritten. */
async function sessionAction(req, res, next) {
  try {
    const item = await AcademicSession.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Session not found' });
    const action = req.body?.action;
    const termBefore = await Semester.findOne({ sessionId: item._id }).sort({ startDate: 1 }).lean();
    const setStatus = async (status) => {
      item.status = status;
      if (status === 'Active') item.activatedAt = new Date();
      await item.save();
      await Semester.updateMany({ sessionId: item._id }, { status });
    };
    if (action === 'activate') {
      if (['Completed', 'Archived', 'Cancelled'].includes(item.status)) return res.status(409).json({ error: `A ${item.status.toLowerCase()} term cannot be activated`, code: 'INVALID_STATE' });
      await setStatus('Active');
    } else if (action === 'deactivate') {
      if (item.status !== 'Active') return res.status(409).json({ error: 'Only an active term can be deactivated', code: 'INVALID_STATE' });
      await setStatus('Upcoming');
    } else if (action === 'cancel') {
      if (['Completed', 'Archived'].includes(item.status)) return res.status(409).json({ error: 'A finished term is kept in the history and cannot be cancelled', code: 'INVALID_STATE' });
      await setStatus('Cancelled');
    } else if (action === 'postpone') {
      try { await termGen.postponeTerm(item, req.body?.days); } catch (err) { if (err.status) return res.status(err.status).json({ error: err.message, code: err.code }); throw err; }
    } else if (action === 'open-admissions' || action === 'close-admissions') {
      item.admissionStatus = action === 'open-admissions' ? 'Open' : 'Closed';
      await item.save();
    } else return res.status(400).json({ error: 'Unknown action', code: 'VALIDATION_ERROR' });
    if (termBefore) await termChanged(req, termBefore._id, planDates(termBefore));
    calendarChanged(req);
    const term = await Semester.findOne({ sessionId: item._id }).sort({ startDate: 1 }).lean();
    res.json({ item: { ...item.toObject(), term } });
  } catch (err) { next(err); }
}

async function createSession(req, res, next) {
  try {
    if (req.body?.season) return await createSeasonSession(req, res);
    const { name, startDate, endDate, status } = req.body || {};
    if (!name?.trim() || !startDate || !endDate) {
      return res.status(400).json({ error: 'Name, start date, and end date are required' });
    }
    const sessionId = await nextSimpleId(AcademicSession, 'sessionId', 'SES');
    const item = await AcademicSession.create({
      sessionId,
      name: name.trim(),
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      status: status || 'Upcoming',
    });
    res.status(201).json({ item });
  } catch (err) { next(err); }
}

async function updateSeasonSession(req, res, item) {
  const body = req.body || {};
  const season = body.season || item.season;
  const year = body.year || (body.startYear ? terms.yearFromAcademic(season, body.startYear) : item.year || terms.yearFromAcademic(season, item.startYear));
  if (!SEASON_CODE[season] || !year) return res.status(400).json({ error: 'Choose Fall or Spring and the year', code: 'VALIDATION_ERROR' });
  const { sessionId, name, startYear } = terms.identity(season, year);
  if (sessionId !== item.sessionId && (await AcademicSession.exists({ sessionId, _id: mongoose.trusted({ $ne: item._id }) }))) {
    return res.status(409).json({ error: `${name} already exists (${sessionId})`, code: 'DUPLICATE' });
  }
  // A term that has produced roll numbers keeps its identity: its code is part of every student's ID.
  if (sessionId !== item.sessionId && await User.exists({ admissionSessionId: item._id })) {
    return res.status(409).json({ error: 'Students were admitted in this term — its code cannot change', code: 'TERM_IN_USE' });
  }
  let term = await Semester.findOne({ sessionId: item._id }).sort({ startDate: 1 });
  if (!term) term = new Semester({ sessionId: item._id, semesterNumber: 1 });
  Object.assign(item, { season, year: Number(year), startYear, sessionId, name });
  if (body.startDate) item.startDate = new Date(body.startDate);
  if (body.endDate) item.endDate = new Date(body.endDate);
  if (body.status) item.status = body.status;
  if (body.description !== undefined) item.description = body.description;
  if (body.admissionStatus) item.admissionStatus = body.admissionStatus;
  if (item.endDate < item.startDate) return res.status(400).json({ error: 'The session must end after it starts', code: 'VALIDATION_ERROR' });
  const before = term.isNew ? null : planDates(term);
  Object.assign(term, { semesterId: sessionId, name, startDate: item.startDate, endDate: item.endDate, status: item.status });
  applyCalendar(term, termFieldsFrom(body));
  if (term.midtermEndWeek >= term.totalWeeks) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
  const early = examDateProblem(term);
  if (early) return res.status(400).json({ error: early.message, code: dateProblemCode(early) });
  await term.save();
  await item.save();
  await termChanged(req, term._id, before);
  calendarChanged(req);
  return res.json({ item: { ...item.toObject(), term: (await Semester.findById(term._id).lean()) || term.toObject() } });
}

async function updateSession(req, res, next) {
  try {
    const item = await AcademicSession.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Session not found' });
    // Fall/Spring sessions, and older free-named ones being given a season (they are upgraded in place).
    if (item.season || req.body?.season) return await updateSeasonSession(req, res, item);
    const { name, startDate, endDate, status } = req.body || {};
    if (name != null) item.name = name.trim();
    if (startDate) item.startDate = new Date(startDate);
    if (endDate) item.endDate = new Date(endDate);
    if (status) item.status = status;
    await item.save();
    res.json({ item });
  } catch (err) { next(err); }
}

async function deleteSession(req, res, next) {
  try {
    const item = await AcademicSession.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Session not found' });
    if (item.season) {
      // A Fall/Spring session and its term go together: archived when sections or offerings use them.
      const terms = await Semester.find({ sessionId: item._id }).select('_id').lean();
      const termIds = mongoose.trusted({ $in: terms.map((t) => t._id) });
      const used = await inUse([ClassSection, { semesterId: termIds }], [CourseOffering, { semesterId: termIds }], [User, { admissionSessionId: item._id }], [AdmissionBatch, { sessionId: item._id }], [ExamSchedule, { sessionId: item._id }]);
      if (used) {
        item.status = 'Archived';
        await item.save();
        await Semester.updateMany({ sessionId: item._id }, { status: 'Archived' });
        calendarChanged(req);
        return res.json({ item, archived: true, message: 'Session has students, sections or offerings — archived' });
      }
      await Semester.deleteMany({ sessionId: item._id });
      await item.deleteOne();
      calendarChanged(req);
      return res.json({ success: true });
    }
    const semis = await Semester.countDocuments({ sessionId: item._id });
    if (semis > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Session has semesters — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* End of session: students move to the next semester (services/sessionRollover). */
const rollover = require('../services/sessionRollover');
const { hasPermission } = require('../constants/permissions');

async function rolloverPreview(req, res, next) {
  try {
    const item = await AcademicSession.findById(req.params.id).lean();
    if (!item) return res.status(404).json({ error: 'Session not found' });
    if (!item.season) return res.status(400).json({ error: 'Only Fall/Spring sessions move students on. Edit it and choose Fall or Spring first.', code: 'VALIDATION_ERROR' });
    res.json({ ...(await rollover.previewRollover(item)), rolledOverAt: item.rolledOverAt, summary: item.rolloverSummary });
  } catch (err) { next(err); }
}

async function rolloverNow(req, res, next) {
  try {
    // Moving students changes their records, so it also needs the students right.
    if (!hasPermission(req.authUser, 'admin.students.manage')) return res.status(403).json({ error: 'You cannot promote students', code: 'MISSING_PERMISSION' });
    const item = await AcademicSession.findById(req.params.id).lean();
    if (!item) return res.status(404).json({ error: 'Session not found' });
    if (!item.season) return res.status(400).json({ error: 'Only Fall/Spring sessions move students on', code: 'VALIDATION_ERROR' });
    if (item.rolledOverAt) return res.status(409).json({ error: `${item.name} has already ended and its students moved on`, code: 'ALREADY_DONE' });
    const result = await rollover.rolloverSession(item._id, { io: req.app.get('io'), by: req.user.sub });
    if (result.skipped) return res.status(409).json({ error: result.reason, code: 'ALREADY_DONE' });
    calendarChanged(req);
    res.json(result);
  } catch (err) { next(err); }
}

async function listSemesters(req, res, next) {
  try {
    const q = {};
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.status) q.status = req.query.status;
    const items = await Semester.find(q).populate('sessionId', 'name sessionId').sort({ startDate: -1 }).lean();
    res.json({ items });
  } catch (err) { next(err); }
}

/** Academic-calendar fields of a semester body (only those present). */
function calendarFields(body) {
  const out = {};
  if (body.totalWeeks != null && body.totalWeeks !== '') out.totalWeeks = Number(body.totalWeeks);
  if (body.midtermEndWeek != null && body.midtermEndWeek !== '') out.midtermEndWeek = Number(body.midtermEndWeek);
  for (const k of ['classesStart', 'finalClassesStart', 'midtermExamStart', 'midtermExamEnd', 'finalExamStart', 'finalExamEnd']) if (body[k] !== undefined) out[k] = body[k] ? new Date(body[k]) : null;
  for (const k of ['holidays', 'prepDays']) {
    if (Array.isArray(body[k])) out[k] = body[k].filter((h) => h && h.date).map((h) => ({ date: new Date(`${String(h.date).slice(0, 10)}T00:00:00.000Z`), ...(h.name ? { name: String(h.name).trim() } : {}) }));
  }
  return out;
}

async function createSemester(req, res, next) {
  try {
    const {
      name, sessionId, semesterNumber, startDate, endDate, registrationStart, registrationEnd, status,
    } = req.body || {};
    if (!name?.trim() || !sessionId || !startDate || !endDate) {
      return res.status(400).json({ error: 'Name, session, and dates are required' });
    }
    const cal = calendarFields(req.body || {});
    if ((cal.midtermEndWeek || 7) >= (cal.totalWeeks || 14)) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
    const early = examDateProblem({ startDate, endDate, ...cal });
    if (early) return res.status(400).json({ error: early.message, code: dateProblemCode(early) });
    const semesterId = await nextSimpleId(Semester, 'semesterId', 'SEM');
    const item = await Semester.create({
      semesterId,
      name: name.trim(),
      sessionId,
      semesterNumber: Number(semesterNumber) || 1,
      startDate: new Date(startDate),
      endDate: new Date(endDate),
      registrationStart: registrationStart ? new Date(registrationStart) : null,
      registrationEnd: registrationEnd ? new Date(registrationEnd) : null,
      status: status || 'Upcoming',
      ...calendarFields(req.body || {}),
    });
    await termChanged(req, item._id);
    const populated = await Semester.findById(item._id).populate('sessionId', 'name sessionId').lean();
    calendarChanged(req);
    res.status(201).json({ item: populated });
  } catch (err) { next(err); }
}

async function updateSemester(req, res, next) {
  try {
    const item = await Semester.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Semester not found' });
    const body = req.body || {};
    const before = planDates(item);
    if (body.name != null) item.name = body.name.trim();
    if (body.sessionId) item.sessionId = body.sessionId;
    if (body.semesterNumber != null) item.semesterNumber = Number(body.semesterNumber) || 1;
    if (body.startDate) item.startDate = new Date(body.startDate);
    if (body.endDate) item.endDate = new Date(body.endDate);
    if (body.registrationStart !== undefined) {
      item.registrationStart = body.registrationStart ? new Date(body.registrationStart) : null;
    }
    if (body.registrationEnd !== undefined) {
      item.registrationEnd = body.registrationEnd ? new Date(body.registrationEnd) : null;
    }
    if (body.status) item.status = body.status;
    applyCalendar(item, calendarFields(body));
    if (item.midtermEndWeek >= item.totalWeeks) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
    if (item.endDate < item.startDate) return res.status(400).json({ error: 'The semester must end after it starts', code: 'VALIDATION_ERROR' });
    const early = examDateProblem(item);
    if (early) return res.status(400).json({ error: early.message, code: dateProblemCode(early) });
    await item.save();
    await termChanged(req, item._id, before);
    const populated = await Semester.findById(item._id).populate('sessionId', 'name sessionId').lean();
    calendarChanged(req);
    res.json({ item: populated });
  } catch (err) { next(err); }
}

async function deleteSemester(req, res, next) {
  try {
    const item = await Semester.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Semester not found' });
    const used = await ClassSection.countDocuments({ semesterId: item._id })
      + await CourseOffering.countDocuments({ semesterId: item._id });
    if (used > 0) {
      item.status = 'Archived';
      await item.save();
      calendarChanged(req);
      return res.json({ item, archived: true, message: 'Semester in use — archived' });
    }
    await item.deleteOne();
    calendarChanged(req);
    res.json({ success: true });
  } catch (err) { next(err); }
}

const sectionSplit = require('../services/sectionSplit');
const sectionFail = (res, err, next) => (err instanceof sectionSplit.SectionError
  ? res.status(err.status).json({ error: err.message, code: err.code })
  : next(err));

async function listSections(req, res, next) {
  try {
    const q = {};
    if (req.query.programId) q.programId = req.query.programId;
    else { const mine = await scope.programIdsOf(req.adminUser); if (mine) q.programId = inIds(mine); }
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.status) q.status = req.query.status;
    const items = await ClassSection.find(q)
      .populate('programId', 'name code')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .sort({ name: 1 })
      .lean();
    const counts = items.length ? await User.aggregate([
      { $match: { role: 'Student', status: 'Active', sectionId: mongoose.trusted({ $in: items.map((x) => x._id) }) } },
      { $group: { _id: '$sectionId', n: { $sum: 1 } } },
    ]) : [];
    const studentsOf = new Map(counts.map((c) => [String(c._id), c.n]));
    res.json({ items: items.map((x) => ({ ...x, students: studentsOf.get(String(x._id)) || 0 })) });
  } catch (err) { next(err); }
}

async function createSection(req, res, next) {
  try {
    const { name, programId, sessionId, semesterId, maxCapacity, status, semesterNumber, shift } = req.body || {};
    if (!name?.trim() || !programId || !sessionId || !semesterId) {
      return res.status(400).json({ error: 'Name, program, session, and semester are required' });
    }
    const clean = await sectionSplit.checkName(name, { programId, semesterId });
    const sectionId = await nextSimpleId(ClassSection, 'sectionId', 'SEC');
    const item = await ClassSection.create({
      sectionId,
      name: clean,
      programId,
      sessionId,
      semesterId,
      maxCapacity: Number(maxCapacity) || 50,
      semesterNumber: Number(semesterNumber) || 1,
      shift: shift || 'Regular',
      status: status || 'Active',
    });
    // The new section gets its semester's curriculum courses straight away.
    const synced = await autoEnroll.syncSection(item.toObject(), req.user.sub);
    const populated = await ClassSection.findById(item._id)
      .populate('programId', 'name code')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .lean();
    res.status(201).json({ item: populated, offeringsCreated: synced.created });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Section already exists for this program/semester' });
    sectionFail(res, err, next);
  }
}

async function updateSection(req, res, next) {
  try {
    const item = await ClassSection.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Section not found' });
    const body = req.body || {};
    if (body.name != null) item.name = body.name.trim();
    if (body.programId) item.programId = body.programId;
    if (body.sessionId) item.sessionId = body.sessionId;
    if (body.semesterId) item.semesterId = body.semesterId;
    if (body.maxCapacity != null) item.maxCapacity = Number(body.maxCapacity) || 50;
    if (body.semesterNumber != null) item.semesterNumber = Number(body.semesterNumber) || 1;
    if (body.shift && body.shift !== (item.shift || 'Regular')) {
      // Regular and weekend classes use different days and slots: classes already placed would end up outside them.
      const offerings = await CourseOffering.find({ $or: mongoose.trusted([{ sectionId: item._id }, { sectionIds: item._id }]) }).distinct('_id');
      const placed = await ClassSchedule.countDocuments({ offeringId: mongoose.trusted({ $in: offerings }) });
      if (placed) return res.status(409).json({ error: `${item.name} has ${placed} class${placed === 1 ? '' : 'es'} on the timetable. Remove ${placed === 1 ? 'it' : 'them'} before changing the shift.`, code: 'SHIFT_IN_USE' });
      item.shift = body.shift;
    }
    if (body.status) item.status = body.status;
    // Two sections of one program and term never share a name (case ignored).
    if (item.isModified('name') || item.isModified('programId') || item.isModified('semesterId')) item.name = await sectionSplit.checkName(item.name, item, [item._id]);
    const structural = item.isModified('programId') || item.isModified('semesterNumber') || item.isModified('semesterId') || item.isModified('status');
    await item.save();
    if (structural) await autoEnroll.syncSection(item.toObject(), req.user.sub);
    const populated = await ClassSection.findById(item._id)
      .populate('programId', 'name code')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .lean();
    res.json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Another section of this program and term has that name', code: 'NAME_TAKEN' });
    sectionFail(res, err, next);
  }
}

async function deleteSection(req, res, next) {
  try {
    const item = await ClassSection.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Section not found' });
    if (await inUse([CourseOffering, { $or: mongoose.trusted([{ sectionId: item._id }, { sectionIds: item._id }]) }], [User, { sectionId: item._id }], [CourseEnrollment, { sectionId: item._id }])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Section has students or offerings — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Divide / join sections (services/sectionSplit) ───────── */


async function sectionSplitPreview(req, res, next) {
  try {
    res.json(await sectionSplit.splitPreview(req.params.id, { order: req.query.order === 'name' ? 'name' : 'roll' }));
  } catch (err) { sectionFail(res, err, next); }
}

async function splitSection(req, res, next) {
  try {
    const actor = req.adminUser || null;
    const body = req.body || {};
    // Copying the teachers is an allocation: without that right the new section's courses start unassigned.
    const keepTeachers = body.keepTeachers !== false && hasPermission(actor, 'admin.allocation.manage');
    const result = await sectionSplit.splitSection({
      sectionId: req.params.id, moveCount: body.moveCount == null ? null : Number(body.moveCount),
      order: body.order === 'name' ? 'name' : 'roll', keepTeachers, keepName: body.keepName ?? null, newName: body.newName ?? null, actor,
    });
    res.status(201).json({ ...result, teachersCopied: keepTeachers });
  } catch (err) { sectionFail(res, err, next); }
}

async function joinSection(req, res, next) {
  try {
    res.json(await sectionSplit.joinSections({ sourceId: req.params.id, targetId: req.body.intoSectionId, name: req.body.name ?? null, actor: req.adminUser || null }));
  } catch (err) { sectionFail(res, err, next); }
}

/* ───────── Offerings / Allocation / Enrollment ───────── */

/**
 * Merged classes: an offering may be shared by several sections (sectionIds, the first is the primary sectionId).
 * Returns the cleaned list, or throws 409 SECTION_CONFLICT if a section already has this course in this semester.
 */
async function resolveOfferingSections(item, body, previousPrimary = null) {
  let list;
  if (Array.isArray(body.sectionIds)) list = body.sectionIds.filter(Boolean).map(String);
  else list = (item.sectionIds || []).map(String).filter((x) => body.sectionId === undefined || x !== String(previousPrimary));
  const primary = body.sectionId !== undefined ? (body.sectionId ? String(body.sectionId) : null) : (item.sectionId ? String(item.sectionId) : null);
  if (primary && !list.includes(primary)) list.unshift(primary);
  list = [...new Set(list)];
  if (list.length) {
    const found = await ClassSection.countDocuments({ _id: mongoose.trusted({ $in: list }) });
    if (found !== list.length) {
      const err = new Error('One or more sections were not found'); err.status = 400; err.code = 'VALIDATION_ERROR'; throw err;
    }
    const clash = await CourseOffering.findOne({
      _id: mongoose.trusted({ $ne: item._id }),
      catalogCourseId: item.catalogCourseId,
      semesterId: item.semesterId,
      status: mongoose.trusted({ $nin: ['Cancelled', 'Archived'] }),
      $or: [{ sectionId: mongoose.trusted({ $in: list }) }, { sectionIds: mongoose.trusted({ $in: list }) }],
    }).select('offeringId');
    if (clash) {
      const err = new Error(`A selected section already takes this course this semester (offering ${clash.offeringId})`);
      err.status = 409; err.code = 'SECTION_CONFLICT'; throw err;
    }
  }
  item.sectionIds = list;
  item.sectionId = list[0] || null;
}


async function listOfferings(req, res, next) {
  try {
    const q = {};
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.programId) q.programId = req.query.programId;
    if (req.query.sectionId) q.$or = mongoose.trusted([{ sectionId: req.query.sectionId }, { sectionIds: req.query.sectionId }]);
    if (req.query.catalogCourseId) q.catalogCourseId = req.query.catalogCourseId;
    // 'open' hides cancelled and archived offerings, e.g. the courses of a section that was joined into another.
    if (req.query.status === 'open') q.status = mongoose.trusted({ $nin: ['Cancelled', 'Archived'] });
    else if (req.query.status) q.status = req.query.status;
    const and = await offeringConditions(req.query);
    const area = await scope.offeringFilter(req.adminUser);
    if (area) and.push(area);
    if (and.length) q.$and = mongoose.trusted(and);
    const query = CourseOffering.find(q)
      .populate('catalogCourseId', 'code title courseId creditHours facultyId departmentId')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code departmentId')
      .populate('sectionId', 'name semesterNumber')
      .populate('sectionIds', 'name semesterNumber')
      .populate('teacherId', 'name email')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    res.json(await listPage(query, req.query));
  } catch (err) { next(err); }
}

async function createOffering(req, res, next) {
  try {
    const {
      catalogCourseId, sessionId, semesterId, programId, sectionId, teacherId, teachingType, scheduleNote, status,
    } = req.body || {};
    if (teacherId && !(await User.exists({ _id: teacherId, role: 'Teacher' }))) {
      return res.status(400).json({ error: 'Teacher user not found', code: 'VALIDATION_ERROR' });
    }
    if (!catalogCourseId || !sessionId || !semesterId) {
      return res.status(400).json({ error: 'Catalog course, session, and semester are required' });
    }
    const catalog = await CatalogCourse.findById(catalogCourseId);
    if (!catalog) return res.status(400).json({ error: 'Catalog course not found' });
    // Same rules as Teacher Course Assignment: active teacher of the course's faculty/department, workload limit.
    const check = teacherId ? await teacherAcademics.checkAssignable({
      teacherId, catalog, actor: req.authUser, override: req.body.overrideWorkload === true, reason: req.body.overrideReason,
    }) : null;
    const offeringId = await nextSimpleId(CourseOffering, 'offeringId', 'OFF');
    const item = new CourseOffering({
      offeringId,
      catalogCourseId,
      sessionId,
      semesterId,
      programId: programId || null,
      sectionId: sectionId || null,
      teacherId: teacherId || null,
      teachingType: teachingType || 'Theory',
      scheduleNote: (scheduleNote || '').trim(),
      status: status || 'Planned',
    });
    await resolveOfferingSections(item, req.body || {});
    if (teacherId) {
      item.lmsCourseId = await ensureLmsCourse(item, catalog, teacherId);
      item.status = status || 'Active';
    }
    await item.save();
    if (teacherId) await teacherAcademics.recordPrimary(item, teacherId, req.authUser, check?.workloadOverride);
    const synced = await autoEnroll.syncOffering(item.toObject(), req.user.sub);
    const populated = await CourseOffering.findById(item._id)
      .populate('catalogCourseId', 'code title courseId creditHours')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .populate('sectionIds', 'name')
      .populate('teacherId', 'name email')
      .lean();
    res.status(201).json({ item: populated, enrolled: synced.added });
  } catch (err) {
    if (err instanceof teacherAcademics.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    if (err.code === 11000) return res.status(409).json({ error: 'Offering already exists for this course/section/semester', code: 'SECTION_CONFLICT' });
    next(err);
  }
}

async function updateOffering(req, res, next) {
  try {
    const item = await CourseOffering.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Offering not found' });
    const body = req.body || {};
    const previousPrimary = item.sectionId;
    const previousTeacher = item.teacherId ? String(item.teacherId) : null;
    if (item.mergedClassId) {
      const changing = ['catalogCourseId', 'sessionId', 'semesterId', 'teacherId'].filter((k) => body[k] !== undefined && String(body[k] || '') !== String(item[k] || ''));
      if (body.status !== undefined && !['Planned', 'Active'].includes(body.status)) changing.push('status');
      const mc = changing.length ? await mergedClasses.activeMergeOf(item) : null;
      if (mc) {
        return res.status(409).json({
          error: `This offering is taught in merged class ${mc.mergedClassCode}. Unmerge it first to change its ${changing.join(', ').replace('catalogCourseId', 'course').replace('teacherId', 'teacher').replace('semesterId', 'term').replace('sessionId', 'year')}.`,
          code: 'MERGED_CLASS', mergedClassId: mc._id,
        });
      }
    }
    ['catalogCourseId', 'sessionId', 'semesterId', 'programId', 'sectionId', 'teacherId', 'teachingType', 'status'].forEach((k) => {
      if (body[k] !== undefined) item[k] = body[k] || null;
    });
    if (body.scheduleNote != null) item.scheduleNote = body.scheduleNote.trim();
    if (body.teacherId && !(await User.exists({ _id: body.teacherId, role: 'Teacher' }))) {
      return res.status(400).json({ error: 'Teacher user not found', code: 'VALIDATION_ERROR' });
    }
    const teacherChanged = body.teacherId !== undefined && String(body.teacherId || '') !== String(previousTeacher || '');
    let check = null;
    if (teacherChanged && body.teacherId) {
      const catalogForCheck = await CatalogCourse.findById(item.catalogCourseId);
      check = await teacherAcademics.checkAssignable({
        teacherId: body.teacherId, catalog: catalogForCheck, actor: req.authUser, override: body.overrideWorkload === true, reason: body.overrideReason,
      });
    }
    await resolveOfferingSections(item, body, previousPrimary);
    if (item.teacherId) {
      const catalog = await CatalogCourse.findById(item.catalogCourseId);
      item.lmsCourseId = await ensureLmsCourse(item, catalog, item.teacherId);
    }
    await item.save();
    if (teacherChanged) {
      await teacherAcademics.recordPrimary(item, body.teacherId || null, req.authUser, check?.workloadOverride);
      if (previousTeacher && item.lmsCourseId && previousTeacher !== String(item.teacherId || '')) {
        await User.findByIdAndUpdate(previousTeacher, { $pull: { teachingCourses: item.lmsCourseId } });
      }
    }
    const synced = await autoEnroll.syncOffering(item.toObject(), req.user.sub);
    const populated = await CourseOffering.findById(item._id)
      .populate('catalogCourseId', 'code title courseId creditHours')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .populate('sectionIds', 'name')
      .populate('teacherId', 'name email')
      .lean();
    res.json({ item: populated, enrolled: synced.added, dropped: synced.dropped });
  } catch (err) {
    if (err instanceof teacherAcademics.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    if (err.code === 11000) return res.status(409).json({ error: 'Offering already exists for this course/section/semester', code: 'SECTION_CONFLICT' });
    next(err);
  }
}

async function deleteOffering(req, res, next) {
  try {
    const item = await CourseOffering.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Offering not found' });
    // Finished courses count too: their enrollments are Completed, and results, exams and attendance point here.
    const mine = { offeringId: item._id };
    if (item.mergedClassId || await inUse([CourseEnrollment, mine], [CourseAllocation, mine], [CourseResult, mine], [Exam, mine], [ClassAttendance, mine], [MakeupRequest, mine], [ClassSchedule, mine])) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Offering has students, a teacher or records — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

async function listAllocations(req, res, next) {
  try {
    const q = {};
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.teacherId) q.teacherId = req.query.teacherId;
    if (req.query.status) q.status = req.query.status;
    const mine = await scope.offeringIdsOf(req.adminUser);
    if (mine) q.offeringId = inIds(mine);
    const query = CourseAllocation.find(q)
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('teacherId', 'name email')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    res.json(await listPage(query, req.query));
  } catch (err) { next(err); }
}

async function createAllocation(req, res, next) {
  try {
    const {
      offeringId, teacherId, teachingType, scheduleNote, instructorRole, overrideWorkload, overrideReason,
    } = req.body || {};
    if (!offeringId || !teacherId) {
      return res.status(400).json({ error: 'Offering and teacher are required' });
    }
    const { allocation } = await teacherAcademics.assignTeacher({
      offeringId, teacherId, role: instructorRole, override: overrideWorkload === true, reason: overrideReason,
      actor: req.authUser, teachingType, scheduleNote,
    });
    const populated = await CourseAllocation.findById(allocation._id)
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('teacherId', 'name email')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .lean();
    res.status(201).json({ item: populated });
  } catch (err) {
    if (err instanceof teacherAcademics.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code, ...err.extra });
    next(err);
  }
}

async function deleteAllocation(req, res, next) {
  try {
    const item = await teacherAcademics.cancelAssignment(req.params.id, req.user.sub);
    res.json({ item });
  } catch (err) {
    if (err instanceof teacherAcademics.AssignmentError) return res.status(err.status).json({ error: err.message, code: err.code });
    next(err);
  }
}

async function listEnrollments(req, res, next) {
  try {
    const q = {};
    if (req.query.studentId) q.studentId = req.query.studentId;
    if (req.query.offeringId) q.offeringId = req.query.offeringId;
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      const users = await User.find({
        role: 'Student',
        $or: mongoose.trusted([{ name: r }, { email: r }]),
      }).select('_id').lean();
      q.studentId = mongoose.trusted({ $in: users.map((u) => u._id) });
    }
    if (!req.query.offeringId) {
      const mine = await scope.offeringIdsOf(req.adminUser);
      if (mine) q.offeringId = inIds(mine);
    }
    // A university has thousands of enrollments: the page asks for one page at a time.
    const query = CourseEnrollment.find(q)
      .populate('studentId', 'name email')
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    res.json(await listPage(query, req.query));
  } catch (err) { next(err); }
}

async function createEnrollment(req, res, next) {
  try {
    const { studentId, offeringId, sessionId, semesterId, programId, sectionId } = req.body || {};
    if (!studentId || !offeringId) {
      return res.status(400).json({ error: 'Student and offering are required' });
    }
    const student = await User.findOne({ _id: studentId, role: 'Student' });
    if (!student) return res.status(400).json({ error: 'Student not found' });
    const offering = await CourseOffering.findById(offeringId);
    if (!offering) return res.status(404).json({ error: 'Offering not found' });

    const offeringSections = (offering.sectionIds?.length ? offering.sectionIds : [offering.sectionId]).filter(Boolean).map(String);
    if (sectionId && offeringSections.length && !offeringSections.includes(String(sectionId))) {
      return res.status(400).json({ error: 'That section does not take this offering', code: 'VALIDATION_ERROR' });
    }
    const existing = await CourseEnrollment.findOne({ studentId, offeringId, status: 'Enrolled' });
    if (existing) return res.status(409).json({ error: 'Student already enrolled in this offering' });

    const enrollmentId = await nextSimpleId(CourseEnrollment, 'enrollmentId', 'ENR');
    const item = await CourseEnrollment.create({
      enrollmentId,
      studentId,
      offeringId,
      sessionId: sessionId || offering.sessionId,
      semesterId: semesterId || offering.semesterId,
      programId: programId || offering.programId,
      sectionId: sectionId || offering.sectionId,
      status: 'Enrolled',
      enrolledBy: req.user.sub,
    });

    await mergedClasses.syncStudent(offering, studentId, true);
    if (offering.lmsCourseId) {
      await Course.findByIdAndUpdate(offering.lmsCourseId, {
        $addToSet: { enrolledStudents: studentId },
      });
      await User.findByIdAndUpdate(studentId, {
        $addToSet: { enrolledCourses: offering.lmsCourseId },
      });
    }

    const populated = await CourseEnrollment.findById(item._id)
      .populate('studentId', 'name email')
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .lean();
    res.status(201).json({ item: populated });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Duplicate enrollment' });
    next(err);
  }
}

async function dropEnrollment(req, res, next) {
  try {
    const item = await CourseEnrollment.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Enrollment not found' });
    item.status = 'Dropped';
    await item.save();
    const offering = await CourseOffering.findById(item.offeringId);
    if (offering) await mergedClasses.syncStudent(offering, item.studentId, false);
    if (offering?.lmsCourseId) {
      await Course.findByIdAndUpdate(offering.lmsCourseId, {
        $pull: { enrolledStudents: item.studentId },
      });
      await User.findByIdAndUpdate(item.studentId, {
        $pull: { enrolledCourses: offering.lmsCourseId },
      });
    }
    res.json({ item });
  } catch (err) { next(err); }
}

const STUDENT_LOOKUP = ['admin.students.view', 'admin.students.manage', 'admin.users.view', 'admin.enrollment.view', 'admin.enrollment.manage', 'exam.transcripts.view', 'exam.marks.view', 'dept.students.view', 'dept.students.manage'];

async function academicLookups(req, res, next) {
  try {
    const me = req.adminUser;
    // A Dean or Coordinator chooses only from their own part of the university.
    const [myFaculties, myPrograms, myTeachers, myStudents] = await Promise.all([scope.facultyIdsOf(me), scope.programIdsOf(me), scope.teacherIdsOf(me), scope.studentFilter(me)]);
    const only = (field, ids) => (ids ? { [field]: inIds(ids) } : {});
    // Student names and emails only for accounts that work with students.
    const seesStudents = hasPermission(me, ...STUDENT_LOOKUP);
    const [faculties, departments, programs, sessions, semesters, sections, teachers, students, courses] = await Promise.all([
      AcademicFaculty.find({ status: 'Active', ...only('_id', myFaculties) }).select('name code facultyId').sort({ name: 1 }).lean(),
      Department.find({ status: 'Active', ...scope.deptFilter(me, '_id') }).select('name code facultyId departmentId').sort({ name: 1 }).lean(),
      DegreeProgram.find({ status: 'Active', ...scope.deptFilter(me) }).select('name code departmentId programId totalSemesters').sort({ name: 1 }).lean(),
      AcademicSession.find({ status: mongoose.trusted({ $in: ['Upcoming', 'Active'] }) }).select('name sessionId').sort({ startDate: -1 }).lean(),
      Semester.find({ status: mongoose.trusted({ $in: ['Upcoming', 'Active'] }) }).select('name sessionId semesterId').sort({ startDate: -1 }).lean(),
      ClassSection.find({ status: 'Active', ...only('programId', myPrograms) }).select('name programId sessionId semesterId sectionId semesterNumber shift').sort({ name: 1 }).lean(),
      User.find({ role: 'Teacher', status: mongoose.trusted({ $in: ['Active', 'Inactive'] }), ...only('_id', myTeachers) }).select('name email status departmentId').sort({ name: 1 }).lean(),
      !seesStudents ? [] : User.find({ role: 'Student', status: mongoose.trusted({ $in: ['Active', 'Inactive'] }), ...myStudents }).select('name email').sort({ name: 1 }).lean(),
      CatalogCourse.find({ status: 'Active', ...scope.deptFilter(me) }).select('code title courseId departmentId facultyId creditHours').sort({ code: 1 }).lean(),
    ]);
    // The departments whose courses each teacher may take, so that lists offer only teachers who can be assigned.
    const profiles = new Map((await FacultyMember.find({ userId: inIds(teachers.map((x) => x._id)) }).select('userId facultyDepartmentAssignments').lean()).map((p) => [String(p.userId), p]));
    const teachersOut = teachers.map(({ departmentId, ...x }) => ({ ...x, departmentIds: teacherAcademics.teacherPairs(profiles.get(String(x._id)), { departmentId }).map((p) => p.departmentId) }));
    res.json({ faculties, departments, programs, sessions, semesters, sections, teachers: teachersOut, students, courses });
  } catch (err) { next(err); }
}

module.exports = {
  listFaculties, createFaculty, updateFaculty, deleteFaculty,
  listDepartments, createDepartment, updateDepartment, deleteDepartment,
  listPrograms, createProgram, updateProgram, deleteProgram,
  listCatalogCourses, getCatalogCourse, createCatalogCourse, updateCatalogCourse,
  archiveCatalogCourse, duplicateCatalogCourse, deleteCatalogCourse,
  listSessions, generateTerms, sessionAction, createSession, updateSession, deleteSession, rolloverPreview, rolloverNow,
  listSemesters, createSemester, updateSemester, deleteSemester,
  listSections, createSection, updateSection, deleteSection, sectionSplitPreview, splitSection, joinSection,
  listOfferings, createOffering, updateOffering, deleteOffering,
  listAllocations, createAllocation, deleteAllocation,
  listEnrollments, createEnrollment, dropEnrollment,
  academicLookups,
};
