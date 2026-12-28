import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import BrandMark from '../components/BrandMark';
import { ErrorState } from '../components/ui';
import { useInPortal } from '../components/portal/frame';

export default function QuizJoin() {
  const navigate = useNavigate();
  const inPortal = useInPortal();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleJoin(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { quizId } = await apiJSON('/quizzes/join', {
        method: 'POST',
        body: JSON.stringify({ accessCode: code }),
      });
      navigate(`/quiz/${quizId}/take`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="feham-shell flex items-center justify-center p-4">
      <div className="feham-panel w-full max-w-sm space-y-4" data-enter>
        {!inPortal && (
          <div className="flex items-center justify-between gap-2">
            <BrandMark size="sm" variant="light" className="rounded-lg" to="/dashboard" />
            <Link to="/dashboard" className="feham-nav-link text-sm">
              ← Dashboard
            </Link>
          </div>
        )}
        <div className="text-center">
          <p className="feham-kicker mx-auto">Live session</p>
          <h1 className="feham-title text-[1.5rem] mt-2">Join quiz</h1>
          <p className="feham-subtitle mt-1 mx-auto">Enter the 6-digit code your teacher shows.</p>
        </div>
        <ErrorState message={error} />
        <form onSubmit={handleJoin} className="space-y-4">
          <label className="block">
            <span className="sr-only">Access code</span>
            <input
              className="feham-field text-center text-3xl tracking-widest font-mono"
              maxLength={6}
              inputMode="numeric"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              autoFocus
            />
          </label>
          <button className="feham-btn w-full" type="submit" disabled={busy}>
            {busy ? 'Joining…' : 'Join'}
          </button>
        </form>
      </div>
    </div>
  );
}
