import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BookOpen, CalendarDays, ClipboardCheck, Clock, Compass, Flame, GraduationCap, Inbox, Megaphone,
  MessageSquare, ShoppingBag, Timer, Trophy, UserRound, Video, Wallet,
} from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { studentDashboard, DAYS, dateTime, shortDate, money } from '../lib/dashboardStore';
import { announcementFeed, unreadMessages, statusLabel, APP_STATUS_STYLE } from '../lib/commStore';
import AppShell from './AppShell';
import { CalendarList } from './dashboard/DashWidgets';
import { EmptyState, ErrorState, LoadingState } from './ui';

function Card({ title, icon: Icon, link, linkLabel = 'Open', children, className = '' }) {
  return (
    <section className={`feham-card p-4 ${className}`} aria-label={title}>
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-semibold text-gray-800 flex items-center gap-2">{Icon && <Icon className="w-4 h-4 text-[#0d8f84]" />} {title}</h2>
        {link && <Link to={link} className="text-sm font-semibold text-blue-700 hover:underline shrink-0">{linkLabel}</Link>}
      </div>
      {children}
    </section>
  );
}

function Stat({ icon: Icon, tone, label, value, hint, to }) {
  const body = (
    <>
      <div className={`flex items-center gap-2 ${tone} mb-1`}>
        <Icon className="w-4 h-4" />
        <span className="text-xs font-bold uppercase tracking-wide">{label}</span>
      </div>
      <p className="feham-stat-value">{value}</p>
      <p className="feham-stat-label">{hint}</p>
    </>
  );
  return to ? <Link to={to} className="feham-stat hover:bg-blue-50/40">{body}</Link> : <div className="feham-stat">{body}</div>;
}

export default function StudentDashboard() {
  const { user } = useAuth();
  const [dash, setDash] = useState(null);
  const [error, setError] = useState('');
  const [stats, setStats] = useState(null);
  const [news, setNews] = useState([]);
  const [unread, setUnread] = useState(0);

  function loadDashboard() {
    setError('');
    studentDashboard().then(setDash).catch((e) => setError(e.message));
    apiJSON('/auth/me').then((d) => setStats(d.stats)).catch(() => setStats(null));
    announcementFeed().then((d) => setNews((d.announcements || []).slice(0, 3))).catch(() => setNews([]));
    unreadMessages().then((d) => setUnread(d.unread || 0)).catch(() => setUnread(0));
  }

  useEffect(() => { loadDashboard(); }, []);

  const links = [
    { to: '/student/exams', label: 'Exams & Results', icon: <GraduationCap className="w-4 h-4" /> },
    { to: '/student/fees', label: 'Fee Records', icon: <Wallet className="w-4 h-4" /> },
    { to: '/announcements', label: 'Announcements', icon: <Megaphone className="w-4 h-4" /> },
    { to: '/messages', label: 'Messages', icon: <MessageSquare className="w-4 h-4" /> },
    { to: '/student/applications', label: 'Applications', icon: <Inbox className="w-4 h-4" /> },
    { to: '/quizzes', label: 'My quizzes', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/quiz/create', label: 'Practice quiz', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/library', label: 'Library', icon: <BookOpen className="w-4 h-4" /> },
    { to: '/support', label: 'IT support', icon: <Compass className="w-4 h-4" /> },
    { to: '/courses/browse', label: 'Browse courses', icon: <Compass className="w-4 h-4" /> },
    { to: '/grades', label: 'My grades', icon: <GraduationCap className="w-4 h-4" /> },
    { to: '/purchases', label: 'My purchases', icon: <ShoppingBag className="w-4 h-4" /> },
    { to: '/marketplace', label: 'Marketplace', icon: <ShoppingBag className="w-4 h-4" /> },
    { to: '/leaderboard', label: 'Leaderboard', icon: <Trophy className="w-4 h-4" /> },
  ];

  const today = new Date().getDay();
  const byDay = (dash?.timetable || []).reduce((acc, s) => { (acc[s.day] ||= []).push(s); return acc; }, {});
  const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => byDay[d]);
  const att = dash?.attendance;
  const p = dash?.profile;

  return (
    <AppShell
      kicker="Student portal"
      title={`Welcome back, ${user?.name?.split(' ')[0] || 'Learner'}`}
      subtitle="Your classes, attendance, exams, results and fees in one place."
      links={links}
      primaryAction={(
        <Link to="/quiz/join" className="feham-btn px-3 py-1.5 text-sm">
          Join quiz
        </Link>
      )}
    >
      {error && <ErrorState message={error} onRetry={loadDashboard} />}
      {!dash && !error && <LoadingState text="Loading your portal…" />}

      {dash && (
        <>
          {att?.short > 0 && (
            <section className="feham-alert feham-alert-error mb-4" role="alert">
              <p className="font-semibold flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Attendance shortage (minimum {att.threshold}%)</p>
              <ul className="text-sm mt-1 space-y-0.5">
                {att.courses.filter((a) => a.short).map((a) => (
                  <li key={a.courseId}><Link className="underline" to={`/courses/${a.courseId}?tab=attendance`}>{a.title}</Link>: {a.percent}% ({a.attended}/{a.held} sessions)</li>
                ))}
              </ul>
            </section>
          )}

          <section className="feham-card p-4 mb-4 flex flex-wrap items-center gap-4" aria-label="Profile">
            <span className="feham-empty-icon !m-0 !w-12 !h-12"><UserRound className="w-6 h-6" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-display font-bold text-lg text-gray-800">{p.name}</p>
              <p className="text-sm text-gray-500 break-all">{p.email}</p>
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-1 text-sm">
              {[['Program', p.program], ['Department', p.department], ['Section', p.section], ['Semester', p.semester]].map(([k, v]) => (
                <div key={k}><dt className="text-xs text-gray-500">{k}</dt><dd className="font-semibold text-gray-700">{v || '—'}</dd></div>
              ))}
            </dl>
          </section>

          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6" aria-label="At a glance">
            <Stat icon={ClipboardCheck} tone="text-emerald-700" label="Attendance" value={att.overall == null ? '—' : `${att.overall}%`} hint={`minimum ${att.threshold}%`} />
            <Stat icon={GraduationCap} tone="text-blue-700" label="CGPA" value={dash.results.cgpa ?? '—'} hint={`${dash.results.creditsEarned} credits earned`} to="/student/exams?tab=results" />
            <Stat icon={Wallet} tone={dash.fees.outstanding > 0 ? 'text-red-700' : 'text-emerald-700'} label="Fees due" value={money(dash.fees.outstanding)} hint={dash.fees.overdue ? `${dash.fees.overdue} overdue` : 'nothing overdue'} to="/student/fees" />
            <Stat icon={MessageSquare} tone="text-[#2a4060]" label="Messages" value={unread} hint="unread" to="/messages" />
            <Stat icon={Inbox} tone="text-amber-700" label="Applications" value={dash.applications.open} hint="open" to="/student/applications" />
          </section>

          <div className="grid gap-4 lg:grid-cols-3 mb-6">
            <Card title="My courses" icon={BookOpen} className="lg:col-span-2" link="/courses/browse" linkLabel="Browse more">
              {dash.courses.length === 0 ? (
                <EmptyState title="Not enrolled yet">Your courses appear here once the office enrolls you.</EmptyState>
              ) : (
                <div className="grid gap-2">
                  {dash.courses.map((c) => (
                    <article key={c.offeringId || c.courseId} className="border border-gray-100 rounded-lg p-3 flex flex-wrap gap-3 justify-between items-center">
                      <div className="min-w-0">
                        <h3 className="font-semibold text-gray-700">{c.code && <span className="text-gray-500">{c.code} · </span>}{c.title}</h3>
                        <p className="text-gray-500 text-sm">
                          {c.teacher ? c.teacher.name : 'Teacher not assigned'}
                          {c.creditHours != null && ` · ${c.creditHours} cr`}
                          {c.scheduleNote && ` · ${c.scheduleNote}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {c.courseId && (
                          <>
                            <Link to={`/courses/${c.courseId}?tab=materials`} className="feham-action feham-action-teal">Materials</Link>
                            <Link to={`/courses/${c.courseId}?tab=assignments`} className="feham-action feham-action-teal">Assignments</Link>
                            <Link to={`/courses/${c.courseId}?tab=learn`} className="feham-action feham-action-teal">Quizzes</Link>
                            <Link to={`/courses/${c.courseId}/attendance`} className="feham-action feham-action-green">Check in</Link>
                          </>
                        )}
                        {c.onlineClassUrl && (
                          <a href={c.onlineClassUrl} target="_blank" rel="noopener noreferrer" className="feham-action feham-action-green inline-flex items-center gap-1">
                            <Video className="w-3.5 h-3.5" /> Online class
                          </a>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Timetable" icon={Clock}>
              {week.length === 0 ? (
                <p className="text-sm text-gray-500">Your teachers haven&apos;t published class times yet.</p>
              ) : (
                <div className="space-y-3 text-sm">
                  {week.map((d) => (
                    <div key={d}>
                      <p className={`text-xs font-bold uppercase tracking-wide ${d === today ? 'text-[#0d8f84]' : 'text-gray-500'}`}>{DAYS[d]}{d === today && ' · today'}</p>
                      <ul className="mt-1 space-y-1">
                        {byDay[d].map((s) => (
                          <li key={s._id} className="flex justify-between gap-2">
                            <span className="min-w-0 truncate text-gray-700" title={s.course || s.title}>{s.course || s.title}</span>
                            <span className="text-gray-500 shrink-0">{s.time} · {s.room}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 mb-6">
            <Card title="Attendance by course" icon={ClipboardCheck}>
              {att.courses.length === 0 ? <p className="text-sm text-gray-500">No classes yet.</p> : (
                <ul className="space-y-2 text-sm">
                  {att.courses.map((a) => (
                    <li key={a.courseId}>
                      <div className="flex justify-between gap-2">
                        <Link to={`/courses/${a.courseId}?tab=attendance`} className="truncate text-gray-700 hover:underline">{a.title}</Link>
                        <span className={a.short ? 'text-red-700 font-semibold' : 'text-gray-600'}>{a.percent == null ? 'no sessions' : `${a.percent}%`}</span>
                      </div>
                      {a.percent != null && (
                        <div className="h-1.5 bg-gray-100 rounded mt-1" aria-hidden="true">
                          <div className={`h-1.5 rounded ${a.short ? 'bg-red-500' : 'bg-emerald-500'}`} style={{ width: `${a.percent}%` }} />
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Upcoming exams" icon={CalendarDays} link="/student/exams">
              {dash.exams.length === 0 ? <p className="text-sm text-gray-500">No exams scheduled.</p> : (
                <ul className="space-y-2 text-sm">
                  {dash.exams.map((e) => (
                    <li key={e._id}>
                      <p className="font-semibold text-gray-700">{e.course} · {e.title}</p>
                      <p className="text-gray-500 text-xs">{dateTime(e.startsAt)}{e.room && ` · ${e.room}`} · {e.totalMarks} marks</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Assignments to submit" icon={ClipboardCheck}>
              {dash.assignmentsDue.length === 0 ? <p className="text-sm text-gray-500">You&apos;re all caught up.</p> : (
                <ul className="space-y-2 text-sm">
                  {dash.assignmentsDue.map((a) => (
                    <li key={a._id}>
                      <Link className="font-semibold text-blue-700 hover:underline" to={`/courses/${a.courseId}?tab=assignments`}>{a.title}</Link>
                      <p className="text-gray-500 text-xs">{a.course} · due {dateTime(a.dueAt)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Results & GPA" icon={GraduationCap} link="/student/exams?tab=results">
              {dash.results.semesters.length === 0 ? <p className="text-sm text-gray-500">No published results yet.</p> : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-gray-500"><th className="font-medium pb-1">Semester</th><th className="font-medium pb-1">GPA</th><th className="font-medium pb-1">CGPA</th></tr></thead>
                  <tbody>
                    {dash.results.semesters.map((s) => (
                      <tr key={s.name} className="border-t border-gray-100"><td className="py-1 text-gray-700">{s.name}</td><td>{s.gpa}</td><td>{s.cgpaToDate}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <Card title="Fee records" icon={Wallet} link="/student/fees">
              <dl className="grid grid-cols-3 gap-2 text-sm mb-2">
                <div><dt className="text-xs text-gray-500">Billed</dt><dd className="font-semibold">{money(dash.fees.billed)}</dd></div>
                <div><dt className="text-xs text-gray-500">Paid</dt><dd className="font-semibold text-emerald-700">{money(dash.fees.paid)}</dd></div>
                <div><dt className="text-xs text-gray-500">Outstanding</dt><dd className={`font-semibold ${dash.fees.outstanding > 0 ? 'text-red-700' : ''}`}>{money(dash.fees.outstanding)}</dd></div>
              </dl>
              {dash.fees.nextDue ? (
                <p className={`text-sm ${dash.fees.nextDue.overdue ? 'text-red-700' : 'text-gray-600'}`}>
                  Next: {dash.fees.nextDue.title} · {money(dash.fees.nextDue.outstanding)} {dash.fees.nextDue.overdue ? 'overdue since' : 'due'} {shortDate(dash.fees.nextDue.dueDate)}
                </p>
              ) : <p className="text-sm text-gray-500">No dues.</p>}
            </Card>

            <Card title="Applications" icon={Inbox} link="/student/applications">
              {dash.applications.recent.length === 0 ? <p className="text-sm text-gray-500">Apply for leave, certificates or raise a complaint.</p> : (
                <ul className="space-y-2 text-sm">
                  {dash.applications.recent.map((a) => (
                    <li key={a._id} className="flex justify-between gap-2">
                      <span className="min-w-0 truncate text-gray-700" title={a.subject}>{a.type}: {a.subject}</span>
                      <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full ${APP_STATUS_STYLE[a.status] || 'bg-gray-100 text-gray-700'}`}>{statusLabel(a.status)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Announcements" icon={Megaphone} link="/announcements" linkLabel="All">
              {news.length === 0 ? <p className="text-sm text-gray-500">No announcements.</p> : (
                <ul className="space-y-2 text-sm">
                  {news.map((a) => (
                    <li key={a._id}>
                      <p className="font-semibold text-gray-700">{a.title}</p>
                      <p className="text-gray-500 text-xs line-clamp-2">{a.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Academic calendar" icon={CalendarDays}>
              <CalendarList events={dash.calendar} />
            </Card>

            <Card title="Learning streak" icon={Flame} link="/leaderboard" linkLabel="Leaderboard">
              <dl className="grid grid-cols-3 gap-2 text-sm">
                <div><dt className="text-xs text-gray-500 flex items-center gap-1"><Flame className="w-3 h-3" /> Streak</dt><dd className="font-bold text-lg">{stats?.streak ?? user?.streak ?? 0}</dd></div>
                <div><dt className="text-xs text-gray-500 flex items-center gap-1"><Timer className="w-3 h-3" /> Minutes</dt><dd className="font-bold text-lg">{stats?.totalStudyMinutes ?? user?.totalStudyMinutes ?? 0}</dd></div>
                <div><dt className="text-xs text-gray-500 flex items-center gap-1"><Trophy className="w-3 h-3" /> Quizzes</dt><dd className="font-bold text-lg">{stats?.quizzesTaken ?? '–'}</dd></div>
              </dl>
            </Card>
          </div>
        </>
      )}
    </AppShell>
  );
}
