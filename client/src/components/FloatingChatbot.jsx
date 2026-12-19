import React, { useState, useRef, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { friendlyError, getAccessToken, silentRefresh } from '../lib/api';

const AI_ENGINE_URL = import.meta.env.VITE_AI_ENGINE_URL;
const HISTORY_LIMIT = 10; // the AI engine accepts at most 10 earlier messages
const MAX_CHARS = 4000;

export default function FloatingChatbot() {
  const [open, setOpen] = useState(false);
  // greeting: shown only, never sent as history. error: a failed reply, also not sent as history.
  const [messages, setMessages] = useState([{ role: 'assistant', content: 'Hi! I\'m your EduPulse study companion. How can I help?', greeting: true }]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const location = useLocation();
  const messagesEndRef = useRef(null);

  // Only the quiz-taking page counts as an active test (not manage, results or the live monitor).
  const isActiveTest = /^\/quiz\/[^/]+\/take\/?$/.test(location.pathname);
  const contextView = { type: 'page', id: location.pathname };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  function updateLast(fn) {
    setMessages(m => {
      const updated = [...m];
      updated[updated.length - 1] = fn(updated[updated.length - 1]);
      return updated;
    });
  }

  async function post(body, token) {
    return fetch(`${AI_ENGINE_URL}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  }

  async function sendMessage(e) {
    e.preventDefault();
    if (!input.trim() || streaming) return;

    const userMsg = input.trim().slice(0, MAX_CHARS);
    const history = messages
      .filter(m => !m.greeting && !m.error && m.content)
      .slice(-HISTORY_LIMIT)
      .map(m => ({ role: m.role, text: m.content.slice(0, MAX_CHARS) }));
    setInput('');
    setMessages(m => [...m, { role: 'user', content: userMsg }, { role: 'assistant', content: '' }]);
    setStreaming(true);

    const showError = (message) => updateLast(last => ({
      role: 'assistant',
      content: last.content ? `${last.content}\n\n(${message})` : message,
      error: !last.content,
    }));

    try {
      const body = { message: userMsg, contextView, isActiveTest, history };
      let res = await post(body, getAccessToken());
      if (res.status === 401) {
        const token = await silentRefresh(); // access tokens last 15 minutes
        if (token) res = await post(body, token);
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const detail = typeof data.detail === 'object' && !Array.isArray(data.detail) ? data.detail : {};
        const fallback = res.status === 401 ? 'Your session has expired. Please refresh the page.' : `The assistant is unavailable (HTTP ${res.status}).`;
        showError(friendlyError({ code: detail.code, message: detail.error || fallback }));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop(); // keep a partial event for the next read
        for (const event of events) {
          if (!event.startsWith('data: ')) continue;
          const data = event.slice(6);
          if (data === '[DONE]') { finished = true; break; }
          let parsed;
          try { parsed = JSON.parse(data); } catch { continue; }
          if (parsed.error) showError(friendlyError({ code: parsed.code, message: parsed.error }));
          else if (parsed.warning) updateLast(last => ({ ...last, warning: parsed.warning }));
          else if (parsed.text) updateLast(last => ({ ...last, content: last.content + parsed.text }));
        }
      }
    } catch {
      showError('Sorry, I could not reach the assistant. Please check your connection and try again.');
    } finally {
      setStreaming(false);
    }
  }

  return (
    <div className="fixed bottom-6 right-6 z-40">
      {open && (
        <div className="bg-white rounded-xl shadow-2xl border w-80 h-96 flex flex-col mb-3">
          <div className="bg-blue-600 text-white px-4 py-3 rounded-t-xl flex justify-between items-center gap-2">
            <span className="font-semibold text-sm">EduPulse Assistant</span>
            <div className="flex items-center gap-2">
              <Link to="/integrations" className="text-xs underline hover:no-underline">Apps</Link>
              {isActiveTest && <span className="text-xs bg-red-500 px-2 py-0.5 rounded">Quiz Mode</span>}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] px-3 py-2 rounded-lg text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-blue-600 text-white' : m.error ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-800'}`}>
                  {m.content || (streaming && i === messages.length - 1 ? '...' : '')}
                  {m.warning && <p className="mt-2 border-t border-amber-200 pt-2 text-xs text-amber-800">{m.warning}</p>}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
          <form onSubmit={sendMessage} className="border-t p-2 flex gap-2">
            <input className="flex-1 border rounded px-2 py-1 text-sm" placeholder="Ask a question..." maxLength={MAX_CHARS}
              value={input} onChange={e => setInput(e.target.value)} disabled={streaming} />
            <button type="submit" disabled={streaming || !input.trim()}
              className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700 disabled:opacity-50">
              Send
            </button>
          </form>
        </div>
      )}
      <button onClick={() => setOpen(!open)} aria-label={open ? 'Close assistant' : 'Open assistant'}
        className="bg-blue-600 text-white w-14 h-14 rounded-full shadow-lg flex items-center justify-center hover:bg-blue-700 text-2xl">
        {open ? '✕' : '💬'}
      </button>
    </div>
  );
}
