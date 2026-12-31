import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  CalendarDays,
  LayoutGrid,
  GraduationCap,
  Megaphone,
  Plus,
  Users,
} from 'lucide-react';
import { adminDashboard } from '../lib/dashboardStore';
import { CalendarList, StatList } from './dashboard/DashWidgets';
import { useAuth } from '../context/AuthContext';
import { adminTitle, ADMIN_PAGE_PERMS } from '../lib/permissions';
import AdminDashLayout from './AdminDashLayout';
import { ErrorState, LoadingState } from './ui';

const OPS = [
  ['/admin/structure', 'University structure'], ['/admin/sessions', 'Sessions & sections'], ['/admin/offerings', 'Course offerings'],
  ['/admin/enrollment', 'Enrollment'], ['/admin/timetable', 'Timetable & rooms'], ['/admin/teachers', 'Teachers'],
  ['/admin/students', 'Students'], ['/admin/admissions', 'Admissions'], ['/admin/attendance', 'Attendance'],
  ['/admin/exams', 'Examinations'], ['/admin/applications', 'Applications'], ['/admin/reports', 'Analytics'],
  ['/admin/users', 'Users & roles'], ['/admin/settings', 'System settings'], ['/admin/audit-logs', 'Audit logs'],
];

function formatCount(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('en-US');
}

/** What this dashboard covers for the signed-in account. */
function leadOf(user) {
  if (user?.adminType === 'FacultyDean') return 'Teachers, students, courses, classes and results of your faculty. Other faculties are not shown.';
  if (user?.adminType === 'DepartmentCoordinator') return 'Teachers, students, courses and classes of your department. Other departments are not shown.';
  if (user?.adminType === 'SubAdmin') return `The work of ${adminTitle(user)}: you see the modules the Super Admin gave to your account.`;
  return 'Manage university operations, users, academics, and governance from one Feham workspace.';
}

const plural = (n, one) => `${formatCount(n)} ${n === 1 ? one : `${one}s`}`;

export default function AdminDashboard() {
  const { user, can } = useAuth();
  const [dash, setDash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const show = (to) => can(ADMIN_PAGE_PERMS[to.split('?')[0]]);

  // University-wide figures come back only for the Super Admin and report viewers; every office gets its own widgets.
  function load() {
    setLoading(true);
    setError('');
    adminDashboard()
      .then(setDash)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }
  const stats = dash?.university;
  const canSeeStats = !!stats;

  useEffect(load, []);

  const firstName = useMemo(() => {
    const n = user?.name || 'Admin';
    return n.replace(/^((dr|prof|engr|mr|mrs|ms|miss|sir)\.?\s+)+/i, '').split(/\s+/)[0] || n;
  }, [user]);

  const metrics = [
    {
      key: 'students',
      icon: Users,
      label: 'Active Students',
      value: formatCount(stats?.students),
      hint: `${formatCount(stats?.newStudents)} new in last 30 days · ${formatCount(stats?.enrollments)} enrollments`,
    },
    {
      key: 'faculty',
      icon: GraduationCap,
      label: 'Teachers',
      value: formatCount(stats?.teachers),
      hint: plural(stats?.departments, 'department'),
    },
    {
      key: 'courses',
      icon: BookOpen,
      label: 'Catalog Courses',
      value: formatCount(stats?.catalog),
      hint: `${formatCount(stats?.offerings)} open offerings · ${plural(stats?.programs, 'program')}`,
    },
    {
      key: 'structure',
      icon: Building2,
      label: 'Faculties',
      value: formatCount(stats?.faculties),
      hint: stats?.activeSemester ? `Active semester: ${stats.activeSemester.name}` : 'No active semester',
    },
  ];

  return (
    <AdminDashLayout>
      <div className="tdash-page-head">
        <div>
          <h1 className="tdash-page-title">Admin Dashboard</h1>
          <p className="tdash-greeting">
            Salaam, {firstName} <span aria-hidden="true">👋</span>
          </p>
          <p className="tdash-lead">
            {leadOf(user)}
          </p>
        </div>
        <div className="tdash-page-actions adash-actions">
          {show('/admin/announcements') && (
            <Link to="/admin/announcements" className="tdash-btn-ghost">
              <Megaphone className="w-4 h-4" /> Announcements
            </Link>
          )}
          {show('/admin/teachers/add') && (
            <Link to="/admin/teachers/add" className="tdash-btn-primary">
              <Plus className="w-4 h-4" /> Add Teacher
            </Link>
          )}
          {show('/admin/users') && can('admin.users.create') && (
            <Link to="/admin/users?create=Student" className="tdash-btn-primary">
              <Plus className="w-4 h-4" /> Add Student
            </Link>
          )}
          {show('/admin/courses') && can('admin.courses.create') && (
            <Link to="/admin/courses" className="tdash-btn-ghost">
              <Plus className="w-4 h-4" /> New Course
            </Link>
          )}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}

      <section className="tdash-hero adash-hero">
        <div className="tdash-hero-copy">
          <p className="tdash-hero-kicker">FEHAM UNIVERSITY ADMIN</p>
          <h2 className="tdash-hero-title">Govern with clarity. Lead with precision.</h2>
          <p className="tdash-hero-text">
            Your faculties, admissions, semester schedules, and AI governance — unified in one command center.
          </p>
          {show('/admin/faculties') && (
            <Link to="/admin/faculties" className="tdash-btn-primary tdash-btn-on-hero">
              Manage University →
            </Link>
          )}
        </div>
        <div className="tdash-hero-art">
          <img
            src="/feham-admin-hero.jpg"
            alt="University administrator reviewing campus analytics"
            className="tdash-hero-img"
            width={420}
            height={280}
            decoding="async"
          />
        </div>
      </section>

      {loading && !dash ? (
        <LoadingState text="Loading your dashboard…" />
      ) : dash && (
        <>
          {canSeeStats && (
            <section className="tdash-metrics adash-metrics" aria-label="University overview">
              {metrics.map((m) => {
                const Icon = m.icon;
                return (
                  <article key={m.key} className="tdash-metric adash-metric">
                    <div className="adash-metric-top">
                      <div className="tclasses-metric-icon">
                        <Icon className="w-4 h-4" />
                      </div>
                    </div>
                    <p className="tdash-metric-label">{m.label}</p>
                    <p className="tdash-metric-value">{m.value}</p>
                    <p className="tdash-muted text-xs mt-1">{m.hint}</p>
                  </article>
                );
              })}
            </section>
          )}

          {!canSeeStats && dash.widgets.length === 0 && (
            <section className="tdash-card" aria-label="Your office">
              <div className="tdash-card-head">
                <h2>{adminTitle(user)}</h2>
                <Users className="w-4 h-4 text-[#0d8f84]" />
              </div>
              <p className="tdash-muted text-sm">
                You are signed in with {(user?.effectivePermissions || []).length} permission(s) assigned by the Super Admin.
                Your modules are in the sidebar.
              </p>
            </section>
          )}

          {dash.widgets.length > 0 && (
            <section className="adash-widgets mt-4" aria-label="Office overview">
              <div className="adash-widget-grid">
                {dash.widgets.map((w) => (
                  <article key={w.key} className="tdash-card">
                    <div className="tdash-card-head">
                      <h2>{w.title}</h2>
                      {show(w.link) ? <Link to={w.link} className="text-sm text-[#0d8f84] font-semibold hover:underline whitespace-nowrap shrink-0">Open →</Link> : <LayoutGrid className="w-4 h-4 text-[#0d8f84]" />}
                    </div>
                    <StatList items={w.items} />
                  </article>
                ))}
              </div>
            </section>
          )}

          <div className="grid gap-3 mt-4 lg:grid-cols-3">
            {canSeeStats && (
              <section className="tdash-card lg:col-span-2" aria-label="Students by department">
                <div className="tdash-card-head">
                  <h2>Students by department</h2>
                  <Building2 className="w-4 h-4 text-[#0d8f84]" />
                </div>
                {stats.byDepartment.length === 0 ? <p className="tdash-muted text-sm">No departments yet.</p> : (
                  <ul className="space-y-2 text-sm">
                    {stats.byDepartment.map((d) => {
                      const top = Math.max(1, stats.byDepartment[0].students);
                      return (
                        <li key={d.code || d.name}>
                          <div className="flex justify-between gap-2"><span className="truncate">{d.name}{d.code && <span className="tdash-muted"> · {d.code}</span>}</span><span className="font-semibold">{formatCount(d.students)}</span></div>
                          <div className="h-1.5 bg-gray-100 rounded mt-1" aria-hidden="true"><div className="h-1.5 rounded bg-[#0d8f84]" style={{ width: `${Math.round((d.students / top) * 100)}%` }} /></div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
            <section className="tdash-card" aria-label="Academic calendar">
              <div className="tdash-card-head">
                <h2>Academic calendar</h2>
                <CalendarDays className="w-4 h-4 text-[#0d8f84]" />
              </div>
              <CalendarList events={dash.calendar} />
            </section>
          </div>
        </>
      )}

      <section className="adash-ops tdash-card mt-4">
        <div className="tdash-card-head">
          <h2>Operations shortcuts</h2>
          <Building2 className="w-4 h-4 text-[#0d8f84]" />
        </div>
        <div className="adash-ops-grid">
          {OPS.filter(([to]) => show(to)).map(([to, label]) => (
            <Link key={to} to={to} className="adash-ops-item">{label}</Link>
          ))}
        </div>
      </section>
    </AdminDashLayout>
  );
}
