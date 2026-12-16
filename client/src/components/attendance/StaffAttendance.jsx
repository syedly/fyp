/**
 * HR: daily attendance register of all staff (category "Teaching" = teacher attendance) and the monthly report
 * (spec v2 Phase 10). "On Leave" comes from approved staff leave and is locked; a Super Admin may override it
 * with remarks.
 */
import { useCallback, useEffect, useState } from 'react';
import { Download, Lock } from 'lucide-react';
import { DataTable } from '../admin/AcademicUI';
import { ErrorState } from '../ui';
import { StatusTag } from '../timetable/WeekGrid';
import { friendlyError } from '../../lib/api';
import * as att from '../../lib/attendanceStore';
import * as tt from '../../lib/timetableStore';

const CATEGORIES = ['Teaching', 'Non-teaching', 'Administrative'];

export function StaffRegister({ canMark, flash }) {
  const [date, setDate] = useState(tt.isoToday());
  const [category, setCategory] = useState('');
  const [data, setData] = useState(null);
  const [edits, setEdits] = useState({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = att.useLatest();
  const load = useCallback(() => {
    setErr(''); setData(null); setEdits({});
    latest(att.staffRegister({ date, category })).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [date, category, latest]);
  useEffect(() => { load(); }, [load]);

  const value = (r, k) => (edits[r.staff._id]?.[k] ?? r[k] ?? '');
  const change = (r, k, v) => setEdits((e) => ({ ...e, [r.staff._id]: { ...e[r.staff._id], [k]: v } }));
  const editable = (r) => canMark && !data?.future && (!r.locked || data?.canOverride);

  async function save() {
    const records = Object.entries(edits).map(([staffId, e]) => {
      const r = data.rows.find((x) => x.staff._id === staffId);
      return { staffId, status: e.status ?? r.status, checkIn: e.checkIn ?? r.checkIn, checkOut: e.checkOut ?? r.checkOut, remarks: e.remarks ?? r.remarks };
    }).filter((r) => r.status);
    if (!records.length) return;
    setBusy(true); setErr('');
    try { const res = await att.saveStaffRegister({ date, records }); flash?.(`Saved ${res.saved} record(s)`); load(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }
  function allPresent() {
    const next = { ...edits };
    data.rows.filter((r) => !r.status && !r.locked).forEach((r) => { next[r.staff._id] = { ...next[r.staff._id], status: 'Present' }; });
    setEdits(next);
  }

  const columns = [
    { key: 'name', label: 'Employee', render: (r) => <span>{r.staff.name}<span className="block text-xs text-gray-500">{r.staff.staffId} · {r.staff.designation} · {r.staff.category}</span></span> },
    { key: 'status', label: 'Status', render: (r) => (r.locked && !data?.canOverride) || !editable(r) ? (
      <span>{value(r, 'status') ? <StatusTag status={value(r, 'status')} /> : <span className="text-xs text-gray-400">Not marked</span>}
        {r.leave && <span className="block text-xs text-gray-500"><Lock className="w-3 h-3 inline" /> {r.leave.type} leave: {r.leave.reason}</span>}</span>
    ) : (
      <span>
        <select className="feham-field" value={value(r, 'status')} onChange={(e) => change(r, 'status', e.target.value)} aria-label={`Status of ${r.staff.name}`}>
          <option value="">—</option>{[...att.STAFF_STATUSES, ...(data?.canOverride ? ['On Leave'] : [])].map((s) => <option key={s}>{s}</option>)}
        </select>
        {r.locked === 'override' ? <span className="block text-xs text-gray-500">Set by the Super Admin</span>
          : r.leave && <span className="block text-xs text-amber-700"><Lock className="w-3 h-3 inline" /> On approved {r.leave.type.toLowerCase()} leave — overriding needs remarks</span>}
      </span>
    ) },
    { key: 'in', label: 'In', render: (r) => (editable(r) ? <input type="time" className="feham-field" value={value(r, 'checkIn')} onChange={(e) => change(r, 'checkIn', e.target.value)} aria-label="Check-in" /> : r.checkIn || '—') },
    { key: 'out', label: 'Out', render: (r) => (editable(r) ? <input type="time" className="feham-field" value={value(r, 'checkOut')} onChange={(e) => change(r, 'checkOut', e.target.value)} aria-label="Check-out" /> : r.checkOut || '—') },
    { key: 'remarks', label: 'Remarks', render: (r) => (editable(r) ? <input className="feham-field" maxLength={300} value={value(r, 'remarks')} onChange={(e) => change(r, 'remarks', e.target.value)} aria-label="Remarks" /> : r.remarks || '—') },
  ];

  return (
    <>
      <div className="flex flex-wrap gap-2 items-end mb-3">
        <label className="text-xs font-semibold">Date<input type="date" className="feham-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <label className="text-xs font-semibold">Category<select className="feham-field" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All staff</option>{CATEGORIES.map((c) => <option key={c} value={c}>{c === 'Teaching' ? 'Teaching (teachers)' : c}</option>)}</select></label>
        {canMark && data && !data.future && <button type="button" className="tdash-btn-ghost" onClick={allPresent}>Mark unmarked present</button>}
        {canMark && data && !data.future && <button type="button" className="tdash-btn-primary" disabled={busy || !Object.keys(edits).length} onClick={save}>Save register</button>}
      </div>
      {data && (
        <p className="text-xs text-gray-500 mb-2">
          {data.future ? 'This date is in the future: only approved leave is shown. ' : ''}
          {Object.entries(data.counts).map(([k, v]) => `${k} ${v}`).join(' · ') || 'Nobody marked yet.'}
        </p>
      )}
      <ErrorState message={err} />
      <DataTable columns={columns} rows={data?.rows.map((r) => ({ ...r, _id: r.staff._id }))} loading={!data && !err} empty="No active staff records." />
    </>
  );
}

export function StaffMonthly() {
  const [month, setMonth] = useState(att.thisMonth());
  const [category, setCategory] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const latest = att.useLatest();
  useEffect(() => {
    setData(null); setErr('');
    latest(att.staffReport({ month, category })).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [month, category, latest]);
  const columns = [
    { key: 'name', label: 'Employee', render: (r) => <span>{r.staff.name}<span className="block text-xs text-gray-500">{r.staff.staffId} · {r.staff.category}</span></span> },
    { key: 'marked', label: 'Days marked' }, { key: 'present', label: 'Present' }, { key: 'late', label: 'Late' }, { key: 'halfDay', label: 'Half day' }, { key: 'absent', label: 'Absent' }, { key: 'onLeave', label: 'On leave' },
    { key: 'percent', label: 'Attendance', render: (r) => <span className="font-semibold">{att.pct(r.percent)}</span> },
  ];
  return (
    <>
      <div className="flex flex-wrap gap-2 items-end mb-3">
        <label className="text-xs font-semibold">Month<input type="month" className="feham-field" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></label>
        <label className="text-xs font-semibold">Category<select className="feham-field" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All staff</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <button type="button" className="tdash-btn-ghost" onClick={() => att.staffReportCsv({ month, category }).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> CSV</button>
      </div>
      <p className="text-xs text-gray-500 mb-2">Attendance % = (present + late + half of half days) ÷ (days marked − days on leave).</p>
      <ErrorState message={err} />
      <DataTable columns={columns} rows={data?.items.map((r) => ({ ...r, _id: r.staff._id }))} loading={!data && !err} />
    </>
  );
}

/** An employee's own month (teachers and staff with a linked HR record). */
export function MyStaffAttendance() {
  const [month, setMonth] = useState(att.thisMonth());
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const latest = att.useLatest();
  useEffect(() => { latest(att.myStaffAttendance(month)).then(setData).catch((e) => setErr(friendlyError(e))); }, [month, latest]);
  if (data && !data.staff) return null;
  return (
    <section className="feham-card p-4 mt-4">
      <div className="flex flex-wrap justify-between gap-2 items-end mb-2">
        <h2 className="font-semibold">My attendance</h2>
        <input type="month" className="feham-field max-w-[11rem]" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
      </div>
      <ErrorState message={err} />
      {data && (
        <>
          <p className="text-sm mb-2">{data.summary.marked ? `${att.pct(data.summary.percent)} · ${data.summary.present} present, ${data.summary.late} late, ${data.summary.halfDay} half day, ${data.summary.absent} absent, ${data.summary.onLeave} on leave` : 'No attendance marked this month.'}</p>
          <ul className="att-days">{data.days.map((d) => <li key={d.date} title={`${d.status}${d.checkIn ? ` · in ${d.checkIn}` : ''}${d.checkOut ? ` · out ${d.checkOut}` : ''}${d.remarks ? ` · ${d.remarks}` : ''}`} className={att.STATUS_STYLE[d.status]}><span>{d.date.slice(8)}</span></li>)}</ul>
        </>
      )}
    </section>
  );
}
