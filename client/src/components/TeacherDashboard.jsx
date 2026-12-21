import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  ClipboardList,
  Plus,
  Sparkles,
  Users,
  BarChart3,
  Clock,
  FileText,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import TeacherDashLayout from './TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from './ui';
import { fetchDashboardExtras, fetchTeacherProfile } from '../lib/teacherStore';
import { teacherDashboard } from '../lib/dashboardStore';
import TeacherUmsPanel from './dashboard/TeacherUmsPanel';
import TeacherAssignmentsCard from './dashboard/TeacherAssignmentsCard';

export default function TeacherDashboard() {
  const { user } = useAuth();
  const [courses, setCourses] = useState([]);
  const [quizzes, setQuizzes] = useState([]);
  const [faculty, setFaculty] = useState(null);
  const [newTitle, setNewTitle] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [todayClasses, setTodayClasses] = useState(0);
  const [ums, setUms] = useState(null);

  function load() {
    setLoading(true);
    setError('');
    teacherDashboard().then(setUms).catch(() => setUms(null));
    Promise.all([
      fetchTeacherProfile().catch(() => null),
      apiJSON('/quizzes/mine').then((d) => d.quizzes || []).catch(() => []),
      fetchDashboardExtras().catch(() => null),
    ])
      .then(async ([profile, qs, extras]) => {
        setFaculty(profile?.faculty || null);
        if (profile?.courses) {
          setCourses(profile.courses);
        } else {
          const d = await apiJSON('/courses');
          setCourses(d.courses || []);
        }
        setQuizzes(qs);
        if (extras) {
          setPendingLeaves(extras.pendingLeaves || 0);
          setTodayClasses(extras.stats?.todayClasses || extras.todaySchedule?.length || 0);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
    const onStore = () => {
      fetchDashboardExtras()
        .then((extras) => {
          setPendingLeaves(extras.pendingLeaves || 0);
          setTodayClasses(extras.stats?.todayClasses || extras.todaySchedule?.length || 0);
        })
        .catch(() => {});
    };
    window.addEventListener('feham:teacher-store', onStore);
    return () => window.removeEventListener('feham:teacher-store', onStore);
  }, []);

  async function createCourse(e) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const { course } = await apiJSON('/courses', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle }),
      });
      setCourses((c) => [...c, course]);
      setNewTitle('');
      setShowCreate(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  const stats = useMemo(() => {
    const students = courses.reduce((n, c) => n + (c.enrolledStudents?.length || 0), 0);
    const lectures = courses.reduce((n, c) => n + (c.lectures?.length || 0), 0);
    const live = quizzes.filter((q) => q.isLive).length;
    const submissions = quizzes.reduce((n, q) => n + (q.submissionCount || 0), 0);
    return {
      courses: courses.length,
      students,
      lectures,
      quizzes: quizzes.length,
      live,
      submissions,
    };
  }, [courses, quizzes]);

  const performance = useMemo(() => {
    return courses.slice(0, 4).map((c) => {
      const related = quizzes.filter((q) => q.course?._id === c._id || q.course === c._id);
      const avgSubs =
        related.length === 0
          ? 0
          : Math.round(related.reduce((n, q) => n + (q.submissionCount || 0), 0) / related.length);
      const top = Math.min(100, avgSubs * 12 + (c.enrolledStudents?.length || 0) * 4);
      const avg = Math.min(100, Math.round(top * 0.72));
      return { id: c._id, title: c.title, avg, top: Math.max(top, avg) };
    });
  }, [courses, quizzes]);

  const displayName = faculty?.displayName || user?.name || 'Teacher';
  const firstName = displayName.replace(/^(Dr\.|Engr\.)\s+/i, '').split(/\s+/)[0] || displayName;
  const primaryCourse = courses[0];

  const quizSubmittedPct = useMemo(() => {
    const totalQ = quizzes.length;
    if (!totalQ) return null;
    const withSubs = quizzes.filter((q) => (q.submissionCount || 0) > 0).length;
    return Math.round((withSubs / totalQ) * 100);
  }, [quizzes]);

  return (
    <TeacherDashLayout courses={courses}>
      <div className="tdash-page-head">
        <div>
          <h1 className="tdash-page-title">Teacher Dashboard</h1>
          <p className="tdash-greeting">
            Salaam, {firstName} <span aria-hidden="true">👋</span>
          </p>
          <p className="tdash-lead">
            Create courses, open attendance, and run live quizzes from one Feham workspace.
          </p>
        </div>
        <div className="tdash-page-actions">
          <Link to="/quizzes" className="tdash-btn-ghost">
            My quizzes
          </Link>
          <Link to="/leaderboard" className="tdash-btn-ghost">
            Leaderboard
          </Link>
          <Link to="/quiz/create" className="tdash-btn-primary">
            <Sparkles className="w-4 h-4" /> Create quiz
          </Link>
          <button type="button" className="tdash-btn-primary" onClick={() => setShowCreate((v) => !v)}>
            <Plus className="w-4 h-4" /> Create course
          </button>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      {showCreate && (
        <form onSubmit={createCourse} className="tdash-create-bar" id="create-course">
          <label className="sr-only" htmlFor="course-title">
            Course title
          </label>
          <input
            id="course-title"
            className="feham-field flex-1"
            placeholder="e.g. Computer Science — Section A"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
            maxLength={200}
            autoFocus
          />
          <button className="tdash-btn-primary" type="submit" disabled={creating}>
            {creating ? 'Creating…' : 'Save course'}
          </button>
          <button type="button" className="tdash-btn-ghost" onClick={() => setShowCreate(false)}>
            Cancel
          </button>
        </form>
      )}

      <section className="tdash-hero">
        <div className="tdash-hero-copy">
          <p className="tdash-hero-kicker">Feham Teacher</p>
          <h2 className="tdash-hero-title">Empower minds. Inspire futures.</h2>
          <p className="tdash-hero-text">
            Your courses, attendance windows, and AI quizzes — ready when class starts.
          </p>
          <a href="#your-courses" className="tdash-btn-primary tdash-btn-on-hero">
            View My Courses
          </a>
        </div>
        <div className="tdash-hero-art">
          <img
            src="/feham-teacher-hero.jpg"
            alt="Student learning on a laptop"
            className="tdash-hero-img"
            width={420}
            height={280}
            decoding="async"
          />
        </div>
      </section>

      <section className="tdash-metrics" aria-label="Overview">
        <article className="tdash-metric">
          <p className="tdash-metric-label">Today&apos;s classes</p>
          <p className="tdash-metric-value">{ums ? ums.stats.todayClasses : todayClasses}</p>
          <span className="tdash-metric-bar" />
        </article>
        <article className="tdash-metric">
          <p className="tdash-metric-label">Student count</p>
          <p className="tdash-metric-value">{ums ? ums.stats.students : stats.students}</p>
          <span className="tdash-metric-bar tone-blue" />
        </article>
        <article className="tdash-metric">
          <p className="tdash-metric-label">Assignments to grade</p>
          <p className="tdash-metric-value">{ums ? ums.stats.pendingGrading : stats.submissions}</p>
          <span className="tdash-metric-bar tone-amber" />
        </article>
        <article className="tdash-metric">
          <p className="tdash-metric-label">Pending leave requests</p>
          <p className="tdash-metric-value">{pendingLeaves}</p>
          <span className="tdash-metric-bar tone-navy" />
        </article>
      </section>

      <section className="tdash-quick" aria-label="Quick links">
        <Link to="/teacher/students" className="tdash-quick-item">
          <Users className="w-5 h-5" /> Class Roster
        </Link>
        <Link to="/teacher/timetable" className="tdash-quick-item">
          <Clock className="w-5 h-5" /> Timetable
        </Link>
        <Link to="/teacher/lessons" className="tdash-quick-item">
          <BookOpen className="w-5 h-5" /> Lesson Plans
        </Link>
        <Link to={primaryCourse ? `/courses/${primaryCourse._id}/attendance` : '/teacher/attendance'} className="tdash-quick-item">
          <ClipboardList className="w-5 h-5" /> Attendance
        </Link>
        <Link to="/quizzes" className="tdash-quick-item">
          <FileText className="w-5 h-5" /> Assignments
        </Link>
        <Link to={primaryCourse ? `/gradebook/${primaryCourse._id}` : '/teacher/gradebook'} className="tdash-quick-item">
          <BarChart3 className="w-5 h-5" /> Gradebook
        </Link>
        <Link to="/quiz/create" className="tdash-quick-item">
          <Sparkles className="w-5 h-5" /> AI Quiz Builder
        </Link>
      </section>

      <TeacherUmsPanel dash={ums} onChange={setUms} />

      <TeacherAssignmentsCard />

      <div className="tdash-mid">
        <section id="your-courses" className="tdash-card tdash-span-2">
          <div className="tdash-card-head">
            <h2>Your active courses</h2>
            <span className="tdash-muted text-sm">{courses.length} total</span>
          </div>
          {loading ? (
            <LoadingState text="Loading courses…" />
          ) : courses.length === 0 ? (
            <EmptyState title="No courses yet">
              Use <strong>+ Create course</strong> to start your first class.
            </EmptyState>
          ) : (
            <div className="tdash-course-list">
              {courses.map((c) => (
                <article key={c._id} className="tdash-course-row">
                  <div className="min-w-0">
                    <h3 className="tdash-course-title">{c.title}</h3>
                    <p className="tdash-muted text-sm">
                      {c.enrolledStudents?.length || 0} students · {c.lectures?.length || 0} lectures
                    </p>
                  </div>
                  <div className="tdash-course-actions">
                    <Link to={`/courses/${c._id}`} className="tdash-pill teal">
                      Open
                    </Link>
                    <Link to={`/courses/${c._id}/attendance`} className="tdash-pill green">
                      Attendance
                    </Link>
                    <Link to={`/gradebook/${c._id}`} className="tdash-pill navy">
                      Gradebook
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="tdash-card">
          <div className="tdash-card-head">
            <h2>Upcoming activities</h2>
          </div>
          {quizzes.length === 0 && courses.length === 0 ? (
            <p className="tdash-muted text-sm">Create a course or quiz to see activity here.</p>
          ) : (
            <ul className="tdash-activity">
              {quizzes.slice(0, 4).map((q) => (
                <li key={q._id}>
                  <span className="tdash-activity-date">
                    {q.createdAt
                      ? new Date(q.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                      : 'Quiz'}
                  </span>
                  <div>
                    <Link to={`/quiz/${q._id}/manage`} className="font-semibold text-sm text-[#1e2f4d] hover:text-[#0d8f84]">
                      {q.title}
                    </Link>
                    <p className="tdash-muted text-xs">
                      {q.isLive ? 'Live now' : `${q.questionCount || 0} questions`} · {q.submissionCount || 0} submissions
                    </p>
                  </div>
                </li>
              ))}
              {quizzes.length === 0 &&
                courses.slice(0, 3).map((c) => (
                  <li key={c._id}>
                    <span className="tdash-activity-date">Course</span>
                    <div>
                      <Link to={`/courses/${c._id}`} className="font-semibold text-sm text-[#1e2f4d] hover:text-[#0d8f84]">
                        {c.title}
                      </Link>
                      <p className="tdash-muted text-xs">Open to manage lectures & roster</p>
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </div>

      <div className="tdash-mid tdash-mid-bottom">
        <section className="tdash-card">
          <div className="tdash-card-head">
            <h2>Homework Submissions</h2>
          </div>
          {quizSubmittedPct === null ? (
            <p className="tdash-muted text-sm">Create quizzes to track submissions.</p>
          ) : (
            <div className="tdash-donut-wrap">
              <div
                className="tdash-donut"
                style={{
                  background: `conic-gradient(#0d8f84 0% ${quizSubmittedPct}%, #e7edf2 ${quizSubmittedPct}% 100%)`,
                }}
                role="img"
                aria-label={`${quizSubmittedPct}% of quizzes have submissions`}
              >
                <span>{quizSubmittedPct}%</span>
              </div>
              <ul className="tdash-donut-legend">
                <li>
                  <strong>{stats.quizzes}</strong> total quizzes
                </li>
                <li>
                  <strong>{stats.submissions}</strong> submissions
                </li>
                <li>
                  <strong>{stats.live}</strong> live now
                </li>
              </ul>
            </div>
          )}
        </section>

        <section className="tdash-card tdash-span-2">
          <div className="tdash-card-head">
            <h2>Student Performance Overview</h2>
          </div>
          {performance.length === 0 ? (
            <p className="tdash-muted text-sm">Course charts appear after you create courses.</p>
          ) : (
            <div className="tdash-bars" role="img" aria-label="Course activity bars">
              {performance.map((p) => (
                <div key={p.id} className="tdash-bar-col">
                  <div className="tdash-bar-pair">
                    <div className="tdash-bar avg" style={{ height: `${Math.max(8, p.avg)}%` }} title={`Activity ${p.avg}`} />
                    <div className="tdash-bar top" style={{ height: `${Math.max(8, p.top)}%` }} title={`Peak ${p.top}`} />
                  </div>
                  <p className="tdash-bar-label">{p.title}</p>
                </div>
              ))}
            </div>
          )}
          <div className="tdash-bar-legend">
            <span>
              <i className="avg" /> Enrolment / activity
            </span>
            <span>
              <i className="top" /> Peak engagement
            </span>
          </div>
        </section>
      </div>

      <div className="tdash-mid">
        <section className="tdash-card">
          <div className="tdash-card-head">
            <h2>Student Risk Alerts</h2>
          </div>
          {stats.live === 0 && quizzes.length === 0 ? (
            <p className="tdash-muted text-sm">No live quizzes. Start one from AI Quiz Builder.</p>
          ) : (
            <ul className="tdash-alerts">
              {quizzes
                .filter((q) => q.isLive)
                .map((q) => (
                  <li key={q._id} className="risk-high">
                    <div>
                      <p className="font-semibold text-sm">{q.title}</p>
                      <p className="tdash-muted text-xs">Live quiz — students can join now</p>
                    </div>
                    <Link to={`/quiz/${q._id}/manage`} className="tdash-pill teal">
                      Manage
                    </Link>
                  </li>
                ))}
              {quizzes
                .filter((q) => !q.isLive && (q.submissionCount || 0) > 0)
                .slice(0, 3)
                .map((q) => (
                  <li key={q._id} className="risk-med">
                    <div>
                      <p className="font-semibold text-sm">{q.title}</p>
                      <p className="tdash-muted text-xs">{q.submissionCount} submissions to review</p>
                    </div>
                    <Link to={`/quiz/${q._id}/results`} className="tdash-pill navy">
                      Results
                    </Link>
                  </li>
                ))}
            </ul>
          )}
        </section>

        <section className="tdash-card tdash-span-2">
          <div className="tdash-card-head">
            <h2>Recent notifications</h2>
          </div>
          <ul className="tdash-notes">
            {quizzes.slice(0, 5).map((q) => (
              <li key={q._id}>
                <span className="tdash-note-dot" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#1e2f4d] truncate">
                    {q.isLive ? 'Quiz is live' : 'Quiz ready'} — {q.title}
                  </p>
                  <p className="tdash-muted text-xs">
                    {q.submissionCount || 0} submissions
                    {q.createdAt ? ` · ${new Date(q.createdAt).toLocaleString()}` : ''}
                  </p>
                </div>
                <Link to={`/quiz/${q._id}/manage`} className="text-xs font-bold text-[#0d8f84]">
                  Open
                </Link>
              </li>
            ))}
            {quizzes.length === 0 && (
              <li>
                <span className="tdash-note-dot" />
                <p className="text-sm text-gray-600">No quiz activity yet. Create your first AI quiz.</p>
              </li>
            )}
          </ul>
        </section>
      </div>
    </TeacherDashLayout>
  );
}
