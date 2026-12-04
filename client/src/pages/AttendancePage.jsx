import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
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
  const [loadingSession, setLoadingSession] = useState(false);

  const [useGeofence, setUseGeofence] = useState(false);
  const [radius, setRadius] = useState(100);
  const [opening, setOpening] = useState(false);

  // Teacher: open attendance (optionally only for students near the teacher's current location)
  async function openSession() {
    setError('');
    const r = Number(radius);
    if (useGeofence && (!Number.isInteger(r) || r < 20 || r > 1000)) return setError('The radius must be a whole number from 20 to 1000 metres.');
    setOpening(true);
    try {
      const body = { durationMinutes: 15 };
      if (useGeofence) {
        const { lat, lng } = await getLocation('Location access was denied. Allow it in your browser to limit check-in to the classroom, or untick "Students must be in the classroom".');
        body.geoFence = { enabled: true, centerLat: lat, centerLng: lng, radiusMeters: r };
      }
      const { attendance } = await apiJSON(`/courses/${id}/attendance/open`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setSession(attendance);
      setCheckedIn(attendance.presentStudents?.length || 0);
      const socket = getSocket();
      if (socket) {
        socket.emit('join-attendance-room', attendance._id);
        socket.on('checkin-update', ({ totalCheckedIn }) => setCheckedIn(totalCheckedIn));
      }
    } catch (err) { setError(friendlyError(err)); }
    finally { setOpening(false); }
  }

  // Student: find the open session for this course (id + expiry only; the code comes from the teacher)
  async function loadActiveSession() {
    setError('');
    setLoadingSession(true);
    try {
      const { session: active } = await apiJSON(`/courses/${id}/attendance/active`);
      setSession(active);
    } catch (err) {
      setSession(null);
      setError(friendlyError(err));
    } finally {
      setLoadingSession(false);
    }
  }

  useEffect(() => {
    if (user && !isTeacher) loadActiveSession();
  }, [id, user, isTeacher]);

  function getLocation(deniedMessage) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error('Your browser cannot share its location.'));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => reject(new Error(err.code === err.PERMISSION_DENIED
          ? deniedMessage
          : 'Could not get your location. Please try again.')),
        { enableHighAccuracy: true, timeout: 15000 },
      );
    });
  }

  // Student: check in with the session id and the code the teacher shows
  async function checkIn(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const body = { sessionCode: code.trim() };
      if (session.geoFenceEnabled) Object.assign(body, await getLocation('Location access was denied. This class requires your location to check in; allow it in your browser and try again.'));
      await apiJSON(`/attendance/${session._id}/checkin`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setMessage('Checked in successfully!');
    } catch (err) { setError(friendlyError(err)); }
  }

  useEffect(() => {
    if (!session) return;
    const expiry = new Date(session.sessionExpiresAt).getTime();
    const tick = () => Math.max(0, Math.floor((expiry - Date.now()) / 1000));
    setTimeLeft(tick());
    const interval = setInterval(() => {
      const left = tick();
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
              <div className="bg-white rounded-xl shadow p-6 space-y-4">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={useGeofence} onChange={e => setUseGeofence(e.target.checked)} disabled={opening} />
                  <span className="font-medium">Students must be in the classroom</span>
                </label>
                {useGeofence && (
                  <div className="text-sm text-gray-600 space-y-2">
                    <p>Uses your current location as the classroom. Students further away than the radius can't check in.</p>
                    <label className="flex items-center gap-2">
                      Radius
                      <input type="number" min={20} max={1000} step={10} value={radius} onChange={e => setRadius(e.target.value)}
                        className="border rounded px-2 py-1 w-24" disabled={opening} /> metres (20–1000)
                    </label>
                  </div>
                )}
                <button onClick={openSession} disabled={opening} className="w-full bg-blue-600 text-white py-3 rounded-xl text-lg hover:bg-blue-700 disabled:opacity-50">
                  {opening ? 'Opening...' : 'Open Attendance Window (15 min)'}
                </button>
              </div>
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
        ) : loadingSession ? (
          <p className="text-gray-500">Looking for an open attendance session...</p>
        ) : !session ? (
          <div className="bg-white rounded-xl shadow p-6 text-center space-y-4">
            <p className="text-gray-600">There is no open attendance session for this course right now.</p>
            <button onClick={loadActiveSession} className="border px-4 py-2 rounded hover:bg-gray-50">Check again</button>
          </div>
        ) : timeLeft === 0 ? (
          <div className="bg-white rounded-xl shadow p-6 text-center space-y-4">
            <p className="text-gray-600">This attendance session has closed.</p>
            <button onClick={loadActiveSession} className="border px-4 py-2 rounded hover:bg-gray-50">Check again</button>
          </div>
        ) : (
          <form onSubmit={checkIn} className="bg-white rounded-xl shadow p-6 space-y-4">
            <p className="text-gray-500 text-sm text-center">
              Closes in: <span className="font-semibold text-orange-500">{Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}</span>
            </p>
            <p className="text-gray-600">Enter the 4-digit code your teacher provided.</p>
            {session.geoFenceEnabled && (
              <p className="text-sm text-blue-700 bg-blue-50 rounded px-3 py-2">
                This class checks your location. Your browser will ask to share it when you check in.
              </p>
            )}
            <input className="w-full border rounded px-3 py-2 text-center text-2xl tracking-widest font-mono"
              maxLength={4} inputMode="numeric" placeholder="0000" value={code} onChange={e => setCode(e.target.value)} required />
            <button className="w-full bg-green-600 text-white py-2 rounded hover:bg-green-700 disabled:opacity-50" type="submit" disabled={!!message}>
              Check In
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
