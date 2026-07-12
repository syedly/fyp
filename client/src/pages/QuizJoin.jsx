import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';

export default function QuizJoin() {
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  async function handleJoin(e) {
    e.preventDefault();
    setError('');
    try {
      const { quizId } = await apiJSON('/quizzes/join', {
        method: 'POST',
        body: JSON.stringify({ accessCode: code }),
      });
      navigate(`/quiz/${quizId}/take`);
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow p-8 w-full max-w-sm">
        <Link to="/dashboard" className="text-blue-600 text-sm hover:underline">← Dashboard</Link>
        <h2 className="text-2xl font-bold my-4 text-center">Join Quiz</h2>
        {error && <p className="text-red-500 text-sm mb-4 text-center">{error}</p>}
        <form onSubmit={handleJoin} className="space-y-4">
          <input className="w-full border rounded px-3 py-2 text-center text-2xl tracking-widest font-mono"
            maxLength={6} placeholder="000000" value={code} onChange={e => setCode(e.target.value)} required />
          <button className="w-full bg-blue-600 text-white py-2 rounded hover:bg-blue-700" type="submit">
            Join
          </button>
        </form>
      </div>
    </div>
  );
}
