import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiJSON, getSessionNotice } from '../lib/api';
import LoginBackdrop from '../components/LoginBackdrop';
import '../login.css';

export default function Login() {
  const { login, loading: checkingSession } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const notice = !checkingSession && !error ? getSessionNotice() : '';
  const [selfRegistration, setSelfRegistration] = useState(false);

  useEffect(() => {
    apiJSON('/auth/config').then((c) => setSelfRegistration(!!c.selfRegistration)).catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(form.email, form.password);
      navigate(user.mustChangePassword ? '/change-password' : '/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fl-page">
      <LoginBackdrop />

      <main className="fl-card" aria-labelledby="fl-title">
        <img className="fl-logo" src="/feham-logo.png" alt="Feham" width="176" height="149" />
        <h1 id="fl-title" className="fl-title">University Portal</h1>

        {error && <p className="fl-error" role="alert">{error}</p>}
        {notice && <p className="fl-error" role="status">{notice}</p>}

        <form onSubmit={handleSubmit} className="fl-form">
          <label className="fl-label" htmlFor="fl-email">Email</label>
          <input
            id="fl-email"
            className="fl-input"
            type="text"
            inputMode="email"
            autoComplete="username"
            placeholder="Enter your email"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            required
          />

          <label className="fl-label" htmlFor="fl-password">Password</label>
          <span className="fl-pass">
            <input
              id="fl-password"
              className="fl-input"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              required
            />
            <button
              type="button"
              className="fl-eye"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>

          <button className="fl-submit" type="submit" disabled={loading}>
            {loading ? 'Logging in…' : 'Login'}
          </button>
        </form>

        <p className="fl-links">
          <Link to="/forgot-password">Forgot password?</Link>
          <span aria-hidden="true">·</span>
          {selfRegistration
            ? <Link to="/register">Create account</Link>
            : <Link to="/apply">Apply for admission</Link>}
        </p>
      </main>
    </div>
  );
}
