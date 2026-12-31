import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CalendarClock, CalendarDays, ClipboardCheck, Clock, Combine, DoorOpen, Flame, GraduationCap, Inbox, LayoutGrid,
  Megaphone, MessageSquare, SlidersHorizontal, Trophy, UserRound, Video, Zap,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { studentDashboard, DAYS, dateTime, classDay, nextClassOf } from '../lib/dashboardStore';
import { announcementFeed, unreadMessages, statusLabel, APP_STATUS_STYLE } from '../lib/commStore';
import { courseLook, usePreferences } from '../lib/preferencesStore';
import StudentDashLayout from './StudentDashLayout';
import { CalendarList } from './dashboard/DashWidgets';
import { ErrorState, LoadingState } from './ui';
import ExamScheduleList from './exams/ExamScheduleList';
import ClassProgress from './timetable/ClassProgress';
import CancelledList from './makeup/CancelledList';

const SHORTCUTS = [
  ['/student/timetable', 'Timetable'], ['/student/attendance', 'Attendance'], ['/student/syllabus', 'Course syllabus'],
  ['/student/exams', 'Exams & results'], ['/quizzes', 'My quizzes'], ['/grades', 'Course gradebook'],
  ['/student/records', 'Transcript'], ['/student/standing', 'Academic standing'], ['/student/gpa-planner', 'GPA planner'],
  ['/student/leave', 'Leave application'], ['/student/applications', 'Applications'], ['/student/feedback', 'Course feedback'],
  ['/messages', 'Messages'], ['/calendar', 'University calendar'], ['/student/settings', 'Settings'],
];

/** A dashboard card with the admin dashboard's head: title, then "Open →" or an icon. */
function Card({ title, icon: Icon = LayoutGrid, link, children, className = '' }) {
  return (
    <section className={`tdash-card ${className}`} aria-label={title}>
      <div className="tdash-card-head">
        <h2>{title}</h2>
        {link ? <Link to={link} className="text-sm text-[#0d8f84] font-semibold hover:underline whitespace-nowrap shrink-0" aria-label={`Open ${title}`}>Open →</Link> : <Icon className="w-4 h-4 text-[#0d8f84]" />}
      </div>
      {children}
    </section>
  );
}

function Metric({ icon: Icon, label, value, hint, to }) {
  return (
    <Link to={to} className="tdash-metric adash-metric sdash-metric-link">
      <div className="adash-metric-top"><div className="tclasses-metric-icon"><Icon className="w-4 h-4" /></div></div>
      <p className="tdash-metric-label">{label}</p>
      <p className="tdash-metric-value">{value}</p>
      <p className="tdash-muted text-xs mt-1">{hint}</p>
    </Link>
  );
}

const Empty = ({ children }) => <p className="tdash-muted text-sm">{children}</p>;
const Room = ({ room }) => (room ? <span className="sdash-room"><DoorOpen className="w-3.5 h-3.5" aria-hidden="true" /> Room {room}</span> : null);

export default function StudentDashboard() {
  const { user } = useAuth();
  const { preferences } = usePreferences();
  const [dash, setDash] = useState(null);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);
  const [news, setNews] = useState([]);
  const [unread, setUnread] = useState(0);

  function loadDashboard(fresh = false) {
    setError('');
    studentDashboard(user?._id, { fresh }).then(setDash).catch((e) => setError(e.message));
    apiJSON('/auth/me').then((d) => setStats(d.stats)).catch(() => setStats(null));
    announcementFeed().then((d) => setNews((d.announcements || []).slice(0, 3))).catch(() => setNews([]));
    unreadMessages().then((d) => setUnread(d.unread || 0)).catch(() => setUnread(0));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadDashboard(); }, [user?._id]);

  const firstName = user?.name?.split(' ')[0] || 'Learner';
  const running = (dash?.terms || []).some((s) => new Date(s.startDate) <= new Date());
  const today = running ? new Date().getDay() : null; // no "today" before the term begins
  const show = (key) => !preferences.hiddenWidgets.includes(key);
  const look = (offeringId, title) => courseLook(preferences, offeringId, title);
  const week = [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, list: (dash?.timetable || []).filter((s) => s.day === day) })).filter((d) => d.list.length);
  const att = dash?.attendance;
  const p = dash?.profile;
  const status = dash?.timetableStatus;
  const next = nextClassOf(dash);
  const credits = (dash?.courses || []).reduce((n, c) => n + (Number(c.creditHours) || 0), 0);

  return (
    <StudentDashLayout>
      <div className="tdash-page-head">
        <div className="min-w-0">
          <h1 className="tdash-page-title">Student Dashboard</h1>
          <p className="tdash-greeting">Salaam, {firstName} <span aria-hidden="true">👋</span></p>
          <p className="tdash-lead">Your classes and rooms, attendance, exams, results and requests in one Feham workspace.</p>
        </div>
        <div className="tdash-page-actions adash-actions">
          <Link to="/student/settings?tab=dashboard" className="tdash-btn-ghost"><SlidersHorizontal className="w-4 h-4" /> Customize</Link>
          <Link to="/student/applications" className="tdash-btn-ghost"><Inbox className="w-4 h-4" /> New application</Link>
          <Link to="/quiz/join" className="tdash-btn-primary"><Zap className="w-4 h-4" /> Join live quiz</Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => loadDashboard(true)} />}

      <section className="tdash-hero adash-hero">
        <div className="tdash-hero-copy">
          <p className="tdash-hero-kicker">FEHAM STUDENT PORTAL</p>
          <h2 className="tdash-hero-title">{next ? look(next.offeringId, next.course).name : 'Learn boldly. Grow every day.'}</h2>
          {next ? (
            <p className="tdash-hero-text sdash-next">
              <span>Your next class{next.kind === 'makeup' ? ' (makeup)' : ''}</span>
              <span><CalendarClock className="w-4 h-4" aria-hidden="true" /> {classDay(next.date)}, {next.time}</span>
              <Room room={next.room} />
              {next.teacher && <span><UserRound className="w-4 h-4" aria-hidden="true" /> {next.teacher}</span>}
            </p>
          ) : (
            <p className="tdash-hero-text">{!dash ? 'Your courses, quizzes and results, ready when class starts.' : status.courses && !status.scheduled ? 'The timetable office has not published your class times and rooms yet. You get a notification when it does.' : 'No class is coming up in the next two weeks.'}</p>
          )}
          {p?.program && <p className="sdash-id">{[p.rollNumber, p.program, p.section, p.semester].filter(Boolean).join(' · ')}</p>}
          <Link to="/student/timetable" className="tdash-btn-primary tdash-btn-on-hero">View My Timetable →</Link>
        </div>
        <div className="tdash-hero-art">
          <img src="/feham-teacher-hero.jpg" alt="Student learning on a laptop" className="tdash-hero-img" width={420} height={280} decoding="async" />
        </div>
      </section>

      {!dash && !error && <LoadingState text="Loading your portal…" />}

      {dash && (
        <>
          <section className="tdash-metrics adash-metrics" aria-label="At a glance">
            <Metric icon={BookOpen} label="My courses" value={dash.courses.length} hint={`${credits} credit hours · ${status.scheduled} of ${status.courses} on the timetable`} to="/student/courses" />
            <Metric icon={ClipboardCheck} label="Attendance" value={att.overall == null ? '—' : `${att.overall}%`} hint={att.overall == null ? `No class held yet · minimum ${att.threshold}%` : `Minimum ${att.threshold}%`} to="/student/attendance" />
            <Metric icon={GraduationCap} label="CGPA" value={dash.results.cgpa ?? '—'} hint={`${dash.results.creditsEarned} credits earned`} to="/student/exams?tab=results" />
            <Metric icon={MessageSquare} label="Unread messages" value={unread} hint={`${dash.applications.open} open application${dash.applications.open === 1 ? '' : 's'}`} to="/messages" />
          </section>

          <div className="sdash-exams"><ExamScheduleList title="Exam schedule for your class" /></div>
          {att.short > 0 && (
            <section className="feham-alert feham-alert-error mt-4" role="alert">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div className="text-sm">
                <p className="font-semibold">Attendance shortage (minimum {att.threshold}%)</p>
                <ul className="mt-1 space-y-0.5">
                  {att.courses.filter((a) => a.short).map((a) => (
                    <li key={a.offeringId || a.courseId}><Link className="underline" to={a.courseId ? `/courses/${a.courseId}?tab=attendance` : '/student/attendance'}>{a.title}</Link>: {a.percent}% ({a.attended}/{a.held} sessions)</li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          <div className="sdash-main mt-4">
            {show('courses') && (
              <Card title="My courses" link="/student/courses" className="is-courses">
                {dash.courses.length === 0 ? <Empty>Your courses appear here once the office places you in a class section.</Empty> : (
                  <div className="tdash-course-list">
                    {dash.courses.map((c) => {
                      const l = look(c.offeringId, c.title);
                      return (
                        <article key={c.offeringId || c.courseId} className={`tdash-course-row flex-wrap ${l.color ? `pc-${l.color}` : ''}`}>
                          <div className="min-w-0">
                            <h3 className="tdash-course-title">
                              <Link to={c.offeringId ? `/student/courses/${c.offeringId}` : `/courses/${c.courseId}`} className="hover:text-[#0d8f84]" title={c.title}>
                                {c.code && <span className="tdash-muted">{c.code} · </span>}{l.name}
                              </Link>
                            </h3>
                            {c.combined && <span className="mrg-badge" title={`Taught together with ${c.combined.label}`}><Combine className="w-3 h-3" aria-hidden="true" /> Combined class · {c.combined.label}</span>}
                            <p className="tdash-muted text-sm flex items-center gap-1">
                              <UserRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span className="min-w-0">{c.teacher ? c.teacher.name : 'Teacher not assigned'}{c.creditHours != null && ` · ${c.creditHours} credit hour${c.creditHours === 1 ? '' : 's'}`}</span>
                            </p>
                            {c.offeringId && (
                              <p className="sdash-when">
                                {c.slot ? <><span><Clock className="w-3.5 h-3.5" aria-hidden="true" /> {DAYS[c.slot.day]} · {c.slot.time}</span><Room room={c.slot.room} /></> : <span className="tdash-muted">Class time and room not published yet</span>}
                              </p>
                            )}
                            {c.slot && <ClassProgress summary={c.progress} />}
                          </div>
                          <div className="tdash-course-actions">
                            {c.courseId && (
                              <>
                                <Link to={`/courses/${c.courseId}?tab=materials`} className="tdash-pill teal">Materials</Link>
                                <Link to={`/courses/${c.courseId}?tab=assignments`} className="tdash-pill navy">Assignments</Link>
                                <Link to={`/courses/${c.courseId}?tab=learn`} className="tdash-pill navy">Quizzes</Link>
                                <Link to={`/courses/${c.courseId}/attendance`} className="tdash-pill green">Check in</Link>
                              </>
                            )}
                            {c.onlineClassUrl && <a href={c.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="tdash-pill green inline-flex items-center gap-1"><Video className="w-3.5 h-3.5" /> Online class</a>}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}

            {(show('timetable') || show('exams') || show('assignments')) && (
              <div className="sdash-side">
              {show('timetable') && (
                <Card title="Weekly timetable" link="/student/timetable">
                  {week.length === 0 ? <Empty>The timetable office has not published your class times and rooms yet. They appear here as soon as it does.</Empty> : (
                    <div className="sdash-week">
                      {week.map(({ day, list }) => (
                        <div key={day} className={day === today ? 'is-today' : ''}>
                          <p className="sdash-day">{DAYS[day]}{day === today && ' · today'}</p>
                          <ul>
                            {list.map((s) => {
                              const l = look(s.offeringId, s.course || s.title);
                              return (
                                <li key={s._id} className={l.color ? `pc-${l.color}` : ''}>
                                  <Link to={`/student/courses/${s.offeringId}`} title={s.course}>{l.name}</Link>
                                  <span className="sdash-when"><span><Clock className="w-3.5 h-3.5" aria-hidden="true" /> {s.time}</span><Room room={s.room} />{s.kind === 'makeup' && <span className="tt-badge tt-badge-makeup">MAKEUP</span>}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      ))}
                      {status.scheduled < status.courses && <p className="tdash-muted text-xs">{status.courses - status.scheduled} more course{status.courses - status.scheduled === 1 ? '' : 's'} waiting for a class time.</p>}
                    </div>
                  )}
                </Card>
              )}
              {show('timetable') && dash.cancelledClasses?.length > 0 && (
                <Card title="Cancelled classes" link="/student/timetable?view=cancelled">
                  <CancelledList items={dash.cancelledClasses.slice(0, 5)} nameOf={(c) => look(c.offeringId, c.course).name} />
                </Card>
              )}
              {show('exams') && (
                <Card title="Upcoming exams" link="/student/exams">
                  {dash.exams.length === 0 ? <Empty>No exams scheduled.</Empty> : (
                    <ul className="space-y-2 text-sm">
                      {dash.exams.map((e) => (
                        <li key={e._id}>
                          <p className="font-semibold">{e.course} · {e.title}</p>
                          <p className="tdash-muted text-xs">{dateTime(e.startsAt)} · {e.totalMarks} marks</p>
                          <Room room={e.room} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              {show('assignments') && (
                <Card title="Assignments to submit" link="/student/courses">
                  {dash.assignmentsDue.length === 0 ? <Empty>You&apos;re all caught up.</Empty> : (
                    <ul className="space-y-2 text-sm">
                      {dash.assignmentsDue.map((a) => (
                        <li key={a._id}>
                          <Link className="font-semibold text-[#0d8f84] hover:underline" to={`/courses/${a.courseId}?tab=assignments`}>{a.title}</Link>
                          <p className="tdash-muted text-xs">{a.course} · due {dateTime(a.dueAt)}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              </div>
            )}
          </div>

          <div className="adash-widgets mt-4">
            <div className="adash-widget-grid sdash-widgets">
              {show('attendance') && (
                <Card title="Attendance by course" link="/student/attendance">
                  {att.courses.length === 0 ? <Empty>No classes yet.</Empty> : (
                    <ul className="space-y-2 text-sm">
                      {att.courses.map((a) => (
                        <li key={a.offeringId || a.courseId}>
                          <div className="flex justify-between gap-2">
                            <Link to={a.courseId ? `/courses/${a.courseId}?tab=attendance` : '/student/attendance'} className="min-w-0 truncate hover:text-[#0d8f84]" title={a.title}>{look(a.offeringId, a.title).name}</Link>
                            <span className={`shrink-0 ${a.short ? 'text-red-700 font-bold' : 'tdash-muted'}`}>{a.percent == null ? 'no sessions' : `${a.percent}%`}</span>
                          </div>
                          {a.percent != null && (
                            <div className="h-1.5 bg-gray-100 rounded mt-1" aria-hidden="true">
                              <div className={`h-1.5 rounded ${a.short ? 'bg-red-500' : 'bg-[#0d8f84]'}`} style={{ width: `${a.percent}%` }} />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              {show('results') && (
                <Card title="Results & GPA" link="/student/exams?tab=results">
                  {dash.results.semesters.length === 0 ? <Empty>No published results yet.</Empty> : (
                    <table className="w-full text-sm">
                      <thead><tr className="text-left text-xs tdash-muted"><th className="font-semibold pb-1">Semester</th><th className="font-semibold pb-1">GPA</th><th className="font-semibold pb-1">CGPA</th></tr></thead>
                      <tbody>
                        {dash.results.semesters.map((s) => (
                          <tr key={s.name} className="border-t border-gray-100"><td className="py-1.5">{s.name}</td><td>{s.gpa}</td><td>{s.cgpaToDate}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Card>
              )}
              {show('applications') && (
                <Card title="Applications" link="/student/applications">
                  {dash.applications.recent.length === 0 ? <Empty>Apply for leave or certificates, or raise a complaint.</Empty> : (
                    <ul className="space-y-2 text-sm">
                      {dash.applications.recent.map((a) => (
                        <li key={a._id} className="flex justify-between items-center gap-2">
                          <span className="min-w-0 truncate" title={a.subject}>{a.type}: {a.subject}</span>
                          <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full ${APP_STATUS_STYLE[a.status] || 'bg-gray-100 text-gray-700'}`}>{statusLabel(a.status)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              {show('announcements') && (
                <Card title="Announcements" link="/announcements">
                  {news.length === 0 ? <Empty>No announcements.</Empty> : (
                    <ul className="space-y-3 text-sm">
                      {news.map((a) => (
                        <li key={a._id} className="flex gap-2">
                          <Megaphone className="w-4 h-4 mt-0.5 text-[#0d8f84] shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold">{a.title}</p>
                            <p className="tdash-muted text-xs line-clamp-2 break-words">{a.body}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
              {show('calendar') && <Card title="Academic calendar" icon={CalendarDays} link="/calendar"><CalendarList events={dash.calendar} /></Card>}
              {show('streak') && (
                <Card title="Learning streak" icon={Flame}>
                  <dl className="grid grid-cols-3 gap-3 text-sm">
                    <div><dt className="text-xs tdash-muted flex items-center gap-1"><Flame className="w-3.5 h-3.5" /> Days</dt><dd className="font-bold text-xl">{stats?.streak ?? user?.streak ?? 0}</dd></div>
                    <div><dt className="text-xs tdash-muted flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Minutes</dt><dd className="font-bold text-xl">{stats?.totalStudyMinutes ?? user?.totalStudyMinutes ?? 0}</dd></div>
                    <div><dt className="text-xs tdash-muted flex items-center gap-1"><Trophy className="w-3.5 h-3.5" /> Quizzes</dt><dd className="font-bold text-xl">{stats?.quizzesTaken ?? '–'}</dd></div>
                  </dl>
                </Card>
              )}
            </div>
          </div>
        </>
      )}

      {show('shortcuts') && (
        <section className="adash-ops tdash-card mt-4">
          <div className="tdash-card-head">
            <h2>Student shortcuts</h2>
            <LayoutGrid className="w-4 h-4 text-[#0d8f84]" />
          </div>
          <div className="adash-ops-grid">
            {SHORTCUTS.map(([to, label]) => <Link key={to} to={to} className="adash-ops-item">{label}</Link>)}
          </div>
        </section>
      )}
    </StudentDashLayout>
  );
}
