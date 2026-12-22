import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import {
  fetchTeacherProfile,
  getSettings,
  saveSettings,
} from '../lib/teacherStore';

function Shell({ children, courses }) {
  return <TeacherDashLayout courses={courses}>{children}</TeacherDashLayout>;
}

function PageHead({ title, subtitle, actions }) {
  return (
    <div className="tdash-page-head">
      <div>
        <h1 className="tdash-page-title">{title}</h1>
        {subtitle && <p className="tdash-lead">{subtitle}</p>}
      </div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

export function TeacherAttendanceHubPage() {
  const { courses, loading, error } = useTeacherCourses();
  return (
    <Shell courses={courses}>
      <PageHead title="Attendance" subtitle="Open a live attendance window for any class." />
      {error && <ErrorState message={error} />}
      {loading ? (
        <LoadingState />
      ) : (
        <div className="tdash-course-list">
          {courses.map((c) => (
            <article key={c._id} className="tdash-course-row">
              <div>
                <h3 className="tdash-course-title">{c.title}</h3>
                <p className="tdash-muted text-sm">{c.enrolledStudents?.length || 0} enrolled</p>
              </div>
              <Link to={`/courses/${c._id}/attendance`} className="tdash-btn-primary">Open attendance</Link>
            </article>
          ))}
          {courses.length === 0 && <EmptyState title="No courses">Create a course to take attendance.</EmptyState>}
        </div>
      )}
    </Shell>
  );
}

export function TeacherLessonsPage() {
  const { courses, loading, error } = useTeacherCourses();
  const [lectures, setLectures] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!courses.length) return;
    setBusy(true);
    Promise.all(
      courses.map(async (c) => {
        try {
          const d = await apiJSON(`/courses/${c._id}`);
          return (d.course?.lectures || []).map((lec, i) => ({
            ...lec,
            courseTitle: c.title,
            courseId: c._id,
            index: i + 1,
          }));
        } catch {
          return [];
        }
      }),
    )
      .then((lists) => setLectures(lists.flat()))
      .finally(() => setBusy(false));
  }, [courses]);

  return (
    <Shell courses={courses}>
      <PageHead
        title="Lesson Plans"
        subtitle="Lectures across your courses — open a course to add or edit."
        actions={<Link to="/dashboard" className="tdash-btn-ghost">Back to dashboard</Link>}
      />
      {error && <ErrorState message={error} />}
      {loading || busy ? (
        <LoadingState text="Loading lessons…" />
      ) : lectures.length === 0 ? (
        <EmptyState title="No lessons yet">Add lectures inside a course.</EmptyState>
      ) : (
        <div className="tdash-course-list">
          {lectures.map((lec) => (
            <article key={lec._id || `${lec.courseId}-${lec.index}`} className="tdash-course-row">
              <div>
                <h3 className="tdash-course-title">
                  {lec.title || `Lecture ${lec.index}`}
                </h3>
                <p className="tdash-muted text-sm">{lec.courseTitle}</p>
              </div>
              <Link to={`/courses/${lec.courseId}`} className="tdash-pill teal">Open course</Link>
            </article>
          ))}
        </div>
      )}
    </Shell>
  );
}

export function TeacherGradebookHubPage() {
  const { courses, loading, error } = useTeacherCourses();
  return (
    <Shell courses={courses}>
      <PageHead title="Gradebook & Results" subtitle="Pick a course to review and override scores." />
      {error && <ErrorState message={error} />}
      {loading ? <LoadingState /> : (
        <div className="tdash-course-list">
          {courses.map((c) => (
            <article key={c._id} className="tdash-course-row">
              <h3 className="tdash-course-title">{c.title}</h3>
              <div className="tdash-course-actions">
                <Link to={`/gradebook/${c._id}`} className="tdash-btn-primary">Open gradebook</Link>
                <Link to="/quizzes" className="tdash-btn-ghost">Quiz results</Link>
              </div>
            </article>
          ))}
          {courses.length === 0 && <EmptyState title="No courses">Create a course first.</EmptyState>}
        </div>
      )}
    </Shell>
  );
}

export function TeacherReportsPage() {
  const { courses, loading } = useTeacherCourses();
  const [quizzes, setQuizzes] = useState([]);

  useEffect(() => {
    apiJSON('/quizzes/mine').then((d) => setQuizzes(d.quizzes || [])).catch(() => setQuizzes([]));
  }, []);

  const stats = useMemo(() => {
    const students = courses.reduce((n, c) => n + (c.enrolledStudents?.length || 0), 0);
    const submissions = quizzes.reduce((n, q) => n + (q.submissionCount || 0), 0);
    const live = quizzes.filter((q) => q.isLive).length;
    return { courses: courses.length, students, quizzes: quizzes.length, submissions, live };
  }, [courses, quizzes]);

  return (
    <Shell courses={courses}>
      <PageHead title="Reports & Analytics" subtitle="Live snapshot of teaching activity in Feham." />
      {loading ? <LoadingState /> : (
        <>
          <section className="tdash-metrics">
            <article className="tdash-metric"><p className="tdash-metric-label">Courses</p><p className="tdash-metric-value">{stats.courses}</p></article>
            <article className="tdash-metric"><p className="tdash-metric-label">Students</p><p className="tdash-metric-value">{stats.students}</p></article>
            <article className="tdash-metric"><p className="tdash-metric-label">Quizzes</p><p className="tdash-metric-value">{stats.quizzes}</p></article>
            <article className="tdash-metric"><p className="tdash-metric-label">Submissions</p><p className="tdash-metric-value">{stats.submissions}</p></article>
          </section>
          <div className="tdash-card mt-4">
            <div className="tdash-card-head"><h2>Quiz activity</h2><Link to="/quizzes" className="tdash-pill teal">My quizzes</Link></div>
            {quizzes.length === 0 ? <p className="tdash-muted text-sm">No quizzes yet.</p> : (
              <ul className="tdash-activity">
                {quizzes.slice(0, 10).map((q) => (
                  <li key={q._id}>
                    <span className="tdash-activity-date">{q.isLive ? 'LIVE' : 'Quiz'}</span>
                    <div>
                      <Link to={`/quiz/${q._id}/results`} className="font-semibold text-sm text-[#1e2f4d]">{q.title}</Link>
                      <p className="tdash-muted text-xs">{q.submissionCount || 0} submissions · {q.questionCount || 0} questions</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Shell>
  );
}

export function TeacherSettingsPage() {
  const { user } = useAuth();
  const uid = user?._id || user?.id;
  const { courses } = useTeacherCourses();
  const [settings, setSettings] = useState(getSettings(uid));
  const [faculty, setFaculty] = useState(null);

  useEffect(() => {
    if (uid) setSettings(getSettings(uid));
  }, [uid]);

  useEffect(() => {
    fetchTeacherProfile()
      .then((d) => setFaculty(d.faculty || null))
      .catch(() => setFaculty(null));
  }, [uid]);

  function toggle(key) {
    const next = { ...settings, [key]: !settings[key] };
    setSettings(next);
    saveSettings(uid, next);
  }

  return (
    <Shell courses={courses}>
      <PageHead title="Settings" subtitle="Your Feham teacher profile and alert preferences." />
      <div className="tdash-card mb-4">
        <h2 className="font-display font-bold text-lg mb-2">Profile</h2>
        <div className="flex items-center gap-3 mb-3">
          {faculty?.photo ? (
            <img src={faculty.photo} alt="" className="w-14 h-14 rounded-full object-cover border border-[#d9e2ee]" />
          ) : null}
          <div>
            <p className="text-sm font-bold text-[#1e2f4d]">{faculty?.displayName || user?.name}</p>
            {faculty?.facultyId && <p className="text-xs text-[#5a6b7d]">{faculty.facultyId}</p>}
          </div>
        </div>
        <p className="text-sm"><strong>Name:</strong> {faculty?.displayName || user?.name}</p>
        <p className="text-sm mt-1"><strong>Email:</strong> {user?.email}</p>
        <p className="text-sm mt-1"><strong>Role:</strong> {user?.role}</p>
        {faculty?.designation && <p className="text-sm mt-1"><strong>Designation:</strong> {faculty.designation}</p>}
        {faculty?.department && <p className="text-sm mt-1"><strong>Department:</strong> {faculty.department}</p>}
        {courses.length > 0 && (
          <div className="mt-3">
            <p className="text-sm font-semibold mb-1">Assigned courses</p>
            <ul className="text-sm text-[#1e2f4d] list-disc pl-5 space-y-0.5">
              {courses.map((c) => <li key={c._id}>{c.title}</li>)}
            </ul>
          </div>
        )}
      </div>
      <div className="tdash-card space-y-3">
        <h2 className="font-display font-bold text-lg">Alerts</h2>
        {[
          ['emailAlerts', 'Email digests'],
          ['quizAlerts', 'Quiz submission alerts'],
          ['attendanceAlerts', 'Attendance reminders'],
        ].map(([key, label]) => (
          <label key={key} className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-sm font-semibold text-gray-700">{label}</span>
            <input type="checkbox" checked={!!settings[key]} onChange={() => toggle(key)} />
          </label>
        ))}
      </div>
    </Shell>
  );
}
