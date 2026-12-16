/** Self-service HR for teachers and staff: my record, leave balance, apply for leave. */
import { useCallback, useEffect, useState } from 'react';
import RoleLayout from '../../components/comm/RoleLayout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';
import { MyStaffAttendance } from '../../components/attendance/StaffAttendance';

export default function MyHrPage() {
  const [data, setData] = useState(null);
  const [f, setF] = useState({ type: 'Casual', from: '', to: '', reason: '' });
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => ums.myHr().then(setData).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function apply(e) {
    e.preventDefault();
    setBusy(true); setErr(''); setMsg('');
    try { await ums.applyMyLeave(f); setMsg('Leave request sent to HR.'); setF({ type: 'Casual', from: '', to: '', reason: '' }); load(); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  return (
    <RoleLayout title="My HR record" subtitle="Your staff details, leave and attendance.">
      <ErrorState message={err} />
      {msg && <p className="feham-card p-3 mb-4 text-sm text-emerald-800 bg-emerald-50">{msg}</p>}
      {!data ? <LoadingState /> : !data.staff ? <EmptyState title="No HR record is linked to your account">Ask the HR office to add your staff record with your login email.</EmptyState> : (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="tdash-card">
            <h3 className="font-semibold text-gray-800 mb-2">{data.staff.name} · {data.staff.staffId}</h3>
            <dl className="text-sm space-y-1">
              {[['Designation', data.staff.designation], ['Category', data.staff.category], ['Department', data.staff.departmentId?.name || data.staff.office], ['Employment', data.staff.employmentType], ['Joined', ums.day(data.staff.joiningDate)], ['Status', data.staff.status], ['Annual leave left', `${data.annualLeft} of ${data.staff.annualLeaveDays} days`]].map(([k, v]) => (
                <div key={k} className="flex gap-2"><dt className="text-gray-500 w-36">{k}</dt><dd>{v || '—'}</dd></div>
              ))}
            </dl>
          </div>
          <form onSubmit={apply} className="tdash-card space-y-2">
            <h3 className="font-semibold text-gray-800">Apply for leave</h3>
            <select className="feham-field" value={f.type} onChange={set('type')} aria-label="Leave type">{['Casual', 'Sick', 'Annual', 'Other'].map((c) => <option key={c}>{c}</option>)}</select>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-sm">From<input type="date" className="feham-field mt-1" required value={f.from} onChange={set('from')} /></label>
              <label className="text-sm">To<input type="date" className="feham-field mt-1" required min={f.from} value={f.to} onChange={set('to')} /></label>
            </div>
            <textarea className="feham-field" rows={3} required maxLength={1000} placeholder="Reason" value={f.reason} onChange={set('reason')} />
            <button type="submit" className="feham-btn" disabled={busy}>{busy ? 'Sending…' : 'Send to HR'}</button>
          </form>
          <div className="tdash-card lg:col-span-2">
            <h3 className="font-semibold text-gray-800 mb-2">My leave requests</h3>
            {data.leaves.length === 0 ? <p className="text-sm text-gray-500">None yet.</p> : (
              <ul className="divide-y text-sm">
                {data.leaves.map((l) => (
                  <li key={l._id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span>{l.type} · {ums.day(l.from)} – {ums.day(l.to)} ({l.days} d)<span className="block text-xs text-gray-500">{l.reason}{l.remarks ? ` — HR: ${l.remarks}` : ''}</span></span>
                    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full h-fit ${ums.LEAVE_STATUS_STYLE[l.status]}`}>{l.status}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      <MyStaffAttendance />
    </RoleLayout>
  );
}
