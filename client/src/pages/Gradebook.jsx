import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav } from '../components/ui';

export default function Gradebook() {
  const { courseId } = useParams();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [newScore, setNewScore] = useState('');

  function load() {
    setLoading(true);
    setError('');
    apiJSON(`/courses/${courseId}/gradebook`)
      .then((d) => setEntries(d.entries))
      .catch((e) => setError(friendlyError(e)))
      .finally(() => setLoading(false));
  }

  useEffect(load, [courseId]);

  async function saveOverride(id) {
    try {
      const { entry } = await apiJSON(`/gradebook/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ score: parseInt(newScore, 10) }),
      });
      setEntries((es) => es.map((e) => (e._id === id ? entry : e)));
      setEditing(null);
    } catch (err) {
      setError(friendlyError(err));
    }
  }

  return (
    <div className="feham-shell">
      <PageNav back={`/courses/${courseId}`} backLabel="Course" title="Gradebook" />
      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">Course grades</p>
          <h1 className="feham-title">Gradebook</h1>
          <p className="feham-subtitle">Review quiz scores and override a mark when needed.</p>
        </div>

        <ErrorState message={error} onRetry={load} />

        {loading ? (
          <LoadingState text="Loading gradebook…" />
        ) : entries.length === 0 ? (
          <EmptyState title="No grades yet">Quiz submissions will appear here.</EmptyState>
        ) : (
          <div className="feham-panel overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-600 text-left">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Student</th>
                    <th className="px-4 py-3 font-semibold">Quiz</th>
                    <th className="px-4 py-3 font-semibold">Score</th>
                    <th className="px-4 py-3 font-semibold">Source</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {entries.map((e) => (
                    <tr key={e._id} className="hover:bg-blue-50/40">
                      <td className="px-4 py-3 font-medium">{e.studentId?.name}</td>
                      <td className="px-4 py-3 text-gray-600">{e.quizId?.title}</td>
                      <td className="px-4 py-3">
                        {editing === e._id ? (
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={newScore}
                            onChange={(ev) => setNewScore(ev.target.value)}
                            className="feham-field w-20 py-1.5"
                            aria-label="New score"
                          />
                        ) : (
                          <span className={`font-bold ${e.score >= 60 ? 'text-green-600' : 'text-red-500'}`}>
                            {e.score}%
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`feham-chip ${
                            e.source === 'manual-override' ? '!bg-orange-50 !text-orange-700' : ''
                          }`}
                        >
                          {e.source}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {editing === e._id ? (
                          <div className="flex justify-end gap-2">
                            <button type="button" onClick={() => saveOverride(e._id)} className="feham-action feham-action-teal">
                              Save
                            </button>
                            <button type="button" onClick={() => setEditing(null)} className="feham-action feham-action-navy">
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(e._id);
                              setNewScore(e.score);
                            }}
                            className="feham-action feham-action-navy"
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
