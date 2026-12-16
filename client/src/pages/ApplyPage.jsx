/** Public admission form (no sign-in) and application status tracking. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthShell from '../components/AuthShell';
import { friendlyError } from '../lib/api';
import * as ums from '../lib/umsStore';

export default function ApplyPage() {
  const [info, setInfo] = useState(null);
  const [mode, setMode] = useState('apply');
  const [f, setF] = useState({ name: '', email: '', phone: '', cnic: '', dateOfBirth: '', gender: '', address: '', previousQualification: '', marksPercent: '', programId: '' });
  const [track, setTrack] = useState({ applicationNo: '', email: '' });
  const [done, setDone] = useState(null);
  const [status, setStatus] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { ums.admissionPublic().then(setInfo).catch((e) => setErr(friendlyError(e))); }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
      if (body.marksPercent) body.marksPercent = Number(body.marksPercent);
      setDone(await ums.applyAdmission(body));
    } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  async function check(e) {
    e.preventDefault();
    setBusy(true); setErr(''); setStatus(null);
    try { setStatus((await ums.admissionStatus(track.applicationNo.trim(), track.email.trim())).application); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }

  return (
    <AuthShell
      title={mode === 'apply' ? 'Apply for admission' : 'Check your application'}
      subtitle={info?.university ? `${info.university} · online admission` : 'Online admission'}
      footer={<p>Already a student? <Link to="/login" className="feham-auth-link">Log in</Link></p>}
    >
      <div className="feham-tabs mb-4" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'apply'} className="feham-tab" onClick={() => setMode('apply')}>Apply</button>
        <button type="button" role="tab" aria-selected={mode === 'track'} className="feham-tab" onClick={() => setMode('track')}>Track status</button>
      </div>
      {err && <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">{err}</p>}
      {mode === 'apply' && (done ? (
        <div className="feham-alert text-sm bg-emerald-50 text-emerald-900 p-4 rounded">
          <p className="font-semibold">Application received.</p>
          <p className="mt-1">Your application number is <strong>{done.applicationNo}</strong>. Keep it with your email to track the status. The Admission office will contact you.</p>
        </div>
      ) : info && !info.open ? (
        <p className="text-sm text-gray-600">Admissions are closed at the moment. Please check again later.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm">Full name *<input className="feham-field mt-1" required maxLength={120} value={f.name} onChange={set('name')} /></label>
          <label className="block text-sm">Email *<input type="email" className="feham-field mt-1" required maxLength={200} value={f.email} onChange={set('email')} /></label>
          <label className="block text-sm">Program *
            <select className="feham-field mt-1" required value={f.programId} onChange={set('programId')}>
              <option value="">Choose a program</option>
              {(info?.programs || []).map((p) => <option key={p._id} value={p._id}>{p.name}{p.code ? ` (${p.code})` : ''}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">Phone<input className="feham-field mt-1" maxLength={30} value={f.phone} onChange={set('phone')} /></label>
            <label className="text-sm">CNIC / B-Form<input className="feham-field mt-1" maxLength={20} value={f.cnic} onChange={set('cnic')} /></label>
            <label className="text-sm">Date of birth<input type="date" className="feham-field mt-1" value={f.dateOfBirth} onChange={set('dateOfBirth')} /></label>
            <label className="text-sm">Gender<select className="feham-field mt-1" value={f.gender} onChange={set('gender')}><option value="">—</option><option>Female</option><option>Male</option><option>Other</option></select></label>
            <label className="text-sm">Last qualification<input className="feham-field mt-1" maxLength={200} placeholder="e.g. FSc Pre-Engineering" value={f.previousQualification} onChange={set('previousQualification')} /></label>
            <label className="text-sm">Marks %<input type="number" min="0" max="100" step="0.1" className="feham-field mt-1" value={f.marksPercent} onChange={set('marksPercent')} /></label>
          </div>
          <label className="block text-sm">Address<textarea className="feham-field mt-1" rows={2} maxLength={500} value={f.address} onChange={set('address')} /></label>
          <button type="submit" className="feham-btn w-full justify-center" disabled={busy || !info}>{busy ? 'Submitting…' : 'Submit application'}</button>
        </form>
      ))}
      {mode === 'track' && (
        <form onSubmit={check} className="space-y-3">
          <label className="block text-sm">Application number<input className="feham-field mt-1" required placeholder="ADM-2026-…" value={track.applicationNo} onChange={(e) => setTrack({ ...track, applicationNo: e.target.value })} /></label>
          <label className="block text-sm">Email<input type="email" className="feham-field mt-1" required value={track.email} onChange={(e) => setTrack({ ...track, email: e.target.value })} /></label>
          <button type="submit" className="feham-btn w-full justify-center" disabled={busy}>Check status</button>
          {status && (
            <div className="text-sm p-3 rounded bg-gray-50">
              <p><strong>{status.applicationNo}</strong> · {status.programId?.name}</p>
              <p className="mt-1">Status: <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${ums.ADMISSION_STATUS_STYLE[status.status]}`}>{ums.spaced(status.status)}</span></p>
              {status.remarks && <p className="mt-1 text-gray-600">{status.remarks}</p>}
              {status.status === 'Approved' && <p className="mt-1">Your student account has been created. The Admission office will give you your first password; then <Link to="/login" className="feham-auth-link">log in</Link>.</p>}
            </div>
          )}
        </form>
      )}
    </AuthShell>
  );
}
