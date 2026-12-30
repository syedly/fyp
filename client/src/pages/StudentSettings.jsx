/**
 * Student settings (hub "Settings", lib/portalHubs): contact details, notifications, dashboard sections, course names
 * and colours, display and security. Everything is stored on the server for this account (lib/preferencesStore).
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, KeyRound, Loader2, LogOut, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PageHead } from '../components/admin/AcademicUI';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import PhotoEditor from '../components/PhotoEditor';
import { studentDashboard, dateTime } from '../lib/dashboardStore';
import { friendlyError } from '../lib/api';
import { courseLook, loadPreferences, saveContact, saveCourse, savePreferences, usePreferences } from '../lib/preferencesStore';

/** Page frame: heading, load error, "Saved" message. `children` gets { prefs, run }: run(fn) saves and reports. */
function SettingsPage({ title, subtitle, children }) {
  const { user } = useAuth();
  const s = usePreferences();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    if (!saved) return undefined;
    const timer = setTimeout(() => setSaved(0), 2500);
    return () => clearTimeout(timer);
  }, [saved]);
  async function run(fn) {
    setError('');
    try { await fn(); setSaved(Date.now()); return true; } catch (e) { setSaved(0); setError(friendlyError(e)); return false; }
  }
  return (
    <div className="sset">
      <PageHead title={title} subtitle={subtitle} actions={<span className={`sset-saved ${saved ? 'is-on' : ''}`} role="status">{saved ? <><Check className="w-4 h-4" /> Saved</> : ''}</span>} />
      <ErrorState message={error} />
      {!s.loaded ? (s.error ? <ErrorState message={s.error} onRetry={() => loadPreferences(user._id)} /> : <LoadingState text="Loading your settings…" />) : children({ ...s, run })}
    </div>
  );
}

function Switch({ checked, onChange, label, hint }) {
  return (
    <label className="sset-switch">
      <span className="min-w-0"><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}

const without = (list, key, off) => (off ? [...new Set([...list, key])] : list.filter((x) => x !== key));

/** The student's dashboard data (profile and courses), shared with the layout. */
function useDash() {
  const { user } = useAuth();
  const [dash, setDash] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { if (user?._id) studentDashboard(user._id).then(setDash).catch((e) => setError(e.message)); }, [user?._id]);
  return { dash, error };
}

/* ───────── Profile & contact ───────── */

function ContactForm({ account, run }) {
  const [f, setF] = useState({ personalEmail: account.personalEmail, ...account.contact });
  const [busy, setBusy] = useState(false);
  const field = (key, label, props = {}) => (
    <label className="sset-field"><span>{label}</span>
      <input className="feham-field" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...props} />
    </label>
  );
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    await run(() => saveContact(f));
    setBusy(false);
  }
  return (
    <form className="tdash-card" onSubmit={submit} aria-label="Contact details">
      <div className="tdash-card-head"><h3>Contact details</h3></div>
      <p className="tdash-muted text-sm mb-3">The office uses these to reach you. Only you and the office can see them.</p>
      <div className="sset-form">
        {field('phone', 'Phone', { type: 'tel', maxLength: 20, autoComplete: 'tel', placeholder: '0300 1234567' })}
        {field('personalEmail', 'Personal email', { type: 'email', maxLength: 254, autoComplete: 'email' })}
        <div className="sset-wide">{field('address', 'Address', { maxLength: 300, autoComplete: 'street-address' })}</div>
        {field('emergencyName', 'Emergency contact name', { maxLength: 100 })}
        {field('emergencyRelation', 'Relation', { maxLength: 40, placeholder: 'Father, mother, guardian…' })}
        {field('emergencyPhone', 'Emergency contact phone', { type: 'tel', maxLength: 20 })}
      </div>
      <div className="mt-4 flex justify-end"><button type="submit" className="tdash-btn-primary" disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save contact details</button></div>
    </form>
  );
}

export function ProfileSettings() {
  const { user } = useAuth();
  const { dash } = useDash();
  const p = dash?.profile;
  return (
    <SettingsPage title="Profile & contact" subtitle="Your university record, and the contact details you keep up to date yourself.">
      {({ account, run }) => (
        <div className="sset-two">
          <section className="tdash-card" aria-label="University record">
            <div className="tdash-card-head"><h3>University record</h3></div>
            <PhotoEditor id={user._id} name={account.name} own />
            <dl className="sset-dl">
              {[['Name', account.name], ['Roll number', p?.rollNumber], ['University email', account.email], ['Program', p?.program], ['Department', p?.department], ['Section', p?.section],
                ['Semester', p?.currentSemester], ['Term', p?.semester], ['Batch', p?.batch]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || (dash ? '—' : '…')}</dd></div>)}
            </dl>
            <p className="tdash-muted text-xs mt-3">Something wrong here? The office keeps this record: <Link className="text-[#0d8f84] font-semibold hover:underline" to="/student/applications">send an application</Link>.</p>
          </section>
          <ContactForm account={account} run={run} />
        </div>
      )}
    </SettingsPage>
  );
}

/* ───────── Notifications ───────── */

export function NotificationSettings() {
  return (
    <SettingsPage title="Notifications" subtitle="Choose what reaches your notification bell.">
      {({ preferences: { mutedNotifications: muted }, options, run }) => (
        <div className="sset-two">
          <section className="tdash-card" aria-label="Notifications you can switch off">
            <div className="tdash-card-head"><h3>You choose</h3></div>
            {options.notifications.map((g) => (
              <Switch key={g.key} label={g.label} hint={g.hint} checked={!muted.includes(g.key)} onChange={(on) => run(() => savePreferences({ mutedNotifications: without(muted, g.key, !on) }))} />
            ))}
          </section>
          <section className="tdash-card" aria-label="Always on">
            <div className="tdash-card-head"><h3>Always on</h3><ShieldCheck className="w-4 h-4 text-[#0d8f84]" /></div>
            <ul className="sset-list">{options.alwaysOn.map((x) => <li key={x}><Check className="w-4 h-4" aria-hidden="true" /> {x}</li>)}</ul>
            <p className="tdash-muted text-xs mt-3">Switching a notification off does not hide the information: announcements, messages and your timetable stay on their own pages.</p>
          </section>
        </div>
      )}
    </SettingsPage>
  );
}

/* ───────── Dashboard ───────── */

export function DashboardSettings() {
  return (
    <SettingsPage title="Dashboard" subtitle="Choose the sections you want to see on your dashboard.">
      {({ preferences: { hiddenWidgets: hidden }, options, run }) => (
        <section className="tdash-card" aria-label="Dashboard sections">
          <div className="tdash-card-head">
            <h3>Sections</h3>
            {hidden.length > 0 && <button type="button" className="sset-link" onClick={() => run(() => savePreferences({ hiddenWidgets: [] }))}><RotateCcw className="w-3.5 h-3.5" /> Show all</button>}
          </div>
          <div className="sset-grid">
            {options.widgets.map((w) => (
              <Switch key={w.key} label={w.label} checked={!hidden.includes(w.key)} onChange={(on) => run(() => savePreferences({ hiddenWidgets: without(hidden, w.key, !on) }))} />
            ))}
          </div>
          <p className="tdash-muted text-xs mt-3">Attendance shortage warnings and exam schedules always stay on the dashboard.</p>
        </section>
      )}
    </SettingsPage>
  );
}

/* ───────── Courses ───────── */

function CourseRow({ course, preferences, colors, run }) {
  const look = courseLook(preferences, course.offeringId);
  const [name, setName] = useState(look.name);
  const save = (body) => run(() => saveCourse(course.offeringId, { nickname: name.trim(), color: look.color, ...body }));
  return (
    <li className={`sset-course ${look.color ? `pc-${look.color}` : ''}`}>
      <div className="min-w-0"><b>{course.title}</b><small>{course.code}{course.teacher ? ` · ${course.teacher.name}` : ''}</small></div>
      <form onSubmit={(e) => { e.preventDefault(); save({}); }}>
        <label className="sr-only" htmlFor={`nick-${course.offeringId}`}>Your name for {course.title}</label>
        <input id={`nick-${course.offeringId}`} className="feham-field" maxLength={40} placeholder="Your own name, e.g. Prog" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="tdash-btn-ghost" disabled={name.trim() === look.name}>Save</button>
      </form>
      <div className="sset-colors" role="group" aria-label={`Colour of ${course.title}`}>
        {colors.map((c) => (
          <button key={c} type="button" className={`pc-${c}`} aria-label={c} aria-pressed={look.color === c} title={look.color === c ? `Remove ${c}` : c} onClick={() => save({ nickname: look.name, color: look.color === c ? '' : c })}>{look.color === c && <Check className="w-3.5 h-3.5" />}</button>
        ))}
      </div>
    </li>
  );
}

export function CourseSettings() {
  const { dash, error } = useDash();
  const courses = (dash?.courses || []).filter((c) => c.offeringId);
  return (
    <SettingsPage title="My courses" subtitle="Give a course your own short name and colour. Only you see them; your printed timetable and transcript keep the official title.">
      {({ preferences, options, run }) => (error ? <ErrorState message={error} /> : !dash ? <LoadingState text="Loading your courses…" /> : !courses.length ? <EmptyState title="No courses yet">Your courses appear here once the office places you in a class.</EmptyState> : (
        <ul className="tdash-card sset-courses">{courses.map((c) => <CourseRow key={c.offeringId} course={c} preferences={preferences} colors={options.colors} run={run} />)}</ul>
      ))}
    </SettingsPage>
  );
}

/* ───────── Display ───────── */

const DISPLAY = [
  ['textSize', 'Text size', [['normal', 'Normal'], ['large', 'Large'], ['larger', 'Larger']]],
  ['contrast', 'Contrast', [['normal', 'Normal'], ['high', 'High: darker text and clearer borders']]],
  ['motion', 'Movement', [['normal', 'Animations on'], ['reduced', 'Reduced: no animations']]],
];

export function DisplaySettings() {
  return (
    <SettingsPage title="Display" subtitle="Changes apply at once, on every device where you sign in.">
      {({ preferences, run }) => (
        <div className="sset-three">
          {DISPLAY.map(([key, label, choices]) => (
            <fieldset key={key} className="tdash-card sset-choice">
              <legend>{label}</legend>
              {choices.map(([value, text]) => (
                <label key={value}><input type="radio" name={key} checked={preferences[key] === value} onChange={() => run(() => savePreferences({ [key]: value }))} /> <span className={key === 'textSize' ? `is-${value}` : ''}>{text}</span></label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
    </SettingsPage>
  );
}

/* ───────── Security ───────── */

export function SecuritySettings() {
  const { logout } = useAuth();
  return (
    <SettingsPage title="Security" subtitle="Your password and this session.">
      {({ account }) => (
        <div className="sset-two">
          <section className="tdash-card" aria-label="Password">
            <div className="tdash-card-head"><h3>Password</h3><KeyRound className="w-4 h-4 text-[#0d8f84]" /></div>
            <p className="tdash-muted text-sm mb-3">Changing your password signs you out on every other device.</p>
            <Link to="/change-password" className="tdash-btn-primary"><KeyRound className="w-4 h-4" /> Change password</Link>
          </section>
          <section className="tdash-card" aria-label="Session">
            <div className="tdash-card-head"><h3>This session</h3></div>
            <p className="text-sm mb-3"><span className="tdash-muted">Last sign-in:</span> <strong>{account.lastLoginAt ? dateTime(account.lastLoginAt) : '—'}</strong></p>
            <button type="button" className="tdash-btn-ghost" onClick={logout}><LogOut className="w-4 h-4" /> Sign out</button>
          </section>
        </div>
      )}
    </SettingsPage>
  );
}
