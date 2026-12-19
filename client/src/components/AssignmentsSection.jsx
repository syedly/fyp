import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ClipboardCheck, Plus } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, formatDate } from './ui';

const EMPTY_FORM = { title: '', instructions: '', dueAt: '' };

export default function AssignmentsSection({ courseId, isOwner }) {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  async function load() {
    setError('');
    try {
      const data = await apiJSON(`/courses/${courseId}/assignments`);
      setAssignments(data.assignments);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [courseId]);

  async function createAssignment(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const data = await apiJSON(`/courses/${courseId}/assignments`, {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          instructions: form.instructions,
          ...(form.dueAt ? { dueAt: new Date(form.dueAt).toISOString() } : {}),
        }),
      });
      setAssignments(items => [data.assignment, ...items]);
      setForm(EMPTY_FORM);
      setShowForm(false);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold">Assignments</h3>
          <p className="text-sm text-gray-600">Submit text or a PDF. Teachers can review same-assignment text overlap and AI writing-style observations.</p>
        </div>
        {isOwner && (
          <button type="button" onClick={() => setShowForm(value => !value)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
            <Plus className="h-4 w-4" /> New assignment
          </button>
        )}
      </div>

      <ErrorState message={error} />

      {showForm && (
        <form onSubmit={createAssignment} className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
          <label className="block text-sm font-medium text-gray-700">
            Assignment title
            <input className="mt-1 w-full rounded-lg border px-3 py-2" value={form.title} maxLength={200} required
              onChange={event => setForm(value => ({ ...value, title: event.target.value }))} />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Instructions
            <textarea className="mt-1 w-full rounded-lg border px-3 py-2" rows={4} maxLength={5000} required
              value={form.instructions} onChange={event => setForm(value => ({ ...value, instructions: event.target.value }))} />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Due date <span className="font-normal text-gray-500">(optional)</span>
            <input type="datetime-local" className="mt-1 block rounded-lg border px-3 py-2" value={form.dueAt}
              onChange={event => setForm(value => ({ ...value, dueAt: event.target.value }))} />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">
              {saving ? 'Creating...' : 'Create assignment'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border px-4 py-2 text-sm">Cancel</button>
          </div>
        </form>
      )}

      {loading ? <LoadingState text="Loading assignments..." /> : assignments.length === 0 ? (
        <div className="rounded-xl bg-white shadow"><EmptyState>{isOwner ? 'No assignments yet. Create one for this course.' : 'No assignments have been posted yet.'}</EmptyState></div>
      ) : (
        <div className="grid gap-3">
          {assignments.map(assignment => (
            <Link key={assignment._id} to={`/assignments/${assignment._id}`}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4 shadow-sm hover:border-blue-300 hover:bg-blue-50/30">
              <div>
                <h4 className="font-semibold text-gray-900">{assignment.title}</h4>
                <p className="mt-1 line-clamp-2 text-sm text-gray-600">{assignment.instructions}</p>
                {assignment.dueAt && <p className="mt-2 inline-flex items-center gap-1 text-xs text-gray-500"><CalendarDays className="h-3.5 w-3.5" /> Due {formatDate(assignment.dueAt)}</p>}
              </div>
              <div className="flex items-center gap-2 text-sm text-blue-700">
                {isOwner ? <><ClipboardCheck className="h-4 w-4" /> {assignment.submissionCount || 0} submissions</> : (
                  assignment.submission
                    ? <span className="font-medium text-green-700">Submitted</span>
                    : <span className="font-medium">Open</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}

      <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
        Similarity compares only submissions for this assignment, not the web. AI writing-style observations are advisory and cannot establish authorship or misconduct.
      </p>
    </section>
  );
}
