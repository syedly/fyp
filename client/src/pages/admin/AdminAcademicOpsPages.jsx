import { useCallback, useEffect, useState } from 'react';
import {
  AcademicShell, PageHead, Toast, useFlash, Toolbar, StatusPill, DataTable,
  Modal, Field, FormGrid, FormActions, PrimaryAdd, RowActions, labelOf, selectValue,
  ErrorState, Pager,
} from '../../components/admin/AcademicUI';
import { useCrudList, usePagedList } from '../../hooks/useCrudList';
import * as api from '../../lib/academicStore';
import * as ta from '../../lib/teacherAssignmentStore';
import { useAuth } from '../../context/AuthContext';
import { DivideSectionModal, JoinSectionModal, defaultSectionName } from '../../components/admin/SectionDivide';

/** Holidays / prep days <-> "YYYY-MM-DD Name" lines. */
function daysText(list) {
  return (list || []).map((h) => `${dateInput(h.date)} ${h.name || ''}`.trim()).join('\n');
}
function parseDays(text) {
  return String(text || '').split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const [date, ...name] = line.split(/\s+/);
    return { date, name: name.join(' ') || undefined };
  }).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date));
}

function dateInput(v) {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/* Terms (sessions): one Fall or Spring term. Fall 2027 = F27 (Sep–Jan), Spring 2028 = S28 (Feb–Jun); the same academic year
   2027–2028. Every program semester 1–8 runs inside it, so there is no separate semester step. */
const LETTER = { Fall: 'F', Spring: 'S' };
function seasonPreview(season, year) {
  const y = Number(year);
  if (!LETTER[season] || !y) return { id: '', name: '', academic: '' };
  const start = season === 'Fall' ? y : y - 1;
  return { id: `${LETTER[season]}${String(y % 100).padStart(2, '0')}`, name: `${season} ${y}`, academic: `${start}–${start + 1}` };
}
/** Standard dates (the Super Admin can change the months in Term calendar): Fall Sep–Jan, Spring Feb–Jun. */
function defaultDates(season, year) {
  const y = Number(year);
  return season === 'Spring'
    ? { startDate: `${y}-02-01`, endDate: `${y}-06-30` }
    : { startDate: `${y}-09-01`, endDate: `${y + 1}-01-31` };
}
function termYears(extra) {
  const now = new Date().getFullYear();
  const list = [];
  for (let y = now - 2; y <= now + 5; y += 1) list.push(y);
  if (extra && !list.includes(Number(extra))) list.push(Number(extra));
  return list.sort();
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function AdminSessionsManagePage() {
  const { toast, flash } = useFlash();
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listSessions(), []);
  const { items, loading, error, load } = useCrudList(loader);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const { can } = useAuth();
  const canEdit = can('admin.sessions.edit');
  const [generating, setGenerating] = useState(false);
  const [cal, setCal] = useState(null); // term-calendar settings modal
  async function generate() {
    setGenerating(true);
    try {
      const r = await api.generateTerms(2);
      flash(r.items.length ? `Created ${r.items.map((x) => x.name).join(', ')} (Upcoming — review and activate them)` : 'Those terms already exist');
      load();
    } catch (err) { flash(err.message, 'error'); } finally { setGenerating(false); }
  }
  async function act(row, action, extra) {
    try { await api.sessionAction(row._id, action, extra); flash('Done'); load(); } catch (err) { flash(err.message, 'error'); }
  }
  function activate(row) {
    const active = items.filter((s) => s.status === 'Active' && s._id !== row._id).map((s) => s.name);
    const warning = active.length
      ? `${active.join(' and ')} ${active.length > 1 ? 'are' : 'is'} active now. Activating ${row.name} adds one more active term; normally the current term is ended first with "End session".\n\nActivate ${row.name} anyway?`
      : `Activate ${row.name}? It becomes the current term.`;
    if (window.confirm(warning)) act(row, 'activate');
  }
  async function openCalendar() {
    try {
      const { settings } = await api.getSystemSettings();
      const c = settings.termCalendar || {};
      setCal({
        fall: { startMonth: 9, startDay: 1, endMonth: 1, endDay: 31, ...(c.fall || {}) }, spring: { startMonth: 2, startDay: 1, endMonth: 6, endDay: 30, ...(c.spring || {}) },
        autoGenerate: !!c.autoGenerate, generateAhead: c.generateAhead || 2,
        improvement: { enabled: true, maxAttempts: 1, resultPolicy: 'best', maxEligibleGradePoints: 3.5, ...(settings.improvementPolicy || {}) },
      });
    } catch (err) { flash(err.message, 'error'); }
  }
  async function saveCalendar(e) {
    e.preventDefault();
    try {
      const { improvement, ...termCalendar } = cal;
      await api.saveSystemSettings({ termCalendar, improvementPolicy: improvement });
      flash('Saved'); setCal(null);
    } catch (err) { flash(err.message, 'error'); }
  }
  // End of session: preview → confirm → result (students move to the next semester of the next session).
  const [ending, setEnding] = useState(null); // { row, preview?, result?, busy?, error? }

  async function openEnd(row) {
    setEnding({ row, busy: true });
    try {
      const preview = await api.sessionRolloverPreview(row._id);
      setEnding({ row, preview });
    } catch (err) { setEnding({ row, error: err.message }); }
  }
  async function confirmEnd() {
    setEnding((e) => ({ ...e, busy: true, error: '' }));
    try {
      const result = await api.rolloverSession(ending.row._id);
      setEnding((e) => ({ ...e, busy: false, result }));
      load();
    } catch (err) { setEnding((e) => ({ ...e, busy: false, error: err.message })); }
  }

  function open(row) {
    if (row) {
      const t = row.term || {};
      setEditing(row);
      setForm({
        season: row.season || (/spring/i.test(row.name) ? 'Spring' : 'Fall'),
        year: row.year || (row.season === 'Spring' ? (row.startYear || 0) + 1 : row.startYear) || new Date(row.startDate).getFullYear(),
        description: row.description || '',
        admissionStatus: row.admissionStatus || 'Closed',
        startDate: dateInput(row.startDate),
        endDate: dateInput(row.endDate),
        status: row.status,
        registrationStart: dateInput(t.registrationStart),
        registrationEnd: dateInput(t.registrationEnd),
        totalWeeks: t.totalWeeks || 14,
        midtermEndWeek: t.midtermEndWeek || 7,
        classesStart: dateInput(t.classesStart),
        finalClassesStart: dateInput(t.finalClassesStart),
        midtermExamStart: dateInput(t.midtermExamStart),
        midtermExamEnd: dateInput(t.midtermExamEnd),
        finalExamStart: dateInput(t.finalExamStart),
        finalExamEnd: dateInput(t.finalExamEnd),
        // Holidays announced on the University Calendar are changed there; they are only listed here.
        announced: (t.holidays || []).filter((h) => h.eventId),
        holidaysText: daysText((t.holidays || []).filter((h) => !h.eventId)),
        prepText: daysText(t.prepDays),
      });
      return;
    }
    const month = new Date().getMonth();
    const season = month >= 1 && month <= 6 ? 'Spring' : 'Fall';
    const year = new Date().getFullYear();
    setEditing('new');
    setForm({ season, year, description: '', admissionStatus: 'Closed', ...defaultDates(season, year), status: 'Upcoming', totalWeeks: 14, midtermEndWeek: 7, classesStart: '', finalClassesStart: '', holidaysText: '', prepText: '' });
  }

  // Changing the season or year moves the dates to the usual ones while adding (editing keeps what was set).
  function pick(patch) {
    const next = { ...form, ...patch };
    set(editing === 'new' ? { ...patch, ...defaultDates(next.season, next.year) } : patch);
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const { holidaysText, prepText, announced, ...rest } = form;
      const body = { ...rest, year: Number(rest.year), holidays: parseDays(holidaysText), prepDays: parseDays(prepText) };
      if (editing === 'new') await api.createSession(body);
      else await api.updateSession(editing._id, body);
      flash('Saved');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const preview = seasonPreview(form.season, form.year);
  const dates = editing ? teachingDates(form) : null;
  return (
    <AcademicShell>
      <PageHead
        title="Academic Sessions"
        subtitle="Each session is one Fall (F, Sep–Jan) or Spring (S, Feb–Jun) term, e.g. Fall 2027 = F27, Spring 2028 = S28. All program semesters (1–8) run inside it; set its weeks, exams and holidays here."
        actions={(
          <>
            {can('admin.settings.edit') && <button type="button" className="tdash-btn-ghost" onClick={openCalendar}>Term calendar</button>}
            {can('admin.sessions.create') && <button type="button" className="tdash-btn-ghost" onClick={generate} disabled={generating}>{generating ? 'Generating…' : 'Generate next terms'}</button>}
            {can('admin.sessions.create') && <PrimaryAdd label="Add Session" onClick={() => open()} />}
          </>
        )}
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        empty={<p className="tdash-muted text-sm text-center py-8">No sessions yet. Add Fall or Spring, or generate the next terms.</p>}
        columns={[
          { key: 'sessionId', label: 'ID', render: (r) => <strong>{r.sessionId}</strong> },
          { key: 'name', label: 'Session' },
          { key: 'dates', label: 'Dates', render: (r) => `${dateInput(r.startDate)} → ${dateInput(r.endDate)}` },
          { key: 'exams', label: 'Classes and exams', render: (r) => {
            const p = r.term?.plan;
            if (!p) return <span className="tdash-muted">Not set</span>;
            return (
              <>
                <div>Classes {p.classesStart}</div>
                <div>Mid {p.midterm.start}{p.midterm.planned && <span className="tdash-muted"> (planned)</span>}</div>
                <div>Classes again {p.finalClassesStart}</div>
                <div>Final {p.final.start}{p.final.planned && <span className="tdash-muted"> (planned)</span>}</div>
                {p.problems.map((m) => <div key={m} className="text-xs text-red-700">{m}</div>)}
                {p.notes.map((m) => <div key={m} className="text-xs text-amber-700">{m}</div>)}
              </>
            );
          } },
          { key: 'use', label: 'Sections / Offerings', render: (r) => (r.term ? `${r.term.sections} / ${r.term.offerings}` : '—') },
          {
            key: 'status',
            label: 'Status',
            render: (r) => (
              <>
                <StatusPill status={r.status} />
                {r.generated && r.status === 'Upcoming' && <div className="tdash-muted text-xs mt-0.5">Generated — review, then activate</div>}
                <div className="tdash-muted text-xs mt-0.5">Admissions {r.admissionStatus === 'Open' ? 'open' : 'closed'}</div>
                {r.rolledOverAt && <div className="tdash-muted text-xs mt-0.5" title={r.rolloverSummary ? `${r.rolloverSummary.promoted} student(s) moved to ${r.rolloverSummary.next}` : ''}>Ended · students moved on</div>}
                {!r.rolledOverAt && r.season && <div className="tdash-muted text-xs mt-0.5">Students move on after {dateInput(r.endDate)}</div>}
              </>
            ),
          },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                {canEdit && <button type="button" className="afac-view" onClick={() => open(r)}>Edit</button>}
                {canEdit && r.status === 'Upcoming' && <button type="button" className="tdash-btn-ghost" onClick={() => activate(r)}>Activate</button>}
                {canEdit && r.status === 'Upcoming' && <button type="button" className="tdash-btn-ghost" onClick={() => { const d = window.prompt('Postpone by how many days? (negative brings it forward)', '14'); if (d) act(r, 'postpone', { days: Number(d) }); }}>Postpone</button>}
                {canEdit && r.status === 'Active' && !r.rolledOverAt && <button type="button" className="tdash-btn-ghost" onClick={() => act(r, 'deactivate')}>Deactivate</button>}
                {canEdit && ['Upcoming', 'Active'].includes(r.status) && <button type="button" className="tdash-btn-ghost" onClick={() => { if (window.confirm(`Cancel ${r.name}? It stays in the history.`)) act(r, 'cancel'); }}>Cancel term</button>}
                {canEdit && r.season && !r.rolledOverAt && (
                  <button type="button" className="tdash-btn-ghost" onClick={() => openEnd(r)} title="End this session now and move its students to the next semester">End session</button>
                )}
                {can('admin.sessions.delete') && (
                  <button
                    type="button"
                    className="tdash-btn-ghost"
                    onClick={async () => {
                      if (!window.confirm(`Delete ${r.name}? A session that already has sections or offerings is archived instead.`)) return;
                      try {
                        const res = await api.deleteSession(r._id);
                        flash(res.archived ? res.message : 'Deleted');
                        load();
                      } catch (err) { flash(err.message, 'error'); }
                    }}
                  >
                    Delete
                  </button>
                )}
              </RowActions>
            ),
          },
        ]}
      />
      {cal && (
        <Modal title="Term calendar & improvement rules" onClose={() => setCal(null)}>
          <form onSubmit={saveCalendar}>
            {['fall', 'spring'].map((k) => (
              <div key={k} className="mb-3">
                <p className="text-sm font-semibold mb-1">{k === 'fall' ? 'Fall (F)' : 'Spring (S)'} — standard months</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[['startMonth', 'Starts in'], ['endMonth', 'Ends in']].map(([f, label]) => (
                    <label key={f} className="text-xs">{label}
                      <select className="feham-field" value={cal[k][f]} onChange={(e) => setCal({ ...cal, [k]: { ...cal[k], [f]: Number(e.target.value) } })}>
                        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                      </select>
                    </label>
                  ))}
                  {[['startDay', 'Start day'], ['endDay', 'End day']].map(([f, label]) => (
                    <label key={f} className="text-xs">{label}
                      <input className="feham-field" type="number" min="1" max="31" value={cal[k][f]} onChange={(e) => setCal({ ...cal, [k]: { ...cal[k], [f]: Number(e.target.value) } })} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <label className="flex items-center gap-2 text-sm mb-1"><input type="checkbox" checked={cal.autoGenerate} onChange={(e) => setCal({ ...cal, autoGenerate: e.target.checked })} /> Create upcoming terms automatically (they stay Upcoming until you activate them)</label>
            <label className="text-xs block mb-3">Keep this many future terms ready
              <input className="feham-field" type="number" min="1" max="6" value={cal.generateAhead} onChange={(e) => setCal({ ...cal, generateAhead: Number(e.target.value) })} />
            </label>
            <p className="text-sm font-semibold mb-1">Improvement subjects</p>
            <label className="flex items-center gap-2 text-sm mb-2"><input type="checkbox" checked={cal.improvement.enabled} onChange={(e) => setCal({ ...cal, improvement: { ...cal.improvement, enabled: e.target.checked } })} /> Students may improve a passed subject</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label className="text-xs">Max improvement attempts
                <input className="feham-field" type="number" min="1" max="5" value={cal.improvement.maxAttempts} onChange={(e) => setCal({ ...cal, improvement: { ...cal.improvement, maxAttempts: Number(e.target.value) } })} />
              </label>
              <label className="text-xs">Result counted
                <select className="feham-field" value={cal.improvement.resultPolicy} onChange={(e) => setCal({ ...cal, improvement: { ...cal.improvement, resultPolicy: e.target.value } })}>
                  <option value="best">Best of all attempts</option>
                  <option value="latest">Latest attempt</option>
                </select>
              </label>
              <label className="text-xs">Eligible below grade points
                <input className="feham-field" type="number" step="0.1" min="0" max="4" value={cal.improvement.maxEligibleGradePoints} onChange={(e) => setCal({ ...cal, improvement: { ...cal.improvement, maxEligibleGradePoints: Number(e.target.value) } })} />
              </label>
            </div>
            <FormActions onCancel={() => setCal(null)} saving={false} />
          </form>
        </Modal>
      )}
      {ending && (
        <Modal title={ending.result ? `${ending.row.name} ended` : `End ${ending.row.name}?`} onClose={() => setEnding(null)}>
          {ending.error && <p className="text-sm text-red-700 mb-2">{ending.error}</p>}
          {ending.busy && !ending.preview && <p className="tdash-muted text-sm">Checking the students…</p>}
          {ending.preview && !ending.result && (
            <>
              <p className="text-sm mb-2">Every student of this session moves up one semester in <strong>{ending.preview.next.name}</strong> ({ending.preview.next.sessionId}) and gets that semester&apos;s courses. This also happens by itself after the end date ({dateInput(ending.row.endDate)}).</p>
              <dl className="struct-facts">
                <div><dt>Students</dt><dd>{ending.preview.students}</dd></div>
                <div><dt>Move to next semester</dt><dd>{ending.preview.promote}</dd></div>
                <div><dt>In final semester</dt><dd>{ending.preview.finalSemester}</dd></div>
              </dl>
              <p className="tdash-muted text-xs mb-3">Their current courses are kept as completed. Final-semester students stay for graduation (Students → Academic Records). {ending.preview.next.name} is created if it does not exist yet. This cannot be undone.</p>
              <div className="flex justify-end gap-2">
                <button type="button" className="tdash-btn-ghost" onClick={() => setEnding(null)}>Cancel</button>
                <button type="button" className="tdash-btn-primary" onClick={confirmEnd} disabled={ending.busy}>{ending.busy ? 'Moving students…' : 'End session & move students'}</button>
              </div>
            </>
          )}
          {ending.result && (
            <>
              <dl className="struct-facts">
                <div><dt>Moved to next semester</dt><dd>{ending.result.promoted}</dd></div>
                <div><dt>In final semester</dt><dd>{ending.result.finalSemester}</dd></div>
                <div><dt>Now running</dt><dd>{ending.result.next}{ending.result.nextCreated ? ' (created)' : ''}</dd></div>
              </dl>
              {ending.result.items?.length > 0 && (
                <ul className="struct-list mb-2">
                  {ending.result.items.slice(0, 30).map((s) => <li key={s._id}>{s.name}<span>Semester {s.semester}</span><em>{s.section}</em></li>)}
                </ul>
              )}
              {ending.result.problems?.length > 0 && (
                <ul className="text-sm text-red-700 list-disc pl-5 mb-2">
                  {ending.result.problems.map((pr) => <li key={pr.name}>{pr.name}: {pr.reason}</li>)}
                </ul>
              )}
              <p className="tdash-muted text-xs mb-3">New course offerings have no teacher yet: assign them under Assign Teachers, then run Auto-schedule in Timetable.</p>
              <div className="flex justify-end"><button type="button" className="tdash-btn-primary" onClick={() => setEnding(null)}>Done</button></div>
            </>
          )}
        </Modal>
      )}
      {editing && (
        <Modal title={editing === 'new' ? 'Add session' : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Session" required>
                <select className="feham-field" value={form.season} onChange={(e) => pick({ season: e.target.value })} required>
                  <option value="Fall">Fall</option>
                  <option value="Spring">Spring</option>
                </select>
              </Field>
              <Field label="Year" required>
                <select className="feham-field" value={form.year} onChange={(e) => pick({ year: Number(e.target.value) })} required>
                  {termYears(form.year).map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
              </Field>
              <div className="sm:col-span-2 stu-plan">
                <div className="flex flex-wrap justify-between items-center gap-2 text-sm"><strong className="text-[#1e2f4d]">{preview.name}</strong><span className="tdash-muted">Term code: <b className="text-[#0d8f84]">{preview.id}</b> · Academic year {preview.academic}</span></div>
              </div>
              <Field label="Admissions">
                <select className="feham-field" value={form.admissionStatus || 'Closed'} onChange={(e) => set({ admissionStatus: e.target.value })}>
                  <option value="Closed">Closed</option>
                  <option value="Open">Open</option>
                </select>
              </Field>
              <Field label="Description">
                <input className="feham-field" maxLength={500} value={form.description || ''} onChange={(e) => set({ description: e.target.value })} placeholder="Optional note" />
              </Field>
              <Field label="Start date" required>
                <input className="feham-field" type="date" value={form.startDate || ''} onChange={(e) => set({ startDate: e.target.value })} required />
              </Field>
              <Field label="End date" required>
                <input className="feham-field" type="date" value={form.endDate || ''} onChange={(e) => set({ endDate: e.target.value })} required />
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Upcoming'} onChange={(e) => set({ status: e.target.value })}>
                  <option>Upcoming</option>
                  <option>Active</option>
                  <option>Completed</option>
                  <option>Archived</option>
                  <option>Cancelled</option>
                </select>
              </Field>
              <Field label="Classes per course (one a week, normally 14)">
                <input className="feham-field" type="number" min="1" max="30" value={form.totalWeeks || 14} onChange={(e) => set({ totalWeeks: e.target.value })} />
              </Field>
              <Field label="Registration start">
                <input className="feham-field" type="date" value={form.registrationStart || ''} onChange={(e) => set({ registrationStart: e.target.value })} />
              </Field>
              <Field label="Registration end">
                <input className="feham-field" type="date" value={form.registrationEnd || ''} onChange={(e) => set({ registrationEnd: e.target.value })} />
              </Field>
              <Field label="Classes before the midterm exams (normally 7)">
                <input className="feham-field" type="number" min="1" max="29" value={form.midtermEndWeek || 7} onChange={(e) => set({ midtermEndWeek: e.target.value })} />
              </Field>
              <Field label="Regular classes begin on">
                <input className="feham-field" type="date" min={form.startDate} max={form.endDate} value={form.classesStart || ''} onChange={(e) => set({ classesStart: e.target.value })} />
              </Field>
              <div className="self-end sm:col-span-2">
                <button type="button" className="tdash-btn-ghost" disabled={!form.startDate} onClick={() => set(examWeeks(form))}>Fill the exam weeks</button>
                <p className="tdash-muted text-xs mt-1">Midterms in the week after class {dates.half}, finals in the week after class {dates.total}. An empty date uses the usual one: classes begin on the first day of the term, and again the day after the midterm exams.</p>
              </div>
              <Field label="Midterm exams from">
                <input className="feham-field" type="date" value={form.midtermExamStart || ''} onChange={(e) => set({ midtermExamStart: e.target.value })} />
              </Field>
              <Field label="Midterm exams to">
                <input className="feham-field" type="date" value={form.midtermExamEnd || ''} onChange={(e) => set({ midtermExamEnd: e.target.value })} />
              </Field>
              <Field label={`Last ${dates.total - dates.half} weeks of classes begin on`}>
                <input className="feham-field" type="date" min={form.midtermExamEnd || form.startDate} max={form.endDate} value={form.finalClassesStart || ''} onChange={(e) => set({ finalClassesStart: e.target.value })} />
              </Field>
              <Field label="They end on (worked out)">
                <input className="feham-field bg-[#f6f8fb]" readOnly aria-readonly="true" value={dates.classesEnd ? new Date(`${dates.classesEnd}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''} placeholder="Set the start date first" />
              </Field>
              <Field label="Final exams from">
                <input className="feham-field" type="date" value={form.finalExamStart || ''} onChange={(e) => set({ finalExamStart: e.target.value })} />
              </Field>
              <Field label="Final exams to">
                <input className="feham-field" type="date" value={form.finalExamEnd || ''} onChange={(e) => set({ finalExamEnd: e.target.value })} />
              </Field>
              <div className="sm:col-span-2 stu-plan text-sm" aria-live="polite">
                {dates.start ? <>Classes 1–{dates.half}: <strong>{dates.start}</strong> to <strong>{dates.firstEnd}</strong> · Classes {dates.half + 1}–{dates.total}: <strong>{dates.secondStart}</strong> to <strong>{dates.classesEnd}</strong>. Every course has one class a week, {dates.total} in all; no class falls in the midterm period.</> : 'Set the start date to see the teaching weeks.'}
              </div>
              <Field label="University holidays (one per line: YYYY-MM-DD Name)" className="sm:col-span-2">
                <textarea className="feham-field" rows={3} value={form.holidaysText || ''} onChange={(e) => set({ holidaysText: e.target.value })} placeholder="2027-03-23 Pakistan Day" />
                <span className="tdash-muted text-xs block mt-1">The classes of a holiday are cancelled and need a makeup.{form.announced?.length > 0 && ` Announced on the University Calendar (change them there): ${daysText(form.announced).split('\n').join(', ')}.`}</span>
              </Field>
              <Field label="Exam preparation days (one per line: YYYY-MM-DD Name)" className="sm:col-span-2">
                <textarea className="feham-field" rows={2} value={form.prepText || ''} onChange={(e) => set({ prepText: e.target.value })} placeholder="2027-02-20 Midterm preparation" />
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}

const plusDays = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/** The teaching weeks of the form's dates (the rule of the server's termPlan, which checks them again on save). */
function teachingDates({ startDate, classesStart, finalClassesStart, midtermExamStart, midtermExamEnd, totalWeeks, midtermEndWeek }) {
  const total = Number(totalWeeks) || 14;
  const half = Math.min(Number(midtermEndWeek) || 7, total);
  if (!startDate) return { total, half };
  const start = classesStart || startDate;
  const firstEnd = plusDays(start, half * 7 - 1);
  const midEnd = midtermExamStart ? midtermExamEnd || midtermExamStart : plusDays(firstEnd, 7);
  const secondStart = finalClassesStart || plusDays(midEnd > firstEnd ? midEnd : firstEnd, 1);
  return { total, half, start, firstEnd, secondStart, classesEnd: total > half ? plusDays(secondStart, (total - half) * 7 - 1) : firstEnd };
}

/** The usual exam weeks: one week right after the last class before each exam; the last weeks of classes follow the midterms. */
function examWeeks(form) {
  const { firstEnd } = teachingDates(form);
  const mid = { midtermExamStart: plusDays(firstEnd, 1), midtermExamEnd: plusDays(firstEnd, 7), finalClassesStart: plusDays(firstEnd, 8) };
  const { classesEnd } = teachingDates({ ...form, ...mid });
  return { ...mid, finalExamStart: plusDays(classesEnd, 1), finalExamEnd: plusDays(classesEnd, 7) };
}

export function AdminSectionsPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [dividing, setDividing] = useState(null);
  const [joining, setJoining] = useState(null);
  const [showClosed, setShowClosed] = useState(false);
  const [lookups, setLookups] = useState({});
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const loader = useCallback(() => api.listSections(), []);
  const { items, loading, error, load } = useCrudList(loader);

  useEffect(() => { api.fetchLookups().then(setLookups).catch(() => {}); }, []);

  function open(row) {
    setEditing(row || 'new');
    setForm(row && row !== 'new'
      ? {
        name: row.name,
        programId: selectValue(row.programId),
        sessionId: selectValue(row.sessionId),
        semesterId: selectValue(row.semesterId),
        semesterNumber: row.semesterNumber || 1,
        shift: row.shift || 'Regular',
        maxCapacity: row.maxCapacity || 25,
        status: row.status,
      }
      : {
        name: defaultSectionName(lookups.programs?.[0]?.code, 1),
        programId: lookups.programs?.[0]?._id || '',
        sessionId: lookups.semesters?.[0]?.sessionId || '',
        semesterId: lookups.semesters?.[0]?._id || '',
        semesterNumber: 1,
        shift: 'Regular',
        maxCapacity: 25,
        status: 'Active',
      });
  }

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing === 'new') await api.createSection(form);
      else await api.updateSection(editing._id, form);
      flash('Section saved');
      setEditing(null);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  /** A new section's name follows its program and semester ("BSCS Sem 1") until the office types its own. */
  function setPlace(patch) {
    const next = { ...form, ...patch };
    if (editing === 'new') {
      const code = (p) => (lookups.programs || []).find((x) => x._id === p)?.code;
      if (!form.name || form.name === defaultSectionName(code(form.programId), form.semesterNumber)) next.name = defaultSectionName(code(next.programId), next.semesterNumber);
    }
    setForm(next);
  }

  const closed = (items || []).filter((x) => x.status !== 'Active');
  const rows = showClosed ? items : (items || []).filter((x) => x.status === 'Active');

  /** Other active sections of the same program, term, program semester and shift (a section can join one of them). */
  const siblingsOf = (r) => (items || []).filter((x) => x._id !== r._id && x.status === 'Active'
    && selectValue(x.programId) === selectValue(r.programId) && selectValue(x.semesterId) === selectValue(r.semesterId)
    && (x.semesterNumber || 1) === (r.semesterNumber || 1) && (x.shift || 'Regular') === (r.shift || 'Regular'));

  return (
    <AcademicShell>
      <PageHead title="Class Sections" subtitle="Every program semester is one section (e.g. BSCS Sem 1). Divide it in two, under names you choose, only when a class needs it; join the parts back any time." actions={can('admin.sections.create') ? <PrimaryAdd label="Add Section" onClick={() => open()} /> : null} />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      {closed.length > 0 && (
        <div className="mb-3 flex items-center justify-end gap-2 text-sm tdash-muted">
          <span>{showClosed ? `Showing ${closed.length} closed section(s) too (joined or archived; kept for their course history).` : `${closed.length} closed section(s) hidden.`}</span>
          <button type="button" className="tdash-btn-ghost" onClick={() => setShowClosed((v) => !v)}>{showClosed ? 'Hide closed' : 'Show closed'}</button>
        </div>
      )}
      <DataTable
        loading={loading}
        rows={rows}
        columns={[
          { key: 'sectionId', label: 'ID', render: (r) => <strong>{r.sectionId}</strong> },
          { key: 'name', label: 'Section' },
          { key: 'program', label: 'Program', render: (r) => labelOf(r.programId) },
          { key: 'session', label: 'Session', render: (r) => labelOf(r.semesterId) || labelOf(r.sessionId) },
          { key: 'level', label: 'Program semester', render: (r) => r.semesterNumber || 1 },
          { key: 'shift', label: 'Shift', render: (r) => r.shift || 'Regular' },
          { key: 'students', label: 'Students', render: (r) => <span className={r.students > r.maxCapacity ? 'text-red-700 font-semibold' : ''}>{r.students ?? 0}</span> },
          { key: 'cap', label: 'Capacity', render: (r) => r.maxCapacity },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                {can('admin.sections.edit') && <button type="button" className="afac-view" onClick={() => open(r)}>Edit</button>}
                {r.status === 'Active' && can('admin.sections.create') && can('admin.sections.edit') && (r.students || 0) > 1 && (
                  <button type="button" className="tdash-btn-ghost" title="Move some students to a new section" onClick={() => setDividing(r)}>Divide</button>
                )}
                {r.status === 'Active' && can('admin.sections.edit') && can('admin.sections.delete') && siblingsOf(r).length > 0 && (
                  <button type="button" className="tdash-btn-ghost" title="Move every student into another section of the same semester" onClick={() => setJoining({ section: r, others: siblingsOf(r) })}>Join</button>
                )}
                {can('admin.offerings.create') && (
                  <button
                    type="button"
                    className="tdash-btn-ghost"
                    title="Create this term's course offerings from the program curriculum"
                    onClick={async () => {
                      try {
                        const res = await api.offerSemester({ sectionId: r._id });
                        flash(`Semester ${res.semesterNumber}: ${res.created} offering(s) created${res.skipped ? `, ${res.skipped} already offered` : ''}`);
                      } catch (err) { flash(err.message, 'error'); }
                    }}
                  >
                    Offer courses
                  </button>
                )}
                {can('admin.sections.delete') && (
                  <button
                    type="button"
                    className="tdash-btn-ghost"
                    onClick={async () => {
                      if (!window.confirm('Delete or archive section?')) return;
                      try {
                        const res = await api.deleteSection(r._id);
                        flash(res.archived ? res.message : 'Deleted');
                        load();
                      } catch (err) { flash(err.message, 'error'); }
                    }}
                  >
                    Delete
                  </button>
                )}
              </RowActions>
            ),
          },
        ]}
      />
      {editing && (
        <Modal title={editing === 'new' ? 'Add Section' : 'Edit Section'} onClose={() => setEditing(null)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Section name" required>
                <input className="feham-field" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </Field>
              <Field label="Max capacity">
                <input className="feham-field" type="number" min="1" value={form.maxCapacity || 25} onChange={(e) => setForm({ ...form, maxCapacity: e.target.value })} />
              </Field>
              <Field label="Degree program" required>
                <select className="feham-field" value={form.programId || ''} onChange={(e) => setPlace({ programId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </Field>
              {/* A session (Fall/Spring of a year) has one term: choosing it sets both. */}
              <Field label="Session" required>
                <select
                  className="feham-field"
                  value={form.semesterId || ''}
                  onChange={(e) => {
                    const term = (lookups.semesters || []).find((s) => s._id === e.target.value);
                    setForm({ ...form, semesterId: e.target.value, sessionId: term?.sessionId || '' });
                  }}
                  required
                >
                  <option value="">Select</option>
                  {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name} · {s.semesterId}</option>)}
                </select>
              </Field>
              <Field label="Program semester (1–8)" required>
                <input className="feham-field" type="number" min="1" max="20" value={form.semesterNumber || 1} onChange={(e) => setPlace({ semesterNumber: Number(e.target.value) })} required />
              </Field>
              <Field label="Shift">
                <select className="feham-field" value={form.shift || 'Regular'} onChange={(e) => setForm({ ...form, shift: e.target.value })}>
                  <option value="Regular">Regular (Mon–Sat)</option>
                  <option value="Weekend">Weekend (Sat–Sun)</option>
                </select>
              </Field>
              <Field label="Status">
                <select className="feham-field" value={form.status || 'Active'} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option>Active</option>
                  <option>Inactive</option>
                  <option>Archived</option>
                </select>
              </Field>
            </FormGrid>
            <FormActions onCancel={() => setEditing(null)} saving={saving} />
          </form>
        </Modal>
      )}
      {dividing && (
        <DivideSectionModal section={dividing} canAllocate={can('admin.allocation.manage')} onClose={() => setDividing(null)} onDone={(r) => { setDividing(null); flash(`${r.section.name} and ${r.newSection.name} are now separate sections`); load(); }} />
      )}
      {joining && (
        <JoinSectionModal section={joining.section} others={joining.others} suggestedName={defaultSectionName(joining.section.programId?.code, joining.section.semesterNumber)} onClose={() => setJoining(null)} onDone={(r) => { setJoining(null); flash(`${r.removed.name} joined into ${r.section.name}`); load(); }} />
      )}
    </AcademicShell>
  );
}

/* ───────── Course Offerings: Faculty → Department → Program → Semester → Course → Sections → Teacher ───────── */

const offeringSections = (r) => (r.sectionIds?.length ? r.sectionIds : [r.sectionId]).filter(Boolean);
const offeringSemNo = (r) => offeringSections(r)[0]?.semesterNumber || null;
const semNumbers = (program) => Array.from({ length: Number(program?.totalSemesters) || 8 }, (_, i) => i + 1);
const idOf = (v) => String(selectValue(v) || '');

/** Faculty / department / program / semester-number cascade shared by the list filters and the form. */
function useStructure(opts, sel) {
  const departments = (opts.departments || []).filter((d) => !sel.facultyId || String(d.facultyId) === sel.facultyId);
  const programs = (opts.programs || []).filter((p) => (!sel.departmentId || String(p.departmentId) === sel.departmentId)
    && (!sel.facultyId || String(p.facultyId) === sel.facultyId));
  const program = (opts.programs || []).find((p) => String(p._id) === sel.programId) || null;
  return { departments, programs, program };
}

export function AdminOfferingsPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const [opts, setOpts] = useState({ terms: [], faculties: [], departments: [], programs: [] });
  const [filters, setFilters] = useState({ semesterId: '', facultyId: '', departmentId: '', programId: '', semesterNumber: '', status: 'open' });
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const needle = search.trim();
  const fetchPage = useCallback((p) => api.listOfferings({ ...filters, search: needle, ...p }), [filters, needle]);
  const { items, loading, error, load, pager } = usePagedList(fetchPage);
  useEffect(() => { ta.fetchOptions().then(setOpts).catch((e) => flash(e.message, 'error')); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { departments, programs, program } = useStructure(opts, filters);
  const setF = (patch) => setFilters((f) => ({ ...f, ...patch }));

  return (
    <AcademicShell>
      <PageHead
        title="Course Offerings"
        subtitle="Offer a program's curriculum course to its sections in a term. Only teachers of the course's faculty and department are listed."
        actions={can('admin.offerings.create') ? <PrimaryAdd label="Add Offering" onClick={() => setEditing('new')} /> : null}
      />
      <Toast message={toast} />
      <Toolbar
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Search code, title, teacher…"
        filters={(
          <>
            <select className="feham-field" value={filters.semesterId} onChange={(e) => setF({ semesterId: e.target.value })} aria-label="Session">
              <option value="">All sessions</option>
              {(opts.terms || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
            <select className="feham-field" value={filters.facultyId} onChange={(e) => setF({ facultyId: e.target.value, departmentId: '', programId: '', semesterNumber: '' })} aria-label="Faculty">
              <option value="">All faculties</option>
              {(opts.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </select>
            <select className="feham-field" value={filters.departmentId} onChange={(e) => setF({ departmentId: e.target.value, programId: '', semesterNumber: '' })} aria-label="Department">
              <option value="">All departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
            <select className="feham-field" value={filters.programId} onChange={(e) => setF({ programId: e.target.value, semesterNumber: '' })} aria-label="Program">
              <option value="">All programs</option>
              {programs.map((p) => <option key={p._id} value={p._id}>{p.code || p.name}</option>)}
            </select>
            <select className="feham-field" value={filters.semesterNumber} onChange={(e) => setF({ semesterNumber: e.target.value })} aria-label="Semester">
              <option value="">All semesters</option>
              {semNumbers(program).map((n) => <option key={n} value={n}>Semester {n}</option>)}
            </select>
            <select className="feham-field" value={filters.status} onChange={(e) => setF({ status: e.target.value })} aria-label="Status">
              <option value="open">Running (not cancelled)</option>
              <option value="">Any status</option>
              {['Planned', 'Active', 'Completed', 'Cancelled', 'Archived'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </>
        )}
      />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        empty={needle || Object.entries(filters).some(([k, v]) => v && k !== 'status') ? 'No offerings match these filters.' : 'No offerings yet.'}
        columns={[
          { key: 'offeringId', label: 'ID', render: (r) => <strong>{r.offeringId}</strong> },
          {
            key: 'course',
            label: 'Course',
            render: (r) => (r.catalogCourseId ? `${r.catalogCourseId.code} — ${r.catalogCourseId.title}` : '—'),
          },
          {
            key: 'prog',
            label: 'Program',
            render: (r) => (r.programId ? `${r.programId.code || r.programId.name}${offeringSemNo(r) ? ` · Sem ${offeringSemNo(r)}` : ''}` : '—'),
          },
          {
            key: 'sec',
            label: 'Section',
            render: (r) => (r.sectionIds?.length > 1
              ? <span>{r.sectionIds.map(labelOf).join(', ')} <span className="feham-chip ml-1">merged</span></span>
              : labelOf(r.sectionId)),
          },
          { key: 'sem', label: 'Session', render: (r) => labelOf(r.semesterId) },
          { key: 'teacher', label: 'Teacher', render: (r) => labelOf(r.teacherId, 'Not assigned') },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => (
              <RowActions>
                {can('admin.offerings.edit') && <button type="button" className="afac-view" onClick={() => setEditing(r)}>Edit</button>}
                {can('admin.offerings.delete') && (
                  <button
                    type="button"
                    className="tdash-btn-ghost"
                    onClick={async () => {
                      if (!window.confirm('Delete or archive offering?')) return;
                      try {
                        const res = await api.deleteOffering(r._id);
                        flash(res.archived ? res.message : 'Deleted');
                        load();
                      } catch (err) {
                        flash(err.message, 'error');
                      }
                    }}
                  >
                    Delete
                  </button>
                )}
              </RowActions>
            ),
          },
        ]}
      />
      <Pager {...pager} />
      {editing && (
        <OfferingForm
          opts={opts}
          row={editing === 'new' ? null : editing}
          defaults={filters}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); flash('Offering saved'); load(); }}
        />
      )}
    </AcademicShell>
  );
}

function OfferingForm({ opts, row, defaults, onClose, onSaved }) {
  const depFacultyOf = (dep) => String((opts.departments || []).find((d) => String(d._id) === dep)?.facultyId || '');
  const [form, setForm] = useState(() => {
    if (row) {
      const dep = String(row.programId?.departmentId || row.catalogCourseId?.departmentId || '');
      return {
        semesterId: idOf(row.semesterId),
        facultyId: depFacultyOf(dep) || String(row.catalogCourseId?.facultyId || ''),
        departmentId: dep,
        programId: idOf(row.programId),
        semesterNumber: String(offeringSemNo(row) || ''),
        catalogCourseId: idOf(row.catalogCourseId),
        sectionIds: offeringSections(row).map(idOf),
        teacherId: idOf(row.teacherId),
        teachingType: row.teachingType || 'Theory',
        scheduleNote: row.scheduleNote || '',
        status: row.status || 'Planned',
      };
    }
    return {
      semesterId: defaults.semesterId || opts.terms?.[0]?._id || '',
      facultyId: defaults.facultyId || '',
      departmentId: defaults.departmentId || '',
      programId: defaults.programId || '',
      semesterNumber: defaults.semesterNumber || '',
      catalogCourseId: '',
      sectionIds: [],
      teacherId: '',
      teachingType: 'Theory',
      scheduleNote: '',
      status: 'Planned',
    };
  });
  const [plan, setPlan] = useState({ courses: [], sections: [], loading: false, error: '' });
  const [teachers, setTeachers] = useState({ items: [], loading: false, error: '' });
  const [teacherQ, setTeacherQ] = useState('');
  const [override, setOverride] = useState({ on: false, reason: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const { departments, programs, program } = useStructure(opts, form);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  // Changing a step clears every step after it.
  const AFTER_PROGRAM = { catalogCourseId: '', sectionIds: [], teacherId: '' };

  // Curriculum courses and sections of the chosen program semester in the term.
  useEffect(() => {
    const { semesterId, programId, semesterNumber } = form;
    if (!semesterId || !programId || !semesterNumber) { setPlan({ courses: [], sections: [], loading: false, error: '' }); return undefined; }
    let live = true;
    setPlan((p) => ({ ...p, loading: true, error: '' }));
    ta.fetchCourses({ semesterId, programId, semesterNumber })
      .then((d) => live && setPlan({ courses: d.courses || [], sections: d.sections || [], loading: false, error: '' }))
      .catch((e) => live && setPlan({ courses: [], sections: [], loading: false, error: e.message }));
    return () => { live = false; };
  }, [form.semesterId, form.programId, form.semesterNumber]); // eslint-disable-line react-hooks/exhaustive-deps

  // Teachers associated with the course's faculty and department, ranked by specialty match and workload.
  useEffect(() => {
    if (!form.catalogCourseId) { setTeachers({ items: [], loading: false, error: '' }); return undefined; }
    let live = true;
    setTeachers((x) => ({ ...x, loading: true, error: '' }));
    const timer = setTimeout(() => {
      ta.fetchTeachers({ catalogCourseId: form.catalogCourseId, q: teacherQ.trim(), limit: 50 })
        .then((d) => live && setTeachers({ items: d.items || [], loading: false, error: '' }))
        .catch((e) => live && setTeachers({ items: [], loading: false, error: e.message }));
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [form.catalogCourseId, teacherQ]);

  const course = plan.courses.find((c) => String(c._id) === form.catalogCourseId) || null;
  // Sections that already run this course in the term (other than the offering being edited).
  const takenBy = (sectionId) => {
    const s = course?.sections?.find((x) => String(x.sectionId) === String(sectionId));
    return s?.offering && (!row || String(s.offering._id) !== String(row._id)) ? s.offering.offeringId : null;
  };
  const chosenTeacher = teachers.items.find((x) => String(x._id) === form.teacherId) || null;
  const keepCurrentTeacher = row?.teacherId && form.teacherId === idOf(row.teacherId) && !chosenTeacher;
  const keepCurrentCourse = row && form.catalogCourseId === idOf(row.catalogCourseId) && !course;
  const needsOverride = chosenTeacher && chosenTeacher.available === false;

  async function save(e) {
    e.preventDefault();
    setErr('');
    const term = (opts.terms || []).find((s) => String(s._id) === form.semesterId);
    if (!form.sectionIds.length) { setErr('Tick at least one section.'); return; }
    setSaving(true);
    try {
      const payload = {
        catalogCourseId: form.catalogCourseId,
        sessionId: idOf(term?.sessionId) || idOf(row?.sessionId),
        semesterId: form.semesterId,
        programId: form.programId || null,
        // Merged class: every ticked section shares this offering; the first one is the primary section.
        sectionIds: form.sectionIds,
        sectionId: form.sectionIds[0],
        teacherId: form.teacherId || null,
        teachingType: form.teachingType,
        scheduleNote: form.scheduleNote,
        status: form.status,
        ...(needsOverride && override.on ? { overrideWorkload: true, overrideReason: override.reason } : {}),
      };
      if (row) await api.updateOffering(row._id, payload);
      else await api.createOffering(payload);
      onSaved();
    } catch (error) {
      setErr(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={row ? `Edit Offering ${row.offeringId}` : 'Add Course Offering'} subtitle="Pick the class first; courses, sections and teachers follow from it." onClose={onClose} wide>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Session" required>
            <select className="feham-field" value={form.semesterId} onChange={(e) => set({ semesterId: e.target.value, ...AFTER_PROGRAM })} required>
              <option value="">Select</option>
              {(opts.terms || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Faculty" required>
            <select className="feham-field" value={form.facultyId} onChange={(e) => set({ facultyId: e.target.value, departmentId: '', programId: '', semesterNumber: '', ...AFTER_PROGRAM })} required>
              <option value="">Select</option>
              {(opts.faculties || []).map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </select>
          </Field>
          <Field label="Department" required>
            <select className="feham-field" value={form.departmentId} onChange={(e) => set({ departmentId: e.target.value, programId: '', semesterNumber: '', ...AFTER_PROGRAM })} required disabled={!form.facultyId}>
              <option value="">{form.facultyId ? 'Select' : 'Choose a faculty first'}</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Degree program" required>
            <select className="feham-field" value={form.programId} onChange={(e) => set({ programId: e.target.value, semesterNumber: '', ...AFTER_PROGRAM })} required disabled={!form.departmentId}>
              <option value="">{form.departmentId ? 'Select' : 'Choose a department first'}</option>
              {programs.map((p) => <option key={p._id} value={p._id}>{p.code ? `${p.code} — ${p.name}` : p.name}</option>)}
            </select>
          </Field>
          <Field label="Semester" required>
            <select className="feham-field" value={form.semesterNumber} onChange={(e) => set({ semesterNumber: e.target.value, ...AFTER_PROGRAM })} required disabled={!form.programId}>
              <option value="">{form.programId ? 'Select' : 'Choose a program first'}</option>
              {semNumbers(program).map((n) => <option key={n} value={n}>Semester {n}</option>)}
            </select>
          </Field>
          <Field label="Course (from the curriculum)" required>
            <select className="feham-field" value={form.catalogCourseId} onChange={(e) => set({ catalogCourseId: e.target.value, sectionIds: row ? form.sectionIds : [], teacherId: '' })} required disabled={!form.semesterNumber || plan.loading}>
              <option value="">{plan.loading ? 'Loading…' : form.semesterNumber ? (plan.courses.length ? 'Select' : 'No courses in this semester') : 'Choose a semester first'}</option>
              {keepCurrentCourse && <option value={form.catalogCourseId}>{row.catalogCourseId?.code} — {row.catalogCourseId?.title} (current)</option>}
              {plan.courses.map((c) => {
                const offered = c.sections.filter((s) => s.offering).length;
                return (
                  <option key={c._id} value={c._id}>
                    {c.code} — {c.title} · {ta.creditText(c.credits)} CH{offered ? ` · offered in ${offered}/${c.sections.length}` : ''}
                  </option>
                );
              })}
            </select>
          </Field>
          {plan.error && <p className="afac-modal-span text-sm text-red-600">{plan.error}</p>}
          {form.semesterNumber && !plan.loading && !plan.error && !plan.courses.length && (
            <p className="afac-modal-span text-sm text-gray-500">This semester has no curriculum courses yet. Add them under Curriculum first.</p>
          )}

          <Field label="Sections (tick two or more for a merged class)" className="afac-modal-span">
            <div className="feham-field max-h-40 overflow-y-auto grid sm:grid-cols-2 gap-1">
              {!form.semesterNumber && <span className="text-sm text-gray-500">Choose the program semester first</span>}
              {form.semesterNumber && !plan.loading && plan.sections.length === 0 && (
                <span className="text-sm text-gray-500">No sections of this program semester in the term. Add one under Sections.</span>
              )}
              {plan.sections.map((s) => {
                const ticked = form.sectionIds.includes(String(s._id));
                const taken = form.catalogCourseId ? takenBy(s._id) : null;
                return (
                  <label key={s._id} className={`text-sm flex items-center gap-2 ${taken ? 'opacity-60' : ''}`}>
                    <input
                      type="checkbox"
                      checked={ticked}
                      disabled={!!taken && !ticked}
                      onChange={() => set({ sectionIds: ticked ? form.sectionIds.filter((x) => x !== String(s._id)) : [...form.sectionIds, String(s._id)] })}
                    />
                    {s.name}{s.shift === 'Weekend' ? ' (weekend)' : ''}
                    {taken && <span className="text-xs text-gray-400">already in {taken}</span>}
                    {ticked && form.sectionIds[0] === String(s._id) && form.sectionIds.length > 1 && <span className="text-xs text-gray-400">(primary)</span>}
                  </label>
                );
              })}
            </div>
          </Field>

          <Field label={course ? `Teacher — ${course.department?.name || 'department'} staff` : 'Teacher'} className="afac-modal-span">
            {form.catalogCourseId && (
              <input
                className="feham-field mb-2"
                value={teacherQ}
                onChange={(e) => setTeacherQ(e.target.value)}
                placeholder="Search name, employee ID, specialty…"
                aria-label="Search teachers"
              />
            )}
            <select className="feham-field" value={form.teacherId} onChange={(e) => { set({ teacherId: e.target.value }); setOverride({ on: false, reason: '' }); }} disabled={!form.catalogCourseId}>
              <option value="">{form.catalogCourseId ? (teachers.loading ? 'Loading…' : 'Assign later') : 'Choose a course first'}</option>
              {keepCurrentTeacher && <option value={form.teacherId}>{row.teacherId?.name} (current)</option>}
              {teachers.items.map((x) => (
                <option key={x._id} value={x._id}>
                  {x.name}{x.designation ? ` · ${x.designation}` : ''} · {x.workload}/{x.limit} CH{x.matchedSpecialties?.length ? ` · ★ ${x.matchedSpecialties.join(', ')}` : ''}{x.available ? '' : ' · limit reached'}
                </option>
              ))}
            </select>
            {form.catalogCourseId && !teachers.loading && !teachers.error && teachers.items.length === 0 && (
              <p className="text-sm text-gray-500 mt-1">No active teacher is associated with this course's department. Link teachers to it in their profile (Teachers → Academics).</p>
            )}
            {teachers.error && <p className="text-sm text-red-600 mt-1">{teachers.error}</p>}
            {chosenTeacher && (
              <p className="text-xs text-gray-500 mt-1">
                {chosenTeacher.departments?.join(', ')} · workload after this course {chosenTeacher.workloadAfter}/{chosenTeacher.limit} CH
              </p>
            )}
          </Field>
          {needsOverride && (
            <Field label="Workload limit" className="afac-modal-span">
              <label className="text-sm flex items-center gap-2">
                <input type="checkbox" checked={override.on} onChange={(e) => setOverride({ ...override, on: e.target.checked })} />
                Override the limit for this teacher
              </label>
              {override.on && (
                <input className="feham-field mt-2" value={override.reason} onChange={(e) => setOverride({ ...override, reason: e.target.value })} placeholder="Reason (required)" maxLength={300} />
              )}
            </Field>
          )}

          <Field label="Teaching type">
            <select className="feham-field" value={form.teachingType} onChange={(e) => set({ teachingType: e.target.value })}>
              <option>Theory</option>
              <option>Lab</option>
              <option>Both</option>
            </select>
          </Field>
          <Field label="Status">
            <select className="feham-field" value={form.status} onChange={(e) => set({ status: e.target.value })}>
              {['Planned', 'Active', 'Completed', 'Cancelled', 'Archived'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Schedule note" className="afac-modal-span">
            <input className="feham-field" value={form.scheduleNote} onChange={(e) => set({ scheduleNote: e.target.value })} maxLength={300} />
          </Field>
        </FormGrid>
        {err && <p className="text-sm text-red-600 mt-2" role="alert">{err}</p>}
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

export function AdminAllocationPage() {
  const { toast, flash } = useFlash();
  const { can } = useAuth();
  const { items, loading, error, load, pager } = usePagedList(api.listAllocations);

  return (
    <AcademicShell>
      <PageHead
        title="Allocation History"
        subtitle="Read-only log of every teacher assignment, including replaced and cancelled ones. Assign teachers in the Offerings or Assign Teachers tab."
      />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <DataTable
        loading={loading}
        rows={items}
        columns={[
          { key: 'allocationId', label: 'ID', render: (r) => <strong>{r.allocationId}</strong> },
          {
            key: 'course',
            label: 'Course',
            render: (r) => r.offeringId?.catalogCourseId
              ? `${r.offeringId.catalogCourseId.code} — ${r.offeringId.catalogCourseId.title}`
              : '—',
          },
          { key: 'teacher', label: 'Teacher', render: (r) => labelOf(r.teacherId) },
          { key: 'role', label: 'Role', render: (r) => r.instructorRole || 'Primary' },
          { key: 'type', label: 'Type', render: (r) => r.teachingType },
          { key: 'sem', label: 'Semester', render: (r) => labelOf(r.semesterId) },
          { key: 'sec', label: 'Section', render: (r) => labelOf(r.sectionId) },
          {
            key: 'ov',
            label: 'Workload override',
            render: (r) => (r.workloadOverride ? `${r.workloadOverride.newLoad}/${r.workloadOverride.limit} CH · ${r.workloadOverride.reason}` : '—'),
          },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => can('admin.allocation.manage') ? (
              <RowActions>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  disabled={r.status !== 'Active'}
                  onClick={async () => {
                    if (!window.confirm('Cancel this allocation?')) return;
                    try {
                      await api.deleteAllocation(r._id);
                      flash('Allocation cancelled');
                      load();
                    } catch (err) {
                      flash(err.message, 'error');
                    }
                  }}
                >
                  Cancel
                </button>
              </RowActions>
            ) : '—',
          },
        ]}
      />
      <Pager {...pager} />
    </AcademicShell>
  );
}

export function AdminEnrollmentPage() {
  const { toast, flash } = useFlash();
  const [lookups, setLookups] = useState({});
  const [offerings, setOfferings] = useState([]);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ studentId: '', offeringId: '' });
  const [saving, setSaving] = useState(false);
  const { can } = useAuth();
  const canManage = can('admin.enrollment.manage');
  const fetchPage = useCallback((p) => api.listEnrollments({ search, ...p }), [search]);
  const { items, loading, error, load, pager } = usePagedList(fetchPage);

  // The student and course lists are long, so they are read when the form is first opened.
  useEffect(() => {
    if (!open || offerings.length) return;
    Promise.all([api.fetchLookups(), api.listOfferings()]).then(([l, o]) => {
      setLookups(l);
      setOfferings(o.items || []);
    }).catch((err) => flash(err.message, 'error'));
  }, [open]);

  async function save(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createEnrollment({ ...form, sectionId: form.sectionId || undefined });
      flash('Student enrolled');
      setOpen(false);
      load();
    } catch (err) {
      flash(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AcademicShell>
      <PageHead title="Course Enrollment" subtitle="Enroll students into course offerings." actions={canManage ? <PrimaryAdd label="Enroll Student" onClick={() => setOpen(true)} /> : null} />
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={load} />}
      <Toolbar search={search} setSearch={setSearch} searchPlaceholder="Search student name or email…" />
      <DataTable
        loading={loading}
        filtered={!!search.trim()}
        rows={items}
        columns={[
          { key: 'enrollmentId', label: 'ID', render: (r) => <strong>{r.enrollmentId}</strong> },
          { key: 'student', label: 'Student', render: (r) => r.studentId ? `${r.studentId.name} (${r.studentId.email})` : '—' },
          {
            key: 'course',
            label: 'Course',
            render: (r) => r.offeringId?.catalogCourseId
              ? `${r.offeringId.catalogCourseId.code} — ${r.offeringId.catalogCourseId.title}`
              : '—',
          },
          { key: 'sem', label: 'Semester', render: (r) => labelOf(r.semesterId) },
          { key: 'status', label: 'Status', render: (r) => <StatusPill status={r.status} /> },
          {
            key: 'a',
            label: 'Actions',
            render: (r) => r.status === 'Enrolled' && canManage ? (
              <RowActions>
                <button
                  type="button"
                  className="tdash-btn-ghost"
                  onClick={async () => {
                    if (!window.confirm('Drop this enrollment?')) return;
                    try {
                      await api.dropEnrollment(r._id);
                      flash('Enrollment dropped');
                      load();
                    } catch (err) {
                      flash(err.message, 'error');
                    }
                  }}
                >
                  Drop
                </button>
              </RowActions>
            ) : '—',
          },
        ]}
      />
      <Pager {...pager} />
      {open && (
        <Modal title="Enroll Student" onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Student" required className="afac-modal-span">
                <select className="feham-field" value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} required>
                  <option value="">Select</option>
                  {(lookups.students || []).map((s) => <option key={s._id} value={s._id}>{s.name} — {s.email}</option>)}
                </select>
              </Field>
              <Field label="Course offering" required className="afac-modal-span">
                <select className="feham-field" value={form.offeringId} onChange={(e) => setForm({ ...form, offeringId: e.target.value, sectionId: '' })} required>
                  <option value="">Select</option>
                  {offerings.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.catalogCourseId?.code} · {labelOf(o.semesterId)} · {o.sectionIds?.length > 1 ? `${o.sectionIds.map(labelOf).join(' + ')} (merged)` : labelOf(o.sectionId)}
                    </option>
                  ))}
                </select>
              </Field>
              {(() => {
                const chosen = offerings.find((o) => o._id === form.offeringId);
                if (!chosen || !(chosen.sectionIds?.length > 1)) return null;
                return (
                  <Field label="Student's section (merged class)" className="afac-modal-span">
                    <select className="feham-field" value={form.sectionId || ''} onChange={(e) => setForm({ ...form, sectionId: e.target.value })}>
                      <option value="">Primary section ({labelOf(chosen.sectionId)})</option>
                      {chosen.sectionIds.map((sec) => <option key={sec._id} value={sec._id}>{sec.name}</option>)}
                    </select>
                  </Field>
                );
              })()}
            </FormGrid>
            <FormActions onCancel={() => setOpen(false)} saving={saving} submitLabel="Enroll" />
          </form>
        </Modal>
      )}
    </AcademicShell>
  );
}
