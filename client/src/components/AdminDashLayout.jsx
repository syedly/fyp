import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  School,
  Search,
  Settings,
  Sparkles,
  Trophy,
  Users,
  X,
  Layers,
  Combine,
  UserCog,
  Shield,
  Link2,
  UserPlus,
  ScrollText,
  BookUser,
  KeyRound,
  Wallet,
  Library,
  Briefcase,
  LifeBuoy,
  FileSignature,
  CalendarClock,
  DoorOpen,
  CalendarPlus,
  ChevronDown,
  Landmark,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { can, adminTitle, ADMIN_PAGE_PERMS } from '../lib/permissions';
import { fetchAdminExtras } from '../lib/adminStore';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import { MiniCalendar } from './TeacherDashLayout';

const SIDEBAR_COLLAPSE_KEY = 'feham-adash-sidebar-collapsed';
const SIDEBAR_GROUPS_KEY = 'feham-adash-sidebar-groups';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'A';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function readSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function readOpenGroups() {
  try {
    return JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_KEY) || 'null');
  } catch {
    return null;
  }
}

function openAssistant() {
  window.dispatchEvent(new CustomEvent('feham:open-assistant'));
}

function ReminderIcon({ tone }) {
  if (tone === 'amber') return <Clock3 className="w-3.5 h-3.5" />;
  if (tone === 'navy') return <CheckCircle2 className="w-3.5 h-3.5" />;
  return <CalendarDays className="w-3.5 h-3.5" />;
}

/** Grouped admin sidebar — 3 dashboards only; all management stays here. */
const NAV_SECTIONS = [
  {
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true },
    ],
  },
  {
    title: 'University Structure',
    icon: Landmark,
    items: [
      { to: '/admin/faculties', label: 'Faculties', icon: Building2 },
      { to: '/admin/departments', label: 'Departments', icon: School },
      { to: '/admin/programs', label: 'Degree Programs', icon: GraduationCap },
      { to: '/admin/curriculum', label: 'Curriculum', icon: BookOpen },
    ],
  },
  {
    title: 'Timetable & Classes',
    icon: CalendarDays,
    items: [
      { to: '/calendar', label: 'University Calendar', icon: CalendarDays },
      { to: '/admin/timetable', label: 'Timetable', icon: CalendarClock },
      { to: '/admin/classrooms', label: 'Classrooms', icon: DoorOpen },
      { to: '/admin/makeup', label: 'Makeup Classes', icon: CalendarPlus },
    ],
  },
  {
    title: 'Academic Management',
    icon: Layers,
    items: [
      { to: '/admin/courses', label: 'Courses', icon: BookOpen },
      { to: '/admin/sessions', label: 'Sessions & Semesters', icon: Layers },
      { to: '/admin/sections', label: 'Class Sections', icon: Users },
      { to: '/admin/offerings', label: 'Course Offerings', icon: Link2 },
      { to: '/admin/teacher-assignment', label: 'Teacher Course Assignment', icon: UserCog },
      { to: '/admin/merged-classes', label: 'Merged Classes', icon: Combine },
      { to: '/admin/allocation', label: 'Allocation History', icon: Link2 },
      { to: '/admin/enrollment', label: 'Course Enrollment', icon: UserPlus },
    ],
  },
  {
    title: 'People Management',
    icon: Users,
    items: [
      { to: '/admin/users', label: 'All Users', icon: Users },
      { to: '/admin/teachers', label: 'Teachers', icon: GraduationCap },
      { to: '/admin/students', label: 'Students', icon: Users },
      { to: '/admin/records', label: 'Student Records', icon: BookUser },
      { to: '/admin/roles', label: 'Roles & Permissions', icon: Shield },
    ],
  },
  {
    title: 'LMS Management',
    icon: GraduationCap,
    items: [
      { to: '/admin/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/admin/exams', label: 'Examinations', icon: FileText },
      { to: '/admin/fees', label: 'Fees & Finance', icon: Wallet },
    ],
  },
  {
    title: 'Offices',
    icon: Building2,
    items: [
      { to: '/admin/admissions', label: 'Admissions', icon: FileSignature },
      { to: '/admin/library', label: 'Library', icon: Library },
      { to: '/admin/hr', label: 'Human Resources', icon: Briefcase },
      { to: '/admin/it', label: 'IT Office', icon: LifeBuoy },
    ],
  },
  {
    title: 'Communication',
    icon: MessageSquare,
    items: [
      { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/announcements', label: 'Notice Board', icon: Bell },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
      { to: '/admin/applications', label: 'Student Applications', icon: ClipboardList },
    ],
  },
  {
    title: 'System',
    icon: Settings,
    items: [
      { to: '/admin/reports', label: 'Reports & Analytics', icon: Trophy },
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: ScrollText },
      { to: '/admin/settings', label: 'System Settings', icon: Settings },
      { to: '/admin/ai', label: 'AI Settings & Usage', icon: Sparkles },
    ],
  },
];

/** Only the sections and links this admin may open (same permission map as the route guards). */
function visibleSections(user) {
  return NAV_SECTIONS
    .map((s) => ({ ...s, items: s.items.filter((item) => can(user, ADMIN_PAGE_PERMS[item.to])) }))
    .filter((s) => s.items.length);
}

export default function AdminDashLayout({
  children,
  schedule: scheduleProp,
  reminders: remindersProp,
  markedDays: markedDaysProp,
  rightPanel = null,
  headerActions = null,
  bodyClassName = '',
}) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuQuery, setMenuQuery] = useState('');
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  const menuSearchRef = useRef(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  const [query, setQuery] = useState('');
  const [liveSchedule, setLiveSchedule] = useState([]);
  const [liveReminders, setLiveReminders] = useState([]);
  const [liveMarkedDays, setLiveMarkedDays] = useState([]);
  const [pendingLeaves, setPendingLeaves] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, collapsed ? '1' : '0');
    } catch {
      /* ignore quota / private mode */
    }
  }, [collapsed]);

  useEffect(() => {
    if (rightPanel) return undefined;
    let cancelled = false;
    fetchAdminExtras()
      .then((d) => {
        if (cancelled) return;
        setLiveSchedule(d.todaySchedule || []);
        setLiveReminders(d.reminders || []);
        setLiveMarkedDays(d.markedDays || []);
        setPendingLeaves(Number(d.pendingLeaves) || 0);
      })
      .catch(() => {
        if (cancelled) return;
        setLiveSchedule([]);
        setLiveReminders([]);
        setLiveMarkedDays([]);
        setPendingLeaves(0);
      });
    return () => { cancelled = true; };
  }, [rightPanel, pathname]);

  const schedule = scheduleProp ?? liveSchedule;
  const reminders = remindersProp ?? liveReminders;
  const calMarks = markedDaysProp ?? liveMarkedDays;

  function isActive(to, exact) {
    if (exact) return pathname === to;
    return pathname === to || pathname.startsWith(`${to}/`);
  }

  const sections = useMemo(() => visibleSections(user), [user]);
  const activeGroup = sections.find((s) => s.title && s.items.some((i) => isActive(i.to, i.exact)))?.title;
  // First visit: open the first group; the group of the current page is always open.
  const groupOpen = (title) => title === activeGroup || (openGroups ? !!openGroups[title] : title === sections.find((s) => s.title)?.title);
  function toggleGroup(title) {
    // Start from what is on screen now (first visit: the first group is open by default).
    const shown = Object.fromEntries(sections.filter((s) => s.title).map((s) => [s.title, groupOpen(s.title)]));
    const next = { ...shown, [title]: !groupOpen(title) };
    setOpenGroups(next);
    try { localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  // Menu search: matches link names and group names; every matching group is shown open.
  const q = menuQuery.trim().toLowerCase();
  const shownSections = q
    ? sections
      .map((s) => ({ ...s, items: (s.title || '').toLowerCase().includes(q) ? s.items : s.items.filter((i) => i.label.toLowerCase().includes(q)) }))
      .filter((s) => s.items.length)
    : sections;
  const firstMatch = q ? shownSections[0]?.items[0] : null;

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
          <p className="tdash-brand-sub">Admin Portal · {adminTitle(user)}</p>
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
        <label className="sr-only" htmlFor="adash-menu-search">Search menu</label>
        <input
          id="adash-menu-search"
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

      <nav className="tdash-side-nav adash-side-nav" aria-label="Admin">
        {shownSections.length === 0 && <p className="adash-menu-empty">No menu items match “{menuQuery}”.</p>}
        {shownSections.map((section, si) => {
          const open = !section.title || !!q || groupOpen(section.title);
          const GroupIcon = section.icon;
          const groupId = `adash-group-${si}`;
          return (
            <div key={section.title || `sec-${si}`} className={`adash-nav-section ${section.title ? 'is-group' : ''} ${open ? 'is-open' : ''}`}>
              {section.title && (
                <button
                  type="button"
                  className={`adash-nav-head ${section.title === activeGroup ? 'has-active' : ''}`}
                  aria-expanded={open}
                  aria-controls={groupId}
                  onClick={() => toggleGroup(section.title)}
                  disabled={!!q}
                >
                  {GroupIcon && <GroupIcon className="adash-nav-head-icon" aria-hidden="true" />}
                  <span className="adash-nav-label">{section.title}</span>
                  {!open && <span className="adash-nav-count" aria-label={`${section.items.length} pages`}>{section.items.length}</span>}
                  <ChevronDown className="adash-nav-chevron" aria-hidden="true" />
                </button>
              )}
              <div id={groupId} className="adash-nav-items">
                <div className="adash-nav-items-inner">
                  {section.items.map(({ to, label, icon: Icon, exact }) => (
                    <Link
                      key={to}
                      to={to}
                      className={`tdash-side-link ${isActive(to, exact) ? 'is-active' : ''}`}
                      aria-current={isActive(to, exact) ? 'page' : undefined}
                      title={label}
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
        <button
          type="button"
          className="adash-ai-compact"
          aria-label="Open Feham AI"
          title="Open Feham AI"
          onClick={openAssistant}
        >
          <img src="/feham-ai-bot.png" alt="" className="tdash-ai-robot" width={56} height={56} />
        </button>
        <div className="adash-ai-copy-block">
          <p className="tdash-ai-title adash-ai-title"><span className="feham-ai-mark" aria-hidden="true"><img src="/feham-ai-bot-face.png" alt="" width={24} height={24} /></span>Meet Feham AI</p>
          <p className="tdash-ai-copy">Govern AI tools, policies, and campus copilots from one place.</p>
          <button type="button" className="tdash-ai-btn adash-ai-btn" onClick={openAssistant}>
            <Sparkles className="w-4 h-4" aria-hidden="true" /> Chat
          </button>
        </div>
      </div>
    </>
  );

  return (
    <div className={`tdash adash ${collapsed ? 'is-sidebar-collapsed' : ''}`.trim()}>
      {mobileOpen && (
        <button type="button" className="tdash-backdrop" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
      )}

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

          <form className="tdash-search" role="search" onSubmit={(e) => e.preventDefault()}>
            <Search className="w-4 h-4" aria-hidden="true" />
            <label className="sr-only" htmlFor="adash-search">Search</label>
            <input
              id="adash-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search students, faculty, courses, fees…"
            />
            <kbd className="tdash-kbd" aria-hidden="true">⌘K</kbd>
          </form>

          <div className="tdash-top-actions">
            <NotificationBell
              alert={{ active: pendingLeaves > 0 && can(user, ADMIN_PAGE_PERMS['/admin/teachers']), to: '/admin/teachers', label: `${pendingLeaves} teacher leave request(s) pending` }}
            />
            <button type="button" className="tdash-icon-btn" aria-label="Open Feham AI" onClick={openAssistant}>
              <MessageSquare className="w-4 h-4" />
            </button>
            <span className="tdash-user adash-user">
              <span className="tdash-avatar" aria-hidden="true">{initials(user?.name)}</span>
              <span className="adash-user-meta">
                <span className="tdash-user-name">{user?.name || 'Admin'}</span>
                <span className="adash-role">{adminTitle(user)}</span>
              </span>
            </span>
            <Link to="/change-password" className="tdash-icon-btn" aria-label="Change password" title="Change password">
              <KeyRound className="w-4 h-4" />
            </Link>
            {headerActions}
            <button type="button" className="tdash-logout" onClick={logout}>
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <div className={`tdash-body ${bodyClassName}`.trim()}>
          <main className="tdash-main" data-enter>
            {children}
          </main>

          {rightPanel !== false && (
            <aside className="tdash-right" aria-label={rightPanel ? 'Admin insights' : 'Schedule'}>
              {rightPanel || (
                <>
                  <MiniCalendar markedDays={calMarks} />

                  <div className="tdash-card">
                    <div className="tdash-card-head">
                      <h3>Today&apos;s Schedule</h3>
                      <Link to="/admin/sessions" className="tdash-muted text-xs font-bold hover:text-[#0d8f84]">
                        View
                      </Link>
                    </div>
                    <ul className="tdash-timeline">
                      {schedule.length === 0 ? (
                        <li className="tdash-timeline-item accent-teal">
                          <span className="tdash-time">—</span>
                          <div>
                            <p className="tdash-timeline-title">No agenda items today</p>
                            <p className="tdash-muted text-xs">Add items via Sessions or agenda API</p>
                          </div>
                        </li>
                      ) : schedule.map((item) => (
                        <li key={item.id} className={`tdash-timeline-item accent-${item.accent}`}>
                          <span className="tdash-time">{item.time}</span>
                          <div>
                            <p className="tdash-timeline-title">
                              {item.title}
                              {item.now && <span className="tdash-now">NOW</span>}
                            </p>
                            <p className="tdash-muted text-xs">{item.meta}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="tdash-card">
                    <div className="tdash-card-head">
                      <h3>Smart Reminders</h3>
                      <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
                    </div>
                    <ul className="tdash-reminders">
                      {reminders.length === 0 ? (
                        <li>
                          <span className="tdash-rem-icon navy" aria-hidden="true">
                            <ReminderIcon tone="navy" />
                          </span>
                          <div>
                            <p className="font-semibold text-sm text-[#1e2f4d]">All clear</p>
                            <p className="tdash-muted text-xs">No pending admin actions right now</p>
                          </div>
                        </li>
                      ) : reminders.map((r) => (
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
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
