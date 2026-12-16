import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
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
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { can, adminTitle, ADMIN_PAGE_PERMS } from '../lib/permissions';
import { fetchAdminExtras } from '../lib/adminStore';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import { MiniCalendar } from './TeacherDashLayout';

const SIDEBAR_COLLAPSE_KEY = 'feham-adash-sidebar-collapsed';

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
    items: [
      { to: '/admin/faculties', label: 'Faculties', icon: Building2 },
      { to: '/admin/departments', label: 'Departments', icon: School },
      { to: '/admin/programs', label: 'Degree Programs', icon: GraduationCap },
      { to: '/admin/curriculum', label: 'Curriculum', icon: BookOpen },
    ],
  },
  {
    title: 'Timetable & Classes',
    items: [
      { to: '/admin/timetable', label: 'Timetable', icon: CalendarClock },
      { to: '/admin/classrooms', label: 'Classrooms', icon: DoorOpen },
      { to: '/admin/makeup', label: 'Makeup Classes', icon: CalendarPlus },
    ],
  },
  {
    title: 'Academic Management',
    items: [
      { to: '/admin/courses', label: 'Courses', icon: BookOpen },
      { to: '/admin/sessions', label: 'Sessions & Semesters', icon: Layers },
      { to: '/admin/sections', label: 'Class Sections', icon: Users },
      { to: '/admin/offerings', label: 'Course Offerings', icon: Link2 },
      { to: '/admin/allocation', label: 'Course Allocation', icon: UserCog },
      { to: '/admin/enrollment', label: 'Course Enrollment', icon: UserPlus },
    ],
  },
  {
    title: 'People Management',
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
    items: [
      { to: '/admin/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/admin/exams', label: 'Examinations', icon: FileText },
      { to: '/admin/fees', label: 'Fees & Finance', icon: Wallet },
    ],
  },
  {
    title: 'Offices',
    items: [
      { to: '/admin/admissions', label: 'Admissions', icon: FileSignature },
      { to: '/admin/library', label: 'Library', icon: Library },
      { to: '/admin/hr', label: 'Human Resources', icon: Briefcase },
      { to: '/admin/it', label: 'IT Office', icon: LifeBuoy },
    ],
  },
  {
    title: 'Communication',
    items: [
      { to: '/admin/announcements', label: 'Announcements', icon: Megaphone },
      { to: '/announcements', label: 'Notice Board', icon: Bell },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
      { to: '/admin/applications', label: 'Student Applications', icon: ClipboardList },
    ],
  },
  {
    title: 'System',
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

  const sidebar = (
    <>
      <div className="tdash-brand adash-brand-row">
        <BrandMark size="sm" variant="light" className="rounded-lg shrink-0" to="/dashboard" />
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

      <nav className="tdash-side-nav" aria-label="Admin">
        {visibleSections(user).map((section, si) => (
          <div key={section.title || `sec-${si}`} className="adash-nav-section">
            {section.title && <p className="adash-nav-label">{section.title}</p>}
            {section.items.map(({ to, label, icon: Icon, exact }) => (
              <Link
                key={to}
                to={to}
                className={`tdash-side-link ${isActive(to, exact) ? 'is-active' : ''}`}
                aria-current={isActive(to, exact) ? 'page' : undefined}
                title={label}
                onClick={() => setMobileOpen(false)}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="adash-side-label">{label}</span>
              </Link>
            ))}
          </div>
        ))}
      </nav>

      <div className="tdash-ai-card adash-ai-card">
        <button
          type="button"
          className="adash-ai-compact"
          aria-label="Open Feham AI"
          title="Open Feham AI"
          onClick={openAssistant}
        >
          <img src="/feham-ai-robot.jpg" alt="" className="tdash-ai-robot" width={56} height={56} />
        </button>
        <div className="adash-ai-copy-block">
          <p className="tdash-ai-title">Meet Feham AI</p>
          <p className="tdash-ai-copy">Govern AI tools, policies, and campus copilots from one place.</p>
          <button type="button" className="tdash-ai-btn" onClick={openAssistant}>
            Chat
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
