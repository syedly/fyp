import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { getSocket } from '../lib/socket';

export default function LiveQuizMonitor() {
  const { id } = useParams();
  const [quiz, setQuiz] = useState(null);
  const [submissions, setSubmissions] = useState(0);
  const [flagged, setFlagged] = useState([]);

  useEffect(() => {
    apiJSON(`/quizzes/${id}`).then(d => setQuiz(d.quiz));
    const socket = getSocket();
    if (socket) {
      socket.emit('join-quiz-room', id);
      socket.on('submission-update', ({ totalSubmissions }) => setSubmissions(totalSubmissions));
      socket.on('student-flagged', ({ studentId, blurEventCount }) =>
        setFlagged(f => [...f, { studentId, blurEventCount }]));
    }
    return () => {
      if (socket) {
        socket.off('submission-update');
        socket.off('student-flagged');
      }
    };
  }, [id]);

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
      </nav>
      <div className="max-w-2xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-2">Live Quiz Monitor</h2>
        {quiz && <p className="text-gray-600 mb-6">{quiz.title}</p>}

        <div className="bg-white rounded-xl shadow p-6 text-center mb-6">
          <p className="text-6xl font-bold text-blue-600">{submissions}</p>
          <p className="text-gray-500 mt-1">Submissions received</p>
        </div>

        {flagged.length > 0 && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4">
            <h3 className="font-semibold text-red-700 mb-3">Flagged Students</h3>
            <div className="space-y-2">
              {flagged.map((f, i) => (
                <div key={i} className="flex justify-between items-center bg-white rounded p-3 border border-red-100">
                  <span className="text-sm font-mono text-gray-600">{f.studentId}</span>
                  <span className="text-red-500 text-sm">{f.blurEventCount} tab switches</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
