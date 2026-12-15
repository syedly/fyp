import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import {
  createLeave,
  createTimetableSlot,
  deleteTimetableSlot,
  fetchLeaves,
  fetchTimetable,
  fetchTeacherProfile,
  getSettings,
  saveSettings,
  updateLeaveStatus,
} from '../lib/teacherStore';

const DAYS = [
  { v: 1, l: 'Mon' },
  { v: 2, l: 'Tue' },
  { v: 3, l: 'Wed' },
  { v: 4, l: 'Thu' },
  { v: 5, l: 'Fri' },
  { v: 6, l: 'Sat' },
  { v: 0, l: 'Sun' },
];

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

export function TeacherClassesPage() {
  const { courses, loading, error } = useTeacherCourses();
  return (
    <Shell courses={courses}>
      <PageHead title="My Classes" subtitle="All courses you teach in Feham." />
      {error && <ErrorState message={error} />}
      {loading ? (
        <LoadingState text="Loading classes…" />
      ) : courses.length === 0 ? (
        <EmptyState title="No classes yet">Create a course from the dashboard.</EmptyState>
      ) : (
        <div className="tdash-course-list">
          {courses.map((c) => (
            <article key={c._id} className="tdash-course-row">
              <div>
                <h3 className="tdash-course-title">{c.title}</h3>
                <p className="tdash-muted text-sm">
                  {c.enrolledStudents?.length || 0} students · {c.lectures?.length || 0} lectures
                </p>
              </div>
              <div className="tdash-course-actions">
                <Link to={`/courses/${c._id}`} className="tdash-pill teal">Open</Link>
                <Link to={`/courses/${c._id}/attendance`} className="tdash-pill green">Attendance</Link>
                <Link to={`/gradebook/${c._id}`} className="tdash-pill navy">Gradebook</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </Shell>
  );
}

export function TeacherStudentsPage() {
  const { courses, loading, error } = useTeacherCourses();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!courses.length) {
      setRows([]);
      return;
    }
    setBusy(true);
    Promise.all(
      courses.map(async (c) => {
        try {
          const data = await apiJSON(`/courses/${c._id}/roster`);
          return (data.students || []).map((s) => ({ ...s, courseTitle: c.title, courseId: c._id }));
        } catch {
          return [];
        }
      }),
    )
      .then((lists) => setRows(lists.flat()))
      .finally(() => setBusy(false));
  }, [courses]);

  return (
    <Shell courses={courses}>
      <PageHead title="Students" subtitle="Roster across all your courses with attendance and averages." />
      {(error || (!loading && !busy && rows.length === 0)) && !busy && courses.length === 0 && (
        <EmptyState title="No students yet">Enrol students into a course first.</EmptyState>
      )}
      {loading || busy ? (
        <LoadingState text="Loading students…" />
      ) : (
        <div className="tdash-card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Student</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Course</th>
                <th className="px-4 py-3 font-semibold">Attendance</th>
                <th className="px-4 py-3 font-semibold">Average</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={`${s.courseId}-${s._id}`} className="border-t border-gray-100">
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 text-gray-600">{s.email}</td>
                  <td className="px-4 py-3">{s.courseTitle}</td>
                  <td className="px-4 py-3">{s.attendancePercent == null ? '–' : `${s.attendancePercent}%`}</td>
                  <td className="px-4 py-3 font-bold">{s.averageScore == null ? '–' : `${s.averageScore}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="text-center text-gray-500 py-8">No enrolled students yet.</p>}
        </div>
      )}
    </Shell>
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

export function TeacherTimetablePage() {
  const { courses } = useTeacherCourses();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ courseId: '', time: '09:30 AM', room: 'Room 204', day: 1 });

  useEffect(() => {
    setBusy(true);
    fetchTimetable()
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }, []);

  useEffect(() => {
    if (!form.courseId && courses[0]) setForm((f) => ({ ...f, courseId: courses[0]._id }));
  }, [courses, form.courseId]);

  async function addSlot(e) {
    e.preventDefault();
    const course = courses.find((c) => c._id === form.courseId);
    if (!course) return;
    setError('');
    try {
      const row = await createTimetableSlot({
        courseId: course._id,
        title: course.title,
        time: form.time,
        room: form.room,
        day: Number(form.day),
      });
      setRows((prev) => [...prev, row]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function remove(id) {
    setError('');
    try {
      await deleteTimetableSlot(id);
      setRows((prev) => prev.filter((r) => r.id !== id && r._id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Shell courses={courses}>
      <PageHead title="Timetable" subtitle="Build today’s schedule — it appears on your dashboard calendar panel." />
      {error && <ErrorState message={error} />}
      <form onSubmit={addSlot} className="tdash-card grid gap-3 sm:grid-cols-2 lg:grid-cols-5 mb-4">
        <label className="feham-label">
          Course
          <select className="feham-field mt-1" value={form.courseId} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))} required>
            {courses.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}
          </select>
        </label>
        <label className="feham-label">
          Day
          <select className="feham-field mt-1" value={form.day} onChange={(e) => setForm((f) => ({ ...f, day: e.target.value }))}>
            {DAYS.map((d) => <option key={d.v} value={d.v}>{d.l}</option>)}
          </select>
        </label>
        <label className="feham-label">
          Time
          <input className="feham-field mt-1" value={form.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} placeholder="09:30 AM" required />
        </label>
        <label className="feham-label">
          Room
          <input className="feham-field mt-1" value={form.room} onChange={(e) => setForm((f) => ({ ...f, room: e.target.value }))} />
        </label>
        <div className="flex items-end">
          <button type="submit" className="tdash-btn-primary w-full" disabled={!courses.length}>
            <Plus className="w-4 h-4" /> Add slot
          </button>
        </div>
      </form>

      <div className="tdash-course-list">
        {busy ? (
          <LoadingState text="Loading timetable…" />
        ) : rows.length === 0 ? (
          <EmptyState title="No timetable slots">Add your weekly classes above.</EmptyState>
        ) : (
          rows
            .slice()
            .sort((a, b) => a.day - b.day || String(a.time).localeCompare(String(b.time)))
            .map((r) => (
              <article key={r.id || r._id} className="tdash-course-row">
                <div>
                  <h3 className="tdash-course-title">{r.title}</h3>
                  <p className="tdash-muted text-sm">
                    {DAYS.find((d) => d.v === Number(r.day))?.l || 'Day'} · {r.time} · {r.room}
                  </p>
                </div>
                <button type="button" className="tdash-pill navy inline-flex items-center gap-1" onClick={() => remove(r.id || r._id)}>
                  <Trash2 className="w-3.5 h-3.5" /> Remove
                </button>
              </article>
            ))
        )}
      </div>
    </Shell>
  );
}

export function TeacherLeavePage() {
  const { courses } = useTeacherCourses();
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({ studentName: '', courseTitle: '', reason: '', from: '', to: '' });

  useEffect(() => {
    setBusy(true);
    fetchLeaves()
      .then(setRows)
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }, []);

  useEffect(() => {
    if (!form.courseTitle && courses[0]) setForm((f) => ({ ...f, courseTitle: courses[0].title }));
  }, [courses, form.courseTitle]);

  async function add(e) {
    e.preventDefault();
    setError('');
    try {
      const row = await createLeave(form);
      setRows((prev) => [row, ...prev]);
      setForm((f) => ({ ...f, studentName: '', reason: '', from: '', to: '' }));
    } catch (err) {
      setError(err.message);
    }
  }

  async function setStatus(id, status) {
    setError('');
    try {
      const updated = await updateLeaveStatus(id, status);
      setRows((prev) => prev.map((r) => ((r.id === id || r._id === id) ? updated : r)));
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <Shell courses={courses}>
      <PageHead title="Leave Management" subtitle="Log and approve student leave requests." />
      {error && <ErrorState message={error} />}
      <form onSubmit={add} className="tdash-card grid gap-3 sm:grid-cols-2 mb-4">
        <label className="feham-label">
          Student name
          <input className="feham-field mt-1" value={form.studentName} onChange={(e) => setForm((f) => ({ ...f, studentName: e.target.value }))} required />
        </label>
        <label className="feham-label">
          Course
          <select className="feham-field mt-1" value={form.courseTitle} onChange={(e) => setForm((f) => ({ ...f, courseTitle: e.target.value }))}>
            {courses.map((c) => <option key={c._id}>{c.title}</option>)}
            {!courses.length && <option>General</option>}
          </select>
        </label>
        <label className="feham-label">
          From
          <input type="date" className="feham-field mt-1" value={form.from} onChange={(e) => setForm((f) => ({ ...f, from: e.target.value }))} required />
        </label>
        <label className="feham-label">
          To
          <input type="date" className="feham-field mt-1" value={form.to} onChange={(e) => setForm((f) => ({ ...f, to: e.target.value }))} required />
        </label>
        <label className="feham-label sm:col-span-2">
          Reason
          <input className="feham-field mt-1" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} required />
        </label>
        <button type="submit" className="tdash-btn-primary sm:col-span-2">Add leave request</button>
      </form>

      <div className="tdash-course-list">
        {busy ? (
          <LoadingState text="Loading leave requests…" />
        ) : rows.length === 0 ? (
          <EmptyState title="No leave requests">New requests show here for approval.</EmptyState>
        ) : (
          rows.map((r) => (
            <article key={r.id || r._id} className="tdash-course-row">
              <div>
                <h3 className="tdash-course-title">{r.studentName}</h3>
                <p className="tdash-muted text-sm">
                  {r.courseTitle} · {r.from} → {r.to} · {r.reason}
                </p>
                <span className={`tdash-pill ${r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'navy' : 'teal'} mt-2 inline-flex`}>
                  {r.status}
                </span>
              </div>
              {r.status === 'pending' && (
                <div className="tdash-course-actions">
                  <button type="button" className="tdash-btn-primary" onClick={() => setStatus(r.id || r._id, 'approved')}>Approve</button>
                  <button type="button" className="tdash-btn-ghost" onClick={() => setStatus(r.id || r._id, 'rejected')}>Reject</button>
                </div>
              )}
            </article>
          ))
        )}
      </div>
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
            <div className="tdash-card-head"><h2>Quiz activity</h2><Link to="/leaderboard" className="tdash-pill teal">Leaderboard</Link></div>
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
