import React, { useState, useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { getAccessToken } from '../lib/api';

const AI_ENGINE_URL = import.meta.env.VITE_AI_ENGINE_URL;

export default function FloatingChatbot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([{ role: 'assistant', content: 'Hi! I\'m your EduPulse study companion. How can I help?' }]);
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

  async function sendMessage(e) {
    e.preventDefault();
    if (!input.trim() || streaming) return;

    const userMsg = input.trim();
    setInput('');
    setMessages(m => [...m, { role: 'user', content: userMsg }]);
    setStreaming(true);

    setMessages(m => [...m, { role: 'assistant', content: '' }]);

    try {
      const token = getAccessToken();
      const res = await fetch(`${AI_ENGINE_URL}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ message: userMsg, contextView, isActiveTest }),
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let done = false;

      while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;
        const chunk = decoder.decode(value);
        const lines = chunk.split('\n').filter(l => l.startsWith('data: '));
        for (const line of lines) {
          const data = line.replace('data: ', '');
          if (data === '[DONE]') break;
          try {
            const parsed = JSON.parse(data);
            if (parsed.text) {
              setMessages(m => {
                const updated = [...m];
                updated[updated.length - 1] = { role: 'assistant', content: updated[updated.length - 1].content + parsed.text };
                return updated;
              });
            }
          } catch {}
        }
      }
    } catch (err) {
      setMessages(m => {
        const updated = [...m];
        updated[updated.length - 1] = { role: 'assistant', content: 'Sorry, I encountered an error. Please try again.' };
        return updated;
      });
    } finally {
      setStreaming(false);
    }
  }

  return (
    <div className="fixed bottom-6 right-6 z-40">
      {open && (
        <div className="bg-white rounded-xl shadow-2xl border w-80 h-96 flex flex-col mb-3">
          <div className="bg-blue-600 text-white px-4 py-3 rounded-t-xl flex justify-between items-center">
            <span className="font-semibold text-sm">EduPulse Assistant</span>
            {isActiveTest && <span className="text-xs bg-red-500 px-2 py-0.5 rounded">Quiz Mode</span>}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[80%] px-3 py-2 rounded-lg text-sm ${m.role === 'user' ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-800'}`}>
                  {m.content || (streaming && i === messages.length - 1 ? '...' : '')}
                </div>
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
          <form onSubmit={sendMessage} className="border-t p-2 flex gap-2">
            <input className="flex-1 border rounded px-2 py-1 text-sm" placeholder="Ask anything..."
              value={input} onChange={e => setInput(e.target.value)} disabled={streaming} />
            <button type="submit" disabled={streaming || !input.trim()}
              className="bg-blue-600 text-white px-3 py-1 rounded text-sm hover:bg-blue-700 disabled:opacity-50">
              Send
            </button>
          </form>
        </div>
      )}
      <button onClick={() => setOpen(!open)}
        className="bg-blue-600 text-white w-14 h-14 rounded-full shadow-lg flex items-center justify-center hover:bg-blue-700 text-2xl">
        {open ? '✕' : '💬'}
      </button>
    </div>
  );
}
