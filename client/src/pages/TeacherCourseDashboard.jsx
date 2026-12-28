import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock3,
  FileText,
  FolderOpen,
  Megaphone,
  MessagesSquare,
  Paperclip,
  MapPin,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LiveBadge, LoadingState, formatDate } from '../components/ui';
import { toYouTubeEmbedUrl, toYouTubeThumbUrl } from '../lib/youtube';
import { fetchTimetable } from '../lib/teacherStore';
import { AnnouncementsPanel, AssignmentsPanel, AttendanceSummaryPanel, MaterialsPanel } from '../components/course/Coursework';
import ForumPanel from '../components/course/Forum';
import { useLazyJSON } from '../hooks/useLazyJSON';

const EMPTY_LECTURE = { title: '', type: 'youtube', contentUrl: '', richTextBody: '' };
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function LectureForm({ initial, onSave, onCancel, saveLabel }) {
  const [lecture, setLecture] = useState(initial);
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(lecture);
    } finally {
      setSaving(false);
    }
  }
  return (
    <form onSubmit={submit} className="tcourse-form">
      <input
        className="feham-field"
        placeholder="Lecture title"
        value={lecture.title}
        onChange={(e) => setLecture((l) => ({ ...l, title: e.target.value }))}
        required
        maxLength={200}
      />
      <select className="feham-field" value={lecture.type} onChange={(e) => setLecture((l) => ({ ...l, type: e.target.value }))}>
        <option value="youtube">YouTube</option>
        <option value="video">Video</option>
        <option value="file">File</option>
        <option value="richtext">Rich text</option>
      </select>
      {lecture.type !== 'richtext' ? (
        <input
          type="url"
          className="feham-field"
          placeholder={lecture.type === 'youtube' ? 'https://www.youtube.com/watch?v=…' : 'Content URL (https://…)'}
          value={lecture.contentUrl || ''}
          onChange={(e) => setLecture((l) => ({ ...l, contentUrl: e.target.value }))}
        />
      ) : (
        <textarea
          className="feham-field h-28"
          placeholder="Lecture notes…"
          value={lecture.richTextBody || ''}
          onChange={(e) => setLecture((l) => ({ ...l, richTextBody: e.target.value }))}
        />
      )}
      <div className="flex gap-2">
        <button className="tdash-btn-primary" type="submit" disabled={saving}>
          {saveLabel}
        </button>
        <button type="button" onClick={onCancel} className="tdash-btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  );
}

function LectureMedia({ lec, watching, onWatch }) {
  const embed = lec.type === 'youtube' ? toYouTubeEmbedUrl(lec.contentUrl) : null;
  const thumb = lec.type === 'youtube' ? toYouTubeThumbUrl(lec.contentUrl) : null;

  if (watching && embed) {
    return (
      <div className="tcourse-media is-playing">
        <iframe
          src={`${embed}?autoplay=1`}
          title={lec.title}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  if (thumb) {
    return (
      <button type="button" className="tcourse-media" onClick={onWatch}>
        <img src={thumb} alt="" />
        <span className="tcourse-play"><Play className="w-6 h-6" fill="currentColor" /></span>
      </button>
    );
  }

  if (lec.type === 'richtext') {
    return (
      <div className="tcourse-media tcourse-media-text">
        <p>{(lec.richTextBody || 'Text lecture').slice(0, 180)}{(lec.richTextBody || '').length > 180 ? '…' : ''}</p>
      </div>
    );
  }

  return (
    <div className="tcourse-media tcourse-media-file">
      <FolderOpen className="w-8 h-8" />
      <span>{lec.type} resource</span>
    </div>
  );
}

function FeaturedLectureCard({ lec, index, courseId, onEdit, onDelete }) {
  const [watching, setWatching] = useState(false);
  return (
    <article className="tcourse-lec tcourse-lec-feature">
      <div className="tcourse-lec-top">
        <div className="min-w-0">
          <h3 className="tcourse-lec-title">
            {index + 1}. {lec.title}
          </h3>
          <div className="tcourse-tags">
            <span className="tcourse-tag">{lec.type}</span>
            <span className="tcourse-tag is-live">Published</span>
          </div>
        </div>
        <div className="tcourse-lec-actions">
          <button type="button" className="tdash-btn-ghost" onClick={onEdit}>
            <Pencil className="w-3.5 h-3.5" /> Edit
          </button>
          <button type="button" className="tdash-btn-ghost text-red-600" onClick={onDelete}>
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>
      </div>

      <div className="tcourse-lec-grid">
        <LectureMedia lec={lec} watching={watching} onWatch={() => setWatching(true)} />
        <div className="tcourse-lec-meta">
          <h4>{lec.title}</h4>
          <p className="tdash-muted text-sm">
            {lec.type === 'richtext'
              ? 'Text lesson ready for students.'
              : lec.contentUrl
                ? 'Lesson media linked and ready for class.'
                : 'Add a content URL to publish this lecture fully.'}
          </p>
          <dl className="tcourse-meta-grid">
            <div>
              <dt>Type</dt>
              <dd>{lec.type}</dd>
            </div>
            <div>
              <dt>Attached materials</dt>
              <dd>{lec.contentUrl || lec.richTextBody ? '1 resource' : 'None yet'}</dd>
            </div>
            <div>
              <dt>Course link</dt>
              <dd>This course</dd>
            </div>
            <div>
              <dt>Date published</dt>
              <dd>{lec.createdAt ? formatDate(lec.createdAt) : '—'}</dd>
            </div>
          </dl>
          <div className="tcourse-lec-cta">
            {lec.type === 'youtube' && lec.contentUrl && (
              <button type="button" className="tdash-btn-primary" onClick={() => setWatching(true)}>
                <Play className="w-4 h-4" /> View Video
              </button>
            )}
            {(lec.type === 'video' || lec.type === 'file') && lec.contentUrl && (
              <a href={lec.contentUrl} target="_blank" rel="noopener noreferrer" className="tdash-btn-primary">
                Open resource
              </a>
            )}
            <button type="button" className="tdash-btn-ghost" onClick={onEdit}>
              Edit Lecture Details
            </button>
            <Link to={`/courses/${courseId}/attendance`} className="tdash-btn-ghost">
              Manage Attendance
            </Link>
            <button
              type="button"
              className="tdash-btn-ghost"
              onClick={() => window.dispatchEvent(new CustomEvent('feham:open-assistant'))}
            >
              <Sparkles className="w-4 h-4" /> AI Lecture Summary
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function CompactLectureCard({ lec, index, onEdit, onDelete, onWatch }) {
  const thumb = lec.type === 'youtube' ? toYouTubeThumbUrl(lec.contentUrl) : null;
  return (
    <article className="tcourse-lec tcourse-lec-card">
      <div className="tcourse-lec-top">
        <h3 className="tcourse-lec-title">
          {index + 1}. {lec.title}
        </h3>
        <div className="tcourse-tags">
          <span className="tcourse-tag">{lec.type}</span>
          <span className="tcourse-tag is-live">Published</span>
        </div>
      </div>
      {lec.contentUrl ? (
        <button type="button" className="tcourse-media tcourse-media-sm" onClick={onWatch} aria-label={`Open ${lec.title} in a new tab`}>
          {thumb ? <img src={thumb} alt="" /> : <FolderOpen className="w-7 h-7 opacity-50" />}
          <span className="tcourse-play"><Play className="w-5 h-5" fill="currentColor" /></span>
        </button>
      ) : (
        // A text lecture has nothing to play: show the start of its text instead.
        <div className="tcourse-media tcourse-media-sm tcourse-media-text">
          <p>{(lec.richTextBody || 'Text lecture').slice(0, 180)}{(lec.richTextBody || '').length > 180 ? '…' : ''}</p>
        </div>
      )}
      <p className="tdash-muted text-xs mt-2">{lec.createdAt ? formatDate(lec.createdAt) : 'Ready for students'}</p>
      <div className="tcourse-lec-cta mt-3">
        <button type="button" className="tdash-btn-ghost" onClick={onEdit}>
          <Pencil className="w-3.5 h-3.5" /> Edit
        </button>
        <button type="button" className="tdash-btn-ghost text-red-600" onClick={onDelete}>
          <Trash2 className="w-3.5 h-3.5" /> Delete
        </button>
      </div>
    </article>
  );
}

function QuizzesPanel({ courseId }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/quizzes`, true);
  const quizzes = data?.quizzes || [];
  if (loading || (!data && !error)) return <LoadingState text="Loading quizzes…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <section className="tcourse-section">
      <div className="tcourse-toolbar">
        <h2>Quizzes</h2>
        <Link to={`/quiz/create?courseId=${courseId}`} className="tdash-btn-primary">
          <Plus className="w-4 h-4" /> New quiz
        </Link>
      </div>
      {quizzes.length === 0 ? (
        <EmptyState title="No quizzes yet">Create a quiz for this course.</EmptyState>
      ) : (
        <div className="tcourse-list">
          {quizzes.map((q) => (
            <article key={q._id} className="tcourse-row">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-[#1e2f4d]">{q.title}</h3>
                  {q.isLive && <LiveBadge />}
                </div>
                <p className="tdash-muted text-sm">
                  {q.questionCount || 0} questions · {q.submissionCount || 0} submissions
                  {q.isLive && <> · Code <span className="font-mono font-bold text-[#0d8f84]">{q.accessCode}</span></>}
                </p>
              </div>
              <div className="tcourse-lec-cta">
                <Link to={`/quiz/${q._id}/manage`} className="tdash-pill teal">Manage</Link>
                <Link to={`/quiz/${q._id}/results`} className="tdash-pill navy">Results</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function RosterPanel({ courseId }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/roster`, true);
  if (loading || (!data && !error)) return <LoadingState text="Loading roster…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data.students?.length) return <EmptyState title="No students enrolled">Share the course so students can join.</EmptyState>;
  return (
    <section className="tcourse-section">
      <div className="tcourse-toolbar">
        <h2>Roster</h2>
        <p className="tdash-muted text-sm">
          {data.students.length} students · {data.totalSessions} attendance session{data.totalSessions === 1 ? '' : 's'}
        </p>
      </div>
      <div className="tdash-card overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-gray-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Student</th>
              <th className="px-4 py-3 font-semibold">Email</th>
              <th className="px-4 py-3 font-semibold">Attendance</th>
              <th className="px-4 py-3 font-semibold">Average</th>
            </tr>
          </thead>
          <tbody>
            {data.students.map((s) => (
              <tr key={s._id} className="border-t border-gray-100">
                <td className="px-4 py-3 font-medium">{s.name}{s.rollNumber && <span className="block text-xs font-normal text-gray-500">{s.rollNumber}</span>}</td>
                <td className="px-4 py-3 text-gray-600">{s.email}</td>
                <td className="px-4 py-3">{s.attendancePercent == null ? '–' : `${s.attendancePercent}%`}</td>
                <td className="px-4 py-3 font-bold">{s.courseAverage == null ? '–' : `${s.courseAverage}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function AttendancePanel({ courseId }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/attendance`, true);
  const [open, setOpen] = useState(null);
  if (loading || (!data && !error)) return <LoadingState text="Loading attendance…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <section className="tcourse-section">
      <div className="tcourse-toolbar">
        <h2>Attendance</h2>
        <Link to={`/courses/${courseId}/attendance`} className="tdash-btn-primary">
          Open attendance
        </Link>
      </div>
      {data.records.length === 0 ? (
        <EmptyState title="No sessions yet">Open an attendance window for this class.</EmptyState>
      ) : (
        <div className="tcourse-list">
          {data.records.map((r) => {
            const expanded = open === r._id;
            return (
              <article key={r._id} className="tcourse-row is-stack">
                <button type="button" className="tcourse-acc-btn" onClick={() => setOpen(expanded ? null : r._id)} aria-expanded={expanded}>
                  <span className="inline-flex items-center gap-2">
                    {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    <strong>{formatDate(r.sessionOpenedAt)}</strong>
                    {r.isOpen && <span className="tdash-pill green">open</span>}
                    {r.geoFence?.enabled && (
                      <span className="inline-flex items-center gap-1 text-xs text-gray-500">
                        <MapPin className="w-3 h-3" /> {r.geoFence.radiusMeters} m
                      </span>
                    )}
                  </span>
                  <span className="tdash-muted text-sm">{r.checkedInCount} / {data.enrolledCount} checked in</span>
                </button>
                {expanded && (
                  <div className="tcourse-acc-body">
                    {r.checkedIn.length === 0 ? (
                      <p className="tdash-muted text-sm">Nobody checked in.</p>
                    ) : (
                      <ul className="text-sm space-y-1">
                        {r.checkedIn.map((p, i) => (
                          <li key={i} className="flex justify-between gap-3">
                            <span>{p.name} <span className="text-gray-500">{p.email}</span></span>
                            <span className="text-gray-500">{formatDate(p.checkedInAt)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ResourcesPanel({ lectures }) {
  const resources = lectures.filter((l) => l.contentUrl || l.richTextBody);
  return (
    <section className="tcourse-section">
      <div className="tcourse-toolbar">
        <h2>Resources & Files</h2>
      </div>
      {resources.length === 0 ? (
        <EmptyState title="No resources yet">Add lecture media or notes to build this library.</EmptyState>
      ) : (
        <div className="tcourse-list">
          {resources.map((l) => (
            <article key={l._id} className="tcourse-row">
              <div>
                <h3 className="font-semibold text-[#1e2f4d]">{l.title}</h3>
                <p className="tdash-muted text-sm">{l.type} · {l.createdAt ? formatDate(l.createdAt) : '—'}</p>
              </div>
              {l.contentUrl ? (
                <a href={l.contentUrl} target="_blank" rel="noopener noreferrer" className="tdash-pill teal">
                  Open
                </a>
              ) : (
                <span className="tdash-pill navy">Notes</span>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export default function TeacherCourseDashboard({
  course,
  setCourse,
  courseId,
  error,
  setError,
}) {
  const { courses } = useTeacherCourses();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') || 'lectures';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [addingLecture, setAddingLecture] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [quizCount, setQuizCount] = useState(0);
  const [classAvg, setClassAvg] = useState(null);
  const [attPct, setAttPct] = useState(null);
  const [nextSlot, setNextSlot] = useState(null);

  // Uploaded files live in the Materials tab.
  const lectures = (course.lectures || []).filter((l) => l.type !== 'upload');
  const students = course.enrolledStudents?.length || 0;

  useEffect(() => {
    let alive = true;
    Promise.all([
      apiJSON(`/courses/${courseId}/quizzes`).then((d) => d.quizzes || []).catch(() => []),
      apiJSON(`/courses/${courseId}/roster`).then((d) => d).catch(() => null),
      fetchTimetable().catch(() => []),
    ]).then(([quizzes, roster, slots]) => {
      if (!alive) return;
      setQuizCount(quizzes.length);
      if (roster?.students?.length) {
        const scored = roster.students.filter((s) => s.averageScore != null);
        if (scored.length) {
          setClassAvg(Math.round((scored.reduce((n, s) => n + s.averageScore, 0) / scored.length) * 10) / 10);
        }
        const att = roster.students.filter((s) => s.attendancePercent != null);
        if (att.length) {
          setAttPct(Math.round(att.reduce((n, s) => n + s.attendancePercent, 0) / att.length));
        }
      }
      const today = new Date().getDay();
      const match = (slots || [])
        .filter((s) => String(s.courseId) === String(courseId) || s.title === course.title)
        .sort((a, b) => Number(a.day) - Number(b.day) || String(a.time).localeCompare(String(b.time)));
      const todayFirst = match.find((s) => Number(s.day) === today);
      setNextSlot(todayFirst || match[0] || null);
    });
    return () => {
      alive = false;
    };
  }, [courseId, course.title]);

  const filteredLectures = useMemo(() => {
    const q = query.trim().toLowerCase();
    let rows = lectures.slice();
    if (q) rows = rows.filter((l) => String(l.title || '').toLowerCase().includes(q) || String(l.type || '').toLowerCase().includes(q));
    rows.sort((a, b) => {
      const da = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const db = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return sort === 'oldest' ? da - db : db - da;
    });
    return rows;
  }, [lectures, query, sort]);

  function setTab(next) {
    const params = new URLSearchParams(searchParams);
    if (next === 'lectures') params.delete('tab');
    else params.set('tab', next);
    setSearchParams(params, { replace: true });
  }

  async function addLecture(lecture) {
    setError('');
    try {
      const { lecture: created } = await apiJSON(`/courses/${courseId}/lectures`, {
        method: 'POST',
        body: JSON.stringify(lecture),
      });
      setCourse((c) => ({ ...c, lectures: [...(c.lectures || []), created] }));
      setAddingLecture(false);
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  async function saveLecture(lecture) {
    setError('');
    try {
      const { title, type, contentUrl, richTextBody } = lecture;
      const { lecture: updated } = await apiJSON(`/lectures/${lecture._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, type, contentUrl: contentUrl || '', richTextBody: richTextBody || '' }),
      });
      setCourse((c) => ({ ...c, lectures: c.lectures.map((l) => (l._id === updated._id ? updated : l)) }));
      setEditingId(null);
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  async function deleteLecture(lecture) {
    if (!window.confirm(`Delete the lecture "${lecture.title}"? This cannot be undone.`)) return;
    setError('');
    try {
      await apiJSON(`/lectures/${lecture._id}`, { method: 'DELETE' });
      setCourse((c) => ({ ...c, lectures: c.lectures.filter((l) => l._id !== lecture._id) }));
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  const tabs = [
    { key: 'lectures', label: 'Lectures', count: lectures.length, icon: BookOpen },
    { key: 'materials', label: 'Materials', count: null, icon: Paperclip },
    { key: 'assignments', label: 'Assignments', count: null, icon: ClipboardCheck },
    { key: 'announcements', label: 'Announcements', count: null, icon: Megaphone },
    { key: 'forum', label: 'Discussion', count: null, icon: MessagesSquare },
    { key: 'quizzes', label: 'Quizzes', count: quizCount, icon: FileText },
    { key: 'roster', label: 'Roster', count: students, icon: Users },
    { key: 'attendance', label: 'Attendance', count: attPct != null ? `${attPct}%` : null, icon: ClipboardList },
    { key: 'gradebook', label: 'Gradebook', count: null, icon: BarChart3 },
    { key: 'resources', label: 'Resources & Files', count: lectures.filter((l) => l.contentUrl || l.richTextBody).length, icon: FolderOpen },
  ];

  const featured = filteredLectures[0];
  const rest = filteredLectures.slice(1);

  return (
    <TeacherDashLayout courses={courses.length ? courses : [course]}>
      <div className="tcourse">
        <div className="tcourse-crumbs">
          <Link to="/dashboard">Dashboard</Link>
          <span>/</span>
          <Link to="/teacher/classes">Your Courses</Link>
          <span>/</span>
          <span>{course.title}</span>
        </div>

        <header className="tcourse-hero">
          <div className="min-w-0">
            <p className="tcourse-kicker">Course workspace</p>
            <h1 className="tcourse-title">{course.title}</h1>
            <p className="tcourse-code">
              {(course.description || 'Feham course').slice(0, 80)}
              {(course.description || '').length > 80 ? '…' : ''}
            </p>
            {course.description && <p className="tdash-lead">{course.description}</p>}
          </div>
          <div className="tcourse-hero-actions">
            <button type="button" className="tdash-btn-primary" onClick={() => { setTab('lectures'); setAddingLecture(true); }}>
              <Plus className="w-4 h-4" /> Add Lecture
            </button>
            <Link to={`/gradebook/${courseId}`} className="tdash-btn-ghost">
              Open gradebook
            </Link>
          </div>
        </header>

        <section className="tcourse-stats" aria-label="Course stats">
          <article>
            <Users className="w-4 h-4" />
            <div>
              <strong>{students}</strong>
              <span>Students Enrolled</span>
            </div>
          </article>
          <article>
            <BookOpen className="w-4 h-4" />
            <div>
              <strong>{lectures.length}</strong>
              <span>Lectures</span>
            </div>
          </article>
          <article>
            <FileText className="w-4 h-4" />
            <div>
              <strong>{quizCount}</strong>
              <span>Quizzes</span>
            </div>
          </article>
          <article>
            <BarChart3 className="w-4 h-4" />
            <div>
              <strong>{classAvg == null ? '—' : `${classAvg}%`}</strong>
              <span>Class Average</span>
            </div>
          </article>
          <article>
            <Clock3 className="w-4 h-4" />
            <div>
              <strong>
                {nextSlot
                  ? `${Number(nextSlot.day) === new Date().getDay() ? 'Today' : DAYS[Number(nextSlot.day)]}, ${nextSlot.time}`
                  : 'Not set'}
              </strong>
              <span>Next Lecture</span>
            </div>
          </article>
        </section>

        <nav className="tcourse-tabs" aria-label="Course sections">
          {tabs.map(({ key, label, count, icon: Icon }) => (
            key === 'gradebook' ? (
              <Link key={key} to={`/gradebook/${courseId}`} className="tcourse-tab">
                <Icon className="w-4 h-4" />
                {label}
              </Link>
            ) : (
              <button
                key={key}
                type="button"
                className={`tcourse-tab ${tab === key ? 'is-active' : ''}`}
                onClick={() => setTab(key)}
              >
                <Icon className="w-4 h-4" />
                {label}
                {count != null && count !== '' && <em>{count}</em>}
              </button>
            )
          ))}
        </nav>

        <ErrorState message={error} />

        {tab === 'lectures' && (
          <section className="tcourse-section">
            <div className="tcourse-toolbar">
              <h2>Lectures</h2>
              <div className="tcourse-filters">
                <input
                  className="feham-field"
                  placeholder={`Search in ${course.title}…`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <select className="feham-field" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="newest">Sort by: Newest</option>
                  <option value="oldest">Sort by: Oldest</option>
                </select>
                {!addingLecture && (
                  <button type="button" className="tdash-btn-primary" onClick={() => setAddingLecture(true)}>
                    <Plus className="w-4 h-4" /> Add lecture
                  </button>
                )}
              </div>
            </div>

            {addingLecture && (
              <LectureForm initial={EMPTY_LECTURE} saveLabel="Save lecture" onSave={addLecture} onCancel={() => setAddingLecture(false)} />
            )}

            {filteredLectures.length === 0 ? (
              <EmptyState title="No lectures yet">Add a lecture so students have something to study.</EmptyState>
            ) : (
              <>
                {featured && (
                  editingId === featured._id ? (
                    <LectureForm initial={featured} saveLabel="Save changes" onSave={saveLecture} onCancel={() => setEditingId(null)} />
                  ) : (
                    <FeaturedLectureCard
                      lec={featured}
                      index={Math.max(0, lectures.findIndex((l) => l._id === featured._id))}
                      courseId={courseId}
                      onEdit={() => setEditingId(featured._id)}
                      onDelete={() => deleteLecture(featured)}
                    />
                  )
                )}

                {rest.length > 0 && (
                  <div className="tcourse-lec-grid-2">
                    {rest.map((lec) => (
                      editingId === lec._id ? (
                        <LectureForm key={lec._id} initial={lec} saveLabel="Save changes" onSave={saveLecture} onCancel={() => setEditingId(null)} />
                      ) : (
                        <CompactLectureCard
                          key={lec._id}
                          lec={lec}
                          index={lectures.findIndex((l) => l._id === lec._id)}
                          onEdit={() => setEditingId(lec._id)}
                          onDelete={() => deleteLecture(lec)}
                          onWatch={() => {
                            if (lec.contentUrl) window.open(lec.contentUrl, '_blank', 'noopener,noreferrer');
                          }}
                        />
                      )
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'quizzes' && <QuizzesPanel courseId={courseId} />}
        {tab === 'roster' && <RosterPanel courseId={courseId} />}
        {tab === 'attendance' && (
          <>
            <AttendanceSummaryPanel courseId={courseId} isOwner />
            <AttendancePanel courseId={courseId} />
          </>
        )}
        {tab === 'materials' && <section className="tcourse-section"><MaterialsPanel courseId={courseId} isOwner /></section>}
        {tab === 'assignments' && <section className="tcourse-section"><AssignmentsPanel courseId={courseId} isOwner /></section>}
        {tab === 'announcements' && <section className="tcourse-section"><AnnouncementsPanel courseId={courseId} isOwner /></section>}
        {tab === 'forum' && <section className="tcourse-section"><ForumPanel courseId={courseId} /></section>}
        {tab === 'resources' && <ResourcesPanel lectures={lectures} />}
      </div>
    </TeacherDashLayout>
  );
}
