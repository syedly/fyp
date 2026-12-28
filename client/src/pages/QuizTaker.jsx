import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiJSON } from '../lib/api';
import { useBlurDetection } from '../hooks/useBlurDetection';
import { getSocket } from '../lib/socket';
import BrandMark from '../components/BrandMark';
import { LoadingState } from '../components/ui';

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
  const submitRef = useRef(null);
  const startedAt = useRef(Date.now());

  useEffect(() => {
    apiJSON(`/quizzes/${id}`)
      .then((d) => {
        setQuiz(d.quiz);
        setAlreadySubmitted(!!d.submitted);
        startedAt.current = Date.now();
        const socket = getSocket();
        if (socket) socket.emit('join-quiz-room', id);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id]);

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

  // tabSwitches: the count at the moment of an auto-submit (the state below is only updated with the next render).
  async function doSubmit(autoSubmitted = false, tabSwitches = blurCount) {
    if (submitted) return;
    setSubmitted(true);
    const answersArr = Object.entries(answers).map(([qi, si]) => ({
      questionIndex: parseInt(qi, 10),
      selectedOptionIndex: si,
    }));
    try {
      const data = await apiJSON(`/quizzes/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          answers: answersArr,
          blurEventCount: tabSwitches,
          autoSubmitted,
          durationSeconds: Math.round((Date.now() - startedAt.current) / 1000),
        }),
      });
      setResult(data);
    } catch (err) {
      // Refused by the server (ended, already submitted): final. Connection or server trouble: keep the answers and let the student try again.
      if (err.status && err.status < 500) return setError(err.message);
      setSubmitted(false);
      setAutoSubmitModal(false);
      setToast(`Your answers were not sent: ${err.message} Your answers are still here — press Submit again.`);
    }
  }
  submitRef.current = doSubmit;

  const blurCount = useBlurDetection({
    active: !submitted && !!quiz && !alreadySubmitted,
    onWarning: (count) => {
      setToast(`Warning ${count}: Stay on this tab — leaving during a quiz is tracked.`);
      setTimeout(() => setToast(''), 4000);
    },
    onAutoSubmitTrigger: (count) => {
      setAutoSubmitModal(true);
      doSubmit(true, count);
    },
  });

  if (loading) {
    return (
      <div className="feham-shell flex items-center justify-center">
        <LoadingState text="Loading quiz…" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="feham-shell flex items-center justify-center p-4">
        <div className="feham-panel max-w-sm w-full text-center text-red-600" role="alert">
          {error}
        </div>
      </div>
    );
  }
  if (!quiz) return null;

  if (alreadySubmitted && !result) {
    return (
      <div className="feham-shell flex items-center justify-center p-4">
        <div className="feham-panel text-center max-w-sm w-full space-y-4" data-enter>
          <BrandMark size="sm" variant="light" className="mx-auto rounded-lg" />
          <p className="font-display font-bold text-lg">{quiz.title}</p>
          <p className="text-gray-600 text-sm">
            You have already submitted this quiz. Your score is on the course page and in My grades.
          </p>
          <button type="button" onClick={() => navigate('/dashboard')} className="feham-btn w-full">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (result) {
    return (
      <div className="feham-shell flex items-center justify-center p-4">
        <div className="feham-panel text-center max-w-sm w-full space-y-3" data-enter>
          <p className="font-display text-5xl font-extrabold text-blue-600">{result.score}%</p>
          <p className="text-gray-600 font-medium">Quiz submitted</p>
          {endedMessage && <p className="text-orange-600 text-sm">{endedMessage}</p>}
          {result.streak > 0 && (
            <p className="text-gray-500 text-sm">
              Streak: {result.streak} day{result.streak === 1 ? '' : 's'}
            </p>
          )}
          {result.studyMinutesAdded > 0 && (
            <p className="text-gray-500 text-sm">
              +{result.studyMinutesAdded} study minute{result.studyMinutesAdded === 1 ? '' : 's'}
            </p>
          )}
          {result.submission?.flaggedForCheating && (
            <p className="text-red-500 text-sm">Flagged for tab-switching during quiz.</p>
          )}
          <button type="button" onClick={() => navigate('/dashboard')} className="feham-btn w-full mt-2">
            Back to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const q = quiz.questions[current];
  const progress = ((current + 1) / quiz.questions.length) * 100;

  return (
    <div className="feham-shell">
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 bg-amber-500 text-white px-5 py-3 rounded-xl shadow-lg z-50 text-sm font-semibold max-w-[90vw]" role="status">
          {toast}
        </div>
      )}
      {autoSubmitModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="feham-panel max-w-sm w-full text-center space-y-3">
            <p className="text-red-600 font-display font-bold text-lg">Quiz auto-submitted</p>
            <p className="text-gray-600 text-sm">You switched tabs too many times. Your quiz was submitted automatically.</p>
            {result && <p className="text-2xl font-bold text-blue-600">Score: {result.score}%</p>}
            <button type="button" onClick={() => navigate('/dashboard')} className="feham-btn w-full">
              Back to Dashboard
            </button>
          </div>
        </div>
      )}

      <div className="feham-page max-w-2xl" data-enter>
        <div className="flex justify-between items-end gap-3 mb-3">
          <div>
            <p className="feham-kicker mb-2">Live quiz</p>
            <h1 className="font-display font-bold text-xl text-gray-700">{quiz.title}</h1>
          </div>
          <span className="text-gray-500 text-sm font-semibold tabular-nums shrink-0">
            {current + 1} / {quiz.questions.length}
          </span>
        </div>

        <div className="w-full bg-gray-200/80 rounded-full h-2 mb-6" aria-hidden="true">
          <div className="bg-blue-600 h-2 rounded-full transition-[width] duration-300" style={{ width: `${progress}%` }} />
        </div>

        <div className="feham-panel">
          <p className="font-semibold text-lg mb-6 leading-snug">{q.questionText}</p>
          <div className="space-y-2.5" role="radiogroup" aria-label="Answer choices">
            {q.options.map((opt, i) => {
              const selected = answers[current] === i;
              return (
                <button
                  key={i}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setAnswers((a) => ({ ...a, [current]: i }))}
                  className={`w-full text-left border rounded-xl px-4 py-3.5 transition-colors font-medium ${
                    selected
                      ? 'border-blue-500 bg-blue-50 text-blue-900 shadow-sm'
                      : 'border-gray-200 hover:border-blue-200 hover:bg-blue-50/40'
                  }`}
                >
                  <span className="font-bold mr-2 text-gray-500">{String.fromCharCode(65 + i)}.</span>
                  {opt}
                </button>
              );
            })}
          </div>

          <div className="flex justify-between gap-3 mt-7">
            <button
              type="button"
              onClick={() => setCurrent((c) => Math.max(0, c - 1))}
              disabled={current === 0}
              className="feham-btn-ghost feham-btn disabled:opacity-40"
            >
              Previous
            </button>
            {current < quiz.questions.length - 1 ? (
              <button type="button" onClick={() => setCurrent((c) => c + 1)} className="feham-btn">
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={() => doSubmit(false)}
                className="inline-flex items-center justify-center gap-2 bg-emerald-600 text-white px-6 py-2.5 rounded-xl font-bold hover:bg-emerald-700"
              >
                Submit quiz
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
