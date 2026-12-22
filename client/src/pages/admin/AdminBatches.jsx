import { useCallback, useEffect, useState } from 'react';
import { AcademicShell, PageHead, Toast, useFlash, DataTable, Modal, Field, FormActions, ErrorState, StatusPill } from '../../components/admin/AcademicUI';
import * as api from '../../lib/academicStore';
import { useAuth } from '../../context/AuthContext';

/* Admission batches: a degree program + the term its students joined (BSCS-F27). Roll numbers count up inside a batch
   (BSCS-F27-1, -2 …) and never change when a student moves to the next semester. */
export default function AdminBatchesPage() {
  const { toast, flash } = useFlash();
  const { user, can } = useAuth();
  const isSuper = user?.role === 'Admin' && user?.adminType === 'SuperAdmin';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null); // { batch, items }
  const [fix, setFix] = useState(null); // { student, rollNumber, reason }

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems((await api.listBatches(search ? { search } : {})).items); } catch (err) { setError(err.message); } finally { setLoading(false); }
  }, [search]);
  useEffect(() => { load(); }, [load]);

  async function show(b) {
    try { setOpen(await api.batchStudents(b._id)); } catch (err) { flash(err.message); }
  }
  async function saveFix(e) {
    e.preventDefault();
    try {
      await api.correctRollNumber(fix.student._id, fix.rollNumber.trim(), fix.reason.trim());
      flash('Roll number corrected'); setFix(null);
      setOpen(await api.batchStudents(open.batch._id)); load();
    } catch (err) { flash(err.message); }
  }

  return (
    <AcademicShell>
      <PageHead title="Admission Batches" subtitle="A batch is a degree program plus the term its students were admitted in. Each student keeps their batch and roll number for life." />
      <Toast message={toast} />
      <div className="mb-3"><input className="feham-field" style={{ maxWidth: 260 }} placeholder="Search batch, e.g. BSCS-F27" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        empty={<p className="tdash-muted text-sm text-center py-8">No batches yet. A batch is created with the first student admitted to a program in a term.</p>}
        columns={[
          { key: 'batchCode', label: 'Batch', render: (r) => <strong>{r.batchCode}</strong> },
          { key: 'program', label: 'Program', render: (r) => `${r.programId?.code || ''} · ${r.programId?.name || ''}` },
          { key: 'term', label: 'Admission term', render: (r) => (<>{r.sessionId?.name || '—'} {r.sessionId?.status && <StatusPill status={r.sessionId.status} />}</>) },
          { key: 'fac', label: 'Faculty / Department', render: (r) => `${r.facultyId?.name || '—'} / ${r.departmentId?.name || '—'}` },
          { key: 'dur', label: 'Duration', render: (r) => `${r.durationYears} years · graduates ${r.expectedGraduationYear}` },
          { key: 'n', label: 'Students', render: (r) => r.studentCount },
          { key: 'range', label: 'Roll range', render: (r) => (r.rolls?.first ? `${r.rolls.first} … ${r.rolls.last}` : '—') },
          { key: 'a', label: '', render: (r) => <button type="button" className="afac-view" onClick={() => show(r)}>Students</button> },
        ]}
      />
      {open && (
        <Modal title={`${open.batch.batchCode} — ${open.items.length} student(s)`} onClose={() => setOpen(null)}>
          <DataTable
            rows={open.items}
            empty={<p className="tdash-muted text-sm">No students in this batch.</p>}
            columns={[
              { key: 'roll', label: 'Roll no.', render: (s) => <strong>{s.rollNumber}</strong> },
              { key: 'name', label: 'Student', render: (s) => (<>{s.name}<div className="tdash-muted text-xs">{s.email}</div></>) },
              { key: 'sem', label: 'Semester', render: (s) => s.currentSemester || '—' },
              { key: 'sec', label: 'Section', render: (s) => s.sectionId?.name || '—' },
              ...(isSuper && can('admin.batches.manage') ? [{ key: 'fix', label: '', render: (s) => <button type="button" className="tdash-btn-ghost" onClick={() => setFix({ student: s, rollNumber: s.rollNumber, reason: '' })}>Correct</button> }] : []),
            ]}
          />
        </Modal>
      )}
      {fix && (
        <Modal title={`Correct roll number — ${fix.student.name}`} onClose={() => setFix(null)}>
          <form onSubmit={saveFix}>
            <p className="tdash-muted text-xs mb-2">A roll number is permanent. Only correct a real mistake. The old number is kept in the ledger and can never be given to anyone else; the change is written to the audit log.</p>
            <Field label="New roll number (e.g. BSCS-F27-12)" required>
              <input className="feham-field" value={fix.rollNumber} onChange={(e) => setFix({ ...fix, rollNumber: e.target.value.toUpperCase() })} required />
            </Field>
            <Field label="Reason" required>
              <input className="feham-field" value={fix.reason} onChange={(e) => setFix({ ...fix, reason: e.target.value })} minLength={5} required />
            </Field>
            <FormActions onCancel={() => setFix(null)} saving={false} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}
