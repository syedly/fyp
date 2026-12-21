import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import CourseDetail from './pages/CourseDetail';
import AttendancePage from './pages/AttendancePage';
import QuizTaker from './pages/QuizTaker';
import LiveQuizMonitor from './pages/LiveQuizMonitor';
import QuizJoin from './pages/QuizJoin';
import Marketplace from './pages/Marketplace';
import MarketplaceSuccess from './pages/MarketplaceSuccess';
import MarketplaceCancelled from './pages/MarketplaceCancelled';
import Leaderboard from './pages/Leaderboard';
import Gradebook from './pages/Gradebook';
import QuizCreate from './pages/QuizCreate';
import QuizManage from './pages/QuizManage';
import QuizResults from './pages/QuizResults';
import MyQuizzes from './pages/MyQuizzes';
import CourseCatalog from './pages/CourseCatalog';
import DemoCheckout from './pages/DemoCheckout';
import MyPurchases from './pages/MyPurchases';
import MyGrades from './pages/MyGrades';
import FloatingChatbot from './components/FloatingChatbot';
import {
  TeacherAttendanceHubPage,
  TeacherGradebookHubPage,
  TeacherLeavePage,
  TeacherLessonsPage,
  TeacherReportsPage,
  TeacherSettingsPage,
  TeacherTimetablePage,
} from './pages/TeacherPortal';
import TeacherClassesDashboard from './pages/TeacherClassesDashboard';
import TeacherStudentsDashboard from './pages/TeacherStudentsDashboard';
import { AdminStudentsPage } from './pages/AdminPortal';
import AdminAttendancePage from './pages/admin/AdminAttendance';
import AdminReportsPage from './pages/admin/AdminReports';
import AdminSettingsPage from './pages/admin/AdminSettings';
import AdminAdmissionsPage from './pages/admin/AdminAdmissions';
import AdminLibraryPage from './pages/admin/AdminLibrary';
import AdminHRPage from './pages/admin/AdminHR';
import AdminITPage from './pages/admin/AdminIT';
import ApplyPage from './pages/ApplyPage';
import LibraryPage from './pages/comm/LibraryPage';
import MyHrPage from './pages/comm/MyHrPage';
import SupportPage from './pages/comm/SupportPage';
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
import {
  AdminUsersManagePage,
  AdminRolesPermissionsPage,
} from './pages/admin/AdminUsersManage';
import AdminAuditLogsPage from './pages/admin/AdminAuditLogs';
import AdminCurriculumPage from './pages/admin/AdminCurriculum';
import { AdminClassroomsPage, AdminTimetablePage } from './pages/admin/AdminTimetable';
import AdminMakeupPage from './pages/admin/AdminMakeup';
import { TeacherOfficialTimetablePage, TeacherSyllabusPage, TeacherMakeupPage } from './pages/TeacherAcademics';
import { StudentTimetablePage, StudentSyllabusPage } from './pages/StudentTimetable';
import { TeacherAttendancePage } from './pages/TeacherAttendance';
import { StudentAttendancePage } from './pages/StudentAttendance';
import StudentLeavePage from './pages/StudentLeave';
import StudentReportsPage from './pages/StudentReports';
import TeacherAiPage from './pages/TeacherAi';
import AdminAiPage from './pages/admin/AdminAi';
import AdminRecordsPage from './pages/admin/AdminRecords';
import StudentRecordsPage from './pages/StudentRecords';
import TeacherClassReportsPage from './pages/TeacherClassReports';
import AdminExamsPage from './pages/admin/AdminExams';
import TeacherExamsPage from './pages/TeacherExams';
import StudentExamsPage from './pages/StudentExams';
import AdminFinancePage from './pages/admin/AdminFinance';
import StudentFeesPage from './pages/StudentFees';
import AdminAnnouncementsPage from './pages/admin/AdminAnnouncements';
import AdminApplicationsPage from './pages/admin/AdminApplications';
import AnnouncementsPage from './pages/comm/AnnouncementsPage';
import CalendarPage from './pages/CalendarPage';
import AdminTeacherAssignmentPage from './pages/admin/AdminTeacherAssignment';
import AdminMergedClassesPage, { AdminMergedClassDetailPage } from './pages/admin/AdminMergedClasses';
import TeacherMergedClassPage from './pages/TeacherMergedClass';
import MessagesPage from './pages/comm/MessagesPage';
import StudentApplicationsPage from './pages/StudentApplications';
import ChangePassword from './pages/ChangePassword';
import Forbidden from './pages/Forbidden';
import { can, ADMIN_PAGE_PERMS } from './lib/permissions';

// Browser tab title per route: "Feham — <page>".
const PAGE_TITLES = [
  [/^\/login$/, 'Log in'],
  [/^\/register$/, 'Sign up'],
  [/^\/dashboard$/, 'Dashboard'],
  [/^\/courses\/browse$/, 'Browse courses'],
  [/^\/courses\/[^/]+\/attendance$/, 'Attendance'],
  [/^\/courses\/[^/]+$/, 'Course'],
  [/^\/quiz\/join$/, 'Join quiz'],
  [/^\/quiz\/create$/, 'Create quiz'],
  [/^\/quiz\/[^/]+\/take$/, 'Quiz'],
  [/^\/quiz\/[^/]+\/manage$/, 'Manage quiz'],
  [/^\/quiz\/[^/]+\/results$/, 'Quiz results'],
  [/^\/quiz\/[^/]+\/live-monitor$/, 'Live monitor'],
  [/^\/quizzes$/, 'My quizzes'],
  [/^\/marketplace\/demo-checkout\//, 'Checkout'],
  [/^\/marketplace\/success$/, 'Purchase complete'],
  [/^\/marketplace\/cancelled$/, 'Purchase cancelled'],
  [/^\/marketplace$/, 'Marketplace'],
  [/^\/purchases$/, 'My purchases'],
  [/^\/grades$/, 'Course Gradebook'],
  [/^\/leaderboard$/, 'Leaderboard'],
  [/^\/gradebook\/[^/]+$/, 'Gradebook'],
  [/^\/teacher\/classes$/, 'My classes'],
  [/^\/teacher\/students$/, 'Students & Roster'],
  [/^\/teacher\/attendance$/, 'Attendance'],
  [/^\/teacher\/lessons$/, 'Lesson plans'],
  [/^\/teacher\/gradebook$/, 'Course Gradebooks'],
  [/^\/teacher\/timetable$/, 'Timetable'],
  [/^\/teacher\/leave$/, 'Leave'],
  [/^\/teacher\/attendance\/checkin$/, 'Live Check-in'],
  [/^\/student\/attendance$/, 'My Attendance'],
  [/^\/student\/leave$/, 'Leave Application'],
  [/^\/student\/reports$/, 'Progress Report'],
  [/^\/teacher\/ai$/, 'AI Assistant'],
  [/^\/teacher\/exams$/, 'Exams & Marks'],
  [/^\/teacher\/merged-classes(\/[^/]+)?$/, 'Combined Classes'],
  [/^\/student\/exams$/, 'Exams & Results'],
  [/^\/student\/fees$/, 'Fee Records'],
  [/^\/student\/applications$/, 'Applications'],
  [/^\/announcements$/, 'Announcements'],
  [/^\/calendar$/, 'University Calendar'],
  [/^\/messages$/, 'Messages'],
  [/^\/apply$/, 'Apply for admission'],
  [/^\/library$/, 'Library'],
  [/^\/support$/, 'IT support'],
  [/^\/hr\/me$/, 'My HR record'],
  [/^\/teacher\/reports$/, 'Teaching Analytics'],
  [/^\/teacher\/settings$/, 'Settings'],
  [/^\/admin\/teachers$/, 'Teachers'],
  [/^\/admin\/teacher-assignment$/, 'Teacher Course Assignment'],
  [/^\/admin\/merged-classes(\/[^/]+)?$/, 'Merged Classes'],
  [/^\/admin\/teachers\/add$/, 'Add Faculty'],
  [/^\/admin\/students$/, 'Students'],
  [/^\/admin\/users$/, 'All Users'],
  [/^\/admin\/roles$/, 'Roles & Permissions'],
  [/^\/admin\/audit-logs$/, 'Audit Logs'],
  [/^\/change-password$/, 'Change password'],
  [/^\/admin\/faculties$/, 'Faculties'],
  [/^\/admin\/departments$/, 'Departments'],
  [/^\/admin\/programs$/, 'Degree Programs'],
  [/^\/admin\/courses\/archived$/, 'Archived Courses'],
  [/^\/admin\/courses\/[^/]+$/, 'Course Details'],
  [/^\/admin\/courses$/, 'Courses'],
  [/^\/admin\/sessions$/, 'Sessions & Semesters'],
  [/^\/admin\/sections$/, 'Class Sections'],
  [/^\/admin\/curriculum$/, 'Curriculum'],
  [/^\/admin\/timetable$/, 'Timetable'],
  [/^\/admin\/classrooms$/, 'Classrooms'],
  [/^\/admin\/makeup$/, 'Makeup Classes'],
  [/^\/admin\/offerings$/, 'Course Offerings'],
  [/^\/admin\/allocation$/, 'Course Allocation'],
  [/^\/admin\/enrollment$/, 'Course Enrollment'],
  [/^\/admin\/exams$/, 'Examinations'],
  [/^\/admin\/fees$/, 'Fees & Finance'],
  [/^\/admin\/applications$/, 'Student Applications'],
  [/^\/admin\/admissions$/, 'Admissions'],
  [/^\/admin\/library$/, 'Library'],
  [/^\/admin\/hr$/, 'Human Resources'],
  [/^\/admin\/it$/, 'IT office'],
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
      <Routes>
        <Route path="/" element={user ? <Navigate to="/dashboard" replace /> : <Navigate to="/login" replace />} />
        <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/apply" element={<ApplyPage />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/courses/browse" element={<ProtectedRoute roles={['Student']}><CourseCatalog /></ProtectedRoute>} />
        <Route path="/courses/:id" element={<ProtectedRoute><CourseDetail /></ProtectedRoute>} />
        <Route path="/courses/:id/attendance" element={<ProtectedRoute><AttendancePage /></ProtectedRoute>} />
        <Route path="/quiz/:id/take" element={<ProtectedRoute roles={['Student']}><QuizTaker /></ProtectedRoute>} />
        <Route path="/quiz/:id/live-monitor" element={<ProtectedRoute roles={['Teacher']}><LiveQuizMonitor /></ProtectedRoute>} />
        <Route path="/quiz/join" element={<ProtectedRoute roles={['Student']}><QuizJoin /></ProtectedRoute>} />
        <Route path="/quiz/create" element={<ProtectedRoute roles={['Teacher', 'Student']}><QuizCreate /></ProtectedRoute>} />
        <Route path="/quiz/:id/manage" element={<ProtectedRoute roles={['Teacher', 'Student']}><QuizManage /></ProtectedRoute>} />
        <Route path="/quiz/:id/results" element={<ProtectedRoute roles={['Teacher', 'Student']}><QuizResults /></ProtectedRoute>} />
        <Route path="/quizzes" element={<ProtectedRoute roles={['Teacher', 'Student']}><MyQuizzes /></ProtectedRoute>} />
        <Route path="/marketplace" element={<Marketplace />} />
        <Route path="/marketplace/success" element={<ProtectedRoute><MarketplaceSuccess /></ProtectedRoute>} />
        <Route path="/marketplace/cancelled" element={<MarketplaceCancelled />} />
        <Route path="/marketplace/demo-checkout/:sessionId" element={<ProtectedRoute><DemoCheckout /></ProtectedRoute>} />
        <Route path="/purchases" element={<ProtectedRoute><MyPurchases /></ProtectedRoute>} />
        <Route path="/grades" element={<ProtectedRoute roles={['Student']}><MyGrades /></ProtectedRoute>} />
        <Route path="/leaderboard" element={<ProtectedRoute><Leaderboard /></ProtectedRoute>} />
        <Route path="/gradebook/:courseId" element={<ProtectedRoute roles={['Teacher']}><Gradebook /></ProtectedRoute>} />
        <Route path="/teacher/classes" element={<ProtectedRoute roles={['Teacher']}><TeacherClassesDashboard /></ProtectedRoute>} />
        <Route path="/teacher/students" element={<ProtectedRoute roles={['Teacher']}><TeacherStudentsDashboard /></ProtectedRoute>} />
        <Route path="/teacher/attendance" element={<ProtectedRoute roles={['Teacher']}><TeacherAttendancePage /></ProtectedRoute>} />
        <Route path="/teacher/attendance/checkin" element={<ProtectedRoute roles={['Teacher']}><TeacherAttendanceHubPage /></ProtectedRoute>} />
        <Route path="/teacher/lessons" element={<ProtectedRoute roles={['Teacher']}><TeacherLessonsPage /></ProtectedRoute>} />
        <Route path="/teacher/gradebook" element={<ProtectedRoute roles={['Teacher']}><TeacherGradebookHubPage /></ProtectedRoute>} />
        <Route path="/teacher/timetable" element={<ProtectedRoute roles={['Teacher']}><TeacherOfficialTimetablePage /></ProtectedRoute>} />
        <Route path="/teacher/timetable/personal" element={<ProtectedRoute roles={['Teacher']}><TeacherTimetablePage /></ProtectedRoute>} />
        <Route path="/teacher/syllabus" element={<ProtectedRoute roles={['Teacher']}><TeacherSyllabusPage /></ProtectedRoute>} />
        <Route path="/teacher/makeup" element={<ProtectedRoute roles={['Teacher']}><TeacherMakeupPage /></ProtectedRoute>} />
        <Route path="/teacher/leave" element={<ProtectedRoute roles={['Teacher']}><TeacherLeavePage /></ProtectedRoute>} />
        <Route path="/teacher/exams" element={<ProtectedRoute roles={['Teacher']}><TeacherExamsPage /></ProtectedRoute>} />
        <Route path="/teacher/merged-classes" element={<ProtectedRoute roles={['Teacher']}><TeacherMergedClassPage /></ProtectedRoute>} />
        <Route path="/teacher/merged-classes/:id" element={<ProtectedRoute roles={['Teacher']}><TeacherMergedClassPage /></ProtectedRoute>} />
        <Route path="/student/exams" element={<ProtectedRoute roles={['Student']}><StudentExamsPage /></ProtectedRoute>} />
        <Route path="/student/timetable" element={<ProtectedRoute roles={['Student']}><StudentTimetablePage /></ProtectedRoute>} />
        <Route path="/student/syllabus" element={<ProtectedRoute roles={['Student']}><StudentSyllabusPage /></ProtectedRoute>} />
        <Route path="/student/attendance" element={<ProtectedRoute roles={['Student']}><StudentAttendancePage /></ProtectedRoute>} />
        <Route path="/student/leave" element={<ProtectedRoute roles={['Student']}><StudentLeavePage /></ProtectedRoute>} />
        <Route path="/student/reports" element={<ProtectedRoute roles={['Student']}><StudentReportsPage /></ProtectedRoute>} />
        <Route path="/teacher/ai" element={<ProtectedRoute roles={['Teacher']}><TeacherAiPage /></ProtectedRoute>} />
        <Route path="/teacher/class-reports" element={<ProtectedRoute roles={['Teacher']}><TeacherClassReportsPage /></ProtectedRoute>} />
        <Route path="/student/records" element={<ProtectedRoute roles={['Student']}><StudentRecordsPage /></ProtectedRoute>} />
        <Route path="/student/fees" element={<ProtectedRoute roles={['Student']}><StudentFeesPage /></ProtectedRoute>} />
        <Route path="/student/applications" element={<ProtectedRoute roles={['Student']}><StudentApplicationsPage /></ProtectedRoute>} />
        <Route path="/announcements" element={<ProtectedRoute><AnnouncementsPage /></ProtectedRoute>} />
        <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
        <Route path="/messages" element={<ProtectedRoute><MessagesPage /></ProtectedRoute>} />
        <Route path="/library" element={<ProtectedRoute roles={['Student', 'Teacher']}><LibraryPage /></ProtectedRoute>} />
        <Route path="/support" element={<ProtectedRoute><SupportPage /></ProtectedRoute>} />
        <Route path="/hr/me" element={<ProtectedRoute roles={['Teacher', 'Admin']}><MyHrPage /></ProtectedRoute>} />
        <Route path="/teacher/reports" element={<ProtectedRoute roles={['Teacher']}><TeacherReportsPage /></ProtectedRoute>} />
        <Route path="/teacher/settings" element={<ProtectedRoute roles={['Teacher']}><TeacherSettingsPage /></ProtectedRoute>} />
        <Route path="/change-password" element={<ProtectedRoute><ChangePassword /></ProtectedRoute>} />
        <Route path="/admin/faculties" element={<AdminRoute path="/admin/faculties"><AdminFacultiesManagePage /></AdminRoute>} />
        <Route path="/admin/departments" element={<AdminRoute path="/admin/departments"><AdminDepartmentsPage /></AdminRoute>} />
        <Route path="/admin/programs" element={<AdminRoute path="/admin/programs"><AdminProgramsManagePage /></AdminRoute>} />
        <Route path="/admin/curriculum" element={<AdminRoute path="/admin/curriculum"><AdminCurriculumPage /></AdminRoute>} />
        <Route path="/admin/timetable" element={<AdminRoute path="/admin/timetable"><AdminTimetablePage /></AdminRoute>} />
        <Route path="/admin/classrooms" element={<AdminRoute path="/admin/classrooms"><AdminClassroomsPage /></AdminRoute>} />
        <Route path="/admin/makeup" element={<AdminRoute path="/admin/makeup"><AdminMakeupPage /></AdminRoute>} />
        <Route path="/admin/courses" element={<AdminRoute path="/admin/courses"><AdminCatalogCoursesPage /></AdminRoute>} />
        <Route path="/admin/courses/archived" element={<AdminRoute path="/admin/courses"><AdminArchivedCoursesPage /></AdminRoute>} />
        <Route path="/admin/courses/:id" element={<AdminRoute path="/admin/courses"><AdminCatalogCourseDetailPage /></AdminRoute>} />
        <Route path="/admin/sessions" element={<AdminRoute path="/admin/sessions"><AdminSessionsManagePage /></AdminRoute>} />
        <Route path="/admin/sections" element={<AdminRoute path="/admin/sections"><AdminSectionsPage /></AdminRoute>} />
        <Route path="/admin/offerings" element={<AdminRoute path="/admin/offerings"><AdminOfferingsPage /></AdminRoute>} />
        <Route path="/admin/allocation" element={<AdminRoute path="/admin/allocation"><AdminAllocationPage /></AdminRoute>} />
        <Route path="/admin/teacher-assignment" element={<AdminRoute path="/admin/teacher-assignment"><AdminTeacherAssignmentPage /></AdminRoute>} />
        <Route path="/admin/merged-classes" element={<AdminRoute path="/admin/merged-classes"><AdminMergedClassesPage /></AdminRoute>} />
        <Route path="/admin/merged-classes/:id" element={<AdminRoute path="/admin/merged-classes"><AdminMergedClassDetailPage /></AdminRoute>} />
        <Route path="/admin/enrollment" element={<AdminRoute path="/admin/enrollment"><AdminEnrollmentPage /></AdminRoute>} />
        <Route path="/admin/users" element={<AdminRoute path="/admin/users"><AdminUsersManagePage /></AdminRoute>} />
        <Route path="/admin/roles" element={<AdminRoute path="/admin/roles"><AdminRolesPermissionsPage /></AdminRoute>} />
        <Route path="/admin/audit-logs" element={<AdminRoute path="/admin/audit-logs"><AdminAuditLogsPage /></AdminRoute>} />
        <Route path="/admin/teachers" element={<AdminRoute path="/admin/teachers"><AdminTeachersDashboard /></AdminRoute>} />
        <Route path="/admin/teachers/add" element={<AdminRoute path="/admin/teachers/add"><AdminAddFaculty /></AdminRoute>} />
        <Route path="/admin/students" element={<AdminRoute path="/admin/students"><AdminStudentsPage /></AdminRoute>} />
        <Route path="/admin/exams" element={<AdminRoute path="/admin/exams"><AdminExamsPage /></AdminRoute>} />
        <Route path="/admin/fees" element={<AdminRoute path="/admin/fees"><AdminFinancePage /></AdminRoute>} />
        <Route path="/admin/applications" element={<AdminRoute path="/admin/applications"><AdminApplicationsPage /></AdminRoute>} />
        <Route path="/admin/admissions" element={<AdminRoute path="/admin/admissions"><AdminAdmissionsPage /></AdminRoute>} />
        <Route path="/admin/library" element={<AdminRoute path="/admin/library"><AdminLibraryPage /></AdminRoute>} />
        <Route path="/admin/hr" element={<AdminRoute path="/admin/hr"><AdminHRPage /></AdminRoute>} />
        <Route path="/admin/it" element={<AdminRoute path="/admin/it"><AdminITPage /></AdminRoute>} />
        <Route path="/admin/attendance" element={<AdminRoute path="/admin/attendance"><AdminAttendancePage /></AdminRoute>} />
        <Route path="/admin/announcements" element={<AdminRoute path="/admin/announcements"><AdminAnnouncementsPage /></AdminRoute>} />
        <Route path="/admin/reports" element={<AdminRoute path="/admin/reports"><AdminReportsPage /></AdminRoute>} />
        <Route path="/admin/settings" element={<AdminRoute path="/admin/settings"><AdminSettingsPage /></AdminRoute>} />
        <Route path="/admin/ai" element={<AdminRoute path="/admin/ai"><AdminAiPage /></AdminRoute>} />
        <Route path="/admin/records" element={<AdminRoute path="/admin/records"><AdminRecordsPage /></AdminRoute>} />
      </Routes>
      {user && !publicPage && <FloatingChatbot />}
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
