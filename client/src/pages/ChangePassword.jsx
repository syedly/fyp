import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AuthShell from '../components/AuthShell';

const POLICY = /^(?=.*[a-zA-Z])(?=.*\d).{8,128}$/;

function PasswordField({ label, value, onChange, autoComplete, show, onToggle }) {
  return (
    <label className="feham-label">
      {label}
      <span className="feham-auth-input mt-1.5">
        <Lock className="feham-auth-input-icon" aria-hidden="true" />
        <input
          className="feham-field feham-auth-field feham-auth-field-password"
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
        />
        <button type="button" className="feham-auth-eye" onClick={onToggle} aria-label={show ? 'Hide passwords' : 'Show passwords'}>
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </span>
    </label>
  );
}

export default function ChangePassword() {
  const { user, changePassword, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const forced = !!user?.mustChangePassword;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!POLICY.test(form.next)) return setError('The new password needs 8+ characters with at least one letter and one number.');
    if (form.next !== form.confirm) return setError('The new passwords do not match.');
    if (form.next === form.current) return setError('Choose a password different from the current one.');
    setSaving(true);
    try {
      await changePassword(form.current, form.next);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthShell
      title={forced ? 'Choose a new password' : 'Change password'}
      subtitle={forced
        ? 'Your account was set up with a one-time password. Choose your own password to continue.'
        : 'Your other devices will be logged out.'}
      footer={(
        <p>
          {forced ? 'Not you? ' : ''}
          <button type="button" className="feham-auth-link" onClick={forced ? logout : () => navigate(-1)}>
            {forced ? 'Log out' : '← Back'}
          </button>
        </p>
      )}
    >
      {error && <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">{error}</p>}
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField label={forced ? 'One-time password' : 'Current password'} value={form.current} autoComplete="current-password"
          onChange={(v) => setForm((f) => ({ ...f, current: v }))} show={show} onToggle={() => setShow((s) => !s)} />
        <PasswordField label="New password (8+ characters, a letter and a number)" value={form.next} autoComplete="new-password"
          onChange={(v) => setForm((f) => ({ ...f, next: v }))} show={show} onToggle={() => setShow((s) => !s)} />
        <PasswordField label="Confirm new password" value={form.confirm} autoComplete="new-password"
          onChange={(v) => setForm((f) => ({ ...f, confirm: v }))} show={show} onToggle={() => setShow((s) => !s)} />
        <button className="feham-btn feham-auth-submit w-full" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save new password →'}
        </button>
      </form>
    </AuthShell>
  );
}
