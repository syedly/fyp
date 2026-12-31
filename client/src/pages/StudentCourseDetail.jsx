import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, BookOpen, CalendarCheck, CalendarClock, ClipboardList, FileText, GraduationCap, ListChecks, MapPin, UserRound, Video, Clock3,
} from 'lucide-react';
import StudentDashLayout from '../components/StudentDashLayout';
import ClassPlan from '../components/timetable/ClassPlan';
import UserAvatar from '../components/UserAvatar';
import { studentCourse, DAYS, dateTime } from '../lib/dashboardStore';

const TABS = [
  ['overview', 'Overview', BookOpen],
  ['classes', 'Classes & Rooms', CalendarClock],
  ['attendance', 'Attendance', CalendarCheck],
  ['syllabus', 'Syllabus', ListChecks],
  ['exams', 'Exams', GraduationCap],
  ['work', 'Lectures & Assignments', FileText],
];
const STATUS_TONE = { Completed: 'is-done', 'In Progress': 'is-progress', 'Not Started': '' };

function Empty({ children }) {
  return <p className="tdash-muted text-sm py-6 text-center">{children}</p>;
}

/** Everything about one of the student's courses on one page (opened from My Courses or the sidebar). */
export default function StudentCourseDetailPage() {
  const { offeringId } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'overview';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setData(null);
    setError('');
    studentCourse(offeringId).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [offeringId]);

  const c = data?.course;
  const att = data?.attendance;
  const topics = (data?.syllabus || []).flatMap((ch) => ch.topics);
  const done = topics.filter((tp) => tp.status === 'Completed').length;

  return (
    <StudentDashLayout
      kicker={c ? [c.code, c.session].filter(Boolean).join(' · ') : 'Course'}
      title={c ? c.title : 'Course'}
      subtitle={c ? `${c.teacher ? `Taught by ${c.teacher.name}` : 'Teacher not assigned yet'}${c.sections.length ? ` · Section ${c.sections.join(', ')}` : ''}${c.creditHours != null ? ` · ${c.creditHours} credit hours` : ''}` : ''}
      actions={<Link to="/student/courses" className="tdash-btn-ghost inline-flex items-center gap-1"><ArrowLeft className="w-4 h-4" /> My Courses</Link>}
    >
      {error && <p className="tdash-card text-red-700 text-sm">{error}</p>}
      {!data && !error && <p className="tdash-card tdash-muted text-sm">Loading course…</p>}
      {c && (
        <>
          <div className="stu-courses-stats stu-cd-stats">
            <div className="tdash-card"><span>Attendance</span><strong className={att?.short ? 'text-red-700' : ''}>{att?.percent == null ? '—' : `${att.percent}%`}</strong></div>
            <div className="tdash-card"><span>Classes a week</span><strong>{data.schedule.length}</strong></div>
            <div className="tdash-card"><span>Syllabus covered</span><strong>{topics.length ? `${Math.round((done / topics.length) * 100)}%` : '—'}</strong></div>
          </div>

          <div className="feham-tabs mb-3" role="tablist" aria-label="Course">
            {TABS.map(([k, label, Icon]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab inline-flex items-center gap-1.5" onClick={() => setParams(k === 'overview' ? {} : { tab: k }, { replace: true })}>
                <Icon className="w-4 h-4" aria-hidden="true" /> {label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="tdash-card stu-cd-section">
              <dl className="struct-facts">
                <div><dt>Course code</dt><dd>{c.code || '—'}</dd></div>
                <div><dt>Credit hours</dt><dd>{c.creditHours ?? '—'}{c.labCreditHours ? ` (${c.theoryCreditHours} theory + ${c.labCreditHours} lab)` : ''}</dd></div>
                <div><dt>Type</dt><dd>{c.courseType || '—'}</dd></div>
                <div><dt>Session</dt><dd>{c.session || '—'}</dd></div>
                <div><dt>Section</dt><dd>{c.sections.join(', ') || '—'}</dd></div>
                <div><dt>Teacher</dt><dd>{c.teacher ? <span className="with-av"><UserAvatar id={c.teacher._id} name={c.teacher.name} /> {c.teacher.name}</span> : 'Not assigned yet'}</dd></div>
              </dl>
              {c.teacher?.email && <p className="text-sm mb-2"><UserRound className="w-4 h-4 inline mr-1 text-[#0d8f84]" aria-hidden="true" />Contact: <a className="text-[#0d8f84] font-semibold" href={`mailto:${c.teacher.email}`}>{c.teacher.email}</a> · or <Link className="text-[#0d8f84] font-semibold" to="/messages">send a message</Link></p>}
              {c.combined && <p className="text-sm mb-2">Taught together with <strong>{c.combined.label}</strong> (combined class).</p>}
              {c.onlineClassUrl && <p className="mb-2"><a href={c.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="tdash-pill green inline-flex items-center gap-1"><Video className="w-3.5 h-3.5" /> Join online class</a></p>}
              <h3>About this course</h3>
              <p className="text-sm whitespace-pre-line">{c.description || 'No description has been added yet.'}</p>
              {c.objectives && (<><h3>Objectives</h3><p className="text-sm whitespace-pre-line">{c.objectives}</p></>)}
              {c.learningOutcomes.length > 0 && (<><h3>Learning outcomes</h3><ul className="list-disc pl-5 text-sm space-y-1">{c.learningOutcomes.map((x) => <li key={x}>{x}</li>)}</ul></>)}
              {c.prerequisites.length > 0 && (<><h3>Prerequisites</h3><p className="text-sm">{c.prerequisites.join(', ')}</p></>)}
              {c.assessmentCriteria && (<><h3>Assessment criteria</h3><p className="text-sm whitespace-pre-line">{c.assessmentCriteria}</p></>)}
              {c.recommendedBooks && (<><h3>Recommended books</h3><p className="text-sm whitespace-pre-line">{c.recommendedBooks}</p></>)}
              {c.referenceMaterials && (<><h3>Reference material</h3><p className="text-sm whitespace-pre-line">{c.referenceMaterials}</p></>)}
            </div>
          )}

          {tab === 'classes' && (
            <div className="tdash-card stu-cd-section">
              <h3>Weekly classes</h3>
              {data.schedule.length === 0 ? <Empty>Class times and rooms appear here once the timetable is published.</Empty> : (
                <ul className="stu-cd-list">
                  {data.schedule.map((s) => (
                    <li key={s._id}>
                      <strong>{DAYS[s.day]}</strong>
                      <span><Clock3 className="w-3.5 h-3.5" aria-hidden="true" /> {s.time}</span>
                      <span><MapPin className="w-3.5 h-3.5" aria-hidden="true" /> {s.room ? `Room ${s.room}${s.building ? `, ${s.building}` : ''}` : 'Room to be announced'}</span>
                    </li>
                  ))}
                </ul>
              )}
              <h3 className="mt-4">Class plan</h3>
              <ClassPlan offeringId={offeringId} />
              {c.scheduleNote && <p className="tdash-muted text-xs mt-2">{c.scheduleNote}</p>}
              {data.makeups.length > 0 && (
                <>
                  <h3>Makeup classes</h3>
                  <ul className="stu-cd-list">
                    {data.makeups.map((m) => (
                      <li key={m._id}>
                        <strong>{new Date(m.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</strong>
                        <span><Clock3 className="w-3.5 h-3.5" aria-hidden="true" /> {m.time}</span>
                        <span><MapPin className="w-3.5 h-3.5" aria-hidden="true" /> {m.room ? `Room ${m.room}` : '—'}</span>
                        <em>{m.status}</em>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {tab === 'attendance' && (
            <div className="tdash-card stu-cd-section">
              {!att?.held ? <Empty>No classes have been marked yet.</Empty> : (
                <>
                  <dl className="struct-facts">
                    <div><dt>Attendance</dt><dd className={att.short ? 'text-red-700' : ''}>{att.percent}%</dd></div>
                    <div><dt>Classes held</dt><dd>{att.held}</dd></div>
                    <div><dt>Present</dt><dd>{att.present}</dd></div>
                    <div><dt>Late</dt><dd>{att.late}</dd></div>
                    <div><dt>Absent</dt><dd>{att.absent}</dd></div>
                    <div><dt>Leave</dt><dd>{att.leave}</dd></div>
                  </dl>
                  {att.short && <p className="text-sm text-red-700 font-semibold">Your attendance is below the required level for this course.</p>}
                </>
              )}
              <Link to="/student/attendance" className="text-sm text-[#0d8f84] font-semibold">See all attendance</Link>
            </div>
          )}

          {tab === 'syllabus' && (
            <div className="tdash-card stu-cd-section">
              {data.syllabus.length === 0 ? <Empty>The syllabus for this course has not been added yet.</Empty> : data.syllabus.map((ch) => (
                <div key={ch.title} className="stu-cd-chapter">
                  <h3>{ch.title}</h3>
                  <ul>
                    {ch.topics.map((tp) => (
                      <li key={tp.title} className={STATUS_TONE[tp.status] || ''}>
                        <span>{tp.week ? `Week ${tp.week} · ` : ''}{tp.title}</span>
                        <em>{tp.status}</em>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {tab === 'exams' && (
            <div className="tdash-card stu-cd-section">
              {data.exams.length === 0 ? <Empty>No exams are scheduled for this course yet.</Empty> : (
                <ul className="stu-cd-list">
                  {data.exams.map((e) => (
                    <li key={e._id} className={e.upcoming ? '' : 'opacity-70'}>
                      <strong>{e.title}</strong>
                      <span><CalendarClock className="w-3.5 h-3.5" aria-hidden="true" /> {dateTime(e.startsAt)}</span>
                      <span><MapPin className="w-3.5 h-3.5" aria-hidden="true" /> {e.room || '—'}</span>
                      <em>{e.totalMarks != null ? `${e.totalMarks} marks` : e.type}</em>
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/student/academics?tab=exams&view=results" className="text-sm text-[#0d8f84] font-semibold">Results &amp; marks</Link>
            </div>
          )}

          {tab === 'work' && (
            <div className="tdash-card stu-cd-section">
              {c.courseId ? (
                <>
                  <p className="text-sm mb-3">Lectures, materials, assignments and quizzes from {c.teacher?.name || 'your teacher'}.</p>
                  <div className="stu-cd-links">
                    <Link to={`/courses/${c.courseId}?tab=lectures`} className="tdash-card"><BookOpen className="w-5 h-5" aria-hidden="true" /> Lectures</Link>
                    <Link to={`/courses/${c.courseId}?tab=materials`} className="tdash-card"><FileText className="w-5 h-5" aria-hidden="true" /> Materials</Link>
                    <Link to={`/courses/${c.courseId}?tab=assignments`} className="tdash-card"><ClipboardList className="w-5 h-5" aria-hidden="true" /> Assignments</Link>
                    <Link to={`/courses/${c.courseId}?tab=learn`} className="tdash-card"><GraduationCap className="w-5 h-5" aria-hidden="true" /> Quizzes</Link>
                    <Link to={`/courses/${c.courseId}/attendance`} className="tdash-card"><CalendarCheck className="w-5 h-5" aria-hidden="true" /> Check in</Link>
                  </div>
                </>
              ) : (
                <Empty>Lectures, materials, assignments and quizzes open here once the office assigns this course&apos;s teacher.</Empty>
              )}
            </div>
          )}
        </>
      )}
    </StudentDashLayout>
  );
}
