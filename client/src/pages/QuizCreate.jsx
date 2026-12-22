import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FileText, Globe, Loader2, PenLine, Plus, Sparkles, Trash2, Video } from 'lucide-react';
import { apiJSON, friendlyError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { PageNav, ErrorState, LoadingState } from '../components/ui';
import { useAiFeatures } from '../lib/aiStore';
import { TargetPicker } from '../components/course/Coursework';
import { fetchClass, groupLabel } from '../lib/mergedClassStore';

const MAX_PDF_BYTES = 20 * 1024 * 1024;

const AI_TABS = [
  { key: 'prompt', label: 'AI from topic', icon: Sparkles },
  { key: 'url', label: 'AI from web page', icon: Globe },
  { key: 'youtube', label: 'AI from YouTube', icon: Video },
  { key: 'pdf', label: 'AI from PDF', icon: FileText },
];

const emptyQuestion = () => ({ questionText: '', options: ['', '', '', ''], correctOptionIndex: 0, explanation: '' });

export default function QuizCreate() {
  const { user } = useAuth();
  const isTeacher = user?.role === 'Teacher';
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [tab, setTab] = useState('prompt');
  // Spec v2 Phase 13: the AI tabs appear only when the university's AI settings allow it (the server checks too).
  const ai = useAiFeatures();
  const aiOk = !ai || ai.features.includes(isTeacher ? 'quiz' : 'practice');
  useEffect(() => { if (ai && !aiOk && isTeacher) setTab('manual'); }, [ai, aiOk, isTeacher]);
  const [courses, setCourses] = useState([]);
  const [coursesLoading, setCoursesLoading] = useState(isTeacher);
  const [courseId, setCourseId] = useState(params.get('courseId') || '');
  const [error, setError] = useState('');

  const [prompt, setPrompt] = useState('');
  const [url, setUrl] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [difficulty, setDifficulty] = useState('medium');
  const [numQuestions, setNumQuestions] = useState(5);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const timer = useRef(null);

  const [title, setTitle] = useState('');
  const [questions, setQuestions] = useState([emptyQuestion()]);

  useEffect(() => {
    if (!isTeacher) return;
    apiJSON('/courses')
      .then((d) => {
        setCourses(d.courses);
        if (!params.get('courseId') && d.courses.length === 1) setCourseId(d.courses[0]._id);
      })
      .catch((err) => setError(friendlyError(err)))
      .finally(() => setCoursesLoading(false));
  }, [isTeacher]);

  useEffect(() => () => clearInterval(timer.current), []);

  // Combined class course: the quiz can go to every student or only to chosen programs/sections.
  const [groups, setGroups] = useState(null);
  const [targets, setTargets] = useState([]);
  const chosenCourse = courses.find((c) => String(c._id) === String(courseId));
  const mergedId = chosenCourse?.mergedClassId || null;
  useEffect(() => {
    setTargets([]);
    setGroups(null);
    if (!mergedId) return undefined;
    let live = true;
    fetchClass(mergedId)
      .then((d) => { if (live) setGroups(d.item.offerings.map((o) => ({ offeringId: o._id, label: groupLabel(o), students: o.students }))); })
      .catch(() => { if (live) setGroups(null); });
    return () => { live = false; };
  }, [mergedId]);
  const targetJson = JSON.stringify(targets);

  function startBusy() {
    setBusy(true);
    setElapsed(0);
    const started = Date.now();
    timer.current = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
  }
  function stopBusy() {
    clearInterval(timer.current);
    setBusy(false);
  }

  function pickPdf(e) {
    setError('');
    const file = e.target.files?.[0] || null;
    if (file && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please choose a .pdf file.');
      e.target.value = '';
      return setPdfFile(null);
    }
    if (file && file.size > MAX_PDF_BYTES) {
      setError('That PDF is larger than 20 MB. Please choose a smaller file.');
      e.target.value = '';
      return setPdfFile(null);
    }
    setPdfFile(file);
  }

  async function generate(e) {
    e.preventDefault();
    setError('');
    if (isTeacher && !courseId) return setError('Choose the course this quiz is for.');
    const n = Number(numQuestions);
    if (!Number.isInteger(n) || n < 1 || n > 20) return setError('Number of questions must be between 1 and 20.');

    let body;
    if (tab === 'pdf') {
      if (!pdfFile) return setError('Choose a PDF file first.');
      body = new FormData();
      body.append('sourceType', 'pdf');
      body.append('pdfFile', pdfFile);
      body.append('difficulty', difficulty);
      body.append('numQuestions', String(n));
      if (isTeacher) body.append('courseId', courseId);
      if (isTeacher && groups) body.append('targetOfferingIds', targetJson);
    } else {
      const fields = { prompt: { prompt }, url: { url }, youtube: { youtubeUrl } }[tab];
      body = JSON.stringify({
        sourceType: tab,
        ...fields,
        difficulty,
        numQuestions: n,
        ...(isTeacher ? { courseId } : {}),
        ...(isTeacher && groups ? { targetOfferingIds: targets } : {}),
      });
    }

    startBusy();
    try {
      const { quiz } = await apiJSON('/quizzes/generate', { method: 'POST', body });
      navigate(`/quiz/${quiz._id}/manage`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      stopBusy();
    }
  }

  function updateQuestion(i, patch) {
    setQuestions((qs) => qs.map((q, idx) => (idx === i ? { ...q, ...patch } : q)));
  }
  function updateOption(i, oi, value) {
    setQuestions((qs) =>
      qs.map((q, idx) => (idx === i ? { ...q, options: q.options.map((o, j) => (j === oi ? value : o)) } : q)),
    );
  }

  async function saveManual(e) {
    e.preventDefault();
    setError('');
    if (!courseId) return setError('Choose the course this quiz is for.');
    const blank = questions.findIndex((q) => !q.questionText.trim() || q.options.some((o) => !o.trim()));
    if (blank >= 0) return setError(`Question ${blank + 1}: fill in the question and all 4 options.`);
    setBusy(true);
    try {
      const { quiz } = await apiJSON('/quizzes', {
        method: 'POST',
        body: JSON.stringify({
          title,
          courseId,
          ...(groups ? { targetOfferingIds: targets } : {}),
          questions: questions.map((q) => ({
            questionText: q.questionText.trim(),
            options: q.options.map((o) => o.trim()),
            correctOptionIndex: q.correctOptionIndex,
            ...(q.explanation.trim() ? { explanation: q.explanation.trim() } : {}),
          })),
        }),
      });
      navigate(`/quiz/${quiz._id}/manage`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  const aiTabs = aiOk ? AI_TABS : [];
  const tabs = isTeacher ? [...aiTabs, { key: 'manual', label: 'Write manually', icon: PenLine }] : aiTabs;

  const courseSelect = isTeacher && (
    <>
    <label className="block">
      <span className="feham-label">Course</span>
      {coursesLoading ? (
        <p className="text-sm text-gray-500 mt-1">Loading your courses…</p>
      ) : courses.length === 0 ? (
        <p className="text-sm text-orange-700 mt-1">You have no courses yet. Create one on your dashboard first.</p>
      ) : (
        <select className="feham-field mt-1" value={courseId} onChange={(e) => setCourseId(e.target.value)} disabled={busy} required>
          <option value="">Choose a course…</option>
          {courses.map((c) => (
            <option key={c._id} value={c._id}>
              {c.title}{c.archivedAt ? ' (unmerged — records only)' : ''}
            </option>
          ))}
        </select>
      )}
    </label>
    {groups?.length > 1 && <TargetPicker groups={groups} value={targets} onChange={setTargets} />}
    </>
  );

  return (
    <div className="feham-shell">
      <PageNav back="/quizzes" backLabel="My quizzes" />
      <div className="feham-page max-w-3xl" data-enter>
        <div className="feham-hero">
          <p className="feham-kicker">New quiz</p>
          <h1 className="feham-title">Create a quiz</h1>
          <p className="feham-subtitle">Pick a source, set difficulty, and Feham drafts the questions for you.</p>
        </div>

        <div className="feham-tabs mb-5" role="tablist" aria-label="Quiz creation method">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              disabled={busy}
              onClick={() => {
                setTab(key);
                setError('');
              }}
              className="feham-tab inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>

        <ErrorState message={error} />
        {!aiOk && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 mb-4">
            {isTeacher ? 'AI quiz generation is turned off for teachers by the university. You can still write a quiz manually.' : 'AI practice quizzes are turned off for students by the university.'}
          </p>
        )}
        {ai?.publish === 'review' && isTeacher && aiOk && tab !== 'manual' && (
          <p className="text-sm text-gray-600 mb-4">You will review and approve the AI questions before the quiz can go live.</p>
        )}

        {!isTeacher && aiOk && (
          <p className="text-sm text-blue-800 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 mb-4">
            This will be a practice quiz. You can take it yourself and share it with friends by email or link.
          </p>
        )}

        {!aiOk && !isTeacher ? null : tab !== 'manual' ? (
          <form onSubmit={generate} className="feham-panel space-y-4">
            {tab === 'prompt' && (
              <label className="block">
                <span className="feham-label">Topic</span>
                <textarea
                  className="feham-field mt-1 h-24"
                  placeholder="e.g. Photosynthesis, binary numbers, the French Revolution"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  disabled={busy}
                  required
                  maxLength={2000}
                />
              </label>
            )}
            {tab === 'url' && (
              <label className="block">
                <span className="feham-label">Web page address</span>
                <input
                  type="url"
                  className="feham-field mt-1"
                  placeholder="https://en.wikipedia.org/wiki/..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
            )}
            {tab === 'youtube' && (
              <label className="block">
                <span className="feham-label">YouTube video link</span>
                <input
                  type="url"
                  className="feham-field mt-1"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  disabled={busy}
                  required
                />
                <span className="text-xs text-gray-500 mt-1 block">The video needs captions (subtitles).</span>
              </label>
            )}
            {tab === 'pdf' && (
              <label className="block">
                <span className="feham-label">PDF file (max 20 MB)</span>
                <input type="file" accept=".pdf,application/pdf" className="block mt-1 text-sm" onChange={pickPdf} disabled={busy} />
                {pdfFile && (
                  <span className="text-xs text-gray-500">
                    {pdfFile.name} · {(pdfFile.size / 1024 / 1024).toFixed(1)} MB
                  </span>
                )}
              </label>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block">
                <span className="feham-label">Difficulty</span>
                <select className="feham-field mt-1" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} disabled={busy}>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>
              <label className="block">
                <span className="feham-label">Number of questions</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="feham-field mt-1"
                  value={numQuestions}
                  onChange={(e) => setNumQuestions(e.target.value)}
                  disabled={busy}
                  required
                />
              </label>
            </div>

            {courseSelect}

            {busy ? (
              <div className="flex items-center gap-3 bg-blue-50 text-blue-800 border border-blue-100 rounded-xl px-4 py-3" role="status">
                <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                <div>
                  <p className="font-semibold">Generating your quiz… {elapsed}s</p>
                  <p className="text-sm">This usually takes a few seconds.</p>
                </div>
              </div>
            ) : (
              <button type="submit" disabled={isTeacher && courses.length === 0} className="feham-btn w-full">
                <Sparkles className="w-4 h-4" /> Generate quiz
              </button>
            )}
          </form>
        ) : coursesLoading ? (
          <LoadingState text="Loading your courses…" />
        ) : (
          <form onSubmit={saveManual} className="space-y-4">
            <div className="feham-panel space-y-4">
              <label className="block">
                <span className="feham-label">Quiz title</span>
                <input
                  className="feham-field mt-1"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={busy}
                  required
                  maxLength={200}
                />
              </label>
              {courseSelect}
            </div>

            {questions.map((q, i) => (
              <fieldset key={i} className="feham-panel space-y-3" disabled={busy}>
                <div className="flex justify-between items-center gap-2">
                  <legend className="font-display font-bold text-gray-700">Question {i + 1}</legend>
                  {questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setQuestions((qs) => qs.filter((_, idx) => idx !== i))}
                      className="text-red-600 text-sm inline-flex items-center gap-1 font-semibold hover:underline"
                    >
                      <Trash2 className="w-4 h-4" /> Remove
                    </button>
                  )}
                </div>
                <textarea
                  className="feham-field h-20"
                  placeholder="Question text"
                  value={q.questionText}
                  onChange={(e) => updateQuestion(i, { questionText: e.target.value })}
                  required
                />
                <p className="text-xs text-gray-500">Select the correct answer with the round button.</p>
                {q.options.map((opt, oi) => (
                  <div key={oi} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={`correct-${i}`}
                      checked={q.correctOptionIndex === oi}
                      onChange={() => updateQuestion(i, { correctOptionIndex: oi })}
                      aria-label={`Option ${String.fromCharCode(65 + oi)} is correct`}
                    />
                    <span className="w-5 font-semibold text-gray-500">{String.fromCharCode(65 + oi)}.</span>
                    <input
                      className={`feham-field ${q.correctOptionIndex === oi ? 'border-green-500' : ''}`}
                      placeholder={`Option ${String.fromCharCode(65 + oi)}`}
                      value={opt}
                      onChange={(e) => updateOption(i, oi, e.target.value)}
                      required
                    />
                  </div>
                ))}
                <input
                  className="feham-field"
                  placeholder="Explanation (optional)"
                  value={q.explanation}
                  onChange={(e) => updateQuestion(i, { explanation: e.target.value })}
                />
              </fieldset>
            ))}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setQuestions((qs) => [...qs, emptyQuestion()])}
                disabled={busy}
                className="feham-btn-ghost feham-btn disabled:opacity-50"
              >
                <Plus className="w-4 h-4" /> Add question
              </button>
              <button type="submit" disabled={busy || courses.length === 0} className="feham-btn flex-1 min-w-[10rem]">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save quiz
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
