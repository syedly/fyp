/**
 * The attendance register of one regular class meeting (spec v2 Phase 10).
 * Teacher: mark Present / Late / Absent, save a draft or submit. Approved Leave and Super Admin rows are locked.
 * Office: read only; a Super Admin can override any row with a reason.
 */
import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Lock, ShieldAlert } from 'lucide-react';
import { LoadingState } from '../ui';
import { StatusTag } from '../timetable/WeekGrid';
import { friendlyError } from '../../lib/api';
import * as att from '../../lib/attendanceStore';
import UserAvatar from '../UserAvatar';

function OverrideForm({ row, onCancel, onSave }) {
  const [status, setStatus] = useState(row.status || 'Present');
  const [reason, setReason] = useState('');
  return (
    <form className="att-override" onSubmit={(e) => { e.preventDefault(); onSave(status, reason); }}>
      <select className="feham-field" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="New status">
        {['Present', 'Late', 'Absent', 'Approved Leave'].map((s) => <option key={s}>{s}</option>)}
      </select>
      <input className="feham-field" required minLength={3} maxLength={500} placeholder="Reason (kept in the activity log)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button type="submit" className="tdash-btn-primary text-xs">Override</button>
      <button type="button" className="tdash-btn-ghost text-xs" onClick={onCancel}>Cancel</button>
    </form>
  );
}

export default function RegisterSheet({ offeringId, date, onSaved }) {
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [overriding, setOverriding] = useState(null);
  const latest = att.useLatest();

  const load = useCallback(() => {
    setErr('');
    return latest(att.sheet(offeringId, date)).then((d) => {
      setData(d);
      setMarks(Object.fromEntries(d.rows.filter((r) => !r.locked).map((r) => [r.student._id, r.status || (r.checkedIn ? 'Present' : '')])));
    }).catch((e) => { setData(null); setErr(friendlyError(e)); });
  }, [offeringId, date, latest]);
  useEffect(() => { setMsg(''); load(); }, [load]);

  async function save(submit) {
    setBusy(true); setMsg(''); setErr('');
    try {
      const records = Object.entries(marks).filter(([, s]) => s).map(([studentId, status]) => ({ studentId, status }));
      const res = await att.saveSheet({ offeringId, date, records, submit });
      setMsg(`${res.register.status === 'Submitted' ? 'Register submitted' : 'Draft saved'} · ${Object.entries(res.counts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
      await load();
      onSaved?.();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  async function doOverride(row, status, reason) {
    setBusy(true); setErr('');
    try {
      const res = await att.override({ offeringId, date, studentId: row.student._id, status, reason });
      setMsg(`${row.student.name}: ${res.from || 'not marked'} → ${res.to}`);
      setOverriding(null);
      await load();
      onSaved?.();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  if (err && !data) return <p className="feham-alert feham-alert-error" role="alert">{err}</p>;
  if (!data) return <LoadingState />;
  const editable = data.rows.filter((r) => !r.locked);
  const unmarked = editable.filter((r) => !marks[r.student._id]).length;
  const live = { ...data.counts };
  if (data.canEdit) {
    ['Present', 'Late', 'Absent'].forEach((k) => { live[k] = data.rows.filter((r) => (r.locked ? r.status : marks[r.student._id]) === k).length; });
  }

  return (
    <div className="att-sheet">
      <div className="att-sheet-head">
        <div>
          <h3 className="font-semibold">{data.offering.label} <span className="tdash-muted text-xs">{data.offering.sections.join(' + ')}</span></h3>
          <p className="tdash-muted text-xs">{data.day} {data.date}{data.meeting ? ` · ${data.meeting.time} · room ${data.meeting.room}` : ''} · {data.enrolled} enrolled</p>
        </div>
        <span className={`tt-tag ${data.register?.status === 'Submitted' ? 'tt-green' : data.register ? 'tt-amber' : 'tt-gray'}`}>{data.register?.status || 'Not taken'}</span>
      </div>
      <p className="att-sheet-state tdash-muted text-xs">
        {data.register ? `${data.register.status === 'Submitted' ? 'Submitted' : 'Draft'}${data.register.takenBy ? ` by ${data.register.takenBy}` : ''}` : 'No register yet'}
        {data.blocked && data.blocked.code !== 'INVALID_STATE' ? ` · ${data.blocked.error}` : ''}
      </p>
      <div className="att-counts">
        {['Present', 'Late', 'Absent', 'Approved Leave'].map((k) => <span key={k} className={`att-count ${att.STATUS_STYLE[k]}`}><strong>{live[k] || 0}</strong> {k}</span>)}
      </div>
      {msg && <p className="feham-alert mb-2" role="status">{msg}</p>}
      {err && <p className="feham-alert feham-alert-error mb-2" role="alert">{err}</p>}
      {data.canEdit && editable.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setMarks(Object.fromEntries(editable.map((r) => [r.student._id, 'Present'])))}><CheckCheck className="w-4 h-4" /> Mark all present</button>
          {data.rows.some((r) => r.checkedIn) && <span className="tdash-muted text-xs self-center">Students who used today's check-in code are pre-marked Present.</span>}
        </div>
      )}
      <ul className="att-rows">
        {data.rows.map((r) => (
          <li key={r.student._id} className="att-row">
            <UserAvatar id={r.student._id} name={r.student.name} className="user-av is-medium" />
            <div className="att-who">
              <span className="font-medium">{r.student.name}</span>
              <span className="tdash-muted text-xs">{r.student.registrationNo || r.student.email}{r.checkedIn ? ' · checked in' : ''}</span>
            </div>
            <div className="att-mark">
              {r.locked ? (
                <span className="att-locked">
                  <StatusTag status={r.status} />
                  <span className="text-xs tdash-muted">
                    {r.locked === 'leave' ? <><Lock className="w-3 h-3 inline" /> {r.leave?.type}: {r.leave?.reason} ({r.leave?.from === r.leave?.to ? r.leave?.from : `${r.leave?.from} – ${r.leave?.to}`})</>
                      : <><ShieldAlert className="w-3 h-3 inline" /> Super Admin: {r.override?.reason}</>}
                  </span>
                </span>
              ) : data.canEdit ? (
                <span className="tt-chip-row" role="radiogroup" aria-label={`Attendance of ${r.student.name}`}>
                  {att.STUDENT_STATUSES.map((s) => (
                    <button key={s} type="button" role="radio" aria-checked={marks[r.student._id] === s} className={`tt-chip att-chip ${marks[r.student._id] === s ? `is-on ${att.STATUS_STYLE[s]}` : ''}`} onClick={() => setMarks({ ...marks, [r.student._id]: s })}>{s}</button>
                  ))}
                </span>
              ) : r.status ? <StatusTag status={r.status} /> : <span className="tdash-muted text-xs">Not marked</span>}
              {data.canOverride && overriding !== r.student._id && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setOverriding(r.student._id)}>Override</button>}
            </div>
            {overriding === r.student._id && <OverrideForm row={r} onCancel={() => setOverriding(null)} onSave={(s, reason) => doOverride(r, s, reason)} />}
          </li>
        ))}
        {data.rows.length === 0 && <li className="tdash-muted text-sm">No students are enrolled in this course.</li>}
      </ul>
      {data.canEdit && data.rows.length > 0 && (
        <div className="att-actions">
          {data.register?.status !== 'Submitted' && <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => save(false)}>Save draft</button>}
          <button type="button" className="tdash-btn-primary" disabled={busy || unmarked > 0} title={unmarked ? `${unmarked} student(s) not marked` : ''} onClick={() => save(true)}>
            {data.register?.status === 'Submitted' ? 'Update register' : 'Submit register'}
          </button>
          {unmarked > 0 && <span className="tdash-muted text-xs">{unmarked} not marked</span>}
        </div>
      )}
      {data.register?.overrides?.length > 0 && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold">Super Admin changes ({data.register.overrides.length})</summary>
          <ul className="mt-1 space-y-1">{data.register.overrides.map((o, i) => <li key={i}>{o.student}: {o.from || 'not marked'} → {o.to} · {o.reason} · {o.by} · {new Date(o.at).toLocaleString()}</li>)}</ul>
        </details>
      )}
      <p className="tdash-muted text-xs mt-2">{att.policyText(data.policy)}</p>
    </div>
  );
}
