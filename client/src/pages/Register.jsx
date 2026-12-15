import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AuthShell from '../components/AuthShell';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'Student' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(form.name, form.email, form.password, form.role);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell
      title="Create account"
      subtitle="Join Feham as a student or teacher."
      footer={(
        <p>
          Already have an account?{' '}
          <Link to="/login" className="feham-auth-link">Log in</Link>
        </p>
      )}
    >
      {error && (
        <p className="feham-alert feham-alert-error text-sm mb-4" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="feham-label">
          Full name
          <span className="feham-auth-input mt-1.5">
            <User className="feham-auth-input-icon" aria-hidden="true" />
            <input
              className="feham-field feham-auth-field"
              type="text"
              autoComplete="name"
              placeholder="Your full name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />
          </span>
        </label>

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
              autoComplete="new-password"
              placeholder="8+ characters, letter + number"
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

        <label className="feham-label">
          I am a
          <select
            className="feham-field mt-1.5"
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
          >
            <option value="Student">Student</option>
            <option value="Teacher">Teacher</option>
          </select>
        </label>

        <button className="feham-btn feham-auth-submit w-full" type="submit" disabled={loading}>
          {loading ? 'Creating account…' : 'Create account →'}
        </button>
      </form>
    </AuthShell>
  );
}
