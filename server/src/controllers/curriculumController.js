/**
 * Curriculum (scheme of studies) per degree program: semester 1..N and the catalog courses taught in each.
 * Also "offer a semester": create the course offerings of one class section from its program's curriculum.
 */
const mongoose = require('mongoose');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const ProgramCourse = require('../models/ProgramCourse');
const ClassSection = require('../models/ClassSection');
const CourseOffering = require('../models/CourseOffering');
const autoEnroll = require('../services/autoEnroll');

const t = mongoose.trusted;
const fail = (res, status, error, code) => res.status(status).json({ error, code });

const COURSE_FIELDS = 'code title creditHours courseType status departmentId';

async function list(req, res, next) {
  try {
    const program = await DegreeProgram.findById(req.query.programId).populate('departmentId', 'name code').lean();
    if (!program) return fail(res, 404, 'Program not found', 'NOT_FOUND');
    const rows = await ProgramCourse.find({ programId: program._id }).populate('catalogCourseId', COURSE_FIELDS)
      .sort({ semesterNumber: 1, sortOrder: 1 }).lean();
    const total = Math.max(program.totalSemesters || 8, ...rows.map((r) => r.semesterNumber));
    const semesters = Array.from({ length: total }, (_, i) => {
      const courses = rows.filter((r) => r.semesterNumber === i + 1 && r.catalogCourseId).map((r) => ({
        _id: r._id, courseType: r.courseType, status: r.status, sortOrder: r.sortOrder,
        course: { _id: r.catalogCourseId._id, code: r.catalogCourseId.code, title: r.catalogCourseId.title, creditHours: r.catalogCourseId.creditHours },
      }));
      return { number: i + 1, courses, credits: courses.filter((c) => c.status === 'Active').reduce((n, c) => n + (c.course.creditHours || 0), 0) };
    });
    res.json({
      program: { _id: program._id, name: program.name, code: program.code, department: program.departmentId?.name || '', totalSemesters: program.totalSemesters },
      semesters,
      totalCredits: semesters.reduce((n, s) => n + s.credits, 0),
    });
  } catch (err) { next(err); }
}

async function add(req, res, next) {
  try {
    const { programId, semesterNumber, catalogCourseId, courseType } = req.body;
    const [program, course] = await Promise.all([DegreeProgram.findById(programId).select('totalSemesters').lean(), CatalogCourse.findById(catalogCourseId).select('courseType').lean()]);
    if (!program) return fail(res, 400, 'Program not found', 'VALIDATION_ERROR');
    if (!course) return fail(res, 400, 'Course not found', 'VALIDATION_ERROR');
    if (semesterNumber > (program.totalSemesters || 8)) return fail(res, 400, `This program has ${program.totalSemesters} semesters`, 'VALIDATION_ERROR');
    const sortOrder = await ProgramCourse.countDocuments({ programId, semesterNumber });
    const item = await ProgramCourse.create({ programId, semesterNumber, catalogCourseId, courseType: courseType || course.courseType || 'Core', sortOrder });
    await CatalogCourse.updateOne({ _id: catalogCourseId }, { $addToSet: { programIds: programId } });
    // Running sections of that program semester get the course, and their students are enrolled.
    const synced = await autoEnroll.syncProgramSemester(programId, semesterNumber, req.user.sub);
    res.status(201).json({ item, synced });
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, 'This course is already in the program', 'ALREADY_IN_PROGRAM');
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const item = await ProgramCourse.findById(req.params.id);
    if (!item) return fail(res, 404, 'Curriculum entry not found', 'NOT_FOUND');
    const { semesterNumber, courseType, status } = req.body;
    if (semesterNumber != null) {
      const program = await DegreeProgram.findById(item.programId).select('totalSemesters').lean();
      if (semesterNumber > (program?.totalSemesters || 8)) return fail(res, 400, `This program has ${program?.totalSemesters} semesters`, 'VALIDATION_ERROR');
      item.semesterNumber = semesterNumber;
    }
    if (courseType) item.courseType = courseType;
    if (status) item.status = status;
    const grows = item.status === 'Active' && (item.isModified('semesterNumber') || item.isModified('status'));
    await item.save();
    const synced = grows ? await autoEnroll.syncProgramSemester(item.programId, item.semesterNumber, req.user.sub) : null;
    res.json({ item, synced });
  } catch (err) { next(err); }
}

async function remove(req, res, next) {
  try {
    const item = await ProgramCourse.findByIdAndDelete(req.params.id);
    if (!item) return fail(res, 404, 'Curriculum entry not found', 'NOT_FOUND');
    await CatalogCourse.updateOne({ _id: item.catalogCourseId }, { $pull: { programIds: item.programId } });
    res.json({ ok: true });
  } catch (err) { next(err); }
}

/** Create the planned offerings of a section for its program semester; courses already offered to it are skipped. */
async function offerSemester(req, res, next) {
  try {
    const section = await ClassSection.findById(req.body.sectionId).lean();
    if (!section) return fail(res, 400, 'Section not found', 'VALIDATION_ERROR');
    const semesterId = req.body.semesterId || section.semesterId;
    if (!(await ProgramCourse.exists({ programId: section.programId, semesterNumber: section.semesterNumber || 1, status: 'Active' }))) {
      return fail(res, 400, `No curriculum courses for semester ${section.semesterNumber || 1} of this program`, 'EMPTY_CURRICULUM');
    }
    const { created, total } = await autoEnroll.offerSectionCurriculum({ ...section, status: 'Active' }, semesterId);
    // Students already in the section are enrolled in the new offerings.
    const offerings = await CourseOffering.find({ semesterId, $or: [{ sectionId: section._id }, { sectionIds: section._id }], status: t({ $in: autoEnroll.LIVE }) }).lean();
    let enrolled = 0;
    for (const o of offerings) enrolled += (await autoEnroll.syncOffering(o, req.user.sub)).added;
    res.status(created ? 201 : 200).json({ created, skipped: total - created, semesterNumber: section.semesterNumber || 1, enrolled });
  } catch (err) { next(err); }
}

module.exports = { list, add, update, remove, offerSemester };
