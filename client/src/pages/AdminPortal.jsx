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
