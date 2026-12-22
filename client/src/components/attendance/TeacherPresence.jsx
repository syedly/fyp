/**
 * Teacher presence (Admin → Attendance → Teacher presence): mark each active teacher for a day (Present / Late /
 * Half Day / Absent / On Leave, check-in and check-out), and the monthly report with CSV / Excel export.
 * Viewing needs admin.teacher_attendance.view; marking needs .manage (the server checks both).
 */
import { useCallback, useEffect, useState } from 'react';
import { DataTable } from '../admin/AcademicUI';
import { ErrorState } from '../ui';
import ExportButtons from '../ExportButtons';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as att from '../../lib/attendanceStore';
import * as tt from '../../lib/timetableStore';
import * as ta from '../../lib/teacherAssignmentStore';

const STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave'];

export default function TeacherPresence() {
  const { can } = useAuth();
  const canMark = can('admin.teacher_attendance.manage');
  const [mode, setMode] = useState('day');
  const [date, setDate] = useState(tt.isoToday());
  const [month, setMonth] = useState(att.thisMonth());
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [rows, setRows] = useState(null);
  const [report, setReport] = useState(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { ta.fetchOptions().then((o) => setDepartments(o.departments || [])).catch(() => {}); }, []);

  const load = useCallback(() => {
    setErr(''); setMsg('');
    if (mode === 'day') {
      setRows(null);
      return att.teacherRegister({ date, departmentId }).then((d) => setRows(d.rows.map((r) => ({ ...r, _id: r.teacher._id })))).catch((e) => setErr(friendlyError(e)));
    }
    setReport(null);
    return att.teacherAttendanceReport({ month, departmentId }).then(setReport).catch((e) => setErr(friendlyError(e)));
  }, [mode, date, month, departmentId]);
  useEffect(() => { load(); }, [load]);

  const edit = (id, patch) => setRows((rs) => rs.map((r) => (r._id === id ? { ...r, ...patch } : r)));
  const markAll = (status) => setRows((rs) => rs.map((r) => (r.status ? r : { ...r, status })));

  async function save() {
    setSaving(true); setErr(''); setMsg('');
    try {
      const records = rows.filter((r) => r.status).map((r) => ({
        teacherId: r._id, status: r.status, checkIn: r.checkIn || '', checkOut: r.checkOut || '', remarks: r.remarks || '',
      }));
      const res = await att.saveTeacherRegister({ date, records });
      setMsg(`Saved ${res.saved} teacher(s) for ${date}.`);
      load();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  const match = (t) => !q || `${t.name} ${t.email} ${t.employeeId}`.toLowerCase().includes(q.toLowerCase());
  const teacherCell = (t) => <span>{t.name}<span className="block text-xs text-gray-500">{[t.employeeId, t.departments.join(', ')].filter(Boolean).join(' · ')}</span></span>;
  const future = date > tt.isoToday();

  const dayColumns = [
    { key: 'teacher', label: 'Teacher', render: (r) => teacherCell(r.teacher) },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <select className="feham-field" value={r.status || ''} disabled={!canMark || future} onChange={(e) => edit(r._id, { status: e.target.value || null })} aria-label={`Status of ${r.teacher.name}`}>
          <option value="">Not marked</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      ),
    },
    { key: 'in', label: 'Check-in', render: (r) => <input type="time" className="feham-field" value={r.checkIn || ''} disabled={!canMark || future} onChange={(e) => edit(r._id, { checkIn: e.target.value })} aria-label="Check-in" /> },
    { key: 'out', label: 'Check-out', render: (r) => <input type="time" className="feham-field" value={r.checkOut || ''} disabled={!canMark || future} onChange={(e) => edit(r._id, { checkOut: e.target.value })} aria-label="Check-out" /> },
    { key: 'remarks', label: 'Remarks', render: (r) => <input className="feham-field" maxLength={300} value={r.remarks || ''} disabled={!canMark || future} onChange={(e) => edit(r._id, { remarks: e.target.value })} aria-label="Remarks" /> },
    { key: 'by', label: 'Marked by', render: (r) => r.markedBy || '—' },
  ];
  const reportColumns = [
    { key: 'teacher', label: 'Teacher', render: (r) => teacherCell(r.teacher) },
    { key: 'marked', label: 'Days marked' }, { key: 'present', label: 'Present' }, { key: 'late', label: 'Late' },
    { key: 'halfDay', label: 'Half day' }, { key: 'absent', label: 'Absent' }, { key: 'onLeave', label: 'On leave' },
    { key: 'percent', label: 'Attendance', render: (r) => att.pct(r.percent) },
  ];

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3 items-end">
        <div className="feham-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'day'} className="feham-tab" onClick={() => setMode('day')}>Daily register</button>
          <button type="button" role="tab" aria-selected={mode === 'month'} className="feham-tab" onClick={() => setMode('month')}>Monthly report</button>
        </div>
        {mode === 'day'
          ? <label className="text-xs font-semibold">Date<input type="date" className="feham-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          : <label className="text-xs font-semibold">Month<input type="month" className="feham-field" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>}
        <label className="text-xs font-semibold">Department
          <select className="feham-field" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">All departments</option>
            {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
          </select>
        </label>
        <input className="feham-field max-w-xs" placeholder="Filter teachers" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter teachers" />
        {mode === 'month' && <ExportButtons onExport={(type) => att.teacherAttendanceCsv({ month, departmentId }, type).catch((e) => setErr(friendlyError(e)))} />}
      </div>
      <ErrorState message={err} onRetry={load} />
      {msg && <p className="text-sm text-emerald-700 mb-2" role="status">{msg}</p>}
      {mode === 'day' ? (
        <>
          {future && <p className="text-sm text-amber-700 mb-2">This date is in the future: attendance can be marked on the day or afterwards.</p>}
          <DataTable columns={dayColumns} rows={(rows || []).filter((r) => match(r.teacher))} loading={!rows && !err} empty="No active teachers." />
          {canMark && rows?.length > 0 && !future && (
            <div className="flex flex-wrap justify-end gap-2 mt-3">
              <button type="button" className="tdash-btn-ghost" onClick={() => markAll('Present')}>Mark unmarked as Present</button>
              <button type="button" className="tdash-btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save register'}</button>
            </div>
          )}
        </>
      ) : (
        <DataTable columns={reportColumns} rows={(report?.items || []).filter((r) => match(r.teacher)).map((r) => ({ ...r, _id: r.teacher._id }))} loading={!report && !err} empty="No active teachers." />
      )}
    </div>
  );
}
