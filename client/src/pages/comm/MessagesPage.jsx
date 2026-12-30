/**
 * Messages for every role: direct threads (student ↔ teacher, teacher ↔ teacher, staff ↔ anyone) and office
 * inbox threads. Sub Admins also get their office inbox tab. Who may message whom is enforced by the server.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, Lock, PenSquare, Send, Unlock } from 'lucide-react';
import RoleLayout from '../../components/comm/RoleLayout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import { getSocket } from '../../lib/socket';
import * as comm from '../../lib/commStore';
import UserAvatar from '../../components/UserAvatar';

function useSocketEvent(event, handler) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    let socket = null;
    const fn = (p) => ref.current(p);
    const attach = () => {
      const s = getSocket();
      if (!s || s === socket) return;
      socket?.off(event, fn);
      socket = s;
      socket.on(event, fn);
    };
    attach();
    const t = setInterval(attach, 2000);
    return () => { clearInterval(t); socket?.off(event, fn); };
  }, [event]);
}

function Composer({ onClose, onSent, isStaff }) {
  const [data, setData] = useState(null);
  const [mode, setMode] = useState('person');
  const [to, setTo] = useState('');
  const [office, setOffice] = useState('Student Affairs');
  const [q, setQ] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => comm.contacts(isStaff ? q : undefined).then(setData).catch((e) => setErr(friendlyError(e))), isStaff ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, isStaff]);

  async function send(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try {
      const r = await comm.startConversation(mode === 'office' ? { office, subject, body } : { toUserId: to, subject, body });
      onSent(r.conversation);
    } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="New message">
      <form onSubmit={send} className="bg-white rounded-xl shadow-xl w-full max-w-lg p-5 space-y-3">
        <h2 className="font-display font-bold text-lg text-[#1e2f4d]">New message</h2>
        <div className="feham-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'person'} className="feham-tab" onClick={() => setMode('person')}>To a person</button>
          <button type="button" role="tab" aria-selected={mode === 'office'} className="feham-tab" onClick={() => setMode('office')}>To an office</button>
        </div>
        {mode === 'person' ? (
          <div className="space-y-2">
            {isStaff && <input className="feham-field" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} />}
            <select className="feham-field" required value={to} onChange={(e) => setTo(e.target.value)} aria-label="Recipient">
              <option value="">{data ? (data.contacts.length ? 'Choose a person' : 'No one available') : 'Loading…'}</option>
              {(data?.contacts || []).map((c) => <option key={c._id} value={c._id}>{c.name} · {c.role}{c.email ? ` · ${c.email}` : ''}</option>)}
            </select>
            {!isStaff && <p className="text-xs text-gray-500">Students can write to the teachers of their classes; teachers to their students and other teachers.</p>}
          </div>
        ) : (
          <select className="feham-field" value={office} onChange={(e) => setOffice(e.target.value)} aria-label="Office">
            {comm.OFFICES.map((o) => <option key={o}>{o}</option>)}
          </select>
        )}
        <input className="feham-field" required maxLength={200} placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <textarea className="feham-field" required maxLength={5000} rows={5} placeholder="Write your message" value={body} onChange={(e) => setBody(e.target.value)} />
        <ErrorState message={err} />
        <div className="flex justify-end gap-2">
          <button type="button" className="tdash-btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="feham-btn" disabled={saving}><Send className="w-4 h-4" /> {saving ? 'Sending…' : 'Send'}</button>
        </div>
      </form>
    </div>
  );
}

function Thread({ id, onChanged }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [body, setBody] = useState('');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  const end = useRef(null);
  const load = useCallback(() => comm.conversation(id).then((d) => { setData(d); onChanged?.(); }).catch((e) => setErr(friendlyError(e))), [id, onChanged]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [data]);
  useSocketEvent('message', (p) => { if (String(p.conversationId) === String(id)) load(); });

  async function send(e) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true); setErr('');
    try { await comm.replyConversation(id, body); setBody(''); load(); } catch (e2) { setErr(friendlyError(e2)); } finally { setSending(false); }
  }
  async function toggle() {
    try { await comm.setConversationStatus(id, data.conversation.status === 'Closed' ? 'Open' : 'Closed'); load(); } catch (e2) { setErr(friendlyError(e2)); }
  }

  if (!data) return err ? <ErrorState message={err} /> : <LoadingState />;
  const c = data.conversation;
  const others = c.participants.filter((p) => String(p._id) !== String(user?.id || user?._id));
  return (
    <div className="flex flex-col h-full min-h-[28rem]">
      <div className="border-b pb-3 mb-3 flex justify-between gap-3">
        <div>
          <p className="font-semibold text-gray-800">{c.subject}</p>
          <p className="text-xs text-gray-500">
            {c.kind === 'office' ? `${c.office} office${c.side === 'office' ? ` · from ${c.participants.map((p) => p.name).join(', ')}` : ''}` : others.map((p) => `${p.name} (${p.role})`).join(', ')}
            {c.status === 'Closed' && ' · closed'}
          </p>
        </div>
        <button type="button" className="tdash-btn-ghost text-xs" onClick={toggle}>{c.status === 'Closed' ? <><Unlock className="w-3.5 h-3.5" /> Reopen</> : <><Lock className="w-3.5 h-3.5" /> Close</>}</button>
      </div>
      <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[26rem]">
        {data.messages.map((m) => {
          const mine = String(m.senderId) === String(user?.id || user?._id);
          return (
            <div key={m._id} className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
              {!mine && <UserAvatar id={m.senderId} name={m.senderName} />}
              <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${mine ? 'bg-[#1e2f4d] text-white' : 'bg-gray-100 text-gray-800'}`}>
                <p className={`text-[11px] mb-0.5 ${mine ? 'text-white/70' : 'text-gray-500'}`}>{m.asOffice ? `${m.senderName} · ${m.asOffice} office` : m.senderName} · {comm.when(m.createdAt)}</p>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      <ErrorState message={err} />
      {c.status !== 'Closed' && (
        <form onSubmit={send} className="flex gap-2 mt-3">
          <textarea className="feham-field flex-1" rows={2} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={c.side === 'office' ? `Reply as the ${c.office} office` : 'Write a reply'} aria-label="Reply" />
          <button type="submit" className="feham-btn self-end" disabled={sending || !body.trim()}><Send className="w-4 h-4" /></button>
        </form>
      )}
    </div>
  );
}

export default function MessagesPage() {
  const { user, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const box = params.get('box') === 'office' ? 'office' : 'mine';
  const openId = params.get('c');
  const [data, setData] = useState(null);
  const [offices, setOffices] = useState([]);
  const [err, setErr] = useState('');
  const [composing, setComposing] = useState(false);
  const isStaff = user?.role === 'Admin' && (user?.adminType === 'SuperAdmin' || can('messaging.use'));

  const load = useCallback(() => comm.conversations({ box }).then((d) => { setData(d); setOffices(d.myOffices || []); setErr(''); }).catch((e) => setErr(friendlyError(e))), [box]);
  useEffect(() => { setData(null); load(); }, [load]);
  useEffect(() => { if (box === 'mine') comm.contacts().then((d) => setOffices(d.myOffices || [])).catch(() => {}); }, [box]);
  useSocketEvent('message', () => load());

  const select = (id) => setParams((p) => { const n = new URLSearchParams(p); n.set('c', id); return n; });
  const setBox = (b) => setParams((p) => { const n = new URLSearchParams(p); n.delete('c'); if (b === 'office') n.set('box', 'office'); else n.delete('box'); return n; });

  return (
    <RoleLayout
      title="Messages"
      subtitle="Talk to your teachers, students and university offices."
      actions={<button type="button" className="feham-btn" onClick={() => setComposing(true)}><PenSquare className="w-4 h-4" /> New message</button>}
    >
      {offices.length > 0 && (
        <div className="feham-tabs mb-4" role="tablist">
          <button type="button" role="tab" aria-selected={box === 'mine'} className="feham-tab" onClick={() => setBox('mine')}>My messages</button>
          <button type="button" role="tab" aria-selected={box === 'office'} className="feham-tab" onClick={() => setBox('office')}><Building2 className="w-4 h-4 inline" /> Office inbox ({offices.length === 1 ? offices[0] : 'all offices'})</button>
        </div>
      )}
      <ErrorState message={err} onRetry={load} />
      <div className="grid md:grid-cols-[18rem_1fr] gap-4">
        <div className="tdash-card p-0 overflow-hidden">
          {!data ? <LoadingState /> : data.conversations.length === 0 ? (
            <div className="p-4"><EmptyState title={box === 'office' ? 'The inbox is empty' : 'No messages yet'} /></div>
          ) : (
            <ul className="divide-y max-h-[32rem] overflow-y-auto">
              {data.conversations.map((c) => (
                <li key={c._id}>
                  <button type="button" onClick={() => select(c._id)} className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${openId === c._id ? 'bg-teal-50' : ''}`}>
                    <div className="flex justify-between gap-2">
                      <p className={`text-sm truncate ${c.unread ? 'font-bold text-gray-900' : 'text-gray-700'}`}>{c.subject}</p>
                      {c.unread && <span className="w-2 h-2 rounded-full bg-teal-600 shrink-0 mt-1.5" aria-label="unread" />}
                    </div>
                    <p className="text-xs text-gray-500 truncate">
                      {c.kind === 'office' ? (box === 'office' ? c.participants.map((p) => p.name).join(', ') : `${c.office} office`) : c.participants.filter((p) => String(p._id) !== String(user?.id || user?._id)).map((p) => p.name).join(', ')}
                      {' · '}{comm.ago(c.lastMessageAt)}
                    </p>
                    <p className="text-xs text-gray-400 truncate">{c.lastMessage}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={`tdash-card ${openId ? '' : 'hidden lg:block'}`}>
          {openId ? <Thread id={openId} onChanged={load} /> : <EmptyState title="Choose a conversation">Pick one on the left, or start a new message.</EmptyState>}
        </div>
      </div>
      {composing && <Composer isStaff={isStaff} onClose={() => setComposing(false)} onSent={(c) => { setComposing(false); setBox('mine'); setTimeout(() => select(c._id), 0); load(); }} />}
    </RoleLayout>
  );
}
