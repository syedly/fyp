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
const User = require('../models/User');
const { nextCodedId, nextSimpleId } = require('../services/idGen');
const autoEnroll = require('../services/autoEnroll');
const mergedClasses = require('../services/mergedClasses');
const { calendarChanged } = require('../services/calendarBus');

function escapeRegex(s = '') {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function deptScopeFilter(req) {
  if (req.adminUser?.adminType === 'DepartmentCoordinator' && req.adminUser.departmentId) {
    return { departmentId: req.adminUser.departmentId };
  }
  return {};
}

/* ───────── Faculties ───────── */

async function listFaculties(req, res, next) {
  try {
    const q = {};
    if (req.query.status) q.status = req.query.status;
    if (req.query.search) {
      const r = new RegExp(escapeRegex(req.query.search), 'i');
      q.$or = mongoose.trusted([{ name: r }, { code: r }, { facultyId: r }, { deanName: r }]);
    }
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
    const deps = await Department.countDocuments({ facultyId: item._id });
    if (deps > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Faculty has departments — archived instead of deleted' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Departments ───────── */

async function listDepartments(req, res, next) {
  try {
    const q = { ...deptScopeFilter(req) };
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
    const programs = await DegreeProgram.countDocuments({ departmentId: item._id });
    if (programs > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Department has programs — archived' });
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
    if (req.adminUser?.adminType === 'DepartmentCoordinator' && req.adminUser.departmentId) {
      q.departmentId = req.adminUser.departmentId;
    }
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
    const linked = await CatalogCourse.countDocuments({ programIds: item._id });
    const sections = await ClassSection.countDocuments({ programId: item._id });
    if (linked > 0 || sections > 0) {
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
    Object.assign(q, deptScopeFilter(req));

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
    durationWeeks: Number(body.durationWeeks) || 16,
    prerequisites: Array.isArray(body.prerequisites) ? body.prerequisites.filter(Boolean) : [],
    learningOutcomes: Array.isArray(body.learningOutcomes)
      ? body.learningOutcomes.map((s) => String(s).trim()).filter(Boolean)
      : [],
    objectives: (body.objectives || '').trim(),
    recommendedBooks: (body.recommendedBooks || '').trim(),
    referenceMaterials: (body.referenceMaterials || '').trim(),
    status: body.status || 'Active',
  };
}

async function createCatalogCourse(req, res, next) {
  try {
    const data = parseCourseBody(req.body);
    if (!data.code || !data.title || !data.facultyId || !data.departmentId) {
      return res.status(400).json({ error: 'Code, title, faculty, and department are required' });
    }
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
    const offerings = await CourseOffering.countDocuments({ catalogCourseId: item._id });
    if (offerings > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Course has offerings — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
}

/* ───────── Sessions / Semesters / Sections ───────── */

// Fall / Spring terms: the ID (F27) and name (Fall 2027) come from the season and the calendar year (services/academicTerms).
const terms = require('../services/academicTerms');
const termGen = require('../services/termGenerator');
const SEASON_CODE = { Fall: 'F', Spring: 'S' };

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
      s.term = term ? { ...term, sections: count(sections, term._id), offerings: count(offerings, term._id) } : null;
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
    calendarChanged(req);
    return res.status(201).json({ item: { ...session.toObject(), term: term.toObject() } });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    throw err;
  }
}

/** Generate the next terms (Upcoming, never activated automatically) — Super Admin / sessions.create. */
async function generateTerms(req, res, next) {
  try {
    const { created, skipped } = await termGen.generateTerms(req.body?.count || 1);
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
  Object.assign(term, { semesterId: sessionId, name, startDate: item.startDate, endDate: item.endDate, status: item.status }, termFieldsFrom(body));
  if (term.midtermEndWeek >= term.totalWeeks) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
  await term.save();
  await item.save();
  calendarChanged(req);
  return res.json({ item: { ...item.toObject(), term: term.toObject() } });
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
      const used = await ClassSection.countDocuments({ semesterId: termIds }) + await CourseOffering.countDocuments({ semesterId: termIds });
      if (used > 0) {
        item.status = 'Archived';
        await item.save();
        await Semester.updateMany({ sessionId: item._id }, { status: 'Archived' });
        calendarChanged(req);
        return res.json({ item, archived: true, message: 'Session has sections or offerings — archived' });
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
  for (const k of ['midtermExamStart', 'midtermExamEnd', 'finalExamStart', 'finalExamEnd']) if (body[k] !== undefined) out[k] = body[k] ? new Date(body[k]) : null;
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
    Object.assign(item, calendarFields(body));
    if (item.midtermEndWeek >= item.totalWeeks) return res.status(400).json({ error: 'The midterm period must end before the last week', code: 'VALIDATION_ERROR' });
    if (item.endDate < item.startDate) return res.status(400).json({ error: 'The semester must end after it starts', code: 'VALIDATION_ERROR' });
    await item.save();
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

async function listSections(req, res, next) {
  try {
    const q = {};
    if (req.query.programId) q.programId = req.query.programId;
    if (req.query.sessionId) q.sessionId = req.query.sessionId;
    if (req.query.semesterId) q.semesterId = req.query.semesterId;
    if (req.query.status) q.status = req.query.status;
    const items = await ClassSection.find(q)
      .populate('programId', 'name code')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .sort({ name: 1 })
      .lean();
    res.json({ items });
  } catch (err) { next(err); }
}

async function createSection(req, res, next) {
  try {
    const { name, programId, sessionId, semesterId, maxCapacity, status, semesterNumber, shift } = req.body || {};
    if (!name?.trim() || !programId || !sessionId || !semesterId) {
      return res.status(400).json({ error: 'Name, program, session, and semester are required' });
    }
    const sectionId = await nextSimpleId(ClassSection, 'sectionId', 'SEC');
    const item = await ClassSection.create({
      sectionId,
      name: name.trim(),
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
    next(err);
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
    if (body.shift) item.shift = body.shift;
    if (body.status) item.status = body.status;
    const structural = item.isModified('programId') || item.isModified('semesterNumber') || item.isModified('semesterId') || item.isModified('status');
    await item.save();
    if (structural) await autoEnroll.syncSection(item.toObject(), req.user.sub);
    const populated = await ClassSection.findById(item._id)
      .populate('programId', 'name code')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .lean();
    res.json({ item: populated });
  } catch (err) { next(err); }
}

async function deleteSection(req, res, next) {
  try {
    const item = await ClassSection.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Section not found' });
    const used = await CourseOffering.countDocuments({ $or: mongoose.trusted([{ sectionId: item._id }, { sectionIds: item._id }]) });
    if (used > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Section has offerings — archived' });
    }
    await item.deleteOne();
    res.json({ success: true });
  } catch (err) { next(err); }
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
    if (req.query.status) q.status = req.query.status;
    // Faculty / department / semester number come along so the page can filter (e.g. BSCS → semester 1).
    const items = await CourseOffering.find(q)
      .populate('catalogCourseId', 'code title courseId creditHours facultyId departmentId')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code departmentId')
      .populate('sectionId', 'name semesterNumber')
      .populate('sectionIds', 'name semesterNumber')
      .populate('teacherId', 'name email')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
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
    const enrolled = await CourseEnrollment.countDocuments({ offeringId: item._id, status: 'Enrolled' });
    if (enrolled > 0) {
      item.status = 'Archived';
      await item.save();
      return res.json({ item, archived: true, message: 'Offering has enrollments — archived' });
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
    const items = await CourseAllocation.find(q)
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('teacherId', 'name email')
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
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
    const items = await CourseEnrollment.find(q)
      .populate('studentId', 'name email')
      .populate({ path: 'offeringId', populate: { path: 'catalogCourseId', select: 'code title' } })
      .populate('sessionId', 'name')
      .populate('semesterId', 'name')
      .populate('programId', 'name code')
      .populate('sectionId', 'name')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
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

async function academicLookups(req, res, next) {
  try {
    const [faculties, departments, programs, sessions, semesters, sections, teachers, students, courses] = await Promise.all([
      AcademicFaculty.find({ status: 'Active' }).select('name code facultyId').sort({ name: 1 }).lean(),
      Department.find({ status: 'Active' }).select('name code facultyId departmentId').sort({ name: 1 }).lean(),
      DegreeProgram.find({ status: 'Active' }).select('name code departmentId programId totalSemesters').sort({ name: 1 }).lean(),
      AcademicSession.find({ status: mongoose.trusted({ $in: ['Upcoming', 'Active'] }) }).select('name sessionId').sort({ startDate: -1 }).lean(),
      Semester.find({ status: mongoose.trusted({ $in: ['Upcoming', 'Active'] }) }).select('name sessionId semesterId').sort({ startDate: -1 }).lean(),
      ClassSection.find({ status: 'Active' }).select('name programId sessionId semesterId sectionId semesterNumber shift').sort({ name: 1 }).lean(),
      User.find({ role: 'Teacher', status: mongoose.trusted({ $in: ['Active', 'Inactive'] }) }).select('name email').sort({ name: 1 }).lean(),
      User.find({ role: 'Student', status: mongoose.trusted({ $in: ['Active', 'Inactive'] }) }).select('name email').sort({ name: 1 }).lean(),
      CatalogCourse.find({ status: 'Active' }).select('code title courseId departmentId facultyId creditHours').sort({ code: 1 }).lean(),
    ]);
    res.json({ faculties, departments, programs, sessions, semesters, sections, teachers, students, courses });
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
  listSections, createSection, updateSection, deleteSection,
  listOfferings, createOffering, updateOffering, deleteOffering,
  listAllocations, createAllocation, deleteAllocation,
  listEnrollments, createEnrollment, dropEnrollment,
  academicLookups,
};
