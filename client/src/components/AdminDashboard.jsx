import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  ClipboardList,
  GraduationCap,
  Megaphone,
  Plus,
  Users,
} from 'lucide-react';
import { fetchAdminStats } from '../lib/adminStore';
import { useAuth } from '../context/AuthContext';
import { adminTitle, ADMIN_PAGE_PERMS } from '../lib/permissions';
import AdminDashLayout from './AdminDashLayout';
import { ErrorState, LoadingState } from './ui';

const OPS = [
  ['/admin/faculties', 'Faculties'], ['/admin/departments', 'Departments'], ['/admin/programs', 'Degree programs'],
  ['/admin/courses', 'Catalog courses'], ['/admin/offerings', 'Course offerings'], ['/admin/allocation', 'Teacher allocation'],
  ['/admin/enrollment', 'Enrollment'], ['/admin/teachers', 'Teachers'], ['/admin/students', 'Students'],
  ['/admin/sessions', 'Sessions'], ['/admin/reports', 'Analytics'], ['/admin/exams', 'Examinations'],
  ['/admin/users', 'Users'], ['/admin/audit-logs', 'Audit logs'],
];

function formatCount(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('en-US');
}

export default function AdminDashboard() {
  const { user, can } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // University-wide numbers need the reports permission; other Sub Admins see their office card (Phase 7 adds widgets).
  const canSeeStats = can('admin.reports.view', 'dept.dashboard.view');
  const show = (to) => can(ADMIN_PAGE_PERMS[to]);

  function load() {
    if (!canSeeStats) { setLoading(false); return; }
    setLoading(true);
    setError('');
    fetchAdminStats()
      .then((d) => setStats(d.stats))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  const firstName = useMemo(() => {
    const n = user?.name || 'Admin';
    return n.split(/\s+/)[0] || n;
  }, [user]);

  const metrics = [
    {
      key: 'students',
      icon: Users,
      label: 'Total Students',
      value: formatCount(stats?.students ?? 0),
      hint: `${formatCount(stats?.newStudentsLast30d ?? stats?.newAdmissions ?? 0)} new in last 30 days`,
    },
    {
      key: 'faculty',
      icon: GraduationCap,
      label: 'Faculty & Staff',
      value: formatCount(stats?.teachers ?? 0),
      hint: `${formatCount(stats?.activeFaculty ?? 0)} active · ${formatCount(stats?.departments ?? 0)} departments`,
    },
    {
      key: 'courses',
      icon: BookOpen,
      label: 'Catalog Courses',
      value: formatCount(stats?.courses ?? 0),
      hint: `${formatCount(stats?.faculties ?? 0)} faculties · ${formatCount(stats?.enrollments ?? stats?.enrollmentSeats ?? 0)} enrollments`,
    },
    {
      key: 'leaves',
      icon: ClipboardList,
      label: 'Pending Leaves',
      value: formatCount(stats?.pendingLeaves ?? 0),
      hint: `${formatCount(stats?.offerings ?? 0)} offerings · ${formatCount(stats?.programs ?? 0)} programs`,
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
            Manage university operations, users, academics, and governance from one Feham workspace.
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
          {show('/admin/students') && (
            <Link to="/admin/students" className="tdash-btn-primary">
              <Plus className="w-4 h-4" /> Add Student
            </Link>
          )}
          {show('/admin/courses') && (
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

      {!canSeeStats ? (
        <section className="tdash-card" aria-label="Your office">
          <div className="tdash-card-head">
            <h2>{adminTitle(user)}</h2>
            <Users className="w-4 h-4 text-[#0d8f84]" />
          </div>
          <p className="tdash-muted text-sm">
            You are signed in with {(user?.effectivePermissions || []).length} permission(s) assigned by the Super Admin.
            Your modules are in the sidebar; office widgets arrive with the later phases.
          </p>
        </section>
      ) : loading && !stats ? (
        <LoadingState text="Loading university metrics…" />
      ) : (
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
