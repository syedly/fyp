import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, FileText, Loader2, SearchCheck, Sparkles } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { ErrorState, LoadingState, PageNav, formatDate } from '../components/ui';

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TEXT_CHARS = 30000;

function TeacherSubmission({ submission, onReview, reviewing }) {
  const match = submission.similarityReview?.matchingSubmissionId;
  const matchStudent = match?.studentId;
  const aiReview = submission.aiReview;
  return (
    <article className="rounded-xl border bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-gray-900">{submission.studentId?.name || 'Student'}</h3>
          <p className="text-sm text-gray-500">{submission.studentId?.email} · {formatDate(submission.submittedAt)}</p>
          {submission.originalFileName && <p className="mt-1 inline-flex items-center gap-1 text-xs text-gray-500"><FileText className="h-3.5 w-3.5" /> {submission.originalFileName}</p>}
        </div>
        <button type="button" onClick={onReview} disabled={reviewing}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
          {reviewing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {reviewing ? 'Reviewing...' : aiReview?.status === 'complete' || submission.similarityReview?.checkedAt ? 'Run review again' : 'Check submission'}
        </button>
      </div>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-blue-700">View submitted text</summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-sm text-gray-700">{submission.content}</pre>
      </details>

      {submission.similarityReview?.checkedAt && (
        <div className="mt-4 rounded-lg border border-purple-100 bg-purple-50 p-4">
          <h4 className="flex items-center gap-2 font-semibold text-purple-950"><SearchCheck className="h-4 w-4" /> Same-assignment text overlap</h4>
          <p className="mt-1 text-sm text-purple-900">
            {submission.similarityReview.overlapPercent}% of the shorter submission's exact 5-word phrases appeared in another submission; compared with {submission.similarityReview.comparedCount} other submission{submission.similarityReview.comparedCount === 1 ? '' : 's'}.
            {matchStudent?.name && <> Closest match: {matchStudent.name}.</>}
          </p>
          {submission.similarityReview.matchingExcerpts?.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-purple-900">
              {submission.similarityReview.matchingExcerpts.map((excerpt, index) => <li key={index}><q>{excerpt}</q></li>)}
            </ul>
          )}
          <p className="mt-2 text-xs text-purple-800">This is an overlap signal, not a plagiarism finding. It checks only submitted work for this assignment.</p>
        </div>
      )}

      {aiReview?.status === 'complete' && (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
          <h4 className="flex items-center gap-2 font-semibold text-amber-950"><AlertTriangle className="h-4 w-4" /> AI-assisted writing-style review</h4>
          <p className="mt-1 text-sm text-amber-950">{aiReview.reviewNeeded ? 'Some writing features may merit a neutral follow-up.' : 'No specific text-grounded writing features were returned for follow-up.'}</p>
          {aiReview.summary && <p className="mt-2 text-sm text-amber-900">{aiReview.summary}</p>}
          {aiReview.observations?.length > 0 && (
            <ul className="mt-2 space-y-2">
              {aiReview.observations.map((observation, index) => (
                <li key={index} className="rounded-md bg-white/70 p-2 text-sm text-amber-950">
                  <q>{observation.evidence}</q> — {observation.note}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-amber-900">{aiReview.caveat}</p>
        </div>
      )}

      {aiReview?.status === 'unavailable' && (
        <p role="status" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          Text-overlap results were saved, but the AI writing-style review could not run: {aiReview.errorMessage || 'AI service unavailable.'}
        </p>
      )}
    </article>
  );
}

export default function AssignmentDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [content, setContent] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewingId, setReviewingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pdfInputRef = useRef(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await apiJSON(`/assignments/${id}`);
      setData(result);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, [id]);

  async function submit(event) {
    event.preventDefault();
    if (!content.trim() && !pdfFile) return setError('Paste your work or choose a PDF to submit.');
    if (content.trim() && pdfFile) return setError('Submit either typed text or a PDF, not both.');
    if (pdfFile && pdfFile.size > MAX_FILE_BYTES) return setError('PDF submissions must be 20 MB or smaller.');
    if (content.trim() && content.trim().length < 100) return setError('Please submit at least 100 characters.');
    if (content.trim().length > MAX_TEXT_CHARS) return setError(`Text submissions must be ${MAX_TEXT_CHARS} characters or fewer.`);
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const body = new FormData();
      if (pdfFile) body.append('pdfFile', pdfFile);
      else body.append('content', content.trim());
      const result = await apiJSON(`/assignments/${id}/submissions`, { method: 'POST', body });
      setData(current => ({ ...current, submission: result.submission }));
      setContent('');
      setPdfFile(null);
      if (pdfInputRef.current) pdfInputRef.current.value = '';
      setNotice('Your assignment was submitted.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setSaving(false);
    }
  }

  async function review(submissionId) {
    setReviewingId(submissionId);
    setError('');
    setNotice('');
    try {
      const result = await apiJSON(`/assignments/${id}/submissions/${submissionId}/review`, { method: 'POST' });
      setData(current => ({
        ...current,
        submissions: current.submissions.map(item => item._id === submissionId ? result.submission : item),
      }));
      setNotice('Review complete. Treat both signals as prompts for human review, not proof.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setReviewingId('');
    }
  }

  if (loading) return <div className="min-h-screen bg-gray-50"><LoadingState text="Loading assignment..." /></div>;

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav back={data?.assignment?.courseId ? `/courses/${data.assignment.courseId}` : '/dashboard'} backLabel="Course" />
      <main className="mx-auto max-w-4xl p-4 sm:p-6">
        <ErrorState message={error} onRetry={!data ? load : undefined} />
        {notice && <p role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
        {!data ? null : (
          <>
            <header className="mb-6 rounded-xl border bg-white p-5 shadow-sm">
              <p className="text-sm font-medium text-blue-700">{data.isOwner ? 'Teacher view' : 'Student assignment'}</p>
              <h1 className="mt-1 text-2xl font-bold text-gray-900">{data.assignment.title}</h1>
              {data.assignment.dueAt && <p className="mt-2 text-sm text-gray-500">Due {formatDate(data.assignment.dueAt)}</p>}
              <div className="mt-4 whitespace-pre-wrap text-gray-700">{data.assignment.instructions}</div>
            </header>

            {data.isOwner ? (
              <section className="space-y-4">
                <h2 className="text-xl font-bold">Student submissions ({data.submissions.length})</h2>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  The AI review cannot determine authorship. Similarity looks only for matching five-word phrases in submissions to this assignment; use both as leads for a fair conversation, never as proof.
                </p>
                {data.submissions.length === 0 ? (
                  <div className="rounded-xl border bg-white p-5 text-center text-gray-500">No submissions yet.</div>
                ) : data.submissions.map(submission => (
                  <TeacherSubmission key={submission._id} submission={submission}
                    reviewing={reviewingId === submission._id} onReview={() => review(submission._id)} />
                ))}
              </section>
            ) : (
              <section className="rounded-xl border bg-white p-5 shadow-sm">
                <h2 className="text-lg font-semibold">Your submission</h2>
                {data.submission && (
                  <p className="mt-2 text-sm text-green-700">
                    Submitted {formatDate(data.submission.submittedAt)}
                    {data.submission.originalFileName && <> · {data.submission.originalFileName}</>}
                  </p>
                )}
                <form onSubmit={submit} className="mt-4 space-y-3">
                  <label className="block text-sm font-medium text-gray-700">
                    Paste your work
                    <textarea className="mt-1 w-full rounded-lg border px-3 py-2" rows={12} maxLength={MAX_TEXT_CHARS}
                      placeholder="At least 100 characters..." value={content}
                      onChange={event => {
                        setContent(event.target.value);
                        setPdfFile(null);
                        if (pdfInputRef.current) pdfInputRef.current.value = '';
                      }} />
                  </label>
                  <p className="text-xs text-gray-500">{content.length}/{MAX_TEXT_CHARS} characters. Or submit a text-based PDF up to 20 MB.</p>
                  <label className="block text-sm font-medium text-gray-700">
                    PDF file
                    <input ref={pdfInputRef} type="file" accept=".pdf,application/pdf" className="mt-1 block w-full text-sm"
                      onChange={event => { setPdfFile(event.target.files?.[0] || null); if (event.target.files?.[0]) setContent(''); }} />
                  </label>
                  {pdfFile && <p className="text-sm text-gray-600">{pdfFile.name}</p>}
                  <button type="submit" disabled={saving || (!content.trim() && !pdfFile)}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
                    {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                    {saving ? 'Submitting...' : data.submission ? 'Resubmit work' : 'Submit assignment'}
                  </button>
                </form>
                <p className="mt-4 rounded-lg border border-blue-100 bg-blue-50 p-3 text-xs text-blue-900">
                  Your work is stored for this course. The teacher may use AI-assisted writing-style observations and compare it with other submissions for this assignment; these checks are not proof of misconduct.
                </p>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
