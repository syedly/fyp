import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Filter,
  GraduationCap,
  LayoutGrid,
  Plus,
  Users,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { toYouTubeThumbUrl } from '../lib/youtube';
import { fetchTimetable } from '../lib/teacherStore';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LOW_ATTENDANCE = 75;
const attendanceNote = (pct) => (pct == null ? 'No sessions yet' : pct < LOW_ATTENDANCE ? `Below ${LOW_ATTENDANCE}%` : 'On track');
const SERIES_COLORS = ['#0d8f84', '#5b8def'];

function heatCells(pct) {
  const filled = Math.max(0, Math.min(21, Math.round(((pct ?? 0) / 100) * 21)));
  return Array.from({ length: 21 }, (_, i) => i < filled);
}

function ReminderIcon({ tone }) {
  if (tone === 'amber') return <Clock3 className="w-3.5 h-3.5" />;
  if (tone === 'navy') return <CheckCircle2 className="w-3.5 h-3.5" />;
  return <CalendarDays className="w-3.5 h-3.5" />;
}

function GradeBars({ avg, top }) {
  const a = Math.max(8, Math.min(100, avg || 0));
  const t = Math.max(a, Math.min(100, top || a));
  return (
    <div className="tclasses-grade-bars" aria-hidden="true">
      <span style={{ height: `${a}%` }} className="avg" />
      <span style={{ height: `${t}%` }} className="top" />
    </div>
  );
}

function AttendanceChart({ courses, dayMatrix }) {
  return (
    <div className="tclasses-att-chart" role="img" aria-label="Attendance by weekday">
      {DAY_LABELS.map((label, day) => (
        <div key={label} className="tclasses-att-col">
          <div className="tclasses-att-track">
            {courses.slice(0, 2).map((c, i) => {
              const value = dayMatrix[c._id]?.[day] ?? 0;
              return (
                <span
                  key={c._id}
                  className="tclasses-att-bar"
                  style={{
                    height: `${Math.max(value ? 8 : 2, value)}%`,
                    background: SERIES_COLORS[i],
                  }}
                  title={`${c.title}: ${value || 0}%`}
                />
              );
            })}
          </div>
          <em>{label.slice(0, 2)}</em>
        </div>
      ))}
      {courses.length > 0 && (
        <ul className="tclasses-att-legend">
          {courses.slice(0, 2).map((c, i) => (
            <li key={c._id} title={c.title}>
              <i style={{ background: SERIES_COLORS[i] }} />
              <span>{c.title}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GradeArea({ buckets }) {
  const total = buckets.reduce((n, b) => n + b.value, 0) || 1;
  const points = buckets.map((b, i) => {
    const x = (i / Math.max(1, buckets.length - 1)) * 100;
    const y = 100 - Math.max(8, (b.value / total) * 100);
    return `${x},${y}`;
  });
  const area = `0,100 ${points.join(' ')} 100,100`;
  const line = points.join(' ');

  return (
    <div className="tclasses-grade-area">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="tclassesGradeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0d8f84" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#0d8f84" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <polygon points={area} fill="url(#tclassesGradeFill)" />
        <polyline points={line} fill="none" stroke="#0d8f84" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <ul>
        {buckets.map((b) => (
          <li key={b.label}>
            <span>{b.label}</span>
            <strong>{Math.round((b.value / total) * 100)}%</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ClassCard({ item }) {
  const { course, quizCount, attendancePct, classAvg, classTop, nextLecture, lecturePreview, terms } = item;
  const students = course.enrolledStudents?.length || 0;
  const lectures = course.lectures?.length || 0;
  const thumb = lecturePreview?.type === 'youtube' ? toYouTubeThumbUrl(lecturePreview.contentUrl) : null;
  const hasAttendance = attendancePct != null;
  const hasGrades = classAvg != null;

  return (
    <article className="tclasses-card">
      <header className="tclasses-card-head">
        <div className="min-w-0">
          <h3 title={course.title}>{course.title}</h3>
          <div className="tclasses-tags">
            <span className="is-active">{terms?.length ? `Active · ${terms.join(', ')}` : 'Active · Own class'}</span>
            {nextLecture && (
              <span className="is-next" title={nextLecture}>
                Next Lecture · {nextLecture}
              </span>
            )}
          </div>
        </div>
      </header>

      <ul className="tclasses-quick">
        <li><strong>{students}</strong> Students</li>
        <li><strong>{lectures}</strong> Lectures</li>
        <li><strong>{quizCount}</strong> Quizzes</li>
        <li>
          <strong>{hasAttendance ? `${attendancePct}%` : '—'}</strong>
          {' '}Attendance
        </li>
        <li>
          <strong>{hasGrades ? `${classAvg}%` : '—'}</strong>
          {' '}Class Avg
        </li>
      </ul>

      <div className="tclasses-card-grid">
        <div className="tclasses-pane">
          <p className="tclasses-pane-label">Lectures</p>
          <div className="tclasses-thumb">
            {thumb ? <img src={thumb} alt="" /> : <BookOpen className="w-7 h-7 opacity-40" />}
          </div>
          <p className="tclasses-pane-title" title={lecturePreview?.title || undefined}>
            {lecturePreview?.title || 'No lecture yet'}
          </p>
        </div>

        <div className="tclasses-pane">
          <p className="tclasses-pane-label">Attendance</p>
          <div className="tclasses-pane-stack">
            <p className="tclasses-pane-big">{hasAttendance ? `${attendancePct}%` : 'N/A'}</p>
            <div className={`tclasses-heat ${hasAttendance ? '' : 'is-empty'}`} aria-hidden="true">
              {heatCells(hasAttendance ? attendancePct : 0).map((on, i) => (
                <i key={i} className={on ? 'on' : ''} />
              ))}
            </div>
            <p className="tclasses-pane-note">{attendanceNote(attendancePct)}</p>
          </div>
        </div>

        <div className="tclasses-pane">
          <p className="tclasses-pane-label">Gradebook</p>
          <div className="tclasses-grade-row">
            <div className="tclasses-grade-copy">
              <p className="tclasses-pane-big">{hasGrades ? `${classAvg}%` : 'N/A'}</p>
              <p className="tclasses-pane-note">Class average</p>
              <p className="tclasses-grade-top">
                Class top <strong>{classTop == null ? '—' : `${classTop}%`}</strong>
              </p>
            </div>
            <div className="tclasses-grade-viz">
              <GradeBars avg={classAvg || 0} top={classTop || 0} />
              <div className="tclasses-grade-keys" aria-hidden="true">
                <span>Avg</span>
                <span>Top</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <footer className="tclasses-card-foot">
        <Link to={`/courses/${course._id}`} className="tdash-btn-ghost">
          <BookOpen className="w-4 h-4" /> Open Course
        </Link>
        <Link to={`/courses/${course._id}/attendance`} className="tdash-btn-ghost">
          <ClipboardList className="w-4 h-4" /> Take Attendance
        </Link>
        <Link to={`/gradebook/${course._id}`} className="tdash-btn-ghost">
          <BarChart3 className="w-4 h-4" /> View Gradebook
        </Link>
      </footer>
    </article>
  );
}

export default function TeacherClassesDashboard() {
  const { courses, loading, error, setCourses } = useTeacherCourses();
  const [tab, setTab] = useState('overview');
  const [filterId, setFilterId] = useState('all');
  const [enriching, setEnriching] = useState(false);
  const [details, setDetails] = useState({});
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [createError, setCreateError] = useState('');
  const [timetable, setTimetable] = useState([]);

  useEffect(() => {
    fetchTimetable().then(setTimetable).catch(() => setTimetable([]));
  }, []);

  useEffect(() => {
    if (!courses.length) {
      setDetails({});
      return undefined;
    }
    let alive = true;
    setEnriching(true);
    Promise.all(
      courses.map(async (c) => {
        const [quizzes, roster, attendance, full] = await Promise.all([
          apiJSON(`/courses/${c._id}/quizzes`).then((d) => d.quizzes || []).catch(() => []),
          apiJSON(`/courses/${c._id}/roster`).then((d) => d).catch(() => null),
          apiJSON(`/courses/${c._id}/attendance`).then((d) => d).catch(() => null),
          apiJSON(`/courses/${c._id}`).then((d) => d.course).catch(() => c),
        ]);

        const students = roster?.students || [];
        const scored = students.filter((s) => s.courseAverage != null);
        const att = students.filter((s) => s.attendancePercent != null);
        const classAvg = scored.length
          ? Math.round((scored.reduce((n, s) => n + s.courseAverage, 0) / scored.length) * 10) / 10
          : null;
        const classTop = scored.length ? Math.max(...scored.map((s) => s.courseAverage)) : null;
        const attendancePct = att.length
          ? Math.round(att.reduce((n, s) => n + s.attendancePercent, 0) / att.length)
          : null;

        const lectures = full?.lectures || c.lectures || [];
        const lecturePreview =
          [...lectures].reverse().find((l) => l.type === 'youtube' && l.contentUrl) || lectures[0] || null;

        const enrolled = attendance?.enrolledCount || c.enrolledStudents?.length || 0;
        const dayRates = Array(7).fill(null).map(() => []);
        (attendance?.records || []).forEach((r) => {
          const day = new Date(r.sessionOpenedAt).getDay();
          const rate = enrolled ? Math.round((r.checkedInCount / enrolled) * 100) : 0;
          dayRates[day].push(rate);
        });
        const byDay = dayRates.map((vals) =>
          vals.length ? Math.round(vals.reduce((n, v) => n + v, 0) / vals.length) : attendancePct || 0,
        );

        const today = new Date().getDay();
        const slots = timetable
          .filter((s) => String(s.courseId) === String(c._id) || s.title === c.title)
          .sort((a, b) => Number(a.day) - Number(b.day) || String(a.time).localeCompare(String(b.time)));
        const todaySlot = slots.find((s) => Number(s.day) === today);
        const next = todaySlot || slots[0];
        const nextLecture = next
          ? `${Number(next.day) === today ? 'Today' : DAY_LABELS[Number(next.day)]} ${next.time}`
          : lectures[0]
            ? lectures[0].title
            : null;

        const pendingSubs = quizzes.reduce((n, q) => n + (q.submissionCount || 0), 0);

        return [
          c._id,
          {
            course: { ...c, lectures },
            quizCount: quizzes.length,
            pendingSubs,
            attendancePct,
            classAvg,
            classTop,
            nextLecture,
            lecturePreview,
            attendanceRecords: attendance?.records || [],
            rosterStudents: students,
            terms: roster?.terms || [],
            quizzes,
            byDay,
          },
        ];
      }),
    )
      .then((pairs) => {
        if (!alive) return;
        setDetails(Object.fromEntries(pairs));
      })
      .finally(() => {
        if (alive) setEnriching(false);
      });

    return () => {
      alive = false;
    };
  }, [courses, timetable]);

  const items = useMemo(() => {
    const list = courses.map((c) => details[c._id] || {
      course: c,
      quizCount: 0,
      pendingSubs: 0,
      attendancePct: null,
      classAvg: null,
      classTop: null,
      nextLecture: null,
      lecturePreview: (c.lectures || [])[0] || null,
      attendanceRecords: [],
      rosterStudents: [],
      quizzes: [],
      byDay: Array(7).fill(0),
    });
    if (filterId === 'all') return list;
    return list.filter((i) => i.course._id === filterId);
  }, [courses, details, filterId]);

  const metrics = useMemo(() => {
    const totalStudents = courses.reduce((n, c) => n + (c.enrolledStudents?.length || 0), 0);
    const attValues = Object.values(details).map((d) => d.attendancePct).filter((v) => v != null);
    const avgAtt = attValues.length
      ? Math.round((attValues.reduce((n, v) => n + v, 0) / attValues.length) * 10) / 10
      : null;
    const pending = Object.values(details).reduce((n, d) => n + (d.pendingSubs || 0), 0);
    return {
      classes: courses.length,
      students: totalStudents,
      avgAtt,
      pending,
      names: courses.slice(0, 2).map((c) => c.title).join(', '),
      terms: [...new Set(Object.values(details).flatMap((d) => d.terms || []))],
    };
  }, [courses, details]);

  const dayMatrix = useMemo(() => {
    const map = {};
    Object.entries(details).forEach(([id, d]) => {
      map[id] = d.byDay || Array(7).fill(0);
    });
    return map;
  }, [details]);

  const gradeBuckets = useMemo(() => {
    const all = Object.values(details).flatMap((d) => d.rosterStudents || []);
    const scores = all.map((s) => s.courseAverage).filter((v) => v != null);
    return [
      { label: 'A', value: scores.filter((v) => v >= 85).length },
      { label: 'B', value: scores.filter((v) => v >= 70 && v < 85).length },
      { label: 'C', value: scores.filter((v) => v >= 55 && v < 70).length },
      { label: 'D/F', value: scores.filter((v) => v < 55).length },
    ];
  }, [details]);

  const topPerformers = useMemo(() => {
    return Object.values(details)
      .flatMap((d) => d.rosterStudents || [])
      .filter((s) => (s.courseAverage || 0) >= 85)
      .sort((a, b) => (b.courseAverage || 0) - (a.courseAverage || 0))
      .slice(0, 2)
      .map((s) => s.name)
      .join(', ');
  }, [details]);

  const reminders = useMemo(() => {
    const list = [];
    items.slice(0, 2).forEach((item) => {
      if (item.nextLecture) {
        list.push({
          id: `next-${item.course._id}`,
          tone: 'teal',
          title: `Upcoming: ${item.course.title}`,
          detail: item.nextLecture,
        });
      }
      if (item.attendancePct == null || !item.attendanceRecords.length) {
        list.push({
          id: `att-${item.course._id}`,
          tone: 'amber',
          title: 'Missing attendance marks',
          detail: `Open a window for ${item.course.title}`,
        });
      }
    });
    if (metrics.pending > 0) {
      list.push({
        id: 'grade',
        tone: 'navy',
        title: 'Items need grading',
        detail: `${metrics.pending} quiz submission${metrics.pending === 1 ? '' : 's'} to review`,
      });
    }
    if (!list.length) {
      list.push({
        id: 'idle',
        tone: 'teal',
        title: 'You’re all caught up',
        detail: 'No urgent class actions right now',
      });
    }
    return list.slice(0, 4);
  }, [items, metrics.pending]);

  async function createClass(e) {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const { course } = await apiJSON('/courses', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      setCourses((prev) => [...prev, course]);
      setNewTitle('');
      setShowCreate(false);
    } catch (err) {
      setCreateError(err.message);
    } finally {
      setCreating(false);
    }
  }

  const tabs = [
    { key: 'overview', label: 'Classes Overview', icon: LayoutGrid },
    { key: 'lectures', label: 'Open / Lectures', icon: BookOpen },
    { key: 'attendance', label: 'Attendance Tracker', icon: ClipboardList },
    { key: 'gradebook', label: 'Gradebook & Analytics', icon: BarChart3 },
  ];

  const rightPanel = (
    <>
      <section className="tdash-card">
        <div className="tdash-card-head">
          <h3>Attendance Insights</h3>
        </div>
        <AttendanceChart courses={courses} dayMatrix={dayMatrix} />
      </section>

      <section className="tdash-card">
        <div className="tdash-card-head">
          <h3>Gradebook Overview</h3>
        </div>
        <GradeArea buckets={gradeBuckets} />
        <ul className="tclasses-alerts">
          <li>
            <strong>Top performers</strong>
            <span>{topPerformers || 'No scores yet'}</span>
          </li>
          <li>
            <strong>Items need grading</strong>
            <span>{metrics.pending} submission{metrics.pending === 1 ? '' : 's'}</span>
          </li>
        </ul>
      </section>

      <section className="tdash-card">
        <div className="tdash-card-head">
          <h3>Smart Reminders</h3>
          <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
        </div>
        <ul className="tdash-reminders">
          {reminders.map((r) => (
            <li key={r.id}>
              <span className={`tdash-rem-icon ${r.tone}`} aria-hidden="true">
                <ReminderIcon tone={r.tone} />
              </span>
              <div>
                <p className="font-semibold text-sm text-[#1e2f4d]">{r.title}</p>
                <p className="tdash-muted text-xs">{r.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );

  return (
    <TeacherDashLayout courses={courses} rightPanel={rightPanel}>
      <div className="tclasses">
        <div className="tcourse-crumbs">
          <Link to="/dashboard">Dashboard</Link>
          <span>/</span>
          <span>My Classes</span>
        </div>

        <div className="tdash-page-head">
          <div>
            <h1 className="tdash-page-title">My Classes</h1>
            <p className="tdash-lead">Manage your active classes, track attendance, and oversee student grades.</p>
          </div>
          <div className="tdash-page-actions">
            {metrics.terms.length > 0 && <span className="tclasses-term">Term: {metrics.terms.join(', ')}</span>}
            <button type="button" className="tdash-btn-primary" onClick={() => setShowCreate((v) => !v)}>
              <Plus className="w-4 h-4" /> Create New Class
            </button>
            <label className="tclasses-filter">
              <Filter className="w-3.5 h-3.5" />
              <select value={filterId} onChange={(e) => setFilterId(e.target.value)} aria-label="Filter by course">
                <option value="all">Filter by course</option>
                {courses.map((c) => (
                  <option key={c._id} value={c._id}>{c.title}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {showCreate && (
          <form onSubmit={createClass} className="tdash-create-bar">
            <input
              className="feham-field flex-1"
              placeholder="e.g. Computer Science — Section A"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
              maxLength={200}
              autoFocus
            />
            <button className="tdash-btn-primary" type="submit" disabled={creating}>
              {creating ? 'Creating…' : 'Save class'}
            </button>
            <button type="button" className="tdash-btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
          </form>
        )}
        {createError && <ErrorState message={createError} />}

        <section className="tclasses-metrics" aria-label="Class metrics">
          <article>
            <div className="tclasses-metric-icon"><GraduationCap className="w-4 h-4" /></div>
            <div className="tclasses-metric-body">
              <p className="label">Total Classes</p>
              <p className="value">
                {metrics.classes}
                <em>Active Class{metrics.classes === 1 ? '' : 'es'}</em>
              </p>
              <p className="hint" title={metrics.names || undefined}>
                {metrics.names || 'Create your first class'}
              </p>
            </div>
          </article>
          <article>
            <div className="tclasses-metric-icon"><Users className="w-4 h-4" /></div>
            <div className="tclasses-metric-body">
              <p className="label">Total Enrolled</p>
              <p className="value">
                {metrics.students}
                <em>Students</em>
              </p>
              <p className="hint">Across all active classes</p>
            </div>
          </article>
          <article>
            <div className="tclasses-metric-icon"><ClipboardList className="w-4 h-4" /></div>
            <div className="tclasses-metric-body">
              <p className="label">Avg. Attendance</p>
              <p className="value">
                {metrics.avgAtt == null ? '—' : `${metrics.avgAtt}%`}
              </p>
              <p className="hint">{attendanceNote(metrics.avgAtt)}</p>
            </div>
          </article>
          <article>
            <div className="tclasses-metric-icon"><BarChart3 className="w-4 h-4" /></div>
            <div className="tclasses-metric-body">
              <p className="label">Pending Grading</p>
              <p className="value">{metrics.pending}</p>
              <p className="hint">Quizzes to review</p>
            </div>
          </article>
        </section>

        <nav className="tclasses-tabs" aria-label="My Classes sections">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className={`tclasses-tab ${tab === key ? 'is-active' : ''}`}
              onClick={() => setTab(key)}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          ))}
        </nav>

        {error && <ErrorState message={error} />}
        {loading || enriching ? (
          <LoadingState text="Loading classes…" />
        ) : courses.length === 0 ? (
          <EmptyState title="No classes yet">Use Create New Class to start teaching.</EmptyState>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="tclasses-main">
                {items.map((item) => (
                  <ClassCard key={item.course._id} item={item} />
                ))}
              </div>
            )}

            {tab === 'lectures' && (
              <div className="tclasses-list">
                {items.map((item) => (
                  <article key={item.course._id} className="tclasses-row">
                    <div>
                      <h3>{item.course.title}</h3>
                      <p className="tdash-muted text-sm">
                        {item.course.lectures?.length || 0} lectures
                        {item.lecturePreview ? ` · Latest: ${item.lecturePreview.title}` : ''}
                      </p>
                    </div>
                    <Link to={`/courses/${item.course._id}?tab=lectures`} className="tdash-btn-primary">
                      Open lectures
                    </Link>
                  </article>
                ))}
              </div>
            )}

            {tab === 'attendance' && (
              <div className="tclasses-list">
                {items.map((item) => (
                  <article key={item.course._id} className="tclasses-row">
                    <div>
                      <h3>{item.course.title}</h3>
                      <p className="tdash-muted text-sm">
                        {item.attendancePct == null ? 'No attendance sessions yet' : `${item.attendancePct}% average attendance`}
                        {' · '}
                        {item.attendanceRecords.length} session{item.attendanceRecords.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <Link to={`/courses/${item.course._id}/attendance`} className="tdash-btn-primary">
                      Take attendance
                    </Link>
                  </article>
                ))}
              </div>
            )}

            {tab === 'gradebook' && (
              <div className="tclasses-list">
                {items.map((item) => (
                  <article key={item.course._id} className="tclasses-row">
                    <div>
                      <h3>{item.course.title}</h3>
                      <p className="tdash-muted text-sm">
                        Avg {item.classAvg == null ? '—' : `${item.classAvg}%`}
                        {' · '}
                        Top {item.classTop == null ? '—' : `${item.classTop}%`}
                        {' · '}
                        {item.quizCount} quiz{item.quizCount === 1 ? '' : 'zes'}
                      </p>
                    </div>
                    <Link to={`/gradebook/${item.course._id}`} className="tdash-btn-primary">
                      Open gradebook
                    </Link>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </TeacherDashLayout>
  );
}
