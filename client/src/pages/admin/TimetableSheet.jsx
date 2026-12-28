/**
 * Program timetable sheet: one degree, one term, semesters I–VIII, laid out like the university's printed timetable
 * (Sr#, class, course, merger, instructor, room, semester, strength, then one column per teaching day).
 * The office builds it by hand (Schedule / Move on any row) or with Auto-generate (merges same-teacher classes, then
 * places every unscheduled class as drafts), fixes what it wants, and publishes. The server checks every clash.
 * Each semester shows its section(s): one per cohort by default ("BSCS Sem 1"), which the office may rename, divide in
 * two under names it chooses, or join back.
 * A semester without a section this term shows its curriculum (what it would teach) and can be opened with one click.
 * Autopilot does the whole preparation for the degree: open the empty semesters, give every course without a teacher
 * the best available eligible one, then Auto-generate. Everything is a draft until the office publishes.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  Wand2, Send, Printer, RefreshCw, Link2, Unlink, CalendarPlus, Pencil, Trash2, Scissors, Combine, CheckCircle2, Users,
  Rocket, BookOpen, UserCheck, CalendarClock, Loader2, Layers, FolderPlus, FileDown,
} from 'lucide-react';
import { Modal, DataTable, ErrorState } from '../../components/admin/AcademicUI';
import { LoadingState } from '../../components/ui';
import * as api from '../../lib/academicStore';
import * as tt from '../../lib/timetableStore';
import { DivideSectionModal, JoinSectionModal, RenameSectionModal, defaultSectionName } from '../../components/admin/SectionDivide';
import '../../timetable-sheet.css';

const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A light 3D tilt that follows the pointer (CSS vars --rx / --ry; switched off for reduced motion in CSS). */
const tilt = {
  onPointerMove(e) {
    if (e.pointerType !== 'mouse') return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--rx', `${(((e.clientY - r.top) / r.height) - 0.5) * -7}deg`);
    el.style.setProperty('--ry', `${(((e.clientX - r.left) / r.width) - 0.5) * 9}deg`);
  },
  onPointerLeave(e) {
    e.currentTarget.style.setProperty('--rx', '0deg');
    e.currentTarget.style.setProperty('--ry', '0deg');
  },
};

function StatusChip({ row }) {
  if (row.status === 'draft') return <span className="tts-chip is-draft">Draft</span>;
  if (row.status === 'unscheduled') return <span className="tts-chip is-none">Not scheduled</span>;
  return null;
}

export default function TimetableSheet({
  semesterId, programId, termName, canManage, canMerge, canAllocate, canSplit, canJoin, canRename, canOpen, teachers = [], reloadKey, onEdit, flash, onSectionsChanged,
}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [tick, setTick] = useState(0);
  const [focus, setFocus] = useState('all'); // 'all' or one semester number
  const [auto, setAuto] = useState({ open: true, teachers: true, generate: true });
  const [running, setRunning] = useState(null); // null, or the list of steps being run
  const [autoResult, setAutoResult] = useState(null);
  const [printing, setPrinting] = useState(false);
  const [dividing, setDividing] = useState(null);
  const [joining, setJoining] = useState(null);
  const [renaming, setRenaming] = useState(null);

  const load = useCallback(() => {
    if (!semesterId || !programId) return undefined;
    let live = true;
    setError('');
    tt.programSheet({ semesterId, programId })
      .then((d) => { if (live) setData(d); })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [semesterId, programId]);
  useEffect(() => load(), [load, reloadKey, tick]);
  useEffect(() => { setFocus('all'); }, [programId, semesterId]);
  const refresh = () => setTick((n) => n + 1);

  async function autoGenerate() {
    const msg = `Auto-generate the ${data?.program.code} timetable for ${termName}?\n\n`
      + '1. The same course taught by the same teacher in several sections is merged into one class (when the students fit one room).\n'
      + '2. Every class without a slot gets a clash-free slot and the smallest free room that seats it.\n\n'
      + 'Everything is saved as a draft: check it, change what you want, then Publish.';
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      const r = await tt.autoGenerate({ semesterId, programId });
      setResult(r);
      refresh();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  /** Runs the chosen autopilot steps; `only` opens just the given semesters (the "Open" button of one semester). */
  async function runAutopilot(only = null) {
    const empty = data.semesters.filter((x) => !x.sections.length && x.curriculum.length).map((x) => x.number);
    const body = only
      ? { semesterId, programId, openSemesters: only, assignTeachers: false, generate: false }
      : { semesterId, programId, openSemesters: auto.open && canOpen ? empty : [], assignTeachers: auto.teachers && !!canAllocate, generate: auto.generate && !!canManage };
    const steps = [body.openSemesters.length && 'open', body.assignTeachers && 'teachers', body.generate && 'generate'].filter(Boolean);
    if (!steps.length) return;
    if (!only) {
      const lines = [
        body.openSemesters.length && `• Open semester ${body.openSemesters.map((n) => data.semesters[n - 1]?.roman || n).join(', ')}: one section each, with its curriculum courses`,
        body.assignTeachers && '• Give every course without a teacher the best available teacher of its department (workload limits are kept)',
        body.generate && '• Auto-generate: merge same-teacher classes and place every class in a clash-free slot as a draft',
      ].filter(Boolean);
      if (!window.confirm(`Run autopilot for ${data.program.code}, ${termName}?\n\n${lines.join('\n')}\n\nNothing is published: you check the drafts, then Publish.`)) return;
    }
    setRunning(steps);
    setBusy(true);
    try {
      const r = await tt.autopilot(body);
      if (only) {
        const o = r.steps.open || {};
        flash(o.denied || (o.opened?.length ? o.opened.map((x) => `${x.section.name} opened with ${x.courses} course(s)`).join('; ') : o.skipped?.[0]?.reason || 'Nothing to open'));
      } else setAutoResult(r);
      refresh();
      onSectionsChanged?.();
    } catch (e) { flash(e.message); } finally { setBusy(false); setRunning(null); }
  }

  async function publish() {
    const n = data?.summary.drafts || 0;
    if (!window.confirm(`Publish ${n} draft class(es) of ${data?.program.code}? Teachers and students see them at once and are notified.`)) return;
    setBusy(true);
    try {
      const r = await tt.publishSchedule({ semesterId, programId });
      flash(r.published ? `Published ${r.published} class(es); ${r.notified} teacher(s) and student(s) notified` : r.message);
      refresh();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  async function remove(row) {
    if (!window.confirm(`Remove ${row.course.code} ${row.course.title} from the timetable?${row.schedule.published ? ' The teacher and students are notified.' : ''}`)) return;
    try { await tt.deleteSchedule(row.schedule._id); flash('Removed from the timetable'); refresh(); } catch (e) { flash(e.message); }
  }

  async function unmerge(row) {
    const reason = window.prompt(`Unmerge ${row.merged.code}? Each section goes back to its own class (records are kept). Reason (optional):`, '');
    if (reason === null) return;
    try {
      const r = await tt.unmerge(row.merged._id, reason);
      flash(r.needsSchedule?.length ? `Unmerged. ${r.needsSchedule.length} section(s) now need their own slot.` : 'Unmerged');
      refresh();
    } catch (e) { flash(e.message); }
  }

  async function assign(row, teacherId) {
    if (!teacherId) return;
    setBusy(true);
    try { await api.createAllocation({ offeringId: row.offeringId, teacherId }); flash(`Teacher assigned to ${row.course.code} (${row.section})`); refresh(); } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  async function acceptSuggestion(s, teacherId) {
    if (!teacherId) return;
    const name = s.teachers.find((x) => String(x._id) === String(teacherId))?.name || 'this teacher';
    if (!window.confirm(`${name} will teach ${s.offerings.map((o) => o.section).join(', ')} of ${s.course.code} as one merged class. The other teacher(s) lose this course. Continue?`)) return;
    setBusy(true);
    try {
      const r = await tt.mergeSuggestion({ offeringIds: s.offerings.map((o) => o.offeringId), teacherId });
      flash(`Merged as ${r.item.code}${r.changed ? `; ${r.changed} section(s) moved to ${name}` : ''}. Run Auto-generate or Schedule it to give it a slot.`);
      setResult((prev) => prev && ({ ...prev, merges: { ...prev.merges, suggestions: prev.merges.suggestions.filter((x) => x !== s) } }));
      refresh();
    } catch (e) { flash(e.message); } finally { setBusy(false); }
  }

  if (!programId) return <div className="tdash-card text-sm tdash-muted">Choose a degree program to see its timetable for every semester.</div>;
  if (error) return <ErrorState message={error} onRetry={refresh} />;
  if (!data) return <LoadingState />;
  const { program, semesters, summary } = data;
  const shiftName = semesters.flatMap((s) => s.sections).some((s) => s.shift === 'Weekend') ? 'Regular & Weekend' : 'Regular';
  const placed = summary.drafts + summary.published;
  const pct = (n) => (summary.courses ? `${Math.round((n / summary.courses) * 100)}%` : '0%');
  const live = semesters.filter((s) => s.sections.length);
  const empty = semesters.filter((s) => !s.sections.length);
  const shown = focus === 'all' ? semesters : semesters.filter((s) => s.number === focus);
  const openable = empty.filter((s) => s.curriculum.length);
  const plannedCourses = openable.reduce((n, s) => n + s.curriculum.length, 0);
  const willOpen = auto.open && canOpen && openable.length > 0;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const autoSteps = [
    { key: 'open', icon: FolderPlus, label: 'Open empty semesters', on: auto.open, allowed: !!canOpen && openable.length > 0,
      hint: !empty.length ? 'Every semester already has a section' : !openable.length ? 'The empty semesters have no curriculum course yet' : !canOpen ? 'Needs the right to create sections'
        : `Semester ${openable.map((s) => s.roman).join(', ')} · ${plural(plannedCourses, 'course', 'courses')}` },
    { key: 'teachers', icon: UserCheck, label: 'Assign teachers', on: auto.teachers, allowed: !!canAllocate && (summary.noTeacher > 0 || willOpen),
      hint: !canAllocate ? 'Needs the allocation right' : (summary.noTeacher || willOpen) ? `${summary.noTeacher + (willOpen ? plannedCourses : 0)} course(s) without a teacher` : 'Every course has a teacher' },
    { key: 'generate', icon: CalendarClock, label: 'Generate timetable', on: auto.generate, allowed: !!canManage,
      hint: canManage ? 'Clash-free slots and rooms, saved as drafts' : 'Needs the timetable right' },
  ];
  const autoReady = autoSteps.some((x) => x.on && x.allowed);

  return (
    <div className="tts">
      <ol className="tts-steps no-print" aria-label="How to make the timetable">
        <li className={`tts-step tts-3d ${summary.courses && !summary.unscheduled ? 'is-done' : ''}`} {...tilt}>
          <span className="tts-step-n">{summary.courses && !summary.unscheduled ? <CheckCircle2 size={18} /> : 1}</span>
          <div className="tts-step-txt">
            <strong>Generate</strong>
            <p>{summary.courses ? `${placed} of ${summary.courses} classes have a slot` : 'No class to schedule yet'}</p>
          </div>
          {canManage && <button type="button" className="tdash-btn-ghost" onClick={autoGenerate} disabled={busy || !summary.courses}><Wand2 size={15} /> {busy ? 'Working…' : 'Auto-generate'}</button>}
        </li>
        <li className={`tts-step tts-3d ${summary.courses && !summary.noTeacher ? 'is-done' : ''}`} {...tilt}>
          <span className="tts-step-n">{summary.courses && !summary.noTeacher ? <CheckCircle2 size={18} /> : 2}</span>
          <div className="tts-step-txt">
            <strong>Check &amp; fix</strong>
            <p>{summary.noTeacher ? `${summary.noTeacher} class(es) need a teacher` : 'Click any time to move a class'}</p>
          </div>
        </li>
        <li className={`tts-step tts-3d ${summary.published && !summary.drafts && !summary.unscheduled ? 'is-done' : ''}`} {...tilt}>
          <span className="tts-step-n">{summary.published && !summary.drafts && !summary.unscheduled ? <CheckCircle2 size={18} /> : 3}</span>
          <div className="tts-step-txt">
            <strong>Publish</strong>
            <p>{summary.drafts ? `${summary.drafts} draft(s) waiting` : summary.published ? 'Teachers and students can see it' : 'Nothing to publish yet'}</p>
          </div>
          {canManage && <button type="button" className="tdash-btn-primary" onClick={publish} disabled={busy || !summary.drafts}><Send size={15} /> Publish{summary.drafts ? ` (${summary.drafts})` : ''}</button>}
        </li>
      </ol>
      <div className="tts-progress no-print" role="img" aria-label={`${summary.published} published, ${summary.drafts} drafts, ${summary.unscheduled} not scheduled`}>
        <span className="is-pub" style={{ width: pct(summary.published) }} />
        <span className="is-draft" style={{ width: pct(summary.drafts) }} />
      </div>

      {(canManage || canAllocate || canOpen) && (
        <section className={`tts-auto no-print ${running ? 'is-running' : ''}`} aria-label="Autopilot">
          <div className="tts-auto-cube" aria-hidden="true">
            <span className="f1"><Rocket size={22} /></span><span className="f2" /><span className="f3" /><span className="f4" /><span className="f5" /><span className="f6" />
          </div>
          <div className="tts-auto-txt">
            <strong>Autopilot</strong>
            <p>Let Feham prepare all {semesters.length} semesters of {program.code}: open the empty ones, give every course a teacher, then generate the timetable. It stays a draft until you publish.</p>
          </div>
          <div className="tts-auto-steps">
            {autoSteps.map((x, i) => {
              const Icon = x.icon;
              const state = running ? (running.includes(x.key) ? 'is-run' : 'is-skip') : '';
              return (
                <label key={x.key} className={`tts-auto-step tts-3d ${x.on && x.allowed ? 'is-on' : ''} ${x.allowed ? '' : 'is-off'} ${state}`} style={{ '--d': `${i * 0.35}s` }} {...tilt}>
                  <input type="checkbox" checked={x.on && x.allowed} disabled={!x.allowed || !!running} onChange={(e) => setAuto((a) => ({ ...a, [x.key]: e.target.checked }))} />
                  <span className="tts-auto-ico">{state === 'is-run' ? <Loader2 size={17} className="tts-spin" /> : <Icon size={17} />}</span>
                  <span className="tts-auto-lbl"><b>{i + 1}. {x.label}</b><small>{x.hint}</small></span>
                </label>
              );
            })}
          </div>
          <button type="button" className="tts-auto-run" onClick={() => runAutopilot()} disabled={busy || !autoReady}>
            {running ? <><Loader2 size={17} className="tts-spin" /> Working…</> : <><Wand2 size={17} /> Run autopilot</>}
          </button>
        </section>
      )}

      <div className="tts-tools no-print">
        <div className="tts-pills" role="tablist" aria-label="Semester">
          <button type="button" role="tab" aria-selected={focus === 'all'} className={focus === 'all' ? 'is-on' : ''} onClick={() => setFocus('all')}>All</button>
          {semesters.map((s) => (
            <button
              key={s.number}
              type="button"
              role="tab"
              aria-selected={focus === s.number}
              className={`${focus === s.number ? 'is-on' : ''} ${s.sections.length ? '' : 'is-empty'}`}
              title={s.sections.length ? `${s.rows.length} classes · ${s.sections.map((x) => x.name).join(', ')}` : `Not opened this term · ${s.curriculum.length} course(s) in the curriculum`}
              onClick={() => setFocus(s.number)}
            >
              {s.roman}<small>{s.sections.length ? s.rows.length : s.curriculum.length || '–'}</small>
            </button>
          ))}
        </div>
        <div className="tts-legend" aria-hidden="true">
          <span><i className="is-pub" />Published</span><span><i className="is-draft" />Draft</span><span><i className="is-none" />Not scheduled</span><span><i className="is-plan" />Not opened</span>
        </div>
        <div className="tts-actions">
          <button type="button" className="tdash-btn-ghost" onClick={refresh} disabled={busy} title="Reload"><RefreshCw size={15} /> Refresh</button>
          <button type="button" className="tdash-btn-primary" onClick={() => setPrinting(true)} title="Print or download the timetable as a PDF"><FileDown size={15} /> Print / PDF</button>
        </div>
      </div>

      <div className="tts-sheet">
        <header className="tts-head">
          <img src="/feham-logo.png" alt="" className="tts-logo" />
          <div>
            <h2>FEHAM UNIVERSITY</h2>
            <p>TIME TABLE — {shiftName}</p>
          </div>
        </header>
        <div className="tts-band">{program.code} · {program.name} — {termName}</div>

        {!live.length && focus === 'all' && (
          <div className="tts-none">
            <Users size={22} />
            <p><strong>{program.code} has no section in {termName} yet.</strong> Below is what each semester will teach. Open a semester (or run Autopilot) to give it its section and courses; students admitted later join it automatically.</p>
          </div>
        )}

        {shown.map((sem, idx) => {
          const cols = 8 + sem.days.length + (canManage ? 1 : 0);
          const students = sem.sections.reduce((n, x) => n + x.students, 0);
          if (!sem.sections.length) {
            const credits = sem.curriculum.reduce((n, c) => n + (Number(c.creditHours) || 0), 0);
            return (
              <section key={sem.number} className="tts-semblock is-plan no-print" style={{ '--i': idx }} aria-label={`Semester ${sem.roman} (not opened)`}>
                <div className="tts-semhead">
                  <span className="tts-roman">{sem.roman}</span>
                  <div className="tts-semtitle">
                    <strong>Semester {sem.roman} <span className="tts-tag">Not opened this term</span></strong>
                    <small>{sem.curriculum.length ? `${plural(sem.curriculum.length, 'course', 'courses')} · ${credits} credit hours in the curriculum` : 'No curriculum course for this semester yet'}</small>
                  </div>
                  {canOpen && sem.curriculum.length > 0 && (
                    <button type="button" className="tts-open" onClick={() => runAutopilot([sem.number])} disabled={busy}>
                      <FolderPlus size={15} /> Open Semester {sem.roman}
                    </button>
                  )}
                </div>
                {sem.curriculum.length > 0 ? (
                  <ul className="tts-plan">
                    {sem.curriculum.map((c, k) => (
                      <li key={`${c.code}-${k}`} className="tts-plan-card tts-3d" style={{ '--k': k }} {...tilt}>
                        <BookOpen size={15} aria-hidden="true" />
                        <span><b>{c.title}</b><small>{c.code}{c.creditHours != null ? ` · ${c.creditHours} cr` : ''} · {c.type}</small></span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="tts-plan-none">Add courses to semester {sem.number} on the Curriculum page first.</p>}
              </section>
            );
          }
          return (
            <section key={sem.number} className="tts-semblock" style={{ '--i': idx }} aria-label={`Semester ${sem.roman}`}>
              <div className="tts-semhead">
                <span className="tts-roman">{sem.roman}</span>
                <div className="tts-semtitle">
                  <strong>Semester {sem.roman}</strong>
                  <small>{`${plural(sem.rows.length, 'class', 'classes')} · ${plural(students, 'student', 'students')}`}</small>
                </div>
                <div className="tts-secs">
                  {sem.sections.map((x) => {
                    const over = x.students > x.maxCapacity;
                    const others = sem.sections.filter((y) => y._id !== x._id && y.shift === x.shift);
                    return (
                      <div key={x._id} className={`tts-sec ${over ? 'is-over' : ''}`}>
                        <span className="tts-sec-name">{x.name}</span>
                        <span className="tts-sec-meta" title={over ? `More students than the section capacity (${x.maxCapacity}): consider dividing it` : `Capacity ${x.maxCapacity}`}>{x.students}/{x.maxCapacity} · {x.shift}</span>
                        {canRename && (
                          <button type="button" className="no-print" onClick={() => setRenaming({ section: x, suggested: defaultSectionName(program.code, sem.number) })} title={`Rename ${x.name}`}><Pencil size={12} /> Rename</button>
                        )}
                        {canSplit && x.students > 1 && (
                          <button type="button" className="no-print" onClick={() => setDividing(x)} title={`Divide ${x.name} into two sections`}><Scissors size={13} /> Divide</button>
                        )}
                        {canJoin && others.length > 0 && (
                          <button type="button" className="no-print" onClick={() => setJoining({ section: x, others, suggested: defaultSectionName(program.code, sem.number) })} title={`Join ${x.name} into another section`}><Combine size={13} /> Join</button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
              {sem.sections.length > 0 && (
                <div className="tts-scroll">
                  <table className="tts-table">
                    <thead>
                      <tr className="tts-colhead">
                        <th className="w-sr">Sr#</th><th>Class Title</th><th className="w-course">Course Title</th><th>Merger</th><th>Instructor</th>
                        <th>Room</th><th>Semester</th><th>Strength</th>
                        {sem.days.map((d) => <th key={d.day} className="w-day">{d.name}</th>)}
                        {canManage && <th className="no-print w-act">Edit</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {!sem.rows.length && (
                        <tr className="tts-empty"><td colSpan={canManage ? cols - 1 : cols}>No course is offered to {sem.sections.map((x) => x.name).join(', ')} yet. Add courses to semester {sem.number} on the Curriculum page.</td>{canManage && <td className="no-print" />}</tr>
                      )}
                      {sem.rows.map((r) => {
                        const s = r.schedule;
                        const canEdit = canManage && !!r.teacher;
                        return (
                          <tr key={`${r.offeringId}-${r.sectionId}`} className={`tts-row is-${r.status}`}>
                            <td className="w-sr">{r.sr}</td>
                            <td className="nowrap" data-label="Class" title={r.section}>{r.classTitle}<span className="tts-sub">{r.section}</span></td>
                            <td className="w-course" data-label="Course">{r.course.title}<span className="tts-sub">{r.course.code}{r.course.creditHours != null ? ` · ${r.course.creditHours} cr` : ''} <StatusChip row={r} /></span></td>
                            <td data-label="Merger" className={r.merged ? '' : 'is-blank'}>{r.merged ? (
                              <span title={`Merged class ${r.merged.code}: ${r.merged.total} students together`}>
                                {r.merged.partners.join(', ') || '—'}<span className="tts-sub"><span className="mrg-badge">{r.merged.code}</span></span>
                              </span>
                            ) : ''}</td>
                            <td data-label="Instructor">{r.teacher ? r.teacher.name : canAllocate ? (
                              <select className="feham-field tts-select no-print" aria-label={`Teacher for ${r.course.code} ${r.section}`} defaultValue="" disabled={busy} onChange={(e) => assign(r, e.target.value)}>
                                <option value="">Assign…</option>
                                {teachers.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                              </select>
                            ) : <span className="tts-warn">Not allocated</span>}</td>
                            <td className={`nowrap ${s?.room ? '' : 'is-blank'}`} data-label="Room">{s?.room?.roomNumber || ''}</td>
                            <td className="center" data-label="Semester">{sem.roman}</td>
                            <td className="center" data-label="Strength">{r.strength}</td>
                            {sem.days.map((d) => (
                              <td key={d.day} data-label={d.name} className={`w-day ${s && s.day === d.day ? `tts-slot ${s.published ? 'is-pub' : 'is-draft'}` : ''}`}>
                                {s && s.day === d.day ? (
                                  canEdit ? (
                                    <button type="button" className="tts-slot-btn" onClick={() => onEdit(r)} title={`${SHORT[d.day]} ${s.time}, room ${s.room?.roomNumber || '-'}${s.viaHost ? ' (shared merged-class slot)' : ''}. Click to move.`}>{s.time}</button>
                                  ) : <span className="tts-slot-txt">{s.time}</span>
                                ) : ''}
                              </td>
                            ))}
                            {canManage && (
                              <td className="no-print w-act">
                                <div className="tts-rowact">
                                  {canEdit ? (
                                    <button type="button" onClick={() => onEdit(r)} title={s ? 'Move this class' : 'Schedule this class'} aria-label={s ? `Move ${r.course.code}` : `Schedule ${r.course.code}`}>
                                      {s ? <Pencil size={14} /> : <CalendarPlus size={14} />}
                                    </button>
                                  ) : <span className="tts-warn" title="Assign a teacher first">—</span>}
                                  {s && !s.viaHost && <button type="button" onClick={() => remove(r)} title="Remove from the timetable" aria-label={`Remove ${r.course.code}`}><Trash2 size={14} /></button>}
                                  {r.merged && canMerge && <button type="button" onClick={() => unmerge(r)} title={`Unmerge ${r.merged.code}`} aria-label={`Unmerge ${r.merged.code}`}><Unlink size={14} /></button>}
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}

      </div>

      {dividing && (
        <DivideSectionModal
          section={dividing}
          canAllocate={canAllocate}
          onClose={() => setDividing(null)}
          onDone={(r) => { setDividing(null); flash(`${r.section.name} (${r.section.students}) and ${r.newSection.name} (${r.newSection.students}) are now separate sections`); refresh(); onSectionsChanged?.(); }}
        />
      )}
      {joining && (
        <JoinSectionModal
          section={joining.section}
          others={joining.others}
          suggestedName={joining.suggested}
          onClose={() => setJoining(null)}
          onDone={(r) => { setJoining(null); flash(`${r.removed.name} joined into ${r.section.name}: ${r.students} student(s) moved, ${r.coursesJoined} course(s) now taught once`); refresh(); onSectionsChanged?.(); }}
        />
      )}
      {renaming && (
        <RenameSectionModal
          section={renaming.section}
          suggestedName={renaming.suggested}
          onClose={() => setRenaming(null)}
          onDone={(r) => { setRenaming(null); flash(`${r.from} is now ${r.to}`); refresh(); onSectionsChanged?.(); }}
        />
      )}

      {printing && (
        <PrintDialog
          semesters={semesters}
          program={program}
          termName={termName}
          focus={focus}
          onClose={() => setPrinting(false)}
          run={async (kind, list, layout) => {
            const p = { semesterId, programId, semesters: list.length ? list : 'all', layout };
            if (kind === 'pdf') await tt.downloadSheetPdf(p); else await tt.printSheetPdf(p);
          }}
        />
      )}

      {autoResult && (
        <AutopilotResult
          r={autoResult}
          onClose={() => setAutoResult(null)}
          onDetails={autoResult.steps.generate ? () => { setResult(autoResult.steps.generate); setAutoResult(null); } : null}
        />
      )}

      {result && (
        <Modal
          title="Auto-generate result"
          subtitle={`${result.merges.merged.length} merged class(es) · ${result.scheduled.length} class(es) placed as drafts${result.alreadyScheduled ? ` · ${result.alreadyScheduled} already had a slot` : ''}. Check the sheet, change what you want, then Publish.`}
          onClose={() => setResult(null)}
          wide
        >
          {result.merges.note && <p className="text-sm text-amber-700 mb-3">{result.merges.note}</p>}
          {result.merges.merged.length > 0 && (
            <section className="mb-4">
              <h3 className="tts-h3"><Link2 size={15} /> Merged automatically (same course, same teacher)</h3>
              <ul className="tts-list">
                {result.merges.merged.map((m) => (
                  <li key={m._id}><span className="mrg-badge">{m.code}</span> <strong>{m.course.code} {m.course.title}</strong> · {m.teacher} · {m.sections.map((x) => x.section).join(' + ')} · {m.students} students</li>
                ))}
              </ul>
            </section>
          )}
          {result.merges.suggestions.length > 0 && (
            <section className="mb-4">
              <h3 className="tts-h3">Can be merged: same course, different teachers ({result.merges.suggestions.length})</h3>
              <p className="text-xs tdash-muted mb-2">Pick the teacher who will take the combined class. The other teacher(s) are taken off this course. Nothing changes until you choose.</p>
              <ul className="tts-list">
                {result.merges.suggestions.map((s, i) => (
                  <li key={i} className="tts-sugg">
                    <div><strong>{s.course.code} {s.course.title}</strong> · {s.students} students
                      <span className="tts-sub">{s.offerings.map((o) => `${o.section} (${o.teacher?.name || 'no teacher'}, ${o.students})`).join(' + ')}</span>
                    </div>
                    {canMerge && canAllocate ? (
                      <select className="feham-field tts-select" defaultValue="" disabled={busy} aria-label={`Teacher for merged ${s.course.code}`} onChange={(e) => acceptSuggestion(s, e.target.value)}>
                        <option value="">Merge under…</option>
                        {s.teachers.map((x) => <option key={x._id} value={x._id}>{x.name}</option>)}
                      </select>
                    ) : <span className="text-xs tdash-muted">Needs merged-class and allocation rights</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {result.scheduled.length > 0 && (
            <section className="mb-4">
              <h3 className="tts-h3">Placed as drafts ({result.scheduled.length})</h3>
              <DataTable
                rows={result.scheduled.map((r) => ({ ...r, _id: r.offeringId }))}
                columns={[
                  { key: 'label', label: 'Course', render: (r) => <span>{r.label}<span className="block text-xs text-gray-500">{r.sections}</span></span> },
                  { key: 'teacher', label: 'Teacher' },
                  { key: 'when', label: 'When', render: (r) => `${r.day} ${r.time}` },
                  { key: 'room', label: 'Room', render: (r) => `${r.room} (${r.capacity} seats for ${r.students})` },
                ]}
              />
            </section>
          )}
          {(result.skipped.length > 0 || result.merges.skipped.length > 0) && (
            <section>
              <h3 className="tts-h3">Not placed ({result.skipped.length + result.merges.skipped.length})</h3>
              <ul className="tts-list">
                {result.merges.skipped.map((r, i) => <li key={`m${i}`}><strong>{r.course.code} {r.course.title}</strong> <span className="text-gray-500">{r.sections.join(' + ')}</span>: not merged — {r.reason}</li>)}
                {result.skipped.map((r) => <li key={r.offeringId}><strong>{r.label}</strong> <span className="text-gray-500">{r.sections}</span>: {r.reason}</li>)}
              </ul>
            </section>
          )}
          {!result.scheduled.length && !result.skipped.length && !result.merges.merged.length && !result.merges.suggestions.length && (
            <p className="text-sm text-gray-600">Nothing to do: every class of this program already has its weekly slot.</p>
          )}
        </Modal>
      )}
    </div>
  );
}

/** What the autopilot did, step by step. */
function AutopilotResult({ r, onClose, onDetails }) {
  const { open, teachers, generate } = r.steps;
  const cards = [
    open && { icon: FolderPlus, title: 'Semesters opened', value: open.opened.length, note: open.denied || (open.opened.length ? open.opened.map((x) => `${x.section.name} (${x.courses} ${x.courses === 1 ? 'course' : 'courses'})`).join(', ') : 'None needed') },
    teachers && { icon: UserCheck, title: 'Teachers assigned', value: teachers.assigned.length, note: teachers.denied || (teachers.unassigned.length ? `${teachers.unassigned.length} course(s) still need one` : 'Every course has a teacher') },
    generate && { icon: CalendarClock, title: 'Classes placed', value: generate.scheduled.length, note: `${generate.merges.merged.length} merged · ${generate.skipped.length} not placed${generate.alreadyScheduled ? ` · ${generate.alreadyScheduled} already had a slot` : ''}` },
  ].filter(Boolean);
  return (
    <Modal title={`Autopilot done: ${r.program.code}, ${r.term.name}`} subtitle="Everything new is a draft. Check the sheet, change what you want, then Publish." onClose={onClose} wide>
      <div className="tts-ap-cards">
        {cards.map((c, i) => {
          const Icon = c.icon;
          return (
            <div key={c.title} className="tts-ap-card tts-3d" style={{ '--k': i }} {...tilt}>
              <span className="tts-ap-ico"><Icon size={18} /></span>
              <b>{c.value}</b>
              <strong>{c.title}</strong>
              <small>{c.note}</small>
            </div>
          );
        })}
      </div>
      {teachers?.assigned.length > 0 && (
        <section className="mt-4">
          <h3 className="tts-h3"><UserCheck size={15} /> Assigned ({teachers.assigned.length})</h3>
          <ul className="tts-list tts-ap-list">
            {teachers.assigned.map((a) => <li key={a.offeringId}><strong>{a.code}</strong> {a.title} <span className="text-gray-500">{a.section}</span> → {a.teacher.name}{a.matched.length ? <span className="tts-sub">Specialty match: {a.matched.join(', ')}</span> : null}</li>)}
          </ul>
        </section>
      )}
      {teachers?.unassigned.length > 0 && (
        <section className="mt-4">
          <h3 className="tts-h3">Still without a teacher ({teachers.unassigned.length})</h3>
          <ul className="tts-list tts-ap-list">
            {teachers.unassigned.map((a) => <li key={a.offeringId}><strong>{a.code}</strong> {a.title} <span className="text-gray-500">{a.section}</span>: {a.reason}</li>)}
          </ul>
        </section>
      )}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {onDetails && <button type="button" className="tdash-btn-ghost" onClick={onDetails}><Layers size={15} /> Timetable details</button>}
        <button type="button" className="tdash-btn-primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

/** Choose the semesters (one, several or all), then download the PDF or print it. */
function PrintDialog({ semesters, program, termName, focus, onClose, run }) {
  const opened = semesters.filter((s) => s.sections.length);
  const [picked, setPicked] = useState(() => (focus !== 'all' && opened.some((s) => s.number === focus) ? [focus] : []));
  const [layout, setLayout] = useState('pages');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const all = !picked.length;
  const list = all ? opened : opened.filter((s) => picked.includes(s.number));
  const classes = list.reduce((n, s) => n + s.rows.length, 0);
  const toggle = (n) => setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n].sort((a, b) => a - b)));

  async function go(kind) {
    setBusy(kind);
    setError('');
    try { await run(kind, picked, layout); if (kind === 'pdf') onClose(); } catch (e) { setError(e.message); } finally { setBusy(''); }
  }

  return (
    <Modal title="Print or download the timetable" subtitle={`${program.code} · ${program.name} — ${termName}. A4, with the Feham header.`} onClose={onClose} wide>
      {error && <ErrorState message={error} />}
      <div className="tpd">
        <div className="tpd-pick" role="group" aria-label="Semesters to include">
          <button type="button" className={`tpd-tile tts-3d is-all ${all ? 'is-on' : ''}`} onClick={() => setPicked([])} aria-pressed={all} {...tilt}>
            <b>All</b><small>{opened.length} semester{opened.length === 1 ? '' : 's'}</small>
          </button>
          {semesters.map((s) => {
            const on = picked.includes(s.number);
            return (
              <button key={s.number} type="button" disabled={!s.sections.length} aria-pressed={on} onClick={() => toggle(s.number)} className={`tpd-tile tts-3d ${on ? 'is-on' : ''}`} {...tilt}
                title={s.sections.length ? `${s.rows.length} classes` : 'Not opened this term'}>
                <b>{s.roman}</b><small>{s.sections.length ? `${s.rows.length} class${s.rows.length === 1 ? '' : 'es'}` : 'not opened'}</small>
              </button>
            );
          })}
          <fieldset className="tpd-layout">
            <legend>Layout</legend>
            <label><input type="radio" name="tpd-layout" checked={layout === 'pages'} onChange={() => setLayout('pages')} /> <span><b>Normal size</b><small>Up to 3 semesters on a landscape page, easy to read</small></span></label>
            <label><input type="radio" name="tpd-layout" checked={layout === 'one'} onChange={() => setLayout('one')} /> <span><b>Everything on one page</b><small>Shrinks the chosen semesters to one A4 page</small></span></label>
          </fieldset>
        </div>
        <div className="tpd-preview" aria-hidden="true">
          <div className="tpd-page">
            <div className="tpd-page-head"><span /><i /><i /></div>
            <div className="tpd-page-band" />
            {list.slice(0, 3).map((s) => (
              <div key={s.number} className="tpd-page-sem"><em>{s.roman}</em><span />{Array.from({ length: Math.min(4, Math.max(1, s.rows.length)) }, (_, k) => <span key={k} className="row" />)}</div>
            ))}
          </div>
          <p><strong>{all ? 'All opened semesters' : `Semester ${list.map((s) => s.roman).join(', ')}`}</strong><br />{list.length} semester{list.length === 1 ? '' : 's'} · {classes} class{classes === 1 ? '' : 'es'} · {layout === 'one' || list.length <= 3 ? '1 page' : `about ${Math.ceil(list.length / 3)} pages`}</p>
        </div>
      </div>
      <p className="text-xs tdash-muted mt-3">A semester is never cut in half when it fits on a page. Published classes are shaded green, drafts amber.</p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="tdash-btn-ghost" onClick={() => go('print')} disabled={!!busy || !list.length}>{busy === 'print' ? <Loader2 size={15} className="tts-spin" /> : <Printer size={15} />} Print</button>
        <button type="button" className="tdash-btn-primary" onClick={() => go('pdf')} disabled={!!busy || !list.length}>{busy === 'pdf' ? <Loader2 size={15} className="tts-spin" /> : <FileDown size={15} />} Download PDF</button>
      </div>
    </Modal>
  );
}
