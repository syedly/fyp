import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { EmptyState, ErrorState, LiveBadge, LoadingState } from '../components/ui';

export default function CourseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [course, setCourse] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [newLecture, setNewLecture] = useState({ title: '', type: 'video', contentUrl: '', richTextBody: '' });
  const [addingLecture, setAddingLecture] = useState(false);

  const [quizzes, setQuizzes] = useState([]);
  const [quizzesLoading, setQuizzesLoading] = useState(true);
  const [quizzesError, setQuizzesError] = useState('');

  useEffect(() => {
    apiJSON(`/courses/${id}`).then(d => setCourse(d.course)).catch(e => setError(e.message)).finally(() => setLoading(false));
  }, [id]);

  function loadQuizzes() {
    setQuizzesLoading(true);
    setQuizzesError('');
    apiJSON(`/courses/${id}/quizzes`)
      .then(d => setQuizzes(d.quizzes))
      .catch(err => setQuizzesError(friendlyError(err)))
      .finally(() => setQuizzesLoading(false));
  }
  useEffect(loadQuizzes, [id]);

  async function addLecture(e) {
    e.preventDefault();
    try {
      const { lecture } = await apiJSON(`/courses/${id}/lectures`, { method: 'POST', body: JSON.stringify(newLecture) });
      setCourse(c => ({ ...c, lectures: [...(c.lectures || []), lecture] }));
      setNewLecture({ title: '', type: 'video', contentUrl: '', richTextBody: '' });
      setAddingLecture(false);
    } catch (err) { setError(err.message); }
  }

  if (loading) return <div className="flex items-center justify-center h-screen">Loading...</div>;
  if (!course) return <div className="flex items-center justify-center h-screen text-red-500">{error}</div>;

  const isTeacher = user?.role === 'Teacher';

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3 flex justify-between items-center">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
        <span className="text-gray-600 font-semibold">{course.title}</span>
      </nav>

      <div className="max-w-4xl mx-auto p-6">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-2xl font-bold">{course.title}</h2>
          {isTeacher && (
            <button onClick={() => setAddingLecture(!addingLecture)}
              className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
              + Add Lecture
            </button>
          )}
        </div>

        {error && <p className="text-red-500 mb-4">{error}</p>}

        {addingLecture && (
          <form onSubmit={addLecture} className="bg-white rounded-xl shadow p-5 mb-6 space-y-3">
            <input className="w-full border rounded px-3 py-2" placeholder="Lecture title" value={newLecture.title}
              onChange={e => setNewLecture(l => ({ ...l, title: e.target.value }))} required />
            <select className="w-full border rounded px-3 py-2" value={newLecture.type}
              onChange={e => setNewLecture(l => ({ ...l, type: e.target.value }))}>
              <option value="video">Video</option>
              <option value="youtube">YouTube</option>
              <option value="file">File</option>
              <option value="richtext">Rich Text</option>
            </select>
            {newLecture.type !== 'richtext' && (
              <input className="w-full border rounded px-3 py-2" placeholder="Content URL"
                value={newLecture.contentUrl} onChange={e => setNewLecture(l => ({ ...l, contentUrl: e.target.value }))} />
            )}
            {newLecture.type === 'richtext' && (
              <textarea className="w-full border rounded px-3 py-2 h-32" placeholder="Content..."
                value={newLecture.richTextBody} onChange={e => setNewLecture(l => ({ ...l, richTextBody: e.target.value }))} />
            )}
            <div className="flex gap-3">
              <button className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700" type="submit">Save</button>
              <button type="button" onClick={() => setAddingLecture(false)} className="border px-4 py-2 rounded hover:bg-gray-50">Cancel</button>
            </div>
          </form>
        )}

        <div className="space-y-3">
          {(course.lectures || []).map((lec, i) => (
            <div key={lec._id} className="bg-white rounded-xl shadow p-4">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-gray-400 text-sm mr-2">{i + 1}.</span>
                  <span className="font-medium">{lec.title}</span>
                  <span className="ml-2 text-xs text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{lec.type}</span>
                </div>
              </div>
              {lec.type === 'youtube' && lec.contentUrl && (
                <div className="mt-3 aspect-video">
                  <iframe className="w-full h-full rounded" src={lec.contentUrl.replace('watch?v=', 'embed/')} allowFullScreen />
                </div>
              )}
              {lec.type === 'richtext' && lec.richTextBody && (
                <p className="mt-2 text-gray-700 text-sm whitespace-pre-wrap">{lec.richTextBody}</p>
              )}
              {(lec.type === 'video' || lec.type === 'file') && lec.contentUrl && (
                <a href={lec.contentUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-blue-600 hover:underline text-sm">
                  Open resource
                </a>
              )}
            </div>
          ))}
          {(course.lectures || []).length === 0 && <p className="text-gray-500 text-center py-8">No lectures yet.</p>}
        </div>

        <section className="mt-10">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-bold">Quizzes</h3>
            {isTeacher && (
              <Link to={`/quiz/create?courseId=${id}`} className="inline-flex items-center gap-1 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
                <Plus className="w-4 h-4" /> New quiz
              </Link>
            )}
          </div>
          {quizzesLoading ? <LoadingState text="Loading quizzes..." /> : quizzesError ? <ErrorState message={quizzesError} onRetry={loadQuizzes} /> : (
            quizzes.length === 0 ? (
              <div className="bg-white rounded-xl shadow"><EmptyState>No quizzes in this course yet.</EmptyState></div>
            ) : (
              <div className="space-y-3">
                {quizzes.map(q => (
                  <div key={q._id} className="bg-white rounded-xl shadow p-4 flex flex-wrap justify-between items-center gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{q.title}</span>
                        {q.isLive && (isTeacher ? <LiveBadge /> : <span className="text-xs font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded">Live now — ask your teacher for the code</span>)}
                      </div>
                      {isTeacher && (
                        <p className="text-gray-500 text-sm">
                          {q.questionCount} questions · {q.submissionCount} submission{q.submissionCount === 1 ? '' : 's'}
                          {q.isLive && <> · Code <span className="font-mono font-semibold text-blue-700">{q.accessCode}</span></>}
                        </p>
                      )}
                    </div>
                    {isTeacher ? (
                      <div className="flex gap-2">
                        <Link to={`/quiz/${q._id}/manage`} className="bg-blue-50 text-blue-700 px-3 py-1 rounded text-sm hover:bg-blue-100">Manage</Link>
                        <Link to={`/quiz/${q._id}/results`} className="bg-purple-50 text-purple-700 px-3 py-1 rounded text-sm hover:bg-purple-100">Results</Link>
                      </div>
                    ) : q.submitted ? (
                      <span className="text-green-700 font-semibold">Your score: {q.score}%</span>
                    ) : q.isLive ? (
                      <Link to="/quiz/join" className="bg-blue-600 text-white px-4 py-1.5 rounded text-sm hover:bg-blue-700">Join</Link>
                    ) : (
                      <span className="text-gray-400 text-sm">Not live</span>
                    )}
                  </div>
                ))}
              </div>
            )
          )}
        </section>
      </div>
    </div>
  );
}
