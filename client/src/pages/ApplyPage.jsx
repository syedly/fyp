/** Public admission form (no sign-in) and application status tracking. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import BrandMark from '../components/BrandMark';
import { CopyButton } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ums from '../lib/umsStore';

const STEPS = [
  'Fill in your details and choose a program',
  'The Admission office reviews your application',
  'Approved? Your student account is created for you',
];

const EMPTY = { name: '', email: '', phone: '', cnic: '', dateOfBirth: '', gender: '', address: '', previousQualification: '', marksPercent: '', programId: '' };

function Field({ label, required, hint, full, children }) {
  return (
    <label className={`apply-field ${full ? 'is-full' : ''}`}>
      <span>{label}{required && <span className="apply-req" aria-hidden="true"> *</span>}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export default function ApplyPage() {
  const [info, setInfo] = useState(null);
  const [mode, setMode] = useState('apply');
  const [f, setF] = useState(EMPTY);
  const [track, setTrack] = useState({ applicationNo: '', email: '' });
  const [done, setDone] = useState(null);
  const [status, setStatus] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { ums.admissionPublic().then(setInfo).catch((e) => setErr(friendlyError(e))); }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const university = info?.university || 'Feham University';
  const today = new Date().toISOString().slice(0, 10);

  function switchMode(m) { setMode(m); setErr(''); }

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v !== ''));
      if (body.marksPercent) body.marksPercent = Number(body.marksPercent);
      const res = await ums.applyAdmission(body);
      setDone({ ...res, email: body.email });
      window.scrollTo?.({ top: 0 });
    } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  async function check(e) {
    e.preventDefault();
    setBusy(true); setErr(''); setStatus(null);
    try { setStatus((await ums.admissionStatus(track.applicationNo.trim(), track.email.trim())).application); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  function trackThis() {
    setTrack({ applicationNo: done.applicationNo, email: done.email || '' });
    setStatus(null);
    switchMode('track');
  }
  function applyAgain() { setDone(null); setF(EMPTY); }

  return (
    <AuthShell
      wide
      title={mode === 'apply' ? 'Apply for admission' : 'Check your application'}
      subtitle={mode === 'apply' ? `${university} · online admission` : 'Enter your application number and the email you applied with.'}
      brandCopy={`Join ${university}. Apply online in a few minutes and track your application anytime.`}
      points={STEPS}
      mobileBrand={(
        <div className="apply-mobile-brand">
          <BrandMark size="sm" />
          <span><strong>{university}</strong><small>Online admission</small></span>
        </div>
      )}
      footer={<p>Already a student? <Link to="/login" className="feham-auth-link">Log in</Link></p>}
    >
      <div className="feham-tabs mb-4" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'apply'} className="feham-tab" onClick={() => switchMode('apply')}>Apply</button>
        <button type="button" role="tab" aria-selected={mode === 'track'} className="feham-tab" onClick={() => switchMode('track')}>Track status</button>
      </div>
      {err && <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">{err}</p>}

      {mode === 'apply' && (done ? (
        <div className="apply-done" role="status">
          <span className="apply-done-icon"><CheckCircle2 className="w-7 h-7" aria-hidden="true" /></span>
          <p className="font-semibold text-emerald-900 text-lg">Application received</p>
          <p className="text-sm text-emerald-900 mt-1">Your application number is</p>
          <div className="apply-no">{done.applicationNo} <CopyButton text={done.applicationNo} /></div>
          <p className="text-sm text-emerald-900">Keep it with your email to track the status. The Admission office will contact you.</p>
          <div className="flex flex-wrap justify-center gap-2 mt-4">
            <button type="button" className="feham-btn" onClick={trackThis}>Track this application</button>
            <button type="button" className="feham-btn-ghost" onClick={applyAgain}>New application</button>
          </div>
        </div>
      ) : info && !info.open ? (
        <p className="feham-alert text-sm">Admissions are closed at the moment. Please check again later.</p>
      ) : (
        <form onSubmit={submit} className="apply-form">
          <fieldset className="apply-section">
            <legend className="sr-only">Personal details</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">1</span>Personal details</p>
            <div className="apply-grid">
              <Field label="Full name" required full>
                <input className="feham-field" required maxLength={120} autoComplete="name" value={f.name} onChange={set('name')} />
              </Field>
              <Field label="Email" required hint="We'll use it for your application updates.">
                <input type="email" className="feham-field" required maxLength={200} autoComplete="email" inputMode="email" value={f.email} onChange={set('email')} />
              </Field>
              <Field label="Phone">
                <input type="tel" className="feham-field" maxLength={30} autoComplete="tel" inputMode="tel" placeholder="03xx-xxxxxxx" value={f.phone} onChange={set('phone')} />
              </Field>
              <Field label="CNIC / B-Form">
                <input className="feham-field" maxLength={20} inputMode="numeric" placeholder="35202-1234567-1" value={f.cnic} onChange={set('cnic')} />
              </Field>
              <Field label="Date of birth">
                <input type="date" className="feham-field" max={today} autoComplete="bday" value={f.dateOfBirth} onChange={set('dateOfBirth')} />
              </Field>
              <Field label="Gender">
                <select className="feham-field" value={f.gender} onChange={set('gender')}>
                  <option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Other</option>
                </select>
              </Field>
            </div>
          </fieldset>

          <fieldset className="apply-section">
            <legend className="sr-only">Academic details</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">2</span>Academic details</p>
            <div className="apply-grid">
              <Field label="Program" required full>
                <select className="feham-field" required value={f.programId} onChange={set('programId')} disabled={!info}>
                  <option value="">{info ? 'Choose a program' : 'Loading programs…'}</option>
                  {(info?.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
                </select>
              </Field>
              <Field label="Last qualification" hint="e.g. FSc Pre-Engineering, ICS, A-Levels">
                <input className="feham-field" maxLength={200} value={f.previousQualification} onChange={set('previousQualification')} />
              </Field>
              <Field label="Marks %">
                <input type="number" min="0" max="100" step="0.1" inputMode="decimal" className="feham-field" placeholder="e.g. 78.5" value={f.marksPercent} onChange={set('marksPercent')} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="apply-section">
            <legend className="sr-only">Address</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">3</span>Address</p>
            <Field label="Home address" full>
              <textarea className="feham-field" rows={2} maxLength={500} autoComplete="street-address" value={f.address} onChange={set('address')} />
            </Field>
          </fieldset>

          <div className="apply-actions">
            <button type="submit" className="feham-btn w-full justify-center" disabled={busy || !info}>{busy ? 'Submitting…' : 'Submit application'}</button>
            <p>Fields marked <span className="apply-req">*</span> are required.</p>
          </div>
        </form>
      ))}

      {mode === 'track' && (
        <form onSubmit={check} className="apply-form">
          <div className="apply-grid">
            <Field label="Application number" required>
              <input className="feham-field" required maxLength={40} autoCapitalize="characters" placeholder="ADM-2026-…" value={track.applicationNo} onChange={(e) => setTrack({ ...track, applicationNo: e.target.value })} />
            </Field>
            <Field label="Email" required>
              <input type="email" className="feham-field" required inputMode="email" autoComplete="email" value={track.email} onChange={(e) => setTrack({ ...track, email: e.target.value })} />
            </Field>
          </div>
          <button type="submit" className="feham-btn w-full justify-center" disabled={busy}>{busy ? 'Checking…' : 'Check status'}</button>
          {status && (
            <div className="apply-status" role="status">
              <div className="apply-status-row"><span>Application</span><strong>{status.applicationNo}</strong></div>
              {status.programId?.name && <div className="apply-status-row"><span>Program</span><strong>{status.programId.name}</strong></div>}
              <div className="apply-status-row"><span>Status</span><span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${ums.ADMISSION_STATUS_STYLE[status.status]}`}>{ums.spaced(status.status)}</span></div>
              {status.remarks && <p className="text-gray-600">{status.remarks}</p>}
              {status.status === 'Approved' && <p>Your student account has been created. The Admission office will give you your first password; then <Link to="/login" className="feham-auth-link">log in</Link>.</p>}
            </div>
          )}
        </form>
      )}
    </AuthShell>
  );
}
