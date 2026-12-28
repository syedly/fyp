import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen, CalendarDays, DoorOpen, FileText, Globe, GraduationCap, KeyRound, LayoutDashboard, Library, LogOut, Menu, MessageSquare, Search, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import NotificationBell from './comm/NotificationBell';
import PortalSidebar, { useSidebarCollapsed } from './portal/PortalSidebar';
import EmbeddedBody from './portal/EmbeddedBody';
import { useEmbedded } from './admin/embed';
import { useInPortal } from './portal/frame';
import { hubsFor, hubPrefixes } from '../lib/portalHubs';
import { MiniCalendar } from './TeacherDashLayout';
import { studentDashboard, DAYS, dateTime, classDay } from '../lib/dashboardStore';
import { courseLook, usePreferences } from '../lib/preferencesStore';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function openAssistant() {
  window.dispatchEvent(new CustomEvent('feham:open-assistant'));
}

/** Default right column: calendar, today's classes and what is coming up. */
function StudentRightPanel({ dash }) {
  const { preferences } = usePreferences();
  const today = new Date().getDay();
  // Before the first day of the term its weekly classes have not begun: say when they do.
  const terms = dash?.terms || [];
  const starts = terms.length && terms.every((s) => new Date(s.startDate) > new Date()) ? terms[0] : null;
  const todays = (dash?.timetable || []).filter((s) => s.day === today);
  const exams = (dash?.exams || []).slice(0, 2);
  const due = (dash?.assignmentsDue || []).slice(0, 2);
  const marked = new Set((dash?.exams || []).map((e) => new Date(e.startsAt)).filter((d) => d.getMonth() === new Date().getMonth()).map((d) => d.getDate()));

  return (
    <>
      <MiniCalendar markedDays={[...marked]} />

      <div className="tdash-card">
        <div className="tdash-card-head">
          <h3>{starts ? `${DAYS[today]} Classes` : 'Today\u2019s Classes'}</h3>
          {!starts && <span className="tdash-muted text-xs font-bold">{DAYS[today]}</span>}
        </div>
        {starts && <p className="tdash-muted text-xs mb-2">{starts.name} starts on {classDay(String(starts.startDate).slice(0, 10))}.</p>}
        {todays.length === 0 ? (
          <p className="tdash-muted text-sm py-1">{dash?.timetableStatus?.courses && !dash.timetableStatus.scheduled ? 'Your class times and rooms are not published yet.' : `No classes on ${DAYS[today]}.`}</p>
        ) : (
          <ul className="tdash-timeline">
            {todays.map((s, i) => (
              <li key={s._id} className={`tdash-timeline-item accent-${['teal', 'blue', 'amber', 'navy'][i % 4]}`}>
                <span className="tdash-time">{s.time}</span>
                <div className="min-w-0">
                  <p className="tdash-timeline-title">{courseLook(preferences, s.offeringId, s.course || s.title).name}</p>
                  {s.room && <span className="sdash-room"><DoorOpen className="w-3.5 h-3.5" aria-hidden="true" /> Room {s.room}</span>}
                  {s.teacher && <p className="tdash-muted text-xs mt-0.5">{s.teacher}</p>}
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
 * Student portal chrome, built like the admin portal: a collapsible sidebar with menu search, the enrolled courses,
 * and one link per job (each job is a hub page with tabs); a top bar with search, notifications and Feham AI.
 * The right column (calendar, today's classes) is shown on the dashboard only; other pages use the full width.
 * Inside a hub tab the hub draws all of this, so only the page content is rendered.
 */
export default function StudentDashLayout(props) {
  // Inside a hub tab, or a page already framed by the portal, the outer layout is drawn once only.
  const embedded = useEmbedded();
  const framed = useInPortal();
  if (embedded || framed) return <EmbeddedBody {...props} />;
  return <FullStudentDashLayout {...props} />;
}

function FullStudentDashLayout({ children, rightPanel = null, title, subtitle, kicker, actions }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const { preferences } = usePreferences();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useSidebarCollapsed('sdash');
  const [query, setQuery] = useState('');
  const [dash, setDash] = useState(null);

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    let alive = true;
    if (user?._id) studentDashboard(user._id).then((d) => { if (alive) setDash(d); }).catch(() => {});
    return () => { alive = false; };
  }, [user?._id]);

  // Every enrolled course is listed. Each course opens its own page (details, classes, attendance, syllabus, exams,
  // lectures & assignments).
  const courseItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (dash?.courses || [])
      .filter((c) => !q || `${c.code} ${c.title} ${courseLook(preferences, c.offeringId).name}`.toLowerCase().includes(q))
      .map((c) => ({
        to: c.offeringId ? `/student/courses/${c.offeringId}` : `/courses/${c.courseId}`,
        also: c.courseId ? [`/courses/${c.courseId}`] : [],
        key: c.offeringId || c.courseId,
        label: `${c.code ? `${c.code} · ` : ''}${courseLook(preferences, c.offeringId, c.title).name}`,
        icon: BookOpen,
        hint: c.courseId ? undefined : `${c.title} (teacher not assigned yet)`,
      }));
  }, [dash, query, preferences]);

  const sections = useMemo(() => [
    { items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
      { to: '/student/courses', label: 'My Courses', icon: Library, exact: true },
    ] },
    { title: 'Courses', icon: BookOpen, items: courseItems, emptyText: !dash ? 'Loading…' : query.trim() && dash.courses?.length ? `No course matches “${query.trim()}”` : 'No courses yet' },
    { items: hubsFor('Student').flatMap((h) => {
      const link = { to: h.path, label: h.label, icon: h.icon, also: hubPrefixes(h).slice(1) };
      // The Site Studio is a full-screen page of its own, so it is a link and not a hub tab.
      return h.path === '/student/ai-tools' ? [link, { to: '/studio', label: 'AI Site Studio', icon: Globe }] : [link];
    }) },
  ], [courseItems, dash, query]);

  const program = dash?.profile?.program ? ` · ${dash.profile.program.split(' · ')[0]}` : '';
  const showRight = !!rightPanel || pathname === '/dashboard';

  return (
    <div className={`tdash adash ${collapsed ? 'is-sidebar-collapsed' : ''}`.trim()}>
      {mobileOpen && <button type="button" className="tdash-backdrop" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <aside className={`tdash-sidebar ${mobileOpen ? 'is-open' : ''} ${collapsed ? 'is-collapsed' : ''}`.trim()}>
        <button type="button" className="tdash-sidebar-close lg:hidden" aria-label="Close menu" onClick={() => setMobileOpen(false)}>
          <X className="w-5 h-5" />
        </button>
        <PortalSidebar
          prefix="sdash"
          portal="Student"
          brandSub={`Student Portal${program}`}
          sections={sections}
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          setMobileOpen={setMobileOpen}
          defaultOpen="Courses"
          forceOpen={query.trim() ? ['Courses'] : []}
          aiCopy="Your study partner for questions, revision and practice quizzes."
        />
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
            <Link to="/student/settings" className="tdash-user adash-user" title={`${user?.email || ''} · open Settings`}>
              <span className="tdash-avatar" aria-hidden="true">{initials(user?.name)}</span>
              <span className="adash-user-meta">
                <span className="tdash-user-name">{user?.name || 'Student'}</span>
                <span className="adash-role">{dash?.profile?.section ? `${dash.profile.section}${dash.profile.semester ? ` · ${dash.profile.semester}` : ''}` : 'Student'}</span>
              </span>
            </Link>
            <Link to="/change-password" className="tdash-icon-btn" aria-label="Change password" title="Change password">
              <KeyRound className="w-4 h-4" />
            </Link>
            <button type="button" className="tdash-logout" onClick={logout}>
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <div className={`tdash-body ${showRight ? '' : 'afac-body'}`.trim()}>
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

          {showRight && (
            <aside className="tdash-right" aria-label="Schedule">
              {rightPanel || <StudentRightPanel dash={dash} />}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
