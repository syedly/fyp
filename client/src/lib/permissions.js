// Client-side permission checks. These only HIDE menus and pages; the server enforces every permission itself.

export function isSuperAdmin(user) {
  return user?.role === 'Admin' && user?.adminType === 'SuperAdmin';
}

/** True when the user holds at least one of the permissions (Super Admin: always). No permissions listed = any admin. */
export function can(user, ...perms) {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  const flat = perms.flat().filter(Boolean);
  if (!flat.length) return true;
  const mine = new Set(user.effectivePermissions || []);
  return flat.some((p) => mine.has(p));
}

export function adminTitle(user) {
  if (!user || user.role !== 'Admin') return user?.role || '';
  if (user.adminType === 'SuperAdmin') return 'Super Admin';
  if (user.adminType === 'SubAdmin') return user.subAdminOffice ? `${user.subAdminOffice} Office` : 'Sub Admin';
  if (user.adminType === 'DepartmentCoordinator') return 'Department Coordinator';
  return 'Admin';
}

/** Which permissions open each admin page (any one is enough). Shared by the sidebar and the route guards. */
export const ADMIN_PAGE_PERMS = {
  '/admin/faculties': ['admin.faculties.view', 'dept.courses.view'],
  '/admin/departments': ['admin.departments.view', 'dept.dashboard.view'],
  '/admin/programs': ['admin.programs.view', 'dept.courses.view'],
  '/admin/courses': ['admin.courses.view', 'dept.courses.view'],
  '/admin/curriculum': ['admin.programs.view', 'admin.courses.view', 'dept.courses.view'],
  '/admin/sessions': ['admin.sessions.view', 'admin.semesters.view'],
  '/admin/sections': ['admin.sections.view'],
  '/admin/timetable': ['admin.timetable.view', 'admin.timetable.manage', 'dept.timetable.view'],
  '/admin/classrooms': ['admin.classrooms.view', 'admin.classrooms.manage'],
  '/admin/makeup': ['admin.makeup.view', 'admin.makeup.approve', 'admin.makeup.schedule', 'dept.makeup.review', 'admin.syllabus.view', 'dept.syllabus.view'],
  '/admin/offerings': ['admin.offerings.view', 'dept.offerings.view'],
  '/admin/allocation': ['admin.allocation.view', 'dept.allocation.review'],
  '/admin/teacher-assignment': ['admin.allocation.view', 'admin.allocation.manage'],
  '/admin/merged-classes': ['admin.merged.view', 'admin.merged.manage'],
  '/admin/enrollment': ['admin.enrollment.view'],
  '/admin/users': ['admin.users.view'],
  '/admin/teachers': ['admin.teachers.view', 'hr.staff.view'],
  '/admin/teachers/add': ['admin.teachers.manage', 'hr.staff.manage'],
  '/admin/students': ['admin.students.view'],
  '/admin/roles': ['admin.users.view'],
  '/admin/audit-logs': ['audit.logs.view'],
  '/admin/attendance': ['dept.attendance.view', 'admin.reports.view', 'admin.attendance.view'],
  '/admin/fees': ['finance.fees.view', 'finance.fees.manage', 'finance.vouchers.manage', 'finance.payments.record', 'finance.reports.view'],
  '/admin/exams': ['exam.schedule.view', 'exam.schedule.manage', 'exam.marks.view', 'exam.marks.review', 'exam.results.publish', 'exam.grading.manage', 'exam.transcripts.view'],
  '/admin/announcements': ['announcements.university.publish', 'announcements.department.publish', 'admin.announcements.manage', 'dept.announcements.publish'],
  // Any Sub Admin (own office) and the Super Admin; the server decides which offices each one sees.
  '/admin/applications': [],
  '/admin/admissions': ['admission.applications.view', 'admission.applications.review'],
  '/admin/library': ['library.books.view', 'library.books.manage', 'library.issue.manage', 'library.fines.manage'],
  '/admin/hr': ['hr.staff.view', 'hr.staff.manage', 'hr.leave.review', 'hr.attendance.view', 'hr.attendance.manage'],
  '/admin/it': ['it.tickets.view', 'it.tickets.manage', 'it.accounts.reset'],
  '/admin/reports': ['admin.reports.view', 'dept.reports.view', 'finance.reports.view'],
  '/admin/settings': ['admin.settings.view'],
  '/admin/ai': ['admin.ai.manage', 'admin.ai.usage'],
  '/admin/records': ['admin.students.view', 'admin.students.manage'],
};
