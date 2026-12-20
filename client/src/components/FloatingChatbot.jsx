import { useEffect, useRef, useState } from 'react';
import { apiFetch, apiJSON, friendlyError } from '../lib/api';
import {
  Bot,
  Check,
  ChevronDown,
  FileText,
  History,
  Image,
  Loader2,
  Paperclip,
  Plus,
  Send,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';

const ACCEPTED_EXTENSIONS = new Set([
  'pdf', 'txt', 'md', 'csv', 'json', 'docx', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'gif',
]);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 5;
const AI_PROVIDERS = [
  { id: 'gemini', label: 'Google Gemini', keyLabel: 'Gemini API key', modelPlaceholder: 'e.g. gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', keyLabel: 'OpenAI API key', modelPlaceholder: 'e.g. gpt-4o-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', keyLabel: 'Anthropic API key', modelPlaceholder: 'e.g. claude-3-5-haiku-latest' },
  { id: 'openrouter', label: 'OpenRouter', keyLabel: 'OpenRouter API key', modelPlaceholder: 'e.g. openai/gpt-4o-mini' },
  { id: 'custom', label: 'Custom OpenAI-compatible', keyLabel: 'Provider API key', modelPlaceholder: 'Enter the model ID required by your endpoint' },
];

const SLASH_ACTIONS = [
  { command: '/web', label: 'Web search', description: 'Toggle live web search for this message' },
  { command: '/tools', label: 'Connected app tools', description: 'Toggle connected-app tools for this message' },
  { command: '/memory', label: 'Manage memories', description: 'View or delete saved memories' },
];

function isActiveQuiz() {
  return Boolean(document.querySelector('[data-active-quiz="true"]'));
}

function fileExtension(file) {
  return file.name.split('.').pop()?.toLowerCase() || '';
}

function getSources(sources) {
  if (!Array.isArray(sources)) return [];
  return sources.filter((source) => source?.url && source?.title);
}

function displayThreadMessages(thread) {
  return (thread.messages || []).map((message) => ({
    role: message.role,
    content: message.text,
    thinking: message.thinking || '',
    thinkingStatus: message.thinkingStatus || '',
    provider: message.provider || '',
    attachmentNames: message.attachmentNames || [],
    sources: message.sources || [],
    warnings: message.warnings || [],
    quizzes: message.quizCreated ? [message.quizCreated] : [],
  }));
}

export default function FloatingChatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [expandedThinkingIndex, setExpandedThinkingIndex] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [threadTitle, setThreadTitle] = useState('');
  const [threads, setThreads] = useState([]);
  const [isLoadingThreads, setIsLoadingThreads] = useState(false);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isNewChatSelected, setIsNewChatSelected] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isQuizMode, setIsQuizMode] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [appTools, setAppTools] = useState(false);
  const [panel, setPanel] = useState(null);
  const [profile, setProfile] = useState(null);
  const [options, setOptions] = useState({ geminiModels: [], openRouterModels: [] });
  const [modelDraft, setModelDraft] = useState('');
  const [keyDraft, setKeyDraft] = useState('');
  const [baseUrlDraft, setBaseUrlDraft] = useState('');
  const [memories, setMemories] = useState([]);
  const [isLoadingPanel, setIsLoadingPanel] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);

  const slashMenuOpen = input.startsWith('/') && !isStreaming;
  const filteredActions = SLASH_ACTIONS.filter((action) =>
    `${action.command} ${action.label}`.toLowerCase().includes(input.slice(1).toLowerCase()),
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    const checkQuizMode = () => setIsQuizMode(isActiveQuiz());
    checkQuizMode();
    const observer = new MutationObserver(checkQuizMode);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isQuizMode) return;
    setAttachments([]);
    setWebSearch(false);
    setAppTools(false);
  }, [isQuizMode]);

  useEffect(() => {
    if (!isOpen) return;
    setIsLoadingThread(false);
    let cancelled = false;
    (async () => {
      const [profileResult, optionsResult, threadsResult] = await Promise.allSettled([
        apiJSON('/ai/profile'),
        apiJSON('/ai/chat/options'),
        apiJSON('/ai/threads'),
      ]);
      if (cancelled) return;
      if (profileResult.status === 'fulfilled') {
        setProfile(profileResult.value);
        setModelDraft(profileResult.value.model || '');
        setBaseUrlDraft(profileResult.value.customBaseUrl || '');
      } else {
        setError(friendlyError(profileResult.reason));
      }
      if (optionsResult.status === 'fulfilled') {
        setOptions({
          geminiModels: optionsResult.value.geminiModels || [],
          openRouterModels: optionsResult.value.openRouterModels || [],
        });
      } else {
        setError(friendlyError(optionsResult.reason));
      }
      if (threadsResult.status === 'fulfilled') {
        const savedThreads = threadsResult.value.threads || [];
        setThreads(savedThreads);
        if (!isNewChatSelected && !threadId && messages.length === 0 && savedThreads[0]) {
          setIsLoadingThread(true);
          try {
            const result = await apiJSON(`/ai/threads/${encodeURIComponent(savedThreads[0]._id)}`);
            if (cancelled) return;
            setThreadId(result.thread._id);
            setThreadTitle(result.thread.title);
            setMessages(displayThreadMessages(result.thread));
            setExpandedThinkingIndex(null);
          } catch (requestError) {
            if (!cancelled) setError(friendlyError(requestError));
          } finally {
            if (!cancelled) setIsLoadingThread(false);
          }
        }
      } else {
        setError(friendlyError(threadsResult.reason));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const appendToLastAssistant = (update) => {
    setMessages((current) => {
      const lastIndex = current.length - 1;
      if (lastIndex < 0 || current[lastIndex].role !== 'assistant') return current;
      const next = [...current];
      next[lastIndex] = { ...next[lastIndex], ...update(next[lastIndex]) };
      return next;
    });
  };

  const loadThreads = async () => {
    setIsLoadingThreads(true);
    setError('');
    try {
      const result = await apiJSON('/ai/threads');
      setThreads(result.threads || []);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsLoadingThreads(false);
    }
  };

  const openThread = async (id) => {
    setIsLoadingThread(true);
    setError('');
    try {
      const result = await apiJSON(`/ai/threads/${encodeURIComponent(id)}`);
      setThreadId(result.thread._id);
      setThreadTitle(result.thread.title);
      setMessages(displayThreadMessages(result.thread));
      setExpandedThinkingIndex(null);
      setIsNewChatSelected(false);
      setPanel(null);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsLoadingThread(false);
    }
  };

  const startNewChat = () => {
    setThreadId(null);
    setThreadTitle('');
    setMessages([]);
    setExpandedThinkingIndex(null);
    setAttachments([]);
    setInput('');
    setError('');
    setPanel(null);
    setIsNewChatSelected(true);
  };

  const addFiles = (selectedFiles) => {
    setError('');
    const currentSize = attachments.reduce((total, file) => total + file.size, 0);
    let totalSize = currentSize;
    const next = [...attachments];
    for (const file of selectedFiles) {
      if (!ACCEPTED_EXTENSIONS.has(fileExtension(file))) {
        setError(`${file.name}: this file type is not supported.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        setError(`${file.name}: each file must be 10 MB or smaller.`);
        continue;
      }
      if (next.length >= MAX_FILES) {
        setError('You can attach up to 5 files per message.');
        break;
      }
      if (totalSize + file.size > MAX_TOTAL_SIZE) {
        setError('Attachments must total 20 MB or less.');
        break;
      }
      next.push(file);
      totalSize += file.size;
    }
    setAttachments(next);
  };

  const removeAttachment = (index) => {
    setAttachments((current) => current.filter((_, currentIndex) => currentIndex !== index));
  };

  const runSlashAction = (command) => {
    setError('');
    if (command === '/web') setWebSearch((enabled) => !enabled);
    if (command === '/tools') setAppTools((enabled) => !enabled);
    if (command === '/memory') {
      setPanel('memories');
      void loadMemories();
    }
    setInput('');
    inputRef.current?.focus();
  };

  const sendMessage = async (event) => {
    event.preventDefault();
    const prompt = input.trim();
    if ((!prompt && attachments.length === 0) || isStreaming || prompt.startsWith('/')) return;

    const sentAttachments = [...attachments];
    const messageText = prompt || 'Please summarize and explain the attached file(s).';
    const userMessage = {
      role: 'user',
      content: messageText,
      attachmentNames: sentAttachments.map((file) => file.name),
    };
    const history = [...messages, userMessage];
    const replyProvider = profile?.provider || 'gemini';
    setMessages([...history, {
      role: 'assistant',
      content: '',
      thinking: '',
      activity: '',
      provider: replyProvider,
      sources: [],
    }]);
    setExpandedThinkingIndex(history.length);
    setInput('');
    setAttachments([]);
    setError('');
    setIsStreaming(true);

    let activeThreadId = threadId;
    let userMessageSaved = false;
    let assistantText = '';
    let assistantThinking = '';
    let assistantSources = [];
    let assistantWarnings = [];
    let assistantQuiz = null;
    let responseStreamStarted = false;
    try {
      if (activeThreadId) {
        await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'user',
            text: messageText,
            attachmentNames: userMessage.attachmentNames,
          }),
        });
      } else {
        const result = await apiJSON('/ai/threads', {
          method: 'POST',
          body: JSON.stringify({
            message: messageText,
            attachmentNames: userMessage.attachmentNames,
          }),
        });
        activeThreadId = result.thread._id;
        setThreadId(activeThreadId);
        setThreadTitle(result.thread.title);
        setIsNewChatSelected(false);
      }
      userMessageSaved = true;
      void loadThreads();

      const payload = {
        message: messageText,
        contextView: {
          type: document.querySelector('[data-ai-context-type]')?.getAttribute('data-ai-context-type') || 'general',
          id: document.querySelector('[data-ai-context-id]')?.getAttribute('data-ai-context-id') || window.location.pathname,
        },
        isActiveTest: isQuizMode,
        history: history.slice(-10)
          .filter(({ content }) => content?.trim())
          .map(({ role, content }) => ({ role, text: content })),
        provider: replyProvider,
        model: profile?.model || 'default',
        effort: profile?.effort || 'medium',
        webSearch: webSearch && !isQuizMode,
        useTools: appTools && !isQuizMode,
      };
      let body;
      if (sentAttachments.length) {
        body = new FormData();
        body.append('payload', JSON.stringify(payload));
        sentAttachments.forEach((file) => body.append('attachments', file));
      } else {
        body = JSON.stringify(payload);
      }

      const response = await apiFetch('/ai/chat', { method: 'POST', body });
      if (!response.ok) {
        const responseBody = await response.json().catch(() => ({}));
        const requestError = new Error(responseBody.error || responseBody.message || responseBody.detail || `Chat failed (${response.status})`);
        requestError.code = responseBody.code || responseBody.detail?.code;
        throw requestError;
      }

      responseStreamStarted = true;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const eventText of events) {
          const dataLine = eventText.split('\n').find((line) => line.startsWith('data:'));
          if (!dataLine) continue;
          const data = dataLine.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          let chunk;
          try {
            chunk = JSON.parse(data);
          } catch {
            continue;
          }
          if (chunk.error) {
            const streamError = new Error(chunk.error);
            streamError.code = chunk.code;
            throw streamError;
          }
          if (Object.prototype.hasOwnProperty.call(chunk, 'status')) {
            appendToLastAssistant(() => ({ activity: chunk.status || '' }));
          }
          if (chunk.text) {
            assistantText += chunk.text;
            setExpandedThinkingIndex(null);
            appendToLastAssistant((current) => ({ content: current.content + chunk.text, activity: '' }));
          }
          if (chunk.thinking) {
            assistantThinking += chunk.thinking;
            appendToLastAssistant((current) => ({
              thinking: (current.thinking || '') + chunk.thinking,
              thinkingStatus: 'available',
            }));
          }
          if (chunk.warning) {
            assistantWarnings.push(chunk.warning);
            appendToLastAssistant((current) => ({
              warnings: [...(current.warnings || []), chunk.warning],
            }));
          }
          if (chunk.sources) {
            assistantSources = getSources(chunk.sources);
            appendToLastAssistant(() => ({ sources: assistantSources }));
          }
          if (chunk.quizCreated) {
            assistantQuiz = chunk.quizCreated;
            appendToLastAssistant((current) => ({
              quizzes: [...(current.quizzes || []), chunk.quizCreated],
            }));
          }
        }
      }
      if (assistantText.trim()) {
        try {
          await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              text: assistantText,
              provider: replyProvider,
              thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
              ...(assistantThinking.trim() ? { thinking: assistantThinking } : {}),
              sources: assistantSources,
              warnings: assistantWarnings,
              ...(assistantQuiz ? { quizCreated: assistantQuiz } : {}),
            }),
          });
          void loadThreads();
        } catch (saveError) {
          setError(`The answer is shown, but it could not be saved to chat history. ${friendlyError(saveError)}`);
        }
      }
    } catch (requestError) {
      const failureText = assistantText
        ? `${assistantText}\n\n${friendlyError(requestError)}`
        : `Sorry, I couldn't complete that request. ${friendlyError(requestError)}`;
      appendToLastAssistant(() => ({ content: failureText }));
      if (userMessageSaved && activeThreadId) {
        try {
          await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              text: failureText,
              provider: replyProvider,
              thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
              ...(assistantThinking.trim() ? { thinking: assistantThinking } : {}),
            }),
          });
          void loadThreads();
        } catch (saveError) {
          setError(`The reply failed and could not be saved to chat history. ${friendlyError(saveError)}`);
        }
      }
    } finally {
      if (responseStreamStarted) {
        appendToLastAssistant(() => ({
          thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
        }));
      }
      setIsStreaming(false);
    }
  };

  const updateProfile = async (changes) => {
    setIsSaving(true);
    setError('');
    try {
      const updatedProfile = await apiJSON('/ai/profile', {
        method: 'PATCH',
        body: JSON.stringify(changes),
      });
      setProfile(updatedProfile);
      setModelDraft(updatedProfile.model || '');
      setBaseUrlDraft(updatedProfile.customBaseUrl || '');
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsSaving(false);
    }
  };

  const loadMemories = async () => {
    setIsLoadingPanel(true);
    setError('');
    try {
      const result = await apiJSON('/ai/memories');
      setMemories(result.memories || []);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsLoadingPanel(false);
    }
  };

  const deleteMemory = async (memoryId) => {
    setError('');
    try {
      await apiJSON(`/ai/memories/${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
      setMemories((current) => current.filter((memory) => memory.id !== memoryId));
    } catch (requestError) {
      setError(friendlyError(requestError));
    }
  };

  const deleteAllMemories = async () => {
    if (!window.confirm('Delete all memories saved for your account?')) return;
    setError('');
    try {
      await apiJSON('/ai/memories', { method: 'DELETE' });
      setMemories([]);
    } catch (requestError) {
      setError(friendlyError(requestError));
    }
  };

  const saveProviderKey = async (event) => {
    event.preventDefault();
    if (!keyDraft.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      const updatedProfile = await apiJSON(`/ai/profile/keys/${profile.provider}`, {
        method: 'PUT',
        body: JSON.stringify({ apiKey: keyDraft.trim() }),
      });
      setProfile(updatedProfile);
      setKeyDraft('');
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsSaving(false);
    }
  };

  const removeProviderKey = async () => {
    setIsSaving(true);
    setError('');
    try {
      const updatedProfile = await apiJSON(`/ai/profile/keys/${profile.provider}`, { method: 'DELETE' });
      setProfile(updatedProfile);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsSaving(false);
    }
  };

  const openMemories = () => {
    setPanel('memories');
    void loadMemories();
  };

  return (
    <>
      <button
        onClick={() => setIsOpen((open) => !open)}
        className="fixed bottom-6 right-6 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg transition hover:bg-indigo-700"
        aria-label={isOpen ? 'Close AI assistant' : 'Open AI assistant'}
      >
        {isOpen ? <X size={24} /> : <Bot size={24} />}
      </button>

      {isOpen && (
        <section className="fixed bottom-24 right-6 z-50 flex h-[min(680px,calc(100vh-8rem))] w-[min(440px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex items-center justify-between bg-indigo-600 px-4 py-3 text-white">
            <div>
              <h2 className="max-w-40 truncate font-semibold">{threadTitle || 'AI Assistant'}</h2>
              <p className="text-xs text-indigo-100">
                {AI_PROVIDERS.find(({ id }) => id === profile?.provider)?.label || 'Choose a provider'}
                {profile?.model && profile.model !== 'default' ? ` · ${profile.model}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  const opening = panel !== 'threads';
                  setPanel(opening ? 'threads' : null);
                  if (opening) void loadThreads();
                }}
                className="rounded-lg p-2 hover:bg-indigo-500"
                aria-label="Chat history"
                title="Chat history"
              >
                <History size={18} />
              </button>
              <button
                onClick={startNewChat}
                disabled={isStreaming || isLoadingThread}
                className="rounded-lg p-2 hover:bg-indigo-500 disabled:opacity-50"
                aria-label="New chat"
                title="New chat"
              >
                <Plus size={18} />
              </button>
              <button
                onClick={openMemories}
                className="rounded-lg p-2 hover:bg-indigo-500"
                aria-label="Manage saved memories"
                title="Manage memories"
              >
                <FileText size={18} />
              </button>
              <button
                onClick={() => setPanel((current) => current === 'settings' ? null : 'settings')}
                className="rounded-lg p-2 hover:bg-indigo-500"
                aria-label="AI settings"
                title="AI settings"
              >
                <Settings2 size={18} />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="rounded-lg p-2 hover:bg-indigo-500"
                aria-label="Close chat"
              >
                <X size={18} />
              </button>
            </div>
          </header>

          {panel && (
            <div className="max-h-[55%] overflow-y-auto border-b border-slate-200 bg-slate-50 p-4">
              {panel === 'settings' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-slate-900">Chat settings</h3>
                    <button onClick={() => setPanel(null)} aria-label="Close settings">
                      <X size={18} />
                    </button>
                  </div>
                  <label className="block text-sm font-medium text-slate-700">
                    AI provider
                    <select
                      value={profile?.provider || 'gemini'}
                      onChange={(event) => {
                        setKeyDraft('');
                        void updateProfile({ provider: event.target.value });
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2"
                      disabled={isSaving}
                    >
                      {AI_PROVIDERS.map(({ id, label }) => (
                        <option key={id} value={id}>
                          {label}{profile?.configuredProviders?.includes(id) ? ' · key saved' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Model
                    <input
                      list="provider-models"
                      value={modelDraft}
                      onChange={(event) => setModelDraft(event.target.value)}
                      placeholder={AI_PROVIDERS.find(({ id }) => id === profile?.provider)?.modelPlaceholder || 'Model ID'}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2"
                    />
                    <datalist id="provider-models">
                      {(profile?.provider === 'gemini'
                        ? options.geminiModels
                        : profile?.provider === 'openrouter'
                          ? options.openRouterModels
                          : []).map((model) => <option key={model} value={model} />)}
                    </datalist>
                  </label>
                  {profile?.provider === 'custom' && (
                    <label className="block text-sm font-medium text-slate-700">
                      OpenAI-compatible API base URL
                      <input
                        type="url"
                        value={baseUrlDraft}
                        onChange={(event) => setBaseUrlDraft(event.target.value)}
                        placeholder="https://api.example.com/v1"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2"
                      />
                    </label>
                  )}
                  <label className="block text-sm font-medium text-slate-700">
                    Reasoning effort (where supported)
                    <select
                      value={profile?.effort || 'medium'}
                      onChange={(event) => void updateProfile({ effort: event.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2"
                      disabled={isSaving}
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                    </select>
                  </label>
                  <button
                    onClick={() => void updateProfile({
                      model: modelDraft.trim(),
                      ...(profile?.provider === 'custom' ? { customBaseUrl: baseUrlDraft.trim() } : {}),
                    })}
                    disabled={isSaving || !modelDraft.trim() || (profile?.provider === 'custom' && !baseUrlDraft.trim())}
                    className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {isSaving ? 'Saving…' : 'Save provider settings'}
                  </button>

                  {profile?.provider && (
                    <form onSubmit={saveProviderKey} className="space-y-2 border-t border-slate-200 pt-4">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-slate-800">
                          {AI_PROVIDERS.find(({ id }) => id === profile.provider)?.keyLabel || 'Provider API key'}
                        </h4>
                        {profile.configuredProviders?.includes(profile.provider) && (
                          <span className="flex items-center gap-1 text-xs text-emerald-700">
                            <Check size={14} /> Saved
                          </span>
                        )}
                      </div>
                      <input
                        type="password"
                        value={keyDraft}
                        onChange={(event) => setKeyDraft(event.target.value)}
                        autoComplete="new-password"
                        placeholder={profile.configuredProviders?.includes(profile.provider) ? 'Enter a replacement key' : 'Paste your API key'}
                        className="w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isSaving || !keyDraft.trim()}
                          className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm text-white disabled:opacity-50"
                        >
                          Save key
                        </button>
                        {profile.configuredProviders?.includes(profile.provider) && (
                          <button
                            type="button"
                            onClick={() => void removeProviderKey()}
                            disabled={isSaving}
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Your key is encrypted before storage, sent only to your selected provider, and never shown again.
                      </p>
                    </form>
                  )}
                  <p className="text-xs text-slate-500">
                    AI chat, quizzes, assignment reviews, and memory extraction use your selected provider key. Chat messages are saved in private threads; useful details may also be saved as memories.
                  </p>
                </div>
              ) : panel === 'memories' ? (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900">Saved memories</h3>
                      <p className="text-xs text-slate-500">Only used to personalize your conversations.</p>
                    </div>
                    <button onClick={() => setPanel(null)} aria-label="Close memories">
                      <X size={18} />
                    </button>
                  </div>
                  {isLoadingPanel ? (
                    <div className="flex justify-center py-4"><Loader2 className="animate-spin" size={20} /></div>
                  ) : memories.length ? (
                    <div className="space-y-2">
                      {memories.map((memory) => (
                        <div key={memory.id} className="flex items-start gap-2 rounded-lg bg-white p-3 text-sm shadow-sm">
                          <p className="flex-1 whitespace-pre-wrap text-slate-700">{memory.memory}</p>
                          <button
                            onClick={() => void deleteMemory(memory.id)}
                            className="text-slate-400 hover:text-red-600"
                            aria-label="Delete memory"
                            title="Delete memory"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() => void deleteAllMemories()}
                        className="mt-2 text-sm font-medium text-red-600 hover:text-red-700"
                      >
                        Delete all memories
                      </button>
                    </div>
                  ) : (
                    <p className="rounded-lg bg-white p-3 text-sm text-slate-500">
                      No saved memories yet. The assistant may save useful details from your chats.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-900">Previous chats</h3>
                      <p className="text-xs text-slate-500">Saved conversations from your account.</p>
                    </div>
                    <button onClick={() => setPanel(null)} aria-label="Close chat history">
                      <X size={18} />
                    </button>
                  </div>
                  {isLoadingThreads || isLoadingThread ? (
                    <div className="flex justify-center py-4"><Loader2 className="animate-spin" size={20} /></div>
                  ) : threads.length ? (
                    <div className="space-y-2">
                      {threads.map((thread) => (
                        <button
                          key={thread._id}
                          onClick={() => void openThread(thread._id)}
                          disabled={isStreaming || isLoadingThread}
                          className={`block w-full rounded-lg p-3 text-left disabled:opacity-50 ${
                            thread._id === threadId ? 'bg-indigo-100' : 'bg-white hover:bg-indigo-50'
                          }`}
                        >
                          <span className="block truncate text-sm font-medium text-slate-800">{thread.title}</span>
                          <span className="mt-1 block text-xs text-slate-500">
                            {new Date(thread.updatedAt).toLocaleDateString()}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg bg-white p-3 text-sm text-slate-500">No previous chats yet.</p>
                  )}
                  <button
                    onClick={startNewChat}
                    className="mt-3 w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                  >
                    New chat
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="mx-3 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
              <button className="ml-2 font-semibold" onClick={() => setError('')} aria-label="Dismiss error">×</button>
            </div>
          )}

          {isQuizMode && (
            <div className="mx-3 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Attachments, web search, connected-app tools, and task skills are disabled during an active quiz.
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 && (
              <div className="py-10 text-center text-slate-500">
                <Bot className="mx-auto mb-2 text-indigo-500" size={32} />
                <p>Hi! How can I help you today?</p>
                <p className="mt-1 text-xs">Chats are saved in history. Ask a question, attach a file, or type / for options.</p>
              </div>
            )}
            {messages.map((message, index) => {
              const activeAssistant = isStreaming && index === messages.length - 1;
              const hasThinking = Boolean(message.thinking?.trim());
              const hasActivity = Boolean(message.activity);
              const isThinkingExpanded = expandedThinkingIndex === index;
              const showProgress = message.role === 'assistant'
                && (hasThinking || hasActivity || activeAssistant || message.thinkingStatus);
              const summaryLabel = activeAssistant
                ? (hasThinking ? 'Thinking summary…' : (message.activity || 'Working…'))
                : hasThinking
                  ? (isThinkingExpanded ? 'Hide thinking summary' : 'View thinking summary')
                  : message.thinkingStatus === 'unavailable'
                    ? (isThinkingExpanded ? 'Hide details' : 'Thought summary unavailable')
                    : 'View activity';
              return (
              <div
                key={`${index}-${message.role}`}
                className={`max-w-[85%] rounded-2xl px-4 py-2 ${
                  message.role === 'user'
                    ? 'ml-auto bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-800'
                }`}
              >
                {showProgress && (
                  <div className="mb-2 rounded-lg border border-slate-200 bg-white/70 px-3 py-2 text-xs text-slate-600">
                    <button
                      type="button"
                      aria-expanded={isThinkingExpanded}
                      onClick={() => setExpandedThinkingIndex((current) => (
                        current === index ? null : index
                      ))}
                      className="flex w-full items-center justify-between gap-2 text-left font-medium text-slate-500 hover:text-slate-700"
                    >
                      {summaryLabel}
                      <ChevronDown
                        size={14}
                        className={`shrink-0 transition-transform ${isThinkingExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isThinkingExpanded && hasThinking && (
                      <p className="mt-2 whitespace-pre-wrap leading-relaxed">{message.thinking}</p>
                    )}
                    {isThinkingExpanded && hasActivity && (
                      <p role="status" className="mt-2 flex items-center gap-2 text-slate-500">
                        {activeAssistant && <Loader2 className="h-3 w-3 animate-spin" />}
                        {message.activity}
                      </p>
                    )}
                    {isThinkingExpanded && !hasThinking && !hasActivity && message.thinkingStatus === 'unavailable' && (
                      <p className="mt-2 text-slate-500">
                        {message.provider && message.provider !== 'gemini'
                          ? 'This provider does not return a separate thought summary. Tool activity appears here while it runs.'
                          : 'Gemini did not return a thought summary for this reply. Tool activity appears here while tools run.'}
                      </p>
                    )}
                    {isThinkingExpanded && !hasThinking && !hasActivity && !message.thinkingStatus && (
                      <p className="mt-2 text-slate-500">Waiting for the provider&apos;s thought summary, if available.</p>
                    )}
                  </div>
                )}
                {message.content && <p className="whitespace-pre-wrap text-sm">{message.content}</p>}
                {message.quizzes?.map((quiz) => (
                  <div key={quiz.id} className="mt-3 rounded-xl border border-indigo-200 bg-white p-3">
                    <p className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <Check size={14} /> Quiz created
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{quiz.title}</p>
                    <p className="text-xs text-slate-500">{quiz.questionCount} questions</p>
                    {quiz.accessCode && (
                      <p className="mt-1 text-xs text-slate-600">Teacher access code: <strong>{quiz.accessCode}</strong></p>
                    )}
                    <a href={quiz.path} className="mt-2 inline-block text-sm font-medium text-indigo-700 underline">
                      Open quiz
                    </a>
                  </div>
                ))}
                {message.warnings?.map((warning) => (
                  <p key={warning} className="mt-2 text-xs text-amber-700">{warning}</p>
                ))}
                {message.attachmentNames?.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {message.attachmentNames.map((name) => (
                      <p key={name} className="flex items-center gap-1 text-xs opacity-80">
                        <FileText size={13} /> {name}
                      </p>
                    ))}
                  </div>
                )}
                {message.role === 'assistant' && message.content === '' && isStreaming && index === messages.length - 1 && (
                  <span className="inline-block h-4 w-1 animate-pulse bg-indigo-600" />
                )}
                {message.sources?.length > 0 && (
                  <div className="mt-3 border-t border-slate-300 pt-2">
                    <p className="mb-1 text-xs font-semibold">Sources</p>
                    {message.sources.map((source) => (
                      <a
                        key={source.url}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-xs text-indigo-700 underline"
                      >
                        {source.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={sendMessage} className="border-t border-slate-200 p-3">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((file, index) => (
                  <span key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-700">
                    {file.type.startsWith('image/') ? <Image size={13} /> : <FileText size={13} />}
                    <span className="max-w-40 truncate">{file.name}</span>
                    <button type="button" onClick={() => removeAttachment(index)} aria-label={`Remove ${file.name}`}>
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {(webSearch || appTools) && (
              <div className="mb-2 flex gap-2">
                {webSearch && <button type="button" onClick={() => setWebSearch(false)} className="rounded-full bg-blue-50 px-2 py-1 text-xs text-blue-700">Web search ×</button>}
                {appTools && <button type="button" onClick={() => setAppTools(false)} className="rounded-full bg-emerald-50 px-2 py-1 text-xs text-emerald-700">Connected apps ×</button>}
              </div>
            )}
            <div className="relative flex items-end gap-2">
              {slashMenuOpen && filteredActions.length > 0 && (
                <div className="absolute bottom-12 left-0 z-10 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  {filteredActions.map((action) => (
                    <button
                      key={action.command}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => runSlashAction(action.command)}
                      disabled={isQuizMode && action.command !== '/memory'}
                      className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-50"
                    >
                      <span className="mt-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-mono">{action.command}</span>
                      <span>
                        <span className="block text-sm font-medium text-slate-800">{action.label}</span>
                        <span className="block text-xs text-slate-500">{action.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.txt,.md,.csv,.json,.docx,.pptx,.png,.jpg,.jpeg,.webp,.gif"
                className="hidden"
                onChange={(event) => {
                  addFiles(Array.from(event.target.files || []));
                  event.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isQuizMode || isStreaming}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
                aria-label="Attach files"
                title="Attach files"
              >
                <Paperclip size={19} />
              </button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !slashMenuOpen) {
                    event.preventDefault();
                    void sendMessage(event);
                  }
                  if (event.key === 'Escape' && slashMenuOpen) setInput('');
                }}
                placeholder="Ask anything… (type / for options)"
                rows={1}
                className="max-h-28 min-h-10 flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                disabled={isStreaming}
              />
              <button
                type="submit"
                disabled={isStreaming || (!input.trim() && attachments.length === 0) || slashMenuOpen}
                className="rounded-lg bg-indigo-600 p-2 text-white hover:bg-indigo-700 disabled:opacity-50"
                aria-label="Send message"
              >
                {isStreaming ? <Loader2 className="animate-spin" size={18} /> : <Send size={18} />}
              </button>
            </div>
          </form>
        </section>
      )}
    </>
  );
}
