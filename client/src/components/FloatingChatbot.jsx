import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  ArrowRight,
  BookOpenCheck,
  ClipboardCheck,
  Code2,
  FileText,
  HelpCircle,
  Lightbulb,
  ListChecks,
  ListOrdered,
  Maximize2,
  MessageSquare,
  MessageSquareText,
  Mic,
  Minimize2,
  Paperclip,
  Sparkles,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { friendlyError } from '../lib/api';
import { chatToken, useAiFeatures } from '../lib/aiStore';

const AI_ENGINE_URL = import.meta.env.VITE_AI_ENGINE_URL;
const HISTORY_LIMIT = 10;
const MAX_CHARS = 4000;

const BOT_FACE = '/feham-ai-bot-face.png';

const TEACHER_SUGGESTIONS = [
  { text: 'Generate a quiz on Python OOP', icon: Code2 },
  { text: 'Draft a 50-minute lesson plan', icon: FileText },
  { text: 'Analyze class performance', icon: TrendingUp },
  { text: 'Draft student feedback', icon: MessageSquareText },
];

const STUDENT_SUGGESTIONS = [
  { text: 'Explain this lecture simply', icon: Lightbulb },
  { text: 'Give me practice questions', icon: ListChecks },
  { text: 'Help me revise for a quiz', icon: BookOpenCheck },
  { text: 'Break this topic into steps', icon: ListOrdered },
];

const LESSON_TOOLS = [
  { label: 'Lesson outline', prompt: 'Draft a clear lesson outline with objectives, activities, and a short exit ticket.' },
  { label: 'Warm-up activity', prompt: 'Suggest a 5-minute warm-up activity that activates prior knowledge.' },
  { label: 'Homework set', prompt: 'Create a short homework set with 5 questions and brief answer keys.' },
  { label: 'Discussion prompts', prompt: 'Write 6 classroom discussion prompts that deepen understanding.' },
];

const GRADING_TOOLS = [
  { label: 'Rubric builder', prompt: 'Build a fair grading rubric with criteria, levels, and point weights.' },
  { label: 'Feedback draft', prompt: 'Draft constructive student feedback that is specific and encouraging.' },
  { label: 'Score summary', prompt: 'Explain how to summarize class quiz scores and spot students who need support.' },
  { label: 'Regrade note', prompt: 'Write a short note a teacher can send after a regrade decision.' },
];

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/** Shown only when the Super Admin's AI settings allow chat for this user (spec v2 Phase 13). */
export default function FloatingChatbotGate() {
  const ai = useAiFeatures();
  if (!ai?.features?.includes('chat')) return null;
  return <FloatingChatbot />;
}

function FloatingChatbot() {
  const { user } = useAuth();
  const location = useLocation();
  const isTeacher = user?.role === 'Teacher' || user?.role === 'Admin';
  const subtitle = user?.role === 'Admin' ? 'Your 24/7 Teacher & Admin Copilot' : isTeacher ? 'Your 24/7 Teacher Copilot' : 'Your 24/7 Study Companion';
  const firstName = user?.name?.split(' ')[0] || user?.name || 'there';

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState('chat');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [listening, setListening] = useState(false);
  const [attachNote, setAttachNote] = useState('');
  const [pos, setPos] = useState(null);
  const [dragging, setDragging] = useState(false);

  const messagesEndRef = useRef(null);
  const fileRef = useRef(null);
  const dragRef = useRef(null);
  const recognitionRef = useRef(null);

  const isActiveTest = /^\/quiz\/[^/]+\/take\/?$/.test(location.pathname);
  const contextView = { type: 'page', id: location.pathname };
  const suggestions = isTeacher ? TEACHER_SUGGESTIONS : STUDENT_SUGGESTIONS;

  const greeting = useMemo(() => {
    if (isTeacher) {
      return `Salaam ${firstName}! I'm your Feham teaching assistant — ready to help with quizzes, lesson plans, grading, and class insights.`;
    }
    return `Salaam ${firstName}! I'm your Feham study companion. Ask me to explain topics, practise questions, or revise for quizzes.`;
  }, [firstName, isTeacher]);

  useEffect(() => {
    setMessages([{ role: 'assistant', content: greeting, greeting: true }]);
  }, [greeting]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open, tab]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('feham:open-assistant', onOpen);
    return () => window.removeEventListener('feham:open-assistant', onOpen);
  }, []);

  // Esc closes the assistant.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!dragging) return undefined;
    function onMove(e) {
      const point = e.touches?.[0] || e;
      const w = window.innerWidth;
      const h = window.innerHeight;
      setPos({
        x: clamp(point.clientX - (dragRef.current?.offsetX || 28), 8, w - 72),
        y: clamp(point.clientY - (dragRef.current?.offsetY || 28), 8, h - 72),
      });
    }
    function onUp() {
      setDragging(false);
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
    };
  }, [dragging]);

  const fabStyle = pos
    ? { left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' }
    : { right: '1.25rem', bottom: '1.25rem' };

  function startDrag(e) {
    if (open) return;
    const point = e.touches?.[0] || e;
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      offsetX: point.clientX - rect.left,
      offsetY: point.clientY - rect.top,
      moved: false,
      startX: point.clientX,
      startY: point.clientY,
    };
    setDragging(true);
  }

  function onFabClick(e) {
    const d = dragRef.current;
    if (d && (Math.abs((e.clientX || 0) - d.startX) > 6 || Math.abs((e.clientY || 0) - d.startY) > 6)) {
      return;
    }
    setOpen((v) => !v);
  }

  function updateLast(fn) {
    setMessages((m) => {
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

  const sendText = useCallback(async (rawText) => {
    const trimmed = String(rawText || '').trim();
    if (!trimmed || streaming) return;

    const userMsg = trimmed.slice(0, MAX_CHARS);
    const history = messages
      .filter((m) => !m.greeting && !m.error && m.content)
      .slice(-HISTORY_LIMIT)
      .map((m) => ({ role: m.role, text: m.content.slice(0, MAX_CHARS) }));

    setInput('');
    setAttachNote('');
    setTab('chat');
    setMessages((m) => [...m, { role: 'user', content: userMsg }, { role: 'assistant', content: '' }]);
    setStreaming(true);

    const showError = (message) => updateLast((last) => ({
      role: 'assistant',
      content: last.content ? `${last.content}\n\n(${message})` : message,
      error: !last.content,
    }));

    try {
      const body = {
        message: userMsg,
        contextView,
        isActiveTest,
        history,
        // The ai-engine only accepts Teacher or Student here (it reads the real role from the token),
        // so admin and office roles leave the hint out.
        ...(['Teacher', 'Student'].includes(user?.role) ? { roleHint: user.role } : {}),
      };
      // A chat token from the server (it checks the AI settings); fetched again once if it has expired.
      let res = await post(body, await chatToken());
      if (res.status === 401) res = await post(body, await chatToken(true));
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const detail = typeof data.detail === 'object' && !Array.isArray(data.detail) ? data.detail : {};
        const fallback = res.status === 401
          ? 'Your session has expired. Please refresh the page.'
          : `The assistant is unavailable (HTTP ${res.status}).`;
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
        buffer = events.pop();
        for (const event of events) {
          if (!event.startsWith('data: ')) continue;
          const data = event.slice(6);
          if (data === '[DONE]') {
            finished = true;
            break;
          }
          let parsed;
          try {
            parsed = JSON.parse(data);
          } catch {
            continue;
          }
          if (parsed.error) showError(friendlyError({ code: parsed.code, message: parsed.error }));
          else if (parsed.text) updateLast((last) => ({ ...last, content: last.content + parsed.text }));
        }
      }
    } catch {
      showError('Sorry, I could not reach the assistant. Please check your connection and try again.');
    } finally {
      setStreaming(false);
    }
  }, [streaming, messages, contextView, isActiveTest, user?.role]);

  function sendMessage(e) {
    e.preventDefault();
    const text = attachNote ? `${input.trim()}\n\n${attachNote}`.trim() : input.trim();
    sendText(text);
  }

  async function onFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (/\.(txt|md|csv|json)$/.test(lower)) {
      const text = await file.text();
      const snippet = text.slice(0, 2500);
      setAttachNote(`[Attached file: ${file.name}]\n${snippet}${text.length > 2500 ? '\n…' : ''}`);
      setInput((prev) => prev || `Please review this material (${file.name}) and help me use it.`);
    } else {
      setAttachNote(`[Attached file: ${file.name} · ${(file.size / 1024).toFixed(1)} KB]`);
      setInput((prev) => prev || `I uploaded ${file.name}. Help me plan teaching / study from this material.`);
    }
  }

  function toggleMic() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setAttachNote('Voice input is not supported in this browser. Type your question instead.');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRecognition();
    recognitionRef.current = rec;
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const said = ev.results?.[0]?.[0]?.transcript || '';
      if (said) setInput((prev) => (prev ? `${prev} ${said}` : said));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  const panelWidth = expanded ? 'min(44rem, calc(100vw - 1.5rem))' : 'min(27rem, calc(100vw - 1.5rem))';
  const panelHeight = expanded ? 'min(46rem, calc(100vh - 5.5rem))' : 'min(40rem, calc(100vh - 5.5rem))';

  return (
    <div className="feham-fab-root" style={fabStyle}>
      {open && (
        <div
          className={`feham-ai-panel ${expanded ? 'is-expanded' : ''}`}
          style={{ width: panelWidth, height: panelHeight, maxHeight: 'calc(100vh - 5.5rem)' }}
          role="dialog"
          aria-label="Feham AI Assistant"
        >
          <header className="feham-ai-head">
            <div className="feham-ai-head-main">
              <div className="feham-ai-avatar">
                <img src={BOT_FACE} alt="" width={48} height={48} />
              </div>
              <div className="min-w-0">
                <p className="feham-ai-title">
                  Feham AI Assistant
                  <span className="feham-ai-online" title="Online">
                    <i /> Online
                  </span>
                </p>
                <p className="feham-ai-sub">{subtitle}</p>
              </div>
            </div>
            <div className="feham-ai-head-actions">
              <button type="button" className="feham-ai-icon-btn" aria-label="Help" title="Help" onClick={() => sendText('What can you help me with in Feham?')}>
                <HelpCircle className="w-4 h-4" />
              </button>
              <button
                type="button"
                className="feham-ai-icon-btn feham-ai-expand"
                aria-label={expanded ? 'Shrink' : 'Expand'}
                title={expanded ? 'Shrink' : 'Expand'}
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button type="button" className="feham-ai-icon-btn" aria-label="Close assistant" onClick={() => setOpen(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {isTeacher && (
            <div className="feham-ai-tabs" role="tablist" aria-label="Assistant modes">
              <button type="button" role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'is-active' : ''} onClick={() => setTab('chat')}>
                <MessageSquare className="w-4 h-4" /> Chat
              </button>
              <button type="button" role="tab" aria-selected={tab === 'lesson'} className={tab === 'lesson' ? 'is-active' : ''} onClick={() => setTab('lesson')}>
                <Wand2 className="w-4 h-4" /> Lesson Tools
              </button>
              <button type="button" role="tab" aria-selected={tab === 'grading'} className={tab === 'grading' ? 'is-active' : ''} onClick={() => setTab('grading')}>
                <ClipboardCheck className="w-4 h-4" /> Grading
              </button>
            </div>
          )}

          <div className="feham-ai-body" aria-live="polite">
            {tab === 'chat' && (
              <>
                {messages.map((m, i) => (
                  <div key={i} className={`feham-ai-row ${m.role === 'user' ? 'is-user' : 'is-bot'}`}>
                    {m.role !== 'user' && (
                      <span className="feham-ai-bubble-avatar" aria-hidden="true">
                        <img src={BOT_FACE} alt="" />
                      </span>
                    )}
                    <div className={`feham-ai-bubble ${m.error ? 'is-error' : ''}`}>
                      {m.content || (streaming && i === messages.length - 1
                        ? <span className="feham-ai-typing" aria-label="Feham is typing"><i /><i /><i /></span>
                        : '')}
                    </div>
                  </div>
                ))}

                {messages.length <= 2 && !streaming && (
                  <div className="feham-ai-suggest">
                    <p className="feham-ai-suggest-title">
                      Quick suggestions / Prompt for {isTeacher ? 'teachers' : 'students'}:
                    </p>
                    <div className="feham-ai-chips">
                      {suggestions.map(({ text, icon: Icon }) => (
                        <button key={text} type="button" onClick={() => sendText(text)} disabled={streaming}>
                          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>{text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </>
            )}

            {tab === 'lesson' && (
              <div className="feham-ai-tools">
                <p className="feham-ai-tools-lead">Lesson Tools — tap a tool to generate with Feham AI.</p>
                {LESSON_TOOLS.map((t) => (
                  <button key={t.label} type="button" className="feham-ai-tool-card" onClick={() => sendText(t.prompt)} disabled={streaming}>
                    <Wand2 className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            )}

            {tab === 'grading' && (
              <div className="feham-ai-tools">
                <p className="feham-ai-tools-lead">Grading helpers — generate rubrics, feedback, and score guidance.</p>
                {GRADING_TOOLS.map((t) => (
                  <button key={t.label} type="button" className="feham-ai-tool-card" onClick={() => sendText(t.prompt)} disabled={streaming}>
                    <ClipboardCheck className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {isActiveTest && (
            <p className="feham-ai-quiz-banner">Quiz mode on — Feham will guide you without revealing answers.</p>
          )}

          <div className="feham-ai-composer">
            <button type="button" className="feham-ai-upload" onClick={() => fileRef.current?.click()} disabled={streaming}>
              <Paperclip className="w-3.5 h-3.5" />
              {isTeacher ? 'Attach syllabus, student answers, or materials' : 'Attach notes or study materials'}
            </button>
            <input ref={fileRef} type="file" className="hidden" onChange={onFileChange} accept=".txt,.md,.csv,.json,.pdf,.doc,.docx,image/*" />
            {attachNote && <p className="feham-ai-attach-note">{attachNote.split('\n')[0]}</p>}

            <form onSubmit={sendMessage} className="feham-ai-input-row">
              <button type="button" className={`feham-ai-mic ${listening ? 'is-on' : ''}`} aria-label="Voice input" onClick={toggleMic} disabled={streaming}>
                <Mic className="w-4 h-4" />
              </button>
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={isTeacher ? 'Ask Feham to plan, quiz, or grade…' : 'Ask Feham anything…'}
                maxLength={MAX_CHARS}
                disabled={streaming}
                aria-label="Message"
              />
              <button
                type="button"
                className="feham-ai-wand"
                aria-label="Improve prompt"
                title="Improve prompt"
                disabled={streaming || !input.trim()}
                onClick={() => setInput((v) => (v ? `Improve and expand this teaching request clearly: ${v}` : v))}
              >
                <Sparkles className="w-4 h-4" />
              </button>
              <button type="submit" className="feham-ai-send" disabled={streaming || (!input.trim() && !attachNote)} aria-label="Send">
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {!open && (
        <button
          type="button"
          className={`feham-fab ${dragging ? 'is-dragging' : ''}`}
          aria-label="Ask Feham AI"
          onPointerDown={startDrag}
          onClick={onFabClick}
        >
          <span className="feham-fab-label">
            Ask Feham AI <span aria-hidden="true">✨</span>
          </span>
          <span className="feham-fab-orb" aria-hidden="true">
            <img src={BOT_FACE} alt="" className="feham-fab-robot" />
          </span>
        </button>
      )}
    </div>
  );
}
