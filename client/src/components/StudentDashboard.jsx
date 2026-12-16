import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, ClipboardCheck, Compass, Flame, GraduationCap, Inbox, Megaphone, MessageSquare, ShoppingBag, Timer, Trophy, Wallet,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import AppShell from './AppShell';
import { EmptyState, ErrorState, LoadingState } from './ui';

export default function StudentDashboard() {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);
  const [attendance, setAttendance] = useState(null);
  const [dueSoon, setDueSoon] = useState([]);

  function loadDashboard() {
    setLoading(true);
    setError('');
    apiJSON('/courses')
      .then(d => setCourses(d.courses || []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
    apiJSON('/auth/me').then(d => setStats(d.stats)).catch(() => setStats(null));
    apiJSON('/attendance/me').then(setAttendance).catch(() => setAttendance(null));
    apiJSON('/assignments/mine')
      .then(d => setDueSoon((d.assignments || []).filter(a => a.isOpen && !a.mySubmission).slice(0, 5)))
      .catch(() => setDueSoon([]));
  }

  useEffect(() => { loadDashboard(); }, []);

  const links = [
    { to: '/quiz/create', label: 'Practice quiz', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/quizzes', label: 'My quizzes', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/student/exams', label: 'Exams & Results', icon: <GraduationCap className="w-4 h-4" /> },
    { to: '/student/fees', label: 'Fee Records', icon: <Wallet className="w-4 h-4" /> },
    { to: '/announcements', label: 'Announcements', icon: <Megaphone className="w-4 h-4" /> },
    { to: '/messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
    { to: '/student/applications', label: 'Applications', icon: <Inbox className="w-4 h-4" /> },
    { to: '/library', label: 'Library', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/support', label: 'IT support', icon: <Compass className="w-4 h-4" /> },
    { to: '/marketplace', label: 'Marketplace', icon: <ShoppingBag className="w-4 h-4" /> },
    { to: '/leaderboard', label: 'Leaderboard', icon: <Trophy className="w-4 h-4" /> },
  ];

  return (
    <AppShell
      kicker="Student"
      title={`Welcome back, ${user?.name?.split(' ')[0] || 'Learner'}`}
      subtitle="Join a live quiz, keep your streak, and pick up where you left off."
      links={links}
      primaryAction={(
        <Link to="/quiz/join" className="feham-btn px-3 py-1.5 text-sm">
          Join quiz
        </Link>
      )}
    >
      {error && <ErrorState message={error} onRetry={loadDashboard} />}

      {attendance?.alerts?.length > 0 && (
        <section className="feham-alert feham-alert-error mb-4" role="alert">
          <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Attendance shortage (minimum {attendance.threshold}%)</p>
          <ul className="text-sm mt-1 space-y-0.5">
            {attendance.alerts.map(a => (
              <li key={a.courseId}><Link className="underline" to={`/courses/${a.courseId}?tab=attendance`}>{a.title}</Link>: {a.percent}% ({a.attended}/{a.held} sessions)</li>
            ))}
          </ul>
        </section>
      )}

      {dueSoon.length > 0 && (
        <section className="feham-card p-4 mb-6" aria-label="Assignments due">
          <p className="font-semibold text-gray-800 flex items-center gap-2 mb-2"><ClipboardCheck className="w-4 h-4" /> Assignments to submit</p>
          <ul className="text-sm space-y-1">
            {dueSoon.map(a => (
              <li key={a._id} className="flex justify-between gap-3">
                <Link className="text-blue-700 hover:underline" to={`/courses/${a.courseId}?tab=assignments`}>{a.title} <span className="text-gray-500">· {a.courseTitle}</span></Link>
                <span className="text-gray-500 shrink-0">due {new Date(a.dueAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6" aria-label="Your progress">
        <div className="feham-stat">
          <div className="flex items-center gap-2 text-blue-700 mb-1">
            <Flame className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wide">Streak</span>
          </div>
          <p className="feham-stat-value">{stats?.streak ?? user?.streak ?? 0}</p>
          <p className="feham-stat-label">Day streak</p>
        </div>
        <div className="feham-stat">
          <div className="flex items-center gap-2 text-emerald-700 mb-1">
            <Timer className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wide">Focus</span>
          </div>
          <p className="feham-stat-value">{stats?.totalStudyMinutes ?? user?.totalStudyMinutes ?? 0}</p>
          <p className="feham-stat-label">Study minutes</p>
        </div>
        <div className="feham-stat">
          <div className="flex items-center gap-2 text-[#2a4060] mb-1">
            <Trophy className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wide">Quizzes</span>
          </div>
          <p className="feham-stat-value">{stats?.quizzesTaken ?? '–'}</p>
          <p className="feham-stat-label">Quizzes taken</p>
        </div>
      </section>

      <section className="mb-8" aria-label="Quick actions">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link to="/courses/browse" className="feham-card p-4 flex items-center gap-3 hover:bg-blue-50/40">
            <span className="feham-empty-icon !m-0 !w-10 !h-10"><Compass className="w-5 h-5" /></span>
            <span>
              <span className="block font-semibold text-gray-700">Browse courses</span>
              <span className="text-sm text-gray-500">Find free classes to join</span>
            </span>
          </Link>
          <Link to="/grades" className="feham-card p-4 flex items-center gap-3 hover:bg-blue-50/40">
            <span className="feham-empty-icon !m-0 !w-10 !h-10"><GraduationCap className="w-5 h-5" /></span>
            <span>
              <span className="block font-semibold text-gray-700">My grades</span>
              <span className="text-sm text-gray-500">Scores across courses</span>
            </span>
          </Link>
          <Link to="/purchases" className="feham-card p-4 flex items-center gap-3 hover:bg-blue-50/40">
            <span className="feham-empty-icon !m-0 !w-10 !h-10"><ShoppingBag className="w-5 h-5" /></span>
            <span>
              <span className="block font-semibold text-gray-700">My purchases</span>
              <span className="text-sm text-gray-500">Books and course access</span>
            </span>
          </Link>
        </div>
      </section>

      <section aria-labelledby="enrolled-heading">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 id="enrolled-heading" className="font-display font-bold text-lg text-gray-700">Enrolled courses</h2>
          <Link to="/courses/browse" className="text-sm font-semibold text-blue-700 hover:underline">Browse more</Link>
        </div>

        {loading ? (
          <LoadingState text="Loading enrolled courses…" />
        ) : courses.length === 0 ? (
          <EmptyState
            title="Not enrolled yet"
            action={(
              <Link to="/courses/browse" className="feham-btn text-sm px-4 py-2">Browse courses</Link>
            )}
          >
            Join a free course or visit the marketplace for paid access.
          </EmptyState>
        ) : (
          <div className="grid gap-3">
            {courses.map(c => (
              <article key={c._id} className="feham-card p-4 sm:p-5 flex flex-wrap gap-3 justify-between items-center">
                <div className="min-w-0">
                  <h3 className="font-semibold text-gray-700 truncate">{c.title}</h3>
                  <p className="text-gray-500 text-sm mt-0.5">
                    {c.lectures?.length || 0} lecture{(c.lectures?.length || 0) === 1 ? '' : 's'} ready
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link to={`/courses/${c._id}`} className="feham-action feham-action-teal">Study</Link>
                  <Link to={`/courses/${c._id}/attendance`} className="feham-action feham-action-green">Check in</Link>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
