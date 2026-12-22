import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { getSocket } from '../lib/socket';
import { ErrorState, LoadingState, PageNav } from '../components/ui';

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

  async function openSession() {
    setError('');
    const r = Number(radius);
    if (useGeofence && (!Number.isInteger(r) || r < 20 || r > 1000)) {
      return setError('The radius must be a whole number from 20 to 1000 metres.');
    }
    setOpening(true);
    try {
      const body = { durationMinutes: 15 };
      if (useGeofence) {
        const { lat, lng } = await getLocation(
          'Location access was denied. Allow it in your browser to limit check-in to the classroom, or untick "Students must be in the classroom".',
        );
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
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setOpening(false);
    }
  }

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
        (err) =>
          reject(
            new Error(
              err.code === err.PERMISSION_DENIED
                ? deniedMessage
                : 'Could not get your location. Please try again.',
            ),
          ),
        { enableHighAccuracy: true, timeout: 15000 },
      );
    });
  }

  async function checkIn(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const body = { sessionCode: code.trim() };
      if (session.geoFenceEnabled) {
        Object.assign(
          body,
          await getLocation(
            'Location access was denied. This class requires your location to check in; allow it in your browser and try again.',
          ),
        );
      }
      await apiJSON(`/attendance/${session._id}/checkin`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setMessage('Checked in successfully!');
    } catch (err) {
      setError(friendlyError(err));
    }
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

  const timerLabel = `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, '0')}`;

  return (
    <div className="feham-shell">
      <PageNav back={`/courses/${id}`} backLabel="Course" />
      <div className="feham-page max-w-xl" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">{isTeacher ? 'Teacher tools' : 'Student'}</p>
          <h1 className="feham-title">{isTeacher ? 'Attendance' : 'Check in'}</h1>
          <p className="feham-subtitle">
            {isTeacher
              ? 'Open a short window, show the code, and watch check-ins arrive live.'
              : 'Enter the 4-digit code your teacher shows in class.'}
          </p>
        </div>

        <ErrorState message={error} />
        {message && (
          <div className="feham-alert mb-4" style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857' }} role="status">
            {message}
          </div>
        )}

        {isTeacher ? (
          !session ? (
            <div className="feham-panel space-y-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={useGeofence}
                  onChange={(e) => setUseGeofence(e.target.checked)}
                  disabled={opening}
                />
                <span>
                  <span className="font-semibold text-gray-700 block">Students must be in the classroom</span>
                  <span className="text-sm text-gray-500">Optional location check using your current position.</span>
                </span>
              </label>
              {useGeofence && (
                <div className="rounded-xl bg-gray-50 border border-gray-100 p-4 space-y-2 text-sm text-gray-600">
                  <p>Uses your current location as the classroom centre.</p>
                  <label className="flex flex-wrap items-center gap-2">
                    <span className="feham-label mb-0">Radius</span>
                    <input
                      type="number"
                      min={20}
                      max={1000}
                      step={10}
                      value={radius}
                      onChange={(e) => setRadius(e.target.value)}
                      className="feham-field w-24"
                      disabled={opening}
                    />
                    <span>metres (20–1000)</span>
                  </label>
                </div>
              )}
              <button type="button" onClick={openSession} disabled={opening} className="feham-btn w-full text-lg py-3">
                {opening ? 'Opening…' : 'Open attendance (15 min)'}
              </button>
            </div>
          ) : (
            <div className="feham-panel text-center space-y-3">
              <p className="feham-label">Session code — show this clearly</p>
              <p className="font-display text-6xl font-extrabold tracking-widest text-blue-600 leading-none">{session.sessionCode}</p>
              <p className="text-gray-500 text-sm">
                Closes in <span className="font-semibold text-orange-500">{timerLabel}</span>
              </p>
              <p className="feham-stat-value text-green-600 pt-2">{checkedIn}</p>
              <p className="feham-stat-label">checked in</p>
            </div>
          )
        ) : loadingSession ? (
          <LoadingState text="Looking for an open session…" />
        ) : !session ? (
          <div className="feham-panel text-center space-y-4">
            <p className="text-gray-600">No open attendance session for this course right now.</p>
            <button type="button" onClick={loadActiveSession} className="feham-btn-ghost feham-btn px-4">
              Check again
            </button>
          </div>
        ) : timeLeft === 0 ? (
          <div className="feham-panel text-center space-y-4">
            <p className="text-gray-600">This attendance session has closed.</p>
            <button type="button" onClick={loadActiveSession} className="feham-btn-ghost feham-btn px-4">
              Check again
            </button>
          </div>
        ) : (
          <form onSubmit={checkIn} className="feham-panel space-y-4">
            <p className="text-center text-sm text-gray-500">
              Closes in <span className="font-semibold text-orange-500">{timerLabel}</span>
            </p>
            <label className="block">
              <span className="feham-label">4-digit code</span>
              <input
                className="feham-field mt-1 text-center text-3xl tracking-widest font-mono"
                maxLength={4}
                inputMode="numeric"
                placeholder="0000"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
                aria-describedby={session.geoFenceEnabled ? 'geo-hint' : undefined}
              />
            </label>
            {session.geoFenceEnabled && (
              <p id="geo-hint" className="text-sm text-blue-800 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">
                This class checks your location. Your browser will ask to share it when you check in.
              </p>
            )}
            <button className="feham-btn w-full" type="submit" disabled={!!message}>
              Check in
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
