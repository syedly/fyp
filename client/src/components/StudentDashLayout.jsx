import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen, CalendarDays, ChevronDown, ClipboardCheck, Compass, FileText, GraduationCap, Inbox, LayoutDashboard,
  LifeBuoy, Library, LogOut, Megaphone, Menu, MessageSquare, Search, ShoppingBag, Sparkles, Trophy, Wallet, X, Zap, Clock, ListChecks, CalendarCheck, FileSignature, BarChart3, ScrollText,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAiFeatures } from '../lib/aiStore';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import { MiniCalendar } from './TeacherDashLayout';
import { studentDashboard, DAYS, dateTime } from '../lib/dashboardStore';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function openAssistant() {
  window.dispatchEvent(new CustomEvent('feham:open-assistant'));
}

const SECTIONS = [
  { title: '', items: [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true }] },
  {
    title: 'Learning',
    items: [
      { to: '/courses/browse', label: 'Browse Courses', icon: Compass },
      { to: '/quizzes', label: 'My Quizzes', icon: FileText },
      { to: '/quiz/create', label: 'AI Practice Quiz', icon: Sparkles, ai: 'practice' },
      { to: '/quiz/join', label: 'Join Live Quiz', icon: Zap },
      { to: '/grades', label: 'Course Gradebook', icon: ClipboardCheck },
      { to: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    ],
  },
  {
    title: 'Academics',
    items: [
      { to: '/student/timetable', label: 'Timetable', icon: Clock },
      { to: '/calendar', label: 'University Calendar', icon: CalendarDays },
      { to: '/student/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/student/leave', label: 'Leave Application', icon: FileSignature },
      { to: '/student/reports', label: 'Progress Report', icon: BarChart3 },
      { to: '/student/records', label: 'Transcript & Record', icon: ScrollText },
      { to: '/student/syllabus', label: 'Course Syllabus', icon: ListChecks },
      { to: '/student/exams', label: 'Exams & Results', icon: GraduationCap },
      { to: '/student/fees', label: 'Fee Records', icon: Wallet },
      { to: '/student/applications', label: 'Applications', icon: Inbox },
    ],
  },
  {
    title: 'Campus',
    items: [
      { to: '/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
      { to: '/library', label: 'Library', icon: Library },
      { to: '/support', label: 'IT Support', icon: LifeBuoy },
      { to: '/marketplace', label: 'Marketplace', icon: ShoppingBag },
      { to: '/purchases', label: 'My Purchases', icon: BookOpen },
    ],
  },
];

/** Default right column: calendar, today's classes and what is coming up. */
function StudentRightPanel({ dash }) {
  const today = new Date().getDay();
  const todays = (dash?.timetable || []).filter((s) => s.day === today);
  const exams = (dash?.exams || []).slice(0, 2);
  const due = (dash?.assignmentsDue || []).slice(0, 2);
  const marked = new Set((dash?.exams || []).map((e) => new Date(e.startsAt)).filter((d) => d.getMonth() === new Date().getMonth()).map((d) => d.getDate()));

  return (
    <>
      <MiniCalendar markedDays={[...marked]} />

      <div className="tdash-card">
        <div className="tdash-card-head">
          <h3>Today&apos;s Classes</h3>
          <span className="tdash-muted text-xs font-bold">{DAYS[today]}</span>
        </div>
        {todays.length === 0 ? (
          <p className="tdash-muted text-sm py-1">No classes today.</p>
        ) : (
          <ul className="tdash-timeline">
            {todays.map((s, i) => (
              <li key={s._id} className={`tdash-timeline-item accent-${['teal', 'blue', 'amber', 'navy'][i % 4]}`}>
                <span className="tdash-time">{s.time}</span>
                <div className="min-w-0">
                  <p className="tdash-timeline-title">{s.course || s.title}</p>
                  <p className="tdash-muted text-xs">{s.room}{s.teacher && ` · ${s.teacher}`}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="tdash-card">
        <div className="tdash-card-head">
          <h3>Coming Up</h3>
          <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
        </div>
        {exams.length === 0 && due.length === 0 ? (
          <p className="tdash-muted text-sm">Nothing due right now.</p>
        ) : (
          <ul className="tdash-reminders">
            {exams.map((e) => (
              <li key={e._id}>
                <span className="tdash-rem-icon amber" aria-hidden="true"><GraduationCap className="w-3.5 h-3.5" /></span>
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-[#1e2f4d]">{e.title} · {e.course}</p>
                  <p className="tdash-muted text-xs">{dateTime(e.startsAt)}</p>
                </div>
              </li>
            ))}
            {due.map((a) => (
              <li key={a._id}>
                <span className="tdash-rem-icon teal" aria-hidden="true"><FileText className="w-3.5 h-3.5" /></span>
                <div className="min-w-0">
                  <Link to={`/courses/${a.courseId}?tab=assignments`} className="font-semibold text-sm text-[#1e2f4d] hover:text-[#0d8f84]">{a.title}</Link>
                  <p className="tdash-muted text-xs">due {dateTime(a.dueAt)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/**
 * Student portal chrome, matching the teacher and admin dashboards: sidebar navigation (with the student's courses),
 * top bar with search, notifications and Feham AI, and a right column with the calendar and today's classes.
 */
export default function StudentDashLayout({ children, rightPanel = null, title, subtitle, kicker, actions }) {
  const { user, logout } = useAuth();
  const aiFeats = useAiFeatures();
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [coursesOpen, setCoursesOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [dash, setDash] = useState(null);

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    let alive = true;
    if (user?._id) studentDashboard(user._id).then((d) => { if (alive) setDash(d); }).catch(() => {});
    return () => { alive = false; };
  }, [user?._id]);

  const courses = useMemo(() => {
    const list = (dash?.courses || []).filter((c) => c.courseId);
    const q = query.trim().toLowerCase();
    return q ? list.filter((c) => `${c.code} ${c.title}`.toLowerCase().includes(q)) : list;
  }, [dash, query]);

  function isActive(to, exact) {
    const [path] = to.split('?');
    if (exact) return pathname === path;
    return pathname === path || pathname.startsWith(`${path}/`);
  }

  const link = ({ to, label, icon: Icon, exact }) => (
    <Link key={to} to={to} className={`tdash-side-link ${isActive(to, exact) ? 'is-active' : ''}`} aria-current={isActive(to, exact) ? 'page' : undefined}>
      <Icon className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </Link>
  );

  const sidebar = (
    <>
      <div className="tdash-brand">
        <BrandMark size="sm" variant="light" className="rounded-lg" to="/dashboard" />
        <div className="min-w-0">
          <p className="tdash-brand-name">FEHAM</p>
          <p className="tdash-brand-sub">Student Portal{dash?.profile?.program ? ` · ${dash.profile.program.split(' · ')[0]}` : ''}</p>
        </div>
      </div>

      <nav className="tdash-side-nav" aria-label="Student">
        {link(SECTIONS[0].items[0])}

        <button type="button" className={`tdash-side-link tdash-side-toggle ${coursesOpen ? 'is-open' : ''}`} onClick={() => setCoursesOpen((v) => !v)} aria-expanded={coursesOpen}>
          <BookOpen className="w-4 h-4 shrink-0" />
          <span className="flex-1 text-left">My Courses</span>
          <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${coursesOpen ? 'rotate-180' : ''}`} />
        </button>
        {coursesOpen && (
          <div className="tdash-side-sub">
            {courses.length === 0 ? (
              <p className="tdash-side-empty">{dash ? 'No courses yet' : 'Loading…'}</p>
            ) : courses.map((c) => (
              <Link
                key={c.courseId}
                to={`/courses/${c.courseId}`}
                className={`tdash-side-sublink ${pathname.startsWith(`/courses/${c.courseId}`) ? 'is-active' : ''}`}
                title={c.title}
                aria-current={pathname.startsWith(`/courses/${c.courseId}`) ? 'page' : undefined}
              >
                {c.code ? `${c.code} · ` : ''}{c.title}
              </Link>
            ))}
          </div>
        )}

        {SECTIONS.slice(1).map((section) => (
          <div key={section.title} className="adash-nav-section">
            <p className="adash-nav-label">{section.title}</p>
            {section.items.filter((i) => !i.ai || !aiFeats || aiFeats.features.includes(i.ai)).map(link)}
          </div>
        ))}
      </nav>

      <div className="tdash-ai-card">
        <img src="/feham-ai-bot.png" alt="" className="tdash-ai-robot" width={56} height={56} />
        <p className="tdash-ai-title">Meet Feham AI</p>
        <p className="tdash-ai-copy">Your study partner for questions, revision and practice quizzes.</p>
        <button type="button" className="tdash-ai-btn" onClick={openAssistant}>Chat with Feham AI</button>
      </div>
    </>
  );

  return (
    <div className="tdash">
      {mobileOpen && <button type="button" className="tdash-backdrop" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <aside className={`tdash-sidebar ${mobileOpen ? 'is-open' : ''}`}>
        <button type="button" className="tdash-sidebar-close lg:hidden" aria-label="Close menu" onClick={() => setMobileOpen(false)}>
          <X className="w-5 h-5" />
        </button>
        {sidebar}
      </aside>

      <div className="tdash-center">
        <header className="tdash-topbar">
          <button type="button" className="tdash-icon-btn lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <Menu className="w-5 h-5" />
          </button>

          <form className="tdash-search" role="search" onSubmit={(e) => { e.preventDefault(); setCoursesOpen(true); setMobileOpen(true); }}>
            <Search className="w-4 h-4" aria-hidden="true" />
            <label className="sr-only" htmlFor="sdash-search">Search your courses</label>
            <input id="sdash-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your courses…" />
          </form>

          <div className="tdash-top-actions">
            <NotificationBell />
            <button type="button" className="tdash-icon-btn" aria-label="Open Feham AI" onClick={openAssistant}>
              <MessageSquare className="w-4 h-4" />
            </button>
            <span className="tdash-user" title={user?.email}>
              <span className="tdash-avatar" aria-hidden="true">{initials(user?.name)}</span>
              <span className="tdash-user-meta">
                <span className="tdash-user-name">{user?.name || 'Student'}</span>
                {dash?.profile?.section && <span className="tdash-user-sub">{dash.profile.section}{dash.profile.semester ? ` · ${dash.profile.semester}` : ''}</span>}
              </span>
            </span>
            <button type="button" className="tdash-logout" onClick={logout}>
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <div className="tdash-body">
          <main className="tdash-main" data-enter>
            {(title || subtitle || actions) && (
              <div className="tdash-page-head">
                <div className="min-w-0">
                  {kicker && <p className="tdash-hero-kicker mb-1">{kicker}</p>}
                  {title && <h1 className="tdash-page-title">{title}</h1>}
                  {subtitle && <p className="tdash-lead">{subtitle}</p>}
                </div>
                {actions && <div className="tdash-page-actions">{actions}</div>}
              </div>
            )}
            {children}
          </main>

          <aside className={`tdash-right ${pathname === '/dashboard' || rightPanel ? '' : 'sdash-right-secondary'}`} aria-label="Schedule">
            {rightPanel || <StudentRightPanel dash={dash} />}
          </aside>
        </div>
      </div>
    </div>
  );
}
