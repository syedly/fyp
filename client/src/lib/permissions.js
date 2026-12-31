// Client-side permission checks. These only HIDE menus and pages; the server enforces every permission itself.

export function isSuperAdmin(user) {
  return user?.role === 'Admin' && user?.adminType === 'SuperAdmin';
}

/** Not a permission of the server: "works in an office", for the pages every office has (its own applications). */
const OFFICE = '@office';
/** Nobody holds this one, so only the Super Admin gets in. */
const SUPER = '@super';

/** True when the user holds at least one of the permissions (Super Admin: always). No permissions listed = any admin. */
export function can(user, ...perms) {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  const flat = perms.flat().filter(Boolean);
  if (!flat.length) return true;
  const mine = new Set(user.effectivePermissions || []);
  if (user.adminType === 'SubAdmin') mine.add(OFFICE); // has an office of its own
  return flat.some((p) => mine.has(p));
}

export function adminTitle(user) {
  if (!user || user.role !== 'Admin') return user?.role || '';
  if (user.adminType === 'SuperAdmin') return 'Super Admin';
  if (user.adminType === 'SubAdmin') return user.subAdminOffice ? `${user.subAdminOffice} Office` : 'Sub Admin';
  if (user.adminType === 'DepartmentCoordinator') return 'Department Coordinator';
  if (user.adminType === 'FacultyDean') return 'Faculty Dean';
  return 'Admin';
}

/** Which permissions open each single admin screen (any one is enough). Hub tabs are gated with these. */
export const TAB_PERMS = {
  '/admin/faculties': ['admin.faculties.view', 'dept.courses.view'],
  '/admin/departments': ['admin.departments.view', 'dept.dashboard.view'],
  '/admin/programs': ['admin.programs.view', 'dept.courses.view'],
  '/admin/courses': ['admin.courses.view', 'dept.courses.view'],
  '/admin/curriculum': ['admin.programs.view', 'admin.courses.view', 'dept.courses.view'],
  '/admin/outlines': ['admin.syllabus.view', 'admin.syllabus.manage', 'admin.courses.view', 'dept.syllabus.view'],
  '/admin/sessions': ['admin.sessions.view', 'admin.semesters.view'],
  '/admin/batches': ['admin.batches.view'],
  '/admin/sections': ['admin.sections.view'],
  '/admin/timetable': ['admin.timetable.view', 'admin.timetable.manage', 'dept.timetable.view'],
  '/admin/classrooms': ['admin.classrooms.view', 'admin.classrooms.manage'],
  '/admin/makeup': ['admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', 'dept.makeup.review', 'admin.syllabus.view', 'dept.syllabus.view', 'admin.timetable.view', 'admin.timetable.manage'],
  '/admin/offerings': ['admin.offerings.view', 'dept.offerings.view'],
  '/admin/allocation': ['admin.allocation.view', 'dept.allocation.review'],
  '/admin/teacher-assignment': ['admin.allocation.view', 'admin.allocation.manage'],
  '/admin/merged-classes': ['admin.merged.view', 'admin.merged.manage'],
  '/admin/enrollment': ['admin.enrollment.view'],
  '/admin/users': ['admin.users.view'],
  '/admin/accounts': [SUPER],
  '/admin/teachers': ['admin.teachers.view'],
  '/admin/teachers/add': ['admin.teachers.manage'],
  '/admin/students': ['admin.students.view'],
  '/admin/records': ['admin.students.view', 'admin.students.manage'],
  // Person lookup & full records (also used by the Feham AI chat): any student / teacher view permission.
  '/admin/people-lookup': ['admin.students.view', 'admin.students.manage', 'admin.users.view', 'admin.records.view', 'admin.teachers.view', 'admin.teachers.manage', 'dept.students.view', 'dept.students.manage', 'dept.teachers.view', 'dept.teachers.manage'],
  '/admin/student-sites': ['admin.sites.moderate'],
  // Admin AI assistant pages: everyone's AI schedules, and the admin's Connected Apps (Composio) with the AI audit log.
  '/admin/schedules': ['admin.users.view', 'admin.users.edit'],
  '/admin/connected-apps': ['admin.integrations.manage'],
  '/workspace': [],
  '/admin/audit-logs': ['audit.logs.view'],
  '/admin/attendance': ['dept.attendance.view', 'admin.reports.view', 'admin.attendance.view', 'admin.teacher_attendance.view', 'admin.teacher_attendance.manage'],
  '/admin/exams': ['exam.schedule.view', 'exam.schedule.manage', 'exam.marks.view', 'exam.marks.review', 'exam.results.publish', 'exam.grading.manage', 'exam.transcripts.view'],
  '/admin/announcements': ['announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'],
  '/announcements': [],
  '/messages': [],
  '/calendar': [],
  // Any Sub Admin (own office) and the Super Admin; the server decides which offices each one sees.
  '/admin/applications': [OFFICE, 'student_affairs.applications.view', 'student_affairs.applications.review'],
  '/admin/admissions': ['admission.applications.view', 'admission.applications.review'],
  '/admin/reports': ['admin.reports.view', 'dept.reports.view'],
  '/admin/feedback': ['admin.teachers.view', 'admin.reports.view', 'dept.teachers.view', 'dept.reports.view'],
  '/admin/at-risk': ['admin.attendance.view', 'admin.reports.view', 'dept.attendance.view', 'dept.reports.view'],
  '/admin/settings': ['admin.settings.view'],
  '/admin/ai': ['admin.ai.manage', 'admin.ai.usage'],
};

/** Admin pages that group several screens as tabs: hub path → [tab key, label, TAB_PERMS key]. */
export const ADMIN_HUBS = {
  '/admin/structure': [
    ['faculties', 'Faculties', '/admin/faculties'],
    ['departments', 'Departments', '/admin/departments'],
    ['programs', 'Degree Programs', '/admin/programs'],
    ['courses', 'Courses', '/admin/courses'],
    ['curriculum', 'Curriculum', '/admin/curriculum'],
    ['outlines', 'Course Outlines', '/admin/outlines'],
  ],
  // Workflow order; the 4th item groups the tabs under a step heading.
  '/admin/academics': [
    ['sessions', 'Terms (Fall / Spring)', '/admin/sessions', '1 · Terms'],
    ['batches', 'Admission Batches', '/admin/batches', '1 · Terms'],
    ['sections', 'Class Sections', '/admin/sections', '1 · Terms'],
    ['offerings', 'Course Offerings', '/admin/offerings', '2 · Courses'],
    ['assign', 'Assign Teachers', '/admin/teacher-assignment', '2 · Courses'],
    ['merged', 'Merged Classes', '/admin/merged-classes', '2 · Courses'],
    ['enrollment', 'Enrollment', '/admin/enrollment', '2 · Courses'],
    ['timetable', 'Timetable', '/admin/timetable', '3 · Schedule'],
    ['classrooms', 'Rooms', '/admin/classrooms', '3 · Schedule'],
    ['makeup', 'Makeup Classes', '/admin/makeup', '3 · Schedule'],
    ['calendar', 'University Calendar', '/calendar', '3 · Schedule'],
    ['history', 'Allocation History', '/admin/allocation', '4 · Records'],
  ],
  '/admin/people': [
    ['users', 'All Users', '/admin/users', 'Accounts'],
    ['teachers', 'Teachers', '/admin/teachers', 'Teachers'],
    ['students', 'Students', '/admin/students', 'Students'],
    ['records', 'Academic Records', '/admin/records', 'Students'],
    ['admissions', 'Admissions', '/admin/admissions', 'Students'],
    ['lookup', 'Person Lookup & Reports', '/admin/people-lookup', 'Reports'],
  ],
  '/admin/teaching': [
    ['attendance', 'Attendance', '/admin/attendance'],
    ['at-risk', 'At-Risk Students', '/admin/at-risk'],
    ['feedback', 'Course Feedback', '/admin/feedback'],
    ['exams', 'Examinations', '/admin/exams'],
  ],
  '/admin/communication': [
    ['announcements', 'Announcements', '/admin/announcements', 'Notices'],
    ['board', 'Notice Board', '/announcements', 'Notices'],
    ['messages', 'Messages', '/messages', 'Inbox'],
    ['applications', 'Student Applications', '/admin/applications', 'Inbox'],
  ],
  '/admin/system': [
    ['reports', 'Reports & Analytics', '/admin/reports'],
    ['audit', 'Audit Logs', '/admin/audit-logs'],
    ['settings', 'System Settings', '/admin/settings'],
    ['accounts', 'Accounts & Permissions', '/admin/accounts'],
    ['ai', 'AI Settings & Usage', '/admin/ai'],
  ],
};

/** Old single-screen URLs that now open a hub tab (bookmarks and in-app links keep working). */
export const HUB_REDIRECTS = Object.fromEntries(Object.entries(ADMIN_HUBS).flatMap(([hub, tabs]) => tabs
  .filter(([, , perm]) => perm !== hub && perm.startsWith('/admin/'))
  .map(([key, , perm]) => [perm, `${hub}?tab=${key}`])));
HUB_REDIRECTS['/admin/roles'] = HUB_REDIRECTS['/admin/accounts']; // the page's old address

const union = (keys) => {
  const lists = keys.map((k) => TAB_PERMS[k] || []);
  return lists.some((l) => !l.length) ? [] : [...new Set(lists.flat())];
};

/** Which permissions open each admin page (sidebar and route guards): a hub opens with any of its tabs' permissions. */
export const ADMIN_PAGE_PERMS = {
  ...TAB_PERMS,
  ...Object.fromEntries(Object.entries(ADMIN_HUBS).map(([hub, tabs]) => [hub, union(tabs.map((t) => t[2]))])),
};
