import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AcademicShell, DataTable, PageHead, StatusPill, Toolbar } from '../components/admin/AcademicUI';
import { EmptyState, ErrorState } from '../components/ui';

export function AdminStudentsPage() {
  const { can } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    apiJSON('/admin/students')
      .then((d) => setRows(d.students || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const q = search.trim().toLowerCase();
  const shown = q
    ? rows.filter((s) => [s.name, s.email, s.rollNumber, s.programId?.name, s.programId?.code].some((v) => String(v || '').toLowerCase().includes(q)))
    : rows;

  return (
    <AcademicShell>
      <PageHead
        title="Students"
        subtitle="Every student with the roll number, degree program and semester they are in."
        actions={can('admin.users.create') ? <Link to="/admin/users?create=Student" className="tdash-btn-primary"><Plus className="w-4 h-4" /> Add Student</Link> : null}
      />
      {error && <ErrorState message={error} />}
      {!loading && rows.length > 0 && (
        <Toolbar search={search} setSearch={setSearch} searchPlaceholder="Search name, roll number, email, program…" />
      )}
      <DataTable
        loading={loading}
        rows={shown}
        empty={<EmptyState title={rows.length ? 'No student matches' : 'No students yet'}>{rows.length ? 'Try a different search.' : 'Student accounts appear here after the admin creates them.'}</EmptyState>}
        columns={[
          { key: 'roll', label: 'Roll no.', render: (s) => <strong>{s.rollNumber || '—'}</strong> },
          { key: 'name', label: 'Student', render: (s) => (<div><strong>{s.name}</strong><span className="tdash-muted text-xs block">{s.email}</span></div>) },
          { key: 'program', label: 'Program', render: (s) => s.programId?.code || s.programId?.name || <span className="tdash-muted">—</span> },
          { key: 'sem', label: 'Semester', render: (s) => (s.currentSemester ? `Semester ${s.currentSemester}` : '—') },
          { key: 'courses', label: 'Courses', render: (s) => s.enrolledCourses?.length || 0 },
          { key: 'status', label: 'Status', render: (s) => <StatusPill status={s.status || 'Active'} /> },
        ]}
      />
    </AcademicShell>
  );
}
