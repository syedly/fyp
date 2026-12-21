import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  Sparkles,
  Trophy,
  Users,
  BarChart3,
  Clock,
  Plane,
  X,
  CalendarPlus,
  ListChecks,
  Wand2,
  FileSpreadsheet,
  Combine,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import { fetchDashboardExtras, fetchTeacherProfile } from '../lib/teacherStore';
import useUniversityCalendar from './calendar/useUniversityCalendar';
import { eventsOn, fmtRange, fmtTime, toneOf, ymd } from '../lib/calendarStore';

function initials(name = '') {
  const parts = String(name).replace(/^Dr\.|^Engr\./i, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function TeacherAvatar({ name, photo }) {
  const [broken, setBroken] = useState(false);
  if (photo && !broken) {
    return (
      <span className="tdash-avatar has-photo" aria-hidden="true">
        <img src={photo} alt="" onError={() => setBroken(true)} />
      </span>
    );
  }
  return (
    <span className="tdash-avatar" aria-hidden="true">
      {initials(name)}
    </span>
  );
}

function openAssistant() {
  window.dispatchEvent(new CustomEvent('feham:open-assistant'));
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const ACCENTS = ['blue', 'teal', 'amber', 'navy'];

/**
 * Dashboard calendar (admin, teacher and student). Days with university events (exams, semester dates, holidays,
 * announcements …) get coloured dots; hovering, focusing or tapping a day shows the details. `markedDays` (the
 * dashboard's own marks for the current month, e.g. classes) keep their old highlight.
 */
export function MiniCalendar({ markedDays = [], viewMonth }) {
  const [cursor, setCursor] = useState(() => {
    const n = viewMonth || new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [active, setActive] = useState(null); // day number whose details are open
  const [pinned, setPinned] = useState(false); // opened by a tap/click: stays until closed
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const from = ymd(new Date(year, month, 1));
  const to = ymd(new Date(year, month + 1, 0));
  const { items: events } = useUniversityCalendar(from, to);
  const today = new Date();
  const first = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
  const marked = new Set(markedDays);
  const isCurrentMonth = month === today.getMonth() && year === today.getFullYear();
  const byDay = useMemo(() => {
    const map = new Map();
    for (let d = 1; d <= daysInMonth; d += 1) {
      const list = eventsOn(events, ymd(new Date(year, month, d)));
      if (list.length) map.set(d, list);
    }
    return map;
  }, [events, year, month, daysInMonth]);
  const monthCount = useMemo(() => new Set([...byDay.values()].flat().map((e) => e._id)).size, [byDay]);

  const go = (delta) => { setCursor(new Date(year, month + delta, 1)); setActive(null); setPinned(false); };
  const close = () => { setActive(null); setPinned(false); };

  return (
    <div className="tdash-card tdash-calendar" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <div className="tdash-card-head">
        <h3>Calendar</h3>
        <div className="tdash-cal-nav">
          <button type="button" className="tdash-icon-btn sm" aria-label="Previous month" onClick={() => go(-1)}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="tdash-muted text-xs font-bold">{MONTHS[month]} {year}</span>
          <button type="button" className="tdash-icon-btn sm" aria-label="Next month" onClick={() => go(1)}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <div className="tdash-cal-grid" role="grid" aria-label={`${MONTHS[month]} ${year}`}>
        {WEEKDAYS.map((w) => (
          <span key={w} className="tdash-cal-dow">{w}</span>
        ))}
        {cells.map((d, i) => {
          if (!d) return <span key={i} className="tdash-cal-day is-empty" />;
          const isToday = isCurrentMonth && d === today.getDate();
          const isMarked = isCurrentMonth && marked.has(d);
          const list = byDay.get(d) || [];
          const col = i % 7;
          const open = active === d && list.length > 0;
          const label = `${d} ${MONTHS[month]}${list.length ? `: ${list.map((e) => e.title).join(', ')}` : ''}`;
          return (
            <span
              key={i}
              className={`tdash-cal-day ${isToday ? 'is-today' : ''} ${isMarked ? 'is-marked' : ''} ${list.length ? 'has-events' : ''} ${open ? 'is-open' : ''}`}
              onMouseEnter={() => { if (!pinned && list.length) setActive(d); }}
              onMouseLeave={() => { if (!pinned) setActive(null); }}
            >
              {list.length ? (
                <button
                  type="button"
                  className="tdash-cal-daybtn"
                  aria-label={label}
                  aria-expanded={open}
                  onFocus={() => { if (!pinned) setActive(d); }}
                  onBlur={() => { if (!pinned) setActive(null); }}
                  onClick={() => { if (active === d && pinned) close(); else { setActive(d); setPinned(true); } }}
                >
                  {d}
                  <span className="tdash-cal-dots" aria-hidden="true">
                    {[...new Set(list.map((e) => toneOf(e.type)))].slice(0, 3).map((tone) => <i key={tone} className={`is-${tone}`} />)}
                  </span>
                </button>
              ) : d}
              {open && (
                <span className={`tdash-cal-tip ${col <= 1 ? 'is-left' : col >= 5 ? 'is-right' : ''} ${Math.floor(i / 7) >= 3 ? 'is-up' : ''}`} role="tooltip">
                  {pinned && <button type="button" className="tdash-cal-tip-x" aria-label="Close" onClick={(e) => { e.stopPropagation(); close(); }}>×</button>}
                  {list.slice(0, 4).map((e) => (
                    <span key={e._id} className="tdash-cal-tip-item">
                      <span className={`tdash-cal-tip-type is-${toneOf(e.type)}`}>{e.type}</span>
                      <strong>{e.title}</strong>
                      <span className="tdash-cal-tip-meta">{fmtRange(e)}{fmtTime(e) ? ` · ${fmtTime(e)}` : ''}{e.location ? ` · ${e.location}` : ''}</span>
                      {e.description && <span className="tdash-cal-tip-desc">{e.description}</span>}
                    </span>
                  ))}
                  {list.length > 4 && <span className="tdash-cal-tip-meta">+{list.length - 4} more on the calendar page</span>}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <div className="tdash-cal-foot">
        <span className="tdash-muted text-xs">{monthCount ? `${monthCount} event${monthCount === 1 ? '' : 's'} this month` : 'No events this month'}</span>
        <Link to="/calendar" className="tdash-cal-link">Open calendar</Link>
      </div>
    </div>
  );
}

function ReminderIcon({ tone }) {
  if (tone === 'amber') return <Clock3 className="w-3.5 h-3.5" />;
  if (tone === 'navy') return <CheckCircle2 className="w-3.5 h-3.5" />;
  return <CalendarDays className="w-3.5 h-3.5" />;
}

function markNow(items) {
  if (!items.length) return items;
  const nowMins = new Date().getHours() * 60 + new Date().getMinutes();
  let best = 0;
  items.forEach((row, i) => {
    const [h, m] = String(row.time).replace(/(AM|PM)/i, '').trim().split(':').map(Number);
    let mins = (h || 0) * 60 + (m || 0);
    if (/PM/i.test(row.time) && h !== 12) mins += 12 * 60;
    if (/AM/i.test(row.time) && h === 12) mins -= 12 * 60;
    if (mins <= nowMins) best = i;
  });
  return items.map((row, i) => ({ ...row, now: i === best }));
}

export default function TeacherDashLayout({
  children,
  courses = [],
  schedule: scheduleProp,
  reminders: remindersProp,
  rightPanel = null,
  headerActions = null,
  bodyClassName = '',
}) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [coursesOpen, setCoursesOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [faculty, setFaculty] = useState(null);
  const [extras, setExtras] = useState({
    timetable: [],
    leaves: [],
    todaySchedule: [],
    markedDays: [],
    pendingLeaves: 0,
    stats: {},
  });

  useEffect(() => setMobileOpen(false), [pathname]);

  useEffect(() => {
    let alive = true;
    fetchTeacherProfile()
      .then((d) => {
        if (alive) setFaculty(d.faculty || null);
      })
      .catch(() => {
        if (alive) setFaculty(null);
      });
    return () => { alive = false; };
  }, [user?._id]);

  useEffect(() => {
    let alive = true;
    function load() {
      fetchDashboardExtras()
        .then((d) => {
          if (!alive) return;
          setExtras({
            timetable: d.timetable || [],
            leaves: d.leaves || [],
            todaySchedule: d.todaySchedule || [],
            markedDays: d.markedDays || [],
            pendingLeaves: d.pendingLeaves || 0,
            stats: d.stats || {},
          });
        })
        .catch(() => {
          if (alive) {
            setExtras((prev) => prev);
          }
        });
    }
    load();
    const onStore = () => load();
    window.addEventListener('feham:teacher-store', onStore);
    window.addEventListener('storage', onStore);
    return () => {
      alive = false;
      window.removeEventListener('feham:teacher-store', onStore);
      window.removeEventListener('storage', onStore);
    };
  }, []);

  const filteredCourses = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((c) => String(c.title || '').toLowerCase().includes(q));
  }, [courses, query]);

  const schedule = useMemo(() => {
    if (scheduleProp?.length) return scheduleProp;
    const fromApi = (extras.todaySchedule || [])
      .slice()
      .sort((a, b) => String(a.time).localeCompare(String(b.time)))
      .map((r, i) => ({
        id: r._id || r.id || `${r.courseId}-${i}`,
        time: r.time,
        title: r.title,
        meta: r.room || 'Classroom',
        accent: ACCENTS[i % ACCENTS.length],
        now: false,
      }));
    if (fromApi.length) return markNow(fromApi);
    return courses.slice(0, 3).map((c, i) => ({
      id: c._id,
      time: ['08:30 AM', '09:30 AM', '11:15 AM'][i],
      title: c.title,
      meta: `${c.enrolledStudents?.length || 0} students`,
      accent: ACCENTS[i % ACCENTS.length],
      now: i === 1,
    }));
  }, [scheduleProp, extras.todaySchedule, courses]);

  const reminders = useMemo(() => {
    if (remindersProp?.length) return remindersProp;
    const list = [];
    if (extras.pendingLeaves > 0) {
      list.push({
        id: 'leave',
        tone: 'amber',
        title: 'Pending leave requests',
        detail: `${extras.pendingLeaves} waiting for your decision`,
      });
    }
    if (schedule[0]) {
      list.push({
        id: 'lec',
        tone: 'teal',
        title: 'Upcoming lecture',
        detail: `${schedule[0].title} · ${schedule[0].time}`,
      });
    }
    if (extras.stats?.live > 0) {
      list.push({
        id: 'live',
        tone: 'teal',
        title: 'Live quiz running',
        detail: `${extras.stats.live} quiz${extras.stats.live === 1 ? '' : 'zes'} live now`,
      });
    }
    list.push({
      id: 'eval',
      tone: 'navy',
      title: 'Pending evaluations',
      detail: 'Review quiz results and gradebook',
    });
    return list.slice(0, 4);
  }, [remindersProp, extras.pendingLeaves, extras.stats, schedule]);

  // Grouped like the admin sidebar; the course list sits under Dashboard.
  const navGroups = [
    { title: 'Teaching', items: [
      { to: '/teacher/classes', label: 'My Classes', icon: GraduationCap },
      { to: '/teacher/merged-classes', label: 'Combined Classes', icon: Combine },
      { to: '/teacher/lessons', label: 'Lesson Plans', icon: BookOpen },
      { to: '/teacher/syllabus', label: 'Course Syllabus', icon: ListChecks },
      { to: '/teacher/students', label: 'Students & Roster', icon: Users },
      { to: '/teacher/ai', label: 'AI Teaching Assistant', icon: Wand2 },
    ] },
    { title: 'Attendance & Schedule', items: [
      { to: '/teacher/attendance', label: 'Attendance', icon: ClipboardList },
      { to: '/teacher/timetable', label: 'Timetable', icon: Clock },
      { to: '/teacher/makeup', label: 'Makeup Class Requests', icon: CalendarPlus },
      { to: '/calendar', label: 'University Calendar', icon: CalendarDays },
      { to: '/teacher/leave', label: 'Leave Management', icon: Plane },
    ] },
    { title: 'Assessment & Grading', items: [
      { to: '/quiz/create', label: 'Quiz Builder (live & AI)', icon: Sparkles },
      { to: '/quizzes', label: 'My Quizzes', icon: FileText },
      { to: '/teacher/exams', label: 'Exams & Marks', icon: ClipboardList },
      { to: '/teacher/gradebook', label: 'Course Gradebooks', icon: BarChart3 },
      { to: '/teacher/class-reports', label: 'Class Reports', icon: FileSpreadsheet },
      { to: '/teacher/reports', label: 'Teaching Analytics', icon: Trophy },
    ] },
    { title: 'Communication', items: [
      { to: '/announcements', label: 'Announcements', icon: Bell },
      { to: '/messages', label: 'Messages', icon: MessageSquare },
      { to: '/library', label: 'Library', icon: BookOpen },
      { to: '/hr/me', label: 'My HR & Leave', icon: Users },
      { to: '/support', label: 'IT Support', icon: Settings },
    ] },
    { title: 'Account', items: [{ to: '/teacher/settings', label: 'Settings', icon: Settings }] },
  ];
  const navLink = ({ to, label, icon: Icon, exact }) => (
    <Link key={to} to={to} className={`tdash-side-link ${isActive(to, exact) ? 'is-active' : ''}`} aria-current={isActive(to, exact) ? 'page' : undefined}>
      <Icon className="w-4 h-4 shrink-0" />
      <span>{label}</span>
    </Link>
  );

  function isActive(to, exact) {
    if (exact) return pathname === to;
    if (to === '/quiz/create') return pathname.startsWith('/quiz/');
    return pathname === to || pathname.startsWith(`${to}/`);
  }

  const markedDays = extras.markedDays?.length
    ? extras.markedDays
    : schedule.length
      ? [new Date().getDate()]
      : [];

  const pendingBell = extras.pendingLeaves > 0 || extras.leaves.some((l) => l.status === 'pending');

  const sidebar = (
    <>
      <div className="tdash-brand">
        <BrandMark size="sm" variant="light" className="rounded-lg" to="/dashboard" />
        <div className="min-w-0">
          <p className="tdash-brand-name">FEHAM</p>
          <p className="tdash-brand-sub">Teacher Portal · Active module</p>
        </div>
      </div>

      <nav className="tdash-side-nav" aria-label="Teacher">
        {navLink({ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, exact: true })}

        <button type="button" className={`tdash-side-link tdash-side-toggle ${coursesOpen ? 'is-open' : ''}`} onClick={() => setCoursesOpen((v) => !v)} aria-expanded={coursesOpen}>
          <GraduationCap className="w-4 h-4 shrink-0" />
          <span className="flex-1 text-left">Your Courses</span>
          <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${coursesOpen ? 'rotate-180' : ''}`} />
        </button>
        {coursesOpen && (
          <div className="tdash-side-sub">
            {filteredCourses.length === 0 ? (
              <p className="tdash-side-empty">No courses yet</p>
            ) : (
              filteredCourses.map((c) => (
                <Link
                  key={c._id}
                  to={`/courses/${c._id}`}
                  className={`tdash-side-sublink ${pathname.startsWith(`/courses/${c._id}`) ? 'is-active' : ''}`}
                  title={c.title}
                  aria-current={pathname.startsWith(`/courses/${c._id}`) ? 'page' : undefined}
                >
                  {c.title}
                </Link>
              ))
            )}
          </div>
        )}

        {navGroups.map((g) => (
          <div key={g.title} className="adash-nav-section">
            <p className="adash-nav-label">{g.title}</p>
            {g.items.map(navLink)}
          </div>
        ))}
      </nav>

      <div className="tdash-ai-card">
        <img src="/feham-ai-bot.png" alt="" className="tdash-ai-robot" width={56} height={56} />
        <p className="tdash-ai-title">Meet Feham AI</p>
        <p className="tdash-ai-copy">Your teaching co-pilot for quizzes, plans, and questions.</p>
        <button type="button" className="tdash-ai-btn" onClick={openAssistant}>
          Chat with Feham AI
        </button>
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

          <form className="tdash-search" role="search" onSubmit={(e) => e.preventDefault()}>
            <Search className="w-4 h-4" aria-hidden="true" />
            <label className="sr-only" htmlFor="tdash-search">Search</label>
            <input id="tdash-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search students, courses…" />
            <kbd className="tdash-kbd" aria-hidden="true">⌘K</kbd>
          </form>

          <div className="tdash-top-actions">
            <NotificationBell alert={{ active: pendingBell, to: '/teacher/leave', label: 'You have leave requests waiting' }} />
            <button type="button" className="tdash-icon-btn" aria-label="Open Feham AI" onClick={openAssistant}>
              <MessageSquare className="w-4 h-4" />
            </button>
            <span className="tdash-user">
              <TeacherAvatar
                name={faculty?.displayName || user?.name}
                photo={faculty?.photo}
              />
              <span className="tdash-user-meta">
                <span className="tdash-user-name">{faculty?.displayName || user?.name || 'Teacher'}</span>
                {faculty?.facultyId && (
                  <span className="tdash-user-sub">{faculty.facultyId}{faculty.designation ? ` · ${faculty.designation}` : ''}</span>
                )}
              </span>
            </span>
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

          <aside className="tdash-right" aria-label={rightPanel ? 'Class insights' : 'Schedule'}>
            {rightPanel || (
              <>
                <MiniCalendar markedDays={markedDays} />

                <div className="tdash-card">
                  <div className="tdash-card-head">
                    <h3>Today&apos;s Schedule</h3>
                    <Link to="/teacher/timetable" className="tdash-muted text-xs font-bold hover:text-[#0d8f84]">
                      Edit
                    </Link>
                  </div>
                  {schedule.length === 0 ? (
                    <p className="tdash-muted text-sm py-2">
                      No classes today.{' '}
                      <Link to="/teacher/timetable" className="text-[#0d8f84] font-bold">
                        Add timetable
                      </Link>
                    </p>
                  ) : (
                    <ul className="tdash-timeline">
                      {schedule.map((item) => (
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
                  )}
                </div>

                <div className="tdash-card">
                  <div className="tdash-card-head">
                    <h3>Smart Reminders</h3>
                    <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
                  </div>
                  <ul className="tdash-reminders">
                    {reminders.map((r) => (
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
        </div>
      </div>
    </div>
  );
}

export function useTeacherCourses() {
  const { user, loading: authLoading } = useAuth();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authLoading) return undefined;
    if (!user) {
      setCourses([]);
      setLoading(false);
      return undefined;
    }
    let alive = true;
    setLoading(true);
    // /teacher/me syncs admin-assigned courses into Course docs, then returns them
    fetchTeacherProfile()
      .then((d) => {
        if (alive) setCourses(d.courses || []);
      })
      .catch((e) => {
        if (!alive) return;
        import('../lib/api').then(({ apiJSON }) => {
          apiJSON('/courses')
            .then((d) => { if (alive) setCourses(d.courses || []); })
            .catch((err) => { if (alive) setError(err.message || e.message); });
        });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user, authLoading]);

  return { courses, loading: authLoading || loading, error, setCourses };
}
