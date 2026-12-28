import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BookOpen, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, ClipboardCheck, FileText, GraduationCap, Inbox, LayoutDashboard,
  LogOut, Megaphone, Menu, MessageSquare, Search, Sparkles, X, Zap, Clock, ListChecks, CalendarCheck, FileSignature, BarChart3, ScrollText,
  Library, FolderOpen, Plug, Globe, PenLine,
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

const SIDEBAR_COLLAPSE_KEY = 'feham-sdash-sidebar-collapsed';
const SIDEBAR_GROUPS_KEY = 'feham-sdash-sidebar-groups';
const readStored = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

/** Student sidebar groups (same look as the admin sidebar). "My Courses" is filled from the student's enrollments. */
const SECTIONS = [
  {
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { to: '/student/courses', label: 'My Courses', icon: Library, exact: true },
    ],
  },
  { title: 'Courses', icon: BookOpen, courses: true, items: [] },
  {
    title: 'Learning',
    icon: Sparkles,
    items: [
      { to: '/quizzes', label: 'My Quizzes', icon: FileText },
      { to: '/quiz/create', label: 'AI Practice Quiz', icon: Sparkles, ai: 'practice' },
      { to: '/quiz/join', label: 'Join Live Quiz', icon: Zap },
      { to: '/grades', label: 'Course Gradebook', icon: ClipboardCheck },
      { to: '/blog', label: 'My Blog', icon: PenLine },
    ],
  },
  {
    title: 'Academics',
    icon: GraduationCap,
    items: [
      { to: '/student/timetable', label: 'Timetable', icon: Clock },
      { to: '/calendar', label: 'University Calendar', icon: CalendarDays },
      { to: '/student/attendance', label: 'Attendance', icon: CalendarCheck },
      { to: '/student/syllabus', label: 'Course Syllabus', icon: ListChecks },
      { to: '/student/exams', label: 'Exams & Results', icon: GraduationCap },
    ],
  },
  {
    title: 'AI Tools',
    icon: Sparkles,
    items: [
      { to: '/studio', label: 'AI Site Studio', icon: Globe },
      { to: '/workspace', label: 'Workspace', icon: FolderOpen },
      { to: '/skills', label: 'AI Skills', icon: Sparkles },
      { to: '/integrations', label: 'Connected Apps', icon: Plug },
      { to: '/schedules', label: 'Schedules', icon: Clock },
    ],
  },
  {
    title: 'Records & Requests',
    icon: FolderOpen,
    items: [
      { to: '/student/reports', label: 'Progress Report', icon: BarChart3 },
      { to: '/student/records', label: 'Transcript & Record', icon: ScrollText },
      { to: '/student/leave', label: 'Leave Application', icon: FileSignature },
      { to: '/student/applications', label: 'Applications', icon: Inbox },
    ],
  },
  {
    title: 'Communication',
    icon: MessageSquare,
    items: [
      { to: '/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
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
 * Student portal chrome, matching the admin dashboard: a collapsible sidebar with menu search and grouped links
 * (with every enrolled course), top bar with search, notifications and Feham AI, and a right column with the
 * calendar and today's classes.
 */
export default function StudentDashLayout({ children, rightPanel = null, title, subtitle, kicker, actions }) {
  const { user, logout } = useAuth();
  const aiFeats = useAiFeatures();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readStored(SIDEBAR_COLLAPSE_KEY, false) === true);
  const [openGroups, setOpenGroups] = useState(() => readStored(SIDEBAR_GROUPS_KEY, null));
  const [menuQuery, setMenuQuery] = useState('');
  const [query, setQuery] = useState('');
  const [dash, setDash] = useState(null);
  const menuSearchRef = useRef(null);

  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => store(SIDEBAR_COLLAPSE_KEY, collapsed), [collapsed]);

  useEffect(() => {
    let alive = true;
    if (user?._id) studentDashboard(user._id).then((d) => { if (alive) setDash(d); }).catch(() => {});
    return () => { alive = false; };
  }, [user?._id]);

  // Every enrolled course is listed. A course opens its LMS page once a teacher is assigned; until then it opens
  // My Courses, which says so.
  const courseItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (dash?.courses || [])
      .filter((c) => !q || `${c.code} ${c.title}`.toLowerCase().includes(q))
      .map((c) => ({
        // Each course opens its own page (details, classes, attendance, syllabus, exams, lectures & assignments).
        to: c.offeringId ? `/student/courses/${c.offeringId}` : `/courses/${c.courseId}`,
        also: c.courseId ? [`/courses/${c.courseId}`] : [],
        key: c.offeringId || c.courseId,
        label: `${c.code ? `${c.code} · ` : ''}${c.title}`,
        icon: BookOpen,
        pending: !c.courseId,
      }));
  }, [dash, query]);

  // `also`: a course's LMS page keeps its sidebar course highlighted.
  function isActive(to, exact, also = []) {
    if (exact) return pathname === to;
    return [to, ...also].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  }

  const sections = useMemo(() => SECTIONS.map((s) => ({
    ...s,
    items: s.courses ? courseItems : s.items.filter((i) => !i.ai || !aiFeats || aiFeats.features.includes(i.ai)),
  })), [courseItems, aiFeats]);

  const activeGroup = sections.find((s) => s.title && s.items.some((i) => isActive(i.to, i.exact, i.also)))?.title;
  // First visit: the course pages group is open; the group of the current page is always open.
  const groupOpen = (t) => t === activeGroup || (openGroups ? !!openGroups[t] : t === 'Courses');
  function toggleGroup(t) {
    const shown = Object.fromEntries(sections.filter((s) => s.title).map((s) => [s.title, groupOpen(s.title)]));
    const next = { ...shown, [t]: !groupOpen(t) };
    setOpenGroups(next);
    store(SIDEBAR_GROUPS_KEY, next);
  }

  // Menu search: matches link and group names; matching groups are shown open.
  const mq = menuQuery.trim().toLowerCase();
  const shownSections = mq
    ? sections
      .map((s) => ({ ...s, items: (s.title || '').toLowerCase().includes(mq) ? s.items : s.items.filter((i) => i.label.toLowerCase().includes(mq)) }))
      .filter((s) => s.items.length)
    : sections;
  const firstMatch = mq ? shownSections[0]?.items[0] : null;

  // Ctrl/Cmd + K focuses the menu search.
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCollapsed(false);
        if (window.innerWidth < 1024) setMobileOpen(true);
        setTimeout(() => menuSearchRef.current?.focus(), 30);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sidebar = (
    <>
      <div className="tdash-brand adash-brand-row">
        <span className="adash-logo-tile"><BrandMark size="sm" variant="light" className="rounded-lg shrink-0" to="/dashboard" /></span>
        <div className="min-w-0 adash-brand-text">
          <p className="tdash-brand-name">FEHAM</p>
          <p className="tdash-brand-sub">Student Portal{dash?.profile?.program ? ` · ${dash.profile.program.split(' · ')[0]}` : ''}</p>
        </div>
        <button
          type="button"
          className="adash-sidebar-toggle hidden lg:inline-flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <div
        className="adash-menu-search"
        role="search"
        title={collapsed ? 'Search menu (Ctrl+K)' : undefined}
        onClick={() => { if (collapsed) { setCollapsed(false); setTimeout(() => menuSearchRef.current?.focus(), 30); } }}
      >
        <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
        <label className="sr-only" htmlFor="sdash-menu-search">Search menu</label>
        <input
          id="sdash-menu-search"
          ref={menuSearchRef}
          value={menuQuery}
          onChange={(e) => setMenuQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenuQuery('');
            if (e.key === 'Enter' && firstMatch) { navigate(firstMatch.to); setMenuQuery(''); setMobileOpen(false); }
          }}
          placeholder="Search menu..."
          autoComplete="off"
        />
        {menuQuery ? (
          <button type="button" className="adash-menu-clear" aria-label="Clear menu search" onClick={() => setMenuQuery('')}><X className="w-3.5 h-3.5" /></button>
        ) : (
          <kbd className="adash-menu-kbd" aria-hidden="true">⌘K</kbd>
        )}
      </div>

      <nav className="tdash-side-nav adash-side-nav" aria-label="Student">
        {shownSections.length === 0 && <p className="adash-menu-empty">No menu items match “{menuQuery}”.</p>}
        {shownSections.map((section, si) => {
          const open = !section.title || !!mq || groupOpen(section.title);
          const GroupIcon = section.icon;
          const groupId = `sdash-group-${si}`;
          return (
            <div key={section.title || `sec-${si}`} className={`adash-nav-section ${section.title ? 'is-group' : ''} ${open ? 'is-open' : ''}`}>
              {section.title && (
                <button
                  type="button"
                  className={`adash-nav-head ${section.title === activeGroup ? 'has-active' : ''}`}
                  aria-expanded={open}
                  aria-controls={groupId}
                  onClick={() => toggleGroup(section.title)}
                  disabled={!!mq}
                >
                  {GroupIcon && <GroupIcon className="adash-nav-head-icon" aria-hidden="true" />}
                  <span className="adash-nav-label">{section.title}</span>
                  {!open && <span className="adash-nav-count" aria-label={`${section.items.length} links`}>{section.items.length}</span>}
                  <ChevronDown className="adash-nav-chevron" aria-hidden="true" />
                </button>
              )}
              <div id={groupId} className="adash-nav-items">
                <div className="adash-nav-items-inner">
                  {section.courses && section.items.length === 0 && (
                    <p className="tdash-side-empty">{dash ? 'No courses yet' : 'Loading…'}</p>
                  )}
                  {section.items.map(({ to, key, label, icon: Icon, exact, also, pending }) => (
                    <Link
                      key={key || to}
                      to={to}
                      className={`tdash-side-link ${isActive(to, exact, also) ? 'is-active' : ''}`}
                      aria-current={isActive(to, exact, also) ? 'page' : undefined}
                      title={pending ? `${label} (teacher not assigned yet)` : label}
                      tabIndex={open || collapsed ? undefined : -1}
                      onClick={() => { setMobileOpen(false); setMenuQuery(''); }}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="adash-side-label">{label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      <div className="tdash-ai-card adash-ai-card">
        <button type="button" className="adash-ai-compact" aria-label="Open Feham AI" title="Open Feham AI" onClick={openAssistant}>
          <img src="/feham-ai-bot.png" alt="" className="tdash-ai-robot" width={56} height={56} />
        </button>
        <div className="adash-ai-copy-block">
          <p className="tdash-ai-title adash-ai-title"><span className="feham-ai-mark" aria-hidden="true"><img src="/feham-ai-bot-face.png" alt="" width={24} height={24} /></span>Meet Feham AI</p>
          <p className="tdash-ai-copy">Your study partner for questions, revision and practice quizzes.</p>
          <button type="button" className="tdash-ai-btn adash-ai-btn" onClick={openAssistant}>
            <Sparkles className="w-4 h-4" aria-hidden="true" /> Chat
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className={`tdash adash ${collapsed ? 'is-sidebar-collapsed' : ''}`.trim()}>
      {mobileOpen && <button type="button" className="tdash-backdrop" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <aside className={`tdash-sidebar ${mobileOpen ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`.trim()}>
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

          <form
            className="tdash-search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setCollapsed(false);
              setOpenGroups((g) => ({ ...(g || {}), 'Courses': true }));
              if (window.innerWidth < 1024) setMobileOpen(true);
            }}
          >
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
