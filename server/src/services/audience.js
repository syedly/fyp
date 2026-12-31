/**
 * Who belongs to which department, for department announcements.
 * - Student: User.departmentId, or the department of the program of any active enrollment.
 * - Teacher: User.departmentId, or the department of the catalog course of any offering they teach.
 * - Admin: the departments of a Coordinator or Dean.
 */
const mongoose = require('mongoose');
const User = require('../models/User');
const CourseEnrollment = require('../models/CourseEnrollment');
const CourseOffering = require('../models/CourseOffering');
const DegreeProgram = require('../models/DegreeProgram');
const CatalogCourse = require('../models/CatalogCourse');
const Department = require('../models/Department');

const { scopeDepts } = require('./adminScope');

const t = mongoose.trusted;
const ACTIVE_ENROLLMENT = ['Enrolled', 'Completed'];
const ACTIVE_OFFERING = ['Planned', 'Active'];

async function departmentsOf(user) {
  const ids = new Set(scopeDepts(user) || []);
  if (user.departmentId) ids.add(String(user.departmentId));
  if (user.role === 'Student') {
    const programIds = await CourseEnrollment.distinct('programId', { studentId: user._id, status: t({ $in: ACTIVE_ENROLLMENT }) });
    const progs = await DegreeProgram.find({ _id: t({ $in: programIds.filter(Boolean) }) }).select('departmentId').lean();
    progs.forEach((p) => ids.add(String(p.departmentId)));
  } else if (user.role === 'Teacher') {
    const catIds = await CourseOffering.distinct('catalogCourseId', { teacherId: user._id, status: t({ $in: ACTIVE_OFFERING }) });
    const cats = await CatalogCourse.find({ _id: t({ $in: catIds }) }).select('departmentId').lean();
    cats.forEach((c) => ids.add(String(c.departmentId)));
  }
  return [...ids];
}

const ROLE_OF_AUDIENCE = { students: ['Student'], teachers: ['Teacher'], staff: ['Admin'], all: ['Student', 'Teacher', 'Admin'] };
const AUDIENCE_OF_ROLE = { Student: 'students', Teacher: 'teachers', Admin: 'staff' };

/** User ids who should be notified about a university / office / department announcement. */
async function recipientsOf(a) {
  const roles = ROLE_OF_AUDIENCE[a.audience] || ROLE_OF_AUDIENCE.all;
  if (a.scope !== 'department') {
    const users = await User.find({ role: t({ $in: roles }), status: 'Active' }).select('_id').lean();
    return users.map((u) => u._id);
  }
  const dep = a.departmentId;
  const ids = new Set();
  const direct = await User.find({ role: t({ $in: roles }), status: 'Active', departmentId: dep }).select('_id').lean();
  direct.forEach((u) => ids.add(String(u._id)));
  if (roles.includes('Admin')) {
    const facultyId = await Department.findById(dep).select('facultyId').lean();
    const deans = facultyId ? await User.find({ role: 'Admin', adminType: 'FacultyDean', status: 'Active', facultyId: facultyId.facultyId }).distinct('_id') : [];
    deans.forEach((x) => ids.add(String(x)));
  }
  if (roles.includes('Student')) {
    const progIds = await DegreeProgram.distinct('_id', { departmentId: dep });
    const st = await CourseEnrollment.distinct('studentId', { programId: t({ $in: progIds }), status: t({ $in: ACTIVE_ENROLLMENT }) });
    st.forEach((s) => ids.add(String(s)));
  }
  if (roles.includes('Teacher')) {
    const catIds = await CatalogCourse.distinct('_id', { departmentId: dep });
    const te = await CourseOffering.distinct('teacherId', { catalogCourseId: t({ $in: catIds }), status: t({ $in: ACTIVE_OFFERING }) });
    te.filter(Boolean).forEach((x) => ids.add(String(x)));
  }
  return [...ids];
}

module.exports = { departmentsOf, recipientsOf, AUDIENCE_OF_ROLE };
