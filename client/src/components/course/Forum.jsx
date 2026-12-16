/** Course discussion forum: threads and replies; the course teacher pins, locks and removes posts. */
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Lock, MessageCircle, Pin, Trash2, Unlock } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as comm from '../../lib/commStore';

function ThreadView({ id, onBack }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [body, setBody] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => comm.forumThread(id).then(setData).catch((e) => setErr(friendlyError(e))), [id]);
  useEffect(() => { load(); }, [load]);
  const me = String(user?._id);

  async function reply(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await comm.replyThread(id, body); setBody(''); load(); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }
  const act = (fn) => fn().then(load).catch((e) => setErr(friendlyError(e)));

  if (!data) return err ? <ErrorState message={err} /> : <LoadingState />;
  const { thread, posts, isOwner } = data;
  return (
    <div className="space-y-3">
      <button type="button" className="text-sm text-teal-700 inline-flex items-center gap-1" onClick={onBack}><ArrowLeft className="w-4 h-4" /> All discussions</button>
      <article className="feham-card p-4">
        <div className="flex justify-between gap-2">
          <h3 className="font-semibold text-gray-900">{thread.pinned && <Pin className="w-4 h-4 inline text-amber-600" />} {thread.title}</h3>
          <div className="flex gap-1">
            {isOwner && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => act(() => comm.moderateThread(id, { pinned: !thread.pinned }))}><Pin className="w-3.5 h-3.5" /> {thread.pinned ? 'Unpin' : 'Pin'}</button>}
            {isOwner && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => act(() => comm.moderateThread(id, { locked: !thread.locked }))}>{thread.locked ? <><Unlock className="w-3.5 h-3.5" /> Unlock</> : <><Lock className="w-3.5 h-3.5" /> Lock</>}</button>}
            {(isOwner || String(thread.authorId) === me) && <button type="button" className="tdash-btn-ghost text-xs text-red-700" onClick={() => window.confirm('Delete this discussion?') && comm.deleteThread(id).then(onBack).catch((e) => setErr(friendlyError(e)))}><Trash2 className="w-3.5 h-3.5" /></button>}
          </div>
        </div>
        <p className="text-xs text-gray-500">{thread.authorName} ({thread.authorRole}) · {comm.when(thread.createdAt)}</p>
        <p className="text-sm text-gray-700 whitespace-pre-wrap mt-2">{thread.body}</p>
      </article>
      {posts.map((p) => (
        <div key={p._id} className={`feham-card p-3 ml-4 ${p.authorRole === 'Teacher' ? 'border-l-4 border-teal-600' : ''}`}>
          <div className="flex justify-between">
            <p className="text-xs text-gray-500">{p.authorName} ({p.authorRole}) · {comm.when(p.createdAt)}</p>
            {(isOwner || String(p.authorId) === me) && <button type="button" className="text-xs text-red-700" aria-label="Delete reply" onClick={() => window.confirm('Delete this reply?') && act(() => comm.deletePost(p._id))}><Trash2 className="w-3.5 h-3.5" /></button>}
          </div>
          <p className="text-sm text-gray-700 whitespace-pre-wrap mt-1">{p.body}</p>
        </div>
      ))}
      <ErrorState message={err} />
      {thread.locked && !isOwner ? <p className="text-sm text-gray-500"><Lock className="w-4 h-4 inline" /> The teacher locked this discussion.</p> : (
        <form onSubmit={reply} className="flex gap-2">
          <textarea className="feham-field flex-1" rows={2} required maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply" aria-label="Reply" />
          <button type="submit" className="feham-btn self-end" disabled={busy}>Reply</button>
        </form>
      )}
    </div>
  );
}

export default function ForumPanel({ courseId }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ title: '', body: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => comm.forumThreads(courseId).then(setData).catch((e) => setErr(friendlyError(e))), [courseId]);
  useEffect(() => { load(); }, [load]);

  async function create(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try { const r = await comm.createThread(courseId, f); setF({ title: '', body: '' }); setAdding(false); setOpenId(r.thread._id); load(); } catch (e2) { setErr(friendlyError(e2)); } finally { setBusy(false); }
  }

  if (openId) return <ThreadView id={openId} onBack={() => { setOpenId(null); load(); }} />;
  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <p className="text-sm text-gray-600">Ask questions and discuss the course with your class.</p>
        {!adding && <button type="button" className="feham-btn text-sm" onClick={() => setAdding(true)}><MessageCircle className="w-4 h-4" /> New discussion</button>}
      </div>
      {adding && (
        <form onSubmit={create} className="feham-card p-4 space-y-2">
          <input className="feham-field" required maxLength={200} placeholder="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <textarea className="feham-field" required rows={4} maxLength={10000} placeholder="What would you like to discuss?" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          <div className="flex justify-end gap-2">
            <button type="button" className="tdash-btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" className="feham-btn" disabled={busy}>Post</button>
          </div>
        </form>
      )}
      <ErrorState message={err} onRetry={load} />
      {!data ? <LoadingState /> : data.threads.length === 0 ? <EmptyState title="No discussions yet" /> : (
        <ul className="space-y-2">
          {data.threads.map((t) => (
            <li key={t._id}>
              <button type="button" onClick={() => setOpenId(t._id)} className="feham-card p-3 w-full text-left hover:shadow">
                <p className="font-medium text-gray-800">{t.pinned && <Pin className="w-4 h-4 inline text-amber-600" />} {t.locked && <Lock className="w-3.5 h-3.5 inline text-gray-400" />} {t.title}</p>
                <p className="text-xs text-gray-500">{t.authorName} ({t.authorRole}) · {t.replyCount} {t.replyCount === 1 ? 'reply' : 'replies'} · active {comm.ago(t.lastActivityAt)}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
