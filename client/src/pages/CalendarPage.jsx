/**
 * University calendar (every role): month view with the events meant for the user, the next events, and event
 * details. The Super Admin and staff holding "University Calendar" (admin.calendar.manage) add, edit and delete
 * events here; the server checks that permission on every change and pushes updates to every open dashboard.
 */
import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import RoleLayout from '../components/comm/RoleLayout';
import { Field, FormActions, FormGrid, Modal, PrimaryAdd, Toast, useFlash } from '../components/admin/AcademicUI';
import { ErrorState, LoadingState } from '../components/ui';
import useUniversityCalendar from '../components/calendar/useUniversityCalendar';
import * as cal from '../lib/calendarStore';
import { fetchLookups } from '../lib/academicStore';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SOURCE_NOTE = {
  semester: 'From the term dates (the office sets them under Academics → Terms).',
  class: 'From the timetable.',
  assignment: 'An assignment of your course.',
  announcement: 'Published on the notice board.',
  settings: 'From System Settings → Academic calendar.',
};
const EMPTY = { title: '', type: 'Event', startDate: '', endDate: '', startTime: '', endTime: '', location: '', audience: 'All', description: '', notify: false, level: 'university', target: '' };
// Weekly classes fill every day: the side list shows what is out of the ordinary.
const ROUTINE = 'Class';

/** What announcing (or removing) a holiday did to the timetable. */
function classNote(c) {
  if (!c) return '';
  return [[c.cancelled, 'class(es) cancelled, makeup required'], [c.restored, 'class(es) back on the timetable'], [c.makeupsCancelled, 'makeup class(es) cancelled'], [c.notified, 'people told']]
    .filter(([n]) => n > 0).map(([n, text]) => ` · ${n} ${text}`).join('');
}

export default function CalendarPage() {
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  // Whole weeks around the month (the grid shows the leading/trailing days too).
  const gridStart = new Date(year, month, 1 - new Date(year, month, 1).getDay());
  const gridDays = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
  const from = cal.ymd(gridDays[0]);
  const upcomingTo = cal.ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 90));
  const to = [cal.ymd(gridDays[41]), upcomingTo].sort()[1];
  const { items: all, canEdit, types, audiences, scopes, loading, error, reload } = useUniversityCalendar(from, to);
  const [hidden, setHidden] = useState([]); // colour groups switched off in the legend
  const items = useMemo(() => all.filter((e) => !hidden.includes(cal.toneOf(e.type))), [all, hidden]);
  const tones = useMemo(() => new Set(all.map((e) => cal.toneOf(e.type))), [all]);
  const [lookups, setLookups] = useState(null);
  const { toast, flash } = useFlash();
  const [viewing, setViewing] = useState(null);
  const [day, setDay] = useState(null); // every event of one date
  const [editing, setEditing] = useState(null); // 'new' | event
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  useEffect(() => { if (editing && !lookups) fetchLookups().then(setLookups).catch(() => setLookups({})); }, [editing, lookups]);

  const todayKey = cal.ymd(today);
  const upcoming = useMemo(() => items.filter((e) => e.type !== ROUTINE && e.end >= todayKey && e.start <= upcomingTo).slice(0, 12), [items, todayKey, upcomingTo]);
  const trimmedWeeks = gridDays[35].getMonth() !== month ? 35 : 42; // skip an all-next-month last row

  function openNew(day = '') {
    setForm({ ...EMPTY, level: scopes[0] || 'university', startDate: day || todayKey, endDate: day || todayKey });
    setFormError('');
    setEditing('new');
    setViewing(null);
  }
  function openEdit(e) {
    setForm({ title: e.title, type: e.type, startDate: e.start, endDate: e.end, startTime: e.startTime, endTime: e.endTime, location: e.location, audience: e.audience, description: e.description, notify: false, level: e.scope?.level || 'university', target: (e.scope && e.scope[cal.SCOPES[e.scope.level]?.field]) || '' });
    setFormError('');
    setEditing(e);
    setViewing(null);
  }
  const holiday = form.type === 'Holiday';
  const scope = cal.SCOPES[form.level] || cal.SCOPES.university;
  const set = (k) => (ev) => setForm((f) => ({ ...f, [k]: ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value }));

  async function save(ev) {
    ev.preventDefault();
    if (form.endDate && form.endDate < form.startDate) { setFormError('The end date is before the start date.'); return; }
    setSaving(true);
    setFormError('');
    try {
      const { level, target, ...rest } = form;
      const { field } = cal.SCOPES[holiday ? 'university' : level];
      const body = { ...rest, endDate: form.endDate || form.startDate, ...(holiday ? { audience: 'All' } : {}), scope: field ? { level, [field]: target } : { level: 'university' } };
      const r = editing === 'new' ? await cal.createEvent(body) : await cal.updateEvent(editing._id, body);
      flash(`${editing === 'new' ? 'Event added' : 'Event updated'}: it now shows on the dashboards of everyone it is for${r.notified ? ` · ${r.notified} people notified` : ''}${classNote(r.classes)}`);
      setEditing(null);
      reload();
    } catch (err) { setFormError(err.message); } finally { setSaving(false); }
  }

  async function remove(e) {
    if (!window.confirm(`Delete "${e.title}"? It disappears from every dashboard calendar.`)) return;
    try { const r = await cal.deleteEvent(e._id); flash(`Event deleted${classNote(r?.classes)}`); setViewing(null); reload(); } catch (err) { flash(err.message, 'error'); }
  }

  return (
    <RoleLayout
      title="University Calendar"
      subtitle="Term dates, exams, holidays, classes, makeup classes, deadlines and events that concern you. Hover a date on your dashboard calendar to see them too."
      actions={canEdit && <PrimaryAdd label="Add event" onClick={() => openNew()} />}
    >
      <Toast message={toast} />
      {error && <ErrorState message={error} onRetry={reload} />}
      <div className="ucal">
        <section className="ucal-card" aria-label="Month view">
          <div className="ucal-head">
            <h2>{MONTHS[month]} {year}</h2>
            <div className="ucal-nav">
              <button type="button" className="tdash-icon-btn sm" aria-label="Previous month" onClick={() => setCursor(new Date(year, month - 1, 1))}><ChevronLeft className="w-4 h-4" /></button>
              <button type="button" className="tdash-btn-ghost" onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button>
              <button type="button" className="tdash-icon-btn sm" aria-label="Next month" onClick={() => setCursor(new Date(year, month + 1, 1))}><ChevronRight className="w-4 h-4" /></button>
            </div>
          </div>
          <div className="ucal-legend" aria-label="Colour key: click a group to hide or show it">
            {cal.TONE_LABELS.filter(([tone]) => tones.has(tone) || hidden.includes(tone)).map(([tone, label]) => (
              <button key={tone} type="button" className={`is-${tone}`} aria-pressed={!hidden.includes(tone)} title={hidden.includes(tone) ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`} onClick={() => setHidden((h) => (h.includes(tone) ? h.filter((x) => x !== tone) : [...h, tone]))}><i />{label}</button>
            ))}
          </div>
          {loading && !items.length ? <LoadingState /> : (
            <div className="ucal-grid" role="grid" aria-label={`${MONTHS[month]} ${year}`}>
              {WEEKDAYS.map((w) => <div key={w} className="ucal-dow" role="columnheader">{w}</div>)}
              {gridDays.slice(0, trimmedWeeks).map((d) => {
                const key = cal.ymd(d);
                const list = cal.eventsOn(items, key);
                const out = d.getMonth() !== month;
                return (
                  <div
                    key={key}
                    role="gridcell"
                    className={`ucal-cell ${out ? 'is-out' : ''} ${key === todayKey ? 'is-today' : ''} ${canEdit ? 'can-add' : ''}`}
                    onClick={canEdit ? (ev) => { if (ev.target === ev.currentTarget || ev.target.classList.contains('ucal-num')) openNew(key); } : undefined}
                    title={canEdit ? 'Click an empty part of the day to add an event' : undefined}
                  >
                    <span className="ucal-num">{d.getDate()}</span>
                    <div className="ucal-chips">
                      {list.slice(0, 3).map((e) => (
                        <button key={e._id} type="button" className={`ucal-chip is-${cal.toneOf(e.type)}`} title={[e.title, cal.fmtRange(e), cal.fmtTime(e), e.location, e.scope?.label, e.description].filter(Boolean).join('\n')} onClick={() => setViewing(e)}>
                          {e.title}
                        </button>
                      ))}
                    </div>
                    {list.length > 3 && <button type="button" className="ucal-more" onClick={() => setDay({ key, list })}>+{list.length - 3} more</button>}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="ucal-card" aria-label="Coming up">
          <div className="ucal-head"><h2>Coming up</h2><CalendarDays className="w-5 h-5 text-[#0d8f84]" aria-hidden="true" /></div>
          {upcoming.length === 0 ? <p className="text-sm tdash-muted">Nothing in the next 90 days.</p> : (
            <div className="ucal-list">
              {upcoming.map((e) => {
                const d = new Date(`${e.start}T00:00:00Z`);
                return (
                  <button key={e._id} type="button" className={`ucal-item is-${cal.toneOf(e.type)}`} onClick={() => setViewing(e)}>
                    <span className="ucal-date"><b>{d.getUTCDate()}</b><small>{MONTHS[d.getUTCMonth()].slice(0, 3)}</small></span>
                    <span>
                      <h4>{e.title}</h4>
                      <p>{cal.fmtRange(e)}{cal.fmtTime(e) ? ` · ${cal.fmtTime(e)}` : ''}{e.location ? ` · ${e.location}` : ''}</p>
                      <span className="ucal-badge">{e.type}</span>{e.scope?.label && <span className="ucal-scope">{e.scope.label}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {day && !viewing && (
        <Modal title={cal.fmtDay(day.key)} subtitle={`${day.list.length} events`} onClose={() => setDay(null)}>
          <div className="ucal-list">
            {day.list.map((e) => (
              <button key={e._id} type="button" className={`ucal-item is-${cal.toneOf(e.type)}`} onClick={() => { setDay(null); setViewing(e); }}>
                <span className="ucal-date"><small>{cal.fmtTime(e) ? cal.fmtTime(e).split(' – ')[0] : 'All day'}</small></span>
                <span><h4>{e.title}</h4><p>{[cal.fmtTime(e), e.location].filter(Boolean).join(' · ')}</p><span className="ucal-badge">{e.type}</span></span>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {viewing && (
        <Modal title={viewing.title} subtitle={viewing.type} onClose={() => setViewing(null)}>
          <div className="ucal-detail">
            <dl>
              <dt>When</dt><dd>{cal.fmtRange(viewing)}{cal.fmtTime(viewing) ? ` · ${cal.fmtTime(viewing)}` : ''}</dd>
              {viewing.location && <><dt>Where</dt><dd>{viewing.location}</dd></>}
              <dt>For</dt><dd>{cal.forWhom(viewing)}</dd>
              {viewing.description && <><dt>Details</dt><dd>{viewing.description}</dd></>}
            </dl>
            {SOURCE_NOTE[viewing.source] && <p className="ucal-note">{SOURCE_NOTE[viewing.source]}</p>}
          </div>
          <footer className="afac-modal-foot">
            {viewing.editable && <button type="button" className="tdash-btn-ghost text-red-700" onClick={() => remove(viewing)}>Delete</button>}
            {viewing.editable && <button type="button" className="tdash-btn-primary" onClick={() => openEdit(viewing)}>Edit</button>}
            {!viewing.editable && <button type="button" className="tdash-btn-ghost" onClick={() => setViewing(null)}>Close</button>}
          </footer>
        </Modal>
      )}

      {editing && (
        <Modal title={editing === 'new' ? 'Add calendar event' : `Edit "${editing.title}"`} subtitle="It appears on the dashboard calendar of everyone it is for, straight away." onClose={() => setEditing(null)} wide>
          <form onSubmit={save}>
            <FormGrid>
              <Field label="Title" required className="sm:col-span-2"><input className="feham-field" value={form.title} onChange={set('title')} required maxLength={150} placeholder="e.g. Midterm examinations begin" /></Field>
              <Field label="Type">
                <select className="feham-field" value={form.type} onChange={set('type')}>{(types.length ? types : [form.type]).map((t) => <option key={t}>{t}</option>)}</select>
              </Field>
              <Field label="Audience">
                <select className="feham-field" value={holiday ? 'All' : form.audience} onChange={set('audience')} disabled={holiday}>
                  {(audiences.length ? audiences : ['All']).map((a) => <option key={a} value={a}>{a === 'All' ? 'Everyone' : a}</option>)}
                </select>
              </Field>
              {holiday ? (
                <p className="sm:col-span-2 ucal-note !mt-0">A holiday closes the whole university: the classes of these days are cancelled, their teachers and students are told, and each class is listed under Academics → Makeup Classes until its makeup is scheduled.</p>
              ) : (
                <>
                  <Field label="Related to">
                    <select className="feham-field" value={form.level} onChange={(ev) => setForm((f) => ({ ...f, level: ev.target.value, target: '' }))}>
                      {(scopes.length ? scopes : [form.level]).map((s) => <option key={s} value={s}>{cal.SCOPES[s].label}</option>)}
                    </select>
                  </Field>
                  {scope.field ? (
                    <Field label={scope.label.replace('One', 'Which')} required>
                      <select className="feham-field" value={form.target} onChange={set('target')} required>
                        <option value="">{lookups ? 'Choose' : 'Loading…'}</option>
                        {(lookups?.[scope.list] || []).map((x) => <option key={x._id} value={x._id}>{scope.name(x)}</option>)}
                      </select>
                    </Field>
                  ) : <span className="hidden sm:block" aria-hidden="true" />}
                </>
              )}
              <Field label="Start date" required><input className="feham-field" type="date" value={form.startDate} onChange={(ev) => setForm((f) => ({ ...f, startDate: ev.target.value, endDate: !f.endDate || f.endDate < ev.target.value ? ev.target.value : f.endDate }))} required /></Field>
              <Field label="End date"><input className="feham-field" type="date" value={form.endDate} min={form.startDate} onChange={set('endDate')} /></Field>
              <Field label="Start time (optional)"><input className="feham-field" type="time" value={form.startTime} onChange={set('startTime')} /></Field>
              <Field label="End time (optional)"><input className="feham-field" type="time" value={form.endTime} onChange={set('endTime')} /></Field>
              <Field label="Location (optional)" className="sm:col-span-2"><input className="feham-field" value={form.location} onChange={set('location')} maxLength={120} placeholder="e.g. Main Auditorium" /></Field>
              <Field label="Description" className="sm:col-span-2"><textarea className="feham-field" rows={3} value={form.description} onChange={set('description')} maxLength={1000} /></Field>
              <label className="sm:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={form.notify} onChange={set('notify')} /> Also send a notification to everyone it is for</label>
            </FormGrid>
            {formError && <p className="text-sm text-red-700 mt-2" role="alert">{formError}</p>}
            <FormActions onCancel={() => setEditing(null)} saving={saving} submitLabel={editing === 'new' ? 'Add event' : 'Save changes'} />
          </form>
        </Modal>
      )}
    </RoleLayout>
  );
}
