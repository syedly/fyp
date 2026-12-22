import { useCallback, useEffect, useState } from 'react';
import * as es from '../../lib/examScheduleStore';
import { friendlyError } from '../../lib/api';
import { DataTable, ErrorState, Field, FormActions, Modal } from '../admin/AcademicUI';

const STYLE = { Pending: 'bg-amber-100 text-amber-800', Approved: 'bg-emerald-100 text-emerald-800', Rejected: 'bg-red-100 text-red-700', Completed: 'bg-sky-100 text-sky-800', Cancelled: 'bg-gray-100 text-gray-700' };

/** Examination office: approve or reject improvement requests, then record the improvement exam result. */
export default function ImprovementsTab({ can, flash }) {
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('Pending');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [rec, setRec] = useState(null); // { row, marks, totalMarks }
  const manage = can('exam.improvement.manage');

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try { setItems((await es.listImprovements({ status, search })).items); } catch (e) { setErr(friendlyError(e)); } finally { setLoading(false); }
  }, [status, search]);
  useEffect(() => { load(); }, [load]);
  const act = async (fn, ok) => { try { await fn(); flash(ok); load(); } catch (e) { flash(friendlyError(e)); } };

  async function saveResult(e) {
    e.preventDefault();
    try { await es.recordImprovement(rec.row._id, { marks: Number(rec.marks), totalMarks: Number(rec.totalMarks) }); flash('Result recorded'); setRec(null); load(); } catch (e2) { flash(friendlyError(e2)); }
  }
  return (
    <>
      <div className="flex flex-wrap gap-2 mb-3">
        <select className="feham-field" style={{ maxWidth: 180 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All</option>{['Pending', 'Approved', 'Rejected', 'Completed', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}
        </select>
        <input className="feham-field" style={{ maxWidth: 240 }} placeholder="Roll no., e.g. BSCS-F27-1" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <ErrorState message={err} />
      <DataTable
        loading={loading}
        rows={items}
        empty={<p className="tdash-muted text-sm text-center py-8">No improvement requests {status ? `with status ${status}` : ''}.</p>}
        columns={[
          { key: 's', label: 'Student', render: (r) => (<><strong>{r.rollNumber || '—'}</strong><div className="tdash-muted text-xs">{r.studentId?.name}</div></>) },
          { key: 'c', label: 'Subject', render: (r) => (<>{r.courseCode} · {r.courseTitle}<div className="tdash-muted text-xs">Attempt {r.attemptNo} · {r.improvementSessionId?.name}</div></>) },
          { key: 'o', label: 'Original', render: (r) => `${r.original?.grade} (${r.original?.percentage}%) · ${r.original?.semesterName || ''}` },
          { key: 'st', label: 'Status', render: (r) => <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STYLE[r.status] || ''}`}>{r.status}</span> },
          { key: 'n', label: 'New result', render: (r) => (r.result?.grade ? `${r.result.grade} (${r.result.percentage}%) · ${r.finalStatus === 'Improved' ? 'Improved' : 'Not improved'}` : '—') },
          ...(manage ? [{ key: 'a', label: '', render: (r) => (
            <span className="flex gap-1.5">
              {r.status === 'Pending' && <button type="button" className="tdash-btn-ghost" onClick={() => act(() => es.approveImprovement(r._id), 'Approved — the student was notified')}>Approve</button>}
              {r.status === 'Pending' && <button type="button" className="tdash-btn-ghost" onClick={() => { const reason = window.prompt('Reason for rejecting'); if (reason) act(() => es.rejectImprovement(r._id, reason), 'Rejected'); }}>Reject</button>}
              {r.status === 'Approved' && <button type="button" className="afac-view" onClick={() => setRec({ row: r, marks: '', totalMarks: 100 })}>Record result</button>}
            </span>
          ) }] : []),
        ]}
      />
      {rec && (
        <Modal title={`Improvement result — ${rec.row.rollNumber} · ${rec.row.courseCode}`} onClose={() => setRec(null)}>
          <form onSubmit={saveResult}>
            <p className="tdash-muted text-xs mb-2">The grade is worked out from the university grading scale. The original result stays on the record; which attempt counts follows the improvement policy.</p>
            <Field label="Marks obtained" required><input className="feham-field" type="number" min="0" step="0.5" value={rec.marks} onChange={(e) => setRec({ ...rec, marks: e.target.value })} required /></Field>
            <Field label="Total marks" required><input className="feham-field" type="number" min="1" value={rec.totalMarks} onChange={(e) => setRec({ ...rec, totalMarks: e.target.value })} required /></Field>
            <FormActions onCancel={() => setRec(null)} saving={false} />
          </form>
        </Modal>
      )}
    </>
  );
}
