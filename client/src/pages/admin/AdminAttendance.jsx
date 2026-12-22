/**
 * Attendance across the university (spec v2 Phase 10): daily registers, subject-wise, monthly and semester
 * percentages, teachers' register submission, and students below the threshold. A Department Coordinator sees
 * their department only (enforced by the server). A Super Admin can open a register and override a row.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AcademicShell, DataTable, Modal, PageHead } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { MakeupBadge } from '../../components/timetable/WeekGrid';
import RegisterSheet from '../../components/attendance/RegisterSheet';
import { friendlyError } from '../../lib/api';
import * as att from '../../lib/attendanceStore';
import * as tt from '../../lib/timetableStore';
import * as ums from '../../lib/umsStore';
import ExportButtons from '../../components/ExportButtons';
import TeacherPresence from '../../components/attendance/TeacherPresence';
import { useAuth } from '../../context/AuthContext';

const TABS = [['daily', 'Daily'], ['subject', 'Subject-wise'], ['monthly', 'Monthly'], ['semester', 'Semester'], ['teachers', 'Teacher registers'], ['shortage', 'Short attendance'], ['presence', 'Teacher presence']];
const PRESENCE_PERMS = ['admin.teacher_attendance.view', 'admin.teacher_attendance.manage'];
const Counts = ({ c }) => (
  <span className="att-mini">{['Present', 'Late', 'Absent', 'Approved Leave'].map((k) => <span key={k} className={att.STATUS_STYLE[k]} title={k}>{c[k] || 0}</span>)}</span>
);
const pctCell = (v, short) => <span className={`font-semibold ${short ? 'text-red-700' : ''}`}>{att.pct(v)}</span>;
const studentCell = (s) => <span>{s.name}<span className="block text-xs text-gray-500">{s.registrationNo || s.email}</span></span>;

export default function AdminAttendancePage() {
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const tabs = TABS.filter(([k]) => k !== 'presence' || can(PRESENCE_PERMS));
  const view = params.get('view') || 'daily';
  const [opts, setOpts] = useState(null);
  const [f, setF] = useState({ date: tt.isoToday(), month: att.thisMonth(), semesterId: '', offeringId: '' });
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const latest = att.useLatest();

  useEffect(() => {
    att.reportOptions().then((o) => {
      setOpts(o);
      setF((x) => ({ ...x, semesterId: x.semesterId || o.semesters.find((s) => o.currentSemesterIds.includes(String(s._id)))?._id || o.semesters[0]?._id || '' }));
    }).catch((e) => setErr(friendlyError(e)));
  }, []);

  const query = useMemo(() => {
    if (view === 'daily') return { view, date: f.date, offeringId: f.offeringId };
    if (view === 'subject') return { view, semesterId: f.semesterId };
    if (view === 'monthly' || view === 'teachers') return { view, month: f.month, offeringId: view === 'monthly' ? f.offeringId : '' };
    if (view === 'semester') return { view, semesterId: f.semesterId, offeringId: f.offeringId };
    return null;
  }, [view, f]);

  const load = useCallback(() => {
    setErr(''); setData(null);
    if (view === 'presence') return undefined;
    if (view === 'shortage') return latest(ums.attendanceShortage()).then((d) => setData({ view, ...d })).catch((e) => setErr(friendlyError(e)));
    if ((view === 'subject' || view === 'semester') && !opts) return undefined;
    return latest(att.report(query)).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [view, query, opts, latest]);
  useEffect(() => { load(); }, [load]);

  const match = (txt) => !q || txt.toLowerCase().includes(q.toLowerCase());
  const ready = data && data.view === view;
  let columns = [];
  let rows = [];
  if (ready && view === 'daily') {
    columns = [
      { key: 'time', label: 'Time' },
      { key: 'course', label: 'Course', render: (r) => <span>{r.offering.label} {r.kind === 'makeup' && <MakeupBadge />}<span className="block text-xs text-gray-500">{r.offering.sections.join(' + ')} · {r.offering.teacher?.name || 'No teacher'}</span></span> },
      { key: 'room', label: 'Room' },
      { key: 'enrolled', label: 'Students' },
      { key: 'register', label: 'Register', render: (r) => <span className={`tt-tag ${r.register === 'Submitted' ? 'tt-green' : r.register === 'Draft' ? 'tt-amber' : 'tt-red'}`}>{r.register}</span> },
      { key: 'counts', label: 'P · L · A · Leave', render: (r) => <Counts c={r.counts} /> },
      { key: 'open', label: '', render: (r) => (r.kind === 'regular' ? <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setOpen({ offeringId: r.offering._id, date: data.date, label: r.offering.label })}>Open</button> : null) },
    ];
    rows = data.items.filter((r) => match(`${r.offering.label} ${r.offering.teacher?.name || ''} ${r.room}`)).map((r, i) => ({ ...r, _id: `${r.offering._id}-${r.kind}-${i}` }));
  } else if (ready && view === 'subject') {
    columns = [
      { key: 'course', label: 'Course', render: (r) => <span>{r.offering.label}<span className="block text-xs text-gray-500">{r.offering.offeringId} · {r.offering.sections.join(' + ')}</span></span> },
      { key: 'teacher', label: 'Teacher', render: (r) => r.offering.teacher?.name || '—' },
      { key: 'classesHeld', label: 'Classes held' },
      { key: 'students', label: 'Students' },
      { key: 'counts', label: 'P · L · A · Leave', render: (r) => <span className="att-mini"><span className="att-present">{r.present}</span><span className="att-late">{r.late}</span><span className="att-absent">{r.absent}</span><span className="att-leave">{r.leave}</span></span> },
      { key: 'percent', label: 'Average', render: (r) => pctCell(r.percent, r.short > 0 && r.percent < data.policy.threshold) },
      { key: 'short', label: 'Short', render: (r) => (r.short ? <span className="text-red-700 font-semibold">{r.short}</span> : 0) },
    ];
    rows = data.items.filter((r) => match(`${r.offering.label} ${r.offering.teacher?.name || ''}`)).map((r) => ({ ...r, _id: r.offering._id }));
  } else if (ready && (view === 'monthly' || view === 'semester')) {
    columns = [
      { key: 'student', label: 'Student', render: studentCell },
      { key: 'held', label: 'Classes' }, { key: 'present', label: 'Present' }, { key: 'late', label: 'Late' }, { key: 'absent', label: 'Absent' }, { key: 'leave', label: 'Leave' },
      { key: 'percent', label: 'Attendance', render: (r) => pctCell(r.percent, r.short) },
      { key: 'shortSubjects', label: 'Short in', render: (r) => (r.shortSubjects ? <span className="text-red-700">{r.shortSubjects} subject(s)</span> : '—') },
    ];
    rows = data.items.filter((r) => match(`${r.name} ${r.email} ${r.registrationNo}`));
  } else if (ready && view === 'teachers') {
    columns = [
      { key: 'teacher', label: 'Teacher', render: (r) => <span>{r.teacher.name}<span className="block text-xs text-gray-500">{r.teacher.email}</span></span> },
      { key: 'courses', label: 'Courses' }, { key: 'scheduled', label: 'Classes so far' }, { key: 'taken', label: 'Registers submitted' },
      { key: 'missing', label: 'Missing', render: (r) => (r.missing ? <span className="text-red-700 font-semibold">{r.missing}</span> : 0) },
      { key: 'compliance', label: 'Compliance', render: (r) => pctCell(r.compliance, r.compliance !== null && r.compliance < 100) },
      { key: 'makeups', label: 'Makeup classes', render: (r) => `${r.makeupsTaken}/${r.makeups}` },
    ];
    rows = data.items.filter((r) => match(`${r.teacher.name} ${r.teacher.email || ''}`)).map((r, i) => ({ ...r, _id: r.teacher._id || `none-${i}` }));
  } else if (ready && view === 'shortage') {
    columns = [
      { key: 'student', label: 'Student', render: (r) => studentCell(r.student || {}) },
      { key: 'course', label: 'Course', render: (r) => <span>{r.course}<span className="block text-xs text-gray-500">{r.offeringId}</span></span> },
      { key: 'teacher', label: 'Teacher' }, { key: 'held', label: 'Held' }, { key: 'attended', label: 'Attended' },
      { key: 'percent', label: 'Attendance', render: (r) => pctCell(r.percent, true) },
    ];
    rows = data.items.filter((r) => match(`${r.student?.name} ${r.student?.email} ${r.course} ${r.teacher}`)).map((r, i) => ({ ...r, _id: `${r.offering}-${r.student?._id}-${i}` }));
  }

  const subtitle = {
    daily: ready && data.summary ? `${data.day} ${data.date}: ${data.summary.classes} class(es), ${data.summary.submitted} register(s) submitted, ${data.summary.notTaken} not taken · ${data.summary.leave} on approved leave.` : 'Every class held on a date and whether its register was taken.',
    subject: 'Average attendance and short students per course.',
    monthly: ready && data.label ? `Attendance of every student in ${data.label}.` : 'Attendance of every student in a month.',
    semester: ready && data.label ? `Attendance of every student in ${data.label}.` : 'Attendance of every student in a semester.',
    teachers: 'Did each teacher submit the register of every class held so far this month?',
    shortage: ready ? `${rows.length} student-course pair(s) below the ${data.threshold}% threshold.` : 'Students below the attendance threshold.',
    presence: 'Daily presence of every teacher (check-in, check-out, leave) and the monthly report.',
  }[view];

  return (
    <AcademicShell>
      <PageHead title="Attendance" subtitle={subtitle}
        actions={!['shortage', 'presence'].includes(view) && query && <ExportButtons onExport={(type) => att.reportCsv(query, type).catch((e) => setErr(friendlyError(e)))} />} />
      <div className="feham-tabs mb-3" role="tablist">
        {tabs.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} className="feham-tab" onClick={() => setParams((p) => { const n = new URLSearchParams(p); if (k === 'daily') n.delete('view'); else n.set('view', k); return n; })}>{l}</button>)}
      </div>
      {view === 'presence' ? <TeacherPresence /> : (
      <>
      <div className="flex flex-wrap gap-2 mb-3 items-end">
        {view === 'daily' && <label className="text-xs font-semibold">Date<input type="date" className="feham-field" value={f.date} onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></label>}
        {(view === 'monthly' || view === 'teachers') && <label className="text-xs font-semibold">Month<input type="month" className="feham-field" value={f.month} onChange={(e) => e.target.value && setF({ ...f, month: e.target.value })} /></label>}
        {(view === 'subject' || view === 'semester') && (
          <label className="text-xs font-semibold">Semester
            <select className="feham-field" value={f.semesterId} onChange={(e) => setF({ ...f, semesterId: e.target.value })}>
              {(opts?.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {['daily', 'monthly', 'semester'].includes(view) && (
          <label className="text-xs font-semibold">Course
            <select className="feham-field max-w-[18rem]" value={f.offeringId} onChange={(e) => setF({ ...f, offeringId: e.target.value })}>
              <option value="">All courses</option>
              {(opts?.offerings || []).map((o) => <option key={o._id} value={o._id}>{o.label} · {o.sections.join(' + ')}</option>)}
            </select>
          </label>
        )}
        <input className="feham-field max-w-xs" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter rows" />
      </div>
      {opts?.policy && <p className="text-xs text-gray-500 mb-2">{att.policyText(opts.policy)} Change the policy in System Settings.</p>}
      <ErrorState message={err} onRetry={load} />
      <DataTable columns={columns} rows={ready ? rows : []} loading={!ready && !err} empty={view === 'daily' ? 'No classes on this date.' : 'Nothing to show.'} />
      </>
      )}
      {open && (
        <Modal title={`Register · ${open.label}`} subtitle={opts?.canOverride ? 'As Super Admin you can override any row; the reason is kept in the activity log.' : 'Read only.'} onClose={() => setOpen(null)} wide>
          <RegisterSheet offeringId={open.offeringId} date={open.date} onSaved={load} />
        </Modal>
      )}
    </AcademicShell>
  );
}
