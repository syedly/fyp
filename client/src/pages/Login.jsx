import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AuthShell from '../components/AuthShell';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(form.email, form.password);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back!"
      subtitle="Log in to your Feham account."
      footer={(
        <p>
          No account?{' '}
          <Link to="/register" className="feham-auth-link">Create one</Link>
        </p>
      )}
    >
      {error && (
        <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="feham-label">
          Email
          <span className="feham-auth-input mt-1.5">
            <Mail className="feham-auth-input-icon" aria-hidden="true" />
            <input
              className="feham-field feham-auth-field"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              required
            />
          </span>
        </label>

        <label className="feham-label">
          Password
          <span className="feham-auth-input mt-1.5">
            <Lock className="feham-auth-input-icon" aria-hidden="true" />
            <input
              className="feham-field feham-auth-field feham-auth-field-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              required
            />
            <button
              type="button"
              className="feham-auth-eye"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </span>
        </label>

        <button className="feham-btn feham-auth-submit w-full" type="submit" disabled={loading}>
          {loading ? 'Logging in…' : 'Log in →'}
        </button>
      </form>
    </AuthShell>
  );
}
