/**
 * Public admission form (no sign-in). When the server can send email, the applicant verifies their address with a
 * code and every later step is emailed to them. When it can't, there is no code step and no promise of an email:
 * the Admission office contacts the applicant by phone.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, CheckCircle2, Mail, MailWarning, Phone } from 'lucide-react';
import AuthShell from '../components/AuthShell';
import BrandMark from '../components/BrandMark';
import { CopyButton } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ums from '../lib/umsStore';

const STEPS_WITH_EMAIL = [
  'Verify your email and fill in your details',
  'The Admission office reviews your application',
  'You get the decision by email. If approved, visit the Admission department with your documents',
];
const STEPS_BY_PHONE = [
  'Fill in your details and send the form',
  'The Admission office reviews your application',
  'The office contacts you with the decision. If approved, visit the Admission department with your documents',
];

const EMPTY = { name: '', email: '', phone: '', cnic: '', dateOfBirth: '', gender: '', address: '', previousQualification: '', marksPercent: '', programId: '' };
const NO_CHECK = { stage: 'idle', token: '', code: '', sending: false, checking: false, wait: 0, error: '', notice: '' };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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
  const [f, setF] = useState(EMPTY);
  const [check, setCheck] = useState(NO_CHECK); // email verification
  const [done, setDone] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const codeRef = useRef(null);
  const loadInfo = () => ums.admissionPublic().then(setInfo).catch((e) => setErr(friendlyError(e)));
  useEffect(() => { loadInfo(); }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const university = info?.university || 'Feham University';
  const today = new Date().toISOString().slice(0, 10);
  const byEmail = info?.emailCheck !== false; // false: this server sends no email
  const verified = check.stage === 'verified';
  const ready = verified || !byEmail; // the details can be filled in and sent

  // Resend countdown.
  useEffect(() => {
    if (check.wait <= 0) return undefined;
    const id = setTimeout(() => setCheck((c) => ({ ...c, wait: c.wait - 1 })), 1000);
    return () => clearTimeout(id);
  }, [check.wait]);

  function changeEmail(e) {
    setF((x) => ({ ...x, email: e.target.value }));
    if (check.stage !== 'idle') setCheck(NO_CHECK); // a new address needs a new code
  }

  async function sendCode() {
    const email = f.email.trim();
    if (!EMAIL_RE.test(email)) { setCheck((c) => ({ ...c, error: 'Enter a valid email address first.' })); return; }
    setCheck((c) => ({ ...c, sending: true, error: '', notice: '' }));
    try {
      const r = await ums.sendAdmissionCode(email);
      setCheck((c) => ({
        ...c, stage: 'sent', code: '', sending: false, wait: r.resendAfter || 60,
        notice: `We sent a 6-digit code to ${email}. It expires in ${r.expiresInMinutes} minutes. Check your spam folder if you don't see it.`,
      }));
      setTimeout(() => codeRef.current?.focus(), 50);
    } catch (e) {
      if (e.code === 'EMAIL_NOT_CONFIGURED') { setCheck(NO_CHECK); loadInfo(); return; } // email was switched off meanwhile
      setCheck((c) => ({ ...c, sending: false, error: friendlyError(e), wait: e.data?.retryAfter || c.wait }));
    }
  }

  async function verifyCode(code = check.code) {
    if (!/^\d{6}$/.test(code)) { setCheck((c) => ({ ...c, error: 'Enter the 6-digit code from the email.' })); return; }
    setCheck((c) => ({ ...c, checking: true, error: '' }));
    try {
      const r = await ums.verifyAdmissionCode(f.email.trim(), code);
      setCheck({ ...NO_CHECK, stage: 'verified', token: r.verificationToken });
    } catch (e) {
      setCheck((c) => ({ ...c, checking: false, error: friendlyError(e), code: '' }));
      codeRef.current?.focus();
    }
  }

  function onCode(e) {
    const code = e.target.value.replace(/\D/g, '').slice(0, 6);
    setCheck((c) => ({ ...c, code, error: '' }));
    if (code.length === 6 && !check.checking) verifyCode(code);
  }

  async function submit(e) {
    e.preventDefault();
    if (!ready) { setErr('Please verify your email address before submitting.'); return; }
    setBusy(true); setErr('');
    try {
      const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v !== ''));
      if (body.marksPercent) body.marksPercent = Number(body.marksPercent);
      const res = await ums.applyAdmission({ ...body, verificationToken: check.token || undefined });
      setDone({ ...res, email: body.email, phone: body.phone });
      window.scrollTo?.({ top: 0 });
    } catch (e2) {
      if (e2.code === 'EMAIL_NOT_VERIFIED') { setCheck(NO_CHECK); loadInfo(); } // the verification expired, or email was switched on meanwhile
      setErr(friendlyError(e2));
    } finally { setBusy(false); }
  }

  function applyAgain() { setDone(null); setF(EMPTY); setCheck(NO_CHECK); setErr(''); }

  return (
    <AuthShell
      wide
      title="Apply for admission"
      subtitle={`${university} · online admission`}
      brandCopy={`Join ${university}. Apply online in a few minutes${!info ? '' : byEmail ? "; we'll keep you updated by email" : '; the Admission office will contact you'}.`}
      points={byEmail ? STEPS_WITH_EMAIL : STEPS_BY_PHONE}
      mobileBrand={(
        <div className="apply-mobile-brand">
          <BrandMark size="sm" />
          <span><strong>{university}</strong><small>Online admission</small></span>
        </div>
      )}
      footer={<p>Already a student? <Link to="/login" className="feham-auth-link">Log in</Link></p>}
    >
      {err && <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">{err}</p>}

      {done ? (
        <div className="apply-done" role="status">
          <span className="apply-done-icon"><CheckCircle2 className="w-7 h-7" aria-hidden="true" /></span>
          <p className="font-semibold text-emerald-900 text-lg">Application received</p>
          <p className="text-sm text-emerald-900 mt-1">Your application number is</p>
          <div className="apply-no">{done.applicationNo} <CopyButton text={done.applicationNo} /></div>
          {done.emailSent ? (
            <p className="text-sm text-emerald-900 inline-flex items-start gap-2 text-left"><Mail className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>We've emailed a confirmation to <strong>{done.email}</strong>. We'll email you the decision. If you're approved, visit the Admission department with your documents to complete your admission and get your student login.</span></p>
          ) : done.emailSent === undefined ? (
            <p className="text-sm text-emerald-900 inline-flex items-start gap-2 text-left"><Phone className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>Please note this number down. The Admission office will contact you on <strong>{done.phone}</strong> with the decision. If you're approved, visit the Admission department with your documents to complete your admission and get your student login.</span></p>
          ) : (
            <p className="text-sm text-amber-800 inline-flex items-start gap-2 text-left"><MailWarning className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>We couldn't send the confirmation email right now. Please keep your application number; the Admission office will contact you at <strong>{done.email}</strong>.</span></p>
          )}
          <div className="flex flex-wrap justify-center gap-2 mt-4">
            <Link to="/login" className="feham-btn">Back to login</Link>
            <button type="button" className="feham-btn-ghost" onClick={applyAgain}>New application</button>
          </div>
        </div>
      ) : info && !info.open ? (
        <p className="feham-alert text-sm">Admissions are closed at the moment. Please check again later.</p>
      ) : !info ? (
        !err && <p className="text-sm text-gray-600" role="status">Loading the form…</p>
      ) : (
        <form onSubmit={submit} className="apply-form">
          {byEmail && <fieldset className="apply-section">
            <legend className="sr-only">Verify your email</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">1</span>Verify your email</p>
            <div className="apply-email-row">
              <Field label="Email" required hint={verified ? undefined : 'Use an email you can open: we send a code to it, and every update about your application.'}>
                <span className={`apply-email-input ${verified ? 'is-verified' : ''}`}>
                  <input type="email" className="feham-field" required maxLength={200} autoComplete="email" inputMode="email"
                    placeholder="you@gmail.com" value={f.email} onChange={changeEmail} readOnly={verified} aria-describedby="apply-email-status" />
                  {verified && <span className="apply-verified"><BadgeCheck className="w-4 h-4" aria-hidden="true" />Verified</span>}
                </span>
              </Field>
              {verified ? (
                <button type="button" className="feham-btn-ghost apply-email-btn" onClick={() => setCheck(NO_CHECK)}>Change</button>
              ) : (
                <button type="button" className="feham-btn apply-email-btn" onClick={sendCode} disabled={check.sending || check.wait > 0}>
                  {check.sending ? 'Sending…' : check.stage === 'sent' ? (check.wait > 0 ? `Resend in ${check.wait}s` : 'Resend code') : 'Send code'}
                </button>
              )}
            </div>

            {check.stage === 'sent' && (
              <div className="apply-code">
                <Field label="6-digit code" required>
                  <input ref={codeRef} className="feham-field apply-code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                    placeholder="••••••" value={check.code} onChange={onCode} aria-describedby="apply-email-status" />
                </Field>
                <button type="button" className="feham-btn apply-email-btn" onClick={() => verifyCode()} disabled={check.checking || check.code.length !== 6}>
                  {check.checking ? 'Checking…' : 'Verify'}
                </button>
              </div>
            )}
            <div id="apply-email-status" aria-live="polite">
              {check.notice && check.stage === 'sent' && <p className="apply-note">{check.notice}</p>}
              {check.error && <p className="apply-note is-error" role="alert">{check.error}</p>}
              {verified && <p className="apply-note is-ok">Email verified. Now fill in the rest of the form.</p>}
            </div>
          </fieldset>}

          <fieldset className={`apply-section ${ready ? '' : 'is-waiting'}`} disabled={!ready}>
            <legend className="sr-only">Personal details</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">{byEmail ? 2 : 1}</span>Personal details</p>
            <div className="apply-grid">
              <Field label="Full name" required full>
                <input className="feham-field" required maxLength={120} autoComplete="name" value={f.name} onChange={set('name')} />
              </Field>
              {!byEmail && (
                <Field label="Email" required>
                  <input type="email" className="feham-field" required maxLength={200} autoComplete="email" inputMode="email"
                    placeholder="you@gmail.com" value={f.email} onChange={changeEmail} />
                </Field>
              )}
              <Field label="Phone" required={!byEmail} hint={byEmail ? undefined : 'The Admission office will call this number.'}>
                <input type="tel" className="feham-field" required={!byEmail} maxLength={30} autoComplete="tel" inputMode="tel" placeholder="03xx-xxxxxxx" value={f.phone} onChange={set('phone')} />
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

          <fieldset className={`apply-section ${ready ? '' : 'is-waiting'}`} disabled={!ready}>
            <legend className="sr-only">Academic details</legend>
            <p className="apply-section-title" aria-hidden="true"><span className="apply-step">{byEmail ? 3 : 2}</span>Academic details</p>
            <div className="apply-grid">
              <Field label="Program" required full>
                <select className="feham-field" required value={f.programId} onChange={set('programId')}>
                  <option value="">Choose a program</option>
                  {(info.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
                </select>
              </Field>
              <Field label="Last qualification" hint="e.g. FSc Pre-Engineering, ICS, A-Levels">
                <input className="feham-field" maxLength={200} value={f.previousQualification} onChange={set('previousQualification')} />
              </Field>
              <Field label="Marks %">
                <input type="number" min="0" max="100" step="0.1" inputMode="decimal" className="feham-field" placeholder="e.g. 78.5" value={f.marksPercent} onChange={set('marksPercent')} />
              </Field>
              <Field label="Home address" full>
                <textarea className="feham-field" rows={2} maxLength={500} autoComplete="street-address" value={f.address} onChange={set('address')} />
              </Field>
            </div>
          </fieldset>

          <div className="apply-actions">
            <button type="submit" className="feham-btn w-full justify-center" disabled={busy || !ready}>
              {busy ? 'Submitting…' : ready ? 'Submit application' : 'Verify your email to continue'}
            </button>
            <p>Fields marked <span className="apply-req">*</span> are required.{byEmail && " You'll receive a confirmation email."}</p>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
