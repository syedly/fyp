import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function TeacherDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [courses, setCourses] = useState([]);
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiJSON('/courses').then(d => setCourses(d.courses)).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, []);

  async function createCourse(e) {
    e.preventDefault();
    try {
      const { course } = await apiJSON('/courses', { method: 'POST', body: JSON.stringify({ title: newTitle }) });
      setCourses(c => [...c, course]);
      setNewTitle('');
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-4 sm:px-6 py-3 flex flex-wrap gap-x-4 gap-y-2 justify-between items-center">
        <span className="font-bold text-xl text-blue-700">EduPulse</span>
        <div className="flex flex-wrap gap-x-4 gap-y-2 items-center">
          <Link to="/quiz/create" className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700">Create quiz</Link>
          <Link to="/quizzes" className="text-gray-600 hover:text-blue-600">My quizzes</Link>
          <Link to="/leaderboard" className="text-gray-600 hover:text-blue-600">Leaderboard</Link>
          <Link to="/integrations" className="text-gray-600 hover:text-blue-600">Connected apps</Link>
          <Link to="/skills" className="text-gray-600 hover:text-blue-600">AI Skills</Link>
          <Link to="/workspace" className="text-gray-600 hover:text-blue-600">Workspace</Link>
          <Link to="/schedules" className="text-gray-600 hover:text-blue-600">Schedules</Link>
          <span className="text-gray-600">{user?.name}</span>
          <button onClick={logout} className="text-red-500 hover:underline text-sm">Logout</button>
        </div>
      </nav>

      <div className="max-w-4xl mx-auto p-4 sm:p-6">
        <h2 className="text-2xl font-bold mb-6">Teacher Dashboard</h2>
        {error && <p className="text-red-500 mb-4">{error}</p>}

        <form onSubmit={createCourse} className="flex gap-3 mb-8">
          <input className="flex-1 border rounded px-3 py-2" placeholder="New course title..."
            value={newTitle} onChange={e => setNewTitle(e.target.value)} required />
          <button className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700" type="submit">
            + Create Course
          </button>
        </form>

        {loading ? <p>Loading courses...</p> : (
          <div className="grid gap-4">
            {courses.map(c => (
              <div key={c._id} className="bg-white rounded-xl shadow p-5 flex flex-wrap gap-3 justify-between items-center">
                <div>
                  <h3 className="font-semibold text-lg">{c.title}</h3>
                  <p className="text-gray-500 text-sm">{c.enrolledStudents?.length || 0} students</p>
                </div>
                <div className="flex gap-2">
                  <Link to={`/courses/${c._id}`} className="bg-blue-50 text-blue-700 px-3 py-1 rounded text-sm hover:bg-blue-100">View</Link>
                  <Link to={`/courses/${c._id}/attendance`} className="bg-green-50 text-green-700 px-3 py-1 rounded text-sm hover:bg-green-100">Attendance</Link>
                  <Link to={`/gradebook/${c._id}`} className="bg-purple-50 text-purple-700 px-3 py-1 rounded text-sm hover:bg-purple-100">Gradebook</Link>
                </div>
              </div>
            ))}
            {courses.length === 0 && <p className="text-gray-500 text-center py-8">No courses yet. Create one above!</p>}
          </div>
        )}
      </div>
    </div>
  );
}
