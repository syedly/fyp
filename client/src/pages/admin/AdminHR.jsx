/** HR office: staff records and staff leave. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download } from 'lucide-react';
import { AcademicShell, DataTable, Field, FormActions, FormGrid, Modal, PageHead, PrimaryAdd, Toast, useFlash } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';
import { StaffMonthly, StaffRegister } from '../../components/attendance/StaffAttendance';

const CATEGORIES = ['Teaching', 'Non-teaching', 'Administrative'];
const STATUSES = ['Active', 'On Leave', 'Resigned', 'Retired'];

function StaffForm({ item, departments, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ name: '', email: '', phone: '', cnic: '', designation: '', category: 'Non-teaching', departmentId: '', office: '', employmentType: 'Permanent', joiningDate: '', basicPay: '', annualLeaveDays: 20, status: 'Active', notes: '',
    ...(item ? { ...item, departmentId: item.departmentId?._id || '', joiningDate: item.joiningDate?.slice(0, 10) || '', basicPay: item.basicPay ?? '' } : {}) }));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    const b = { name: f.name, email: f.email, phone: f.phone, cnic: f.cnic, designation: f.designation, category: f.category, departmentId: f.departmentId || null, office: f.office, employmentType: f.employmentType, joiningDate: f.joiningDate || null, annualLeaveDays: Number(f.annualLeaveDays), status: f.status, notes: f.notes };
    if (f.basicPay !== '') b.basicPay = Number(f.basicPay);
    if (!b.departmentId) delete b.departmentId;
    if (!b.joiningDate) delete b.joiningDate;
    try { if (item) await ums.updateStaff(item._id, b); else await ums.createStaff(b); onSaved(item ? 'Record updated' : 'Staff member added'); } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title={item ? `Edit ${item.staffId}` : 'Add staff member'} subtitle="If the email matches a teacher or admin account, the record is linked so they can see it and apply for leave." onClose={onClose} wide>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Name" required><input className="feham-field" required value={f.name} onChange={set('name')} /></Field>
          <Field label="Designation" required><input className="feham-field" required value={f.designation} onChange={set('designation')} /></Field>
          <Field label="Email"><input type="email" className="feham-field" value={f.email} onChange={set('email')} /></Field>
          <Field label="Phone"><input className="feham-field" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Category"><select className="feham-field" value={f.category} onChange={set('category')}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Department"><select className="feham-field" value={f.departmentId} onChange={set('departmentId')}><option value="">—</option>{departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}</select></Field>
          <Field label="Office / section"><input className="feham-field" value={f.office} onChange={set('office')} /></Field>
          <Field label="Employment"><select className="feham-field" value={f.employmentType} onChange={set('employmentType')}>{['Permanent', 'Contract', 'Visiting'].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Joining date"><input type="date" className="feham-field" value={f.joiningDate} onChange={set('joiningDate')} /></Field>
          <Field label="Basic pay (Rs)"><input type="number" min="0" className="feham-field" value={f.basicPay} onChange={set('basicPay')} /></Field>
          <Field label="Annual leave days"><input type="number" min="0" max="365" className="feham-field" value={f.annualLeaveDays} onChange={set('annualLeaveDays')} /></Field>
          <Field label="Status"><select className="feham-field" value={f.status} onChange={set('status')}>{STATUSES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="CNIC"><input className="feham-field" value={f.cnic} onChange={set('cnic')} /></Field>
          <Field label="Notes" className="sm:col-span-2"><textarea className="feham-field" rows={2} value={f.notes} onChange={set('notes')} /></Field>
        </FormGrid>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

function LeaveForm({ staffList, onClose, onSaved }) {
  const [f, setF] = useState({ staffId: '', type: 'Casual', from: '', to: '', reason: '' });
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try { await ums.fileStaffLeave(f); onSaved('Leave recorded'); } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title="Record a leave request" onClose={onClose}>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Staff member" required className="sm:col-span-2"><select className="feham-field" required value={f.staffId} onChange={set('staffId')}><option value="">Choose…</option>{staffList.map((s) => <option key={s._id} value={s._id}>{s.name} · {s.staffId}</option>)}</select></Field>
          <Field label="Type"><select className="feham-field" value={f.type} onChange={set('type')}>{['Casual', 'Sick', 'Annual', 'Other'].map((c) => <option key={c}>{c}</option>)}</select></Field>
          <div />
          <Field label="From" required><input type="date" className="feham-field" required value={f.from} onChange={set('from')} /></Field>
          <Field label="To" required><input type="date" className="feham-field" required min={f.from} value={f.to} onChange={set('to')} /></Field>
          <Field label="Reason" required className="sm:col-span-2"><textarea className="feham-field" rows={2} required value={f.reason} onChange={set('reason')} /></Field>
        </FormGrid>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

export default function AdminHRPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'staff';
  const [data, setData] = useState(null);
  const [leaves, setLeaves] = useState(null);
  const [departments, setDepartments] = useState([]);
  const [filters, setFilters] = useState({ q: '', category: '', status: '' });
  const [leaveStatus, setLeaveStatus] = useState('Pending');
  const [editing, setEditing] = useState(null);
  const [addingLeave, setAddingLeave] = useState(false);
  const [err, setErr] = useState('');
  const { toast, flash } = useFlash();
  const manage = can('hr.staff.manage');
  const review = can('hr.leave.review');
  const markAttendance = can('hr.attendance.manage');
  const load = useCallback(() => ums.staff(filters).then(setData).catch((e) => setErr(friendlyError(e))), [filters]);
  const loadLeaves = useCallback(() => ums.staffLeaves({ status: leaveStatus }).then(setLeaves).catch((e) => setErr(friendlyError(e))), [leaveStatus]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  useEffect(() => { if (tab === 'leave') loadLeaves(); }, [tab, loadLeaves]);
  useEffect(() => { ums.hrDepartments().then((d) => setDepartments(d.items || [])).catch(() => {}); }, []);

  async function decide(l, status) {
    const remarks = status === 'Rejected' ? window.prompt('Reason for rejecting this leave') : '';
    if (status === 'Rejected' && !remarks) return;
    try { await ums.decideStaffLeave(l._id, { status, remarks }); flash(`Leave ${status.toLowerCase()}`); loadLeaves(); } catch (e) { setErr(friendlyError(e)); }
  }

  const staffCols = [
    { key: 'staffId', label: 'ID' },
    { key: 'name', label: 'Name', render: (s) => <span>{s.name}<span className="block text-xs text-gray-500">{s.email}{s.userId ? ' · has login' : ''}</span></span> },
    { key: 'designation', label: 'Designation' },
    { key: 'category', label: 'Category' },
    { key: 'department', label: 'Department / office', render: (s) => s.departmentId?.name || s.office || '—' },
    { key: 'joiningDate', label: 'Joined', render: (s) => ums.day(s.joiningDate) },
    { key: 'status', label: 'Status' },
    { key: 'edit', label: '', render: (s) => manage && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setEditing(s)}>Edit</button> },
  ];
  const leaveCols = [
    { key: 'staff', label: 'Staff', render: (l) => <span>{l.staffId?.name}<span className="block text-xs text-gray-500">{l.staffId?.staffId} · {l.staffId?.designation}</span></span> },
    { key: 'type', label: 'Type' },
    { key: 'dates', label: 'Dates', render: (l) => `${ums.day(l.from)} – ${ums.day(l.to)} (${l.days} d)` },
    { key: 'reason', label: 'Reason' },
    { key: 'status', label: 'Status', render: (l) => <span><span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${ums.LEAVE_STATUS_STYLE[l.status]}`}>{l.status}</span>{l.remarks && <span className="block text-xs text-gray-500">{l.remarks}</span>}</span> },
    { key: 'act', label: '', render: (l) => review && l.status === 'Pending' && (
      <span className="flex gap-1"><button type="button" className="tdash-btn-ghost text-xs" onClick={() => decide(l, 'Approved')}>Approve</button><button type="button" className="tdash-btn-ghost text-xs text-red-700" onClick={() => decide(l, 'Rejected')}>Reject</button></span>
    ) },
  ];

  return (
    <AcademicShell>
      <PageHead title="Human Resources" subtitle="Staff records, staff leave and staff attendance (teaching staff = teacher attendance)."
        actions={<>
          <button type="button" className="tdash-btn-ghost" onClick={() => ums.exportStaff().catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> CSV</button>
          {tab === 'staff' && manage && <PrimaryAdd label="Add staff" onClick={() => setEditing('new')} />}
          {tab === 'leave' && review && <PrimaryAdd label="Record leave" onClick={() => setAddingLeave(true)} />}
        </>} />
      <Toast message={toast} />
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {[['Staff', data.items.length], ...CATEGORIES.map((c) => [c, data.byCategory?.[c] || 0])].map(([k, v]) => <div key={k} className="tdash-card"><p className="text-xs text-gray-500">{k}</p><p className="text-2xl font-bold">{v}</p></div>)}
        </div>
      )}
      <div className="feham-tabs mb-4" role="tablist">
        {[['staff', 'Staff records'], ['leave', 'Leave'], ['attendance', 'Attendance register'], ['monthly', 'Monthly attendance']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setParams(k === 'staff' ? {} : { tab: k })}>{l}</button>)}
      </div>
      <ErrorState message={err} />
      {tab === 'attendance' ? <StaffRegister canMark={markAttendance} flash={flash} /> : tab === 'monthly' ? <StaffMonthly /> : tab === 'staff' ? (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            <input className="feham-field max-w-xs" placeholder="Search name, email, ID, designation" value={filters.q} onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))} />
            <select className="feham-field max-w-[12rem]" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} aria-label="Category"><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
            <select className="feham-field max-w-[12rem]" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))} aria-label="Status"><option value="">All statuses</option>{STATUSES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
          <DataTable columns={staffCols} rows={data?.items} loading={!data && !err} />
        </>
      ) : (
        <>
          <select className="feham-field max-w-[12rem] mb-3" value={leaveStatus} onChange={(e) => setLeaveStatus(e.target.value)} aria-label="Leave status"><option value="">All</option><option>Pending</option><option>Approved</option><option>Rejected</option></select>
          <DataTable columns={leaveCols} rows={leaves?.items} loading={!leaves && !err} />
        </>
      )}
      {editing && <StaffForm item={editing === 'new' ? null : editing} departments={departments} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); flash(m); load(); }} />}
      {addingLeave && <LeaveForm staffList={data?.items || []} onClose={() => setAddingLeave(false)} onSaved={(m) => { setAddingLeave(false); flash(m); loadLeaves(); }} />}
    </AcademicShell>
  );
}
