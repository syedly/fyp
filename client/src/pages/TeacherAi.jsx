/**
 * Teacher AI Assistant (spec v2 Phase 13): generate MCQs, short / long questions, assignments, lecture outlines,
 * lesson plans or question papers; review and edit them; approve; publish as a quiz or assignment, or download a
 * PDF. With the "review" AI setting only an approved draft can be published. Own drafts and courses only.
 */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, FileText, Plus, Send, Sparkles, Trash2, Wand2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import { EmptyState, ErrorState, LoadingState } from '../components/ui';
import { friendlyError } from '../lib/api';
import * as ai from '../lib/aiStore';

const LINKS = [
  { to: '/teacher/ai', label: 'AI Assistant', icon: <Wand2 className="w-4 h-4" /> },
  { to: '/quiz/create', label: 'AI Quiz Builder', icon: <Sparkles className="w-4 h-4" /> },
  { to: '/quizzes', label: 'My quizzes', icon: <FileText className="w-4 h-4" /> },
];
const STATUS_STYLE = { Draft: 'bg-gray-100 text-gray-700', Approved: 'bg-emerald-100 text-emerald-800', Published: 'bg-sky-100 text-sky-800', Discarded: 'bg-red-100 text-red-700' };
const COUNTED = ['mcq', 'short', 'long', 'paper'];

function GenerateForm({ options, onDone }) {
  const [f, setF] = useState({ kind: 'mcq', offeringId: options.offerings[0]?._id || '', topic: '', instructions: '', difficulty: 'medium', count: 10, totalMarks: '', minutes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function submit(e) {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const b = { kind: f.kind, topic: f.topic, difficulty: f.difficulty, instructions: f.instructions || undefined, offeringId: f.offeringId || undefined };
      if (COUNTED.includes(f.kind)) b.count = Number(f.count) || 10;
      if (f.totalMarks) b.totalMarks = Number(f.totalMarks);
      if (f.minutes) b.minutes = Number(f.minutes);
      const r = await ai.generateDraft(b);
      onDone(r.draft);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="feham-card p-4 space-y-3" aria-label="Generate with AI">
      <h3 className="font-display font-bold text-[#1e2f4d]">Generate</h3>
      <label className="text-sm block">What
        <select className="feham-field mt-1" value={f.kind} onChange={set('kind')}>{Object.entries(ai.KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label className="text-sm block">Course (for context)
        <select className="feham-field mt-1" value={f.offeringId} onChange={set('offeringId')}>
          <option value="">General / not linked</option>{options.offerings.map((o) => <option key={o._id} value={o._id}>{o.label}</option>)}
        </select>
      </label>
      <label className="text-sm block">Topic<input className="feham-field mt-1" required minLength={2} maxLength={300} value={f.topic} onChange={set('topic')} placeholder="e.g. Binary search trees" /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm">Difficulty
          <select className="feham-field mt-1" value={f.difficulty} onChange={set('difficulty')}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option><option value="mixed">Mixed</option></select>
        </label>
        {COUNTED.includes(f.kind) && <label className="text-sm">Questions<input type="number" min={1} max={40} className="feham-field mt-1" value={f.count} onChange={set('count')} /></label>}
        {['paper', 'assignment'].includes(f.kind) && <label className="text-sm">Total marks<input type="number" min={1} max={300} className="feham-field mt-1" value={f.totalMarks} onChange={set('totalMarks')} /></label>}
        {['paper', 'outline', 'lesson-plan'].includes(f.kind) && <label className="text-sm">Minutes<input type="number" min={10} max={300} className="feham-field mt-1" value={f.minutes} onChange={set('minutes')} /></label>}
      </div>
      <label className="text-sm block">Your instructions (optional)<textarea className="feham-field mt-1" rows={3} maxLength={2000} value={f.instructions} onChange={set('instructions')} placeholder="e.g. Focus on insertion and deletion; include one diagram-based question" /></label>
      <ErrorState message={err} />
      <button type="submit" className="feham-btn w-full justify-center" disabled={busy}><Wand2 className="w-4 h-4" /> {busy ? 'Generating… (up to a minute)' : 'Generate'}</button>
      <p className="text-xs text-gray-500">AI can make mistakes. Read every item, fix what is wrong, then approve.</p>
    </form>
  );
}

function ItemEditor({ item, index, onChange, onRemove }) {
  const set = (k, v) => onChange({ ...item, [k]: v });
  const n = item.type === 'section' ? null : index;
  return (
    <li className={`ai-item ai-item-${item.type}`}>
      <div className="flex flex-wrap items-center gap-2 mb-1">
        <select className="feham-field !w-auto !py-1 text-xs" value={item.type} aria-label="Item type"
          onChange={(e) => onChange({ ...item, type: e.target.value, options: e.target.value === 'mcq' ? (item.options?.length === 4 ? item.options : ['', '', '', '']) : undefined, answerIndex: e.target.value === 'mcq' ? (item.answerIndex ?? 0) : null })}>
          <option value="section">Heading</option><option value="point">Point</option><option value="mcq">MCQ</option><option value="short">Short question</option><option value="long">Long question</option>
        </select>
        {n !== null && <span className="text-xs text-gray-400">#{n}</span>}
        {['mcq', 'short', 'long'].includes(item.type) && (
          <>
            <label className="text-xs text-gray-500">Marks <input type="number" min={0} max={300} className="feham-field !w-16 !py-1 text-xs inline" value={item.marks ?? ''} onChange={(e) => set('marks', e.target.value === '' ? null : Number(e.target.value))} /></label>
            {item.difficulty && <span className="text-xs text-gray-500">{item.difficulty}</span>}
          </>
        )}
        <button type="button" className="ml-auto text-red-600" aria-label="Remove item" onClick={onRemove}><Trash2 className="w-4 h-4" /></button>
      </div>
      <textarea className="feham-field text-sm" rows={item.type === 'section' ? 1 : 2} maxLength={4000} value={item.text} onChange={(e) => set('text', e.target.value)} aria-label="Text" />
      {item.type === 'mcq' && (
        <div className="grid sm:grid-cols-2 gap-1 mt-1">
          {(item.options || ['', '', '', '']).map((o, k) => (
            <label key={k} className={`ai-option ${item.answerIndex === k ? 'is-right' : ''}`}>
              <input type="radio" name={`ans-${index}`} checked={item.answerIndex === k} onChange={() => set('answerIndex', k)} aria-label={`Option ${'ABCD'[k]} is correct`} />
              <input className="feham-field !py-1 text-sm" value={o} maxLength={500} onChange={(e) => set('options', item.options.map((x, j) => (j === k ? e.target.value : x)))} aria-label={`Option ${'ABCD'[k]}`} />
            </label>
          ))}
        </div>
      )}
      {['mcq', 'short', 'long'].includes(item.type) && (
        <input className="feham-field !py-1 text-xs mt-1" maxLength={4000} value={item.answer || ''} onChange={(e) => set('answer', e.target.value)} placeholder={item.type === 'mcq' ? 'Explanation' : 'Model answer / marking points'} aria-label="Answer" />
      )}
    </li>
  );
}

function DraftView({ id, options, onChanged }) {
  const [d, setD] = useState(null);
  const [items, setItems] = useState([]);
  const [title, setTitle] = useState('');
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pub, setPub] = useState({ as: 'quiz', courseId: options.courses[0]?._id || '', dueAt: '' });
  const [publishMode, setPublishMode] = useState(options.publish);
  const load = useCallback(() => ai.draft(id).then((r) => { setD(r.draft); setItems(r.draft.items); setTitle(r.draft.title); setDirty(false); setPublishMode(r.publish); }).catch((e) => setErr(friendlyError(e))), [id]);
  useEffect(() => { setD(null); setErr(''); setMsg(''); load(); }, [load]);
  async function run(fn, done) {
    setBusy(true); setErr(''); setMsg('');
    try { const r = await fn(); if (r?.draft) { setD(r.draft); setItems(r.draft.items); setTitle(r.draft.title); setDirty(false); } setMsg(done(r)); onChanged(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  if (!d) return err ? <ErrorState message={err} /> : <LoadingState />;
  const closed = ['Published', 'Discarded'].includes(d.status);
  const hasMcq = items.some((i) => i.type === 'mcq');
  const needsApproval = publishMode === 'review' && d.status !== 'Approved';
  let q = 0;
  return (
    <div className="feham-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
        <div className="min-w-0 flex-1">
          <input className="feham-field font-semibold" value={title} maxLength={200} disabled={closed} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} aria-label="Title" />
          <p className="text-xs text-gray-500 mt-1">{ai.KIND_LABEL[d.kind]} · {d.request?.topic}{d.request?.subject ? ` · ${d.request.subject}` : ''} · {d.model || 'AI'}{d.edited ? ' · edited' : ''}</p>
        </div>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLE[d.status]}`}>{d.status}</span>
      </div>
      {d.difficultyAdvice && <p className="text-sm p-2 rounded bg-amber-50 text-amber-900 mb-3"><strong>Difficulty:</strong> {d.difficultyAdvice}</p>}
      <ol className="space-y-2">
        {items.map((it, i) => {
          if (it.type !== 'section' && it.type !== 'point') q += 1;
          return closed ? (
            <li key={i} className={`ai-item ai-item-${it.type}`}>
              <p className="text-sm whitespace-pre-wrap">{['mcq', 'short', 'long'].includes(it.type) ? `${q}. ` : ''}{it.text}{it.marks ? ` [${it.marks}]` : ''}</p>
              {it.type === 'mcq' && <ul className="text-sm ml-4">{it.options.map((o, k) => <li key={k} className={k === it.answerIndex ? 'text-emerald-700 font-medium' : ''}>{'abcd'[k]}) {o}</li>)}</ul>}
            </li>
          ) : (
            <ItemEditor key={i} item={it} index={q} onChange={(v) => { setItems(items.map((x, j) => (j === i ? v : x))); setDirty(true); }} onRemove={() => { setItems(items.filter((_, j) => j !== i)); setDirty(true); }} />
          );
        })}
      </ol>
      {!closed && <button type="button" className="text-sm text-[#0f766e] mt-2 inline-flex items-center gap-1" onClick={() => { setItems([...items, { type: 'short', text: '', answer: '', marks: null }]); setDirty(true); }}><Plus className="w-4 h-4" /> Add item</button>}
      <ErrorState message={err} />
      {msg && <p className="text-sm text-emerald-800 bg-emerald-50 p-2 rounded mt-2" role="status">{msg}</p>}
      <div className="flex flex-wrap gap-2 mt-3 border-t pt-3">
        {!closed && <button type="button" className="tdash-btn-ghost" disabled={busy || !dirty} onClick={() => run(() => ai.updateDraft(d._id, { title, items }), () => 'Saved')}>Save changes</button>}
        {!closed && d.status !== 'Approved' && (
          <button type="button" className="tdash-btn-primary" disabled={busy || dirty} title={dirty ? 'Save your changes first' : ''} onClick={() => run(() => ai.setDraftStatus(d._id, 'Approved'), () => 'Approved. You can publish it now.')}><CheckCircle2 className="w-4 h-4" /> Approve</button>
        )}
        <button type="button" className="tdash-btn-ghost" onClick={() => ai.draftPdf(d._id, false, `${d.kind}.pdf`).catch((x) => setErr(friendlyError(x)))}><Download className="w-4 h-4" /> PDF</button>
        {items.some((i) => i.answer || i.type === 'mcq') && <button type="button" className="tdash-btn-ghost" onClick={() => ai.draftPdf(d._id, true, `${d.kind}-answer-key.pdf`).catch((x) => setErr(friendlyError(x)))}><Download className="w-4 h-4" /> PDF with answers</button>}
        {!closed && <button type="button" className="tdash-btn-ghost text-red-600 ml-auto" disabled={busy} onClick={() => window.confirm('Discard this draft?') && run(() => ai.setDraftStatus(d._id, 'Discarded'), () => 'Discarded')}>Discard</button>}
      </div>
      {!closed && (
        <div className="mt-3 border-t pt-3">
          <h4 className="font-semibold text-sm mb-1">Publish to students</h4>
          {needsApproval && <p className="text-xs text-amber-800 bg-amber-50 p-2 rounded mb-2">The university requires you to review and approve AI-written content before publishing it.</p>}
          {options.courses.length === 0 ? <p className="text-sm text-gray-500">You have no LMS courses to publish to.</p> : (
            <div className="flex flex-wrap gap-2 items-end">
              <label className="text-sm">As
                <select className="feham-field mt-1" value={pub.as} onChange={(e) => setPub({ ...pub, as: e.target.value })}>
                  <option value="quiz" disabled={!hasMcq}>Quiz (its MCQs)</option><option value="assignment">Assignment</option>
                </select>
              </label>
              <label className="text-sm">Course
                <select className="feham-field mt-1" value={pub.courseId} onChange={(e) => setPub({ ...pub, courseId: e.target.value })}>{options.courses.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}</select>
              </label>
              {pub.as === 'assignment' && <label className="text-sm">Due<input type="datetime-local" className="feham-field mt-1" value={pub.dueAt} onChange={(e) => setPub({ ...pub, dueAt: e.target.value })} /></label>}
              <button type="button" className="tdash-btn-primary" disabled={busy || dirty || needsApproval || (pub.as === 'quiz' && !hasMcq) || (pub.as === 'assignment' && !pub.dueAt)}
                onClick={() => run(() => ai.publishDraft(d._id, { as: pub.as, courseId: pub.courseId, dueAt: pub.as === 'assignment' ? new Date(pub.dueAt).toISOString() : undefined }),
                  (r) => (r.created.as === 'quiz' ? `Published as a quiz (code ${r.created.accessCode}). Start it from My quizzes.` : 'Published as an assignment in the course.'))}>
                <Send className="w-4 h-4" /> Publish
              </button>
            </div>
          )}
        </div>
      )}
      {d.status === 'Published' && <p className="text-sm text-gray-600 mt-3">Published as {d.published?.as} on {new Date(d.published?.at).toLocaleString()}.{d.published?.as === 'quiz' ? <> See <Link className="underline" to="/quizzes">My quizzes</Link>.</> : null}</p>}
    </div>
  );
}

export default function TeacherAiPage() {
  const [options, setOptions] = useState(null);
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const [err, setErr] = useState('');
  const feats = ai.useAiFeatures();
  const loadList = useCallback(() => ai.drafts().then((r) => setList(r.items)).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { ai.assistantOptions().then(setOptions).catch((e) => setErr(friendlyError(e))); loadList(); }, [loadList]);
  const allowed = feats?.features?.includes('assistant');
  return (
    <AppShell kicker="Teacher" title="AI Assistant" subtitle="Questions, assignments, lecture outlines, lesson plans and question papers. You review everything before students see it." links={LINKS}>
      <ErrorState message={err} />
      {feats && !allowed && <p className="feham-alert mb-4">The AI teaching assistant is turned off for teachers by the university. Your earlier drafts are still listed below.</p>}
      {!options ? !err && <LoadingState /> : (
        <div className="ai-layout">
          <div className="space-y-4">
            {allowed && <GenerateForm options={options} onDone={(d) => { loadList(); setOpen(d._id); }} />}
            <div className="feham-card p-3">
              <h3 className="font-semibold text-sm mb-2 text-[#1e2f4d]">My drafts</h3>
              {!list ? <LoadingState /> : list.length === 0 ? <p className="text-sm text-gray-500">Nothing yet.</p> : (
                <ul className="space-y-1">
                  {list.map((x) => (
                    <li key={x._id}>
                      <button type="button" className={`ai-draft-row ${open === x._id ? 'is-on' : ''}`} onClick={() => setOpen(x._id)}>
                        <span className="truncate">{x.title}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${STATUS_STYLE[x.status]}`}>{x.status}</span>
                        <small>{ai.KIND_LABEL[x.kind]} · {new Date(x.updatedAt).toLocaleDateString()}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div>{open ? <DraftView id={open} options={options} onChanged={loadList} /> : <EmptyState title="Generate something, or open a draft">Drafts stay private to you until you publish them.</EmptyState>}</div>
        </div>
      )}
    </AppShell>
  );
}
