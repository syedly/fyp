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
      .then((d) => setCourses(d.courses))
      .catch((err) => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  async function enrol(course) {
    setBusyId(course._id);
    setError('');
    setMessage('');
    try {
      await apiJSON(`/courses/${course._id}/enroll`, { method: 'POST' });
      setCourses((cs) => cs.map((c) => (c._id === course._id ? { ...c, isEnrolled: true } : c)));
      setMessage(`You're enrolled in "${course.title}".`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function buy(course) {
    setBusyId(course._id);
    setError('');
    try {
      await startCheckout(course.productId);
    } catch (err) {
      setError(friendlyError(err));
      setBusyId(null);
    }
  }

  return (
    <div className="feham-shell">
      <PageNav />
      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">Catalogue</p>
          <h1 className="feham-title">Browse courses</h1>
          <p className="feham-subtitle">Free courses join instantly. Paid ones go through marketplace checkout.</p>
        </div>

        <ErrorState message={error} onRetry={courses.length ? undefined : load} />
        {message && (
          <div className="feham-alert mb-4" style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#047857' }} role="status">
            {message}
          </div>
        )}

        {loading ? (
          <LoadingState text="Loading courses…" />
        ) : courses.length === 0 && !error ? (
          <EmptyState title="No courses yet">Teachers have not published anything here yet.</EmptyState>
        ) : (
          <div className="grid gap-3">
            {courses.map((c) => (
              <article key={c._id} className="feham-card p-5 flex flex-wrap justify-between items-center gap-4">
                <div className="flex-1 min-w-[16rem]">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display font-bold text-lg text-gray-700">{c.title}</h2>
                    {c.sold ? (
                      <span className="feham-chip !bg-amber-50 !text-amber-800">{formatPrice(c.priceCents, c.currency)}</span>
                    ) : (
                      <span className="feham-chip !bg-green-50 !text-green-700">Free</span>
                    )}
                  </div>
                  {c.description && <p className="text-gray-600 text-sm mt-1">{c.description}</p>}
                  <p className="text-gray-500 text-sm mt-1">
                    {c.teacherName} · {c.lectureCount} lecture{c.lectureCount === 1 ? '' : 's'}
                  </p>
                </div>
                {c.isEnrolled ? (
                  <Link to={`/courses/${c._id}`} className="feham-action feham-action-teal">
                    <BookOpen className="w-4 h-4" /> Open
                  </Link>
                ) : c.sold ? (
                  <button
                    type="button"
                    onClick={() => buy(c)}
                    disabled={busyId === c._id}
                    className="inline-flex items-center gap-2 bg-amber-500 text-white px-4 py-2.5 rounded-xl font-bold hover:bg-amber-600 disabled:opacity-50"
                  >
                    {busyId === c._id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingCart className="w-4 h-4" />} Buy
                    access
                  </button>
                ) : (
                  <button type="button" onClick={() => enrol(c)} disabled={busyId === c._id} className="feham-btn">
                    {busyId === c._id && <Loader2 className="w-4 h-4 animate-spin" />} Enrol
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
