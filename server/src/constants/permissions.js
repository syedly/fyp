/**
 * Checkbox permission catalog for Feham RBAC.
 *
 * - Super Admin (role Admin, adminType SuperAdmin) bypasses every check.
 * - Sub Admin (adminType SubAdmin) works in one office (SUB_ADMIN_OFFICES). The Super Admin picks the office
 *   preset (OFFICE_PRESETS) and then adjusts the checkboxes; only the stored `permissions` are enforced.
 * - Department Coordinator (adminType DepartmentCoordinator) is limited to one academic department.
 * Permission keys are "<module>.<resource>.<action>". The server enforces them with requirePermission;
 * the client only hides what the user lacks.
 */

const PERMISSIONS = {
  // Department Coordinator (academic department scope)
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
  'dept.makeup.review': 'Review Makeup Class Applications',
  'dept.syllabus.view': 'Monitor Syllabus Progress',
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

  // Academic administration (module.action)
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
  'admin.users.status': 'User Management — Activate / Deactivate',

  'admin.teachers.view': 'Teacher Management — View',
  'admin.teachers.manage': 'Teacher Management — Manage',
  'admin.teachers.academics': 'Teacher Management — Faculty / Department Associations & Specialties',
  'admin.specialties.manage': 'Teacher Management — Add Specialties to the Shared List',
  'admin.students.view': 'Student Management — View',
  'admin.students.manage': 'Student Management — Manage',

  'admin.allocation.view': 'Course Allocation — View',
  'admin.allocation.manage': 'Course Allocation — Manage',
  'admin.workload.override': 'Course Allocation — Override Teacher Workload Limit',
  'admin.merged.view': 'Merged Classes — View',
  'admin.merged.manage': 'Merged Classes — Merge, Edit and Unmerge',
  'admin.merged.coteach': 'Merged Classes — Approve Co-teaching (different teachers)',
  'admin.enrollment.view': 'Course Enrollment — View',
  'admin.enrollment.manage': 'Course Enrollment — Manage',

  'admin.calendar.manage': 'University Calendar — Create / Edit / Delete Events',
  'admin.timetable.view': 'Timetable — View',
  'admin.timetable.manage': 'Timetable — Create / Edit Regular Classes',
  'admin.classrooms.view': 'Classrooms — View',
  'admin.classrooms.manage': 'Classrooms — Add / Edit / Deactivate',
  'admin.makeup.view': 'Makeup Classes — View Applications',
  'admin.makeup.approve': 'Makeup Classes — Approve / Reject',
  'admin.makeup.schedule': 'Makeup Classes — Schedule / Reschedule / Cancel',
  'admin.syllabus.view': 'Course Syllabus — View Progress',
  'admin.syllabus.manage': 'Course Syllabus — Edit',
  'admin.attendance.view': 'Attendance Reports — View (all departments)',

  'admin.reports.view': 'Reports & Analytics — View',
  'admin.settings.view': 'System Settings — View',
  'admin.settings.edit': 'System Settings — Edit',
  'admin.ai.manage': 'AI Settings — Manage (who may use which AI feature)',
  'admin.ai.usage': 'AI Usage — View',
  'admin.announcements.manage': 'Announcements — Manage (legacy, same as university announcements)',

  // Examination office
  'exam.schedule.view': 'Exam Schedule — View',
  'exam.schedule.manage': 'Exam Schedule — Create / Edit',
  'exam.marks.view': 'Exam Marks — View',
  'exam.marks.review': 'Exam Marks — Review / Return to Teacher',
  'exam.results.publish': 'Results — Publish',
  'exam.grading.manage': 'Grading Policy — Manage',
  'exam.transcripts.view': 'Transcripts — View / Print',

  // Accounts (finance) office
  'finance.fees.view': 'Fee Structures — View',
  'finance.fees.manage': 'Fee Structures — Manage',
  'finance.vouchers.manage': 'Fee Vouchers — Generate / Edit',
  'finance.payments.record': 'Payments — Record / Mark Paid',
  'finance.reports.view': 'Finance Reports — View',

  // Library
  'library.books.view': 'Library Books — View',
  'library.books.manage': 'Library Books — Manage',
  'library.issue.manage': 'Library — Issue / Return',
  'library.fines.manage': 'Library Fines — Manage',

  // Admission office
  'admission.applications.view': 'Admission Applications — View',
  'admission.applications.review': 'Admission Applications — Approve / Reject',
  'admission.students.create': 'Admission — Create Student Accounts',

  // Student Affairs office
  'student_affairs.applications.view': 'Student Applications — View',
  'student_affairs.applications.review': 'Student Applications — Process',
  'student_affairs.complaints.manage': 'Complaints — Manage',
  'student_affairs.certificates.issue': 'Certificates — Issue',

  // HR office
  'hr.staff.view': 'Staff Records — View',
  'hr.staff.manage': 'Staff Records — Manage',
  'hr.leave.review': 'Staff Leave — Review',
  'hr.attendance.view': 'Staff Attendance — View',
  'hr.attendance.manage': 'Staff Attendance — Mark',

  // IT office
  'it.tickets.view': 'Support Tickets — View',
  'it.tickets.manage': 'Support Tickets — Manage',
  'it.accounts.reset': 'User Accounts — Reset Password',

  // Audit
  'audit.logs.view': 'Audit Logs — View',

  // Announcements
  'announcements.view': 'Announcements — View Staff Announcements',
  'announcements.university.publish': 'Announcements — Publish University-wide',
  'announcements.department.publish': 'Announcements — Publish to Department / Office',

  // Messaging
  'messaging.use': 'Messaging — Send and Receive',
  'messaging.department.inbox': 'Messaging — Answer the Office Inbox',
};

const ALL_PERMISSIONS = Object.keys(PERMISSIONS);
const byPrefix = (prefix) => ALL_PERMISSIONS.filter((k) => k.startsWith(prefix));

/** Administrative offices a Sub Admin can belong to (not academic departments). */
const SUB_ADMIN_OFFICES = [
  'Admission', 'Examination', 'Student Affairs', 'Coordination', 'Accounts', 'HR', 'Academic', 'Library', 'IT',
];

const STAFF_BASICS = ['announcements.view', 'messaging.use'];

/** Default checkboxes for each office. The Super Admin can add or remove any of them afterwards. */
const OFFICE_PRESETS = {
  Admission: [
    ...byPrefix('admission.'),
    'admin.students.view', 'admin.programs.view', 'admin.enrollment.view', 'admin.enrollment.manage',
    'messaging.department.inbox', ...STAFF_BASICS,
  ],
  Examination: [
    ...byPrefix('exam.'), 'admin.calendar.manage',
    'admin.offerings.view', 'admin.courses.view', 'admin.students.view', 'admin.sessions.view', 'admin.semesters.view',
    'announcements.department.publish', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  'Student Affairs': [
    ...byPrefix('student_affairs.'),
    'admin.students.view', 'admin.attendance.view', 'announcements.department.publish', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  Coordination: [
    'admin.courses.view', 'admin.sessions.view', 'admin.semesters.view',
    'admin.sections.view', 'admin.sections.create', 'admin.sections.edit',
    'admin.offerings.view', 'admin.offerings.create', 'admin.offerings.edit',
    'admin.allocation.view', 'admin.allocation.manage', 'admin.merged.view', 'admin.merged.manage',
    'admin.enrollment.view', 'admin.enrollment.manage',
    'admin.teachers.view', 'admin.students.view',
    'admin.calendar.manage', 'admin.timetable.view', 'admin.timetable.manage', 'admin.classrooms.view', 'admin.classrooms.manage',
    'admin.makeup.view', 'admin.makeup.schedule', 'admin.syllabus.view', 'admin.syllabus.manage', 'admin.attendance.view',
    'announcements.department.publish', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  Accounts: [
    ...byPrefix('finance.'),
    'admin.students.view', 'admin.programs.view', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  HR: [
    ...byPrefix('hr.'),
    'admin.teachers.view', 'admin.teachers.manage', 'admin.teachers.academics', 'admin.specialties.manage', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  Academic: [
    'admin.faculties.view', 'admin.faculties.create', 'admin.faculties.edit',
    'admin.departments.view', 'admin.departments.create', 'admin.departments.edit',
    'admin.programs.view', 'admin.programs.create', 'admin.programs.edit',
    'admin.courses.view', 'admin.courses.create', 'admin.courses.edit',
    'admin.sessions.view', 'admin.sessions.create', 'admin.sessions.edit',
    'admin.semesters.view', 'admin.semesters.create', 'admin.semesters.edit',
    'admin.sections.view', 'admin.sections.create', 'admin.sections.edit',
    'admin.offerings.view', 'admin.offerings.create', 'admin.offerings.edit',
    'admin.allocation.view', 'admin.allocation.manage', 'admin.merged.view', 'admin.merged.manage',
    'admin.enrollment.view', 'admin.enrollment.manage',
    'admin.teachers.view', 'admin.teachers.academics', 'admin.specialties.manage', 'admin.students.view',
    'admin.calendar.manage', 'admin.timetable.view', 'admin.timetable.manage', 'admin.classrooms.view', 'admin.classrooms.manage',
    'admin.makeup.view', 'admin.makeup.schedule', 'admin.syllabus.view', 'admin.syllabus.manage', 'admin.makeup.approve', 'admin.attendance.view',
    'admin.reports.view', 'announcements.department.publish', ...STAFF_BASICS,
  ],
  Library: [
    ...byPrefix('library.'),
    'admin.students.view', 'admin.teachers.view', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
  IT: [
    ...byPrefix('it.'),
    'admin.users.view', 'admin.users.status', 'messaging.department.inbox', ...STAFF_BASICS,
  ],
};

const ROLE_PRESETS = {
  SuperAdmin: ALL_PERMISSIONS,
  // Legacy name of the Academic office preset (accounts are migrated to SubAdmin + Academic).
  AdminStaff: OFFICE_PRESETS.Academic,
  DepartmentCoordinator: [
    ...byPrefix('dept.'),
    'admin.courses.view', 'admin.offerings.view', 'admin.allocation.view', 'admin.enrollment.view', 'admin.merged.view',
    ...STAFF_BASICS,
  ],
  Teacher: byPrefix('teacher.'),
  Student: byPrefix('student.'),
};

/** Permission groups (for checkbox layout), in display order. */
const MODULE_GROUPS = [
  { key: 'academic', label: 'Academic Administration', prefix: 'admin.' },
  { key: 'exams', label: 'Examinations', prefix: 'exam.' },
  { key: 'finance', label: 'Finance (Accounts)', prefix: 'finance.' },
  { key: 'library', label: 'Library', prefix: 'library.' },
  { key: 'admission', label: 'Admission', prefix: 'admission.' },
  { key: 'student_affairs', label: 'Student Affairs', prefix: 'student_affairs.' },
  { key: 'hr', label: 'Human Resources', prefix: 'hr.' },
  { key: 'it', label: 'IT', prefix: 'it.' },
  { key: 'audit', label: 'Audit', prefix: 'audit.' },
  { key: 'announcements', label: 'Announcements', prefix: 'announcements.' },
  { key: 'messaging', label: 'Messaging', prefix: 'messaging.' },
  { key: 'department', label: 'Department Coordinator', prefix: 'dept.' },
  { key: 'teacher', label: 'Teacher', prefix: 'teacher.' },
  { key: 'student', label: 'Student', prefix: 'student.' },
].map((g) => ({ key: g.key, label: g.label, permissions: byPrefix(g.prefix) }));

/** Old shape kept for existing callers: groups by account type. */
const PERMISSION_GROUPS = {
  DepartmentCoordinator: byPrefix('dept.'),
  Teacher: byPrefix('teacher.'),
  Student: byPrefix('student.'),
  AdminStaff: byPrefix('admin.'),
};

/** Permissions an admin may hold (staff modules, not the Teacher / Student ones). */
const ADMIN_ASSIGNABLE = ALL_PERMISSIONS.filter((k) => !k.startsWith('teacher.') && !k.startsWith('student.'));

/** Drops unknown keys (and wildcards) so only catalog permissions are ever stored. */
function sanitizePermissions(list, allowed = ALL_PERMISSIONS) {
  if (!Array.isArray(list)) return [];
  const ok = new Set(allowed);
  return [...new Set(list.filter((k) => typeof k === 'string' && ok.has(k)))];
}

function isSuperAdmin(user) {
  return !!user && user.role === 'Admin' && user.adminType === 'SuperAdmin';
}

/** What the user can actually do: everything for a Super Admin, otherwise their stored checkboxes. */
function effectivePermissions(user) {
  if (!user) return [];
  if (isSuperAdmin(user)) return ALL_PERMISSIONS;
  if (user.role === 'Admin') return sanitizePermissions(user.permissions, ADMIN_ASSIGNABLE);
  return ROLE_PRESETS[user.role] || [];
}

function hasPermission(user, ...needed) {
  if (isSuperAdmin(user)) return true;
  const perms = new Set(effectivePermissions(user));
  return needed.some((p) => perms.has(p));
}

module.exports = {
  PERMISSIONS,
  ALL_PERMISSIONS,
  ADMIN_ASSIGNABLE,
  SUB_ADMIN_OFFICES,
  OFFICE_PRESETS,
  ROLE_PRESETS,
  MODULE_GROUPS,
  PERMISSION_GROUPS,
  sanitizePermissions,
  isSuperAdmin,
  effectivePermissions,
  hasPermission,
};
