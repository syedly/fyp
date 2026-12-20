import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';

import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import CourseDetail from './pages/CourseDetail';
import AssignmentDetail from './pages/AssignmentDetail';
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
import Integrations from './pages/Integrations';
import Skills from './pages/Skills';
import Schedules from './pages/Schedules';
import Workspace from './pages/Workspace';
import FloatingChatbot from './components/FloatingChatbot';

// Browser tab title per route: "EduPulse — <page>".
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
  [/^\/marketplace\/demo-checkout\//, 'Checkout'],
  [/^\/marketplace\/success$/, 'Purchase complete'],
  [/^\/marketplace\/cancelled$/, 'Purchase cancelled'],
  [/^\/marketplace$/, 'Marketplace'],
  [/^\/purchases$/, 'My purchases'],
  [/^\/grades$/, 'My grades'],
  [/^\/leaderboard$/, 'Leaderboard'],
  [/^\/gradebook\/[^/]+$/, 'Gradebook'],
  [/^\/integrations$/, 'Connected apps'],
  [/^\/skills$/, 'AI Skills'],
  [/^\/schedules$/, 'Schedules'],
  [/^\/workspace$/, 'Workspace'],
];

function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const title = PAGE_TITLES.find(([re]) => re.test(pathname))?.[1];
    document.title = title ? `EduPulse — ${title}` : 'EduPulse';
  }, [pathname]);
  return null;
}

function ProtectedRoute({ children, roles }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-screen text-gray-500">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

function AppRoutes() {
  const { user } = useAuth();
  return (
    <>
      <PageTitle />
      <Routes>
        <Route path="/" element={user ? <Navigate to="/dashboard" replace /> : <Navigate to="/login" replace />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/courses/browse" element={<ProtectedRoute roles={['Student']}><CourseCatalog /></ProtectedRoute>} />
        <Route path="/courses/:id" element={<ProtectedRoute><CourseDetail /></ProtectedRoute>} />
        <Route path="/assignments/:id" element={<ProtectedRoute roles={['Teacher', 'Student']}><AssignmentDetail /></ProtectedRoute>} />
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
        <Route path="/integrations" element={<ProtectedRoute><Integrations /></ProtectedRoute>} />
        <Route path="/skills" element={<ProtectedRoute><Skills /></ProtectedRoute>} />
        <Route path="/schedules" element={<ProtectedRoute><Schedules /></ProtectedRoute>} />
        <Route path="/workspace" element={<ProtectedRoute><Workspace /></ProtectedRoute>} />
        <Route path="/leaderboard" element={<ProtectedRoute><Leaderboard /></ProtectedRoute>} />
        <Route path="/gradebook/:courseId" element={<ProtectedRoute roles={['Teacher']}><Gradebook /></ProtectedRoute>} />
      </Routes>
      {user && <FloatingChatbot />}
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <SocketProvider>
          <AppRoutes />
        </SocketProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
