import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CalendarDays, ClipboardCheck, Clock, Compass, FileText, Flame, GraduationCap, Inbox, Megaphone,
  MessageSquare, Sparkles, Trophy, UserRound, Video, Wallet, Zap,
  Combine,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { studentDashboard, DAYS, dateTime, shortDate, money } from '../lib/dashboardStore';
import { announcementFeed, unreadMessages, statusLabel, APP_STATUS_STYLE } from '../lib/commStore';
import StudentDashLayout from './StudentDashLayout';
import { CalendarList } from './dashboard/DashWidgets';
import { ErrorState, LoadingState } from './ui';

function Card({ title, icon: Icon, link, linkLabel = 'Open', children, className = '' }) {
  return (
    <section className={`tdash-card ${className}`} aria-label={title}>
      <div className="tdash-card-head">
        <h2>{title}</h2>
        {link ? <Link to={link} className="text-sm font-bold text-[#0d8f84] hover:underline shrink-0">{linkLabel}</Link> : Icon && <Icon className="w-4 h-4 text-[#0d8f84]" />}
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value, hint, tone = '', to }) {
  const body = (
    <>
      <p className="tdash-metric-label">{label}</p>
      <p className="tdash-metric-value">{value}</p>
      {hint && <p className="tdash-muted text-xs mt-1">{hint}</p>}
      <span className={`tdash-metric-bar ${tone}`} />
    </>
  );
  return to ? <Link to={to} className="tdash-metric sdash-metric-link">{body}</Link> : <article className="tdash-metric">{body}</article>;
}

const Empty = ({ children }) => <p className="tdash-muted text-sm">{children}</p>;

export default function StudentDashboard() {
  const { user } = useAuth();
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

  useEffect(() => { loadDashboard(); }, [user?._id]);

  const firstName = user?.name?.split(' ')[0] || 'Learner';
  const today = new Date().getDay();
  const byDay = (dash?.timetable || []).reduce((acc, s) => { (acc[s.day] ||= []).push(s); return acc; }, {});
  const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => byDay[d]);
  const att = dash?.attendance;
  const p = dash?.profile;

  return (
    <StudentDashLayout>
      <div className="tdash-page-head">
        <div className="min-w-0">
          <h1 className="tdash-page-title">Student Dashboard</h1>
          <p className="tdash-greeting">Salaam, {firstName} <span aria-hidden="true">👋</span></p>
          <p className="tdash-lead">Your classes, attendance, exams, results and fees in one Feham workspace.</p>
        </div>
        <div className="tdash-page-actions">
          <Link to="/student/applications" className="tdash-btn-ghost"><Inbox className="w-4 h-4" /> New application</Link>
          <Link to="/quiz/create" className="tdash-btn-ghost"><Sparkles className="w-4 h-4" /> Practice quiz</Link>
          <Link to="/quiz/join" className="tdash-btn-primary"><Zap className="w-4 h-4" /> Join live quiz</Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => loadDashboard(true)} />}

      <section className="tdash-hero">
        <div className="tdash-hero-copy">
          <p className="tdash-hero-kicker">Feham Student</p>
          <h2 className="tdash-hero-title">Learn boldly. Grow every day.</h2>
          <p className="tdash-hero-text">
            {p?.program ? `${p.registrationNo ? `${p.registrationNo} · ` : ''}${p.program}${p.section ? ` · Section ${p.section}` : ''}${p.currentSemester ? ` · Semester ${p.currentSemester}` : ''}${p.semester ? ` · ${p.semester}` : ''}` : 'Your courses, quizzes and results — ready when class starts.'}
          </p>
          <a href="#my-courses" className="tdash-btn-primary tdash-btn-on-hero">View My Courses</a>
        </div>
        <div className="tdash-hero-art">
          <img src="/feham-teacher-hero.jpg" alt="Student learning on a laptop" className="tdash-hero-img" width={420} height={280} decoding="async" />
        </div>
      </section>

      {!dash && !error && <LoadingState text="Loading your portal…" />}

      {dash && (
        <>
          {att.short > 0 && (
            <section className="feham-alert feham-alert-error" role="alert">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div className="text-sm">
                <p className="font-semibold">Attendance shortage (minimum {att.threshold}%)</p>
                <ul className="mt-1 space-y-0.5">
                  {att.courses.filter((a) => a.short).map((a) => (
                    <li key={a.courseId}><Link className="underline" to={`/courses/${a.courseId}?tab=attendance`}>{a.title}</Link>: {a.percent}% ({a.attended}/{a.held} sessions)</li>
                  ))}
                </ul>
              </div>
            </section>
          )}

          <section className="tdash-metrics" aria-label="At a glance">
            <Metric label="Attendance" value={att.overall == null ? '—' : `${att.overall}%`} hint={`Minimum ${att.threshold}%`} />
            <Metric label="CGPA" value={dash.results.cgpa ?? '—'} hint={`${dash.results.creditsEarned} credits earned`} tone="tone-blue" to="/student/exams?tab=results" />
            <Metric label="Fees outstanding" value={money(dash.fees.outstanding)} hint={dash.fees.overdue ? `${dash.fees.overdue} voucher(s) overdue` : 'Nothing overdue'} tone="tone-amber" to="/student/fees" />
            <Metric label="Unread messages" value={unread} hint={`${dash.applications.open} open application(s)`} tone="tone-navy" to="/messages" />
          </section>

          <section className="tdash-quick" aria-label="Quick links">
            <Link to="/student/exams" className="tdash-quick-item"><GraduationCap className="w-5 h-5" /> Exams & Results</Link>
            <Link to="/student/fees" className="tdash-quick-item"><Wallet className="w-5 h-5" /> Fee Records</Link>
            <Link to="/quizzes" className="tdash-quick-item"><FileText className="w-5 h-5" /> My Quizzes</Link>
            <Link to="/grades" className="tdash-quick-item"><ClipboardCheck className="w-5 h-5" /> My Grades</Link>
            <Link to="/messages" className="tdash-quick-item"><MessageSquare className="w-5 h-5" /> Messages</Link>
            <Link to="/library" className="tdash-quick-item"><BookOpen className="w-5 h-5" /> Library</Link>
            <Link to="/courses/browse" className="tdash-quick-item"><Compass className="w-5 h-5" /> Browse Courses</Link>
          </section>

          <div className="tdash-mid">
            <section id="my-courses" className="tdash-card tdash-span-2" aria-label="My courses">
              <div className="tdash-card-head">
                <h2>My courses</h2>
                <span className="tdash-muted text-sm">{dash.courses.length} enrolled</span>
              </div>
              {dash.courses.length === 0 ? (
                <Empty>Your courses appear here once the office enrolls you. <Link to="/courses/browse" className="text-[#0d8f84] font-bold">Browse courses</Link></Empty>
              ) : (
                <div className="tdash-course-list">
                  {dash.courses.map((c) => (
                    <article key={c.offeringId || c.courseId} className="tdash-course-row flex-wrap">
                      <div className="min-w-0">
                        <h3 className="tdash-course-title">{c.code && <span className="tdash-muted">{c.code} · </span>}{c.title}</h3>
                        {c.combined && <span className="mrg-badge" title={`Taught together with ${c.combined.label}`}><Combine className="w-3 h-3" aria-hidden="true" /> Combined class · {c.combined.label}</span>}
                        <p className="tdash-muted text-sm flex items-center gap-1 flex-wrap">
                          <UserRound className="w-3.5 h-3.5" /> {c.teacher ? c.teacher.name : 'Teacher not assigned'}
                          {c.creditHours != null && ` · ${c.creditHours} credit hours`}
                        </p>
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
                        {c.onlineClassUrl && (
                          <a href={c.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="tdash-pill green inline-flex items-center gap-1">
                            <Video className="w-3.5 h-3.5" /> Online class
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <Card title="Weekly timetable" icon={Clock}>
              {week.length === 0 ? <Empty>Your teachers haven&apos;t published class times yet.</Empty> : (
                <div className="space-y-3 text-sm">
                  {week.map((d) => (
                    <div key={d}>
                      <p className={`text-xs font-bold uppercase tracking-wide ${d === today ? 'text-[#0d8f84]' : 'tdash-muted'}`}>{DAYS[d]}{d === today && ' · today'}</p>
                      <ul className="mt-1 space-y-1">
                        {byDay[d].map((s) => (
                          <li key={s._id} className="flex justify-between gap-2">
                            <span className="min-w-0 truncate" title={s.course || s.title}>{s.course || s.title}</span>
                            <span className="tdash-muted shrink-0">{s.time}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="tdash-mid">
            <Card title="Attendance by course" icon={ClipboardCheck}>
              {att.courses.length === 0 ? <Empty>No classes yet.</Empty> : (
                <ul className="space-y-2 text-sm">
                  {att.courses.map((a) => (
                    <li key={a.courseId}>
                      <div className="flex justify-between gap-2">
                        <Link to={`/courses/${a.courseId}?tab=attendance`} className="min-w-0 truncate hover:text-[#0d8f84]" title={a.title}>{a.title}</Link>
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

            <Card title="Upcoming exams" link="/student/exams" linkLabel="Schedule">
              {dash.exams.length === 0 ? <Empty>No exams scheduled.</Empty> : (
                <ul className="space-y-2 text-sm">
                  {dash.exams.map((e) => (
                    <li key={e._id}>
                      <p className="font-semibold">{e.course} · {e.title}</p>
                      <p className="tdash-muted text-xs">{dateTime(e.startsAt)}{e.room && ` · ${e.room}`} · {e.totalMarks} marks</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Assignments to submit" icon={FileText}>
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
          </div>

          <div className="tdash-mid">
            <Card title="Results & GPA" link="/student/exams?tab=results" linkLabel="Results">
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

            <Card title="Fee records" link="/student/fees" linkLabel="Pay / vouchers">
              <dl className="space-y-1.5 text-sm mb-3">
                {[['Billed', dash.fees.billed, ''], ['Paid', dash.fees.paid, 'text-emerald-700'], ['Outstanding', dash.fees.outstanding, dash.fees.outstanding > 0 ? 'text-red-700' : '']].map(([k, v, tone]) => (
                  <div key={k} className="flex justify-between gap-2 border-b border-gray-100 pb-1.5 last:border-0">
                    <dt className="tdash-muted">{k}</dt>
                    <dd className={`font-bold whitespace-nowrap ${tone}`}>{money(v)}</dd>
                  </div>
                ))}
              </dl>
              {dash.fees.nextDue ? (
                <p className={`text-sm ${dash.fees.nextDue.overdue ? 'text-red-700' : 'tdash-muted'}`}>
                  Next: {dash.fees.nextDue.title} · {money(dash.fees.nextDue.outstanding)} {dash.fees.nextDue.overdue ? 'overdue since' : 'due'} {shortDate(dash.fees.nextDue.dueDate)}
                </p>
              ) : <Empty>No dues.</Empty>}
            </Card>

            <Card title="Applications" link="/student/applications" linkLabel="All">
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
          </div>

          <div className="tdash-mid">
            <Card title="Announcements" link="/announcements" linkLabel="All" className="tdash-span-2">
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

            <Card title="Academic calendar" icon={CalendarDays}>
              <CalendarList events={dash.calendar} />
            </Card>
          </div>

          <section className="tdash-card" aria-label="Learning streak">
            <div className="tdash-card-head">
              <h2>Learning streak</h2>
              <Link to="/leaderboard" className="text-sm font-bold text-[#0d8f84] hover:underline">Leaderboard</Link>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div><dt className="text-xs tdash-muted flex items-center gap-1"><Flame className="w-3.5 h-3.5" /> Day streak</dt><dd className="font-bold text-xl">{stats?.streak ?? user?.streak ?? 0}</dd></div>
              <div><dt className="text-xs tdash-muted flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> Study minutes</dt><dd className="font-bold text-xl">{stats?.totalStudyMinutes ?? user?.totalStudyMinutes ?? 0}</dd></div>
              <div><dt className="text-xs tdash-muted flex items-center gap-1"><Trophy className="w-3.5 h-3.5" /> Quizzes taken</dt><dd className="font-bold text-xl">{stats?.quizzesTaken ?? '–'}</dd></div>
            </dl>
          </section>
        </>
      )}
    </StudentDashLayout>
  );
}
