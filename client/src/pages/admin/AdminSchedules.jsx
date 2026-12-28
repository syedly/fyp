/**
 * Admin → Schedules: every user's AI scheduled tasks in one list. Filter by person or status; create a schedule
 * for someone, change it, pause or resume it, or delete it. The server checks admin.users.view / admin.users.edit
 * and the Super Admin rule for admin accounts on every request. Class timetables stay under Academics → Timetable.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Pause, Pencil, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { AcademicShell, PageHead } from '../../components/admin/AcademicUI';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as agent from '../../lib/adminAgent';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-200';
const EMPTY_FORM = { title: '', prompt: '', cronExpression: '0 8 * * 1', timezone: 'Asia/Karachi' };

function when(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';
}

/** Type a name or email, pick the person. */
function PersonPicker({ value, onChange, label = 'Person' }) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) { setMatches([]); return undefined; }
    const timer = setTimeout(async () => {
      try {
        const { data } = await agent.searchPeople(text);
        setMatches(data.users || []);
        setError('');
      } catch (err) { setError(friendlyError(err)); }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-sm">
        <span><strong>{value.name}</strong> <span className="text-slate-500">· {value.role} · {value.email}</span></span>
        <button type="button" className="rounded p-1 text-slate-500 hover:bg-white" aria-label="Choose someone else" onClick={() => onChange(null)}><X className="h-4 w-4" /></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="schedule-person">{label}</label>
      <input id="schedule-person" className={input} placeholder="Type a name, email or roll number" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
      {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
      {matches.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {matches.map((person) => (
            <li key={person.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { onChange(person); setQuery(''); setMatches([]); }}>
                <strong>{person.name}</strong> <span className="text-slate-500">· {person.role} · {person.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ScheduleForm({ initial, onClose, onSaved }) {
  const editing = !!initial?.id;
  const [person, setPerson] = useState(null);
  const [form, setForm] = useState(editing ? { title: initial.title, prompt: initial.prompt, cronExpression: initial.cron, timezone: initial.timezone } : EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (editing) await agent.changeSchedule(initial.id, { operation: 'update', ...form });
      else {
        if (!person) throw new Error('Choose whose schedule this is.');
        await agent.createScheduleFor({ userId: person.id, ...form });
      }
      onSaved(editing ? 'Schedule updated.' : `Schedule created for ${person.name}.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="admin-schedule-form">
      <form onSubmit={save} className="max-h-[90vh] w-full max-w-xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 id="admin-schedule-form" className="text-lg font-bold text-[#1e2f4d]">{editing ? 'Edit schedule' : 'New schedule for someone'}</h2>
          <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></button>
        </div>
        {editing ? <p className="text-sm text-slate-600">Owner: <strong>{initial.owner?.name}</strong> ({initial.owner?.role})</p> : <PersonPicker value={person} onChange={setPerson} label="Whose schedule" />}
        <label className="block text-xs font-semibold text-slate-600">Title<input className={`${input} mt-1`} value={form.title} onChange={set('title')} required maxLength={160} /></label>
        <label className="block text-xs font-semibold text-slate-600">What the AI should do each time<textarea className={`${input} mt-1 min-h-24`} value={form.prompt} onChange={set('prompt')} required maxLength={4000} /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-semibold text-slate-600">When (cron)<input className={`${input} mt-1 font-mono`} value={form.cronExpression} onChange={set('cronExpression')} required maxLength={100} /></label>
          <label className="block text-xs font-semibold text-slate-600">Timezone<input className={`${input} mt-1`} value={form.timezone} onChange={set('timezone')} required maxLength={100} /></label>
        </div>
        <p className="text-xs text-slate-500">Cron has 5 parts: minute hour day month weekday. "0 8 * * 1" runs Mondays at 08:00; "30 18 * * *" runs every day at 18:30.</p>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="tdash-btn-primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Create schedule'}</button>
        </div>
      </form>
    </div>
  );
}

export default function AdminSchedulesPage() {
  const [filterPerson, setFilterPerson] = useState(null);
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(null); // null | {} (new) | schedule (edit)
  const [busyId, setBusyId] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await agent.listAllSchedules({ userId: filterPerson?.id, status }));
    } catch (err) { setError(friendlyError(err)); }
  }, [filterPerson, status]);

  useEffect(() => { load(); }, [load]);

  async function act(schedule, operation) {
    if (operation === 'delete' && !window.confirm(`Delete "${schedule.title}" (${schedule.owner?.name || 'this person'})? Its run history is deleted too. This cannot be undone.`)) return;
    setBusyId(schedule.id);
    setNotice('');
    try {
      await agent.changeSchedule(schedule.id, { operation });
      setNotice({ pause: 'Schedule paused.', resume: 'Schedule resumed.', delete: 'Schedule deleted.' }[operation]);
      await load();
    } catch (err) { setError(friendlyError(err)); } finally { setBusyId(''); }
  }

  const items = data?.aiSchedules?.items || [];
  return (
    <AcademicShell>
      <PageHead
        title="Schedules"
        subtitle="Everyone's AI scheduled tasks: what runs, for whom, and when. The class timetable is under Academics → Timetable."
        actions={(
          <>
            <Link to="/admin/academics?tab=timetable" className="tdash-btn-ghost"><CalendarClock className="h-4 w-4" /> Class timetable</Link>
            <Link to="/schedules" className="tdash-btn-ghost">My own schedules</Link>
            <button type="button" className="tdash-btn-primary" onClick={() => setForm({})}><Plus className="h-4 w-4" /> New schedule</button>
          </>
        )}
      />
      <div className="feham-card mb-4 grid gap-3 p-4 md:grid-cols-[1fr_auto_auto] md:items-end">
        <PersonPicker value={filterPerson} onChange={setFilterPerson} label="Only this person (optional)" />
        <label className="block text-xs font-semibold text-slate-600">Status
          <select className={`${input} mt-1`} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option><option value="active">Active</option><option value="paused">Paused</option>
          </select>
        </label>
        <button type="button" className="tdash-btn-ghost" onClick={load}><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>
      {notice && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}
      <ErrorState message={error} onRetry={load} />
      {!data && !error && <LoadingState text="Loading schedules…" />}
      {data && (
        <div className="feham-card overflow-x-auto">
          <p className="px-4 pt-3 text-xs text-slate-500">{data.aiSchedules.total} schedule{data.aiSchedules.total === 1 ? '' : 's'} · {data.scope}</p>
          {items.length === 0 ? <EmptyState title="No schedules">Nobody has an AI schedule that matches.</EmptyState> : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr><th className="px-4 py-2">Schedule</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2">Runs</th><th className="px-3 py-2">Next / last run</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2"><p className="font-medium text-[#1e2f4d]">{s.title}</p><p className="max-w-md text-xs text-slate-500">{s.prompt}</p></td>
                    <td className="px-3 py-2">{s.owner ? <><p>{s.owner.name}</p><p className="text-xs text-slate-500">{s.owner.role} · {s.owner.email}</p></> : (data.scope)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{s.cron}<br /><span className="font-sans text-slate-500">{s.timezone}</span></td>
                    <td className="px-3 py-2 text-xs">Next: {when(s.nextRunAt)}<br />Last: {when(s.lastRunAt)}{s.lastStatus ? ` (${s.lastStatus})` : ''}{s.lastError && <span className="block text-rose-600">{s.lastError}</span>}</td>
                    <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>{s.status}</span></td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`Edit ${s.title}`} title="Edit" onClick={() => setForm({ ...s, owner: s.owner || { name: data.scope } })}><Pencil className="h-4 w-4" /></button>
                        {s.status === 'active'
                          ? <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`Pause ${s.title}`} title="Pause" disabled={busyId === s.id} onClick={() => act(s, 'pause')}><Pause className="h-4 w-4" /></button>
                          : <button type="button" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100" aria-label={`Resume ${s.title}`} title="Resume" disabled={busyId === s.id} onClick={() => act(s, 'resume')}><Play className="h-4 w-4" /></button>}
                        <button type="button" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50" aria-label={`Delete ${s.title}`} title="Delete" disabled={busyId === s.id} onClick={() => act(s, 'delete')}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.classTimetable?.length > 0 && (
            <div className="border-t border-slate-100 p-4">
              <h3 className="mb-2 font-semibold text-[#1e2f4d]">Weekly class timetable · {data.scope}</h3>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">{data.classTimetable.map((slot, i) => <li key={i}>{slot.day} {slot.time} — {slot.course}{slot.room ? ` · ${slot.room}` : ''}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {form && <ScheduleForm initial={form.id ? form : null} onClose={() => setForm(null)} onSaved={(msg) => { setForm(null); setNotice(msg); load(); }} />}
    </AcademicShell>
  );
}
