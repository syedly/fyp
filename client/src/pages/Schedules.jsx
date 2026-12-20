import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CalendarClock,
  Clock3,
  ExternalLink,
  History,
  Loader2,
  Pause,
  Play,
  Plus,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, PageNav } from '../components/ui';

const WEEKDAYS = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '0', label: 'Sun' },
];

const EMPTY_FORM = {
  title: '',
  prompt: '',
  frequency: 'daily',
  time: '21:00',
  weekdays: ['1', '3'],
  cronExpression: '0 21 * * *',
  timezone: 'Asia/Karachi',
};

function cronFromForm(form) {
  if (form.frequency === 'custom') return form.cronExpression.trim();
  const [hour, minute] = form.time.split(':');
  const days = form.frequency === 'weekly' ? form.weekdays.join(',') : '*';
  return `${Number(minute)} ${Number(hour)} * * ${days}`;
}

function formFromSchedule(schedule) {
  const fields = schedule.cronExpression.split(/\s+/);
  if (fields.length === 5 && fields[2] === '*' && fields[3] === '*') {
    if (fields[4] === '*') {
      return {
        title: schedule.title,
        prompt: schedule.prompt,
        frequency: 'daily',
        time: `${fields[1].padStart(2, '0')}:${fields[0].padStart(2, '0')}`,
        weekdays: EMPTY_FORM.weekdays,
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone || 'Asia/Karachi',
      };
    }
    if (/^[0-6](?:,[0-6])*$/.test(fields[4])) {
      return {
        title: schedule.title,
        prompt: schedule.prompt,
        frequency: 'weekly',
        time: `${fields[1].padStart(2, '0')}:${fields[0].padStart(2, '0')}`,
        weekdays: fields[4].split(','),
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone || 'Asia/Karachi',
      };
    }
  }
  return {
    ...EMPTY_FORM,
    title: schedule.title,
    prompt: schedule.prompt,
    frequency: 'custom',
    cronExpression: schedule.cronExpression,
    timezone: schedule.timezone || 'Asia/Karachi',
  };
}

function timezoneLabel(timezone) {
  if (timezone === 'Asia/Karachi') return 'PKT';
  if (timezone === 'UTC') return 'UTC';
  try {
    return new Intl.DateTimeFormat('en', { timeZone: timezone, timeZoneName: 'short' })
      .formatToParts(new Date())
      .find((part) => part.type === 'timeZoneName')?.value || timezone;
  } catch {
    return timezone;
  }
}

function formatClock(hour, minute) {
  const date = new Date(Date.UTC(2020, 0, 1, Number(hour), Number(minute)));
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  }).format(date);
}

function describeCron(schedule) {
  const fields = schedule.cronExpression.split(/\s+/);
  const zone = timezoneLabel(schedule.timezone || 'Asia/Karachi');
  if (fields.length === 5 && /^\d+$/.test(fields[0]) && /^\d+$/.test(fields[1])) {
    const time = formatClock(fields[1], fields[0]);
    if (fields[2] === '*' && fields[3] === '*' && fields[4] === '*') {
      return `Daily at ${time} ${zone}`;
    }
    if (fields[2] === '*' && fields[3] === '*' && /^[0-6](?:,[0-6])*$/.test(fields[4])) {
      const days = fields[4].split(',').map((value) =>
        WEEKDAYS.find((day) => day.value === value)?.label || value,
      );
      return `Every ${days.join(' and ')} at ${time} ${zone}`;
    }
  }
  return `Custom cron · ${schedule.cronExpression} · ${zone}`;
}

function formatDate(value, timezone) {
  if (!value) return 'Never';
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || 'Asia/Karachi',
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
}

function statusStyles(status) {
  if (status === 'success') return 'bg-emerald-100 text-emerald-700';
  if (status === 'failed') return 'bg-rose-100 text-rose-700';
  if (status === 'dry_run') return 'bg-slate-100 text-slate-700';
  return 'bg-slate-100 text-slate-500';
}

export default function Schedules() {
  const navigate = useNavigate();
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [runErrors, setRunErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [runsPanelId, setRunsPanelId] = useState('');
  const [runHistory, setRunHistory] = useState([]);

  async function loadSchedules() {
    setError('');
    try {
      const result = await apiJSON('/schedules');
      setSchedules(result.schedules || []);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSchedules();
  }, []);

  function openCreateForm() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError('');
    setFormError('');
  }

  function openEditForm(schedule) {
    setEditing(schedule);
    setForm(formFromSchedule(schedule));
    setShowForm(true);
    setError('');
    setFormError('');
  }

  function closeForm() {
    setShowForm(false);
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
  }

  async function saveSchedule(event) {
    event.preventDefault();
    setBusyId(editing?._id || 'create');
    setFormError('');
    setNotice('');
    const payload = {
      title: form.title.trim(),
      prompt: form.prompt.trim(),
      cronExpression: cronFromForm(form),
      timezone: form.timezone.trim() || 'Asia/Karachi',
    };
    try {
      if (editing) {
        await apiJSON(`/schedules/${encodeURIComponent(editing._id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setNotice('Schedule updated.');
      } else {
        await apiJSON('/schedules', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice('Schedule created. Its chat thread is ready for the first run.');
      }
      closeForm();
      await loadSchedules();
    } catch (requestError) {
      setFormError(friendlyError(requestError));
    } finally {
      setBusyId('');
    }
  }

  async function updateStatus(schedule) {
    setBusyId(schedule._id);
    setError('');
    setNotice('');
    try {
      await apiJSON(`/schedules/${encodeURIComponent(schedule._id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: schedule.status === 'active' ? 'paused' : 'active' }),
      });
      setNotice(`Schedule ${schedule.status === 'active' ? 'paused' : 'resumed'}.`);
      await loadSchedules();
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setBusyId('');
    }
  }

  async function runNow(schedule) {
    setBusyId(schedule._id);
    setRunErrors((current) => ({ ...current, [schedule._id]: '' }));
    setError('');
    setNotice('');
    try {
      const result = await apiJSON(`/schedules/${encodeURIComponent(schedule._id)}/run`, {
        method: 'POST',
      });
      setNotice(`Run ${result.run?.status || result.result?.status || 'finished'}; output saved to this schedule's chat.`);
      await loadSchedules();
      if (runsPanelId === schedule._id) await loadRuns(schedule._id);
    } catch (requestError) {
      const message = friendlyError(requestError);
      await loadSchedules();
      if (runsPanelId === schedule._id) await loadRuns(schedule._id);
      setRunErrors((current) => ({ ...current, [schedule._id]: message }));
    } finally {
      setBusyId('');
    }
  }

  async function deleteSchedule(schedule) {
    if (!window.confirm(`Delete "${schedule.title}"? Its dedicated chat history will be kept.`)) return;
    setBusyId(schedule._id);
    setError('');
    setNotice('');
    try {
      await apiJSON(`/schedules/${encodeURIComponent(schedule._id)}`, { method: 'DELETE' });
      setSchedules((current) => current.filter((item) => item._id !== schedule._id));
      setNotice('Schedule deleted. Its chat transcript was preserved.');
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setBusyId('');
    }
  }

  async function loadRuns(scheduleId) {
    setRunsPanelId(scheduleId);
    setError('');
    try {
      const result = await apiJSON(`/schedules/${encodeURIComponent(scheduleId)}/runs`);
      setRunHistory(result.runs || []);
    } catch (requestError) {
      setError(friendlyError(requestError));
    }
  }

  function openScheduleChat(schedule) {
    if (!schedule.threadId) {
      setError('This schedule does not have a chat thread yet. Run it once, then try again.');
      return;
    }
    navigate(`/dashboard?threadId=${encodeURIComponent(schedule.threadId)}`);
  }

  function toggleWeekday(value) {
    setForm((current) => ({
      ...current,
      weekdays: current.weekdays.includes(value)
        ? current.weekdays.filter((day) => day !== value)
        : [...current.weekdays, value].sort((a, b) => Number(a) - Number(b)),
    }));
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <PageNav>
        <span className="text-sm text-slate-500">Schedules</span>
      </PageNav>
      <main className="mx-auto max-w-5xl p-4 sm:p-6">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
              <CalendarClock className="h-6 w-6 text-indigo-600" /> Schedules
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Create recurring AI study reminders. Every run is added to the same private schedule chat.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <Plus size={17} /> New Schedule
          </button>
        </div>

        <ErrorState message={error} onRetry={loadSchedules} />
        {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}

        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-indigo-600" /></div>
        ) : schedules.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <EmptyState>
              <p>No schedules yet.</p>
              <p className="mt-1 text-sm">Create one here, or ask your AI assistant to set a recurring study reminder.</p>
            </EmptyState>
          </div>
        ) : (
          <div className="space-y-4">
            {schedules.map((schedule) => (
              <article key={schedule._id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="break-words text-lg font-semibold text-slate-900">{schedule.title}</h2>
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        schedule.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {schedule.status === 'active' ? 'Active' : 'Paused'}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-2 text-sm text-slate-600">
                      <Clock3 size={15} /> {describeCron(schedule)}
                    </p>
                    <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-sm text-slate-600">{schedule.prompt}</p>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                      <span>Last run: {formatDate(schedule.lastRunAt, schedule.timezone)}</span>
                      {schedule.nextRunAt && <span>Next: {formatDate(schedule.nextRunAt, schedule.timezone)}</span>}
                      {schedule.lastStatus && (
                        <span className={`rounded-full px-2 py-0.5 font-medium ${statusStyles(schedule.lastStatus)}`}>
                          Last status: {schedule.lastStatus.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    {schedule.lastError && <p className="mt-2 text-xs text-rose-700">{schedule.lastError}</p>}
                    {runErrors[schedule._id] && (
                      <p role="alert" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                        Run failed: {runErrors[schedule._id]}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openScheduleChat(schedule)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="Open this schedule's persistent chat"
                    >
                      <ExternalLink size={14} /> Open Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => void runNow(schedule)}
                      disabled={busyId === schedule._id}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {busyId === schedule._id ? <Loader2 className="animate-spin" size={14} /> : <Play size={14} />}
                      {busyId === schedule._id ? 'Running…' : 'Run Now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateStatus(schedule)}
                      disabled={busyId === schedule._id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {schedule.status === 'active' ? <Pause size={14} /> : <Play size={14} />}
                      {schedule.status === 'active' ? 'Pause' : 'Resume'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditForm(schedule)}
                      disabled={busyId === schedule._id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      <Pencil size={14} /> Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSchedule(schedule)}
                      disabled={busyId === schedule._id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => runsPanelId === schedule._id ? setRunsPanelId('') : void loadRuns(schedule._id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <History size={14} /> Run History
                    </button>
                  </div>
                </div>
                {runsPanelId === schedule._id && (
                  <div className="mt-4 border-t border-slate-100 pt-4">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-800">Recent runs</h3>
                      <button type="button" onClick={() => setRunsPanelId('')} aria-label="Close run history">
                        <X size={16} className="text-slate-400" />
                      </button>
                    </div>
                    {runHistory.length ? (
                      <ul className="space-y-2">
                        {runHistory.map((run) => (
                          <li key={run._id} className="rounded-lg bg-slate-50 px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs text-slate-600">{formatDate(run.startedAt, schedule.timezone)}</span>
                              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles(run.status)}`}>
                                {run.status.replace('_', ' ')}
                              </span>
                            </div>
                            {run.summary && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{run.summary}</p>}
                            {run.error && <p className="mt-1 text-xs text-rose-700">{run.error}</p>}
                            <button
                              type="button"
                              onClick={() => openScheduleChat(schedule)}
                              className="mt-1 text-xs font-medium text-indigo-700 hover:underline"
                            >
                              Open transcript
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-500">No runs yet.</p>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </main>

      {showForm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="schedule-form-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="schedule-form-title" className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit Schedule' : 'New Schedule'}
              </h2>
              <button type="button" onClick={closeForm} aria-label="Close schedule form">
                <X size={19} className="text-slate-500" />
              </button>
            </div>
            {formError && (
              <p role="alert" className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {formError}
              </p>
            )}
            <form onSubmit={saveSchedule} className="space-y-4">
              <label className="block text-sm font-medium text-slate-700">
                Title
                <input
                  required
                  maxLength={160}
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="Daily Python loops revision"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                AI instruction
                <textarea
                  required
                  maxLength={4000}
                  rows={4}
                  value={form.prompt}
                  onChange={(event) => setForm((current) => ({ ...current, prompt: event.target.value }))}
                  placeholder="Review Python loops with a short explanation, then ask me three practice questions."
                  className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2"
                />
              </label>
              <div>
                <label className="block text-sm font-medium text-slate-700">
                  Frequency
                  <select
                    value={form.frequency}
                    onChange={(event) => setForm((current) => ({ ...current, frequency: event.target.value }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="custom">Custom Cron</option>
                  </select>
                </label>
              </div>
              {form.frequency !== 'custom' ? (
                <>
                  <label className="block text-sm font-medium text-slate-700">
                    Time
                    <input
                      type="time"
                      required
                      value={form.time}
                      onChange={(event) => setForm((current) => ({ ...current, time: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                  </label>
                  {form.frequency === 'weekly' && (
                    <fieldset>
                      <legend className="mb-2 text-sm font-medium text-slate-700">Repeat on</legend>
                      <div className="flex flex-wrap gap-2">
                        {WEEKDAYS.map((day) => (
                          <label key={day.value} className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs ${
                            form.weekdays.includes(day.value)
                              ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 text-slate-600'
                          }`}>
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={form.weekdays.includes(day.value)}
                              onChange={() => toggleWeekday(day.value)}
                            />
                            {day.label}
                          </label>
                        ))}
                      </div>
                      {form.weekdays.length === 0 && <p className="mt-1 text-xs text-rose-600">Choose at least one day.</p>}
                    </fieldset>
                  )}
                </>
              ) : (
                <label className="block text-sm font-medium text-slate-700">
                  Cron expression (minute hour day-of-month month day-of-week)
                  <input
                    required
                    value={form.cronExpression}
                    onChange={(event) => setForm((current) => ({ ...current, cronExpression: event.target.value }))}
                    placeholder="0 21 * * 1,3"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </label>
              )}
              <label className="block text-sm font-medium text-slate-700">
                Timezone (IANA)
                <input
                  required
                  value={form.timezone}
                  onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))}
                  placeholder="Asia/Karachi"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">Defaults to Asia/Karachi. Example: America/New_York or UTC.</span>
              </label>
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button type="button" onClick={closeForm} className="rounded-lg border border-slate-200 px-4 py-2 text-sm text-slate-700">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyId) || (form.frequency === 'weekly' && form.weekdays.length === 0)}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busyId ? 'Saving…' : editing ? 'Save changes' : 'Create schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
