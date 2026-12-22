/**
 * Teacher: combined (merged) classes. One page per class with the whole roster (program / section filters), one
 * attendance register for everyone (saved to each student's own course), attendance reports and combined marks
 * entry. Lectures, materials, assignments, quizzes and announcements are in the class's combined course.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, CheckCheck, Combine, Lock, Users } from 'lucide-react';
import TeacherDashLayout, { useTeacherCourses } from '../components/TeacherDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { StatusTag } from '../components/timetable/WeekGrid';
import ExportButtons from '../components/ExportButtons';
import * as api from '../lib/mergedClassStore';
import * as att from '../lib/attendanceStore';
import * as tt from '../lib/timetableStore';
import { friendlyError } from '../lib/api';

function Head({ title, lead, actions }) {
  return (
    <div className="tdash-page-head">
      <div><h1 className="tdash-page-title">{title}</h1>{lead && <p className="tdash-lead">{lead}</p>}</div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

/** Program / section filter used on every tab (client side, rows carry program and section). */
function GroupFilter({ filters, value, onChange }) {
  return (
    <div className="mrg-filters">
      <select className="feham-field" value={value.programId} onChange={(e) => onChange({ ...value, programId: e.target.value })} aria-label="Program">
        <option value="">All programs</option>
        {filters.programs.map((p) => <option key={p._id} value={p._id}>{p.code}</option>)}
      </select>
      <select className="feham-field" value={value.sectionId} onChange={(e) => onChange({ ...value, sectionId: e.target.value })} aria-label="Section">
        <option value="">All sections</option>
        {filters.sections.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
      </select>
    </div>
  );
}
const matches = (f) => (r) => (!f.programId || String(r.program?._id) === String(f.programId)) && (!f.sectionId || String(r.section?._id) === String(f.sectionId));
const groupText = (r) => [r.program?.code, r.section?.name].filter(Boolean).join(' · ') || '—';

function StudentsTab({ data, filter }) {
  const rows = data.students.filter(matches(filter));
  return (
    <div className="tdash-card overflow-x-auto">
      <h2 className="font-semibold mb-2">Students ({rows.length} of {data.students.length})</h2>
      <table className="att-table">
        <thead><tr><th>Student</th><th>Registration no.</th><th>Program · section</th></tr></thead>
        <tbody>
          {rows.map((s) => (
            <tr key={`${s._id}|${s.offeringId}`}><td>{s.name}<span className="tdash-muted text-xs block">{s.email}</span></td><td>{s.registrationNo || '—'}</td><td>{groupText(s)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AttendanceTab({ id, filter }) {
  const [date, setDate] = useState(tt.isoToday());
  const [data, setData] = useState(null);
  const [marks, setMarks] = useState({});
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = att.useLatest();
  const key = (r) => `${r.student._id}|${r.offeringId}`;
  const load = useCallback(() => {
    setErr('');
    return latest(api.fetchAttendance(id, date)).then((d) => {
      setData(d);
      setMarks(Object.fromEntries(d.rows.filter((r) => !r.locked).map((r) => [key(r), r.status || (r.checkedIn ? 'Present' : '')])));
    }).catch((e) => { setData(null); setErr(friendlyError(e)); });
  }, [id, date, latest]);
  useEffect(() => { setMsg(''); load(); }, [load]);

  async function save(submit) {
    setBusy(true); setMsg(''); setErr('');
    try {
      const records = data.rows.filter((r) => !r.locked && marks[key(r)]).map((r) => ({ studentId: r.student._id, offeringId: r.offeringId, status: marks[key(r)] }));
      const res = await api.saveAttendance(id, { date, records, submit });
      setMsg(`${submit ? 'Submitted' : 'Saved'} · ${res.registers.map((g) => `${g.label}: ${g.register.status}`).join(' · ')}`);
      await load();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  const rows = data ? data.rows.filter(matches(filter)) : [];
  const editable = rows.filter((r) => !r.locked);
  const live = {};
  if (data) ['Present', 'Late', 'Absent', 'Approved Leave'].forEach((k) => { live[k] = data.rows.filter((r) => (r.locked || !data.canEdit ? r.status : marks[key(r)]) === k).length; });
  return (
    <>
      <div className="flex flex-wrap items-end gap-3 mb-3">
        <label className="text-xs font-semibold">Date
          <input type="date" className="feham-field" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
        <button type="button" className="tdash-btn-ghost" onClick={() => setDate(tt.isoToday())}>Today</button>
        {data && <span className="tdash-muted text-sm self-center">{data.day}{data.meeting ? ` · ${data.meeting.time} · room ${data.meeting.room}` : ''}</span>}
      </div>
      <ErrorState message={err && !data ? err : ''} onRetry={load} />
      {!data ? !err && <LoadingState /> : (
        <div className="tdash-card att-sheet">
          <div className="att-sheet-head">
            <div>
              <h3 className="font-semibold">{data.mergedClass.title}</h3>
              <p className="tdash-muted text-xs">{data.enrolled} students · each mark is saved to the student's own course register</p>
            </div>
            <ul className="mrg-regs">
              {data.registers.map((g) => <li key={g.offeringId}><span>{g.label}</span> <span className={`tt-tag ${g.status === 'Submitted' ? 'tt-green' : g.status ? 'tt-amber' : 'tt-gray'}`}>{g.status || 'Not taken'}</span></li>)}
            </ul>
          </div>
          {data.blocked && <p className="att-sheet-state tdash-muted text-xs">{data.blocked.error}</p>}
          <div className="att-counts">
            {['Present', 'Late', 'Absent', 'Approved Leave'].map((k) => <span key={k} className={`att-count ${att.STATUS_STYLE[k]}`}><strong>{live[k] || 0}</strong> {k}</span>)}
          </div>
          {msg && <p className="feham-alert mb-2" role="status">{msg}</p>}
          {err && <p className="feham-alert feham-alert-error mb-2" role="alert">{err}</p>}
          {data.canEdit && editable.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setMarks({ ...marks, ...Object.fromEntries(editable.map((r) => [key(r), 'Present'])) })}><CheckCheck className="w-4 h-4" /> Mark {rows.length < data.rows.length ? 'shown' : 'all'} present</button>
            </div>
          )}
          <ul className="att-rows">
            {rows.map((r) => (
              <li key={key(r)} className="att-row">
                <div className="att-who">
                  <span className="font-medium">{r.student.name}</span>
                  <span className="tdash-muted text-xs">{groupText(r)} · {r.student.registrationNo || r.student.email}{r.checkedIn ? ' · checked in' : ''}</span>
                </div>
                <div className="att-mark">
                  {r.locked ? (
                    <span className="att-locked"><StatusTag status={r.status} /><span className="text-xs tdash-muted"><Lock className="w-3 h-3 inline" /> {r.locked === 'leave' ? `${r.leave?.type || 'Leave'}: ${r.leave?.reason || ''}` : 'Set by the Super Admin'}</span></span>
                  ) : data.canEdit ? (
                    <span className="tt-chip-row" role="radiogroup" aria-label={`Attendance of ${r.student.name}`}>
                      {att.STUDENT_STATUSES.map((s) => (
                        <button key={s} type="button" role="radio" aria-checked={marks[key(r)] === s} className={`tt-chip att-chip ${marks[key(r)] === s ? `is-on ${att.STATUS_STYLE[s]}` : ''}`} onClick={() => setMarks({ ...marks, [key(r)]: s })}>{s}</button>
                      ))}
                    </span>
                  ) : r.status ? <StatusTag status={r.status} /> : <span className="tdash-muted text-xs">Not marked</span>}
                </div>
              </li>
            ))}
          </ul>
          {data.canEdit && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => save(false)}>Save draft</button>
              <button type="button" className="tdash-btn-primary" disabled={busy || data.rows.some((r) => !r.locked && !marks[key(r)])} onClick={() => save(true)}>Submit register</button>
              {data.rows.some((r) => !r.locked && !marks[key(r)]) && <span className="tdash-muted text-xs self-center">Mark every student (all programs) to submit.</span>}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ReportTab({ id, filter }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.fetchReport(id).then(setData).catch((e) => setErr(friendlyError(e))); }, [id]);
  if (err) return <ErrorState message={err} />;
  if (!data) return <LoadingState />;
  const rows = data.students.filter(matches(filter));
  const pct = (p) => (p == null ? '—' : `${p}%`);
  return (
    <>
      <div className="mrg-stats">
        <div className="tdash-card"><span>Whole class</span><strong>{pct(data.overall.percent)}</strong><small>{data.overall.held} marks recorded</small></div>
        {data.courses.map((c) => (
          <div key={c.offeringId} className="tdash-card"><span>{c.program} {c.label}{c.current ? '' : ' (left)'}</span><strong>{pct(c.percent)}</strong><small>{c.students} students · {c.code}</small></div>
        ))}
      </div>
      <div className="tdash-card overflow-x-auto">
        <div className="flex flex-wrap justify-between gap-2 mb-2">
          <h2 className="font-semibold">Per student {data.shortCount > 0 && <span className="tt-tag tt-red ml-1">{data.shortCount} short</span>}</h2>
          <ExportButtons onExport={(type) => api.downloadReport(id, type, filter).catch((e) => setErr(friendlyError(e)))} />
        </div>
        <table className="att-table">
          <thead><tr><th>Student</th><th>Program · section</th><th>Held</th><th>Present</th><th>Late</th><th>Absent</th><th>Leave</th><th>%</th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={`${s._id}|${s.offeringId}`} className={s.short ? 'att-short' : ''}>
                <td>{s.name}</td><td>{groupText(s)}</td><td>{s.held}</td><td>{s.present}</td><td>{s.late}</td><td>{s.absent}</td><td>{s.leave}</td><td><strong>{pct(s.percent)}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function MarksTab({ id, filter }) {
  const [groups, setGroups] = useState(null);
  const [key, setKey] = useState('');
  const [sheet, setSheet] = useState(null);
  const [draft, setDraft] = useState({});
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.fetchExams(id).then((d) => { setGroups(d.items); if (d.items[0]) setKey(d.items[0].key); }).catch((e) => setErr(friendlyError(e)));
  }, [id]);
  const load = useCallback(() => {
    if (!key) return;
    setSheet(null);
    api.fetchMarks(id, key).then((d) => {
      setSheet(d);
      setDraft(Object.fromEntries(d.rows.map((r) => [`${r.student._id}|${r.offeringId}`, { marks: r.marks ?? '', absent: r.absent }])));
    }).catch((e) => setErr(friendlyError(e)));
  }, [id, key]);
  useEffect(() => { setMsg(''); load(); }, [load]);

  async function save(submit) {
    setBusy(true); setErr(''); setMsg('');
    try {
      const marks = sheet.rows.map((r) => {
        const d = draft[`${r.student._id}|${r.offeringId}`] || {};
        return { studentId: r.student._id, offeringId: r.offeringId, absent: !!d.absent, marks: d.absent || d.marks === '' ? null : Number(d.marks) };
      }).filter((m) => m.absent || m.marks != null);
      await api.saveMarks(id, { key, marks, submit });
      setMsg(submit ? 'Marks submitted for every section' : 'Marks saved');
      load();
    } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }

  if (!groups) return err ? <ErrorState message={err} /> : <LoadingState />;
  if (!groups.length) return <EmptyState title="No exams yet">The examination office schedules exams for each section's course. Matching exams (same type and title) appear here as one combined marks sheet.</EmptyState>;
  const rows = sheet ? sheet.rows.filter(matches(filter)) : [];
  return (
    <>
      <div className="flex flex-wrap gap-3 items-end mb-3">
        <label className="text-xs font-semibold">Exam
          <select className="feham-field" value={key} onChange={(e) => setKey(e.target.value)}>
            {groups.map((g) => <option key={g.key} value={g.key}>{g.title} ({g.type}) · {g.status}{g.covers < g.offerings ? ` · ${g.covers} of ${g.offerings} sections` : ''}</option>)}
          </select>
        </label>
      </div>
      {err && <p className="feham-alert feham-alert-error mb-2" role="alert">{err}</p>}
      {msg && <p className="feham-alert mb-2" role="status">{msg}</p>}
      {!sheet ? <LoadingState /> : (
        <div className="tdash-card overflow-x-auto">
          <p className="tdash-muted text-xs mb-2">Out of {sheet.group.totals.join(' / ')} · each mark is stored against the student's own course exam.{!sheet.canEdit ? ' Marks are locked (submitted, or the exam has not started).' : ''}</p>
          <table className="att-table">
            <thead><tr><th>Student</th><th>Program · section</th><th>Marks</th><th>Absent</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const k = `${r.student._id}|${r.offeringId}`;
                const d = draft[k] || {};
                return (
                  <tr key={k}>
                    <td>{r.student.name}<span className="tdash-muted text-xs block">{r.student.registrationNo}</span></td>
                    <td>{groupText(r)}</td>
                    <td>
                      <input type="number" min={0} max={r.totalMarks || 1000} step="0.5" className="feham-field mrg-mark" value={d.absent ? '' : d.marks} disabled={!sheet.canEdit || d.absent}
                        onChange={(e) => setDraft({ ...draft, [k]: { ...d, marks: e.target.value } })} aria-label={`Marks of ${r.student.name}`} />
                    </td>
                    <td><input type="checkbox" checked={!!d.absent} disabled={!sheet.canEdit} onChange={(e) => setDraft({ ...draft, [k]: { ...d, absent: e.target.checked } })} aria-label={`${r.student.name} absent`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {sheet.canEdit && (
            <div className="flex flex-wrap gap-2 mt-3">
              <button type="button" className="tdash-btn-ghost" disabled={busy} onClick={() => save(false)}>Save draft</button>
              <button type="button" className="tdash-btn-primary" disabled={busy} onClick={() => save(true)}>Submit to the examination office</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ClassList() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.fetchMine().then((d) => setItems(d.items)).catch((e) => setErr(friendlyError(e))); }, []);
  if (err) return <ErrorState message={err} />;
  if (!items) return <LoadingState />;
  if (!items.length) return <EmptyState title="No combined classes">When the academic office merges sections you teach, the combined class appears here.</EmptyState>;
  return (
    <ul className="mrg-cards">
      {items.map((c) => (
        <li key={c._id} className="tdash-card mrg-card">
          <span className="mrg-badge"><Combine className="w-3 h-3" aria-hidden="true" /> Combined · {c.mergedClassCode}</span>
          <h2>{c.title}</h2>
          <p className="tdash-muted text-sm">{c.course?.code} {c.course?.title} · {api.scheduleText(c.schedule)}</p>
          <ul className="mrg-groups">
            {c.offerings.map((o) => <li key={o._id}>{api.groupLabel(o)} <span className="tdash-muted">· {o.students}</span></li>)}
          </ul>
          <p className="text-sm"><Users className="w-4 h-4 inline" aria-hidden="true" /> {c.totalStudents} students · {c.teachers.map((t) => t.name).join(', ')}</p>
          <div className="flex flex-wrap gap-2 mt-2">
            <Link className="tdash-btn-primary" to={`/teacher/merged-classes/${c._id}`}>Open class</Link>
            {c.lmsCourseId && <Link className="tdash-btn-ghost" to={`/courses/${c.lmsCourseId}`}><BookOpen className="w-4 h-4" aria-hidden="true" /> Course work</Link>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function TeacherMergedClassPage() {
  const { id } = useParams();
  const { courses } = useTeacherCourses();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('students');
  const [filter, setFilter] = useState({ programId: '', sectionId: '' });
  useEffect(() => {
    if (!id) return;
    setData(null); setErr('');
    api.fetchClass(id).then(setData).catch((e) => setErr(friendlyError(e)));
  }, [id]);
  const filters = useMemo(() => data?.filters || { programs: [], sections: [] }, [data]);

  if (!id) {
    return (
      <TeacherDashLayout courses={courses}>
        <Head title="Combined Classes" lead="Sections of the same course that you teach together. Each student's attendance and marks stay in their own course." />
        <ClassList />
      </TeacherDashLayout>
    );
  }
  const item = data?.item;
  return (
    <TeacherDashLayout courses={courses}>
      <Head
        title={item ? item.title : 'Combined class'}
        lead={item ? `${item.mergedClassCode} · ${item.course?.code} ${item.course?.title} · ${item.label} · ${api.scheduleText(item.schedule)}` : ''}
        actions={item && (
          <>
            <Link to="/teacher/merged-classes" className="tdash-btn-ghost">All combined classes</Link>
            {item.lmsCourseId && <Link to={`/courses/${item.lmsCourseId}`} className="tdash-btn-primary"><BookOpen className="w-4 h-4" aria-hidden="true" /> Lectures, materials, assignments & quizzes</Link>}
          </>
        )}
      />
      <ErrorState message={err} />
      {!data ? !err && <LoadingState /> : (
        <>
          {item.status !== 'Active' && <p className="mrg-notes is-warn" role="status">This class was unmerged. Its records are kept; new work happens in each course.</p>}
          <section className="mrg-stats" aria-label="Summary">
            <div className="tdash-card"><span>Students</span><strong>{item.totalStudents}</strong></div>
            {item.breakdown.map((b) => <div key={b.program?.code || 'x'} className="tdash-card"><span>{b.program?.code || '—'} · {b.sections.join(', ')}</span><strong>{b.students}</strong></div>)}
            <div className="tdash-card"><span>Credit hours (each course)</span><strong>{api.creditText(item.course)}</strong></div>
          </section>
          <div className="flex flex-wrap gap-3 items-center justify-between mb-3">
            <div className="feham-tabs" role="tablist">
              {[['students', 'Students'], ['attendance', 'Attendance'], ['report', 'Attendance report'], ['marks', 'Marks']].map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setTab(k)}>{l}</button>
              ))}
            </div>
            <GroupFilter filters={filters} value={filter} onChange={setFilter} />
          </div>
          {tab === 'students' && <StudentsTab data={data} filter={filter} />}
          {tab === 'attendance' && <AttendanceTab id={id} filter={filter} />}
          {tab === 'report' && <ReportTab id={id} filter={filter} />}
          {tab === 'marks' && <MarksTab id={id} filter={filter} />}
        </>
      )}
    </TeacherDashLayout>
  );
}
