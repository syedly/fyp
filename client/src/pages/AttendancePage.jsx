import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../lib/socket';

export default function AttendancePage() {
  const { id } = useParams();
  const { user } = useAuth();
  const isTeacher = user?.role === 'Teacher';

  const [session, setSession] = useState(null);
  const [checkedIn, setCheckedIn] = useState(0);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [timeLeft, setTimeLeft] = useState(0);

  // Teacher: open attendance
  async function openSession() {
    try {
      const { attendance } = await apiJSON(`/courses/${id}/attendance/open`, {
        method: 'POST',
        body: JSON.stringify({ durationMinutes: 15 }),
      });
      setSession(attendance);
      setCheckedIn(attendance.presentStudents?.length || 0);
      const socket = getSocket();
      if (socket) {
        socket.emit('join-attendance-room', attendance._id);
        socket.on('checkin-update', ({ totalCheckedIn }) => setCheckedIn(totalCheckedIn));
      }
    } catch (err) { setError(err.message); }
  }

  // Student: check in
  async function checkIn(e) {
    e.preventDefault();
    try {
      await apiJSON(`/attendance/${session?._id || id}/checkin`, {
        method: 'POST',
        body: JSON.stringify({ sessionCode: code }),
      });
      setMessage('Checked in successfully!');
    } catch (err) { setError(err.message); }
  }

  useEffect(() => {
    if (!session) return;
    const expiry = new Date(session.sessionExpiresAt).getTime();
    const interval = setInterval(() => {
      const left = Math.max(0, Math.floor((expiry - Date.now()) / 1000));
      setTimeLeft(left);
      if (left === 0) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [session]);

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
      </nav>

      <div className="max-w-xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-6">{isTeacher ? 'Manage Attendance' : 'Check In'}</h2>
        {error && <p className="text-red-500 mb-4">{error}</p>}
        {message && <p className="text-green-600 mb-4">{message}</p>}

        {isTeacher ? (
          <>
            {!session ? (
              <button onClick={openSession} className="w-full bg-blue-600 text-white py-3 rounded-xl text-lg hover:bg-blue-700">
                Open Attendance Window (15 min)
              </button>
            ) : (
              <div className="bg-white rounded-xl shadow p-6 text-center">
                <p className="text-gray-500 text-sm mb-2">Session Code</p>
                <p className="text-6xl font-mono font-bold tracking-widest text-blue-600">{session.sessionCode}</p>
                <p className="text-gray-500 mt-4 text-sm">
                  Expires in: <span className="font-semibold text-orange-500">{Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}</span>
                </p>
                <p className="text-2xl font-bold mt-6 text-green-600">{checkedIn} checked in</p>
              </div>
            )}
          </>
        ) : (
          <form onSubmit={checkIn} className="bg-white rounded-xl shadow p-6 space-y-4">
            <p className="text-gray-600">Enter the 4-digit code your teacher provided.</p>
            <input className="w-full border rounded px-3 py-2 text-center text-2xl tracking-widest font-mono"
              maxLength={4} placeholder="0000" value={code} onChange={e => setCode(e.target.value)} required />
            <button className="w-full bg-green-600 text-white py-2 rounded hover:bg-green-700" type="submit">
              Check In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
