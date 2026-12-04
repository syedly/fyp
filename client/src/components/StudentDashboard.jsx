import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function StudentDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJSON('/courses').then(d => setCourses(d.courses)).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3 flex justify-between items-center">
        <span className="font-bold text-xl text-blue-700">EduPulse</span>
        <div className="flex gap-4 items-center">
          <Link to="/quiz/join" className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">Join Quiz</Link>
          <Link to="/quiz/create" className="text-gray-600 hover:text-blue-600">Create quiz</Link>
          <Link to="/quizzes" className="text-gray-600 hover:text-blue-600">My quizzes</Link>
          <Link to="/marketplace" className="text-gray-600 hover:text-blue-600">Marketplace</Link>
          <Link to="/leaderboard" className="text-gray-600 hover:text-blue-600">Leaderboard</Link>
          <span className="text-gray-600">{user?.name}</span>
          <button onClick={logout} className="text-red-500 hover:underline text-sm">Logout</button>
        </div>
      </nav>

      <div className="max-w-4xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-6">Student Dashboard</h2>
        {error && <p className="text-red-500 mb-4">{error}</p>}

        <div className="mb-4 flex gap-3">
          <div className="bg-white rounded-xl shadow p-4 flex-1 text-center">
            <p className="text-3xl font-bold text-blue-600">{user?.streak || 0}</p>
            <p className="text-gray-500 text-sm">Day Streak</p>
          </div>
          <div className="bg-white rounded-xl shadow p-4 flex-1 text-center">
            <p className="text-3xl font-bold text-green-600">{user?.totalStudyMinutes || 0}</p>
            <p className="text-gray-500 text-sm">Study Minutes</p>
          </div>
        </div>

        <h3 className="font-semibold text-lg mb-3">Enrolled Courses</h3>
        {loading ? <p>Loading...</p> : (
          <div className="grid gap-4">
            {courses.map(c => (
              <div key={c._id} className="bg-white rounded-xl shadow p-5 flex justify-between items-center">
                <div>
                  <h4 className="font-semibold">{c.title}</h4>
                  <p className="text-gray-500 text-sm">{c.lectures?.length || 0} lectures</p>
                </div>
                <div className="flex gap-2">
                  <Link to={`/courses/${c._id}`} className="bg-blue-50 text-blue-700 px-3 py-1 rounded text-sm hover:bg-blue-100">Study</Link>
                  <Link to={`/courses/${c._id}/attendance`} className="bg-green-50 text-green-700 px-3 py-1 rounded text-sm hover:bg-green-100">Check In</Link>
                </div>
              </div>
            ))}
            {courses.length === 0 && <p className="text-gray-500 text-center py-8">Not enrolled in any courses. Visit the <Link to="/marketplace" className="text-blue-600 hover:underline">Marketplace</Link>.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
