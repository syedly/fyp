import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';

export default function Gradebook() {
  const { courseId } = useParams();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [newScore, setNewScore] = useState('');

  useEffect(() => {
    apiJSON(`/courses/${courseId}/gradebook`)
      .then(d => setEntries(d.entries))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [courseId]);

  async function saveOverride(id) {
    try {
      const { entry } = await apiJSON(`/gradebook/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ score: parseInt(newScore) }),
      });
      setEntries(es => es.map(e => e._id === id ? entry : e));
      setEditing(null);
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
      </nav>
      <div className="max-w-4xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-6">Gradebook</h2>
        {error && <p className="text-red-500 mb-4">{error}</p>}
        {loading ? <p>Loading...</p> : (
          <div className="bg-white rounded-xl shadow overflow-hidden">
            <table className="w-full">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-3 text-gray-600 font-medium">Student</th>
                  <th className="text-left px-4 py-3 text-gray-600 font-medium">Quiz</th>
                  <th className="text-left px-4 py-3 text-gray-600 font-medium">Score</th>
                  <th className="text-left px-4 py-3 text-gray-600 font-medium">Source</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {entries.map(e => (
                  <tr key={e._id}>
                    <td className="px-4 py-3">{e.studentId?.name}</td>
                    <td className="px-4 py-3 text-gray-600">{e.quizId?.title}</td>
                    <td className="px-4 py-3">
                      {editing === e._id ? (
                        <input type="number" min={0} max={100} value={newScore}
                          onChange={ev => setNewScore(ev.target.value)}
                          className="border rounded px-2 py-1 w-20" />
                      ) : (
                        <span className={`font-semibold ${e.score >= 60 ? 'text-green-600' : 'text-red-500'}`}>{e.score}%</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-xs px-2 py-0.5 rounded ${e.source === 'manual-override' ? 'bg-orange-50 text-orange-600' : 'bg-green-50 text-green-600'}`}>
                        {e.source}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {editing === e._id ? (
                        <div className="flex gap-2">
                          <button onClick={() => saveOverride(e._id)} className="text-blue-600 text-sm hover:underline">Save</button>
                          <button onClick={() => setEditing(null)} className="text-gray-500 text-sm hover:underline">Cancel</button>
                        </div>
                      ) : (
                        <button onClick={() => { setEditing(e._id); setNewScore(e.score); }}
                          className="text-blue-600 text-sm hover:underline">Edit</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {entries.length === 0 && <p className="text-gray-500 text-center py-8">No gradebook entries yet.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
