import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import AdminDashLayout from '../components/AdminDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';

function PageHead({ title, subtitle, actions }) {
  return (
    <div className="tdash-page-head">
      <div>
        <h1 className="tdash-page-title">{title}</h1>
        {subtitle && <p className="tdash-lead">{subtitle}</p>}
      </div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

function Shell({ children }) {
  return <AdminDashLayout>{children}</AdminDashLayout>;
}

function ComingModule({ title, subtitle, bullets }) {
  return (
    <Shell>
      <PageHead title={title} subtitle={subtitle} />
      <div className="tdash-card">
        <p className="tdash-muted text-sm mb-3">
          This admin module is wired into the portal navigation and ready for operational data.
        </p>
        {bullets?.length > 0 && (
          <ul className="list-disc pl-5 text-sm text-[#1e2f4d] space-y-1">
            {bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
        <Link to="/dashboard" className="tdash-btn-ghost mt-4 inline-flex">Back to dashboard</Link>
      </div>
    </Shell>
  );
}

export function AdminStudentsPage() {
  const { can } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJSON('/admin/students')
      .then((d) => setRows(d.students || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <Shell>
      <PageHead
        title="Students"
        subtitle="Learner accounts across Feham."
        actions={can('admin.users.create') ? <Link to="/admin/users?create=Student" className="tdash-btn-primary"><Plus className="w-4 h-4" /> Add Student</Link> : null}
      />
      {error && <ErrorState message={error} />}
      {loading ? <LoadingState text="Loading students…" /> : rows.length === 0 ? (
        <EmptyState title="No students yet">Student accounts appear here after registration.</EmptyState>
      ) : (
        <div className="tdash-card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Name</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Enrolled</th>
                <th className="px-4 py-3 font-semibold">Streak</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s._id} className="border-t border-gray-100">
                  <td className="px-4 py-3 font-medium">{s.name}</td>
                  <td className="px-4 py-3 text-gray-600">{s.email}</td>
                  <td className="px-4 py-3">{s.enrolledCourses?.length || 0}</td>
                  <td className="px-4 py-3">{s.streak || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}

export function AdminAdmissionsPage() {
  return (
    <ComingModule
      title="Admissions"
      subtitle="Review applicants and intake decisions."
      bullets={['Pending applications queue', 'Offer letters & enrolment', 'Document verification']}
    />
  );
}

export function AdminFacultiesPage() {
  return (
    <ComingModule
      title="Faculties & Departments"
      subtitle="Organise academic units across the university."
      bullets={['Faculty structure', 'Department heads', 'Programme ownership']}
    />
  );
}

export function AdminProgramsPage() {
  return (
    <ComingModule
      title="Degree Programs"
      subtitle="Define and maintain degree offerings."
      bullets={['BS / MS / PhD catalogues', 'Credit frameworks', 'Curriculum maps']}
    />
  );
}

export function AdminCoursesPage() {
  return (
    <ComingModule
      title="Courses & Registration"
      subtitle="Oversee course catalogue and registration windows."
      bullets={['Open / close registration', 'Section capacity', 'Teacher assignments']}
    />
  );
}

export function AdminSessionsPage() {
  return (
    <ComingModule
      title="Sessions & Semesters"
      subtitle="Academic calendar and term controls."
      bullets={['Fall / Spring / Summer terms', 'Add/drop deadlines', 'Council meeting schedule']}
    />
  );
}

export function AdminExamsPage() {
  return (
    <ComingModule
      title="Examinations & Results"
      subtitle="Exam boards, grading periods, and result publishing."
      bullets={['Exam schedules', 'Result gazette', 'Re-check requests']}
    />
  );
}

export function AdminAttendancePage() {
  return (
    <ComingModule
      title="Attendance"
      subtitle="Campus-wide attendance oversight."
      bullets={['Session compliance', 'Department summaries', 'Policy thresholds']}
    />
  );
}

export function AdminFeesPage() {
  return (
    <ComingModule
      title="Fee Management"
      subtitle="Tuition cycles, collection, and outstanding dues."
      bullets={['Collection rate', 'Installment plans', 'Deadline reminders']}
    />
  );
}

export function AdminAiPage() {
  return (
    <ComingModule
      title="AI Management"
      subtitle="Govern Feham AI usage, models, and campus copilots."
      bullets={['Model policy', 'Teacher / student assistant scopes', 'Usage monitoring']}
    />
  );
}

export function AdminAnnouncementsPage() {
  return (
    <ComingModule
      title="Announcements"
      subtitle="Broadcast campus notices to faculty and students."
      bullets={['Urgent alerts', 'Semester notices', 'Targeted audiences']}
    />
  );
}

export function AdminReportsPage() {
  return (
    <ComingModule
      title="Reports & Analytics"
      subtitle="Institutional KPIs and exportable reports."
      bullets={['Enrollment trends', 'Fee recovery', 'Academic performance']}
    />
  );
}

export function AdminSettingsPage() {
  return (
    <ComingModule
      title="Settings"
      subtitle="Admin portal preferences and institutional defaults."
      bullets={['Branding', 'Access policies', 'Notification defaults']}
    />
  );
}
