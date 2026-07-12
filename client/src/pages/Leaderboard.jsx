import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';

export default function Leaderboard() {
  const [entries, setEntries] = useState([]);
  const [scope, setScope] = useState('global');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiJSON(`/leaderboard?scope=${scope}`)
      .then(d => setEntries(d.entries))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [scope]);

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3 flex justify-between items-center">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
        <span className="font-semibold text-gray-700">Leaderboard</span>
      </nav>
      <div className="max-w-2xl mx-auto p-6">
        <div className="flex gap-3 mb-6">
          {['global', 'course'].map(s => (
            <button key={s} onClick={() => setScope(s)}
              className={`px-4 py-2 rounded-lg font-medium transition-colors ${scope === s ? 'bg-blue-600 text-white' : 'bg-white border hover:bg-gray-50 text-gray-700'}`}>
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
        {error && <p className="text-red-500 mb-4">{error}</p>}
        {loading ? <p>Loading...</p> : (
          <div className="space-y-3">
            {entries.map((e, i) => (
              <div key={i} className={`bg-white rounded-xl shadow p-4 flex items-center gap-4 ${i < 3 ? 'border-l-4 border-blue-400' : ''}`}>
                <span className="text-2xl w-8 text-center">{medals[i] || `#${i + 1}`}</span>
                <div className="flex-1">
                  <p className="font-semibold">{e.user?.name || 'Unknown'}</p>
                  <p className="text-gray-500 text-sm">{e.streak} day streak · {e.studyMinutes} min</p>
                </div>
                <span className="text-xl font-bold text-blue-600">{e.totalScore}</span>
              </div>
            ))}
            {entries.length === 0 && <p className="text-gray-500 text-center py-8">No entries yet.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
