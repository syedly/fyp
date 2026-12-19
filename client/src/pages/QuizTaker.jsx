import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useBlurDetection } from '../hooks/useBlurDetection';
import { getSocket } from '../lib/socket';

export default function QuizTaker() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [quiz, setQuiz] = useState(null);
  const [answers, setAnswers] = useState({});
  const [current, setCurrent] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [autoSubmitModal, setAutoSubmitModal] = useState(false);
  const [toast, setToast] = useState('');
  const [endedMessage, setEndedMessage] = useState('');
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const submitRef = useRef(null); // latest doSubmit, so the socket handler sees current answers
  const startedAt = useRef(Date.now()); // for study time (the server clamps it to 0–3 h)

  useEffect(() => {
    apiJSON(`/quizzes/${id}`)
      .then(d => {
        setQuiz(d.quiz);
        setAlreadySubmitted(!!d.submitted); // each quiz can be taken once
        startedAt.current = Date.now(); // the clock starts once the questions are shown
        const socket = getSocket();
        if (socket) socket.emit('join-quiz-room', id);
      })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

  // Teacher ended the quiz: submit whatever the student has answered so far.
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onEnded = () => {
      setEndedMessage('Your teacher ended the quiz. Your answers so far have been submitted.');
      submitRef.current?.(true);
    };
    socket.on('quiz-ended', onEnded);
    return () => socket.off('quiz-ended', onEnded);
  }, [id]);

  async function doSubmit(autoSubmitted = false) {
    if (submitted) return;
    setSubmitted(true);
    const answersArr = Object.entries(answers).map(([qi, si]) => ({
      questionIndex: parseInt(qi),
      selectedOptionIndex: si,
    }));
    try {
      const data = await apiJSON(`/quizzes/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: answersArr,
          blurEventCount: blurCount,
          autoSubmitted,
          durationSeconds: Math.round((Date.now() - startedAt.current) / 1000),
        }),
      });
      setResult(data);
    } catch (err) { setError(err.message); }
  }
  submitRef.current = doSubmit;

  const blurCount = useBlurDetection({
    active: !submitted && !!quiz && !alreadySubmitted,
    onWarning: (count) => {
      setToast(`Warning ${count}: Stay on this tab — leaving during a quiz is tracked.`);
      setTimeout(() => setToast(''), 4000);
    },
    onAutoSubmitTrigger: () => {
      setAutoSubmitModal(true);
      doSubmit(true);
    },
  });

  if (loading) return <div className="flex items-center justify-center h-screen">Loading quiz...</div>;
  if (error) return <div className="flex items-center justify-center h-screen text-red-500">{error}</div>;
  if (!quiz) return null;

  if (alreadySubmitted && !result) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow p-8 text-center max-w-sm w-full">
          <p className="font-semibold text-lg mb-2">{quiz.title}</p>
          <p className="text-gray-600 mb-6">You have already submitted this quiz. Your score is on the course page and in My grades.</p>
          <button onClick={() => navigate('/dashboard')} className="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="bg-white rounded-xl shadow p-8 text-center max-w-sm w-full">
          <p className="text-5xl font-bold text-blue-600 mb-2">{result.score}%</p>
          <p className="text-gray-600 mb-4">Quiz submitted!</p>
          {endedMessage && <p className="text-orange-600 text-sm mb-4">{endedMessage}</p>}
          {result.streak > 0 && <p className="text-gray-500 text-sm mb-4">Streak: {result.streak} day{result.streak === 1 ? '' : 's'}</p>}
          {result.studyMinutesAdded > 0 && <p className="text-gray-500 text-sm mb-4">+{result.studyMinutesAdded} study minute{result.studyMinutesAdded === 1 ? '' : 's'}</p>}
          {result.submission?.flaggedForCheating && (
            <p className="text-red-500 text-sm mb-4">Flagged for tab-switching during quiz.</p>
          )}
          <button onClick={() => navigate('/dashboard')} className="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const q = quiz.questions[current];

  return (
    <div className="min-h-screen bg-gray-50" data-active-quiz={!submitted && !alreadySubmitted ? 'true' : undefined}>
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 bg-yellow-500 text-white px-6 py-3 rounded-lg shadow-lg z-50">
          {toast}
        </div>
      )}
      {autoSubmitModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-8 max-w-sm text-center shadow-xl">
            <p className="text-red-500 font-bold text-lg mb-2">Quiz Auto-Submitted</p>
            <p className="text-gray-600 mb-4">You switched tabs too many times. Your quiz has been submitted automatically.</p>
            {result && <p className="text-2xl font-bold text-blue-600">Score: {result.score}%</p>}
            <button onClick={() => navigate('/dashboard')} className="mt-4 bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
              Back to Dashboard
            </button>
          </div>
        </div>
      )}

      <div className="max-w-2xl mx-auto p-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="font-bold text-lg">{quiz.title}</h2>
          <span className="text-gray-500 text-sm">{current + 1} / {quiz.questions.length}</span>
        </div>
        <div className="w-full bg-gray-200 rounded-full h-2 mb-6">
          <div className="bg-blue-600 h-2 rounded-full" style={{ width: `${((current + 1) / quiz.questions.length) * 100}%` }} />
        </div>

        <div className="bg-white rounded-xl shadow p-6">
          <p className="font-semibold text-lg mb-6">{q.questionText}</p>
          <div className="space-y-3">
            {q.options.map((opt, i) => (
              <button key={i} onClick={() => setAnswers(a => ({ ...a, [current]: i }))}
                className={`w-full text-left border rounded-lg px-4 py-3 transition-colors ${answers[current] === i ? 'border-blue-500 bg-blue-50' : 'hover:bg-gray-50'}`}>
                <span className="font-medium mr-2">{String.fromCharCode(65 + i)}.</span>{opt}
              </button>
            ))}
          </div>

          <div className="flex justify-between mt-6">
            <button onClick={() => setCurrent(c => Math.max(0, c - 1))} disabled={current === 0}
              className="border px-4 py-2 rounded disabled:opacity-40">Previous</button>
            {current < quiz.questions.length - 1 ? (
              <button onClick={() => setCurrent(c => c + 1)} className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700">
                Next
              </button>
            ) : (
              <button onClick={() => doSubmit(false)}
                className="bg-green-600 text-white px-6 py-2 rounded hover:bg-green-700">
                Submit Quiz
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
