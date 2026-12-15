/** Checkbox permission catalog for Feham RBAC (Admin Staff / Coordinator / Teacher / Student). */

const PERMISSIONS = {
  // Department Coordinator
  'dept.dashboard.view': 'View Department Dashboard',
  'dept.teachers.view': 'View Department Teachers',
  'dept.teachers.manage': 'Manage Department Teachers',
  'dept.students.view': 'View Department Students',
  'dept.students.manage': 'Manage Department Students',
  'dept.courses.view': 'View Department Courses',
  'dept.courses.manage': 'Manage Department Courses',
  'dept.offerings.view': 'View Course Offerings',
  'dept.allocation.review': 'Review Course Allocation',
  'dept.timetable.view': 'View Timetable',
  'dept.attendance.view': 'View Attendance Reports',
  'dept.performance.view': 'View Academic Performance',
  'dept.reports.view': 'View Department Reports',
  'dept.announcements.publish': 'Publish Department Announcements',

  // Teacher
  'teacher.dashboard': 'Access Teacher Dashboard',
  'teacher.courses.view': 'View Assigned Courses',
  'teacher.materials.manage': 'Manage Course Materials',
  'teacher.lectures.upload': 'Upload Lectures',
  'teacher.attendance.manage': 'Manage Attendance',
  'teacher.assignments.manage': 'Create Assignments',
  'teacher.submissions.review': 'Review Submissions',
  'teacher.quizzes.manage': 'Create Quizzes',
  'teacher.exams.manage': 'Manage Examinations',
  'teacher.marks.enter': 'Enter Marks',
  'teacher.results.publish': 'Publish Results',
  'teacher.progress.view': 'View Student Progress',
  'teacher.ai.access': 'Access AI Teaching Tools',

  // Student
  'student.dashboard': 'Access Student Dashboard',
  'student.courses.view': 'View Enrolled Courses',
  'student.materials.view': 'View Course Materials',
  'student.lectures.view': 'View Lectures',
  'student.assignments.submit': 'Submit Assignments',
  'student.quizzes.attempt': 'Attempt Quizzes',
  'student.attendance.view': 'View Attendance',
  'student.results.view': 'View Results',
  'student.ai.access': 'Access AI Study Tools',
  'student.live.access': 'Access Live Classes',

  // Admin Staff modules (module.action)
  'admin.faculties.view': 'Faculty Management — View',
  'admin.faculties.create': 'Faculty Management — Create',
  'admin.faculties.edit': 'Faculty Management — Edit',
  'admin.faculties.delete': 'Faculty Management — Delete',

  'admin.departments.view': 'Department Management — View',
  'admin.departments.create': 'Department Management — Create',
  'admin.departments.edit': 'Department Management — Edit',
  'admin.departments.delete': 'Department Management — Delete',

  'admin.programs.view': 'Degree Program Management — View',
  'admin.programs.create': 'Degree Program Management — Create',
  'admin.programs.edit': 'Degree Program Management — Edit',
  'admin.programs.delete': 'Degree Program Management — Delete',

  'admin.courses.view': 'Course Management — View',
  'admin.courses.create': 'Course Management — Create',
  'admin.courses.edit': 'Course Management — Edit',
  'admin.courses.delete': 'Course Management — Delete',

  'admin.sessions.view': 'Academic Session Management — View',
  'admin.sessions.create': 'Academic Session Management — Create',
  'admin.sessions.edit': 'Academic Session Management — Edit',
  'admin.sessions.delete': 'Academic Session Management — Delete',

  'admin.semesters.view': 'Semester Management — View',
  'admin.semesters.create': 'Semester Management — Create',
  'admin.semesters.edit': 'Semester Management — Edit',
  'admin.semesters.delete': 'Semester Management — Delete',

  'admin.sections.view': 'Class Section Management — View',
  'admin.sections.create': 'Class Section Management — Create',
  'admin.sections.edit': 'Class Section Management — Edit',
  'admin.sections.delete': 'Class Section Management — Delete',

  'admin.offerings.view': 'Course Offerings — View',
  'admin.offerings.create': 'Course Offerings — Create',
  'admin.offerings.edit': 'Course Offerings — Edit',
  'admin.offerings.delete': 'Course Offerings — Delete',

  'admin.users.view': 'User Management — View',
  'admin.users.create': 'User Management — Create',
  'admin.users.edit': 'User Management — Edit',
  'admin.users.delete': 'User Management — Delete',

  'admin.teachers.view': 'Teacher Management — View',
  'admin.teachers.manage': 'Teacher Management — Manage',
  'admin.students.view': 'Student Management — View',
  'admin.students.manage': 'Student Management — Manage',

  'admin.allocation.view': 'Course Allocation — View',
  'admin.allocation.manage': 'Course Allocation — Manage',
  'admin.enrollment.view': 'Course Enrollment — View',
  'admin.enrollment.manage': 'Course Enrollment — Manage',

  'admin.reports.view': 'Reports & Analytics — View',
  'admin.settings.view': 'LMS Settings — View',
  'admin.settings.edit': 'LMS Settings — Edit',
  'admin.announcements.manage': 'Announcements — Manage',
};

const ROLE_PRESETS = {
  SuperAdmin: Object.keys(PERMISSIONS),
  AdminStaff: [
    'admin.faculties.view', 'admin.faculties.create', 'admin.faculties.edit',
    'admin.departments.view', 'admin.departments.create', 'admin.departments.edit',
    'admin.programs.view', 'admin.programs.create', 'admin.programs.edit',
    'admin.courses.view', 'admin.courses.create', 'admin.courses.edit',
    'admin.sessions.view', 'admin.sessions.create', 'admin.sessions.edit',
    'admin.semesters.view', 'admin.semesters.create', 'admin.semesters.edit',
    'admin.sections.view', 'admin.sections.create', 'admin.sections.edit',
    'admin.offerings.view', 'admin.offerings.create', 'admin.offerings.edit',
    'admin.users.view', 'admin.users.create', 'admin.users.edit',
    'admin.teachers.view', 'admin.teachers.manage',
    'admin.students.view', 'admin.students.manage',
    'admin.allocation.view', 'admin.allocation.manage',
    'admin.enrollment.view', 'admin.enrollment.manage',
    'admin.reports.view', 'admin.announcements.manage',
  ],
  DepartmentCoordinator: [
    'dept.dashboard.view',
    'dept.teachers.view', 'dept.teachers.manage',
    'dept.students.view', 'dept.students.manage',
    'dept.courses.view', 'dept.courses.manage',
    'dept.offerings.view', 'dept.allocation.review',
    'dept.timetable.view', 'dept.attendance.view',
    'dept.performance.view', 'dept.reports.view',
    'dept.announcements.publish',
    'admin.courses.view', 'admin.offerings.view',
    'admin.allocation.view', 'admin.enrollment.view',
  ],
  Teacher: [
    'teacher.dashboard', 'teacher.courses.view', 'teacher.materials.manage',
    'teacher.lectures.upload', 'teacher.attendance.manage',
    'teacher.assignments.manage', 'teacher.submissions.review',
    'teacher.quizzes.manage', 'teacher.exams.manage', 'teacher.marks.enter',
    'teacher.progress.view', 'teacher.ai.access',
  ],
  Student: [
    'student.dashboard', 'student.courses.view', 'student.materials.view',
    'student.lectures.view', 'student.assignments.submit', 'student.quizzes.attempt',
    'student.attendance.view', 'student.results.view', 'student.ai.access', 'student.live.access',
  ],
};

const PERMISSION_GROUPS = {
  DepartmentCoordinator: Object.keys(PERMISSIONS).filter((k) => k.startsWith('dept.')),
  Teacher: Object.keys(PERMISSIONS).filter((k) => k.startsWith('teacher.')),
  Student: Object.keys(PERMISSIONS).filter((k) => k.startsWith('student.')),
  AdminStaff: Object.keys(PERMISSIONS).filter((k) => k.startsWith('admin.')),
};

module.exports = { PERMISSIONS, ROLE_PRESETS, PERMISSION_GROUPS };
