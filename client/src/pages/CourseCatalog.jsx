import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Loader2, ShoppingCart } from 'lucide-react';
import { apiJSON, friendlyError, formatPrice, startCheckout } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav } from '../components/ui';

export default function CourseCatalog() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState('');

  function load() {
    setLoading(true);
    setError('');
    apiJSON('/courses/catalog')
      .then(d => setCourses(d.courses))
      .catch(err => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  async function enrol(course) {
    setBusyId(course._id);
    setError('');
    setMessage('');
    try {
      await apiJSON(`/courses/${course._id}/enroll`, { method: 'POST' });
      setCourses(cs => cs.map(c => (c._id === course._id ? { ...c, isEnrolled: true } : c)));
      setMessage(`You're enrolled in "${course.title}".`);
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusyId(null); }
  }

  async function buy(course) {
    setBusyId(course._id);
    setError('');
    try {
      await startCheckout(course.productId); // leaves the page on success
    } catch (err) {
      setError(friendlyError(err));
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav />
      <div className="max-w-4xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-1">Browse courses</h2>
        <p className="text-gray-600 mb-6">Free courses can be joined straight away. Paid courses are bought in the marketplace.</p>
        <ErrorState message={error} onRetry={courses.length ? undefined : load} />
        {message && <p className="text-green-700 bg-green-50 rounded px-4 py-2 mb-4">{message}</p>}
        {loading ? <LoadingState text="Loading courses..." /> : courses.length === 0 && !error ? (
          <div className="bg-white rounded-xl shadow"><EmptyState>No courses have been created yet.</EmptyState></div>
        ) : (
          <div className="grid gap-4">
            {courses.map(c => (
              <div key={c._id} className="bg-white rounded-xl shadow p-5 flex flex-wrap justify-between items-center gap-4">
                <div className="flex-1 min-w-[16rem]">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-lg">{c.title}</h3>
                    {c.sold
                      ? <span className="text-xs bg-amber-50 text-amber-700 px-2 py-0.5 rounded">{formatPrice(c.priceCents, c.currency)}</span>
                      : <span className="text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded">Free</span>}
                  </div>
                  {c.description && <p className="text-gray-600 text-sm mt-1">{c.description}</p>}
                  <p className="text-gray-500 text-sm mt-1">{c.teacherName} · {c.lectureCount} lecture{c.lectureCount === 1 ? '' : 's'}</p>
                </div>
                {c.isEnrolled ? (
                  <Link to={`/courses/${c._id}`} className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded hover:bg-blue-100">
                    <BookOpen className="w-4 h-4" /> Open
                  </Link>
                ) : c.sold ? (
                  <button onClick={() => buy(c)} disabled={busyId === c._id}
                    className="inline-flex items-center gap-2 bg-amber-500 text-white px-4 py-2 rounded hover:bg-amber-600 disabled:opacity-50">
                    {busyId === c._id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />} Buy access
                  </button>
                ) : (
                  <button onClick={() => enrol(c)} disabled={busyId === c._id}
                    className="inline-flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50">
                    {busyId === c._id && <Loader2 className="w-4 h-4 animate-spin" />} Enrol
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
