import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { EmptyState, ErrorState, LiveBadge, LoadingState, PageNav, formatDate } from '../components/ui';
import { toYouTubeEmbedUrl } from '../lib/youtube';
import TeacherCourseDashboard from './TeacherCourseDashboard';
import { AnnouncementsPanel, AssignmentsPanel, AttendanceSummaryPanel, MaterialsPanel } from '../components/course/Coursework';
import ForumPanel from '../components/course/Forum';

const EMPTY_LECTURE = { title: '', type: 'video', contentUrl: '', richTextBody: '' };

// Loads `path` when `enabled` becomes true; returns { data, loading, error, reload }.
function useLazyJSON(path, enabled) {
  const [state, setState] = useState({ data: null, loading: false, error: '' });
  function reload() {
    setState(s => ({ ...s, loading: true, error: '' }));
    apiJSON(path)
      .then(data => setState({ data, loading: false, error: '' }))
      .catch(err => setState({ data: null, loading: false, error: friendlyError(err) }));
  }
  useEffect(() => { if (enabled && !state.data && !state.loading) reload(); }, [enabled, path]);
  return { ...state, reload };
}

function LectureForm({ initial, onSave, onCancel, saveLabel }) {
  const [lecture, setLecture] = useState(initial);
  const [saving, setSaving] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try { await onSave(lecture); } finally { setSaving(false); }
  }
  return (
    <form onSubmit={submit} className="feham-panel mb-6 space-y-3">
      <input className="w-full border rounded px-3 py-2" placeholder="Lecture title" value={lecture.title}
        onChange={e => setLecture(l => ({ ...l, title: e.target.value }))} required maxLength={200} />
      <select className="w-full border rounded px-3 py-2" value={lecture.type}
        onChange={e => setLecture(l => ({ ...l, type: e.target.value }))}>
        <option value="video">Video</option>
        <option value="youtube">YouTube</option>
        <option value="file">File</option>
        <option value="richtext">Rich Text</option>
      </select>
      {lecture.type !== 'richtext' && (
        <input
          type="url"
          className="w-full border rounded px-3 py-2"
          placeholder={lecture.type === 'youtube'
            ? 'https://www.youtube.com/watch?v=... or https://youtu.be/...'
            : 'Content URL (https://...)'}
          value={lecture.contentUrl || ''}
          onChange={e => setLecture(l => ({ ...l, contentUrl: e.target.value }))}
        />
      )}
      {lecture.type === 'richtext' && (
        <textarea className="w-full border rounded px-3 py-2 h-32" placeholder="Content..."
          value={lecture.richTextBody || ''} onChange={e => setLecture(l => ({ ...l, richTextBody: e.target.value }))} />
      )}
      <div className="flex gap-3">
        <button className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50" type="submit" disabled={saving}>{saveLabel}</button>
        <button type="button" onClick={onCancel} className="border px-4 py-2 rounded hover:bg-gray-50">Cancel</button>
      </div>
    </form>
  );
}

function LectureCard({ lec, index, isOwner, onEdit, onDelete }) {
  return (
    <div className="feham-card p-4">
      <div className="flex justify-between items-start gap-3">
        <div>
          <span className="text-gray-400 text-sm mr-2">{index + 1}.</span>
          <span className="font-medium text-gray-700">{lec.title}</span>
          <span className="ml-2 feham-chip">{lec.type}</span>
        </div>
        {isOwner && (
          <div className="flex gap-2 shrink-0">
            <button onClick={onEdit} className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"><Pencil className="w-4 h-4" /> Edit</button>
            <button onClick={onDelete} className="inline-flex items-center gap-1 text-sm text-red-600 hover:underline"><Trash2 className="w-4 h-4" /> Delete</button>
          </div>
        )}
      </div>
      {lec.type === 'youtube' && lec.contentUrl && (() => {
        const embed = toYouTubeEmbedUrl(lec.contentUrl);
        if (!embed) {
          return (
            <p className="mt-2 text-sm text-red-600">
              This YouTube link could not be embedded. Paste a normal watch or youtu.be URL, or{' '}
              <a href={lec.contentUrl} target="_blank" rel="noopener noreferrer" className="underline">open it on YouTube</a>.
            </p>
          );
        }
        return (
          <div className="mt-3 aspect-video bg-black/5 rounded overflow-hidden">
            <iframe
              className="w-full h-full rounded"
              src={embed}
              title={lec.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        );
      })()}
      {lec.type === 'richtext' && lec.richTextBody && (
        <p className="mt-2 text-gray-700 text-sm whitespace-pre-wrap">{lec.richTextBody}</p>
      )}
      {(lec.type === 'video' || lec.type === 'file') && lec.contentUrl && (
        <a href={lec.contentUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-blue-600 hover:underline text-sm">
          Open resource
        </a>
      )}
    </div>
  );
}

function QuizzesSection({ courseId, isOwner }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/quizzes`, true);
  const quizzes = data?.quizzes || [];
  return (
    <section>
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-xl font-bold">Quizzes</h3>
        {isOwner && (
          <Link to={`/quiz/create?courseId=${courseId}`} className="inline-flex items-center gap-1 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
            <Plus className="w-4 h-4" /> New quiz
          </Link>
        )}
      </div>
      {loading || !data && !error ? <LoadingState text="Loading quizzes..." /> : error ? <ErrorState message={error} onRetry={reload} /> : quizzes.length === 0 ? (
        <div className="bg-white rounded-xl shadow"><EmptyState>No quizzes in this course yet.</EmptyState></div>
      ) : (
        <div className="space-y-3">
          {quizzes.map(q => (
            <div key={q._id} className="bg-white rounded-xl shadow p-4 flex flex-wrap justify-between items-center gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium">{q.title}</span>
                  {q.isLive && (isOwner ? <LiveBadge /> : <span className="text-xs font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded">Live now — ask your teacher for the code</span>)}
                </div>
                {isOwner && (
                  <p className="text-gray-500 text-sm">
                    {q.questionCount} questions · {q.submissionCount} submission{q.submissionCount === 1 ? '' : 's'}
                    {q.isLive && <> · Code <span className="font-mono font-semibold text-blue-700">{q.accessCode}</span></>}
                  </p>
                )}
              </div>
              {isOwner ? (
                <div className="flex gap-2">
                  <Link to={`/quiz/${q._id}/manage`} className="bg-blue-50 text-blue-700 px-3 py-1 rounded text-sm hover:bg-blue-100">Manage</Link>
                  <Link to={`/quiz/${q._id}/results`} className="bg-purple-50 text-purple-700 px-3 py-1 rounded text-sm hover:bg-purple-100">Results</Link>
                </div>
              ) : q.submitted ? (
                <span className="text-green-700 font-semibold">Your score: {q.score}%</span>
              ) : q.isLive ? (
                <Link to="/quiz/join" className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm hover:bg-blue-700">Join</Link>
              ) : (
                <span className="text-gray-400 text-sm">Not live</span>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function RosterTab({ courseId }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/roster`, true);
  if (loading || (!data && !error)) return <LoadingState text="Loading roster..." />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (data.students.length === 0) return <div className="bg-white rounded-xl shadow"><EmptyState>No students are enrolled yet.</EmptyState></div>;
  return (
    <div className="bg-white rounded-xl shadow overflow-x-auto">
      <p className="px-5 pt-4 text-sm text-gray-500">{data.students.length} student{data.students.length === 1 ? '' : 's'} · {data.totalSessions} attendance session{data.totalSessions === 1 ? '' : 's'} held</p>
      <table className="w-full text-sm mt-2">
        <thead className="bg-gray-50 text-gray-600 text-left">
          <tr><th className="px-5 py-2">Name</th><th className="px-5 py-2">Email</th><th className="px-5 py-2 text-right">Attendance</th><th className="px-5 py-2 text-right">Average quiz score</th></tr>
        </thead>
        <tbody>
          {data.students.map(s => (
            <tr key={s._id} className="border-t">
              <td className="px-5 py-2 font-medium">{s.name}</td>
              <td className="px-5 py-2 text-gray-600">{s.email}</td>
              <td className="px-5 py-2 text-right">{s.attendancePercent === null ? '–' : `${s.attendancePercent}% (${s.attendedSessions}/${data.totalSessions})`}</td>
              <td className="px-5 py-2 text-right">{s.averageScore === null ? '–' : `${s.averageScore}% (${s.gradedQuizzes} quiz${s.gradedQuizzes === 1 ? '' : 'zes'})`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AttendanceTab({ courseId }) {
  const { data, loading, error, reload } = useLazyJSON(`/courses/${courseId}/attendance`, true);
  const [open, setOpen] = useState(null);
  if (loading || (!data && !error)) return <LoadingState text="Loading attendance..." />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Link to={`/courses/${courseId}/attendance`} className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700 text-sm">Open attendance</Link>
      </div>
      {data.records.length === 0 ? (
        <div className="bg-white rounded-xl shadow"><EmptyState>No attendance sessions yet.</EmptyState></div>
      ) : data.records.map(r => {
        const expanded = open === r._id;
        return (
          <div key={r._id} className="bg-white rounded-xl shadow">
            <button onClick={() => setOpen(expanded ? null : r._id)} className="w-full flex justify-between items-center px-5 py-3 text-left" aria-expanded={expanded}>
              <span className="flex items-center gap-2">
                {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                <span className="font-medium">{formatDate(r.sessionOpenedAt)}</span>
                {r.isOpen && <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded">open</span>}
                {r.geoFence.enabled && <span className="inline-flex items-center gap-1 text-xs text-gray-500"><MapPin className="w-3 h-3" /> {r.geoFence.radiusMeters} m</span>}
              </span>
              <span className="text-sm text-gray-600">{r.checkedInCount} / {data.enrolledCount} checked in</span>
            </button>
            {expanded && (
              <div className="border-t px-5 py-3">
                {r.checkedIn.length === 0 ? <p className="text-sm text-gray-500">Nobody checked in.</p> : (
                  <ul className="text-sm space-y-1">
                    {r.checkedIn.map((p, i) => (
                      <li key={i} className="flex justify-between"><span>{p.name} <span className="text-gray-500">{p.email}</span></span><span className="text-gray-500">{formatDate(p.checkedInAt)}</span></li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        );
      })}
      <p className="text-xs text-gray-500">"Enrolled" is today's number of students.</p>
    </div>
  );
}

export default function CourseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [course, setCourse] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [addingLecture, setAddingLecture] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [tab, setTab] = useState('lectures');
  const [studentTab, setStudentTab] = useState(() => new URLSearchParams(window.location.search).get('tab') || 'learn');

  useEffect(() => {
    apiJSON(`/courses/${id}`).then(d => setCourse(d.course)).catch(e => setError(friendlyError(e))).finally(() => setLoading(false));
  }, [id]);

  async function addLecture(lecture) {
    setError('');
    try {
      const { lecture: created } = await apiJSON(`/courses/${id}/lectures`, { method: 'POST', body: JSON.stringify(lecture) });
      setCourse(c => ({ ...c, lectures: [...(c.lectures || []), created] }));
      setAddingLecture(false);
    } catch (err) { setError(friendlyError(err)); }
  }

  async function saveLecture(lecture) {
    setError('');
    try {
      const { title, type, contentUrl, richTextBody } = lecture;
      const { lecture: updated } = await apiJSON(`/lectures/${lecture._id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, type, contentUrl: contentUrl || '', richTextBody: richTextBody || '' }),
      });
      setCourse(c => ({ ...c, lectures: c.lectures.map(l => (l._id === updated._id ? updated : l)) }));
      setEditingId(null);
    } catch (err) { setError(friendlyError(err)); }
  }

  async function deleteLecture(lecture) {
    if (!window.confirm(`Delete the lecture "${lecture.title}"? This cannot be undone.`)) return;
    setError('');
    try {
      await apiJSON(`/lectures/${lecture._id}`, { method: 'DELETE' });
      setCourse(c => ({ ...c, lectures: c.lectures.filter(l => l._id !== lecture._id) }));
    } catch (err) { setError(friendlyError(err)); }
  }

  if (loading) return <div className="feham-shell"><PageNav /><LoadingState text="Loading course…" /></div>;
  if (!course) {
    return (
      <div className="feham-shell">
        <PageNav />
        <div className="feham-page"><ErrorState message={error || 'Course not found'} /></div>
      </div>
    );
  }

  const teacherId = course.teacherId?._id ?? course.teacherId;
  const isOwner = user?.role === 'Teacher' && String(teacherId) === String(user._id || user?.id);
  // Uploaded files are shown under Materials, not in the lecture list.
  const lectures = (course.lectures || []).filter((l) => l.type !== 'upload');

  if (isOwner) {
    return (
      <TeacherCourseDashboard
        course={course}
        setCourse={setCourse}
        courseId={id}
        error={error}
        setError={setError}
      />
    );
  }

  const lecturesSection = (
    <section className="mb-8">
      <div className="flex justify-between items-center mb-4 gap-3">
        <h3 className="font-display font-bold text-lg text-gray-700">Lectures</h3>
        {isOwner && !addingLecture && (
          <button onClick={() => setAddingLecture(true)} className="feham-btn text-sm px-3 py-2">
            <Plus className="w-4 h-4" /> Add lecture
          </button>
        )}
      </div>
      {addingLecture && <LectureForm initial={EMPTY_LECTURE} saveLabel="Save" onSave={addLecture} onCancel={() => setAddingLecture(false)} />}
      <div className="space-y-3">
        {lectures.map((lec, i) => (editingId === lec._id
          ? <LectureForm key={lec._id} initial={lec} saveLabel="Save changes" onSave={saveLecture} onCancel={() => setEditingId(null)} />
          : <LectureCard key={lec._id} lec={lec} index={i} isOwner={isOwner} onEdit={() => setEditingId(lec._id)} onDelete={() => deleteLecture(lec)} />))}
        {lectures.length === 0 && <EmptyState title="No lectures yet">Add a lecture so students have something to study.</EmptyState>}
      </div>
    </section>
  );

  const STUDENT_TABS = [['learn', 'Lectures & quizzes'], ['materials', 'Materials'], ['assignments', 'Assignments'], ['announcements', 'Announcements'], ['forum', 'Discussion'], ['attendance', 'My attendance']];
  const TABS = [['lectures', 'Lectures'], ['quizzes', 'Quizzes'], ['roster', 'Roster'], ['attendance', 'Attendance']];

  return (
    <div className="feham-shell">
      <PageNav title={course.title} />

      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <span className="feham-kicker">{isOwner ? 'Teaching' : 'Studying'}</span>
          <h1 className="feham-title">{course.title}</h1>
          {course.description && <p className="feham-subtitle">{course.description}</p>}
        </div>
        <ErrorState message={error} />

        {isOwner ? (
          <>
            <div className="feham-tabs my-5" role="tablist" aria-label="Course sections">
              {TABS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className="feham-tab"
                >
                  {label}
                </button>
              ))}
              <Link to={`/gradebook/${id}`} className="feham-tab">Gradebook</Link>
            </div>
            {tab === 'lectures' && lecturesSection}
            {tab === 'quizzes' && <QuizzesSection courseId={id} isOwner />}
            {tab === 'roster' && <RosterTab courseId={id} />}
            {tab === 'attendance' && <AttendanceTab courseId={id} />}
          </>
        ) : (
          <>
            <div className="feham-tabs my-5" role="tablist" aria-label="Course sections">
              {STUDENT_TABS.map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={studentTab === key} onClick={() => setStudentTab(key)} className="feham-tab">
                  {label}
                </button>
              ))}
            </div>
            {studentTab === 'learn' && (
              <div className="mt-2">
                {lecturesSection}
                <QuizzesSection courseId={id} isOwner={false} />
              </div>
            )}
            {studentTab === 'materials' && <MaterialsPanel courseId={id} isOwner={false} />}
            {studentTab === 'assignments' && <AssignmentsPanel courseId={id} isOwner={false} />}
            {studentTab === 'announcements' && <AnnouncementsPanel courseId={id} isOwner={false} />}
            {studentTab === 'forum' && <ForumPanel courseId={id} />}
            {studentTab === 'attendance' && <AttendanceSummaryPanel courseId={id} isOwner={false} />}
          </>
        )}
      </div>
    </div>
  );
}
