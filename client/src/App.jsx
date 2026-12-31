import AdminBatchesPage from './pages/admin/AdminBatches';
import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

import Login from './pages/Login';
import Register from './pages/Register';
import { StudentStandingPage, TeacherAtRiskPage } from './pages/AcademicStanding';
import AdminAtRiskPage from './pages/admin/AdminAtRisk';
import { StudentFeedbackPage, TeacherFeedbackPage } from './pages/CourseFeedback';
import AdminFeedbackPage from './pages/admin/AdminFeedback';
import { AdminPeopleLookupPage, AdminPersonReportPage } from './pages/admin/AdminPersonReport';
import { StudentGpaPlannerPage } from './pages/GpaPlanner';
import NotFound from './pages/NotFound';
import ErrorBoundary from './components/ErrorBoundary';
import ForgotPassword from './pages/ForgotPassword';
import Dashboard from './pages/Dashboard';
import CourseDetail from './pages/CourseDetail';
import AssignmentDetail from './pages/AssignmentDetail';
import AttendancePage from './pages/AttendancePage';
import QuizTaker from './pages/QuizTaker';
import LiveQuizMonitor from './pages/LiveQuizMonitor';
import QuizJoin from './pages/QuizJoin';
import Gradebook from './pages/Gradebook';
import QuizCreate from './pages/QuizCreate';
import QuizManage from './pages/QuizManage';
import QuizResults from './pages/QuizResults';
import MyQuizzes from './pages/MyQuizzes';
import MyGrades from './pages/MyGrades';
import Integrations from './pages/Integrations';
import Skills from './pages/Skills';
import Schedules from './pages/Schedules';
import Workspace from './pages/Workspace';
import FloatingChatbot from './components/FloatingChatbot';
import {
  TeacherAttendanceHubPage,
  TeacherGradebookHubPage,
  TeacherLessonsPage,
  TeacherReportsPage,
  TeacherSettingsPage,
} from './pages/TeacherPortal';
import TeacherClassesDashboard from './pages/TeacherClassesDashboard';
import TeacherStudentsDashboard from './pages/TeacherStudentsDashboard';
import { AdminStudentsPage } from './pages/AdminPortal';
import AdminAttendancePage from './pages/admin/AdminAttendance';
import AdminReportsPage from './pages/admin/AdminReports';
import AdminSettingsPage from './pages/admin/AdminSettings';
import AdminAdmissionsPage from './pages/admin/AdminAdmissions';
import ApplyPage from './pages/ApplyPage';
import AdminTeachersDashboard from './pages/AdminTeachersDashboard';
import AdminAddFaculty from './pages/AdminAddFaculty';
import {
  AdminFacultiesManagePage,
  AdminDepartmentsPage,
  AdminProgramsManagePage,
} from './pages/admin/AdminStructurePages';
import {
  AdminCatalogCoursesPage,
  AdminCatalogCourseDetailPage,
  AdminArchivedCoursesPage,
} from './pages/admin/AdminCoursesManage';
import {
  AdminSessionsManagePage,
  AdminSectionsPage,
  AdminOfferingsPage,
  AdminAllocationPage,
  AdminEnrollmentPage,
} from './pages/admin/AdminAcademicOpsPages';
import { AdminUsersManagePage } from './pages/admin/AdminUsersManage';
import { AdminAccountsPage } from './pages/admin/AdminAccounts';
import AdminAuditLogsPage from './pages/admin/AdminAuditLogs';
import AdminCurriculumPage from './pages/admin/AdminCurriculum';
import AdminOutlinesPage from './pages/admin/AdminOutlines';
import { AdminClassroomsPage, AdminTimetablePage } from './pages/admin/AdminTimetable';
import AdminMakeupPage from './pages/admin/AdminMakeup';
import { TeacherOfficialTimetablePage, TeacherSyllabusPage, TeacherMakeupPage } from './pages/TeacherAcademics';
import { StudentTimetablePage, StudentSyllabusPage } from './pages/StudentTimetable';
import StudentCoursesPage from './pages/StudentCourses';
import StudentCourseDetailPage from './pages/StudentCourseDetail';
import { TeacherAttendancePage } from './pages/TeacherAttendance';
import { StudentAttendancePage } from './pages/StudentAttendance';
import StudentLeavePage from './pages/StudentLeave';
import StudentReportsPage from './pages/StudentReports';
import {
  ProfileSettings, NotificationSettings, DashboardSettings, CourseSettings, DisplaySettings, SecuritySettings,
} from './pages/StudentSettings';
import { DisplayPreferences } from './lib/preferencesStore';
import TeacherAiPage from './pages/TeacherAi';
import AdminAiPage from './pages/admin/AdminAi';
import AdminRecordsPage from './pages/admin/AdminRecords';
import StudentRecordsPage from './pages/StudentRecords';
import TeacherClassReportsPage from './pages/TeacherClassReports';
import AdminExamsPage from './pages/admin/AdminExams';
import TeacherExamsPage from './pages/TeacherExams';
import StudentExamsPage from './pages/StudentExams';
import AdminAnnouncementsPage from './pages/admin/AdminAnnouncements';
import AdminApplicationsPage from './pages/admin/AdminApplications';
import AnnouncementsPage from './pages/comm/AnnouncementsPage';
import CalendarPage from './pages/CalendarPage';
import AdminTeacherAssignmentPage from './pages/admin/AdminTeacherAssignment';
import AdminMergedClassesPage, { AdminMergedClassDetailPage } from './pages/admin/AdminMergedClasses';
import TeacherMergedClassPage from './pages/TeacherMergedClass';
import MessagesPage from './pages/comm/MessagesPage';
import StudentApplicationsPage from './pages/StudentApplications';
import SiteStudio from './pages/SiteStudio';
import MyBlogPage from './pages/MyBlog';
import AdminStudentSitesPage from './pages/admin/AdminStudentSites';
import AdminSchedulesPage from './pages/admin/AdminSchedules';
import AdminConnectedAppsPage from './pages/admin/AdminConnectedApps';
import { AcademicShell, PageHead } from './components/admin/AcademicUI';
import ChangePassword from './pages/ChangePassword';
import Forbidden from './pages/Forbidden';
import { can, ADMIN_PAGE_PERMS, ADMIN_HUBS, HUB_REDIRECTS } from './lib/permissions';
import AdminHub from './components/admin/AdminHub';
import PortalHub from './components/portal/PortalHub';
import PortalFrame from './components/portal/PortalFrame';
import { PORTAL_HUBS, hubTabFor } from './lib/portalHubs';

// Browser tab title per route: "Feham — <page>".
const PAGE_TITLES = [
  [/^\/login$/, 'Log in'],
  [/^\/register$/, 'Sign up'],
  [/^\/dashboard$/, 'Dashboard'],
  [/^\/courses\/browse$/, 'Browse courses'],
  [/^\/courses\/[^/]+\/attendance$/, 'Attendance'],
  [/^\/courses\/[^/]+$/, 'Course'],
  [/^\/assignments\/[^/]+$/, 'Assignment'],
  [/^\/quiz\/join$/, 'Join quiz'],
  [/^\/quiz\/create$/, 'Create quiz'],
  [/^\/quiz\/[^/]+\/take$/, 'Quiz'],
  [/^\/quiz\/[^/]+\/manage$/, 'Manage quiz'],
  [/^\/quiz\/[^/]+\/results$/, 'Quiz results'],
  [/^\/quiz\/[^/]+\/live-monitor$/, 'Live monitor'],
  [/^\/quizzes$/, 'My quizzes'],
  [/^\/grades$/, 'Course Gradebook'],
  [/^\/gradebook\/[^/]+$/, 'Gradebook'],
  [/^\/integrations$/, 'Connected apps'],
  [/^\/skills$/, 'AI Skills'],
  [/^\/schedules$/, 'Schedules'],
  [/^\/workspace$/, 'Workspace'],
  [/^\/teacher\/classes$/, 'My classes'],
  [/^\/teacher\/students$/, 'Students & Roster'],
  [/^\/teacher\/attendance$/, 'Attendance'],
  [/^\/teacher\/lessons$/, 'Lesson plans'],
  [/^\/teacher\/gradebook$/, 'Course Gradebooks'],
  [/^\/teacher\/timetable$/, 'Timetable'],
  [/^\/teacher\/attendance\/checkin$/, 'Live Check-in'],
  [/^\/student\/courses$/, 'My Courses'],
  [/^\/student\/courses\/[^/]+$/, 'Course'],
  [/^\/student\/attendance$/, 'My Attendance'],
  [/^\/student\/leave$/, 'Leave Application'],
  [/^\/student\/reports$/, 'Progress Report'],
  [/^\/teacher\/ai$/, 'AI Assistant'],
  [/^\/teacher\/exams$/, 'Exams & Marks'],
  [/^\/teacher\/merged-classes(\/[^/]+)?$/, 'Combined Classes'],
  [/^\/student\/exams$/, 'Exams & Results'],
  [/^\/student\/settings$/, 'Settings'],
  [/^\/student\/applications$/, 'Applications'],
  [/^\/announcements$/, 'Announcements'],
  [/^\/calendar$/, 'University Calendar'],
  [/^\/messages$/, 'Messages'],
  [/^\/apply$/, 'Apply for admission'],
  [/^\/teacher\/reports$/, 'Teaching Analytics'],
  [/^\/teacher\/settings$/, 'Settings'],
  [/^\/admin\/structure$/, 'University Structure'],
  [/^\/admin\/academics$/, 'Academics'],
  [/^\/admin\/people$/, 'People'],
  [/^\/admin\/teaching$/, 'Teaching & Exams'],
  [/^\/admin\/communication$/, 'Communication'],
  [/^\/admin\/system$/, 'System'],
  [/^\/admin\/teachers$/, 'Teachers'],
  [/^\/admin\/teacher-assignment$/, 'Teacher Course Assignment'],
  [/^\/admin\/merged-classes(\/[^/]+)?$/, 'Merged Classes'],
  [/^\/admin\/teachers\/add$/, 'Add Faculty'],
  [/^\/admin\/students$/, 'Students'],
  [/^\/admin\/users$/, 'Users & Roles'],
  [/^\/admin\/accounts$/, 'Accounts & Permissions'],
  [/^\/admin\/audit-logs$/, 'Audit Logs'],
  [/^\/change-password$/, 'Change password'],
  [/^\/admin\/faculties$/, 'Faculties'],
  [/^\/admin\/departments$/, 'Departments'],
  [/^\/admin\/programs$/, 'Degree Programs'],
  [/^\/admin\/courses\/archived$/, 'Archived Courses'],
  [/^\/admin\/courses\/[^/]+$/, 'Course Details'],
  [/^\/admin\/courses$/, 'Courses'],
  [/^\/admin\/sessions$/, 'Terms'],
  [/^\/admin\/batches$/, 'Admission Batches'],
  [/^\/admin\/sections$/, 'Class Sections'],
  [/^\/admin\/curriculum$/, 'Curriculum'],
  [/^\/admin\/outlines$/, 'Course Outlines'],
  [/^\/admin\/timetable$/, 'Timetable & Rooms'],
  [/^\/admin\/classrooms$/, 'Classrooms'],
  [/^\/admin\/makeup$/, 'Makeup Classes'],
  [/^\/admin\/offerings$/, 'Course Offerings'],
  [/^\/admin\/allocation$/, 'Course Allocation'],
  [/^\/admin\/enrollment$/, 'Course Enrollment'],
  [/^\/admin\/exams$/, 'Examinations'],
  [/^\/admin\/applications$/, 'Student Applications'],
  [/^\/admin\/admissions$/, 'Admissions'],
  [/^\/admin\/attendance$/, 'Attendance'],
  [/^\/admin\/announcements$/, 'Announcements'],
  [/^\/admin\/reports$/, 'Reports'],
  [/^\/admin\/settings$/, 'Settings'],
  [/^\/admin\/ai$/, 'AI Settings & Usage'],
  [/^\/admin\/records$/, 'Student Records'],
];

function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = PAGE_TITLES.find(([re]) => re.test(pathname))?.[1];
    document.title = title ? `Feham — ${title}` : 'Feham';
  }, [pathname]);
  return null;
}

// Hides pages the user may not open. The server checks the same permissions on every request.
function ProtectedRoute({ children, roles, perms }) {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  if (loading) return <div className="flex items-center justify-center h-screen text-gray-500">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.mustChangePassword && pathname !== '/change-password') return <Navigate to="/change-password" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  if (perms && !can(user, perms)) return <Forbidden />;
  return children;
}

// The screen shown in each hub tab (keys match lib/permissions ADMIN_HUBS).
const HUB_SCREENS = {
  '/admin/faculties': AdminFacultiesManagePage,
  '/admin/departments': AdminDepartmentsPage,
  '/admin/programs': AdminProgramsManagePage,
  '/admin/courses': AdminCatalogCoursesPage,
  '/admin/curriculum': AdminCurriculumPage,
  '/admin/outlines': AdminOutlinesPage,
  '/admin/sessions': AdminSessionsManagePage,
  '/admin/batches': AdminBatchesPage,
  '/admin/sections': AdminSectionsPage,
  '/admin/offerings': AdminOfferingsPage,
  '/admin/teacher-assignment': AdminTeacherAssignmentPage,
  '/admin/merged-classes': AdminMergedClassesPage,
  '/admin/allocation': AdminAllocationPage,
  '/admin/timetable': AdminTimetablePage,
  '/admin/classrooms': AdminClassroomsPage,
  '/admin/makeup': AdminMakeupPage,
  '/admin/users': AdminUsersManagePage,
  '/admin/accounts': AdminAccountsPage,
  '/admin/students': AdminStudentsPage,
  '/admin/student-sites': AdminStudentSitesPage,
  '/admin/records': AdminRecordsPage,
  '/admin/announcements': AdminAnnouncementsPage,
  '/announcements': AnnouncementsPage,
  '/messages': MessagesPage,
  '/admin/teachers': AdminTeachersDashboard,
  '/admin/admissions': AdminAdmissionsPage,
  '/admin/people-lookup': AdminPeopleLookupPage,
  '/admin/attendance': AdminAttendancePage,
  '/admin/at-risk': AdminAtRiskPage,
  '/admin/feedback': AdminFeedbackPage,
  '/admin/exams': AdminExamsPage,
  '/admin/applications': AdminApplicationsPage,
  '/admin/reports': AdminReportsPage,
  '/admin/audit-logs': AdminAuditLogsPage,
  '/admin/settings': AdminSettingsPage,
  '/admin/ai': AdminAiPage,
  '/admin/enrollment': AdminEnrollmentPage,
  '/calendar': CalendarPage,
};
function hubTabs(hub) {
  return ADMIN_HUBS[hub].map(([key, label, perm, group]) => {
    const Screen = HUB_SCREENS[perm];
    return { key, label, perm, group, element: <Screen /> };
  });
}

// The screen shown in each student / teacher hub tab (keys match lib/portalHubs PORTAL_HUBS tab paths).
const PORTAL_SCREENS = {
  '/student/timetable': StudentTimetablePage,
  '/student/attendance': StudentAttendancePage,
  '/student/syllabus': StudentSyllabusPage,
  '/student/exams': StudentExamsPage,
  '/calendar': CalendarPage,
  '/quizzes': MyQuizzes,
  '/quiz/join': QuizJoin,
  '/quiz/create': QuizCreate,
  '/grades': MyGrades,
  '/student/standing': StudentStandingPage,
  '/student/reports': StudentReportsPage,
  '/student/records': StudentRecordsPage,
  '/student/gpa-planner': StudentGpaPlannerPage,
  '/student/leave': StudentLeavePage,
  '/student/applications': StudentApplicationsPage,
  '/student/feedback': StudentFeedbackPage,
  '/student/settings/profile': ProfileSettings,
  '/student/settings/notifications': NotificationSettings,
  '/student/settings/dashboard': DashboardSettings,
  '/student/settings/courses': CourseSettings,
  '/student/settings/display': DisplaySettings,
  '/student/settings/security': SecuritySettings,
  '/announcements': AnnouncementsPage,
  '/messages': MessagesPage,
  '/workspace': Workspace,
  '/skills': Skills,
  '/integrations': Integrations,
  '/schedules': Schedules,
  '/blog': MyBlogPage,
  '/teacher/classes': TeacherClassesDashboard,
  '/teacher/merged-classes': TeacherMergedClassPage,
  '/teacher/students': TeacherStudentsDashboard,
  '/teacher/at-risk': TeacherAtRiskPage,
  '/teacher/lessons': TeacherLessonsPage,
  '/teacher/syllabus': TeacherSyllabusPage,
  '/teacher/attendance': TeacherAttendancePage,
  '/teacher/timetable': TeacherOfficialTimetablePage,
  '/teacher/makeup': TeacherMakeupPage,
  '/teacher/exams': TeacherExamsPage,
  '/teacher/gradebook': TeacherGradebookHubPage,
  '/teacher/class-reports': TeacherClassReportsPage,
  '/teacher/reports': TeacherReportsPage,
  '/teacher/feedback': TeacherFeedbackPage,
  '/teacher/ai': TeacherAiPage,
};

/** A student / teacher screen URL opens its hub tab for that role (old links and notifications keep working). */
function Hubbed({ children }) {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  const found = hubTabFor(user?.role, pathname.replace(/\/+$/, '') || '/');
  if (!found) return children;
  // The hub owns ?tab; a screen's own ?tab (e.g. Exams & Results → results) moves to ?view.
  const params = new URLSearchParams(search);
  if (params.has('tab')) { params.set('view', params.get('tab')); params.delete('tab'); }
  const rest = params.toString();
  return <Navigate to={`${found.hub.path}?tab=${found.key}${rest ? `&${rest}` : ''}`} replace />;
}

// Old admin URL → its hub tab, keeping any other query (e.g. /admin/users?create=Student).
function HubRedirect({ to }) {
  const { search } = useLocation();
  const [path, query] = to.split('?');
  const params = new URLSearchParams(search);
  new URLSearchParams(query).forEach((v, k) => params.set(k, v));
  return <Navigate to={`${path}?${params}`} replace />;
}

// Admin page guard: the permissions come from the shared page map (also used by the sidebar).
function AdminRoute({ path, children }) {
  return <ProtectedRoute roles={['Admin']} perms={ADMIN_PAGE_PERMS[path]}>{children}</ProtectedRoute>;
}

// Public pages (sign-in, admission): no AI chat here, even if someone is still signed in.
const PUBLIC_PAGES = ['/login', '/register', '/apply'];

function AppRoutes() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const publicPage = PUBLIC_PAGES.includes(pathname.replace(/\/+$/, '') || '/');
  return (
    <>
      <PageTitle />
      <DisplayPreferences />
      <ErrorBoundary>
      <Routes>
        <Route path="/" element={user ? <Navigate to="/dashboard" replace /> : <Navigate to="/login" replace />} />
        <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/apply" element={<ApplyPage />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        {/* Students see their own section's courses in My Courses; there is no separate course catalog. */}
        <Route path="/courses/browse" element={<Navigate to="/student/courses" replace />} />
        <Route path="/courses/:id" element={<ProtectedRoute><CourseDetail /></ProtectedRoute>} />
        <Route path="/assignments/:id" element={<ProtectedRoute roles={['Teacher', 'Student']}><PortalFrame><AssignmentDetail /></PortalFrame></ProtectedRoute>} />
        <Route path="/courses/:id/attendance" element={<ProtectedRoute><PortalFrame><AttendancePage /></PortalFrame></ProtectedRoute>} />
        <Route path="/quiz/:id/take" element={<ProtectedRoute roles={['Student']}><QuizTaker /></ProtectedRoute>} />
        <Route path="/quiz/:id/live-monitor" element={<ProtectedRoute roles={['Teacher']}><PortalFrame><LiveQuizMonitor /></PortalFrame></ProtectedRoute>} />
        <Route path="/quiz/join" element={<ProtectedRoute roles={['Student']}><Hubbed><PortalFrame><QuizJoin /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/quiz/create" element={<ProtectedRoute roles={['Teacher', 'Student']}><Hubbed><PortalFrame><QuizCreate /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/quiz/:id/manage" element={<ProtectedRoute roles={['Teacher', 'Student']}><PortalFrame><QuizManage /></PortalFrame></ProtectedRoute>} />
        <Route path="/quiz/:id/results" element={<ProtectedRoute roles={['Teacher', 'Student']}><PortalFrame><QuizResults /></PortalFrame></ProtectedRoute>} />
        <Route path="/quizzes" element={<ProtectedRoute roles={['Teacher', 'Student']}><Hubbed><PortalFrame><MyQuizzes /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/grades" element={<ProtectedRoute roles={['Student']}><Hubbed><PortalFrame><MyGrades /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/integrations" element={<ProtectedRoute><Hubbed><PortalFrame><Integrations /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/skills" element={<ProtectedRoute><Hubbed><PortalFrame><Skills /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/schedules" element={<ProtectedRoute><Hubbed><PortalFrame><Schedules /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/workspace" element={<ProtectedRoute><Hubbed><PortalFrame><Workspace /></PortalFrame></Hubbed></ProtectedRoute>} />
        <Route path="/gradebook/:courseId" element={<ProtectedRoute roles={['Teacher']}><PortalFrame><Gradebook /></PortalFrame></ProtectedRoute>} />
        <Route path="/teacher/classes" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherClassesDashboard /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/students" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherStudentsDashboard /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/attendance" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherAttendancePage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/attendance/checkin" element={<ProtectedRoute roles={['Teacher']}><TeacherAttendanceHubPage /></ProtectedRoute>} />
        <Route path="/teacher/lessons" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherLessonsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/gradebook" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherGradebookHubPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/timetable" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherOfficialTimetablePage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/syllabus" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherSyllabusPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/makeup" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherMakeupPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/exams" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherExamsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/merged-classes" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherMergedClassPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/merged-classes/:id" element={<ProtectedRoute roles={['Teacher']}><TeacherMergedClassPage /></ProtectedRoute>} />
        <Route path="/student/exams" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentExamsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/courses" element={<ProtectedRoute roles={['Student']}><StudentCoursesPage /></ProtectedRoute>} />
        <Route path="/student/courses/:offeringId" element={<ProtectedRoute roles={['Student']}><StudentCourseDetailPage /></ProtectedRoute>} />
        <Route path="/student/timetable" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentTimetablePage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/syllabus" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentSyllabusPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/attendance" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentAttendancePage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/leave" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentLeavePage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/standing" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentStandingPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/gpa-planner" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentGpaPlannerPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/feedback" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentFeedbackPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/settings/:section" element={<ProtectedRoute roles={['Student']}><Hubbed><NotFound /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/feedback" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherFeedbackPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/at-risk" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherAtRiskPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/reports" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentReportsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/ai" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherAiPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/class-reports" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherClassReportsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/records" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentRecordsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/student/applications" element={<ProtectedRoute roles={['Student']}><Hubbed><StudentApplicationsPage /></Hubbed></ProtectedRoute>} />
        {/* AI Site Studio: its own full-screen page (no dashboard sidebar), and the student blog it shows. */}
        <Route path="/studio" element={<ProtectedRoute roles={['Student']}><SiteStudio /></ProtectedRoute>} />
        <Route path="/blog" element={<ProtectedRoute roles={['Student']}><Hubbed><MyBlogPage /></Hubbed></ProtectedRoute>} />
        <Route path="/announcements" element={<ProtectedRoute><Hubbed><AnnouncementsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/calendar" element={<ProtectedRoute><Hubbed><CalendarPage /></Hubbed></ProtectedRoute>} />
        <Route path="/messages" element={<ProtectedRoute><Hubbed><MessagesPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/reports" element={<ProtectedRoute roles={['Teacher']}><Hubbed><TeacherReportsPage /></Hubbed></ProtectedRoute>} />
        <Route path="/teacher/settings" element={<ProtectedRoute roles={['Teacher']}><TeacherSettingsPage /></ProtectedRoute>} />
        <Route path="/change-password" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />
        {/* Student and teacher hubs (lib/portalHubs): one page per job, related screens as tabs, like the admin hubs. */}
        {Object.entries(PORTAL_HUBS).flatMap(([role, hubs]) => hubs.map((hub) => (
          <Route key={hub.path} path={hub.path} element={<ProtectedRoute roles={[role]}><PortalHub hub={hub} screens={PORTAL_SCREENS} /></ProtectedRoute>} />
        )))}
        {/* Hubs: one page per job, related screens as tabs (lib/permissions ADMIN_HUBS). Old URLs open the matching tab. */}
        <Route path="/admin/structure" element={<AdminRoute path="/admin/structure"><AdminHub title="University Structure" subtitle="Faculties, departments, degree programs, the course catalog with its outlines, and each program's semester-wise curriculum." tabs={hubTabs('/admin/structure')} /></AdminRoute>} />
        <Route path="/admin/academics" element={<AdminRoute path="/admin/academics"><AdminHub title="Academics" subtitle="Run a term step by step: sessions and sections, course offerings with teachers and student enrollment, then the timetable, rooms and the university calendar." tabs={hubTabs('/admin/academics')} /></AdminRoute>} />
        <Route path="/admin/people" element={<AdminRoute path="/admin/people"><AdminHub title="People" subtitle="Every account and staff role, the teachers, the students with their records, and admission applications." tabs={hubTabs('/admin/people')} /></AdminRoute>} />
        <Route path="/admin/teaching" element={<AdminRoute path="/admin/teaching"><AdminHub title="Teaching & Exams" subtitle="Student and teacher attendance, exam schedules, marks, grading and results." tabs={hubTabs('/admin/teaching')} /></AdminRoute>} />
        <Route path="/admin/communication" element={<AdminRoute path="/admin/communication"><AdminHub title="Communication" subtitle="Publish announcements, read the notice board, answer messages and student applications." tabs={hubTabs('/admin/communication')} /></AdminRoute>} />
        <Route path="/admin/system" element={<AdminRoute path="/admin/system"><AdminHub title="System" subtitle="Reports and analytics, the audit trail, system settings, admin accounts with their permissions, and the AI assistant." tabs={hubTabs('/admin/system')} /></AdminRoute>} />
        {Object.entries(HUB_REDIRECTS).map(([from, to]) => <Route key={from} path={from} element={<HubRedirect to={to} />} />)}

        <Route path="/admin/courses/archived" element={<AdminRoute path="/admin/courses"><AdminArchivedCoursesPage /></AdminRoute>} />
        <Route path="/admin/courses/:id" element={<AdminRoute path="/admin/courses"><AdminCatalogCourseDetailPage /></AdminRoute>} />
        <Route path="/admin/merged-classes/:id" element={<AdminRoute path="/admin/merged-classes"><AdminMergedClassDetailPage /></AdminRoute>} />
        <Route path="/admin/people/report/:id" element={<AdminRoute path="/admin/people-lookup"><AdminPersonReportPage /></AdminRoute>} />
        <Route path="/admin/teachers/add" element={<AdminRoute path="/admin/teachers/add"><AdminAddFaculty /></AdminRoute>} />
        {/* Admin AI assistant pages (own sidebar items). */}
        <Route path="/admin/student-sites" element={<AdminRoute path="/admin/student-sites"><AcademicShell><PageHead title="Site Studio Approvals" subtitle="Students' AI websites waiting to go live at /org/<name>/: compare the submitted draft with the live site, check the security findings and the prompts, then approve, request changes, reject or suspend." /><AdminStudentSitesPage /></AcademicShell></AdminRoute>} />
        <Route path="/admin/schedules" element={<AdminRoute path="/admin/schedules"><AdminSchedulesPage /></AdminRoute>} />
        <Route path="/admin/connected-apps" element={<AdminRoute path="/admin/connected-apps"><AdminConnectedAppsPage /></AdminRoute>} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </ErrorBoundary>
      {user && !publicPage && <ErrorBoundary quiet><FloatingChatbot /></ErrorBoundary>}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
