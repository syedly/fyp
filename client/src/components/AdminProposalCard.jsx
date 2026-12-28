/**
 * A high-risk action the admin AI assistant proposed (delete an account, send email, grant admin access, suspend
 * a site, ...). Nothing has happened until the admin presses Confirm here; the server then checks permissions
 * again, runs it, and writes the audit log. The card loads its live state, so a reloaded chat shows what happened.
 */
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, ShieldAlert, XCircle } from 'lucide-react';
import { friendlyError } from '../lib/api';
import * as agent from '../lib/adminAgent';

const STATUS_TEXT = {
  pending: 'Waiting for your confirmation',
  confirmed: 'Done',
  cancelled: 'Cancelled — nothing was done',
  expired: 'Expired — nothing was done. Ask the assistant again if you still want it.',
  failed: 'Failed',
};

function ResultLines({ result }) {
  if (!result || typeof result !== 'object') return null;
  const text = JSON.stringify(result, null, 2);
  return (
    <details className="mt-2">
      <summary className="cursor-pointer text-xs text-teal-700">What changed</summary>
      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-[11px] text-slate-700">{text}</pre>
    </details>
  );
}

/** One line of sign-in details with a Copy button. */
function CopyLine({ label, value, copied, onCopy, strong }) {
  if (!value) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-28 flex-none text-slate-500">{label}</span>
      <code className={`rounded bg-white px-2 py-0.5 text-slate-900 ${strong ? 'text-sm font-semibold' : ''}`}>{value}</code>
      <button type="button" className="rounded p-1 text-slate-600 hover:bg-white" aria-label={`Copy the ${label.toLowerCase()}`} onClick={() => onCopy(label, value)}>
        <Copy className="h-3.5 w-3.5" />
      </button>
      {copied === label && <span className="text-emerald-700">Copied</span>}
    </div>
  );
}

/**
 * A new account's sign-in details: the official email (or roll number) to sign in with, the one-time password (only
 * right after Confirm; it is never stored), and the personal email, which is for contact only.
 */
function SignInDetails({ signIn, password, copied, onCopy }) {
  return (
    <div className="mt-2 space-y-1.5 rounded-lg border border-emerald-300 bg-white/70 p-2.5 text-xs">
      <p className="font-semibold text-emerald-900">How to sign in</p>
      <CopyLine label="Sign-in email" value={signIn.email} copied={copied} onCopy={onCopy} strong />
      {signIn.rollNumber && <CopyLine label="or roll number" value={signIn.rollNumber} copied={copied} onCopy={onCopy} strong />}
      {password
        ? <CopyLine label="One-time password" value={password} copied={copied} onCopy={onCopy} strong />
        : <p className="text-slate-500">The one-time password was shown only right after Confirm. If it is lost, use <strong>Reset password</strong> on People → All Users.</p>}
      {signIn.personalEmail && (
        <p className="text-slate-500">Personal email <span className="font-medium text-slate-700">{signIn.personalEmail}</span> is for contact only: it does not work for signing in.</p>
      )}
      {password && <p className="text-amber-800">Shown only now: give it to the person privately. They choose a new password when they first sign in.</p>}
    </div>
  );
}

export default function AdminProposalCard({ proposal: initial }) {
  const [proposal, setProposal] = useState(initial?.title ? initial : null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [secret, setSecret] = useState(null);
  const [copied, setCopied] = useState(false);
  const id = initial?.id;

  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    agent.getProposal(id)
      .then(({ proposal: live }) => { if (alive) setProposal(live); })
      .catch((err) => { if (alive && !initial?.title) setError(friendlyError(err)); });
    return () => { alive = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!proposal) {
    return error ? <p className="mt-2 text-xs text-amber-800">{error}</p> : null;
  }

  async function decide(kind) {
    setBusy(kind);
    setError('');
    try {
      const response = kind === 'confirm' ? await agent.confirmProposal(proposal.id) : await agent.cancelProposal(proposal.id);
      setProposal(response.proposal);
      if (response.secret) setSecret(response.secret);
    } catch (err) {
      setError(friendlyError(err));
      // The server sends the proposal's new state with the error (e.g. failed, already handled).
      agent.getProposal(proposal.id).then(({ proposal: live }) => setProposal(live)).catch(() => {});
    } finally { setBusy(''); }
  }

  function copy(label, value) {
    navigator.clipboard?.writeText(value).then(() => setCopied(label)).catch(() => {});
  }

  // Account cards confirmed before sign-in details were saved still have the email and roll number in their result.
  const signIn = proposal.result?.signIn || (proposal.tool === 'create_user_account' && proposal.result?.user
    ? { email: proposal.result.user.email, rollNumber: proposal.result.user.rollNumber }
    : null);
  const pending = proposal.status === 'pending' && new Date(proposal.expiresAt) > new Date();
  const tone = proposal.status === 'confirmed' ? 'border-emerald-300 bg-emerald-50/60' : proposal.status === 'failed' ? 'border-rose-300 bg-rose-50/60' : pending ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50';
  return (
    <div className={`mt-3 rounded-xl border ${tone} p-3 text-slate-700`} role="group" aria-label={`Action waiting for confirmation: ${proposal.title}`}>
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 flex-none text-amber-600" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-900">{proposal.title}</p>
          {proposal.risk && <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-800"><AlertTriangle className="h-3 w-3" /> {proposal.risk}</p>}
          {proposal.summary && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{proposal.summary}</p>}
        </div>
      </div>
      <p className="mt-2 flex items-center gap-1 text-xs font-semibold">
        {proposal.status === 'confirmed' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
        {['failed', 'cancelled', 'expired'].includes(proposal.status) && <XCircle className="h-3.5 w-3.5 text-rose-500" />}
        {pending ? `${STATUS_TEXT.pending} (until ${new Date(proposal.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})` : STATUS_TEXT[proposal.status === 'pending' ? 'expired' : proposal.status]}
      </p>
      {proposal.status === 'failed' && proposal.error && <p className="mt-1 text-xs text-rose-700">{proposal.error}</p>}
      {proposal.status === 'confirmed' && <ResultLines result={proposal.result} />}
      {proposal.status === 'confirmed' && signIn ? (
        <SignInDetails signIn={signIn} password={secret?.temporaryPassword} copied={copied} onCopy={copy} />
      ) : secret?.temporaryPassword && (
        <SignInDetails signIn={{}} password={secret.temporaryPassword} copied={copied} onCopy={copy} />
      )}
      {error && <p className="mt-2 text-xs text-rose-700" role="alert">{error}</p>}
      {pending && (
        <div className="mt-3 flex gap-2">
          <button type="button" className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-teal-700 disabled:opacity-60" disabled={!!busy} onClick={() => decide('confirm')}>
            {busy === 'confirm' ? 'Working…' : 'Confirm'}
          </button>
          <button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60" disabled={!!busy} onClick={() => decide('cancel')}>
            {busy === 'cancel' ? 'Cancelling…' : 'Cancel'}
          </button>
        </div>
      )}
    </div>
  );
}
