import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Building2,
  ClipboardList,
  GraduationCap,
  Megaphone,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { fetchAdminStats } from '../lib/adminStore';
import { useAuth } from '../context/AuthContext';
import AdminDashLayout from './AdminDashLayout';
import { ErrorState, LoadingState } from './ui';

function formatCount(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('en-US');
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  function load() {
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
          <Link to="/admin/announcements" className="tdash-btn-ghost">
            <Megaphone className="w-4 h-4" /> Announcements
          </Link>
          <Link to="/admin/ai" className="tdash-btn-ghost">
            <Sparkles className="w-4 h-4" /> AI Settings
          </Link>
          <Link to="/admin/teachers/add" className="tdash-btn-primary">
            <Plus className="w-4 h-4" /> Add Teacher
          </Link>
          <Link to="/admin/students" className="tdash-btn-primary">
            <Plus className="w-4 h-4" /> Add Student
          </Link>
          <Link to="/admin/courses" className="tdash-btn-ghost">
            <Plus className="w-4 h-4" /> New Course
          </Link>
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
          <Link to="/admin/faculties" className="tdash-btn-primary tdash-btn-on-hero">
            Manage University →
          </Link>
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

      {loading && !stats ? (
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
          <Link to="/admin/faculties" className="adash-ops-item">Faculties</Link>
          <Link to="/admin/departments" className="adash-ops-item">Departments</Link>
          <Link to="/admin/programs" className="adash-ops-item">Degree programs</Link>
          <Link to="/admin/courses" className="adash-ops-item">Catalog courses</Link>
          <Link to="/admin/offerings" className="adash-ops-item">Course offerings</Link>
          <Link to="/admin/allocation" className="adash-ops-item">Teacher allocation</Link>
          <Link to="/admin/enrollment" className="adash-ops-item">Enrollment</Link>
          <Link to="/admin/teachers" className="adash-ops-item">Teachers</Link>
          <Link to="/admin/students" className="adash-ops-item">Students</Link>
          <Link to="/admin/sessions" className="adash-ops-item">Sessions</Link>
          <Link to="/admin/reports" className="adash-ops-item">Analytics</Link>
          <Link to="/admin/exams" className="adash-ops-item">Examinations</Link>
        </div>
      </section>
    </AdminDashLayout>
  );
}
