import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch, apiJSON, friendlyError } from '../lib/api';
import { useWorkspaceSearch } from '../lib/useWorkspaceSearch';
import {
  MAX_PINNED,
  SAVE_TYPES,
  TYPE_LABELS,
  artifactEventRef,
  artifactRef,
  createArtifact,
  listArtifacts,
  mentionAt,
  messageContextText,
  suggestedTitle,
  suggestedType,
  withRef,
} from '../lib/workspace';
import ArtifactPreview from './ArtifactPreview';
import EducationalImageCard from './EducationalImageCard';
import EmailDraftCard from './EmailDraftCard';
import AdminProposalCard from './AdminProposalCard';
import MarkdownPreview from './MarkdownPreview';
import { SubAgentInspector, SubAgentPills } from './SubAgentPills';
import { withSubagent } from '../lib/subagents';
import WorkspaceBrowser from './WorkspaceBrowser';
import { useAuth } from '../context/AuthContext';
import ChatReportActions from './ChatReportActions';
import { chatRoleFor } from '../lib/chatRoles';
import { MentionMenu, MessageArtifacts, PinnedChips } from './WorkspaceMentions';
import {
  AtSign,
  BookmarkPlus,
  Check,
  ChevronDown,
  Clock,
  FileText,
  FolderOpen,
  History,
  Image,
  Loader2,
  Paperclip,
  Plus,
  Send,
  Settings2,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';

const ACCEPTED_EXTENSIONS = new Set([
  'pdf', 'txt', 'md', 'csv', 'json', 'docx', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'gif',
]);
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 5;
const MAX_CONTEXT_TOKENS = 400000;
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
  return (thread.messages || []).map((message, threadIndex) => ({
    role: message.role,
    content: message.text,
    thinking: message.thinking || '',
    thinkingStatus: message.thinkingStatus || '',
    provider: message.provider || '',
    attachmentNames: message.attachmentNames || [],
    sources: message.sources || [],
    warnings: message.warnings || [],
    imageUrl: message.imageUrl || '',
    imageCaption: message.imageCaption || '',
    quizzes: message.quizCreated ? [message.quizCreated] : [],
    artifacts: message.artifacts || [],
    pinnedArtifacts: message.pinnedArtifacts || [],
    emailDraft: message.emailDraft || null,
    subagents: message.subagents || [],
    // Admin assistant actions waiting for Confirm (saved as ids; each card loads its live state).
    adminProposals: (message.adminProposals || []).map((p) => (typeof p === 'string' ? { id: p } : p)),
    // The message's position in the saved chat; "Save to Workspace" and Send refer to it by this.
    threadIndex,
  }));
}

// A reply's image as saved with the chat: an empty caption is left out, a long one shortened.
function imageFields(imageUrl, imageCaption) {
  if (!imageUrl) return {};
  const caption = (imageCaption || '').trim().slice(0, 300);
  return { imageUrl, ...(caption ? { imageCaption: caption } : {}) };
}

function threadContextUsage(thread) {
  return {
    usedTokens: 0,
    maxTokens: MAX_CONTEXT_TOKENS,
    percentage: 0,
    compacted: Boolean(thread.summary),
    summaryTokens: 0,
    recentMessagesTokens: 0,
    systemAndMemoryTokens: 0,
    recentMessageCount: 0,
    summarizedUpTo: Number.isInteger(thread.summarizedUpTo) ? thread.summarizedUpTo : -1,
    ...(thread.lastContextUsage || thread.contextUsage || {}),
    compacting: Boolean(thread.compacting || thread.lastContextUsage?.compacting || thread.contextUsage?.compacting),
    compactionError: thread.compactionError || '',
  };
}

// A new chat has no saved id until its first message is stored; until then it is known by a draft key.
let draftCounter = 0;
function newDraftKey() {
  draftCounter += 1;
  return `draft:${Date.now()}:${draftCounter}`;
}

function formatTokenCount(value) {
  const count = Number(value) || 0;
  return count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
}

export default function FloatingChatbot() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user: authUser } = useAuth() || {};
  const chatRole = chatRoleFor(authUser?.role);
  const RoleIcon = chatRole.icon;
  const requestedThreadId = new URLSearchParams(location.search).get('threadId');
  const [isOpen, setIsOpen] = useState(Boolean(requestedThreadId));

  // The sidebar's "Chat" buttons and course pages open the assistant with this event.
  useEffect(() => {
    const onOpen = () => setIsOpen(true);
    window.addEventListener('feham:open-assistant', onOpen);
    return () => window.removeEventListener('feham:open-assistant', onOpen);
  }, []);
  const [messages, setMessages] = useState([]);
  const [expandedThinkingIndex, setExpandedThinkingIndex] = useState(null);
  const [threadId, setThreadId] = useState(null);
  const [threadTitle, setThreadTitle] = useState('');
  const [threadSummary, setThreadSummary] = useState('');
  const [contextUsage, setContextUsage] = useState(threadContextUsage({}));
  const [isContextPopoverOpen, setIsContextPopoverOpen] = useState(false);
  const [isManualCompacting, setIsManualCompacting] = useState(false);
  const [threads, setThreads] = useState([]);
  const [isLoadingThreads, setIsLoadingThreads] = useState(false);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  // Several chats can have a reply running at once: a reply keeps going in the background while another chat is
  // open. Each chat is known by a key (its saved id, or a draft key until its first message is saved). A chat with
  // a reply running keeps its own copy of its messages in liveChatsRef (the screen shows the open chat's copy), and
  // messages sent while its reply runs wait in its queue and are sent one by one when it finishes.
  const [viewKey, setViewKeyState] = useState(newDraftKey);
  const viewKeyRef = useRef(viewKey);
  const liveChatsRef = useRef(new Map()); // chat key -> { messages, summary, contextUsage }
  const queuesRef = useRef(new Map()); // chat key -> [{ id, messageText, attachments, pins, ... }]
  const busyRef = useRef(new Set());
  const [busyChats, setBusyChats] = useState(() => new Set());
  const [, setQueueVersion] = useState(0);
  const isStreaming = busyChats.has(viewKey);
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
  // Workspace items pinned with "@" to the next message; kept with the chat until removed.
  const [pinned, setPinned] = useState([]);
  const [mention, setMention] = useState(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);
  const [previewId, setPreviewId] = useState(null);

  // Esc closes the drawer, unless something inside it (a sheet, a preview, the Workspace, the @ menu) is open.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (panel || previewId || isWorkspaceOpen || mention) return;
      if (document.querySelector('[aria-label="Close expanded visual"], #share-dialog-title')) return;
      setIsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, panel, previewId, isWorkspaceOpen, mention]);
  const [saveDraft, setSaveDraft] = useState(null);
  const [inspectedRunId, setInspectedRunId] = useState(null);
  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  // The open chat as last rendered, for a reply started from it (a queued reply reads its chat's live copy).
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const threadSummaryRef = useRef(threadSummary);
  threadSummaryRef.current = threadSummary;
  const contextUsageRef = useRef(contextUsage);
  contextUsageRef.current = contextUsage;
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const setViewKey = (key) => {
    viewKeyRef.current = key;
    setViewKeyState(key);
  };

  const setBusy = (key, busy) => {
    if (busy) busyRef.current.add(key);
    else busyRef.current.delete(key);
    setBusyChats(new Set(busyRef.current));
  };

  // A draft chat got its saved id: its running reply, queue, and (if it is open) the screen follow it.
  const rekeyChat = (from, to) => {
    if (from === to) return;
    for (const store of [liveChatsRef.current, queuesRef.current]) {
      if (store.has(from)) {
        store.set(to, store.get(from));
        store.delete(from);
      }
    }
    if (busyRef.current.delete(from)) busyRef.current.add(to);
    setBusyChats(new Set(busyRef.current));
    if (viewKeyRef.current === from) setViewKey(to);
  };

  // Every change to a chat's messages goes through here: to its live copy while a reply runs in it, and to the
  // screen when it is the open chat.
  const editChat = (key, update) => {
    const live = liveChatsRef.current.get(key);
    if (live) live.messages = update(live.messages);
    if (key === viewKeyRef.current) setMessages(live ? live.messages : update);
  };
  const editOpenChat = (update) => editChat(viewKeyRef.current, update);

  const appendToLast = (key, update) => editChat(key, (current) => {
    const lastIndex = current.length - 1;
    if (lastIndex < 0 || current[lastIndex].role !== 'assistant') return current;
    const next = [...current];
    next[lastIndex] = { ...next[lastIndex], ...update(next[lastIndex]) };
    return next;
  });

  // The message box grows with its text (up to about 6 lines) instead of showing a scrollbar.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = 150;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  });
  const fileInputRef = useRef(null);

  const slashMenuOpen = input.startsWith('/');
  const filteredActions = SLASH_ACTIONS.filter((action) =>
    `${action.command} ${action.label}`.toLowerCase().includes(input.slice(1).toLowerCase()),
  );
  const mentionOpen = Boolean(mention) && !isQuizMode && !slashMenuOpen;
  const mentionSearch = useWorkspaceSearch(mention?.query ?? '', mentionOpen);

  // Pins saved with a chat may since have been renamed, updated, or deleted: show them as they are now.
  const refreshPins = async (refs) => {
    if (!refs.length) return;
    try {
      const current = await listArtifacts({ ids: refs.map(({ id }) => id), scope: 'all' });
      const found = new Map(current.map((artifact) => [String(artifact._id), artifactRef(artifact)]));
      const requested = new Set(refs.map(({ id }) => id));
      setPinned((shown) => shown.flatMap((pin) => {
        if (!requested.has(pin.id)) return [pin];
        return found.has(pin.id) ? [found.get(pin.id)] : [];
      }));
    } catch {
      // Keep the pins as saved; the server checks them again when the next message is sent.
    }
  };

  const showThread = (thread) => {
    // A chat whose reply is still running shows its live copy (the server has only what was saved so far).
    const live = liveChatsRef.current.get(thread._id);
    setViewKey(thread._id);
    setThreadId(thread._id);
    setThreadTitle(thread.title);
    setThreadSummary(live ? live.summary : thread.summary || '');
    setContextUsage(live ? live.contextUsage : threadContextUsage(thread));
    setMessages(live ? live.messages : displayThreadMessages(thread));
    setExpandedThinkingIndex(null);
    setSaveDraft(null);
    setMention(null);
    const pins = thread.pinnedArtifacts || [];
    setPinned(pins);
    void refreshPins(pins);
  };

  useEffect(() => {
    if (!requestedThreadId) return;
    setIsOpen(true);
  }, [requestedThreadId]);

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
        if (requestedThreadId) {
          setIsLoadingThread(true);
          try {
            const result = await apiJSON(`/ai/threads/${encodeURIComponent(requestedThreadId)}`);
            if (cancelled) return;
            showThread(result.thread);
            setPanel(null);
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
  }, [isOpen, location.search]);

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

  // Chat history clean-up: one chat or all of them (two clicks each, so nothing goes by accident).
  const [confirmDelete, setConfirmDelete] = useState(null); // a thread id, 'all', or null
  const [isDeleting, setIsDeleting] = useState(false);
  const [renaming, setRenaming] = useState(null); // { id, title } while a chat name is being edited
  const renameThread = async () => {
    const id = renaming?.id;
    const title = String(renaming?.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const old = threads.find((thread) => thread._id === id);
    if (!id || !title || title === old?.title) { setRenaming(null); return; }
    setError('');
    try {
      await apiJSON(`/ai/threads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title }) });
      setThreads((current) => current.map((thread) => (thread._id === id ? { ...thread, title } : thread)));
      if (id === threadId) setThreadTitle(title);
      setRenaming(null);
    } catch (requestError) {
      setError(friendlyError(requestError));
    }
  };

  const deleteThreads = async (id) => {
    setIsDeleting(true);
    setError('');
    try {
      await apiJSON(id === 'all' ? '/ai/threads' : `/ai/threads/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const removedCurrent = id === 'all' || id === threadId;
      setThreads((current) => (id === 'all' ? [] : current.filter((thread) => thread._id !== id)));
      if (removedCurrent) {
        startNewChat();
        setPanel('threads');
      }
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsDeleting(false);
      setConfirmDelete(null);
    }
  };

  const openThread = async (id) => {
    setIsLoadingThread(true);
    setError('');
    try {
      const result = await apiJSON(`/ai/threads/${encodeURIComponent(id)}`);
      showThread(result.thread);
      setPanel(null);
    } catch (requestError) {
      setError(friendlyError(requestError));
    } finally {
      setIsLoadingThread(false);
    }
  };

  // Every time the chat is opened it starts a fresh conversation; old ones are in Previous chats.
  // (A link with ?threadId= still opens that saved chat.)
  const wasOpenRef = useRef(isOpen);
  useEffect(() => {
    const opening = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (opening && !requestedThreadId && !isStreaming) startNewChat();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const startNewChat = () => {
    if (requestedThreadId) {
      const params = new URLSearchParams(location.search);
      params.delete('threadId');
      const search = params.toString();
      navigate({ pathname: location.pathname, search: search ? `?${search}` : '' }, { replace: true });
    }
    setViewKey(newDraftKey()); // a reply still running in the chat being left carries on in the background
    setThreadId(null);
    setThreadTitle('');
    setThreadSummary('');
    setContextUsage(threadContextUsage({}));
    setIsContextPopoverOpen(false);
    setMessages([]);
    setExpandedThinkingIndex(null);
    setAttachments([]);
    setPinned([]);
    setMention(null);
    setSaveDraft(null);
    setInput('');
    setError('');
    setPanel(null);
  };

  useEffect(() => {
    if (!isOpen || !threadId || !contextUsage.compacting) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const result = await apiJSON(`/ai/threads/${encodeURIComponent(threadId)}`);
        if (!active || result.thread._id !== threadId) return;
        setThreadSummary(result.thread.summary || '');
        setContextUsage(threadContextUsage(result.thread));
      } catch (requestError) {
        if (active) {
          setContextUsage((current) => ({
            ...current,
            compacting: false,
            compactionError: friendlyError(requestError),
          }));
        }
      }
    };
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [contextUsage.compacting, isOpen, threadId]);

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

  const pinArtifact = (artifact) => {
    const ref = artifactRef(artifact);
    if (!pinned.some(({ id }) => id === ref.id)) {
      if (pinned.length >= MAX_PINNED) {
        setError(`You can pin up to ${MAX_PINNED} Workspace items to a message.`);
        return;
      }
      setPinned((current) => [...current, ref]);
    }
    if (mention) {
      // The "@word" typed to find the item is replaced by its chip.
      const before = input.slice(0, mention.start);
      let after = input.slice(mention.end);
      if ((!before || /\s$/.test(before)) && /^\s/.test(after)) after = after.slice(1);
      setInput(before + after);
      window.requestAnimationFrame(() => inputRef.current?.setSelectionRange(before.length, before.length));
    }
    setMention(null);
    setIsWorkspaceOpen(false);
    inputRef.current?.focus();
  };

  const updateMention = (value, caret) => {
    const next = mentionAt(value, caret);
    setMention((current) => (
      next && current && current.start === next.start && current.end === next.end && current.query === next.query
        ? current
        : next
    ));
    if (next?.query !== mention?.query) setMentionIndex(0);
  };

  // The @ button: types "@" at the caret, which opens the suggestions.
  const startMention = () => {
    const caret = inputRef.current?.selectionStart ?? input.length;
    const before = input.slice(0, caret);
    const typed = !before || /\s$/.test(before) ? '@' : ' @';
    const next = before + typed + input.slice(caret);
    const position = before.length + typed.length;
    setInput(next);
    updateMention(next, position);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(position, position);
    });
  };

  // Arrow keys move through the suggestions, Enter or Tab pins one, and Escape closes them.
  const handleMentionKey = (event) => {
    const count = mentionSearch.results.length;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count) {
      event.preventDefault();
      setMentionIndex((current) => (current + (event.key === 'ArrowDown' ? 1 : count - 1)) % count);
      return true;
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && count) {
      event.preventDefault();
      pinArtifact(mentionSearch.results[Math.min(mentionIndex, count - 1)]);
      return true;
    }
    if (event.key === 'Enter' && mentionSearch.loading) {
      event.preventDefault();
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setMention(null);
      return true;
    }
    return false;
  };

  const openSaveForm = (message, index) => {
    setSaveDraft({
      index,
      title: suggestedTitle(message.content || message.imageCaption),
      type: suggestedType(message),
      saving: false,
      error: '',
    });
  };

  const saveToWorkspace = async (event, message, index) => {
    event.preventDefault();
    if (!saveDraft || saveDraft.saving || !threadId) return;
    const title = saveDraft.title.trim();
    if (!title) {
      setSaveDraft((draft) => ({ ...draft, error: 'Add a title.' }));
      return;
    }
    setSaveDraft((draft) => ({ ...draft, saving: true, error: '' }));
    const diagram = saveDraft.type === 'diagram' && message.imageUrl;
    try {
      const result = await createArtifact({
        type: saveDraft.type,
        title,
        content: (diagram ? message.imageCaption || message.content : message.content || message.imageCaption) || '',
        ...(diagram ? { fileUrl: message.imageUrl } : {}),
        threadId,
        messageIndex: message.threadIndex,
      });
      const ref = { ...artifactRef(result.artifact), action: 'created' };
      editOpenChat((current) => current.map((item, itemIndex) => (itemIndex === index ? {
        ...item,
        artifacts: withRef(item.artifacts, ref),
        savedNote: result.created ? 'Saved to your Workspace.' : 'Already in your Workspace.',
      } : item)));
      setSaveDraft(null);
    } catch (requestError) {
      setSaveDraft((draft) => draft && { ...draft, saving: false, error: friendlyError(requestError) });
    }
  };

  const workspaceItemChanged = (artifact) => {
    const ref = artifactRef(artifact);
    setPinned((current) => current.map((pin) => (pin.id === ref.id ? ref : pin)));
  };

  const workspaceItemDeleted = (id, warning) => {
    setPinned((current) => current.filter((pin) => pin.id !== id));
    editOpenChat((current) => current.map((message) => ({
      ...message,
      artifacts: (message.artifacts || []).filter((ref) => ref.id !== id),
      pinnedArtifacts: (message.pinnedArtifacts || []).filter((ref) => ref.id !== id),
    })));
    if (warning) setError(warning);
  };

  // Send on a draft: the server sends the reviewed draft once and records it on the message.
  // Returns null when sent, or { message, code } to show on the card.
  const sendEmailDraft = async (message, index, reviewed) => {
    if (!threadId || !Number.isInteger(message.threadIndex)) {
      return { message: 'Wait for the reply to be saved, then send.' };
    }
    try {
      const response = await apiFetch(
        `/ai/threads/${encodeURIComponent(threadId)}/messages/${message.threadIndex}/email`,
        { method: 'POST', body: JSON.stringify(reviewed) },
      );
      const result = await response.json().catch(() => ({}));
      if (result.emailDraft) {
        editOpenChat((current) => current.map((item, itemIndex) => (
          itemIndex === index ? { ...item, emailDraft: result.emailDraft } : item
        )));
      }
      if (response.ok) return null;
      return { message: friendlyError({ code: result.code, message: result.error }), code: result.code };
    } catch (requestError) {
      return { message: friendlyError(requestError), code: requestError.code };
    }
  };

  // A pill saw its sub-agent move on: keep the reply's reference (and so its history line) current.
  const updateSubagentStatus = (runId, status) => {
    editOpenChat((current) => current.map((message) => (
      message.subagents?.some((ref) => ref.id === runId && ref.status !== status)
        ? { ...message, subagents: message.subagents.map((ref) => (ref.id === runId ? { ...ref, status } : ref)) }
        : message
    )));
  };

  const openSourceChat = (id) => {
    setPreviewId(null);
    setIsWorkspaceOpen(false);
    if (id !== threadId) void openThread(id);
  };

  const compactNow = async () => {
    if (!threadId || isManualCompacting || contextUsage.compacting) return;
    setIsManualCompacting(true);
    setContextUsage((current) => ({ ...current, compacting: true, compactionError: '' }));
    try {
      const result = await apiJSON(`/ai/threads/${encodeURIComponent(threadId)}/compact`, {
        method: 'POST',
      });
      setThreadSummary(result.thread.summary || '');
      setContextUsage(threadContextUsage(result.thread));
    } catch (requestError) {
      setContextUsage((current) => ({
        ...current,
        compacting: false,
        compactionError: friendlyError(requestError),
      }));
      setError(friendlyError(requestError));
    } finally {
      setIsManualCompacting(false);
    }
  };

  // Enter / Send: the message is sent now, or queued when this chat already has a reply running.
  const sendMessage = async (event) => {
    event?.preventDefault?.();
    const prompt = input.trim();
    // Pins stay with the chat but are not sent during an active quiz.
    const sentPins = isQuizMode ? [] : pinned;
    if ((!prompt && attachments.length === 0 && sentPins.length === 0) || prompt.startsWith('/')) return;

    const sentAttachments = [...attachments];
    const job = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      messageText: prompt || (sentAttachments.length
        ? 'Please summarize and explain the attached file(s).'
        : 'Please summarize the pinned Workspace item(s).'),
      attachments: sentAttachments,
      pins: sentPins,
      isQuizMode,
      webSearch: webSearch && !isQuizMode,
      useTools: appTools && !isQuizMode,
      // The page the user was on when they sent it, even if the reply starts later from the queue.
      contextView: {
        type: document.querySelector('[data-ai-context-type]')?.getAttribute('data-ai-context-type') || 'general',
        id: document.querySelector('[data-ai-context-id]')?.getAttribute('data-ai-context-id') || window.location.pathname,
      },
    };
    setInput('');
    setAttachments([]);
    setMention(null);
    setSaveDraft(null);
    setError('');

    const key = viewKeyRef.current;
    if (busyRef.current.has(key)) {
      queuesRef.current.set(key, [...(queuesRef.current.get(key) || []), job]);
      setQueueVersion((version) => version + 1);
      return;
    }
    await runReply(key, job);
  };

  const cancelQueued = (jobId) => {
    const key = viewKeyRef.current;
    const queue = (queuesRef.current.get(key) || []).filter((job) => job.id !== jobId);
    if (queue.length) queuesRef.current.set(key, queue);
    else queuesRef.current.delete(key);
    setQueueVersion((version) => version + 1);
  };

  // Sends one message and streams its reply into its own chat, whether or not that chat is still the open one.
  const runReply = async (startKey, job) => {
    let chatKey = startKey;
    const isOpenChat = () => chatKey === viewKeyRef.current;
    let live = liveChatsRef.current.get(chatKey);
    if (!live) {
      live = { messages: messagesRef.current, summary: threadSummaryRef.current, contextUsage: contextUsageRef.current };
      liveChatsRef.current.set(chatKey, live);
    }
    setBusy(chatKey, true);

    const pinFields = job.isQuizMode ? {} : { pinnedArtifactIds: job.pins.map(({ id }) => id) };
    const userMessage = {
      role: 'user',
      content: job.messageText,
      attachmentNames: job.attachments.map((file) => file.name),
      pinnedArtifacts: job.pins,
    };
    const earlier = live.messages;
    const history = [...earlier, userMessage];
    const replyProvider = profileRef.current?.provider || 'gemini';
    editChat(chatKey, () => [...history, {
      role: 'assistant',
      content: '',
      thinking: '',
      activity: '',
      provider: replyProvider,
      sources: [],
      imageStatus: '',
    }]);
    if (isOpenChat()) setExpandedThinkingIndex(history.length);

    let activeThreadId = chatKey.startsWith('draft:') ? null : chatKey;
    let userMessageSaved = false;
    let assistantText = '';
    let assistantThinking = '';
    let assistantSources = [];
    let assistantWarnings = [];
    let assistantQuiz = null;
    let assistantImageUrl = '';
    let assistantImageCaption = '';
    let assistantArtifacts = [];
    let assistantEmailDraft = null;
    let assistantSubagents = [];
    let assistantProposals = [];
    let assistantContextUsage = live.contextUsage;
    let responseStreamStarted = false;
    try {
      let savedThread;
      if (activeThreadId) {
        savedThread = (await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            role: 'user',
            text: job.messageText,
            attachmentNames: userMessage.attachmentNames,
            ...pinFields,
          }),
        })).thread;
      } else {
        savedThread = (await apiJSON('/ai/threads', {
          method: 'POST',
          body: JSON.stringify({
            message: job.messageText,
            attachmentNames: userMessage.attachmentNames,
            ...pinFields,
          }),
        })).thread;
        activeThreadId = savedThread._id;
        rekeyChat(chatKey, activeThreadId);
        chatKey = activeThreadId;
        if (isOpenChat()) {
          setThreadId(activeThreadId);
          setThreadTitle(savedThread.title);
        }
      }
      userMessageSaved = true;
      // The server keeps only pins that are still the user's own: show what it stored.
      const savedUserIndex = Math.max(0, (savedThread.messages?.length || 1) - 1);
      const storedPins = savedThread.messages?.[savedUserIndex]?.pinnedArtifacts || [];
      editChat(chatKey, (current) => current.map((message, index) => (index === history.length - 1
        ? { ...message, pinnedArtifacts: storedPins, threadIndex: savedUserIndex }
        : message)));
      if (!job.isQuizMode && isOpenChat()) setPinned(savedThread.pinnedArtifacts || []);
      void loadThreads();

      const payload = {
        message: job.messageText,
        contextView: job.contextView,
        isActiveTest: job.isQuizMode,
        history: earlier.slice(-10)
          .filter(({ content }) => content?.trim())
          .map((message) => ({ role: message.role, text: messageContextText(message) })),
        summary: live.summary,
        summarizedUpTo: live.contextUsage.summarizedUpTo,
        provider: replyProvider,
        model: profileRef.current?.model || 'default',
        effort: profileRef.current?.effort || 'medium',
        webSearch: job.webSearch,
        useTools: job.useTools,
        // Workspace items saved from this reply link back to this chat.
        threadId: activeThreadId,
        ...pinFields,
      };
      let body;
      if (job.attachments.length) {
        body = new FormData();
        body.append('payload', JSON.stringify(payload));
        job.attachments.forEach((file) => body.append('attachments', file));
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
            appendToLast(chatKey, () => ({ activity: chunk.status || '' }));
          }
          if (chunk.text) {
            assistantText += chunk.text;
            if (isOpenChat()) setExpandedThinkingIndex(null);
            appendToLast(chatKey, (current) => ({ content: current.content + chunk.text, activity: '' }));
          }
          if (chunk.thinking) {
            assistantThinking += chunk.thinking;
            appendToLast(chatKey, (current) => ({
              thinking: (current.thinking || '') + chunk.thinking,
              thinkingStatus: 'available',
            }));
          }
          if (chunk.warning) {
            assistantWarnings.push(chunk.warning);
            appendToLast(chatKey, (current) => ({
              warnings: [...(current.warnings || []), chunk.warning],
            }));
          }
          if (chunk.sources) {
            assistantSources = getSources(chunk.sources);
            appendToLast(chatKey, () => ({ sources: assistantSources }));
          }
          if (chunk.quizCreated) {
            assistantQuiz = chunk.quizCreated;
            appendToLast(chatKey, (current) => ({
              quizzes: [...(current.quizzes || []), chunk.quizCreated],
            }));
          }
          if (chunk.artifact) {
            const ref = artifactEventRef(chunk.artifact);
            if (ref) {
              assistantArtifacts = withRef(assistantArtifacts, ref);
              appendToLast(chatKey, (current) => ({ artifacts: withRef(current.artifacts, ref) }));
              // A pinned item the AI just updated now shows its new version.
              if (isOpenChat()) setPinned((current) => current.map((pin) => (pin.id === ref.id ? artifactRef(ref) : pin)));
            }
          }
          if (chunk.emailDraft?.to?.length && chunk.emailDraft.body) {
            const {
              to, cc = [], bcc = [], subject = '', body: draftBody, attachments: draftAttachments = [],
            } = chunk.emailDraft;
            assistantEmailDraft = { to, cc, bcc, subject, body: draftBody, attachments: draftAttachments };
            appendToLast(chatKey, () => ({ emailDraft: { ...assistantEmailDraft, status: 'draft' } }));
          }
          if (chunk.subagent?.id) {
            const { id, title, role, status = 'queued' } = chunk.subagent;
            assistantSubagents = withSubagent(assistantSubagents, { id, title, role, status });
            appendToLast(chatKey, (current) => ({ subagents: withSubagent(current.subagents, { id, title, role, status }) }));
          }
          // An admin action that needs the admin's Confirm: show its card (nothing has run yet).
          if (chunk.adminProposal?.id) {
            const card = chunk.adminProposal;
            assistantProposals = [...assistantProposals.filter((p) => p.id !== card.id), card];
            appendToLast(chatKey, (current) => ({ adminProposals: [...(current.adminProposals || []).filter((p) => p.id !== card.id), card] }));
          }
          // The chat's website tool saved a new draft: an open AI Site Studio shows it at once.
          if (chunk.siteUpdated) {
            window.dispatchEvent(new CustomEvent('feham:site-updated', { detail: chunk.siteUpdated }));
          }
          if (chunk.imageStatus) {
            appendToLast(chatKey, () => ({
              imageStatus: chunk.imageStatus,
              ...(chunk.imageStatus === 'ready' ? { activity: '' } : {}),
            }));
          }
          if (chunk.imageUrl) {
            assistantImageUrl = chunk.imageUrl;
            assistantImageCaption = chunk.imageCaption || '';
            appendToLast(chatKey, () => ({
              imageUrl: assistantImageUrl,
              imageCaption: assistantImageCaption,
              imageStatus: 'ready',
              activity: '',
            }));
          }
          if (chunk.contextUsage) {
            assistantContextUsage = {
              ...assistantContextUsage,
              ...chunk.contextUsage,
              compactionError: '',
            };
            live.contextUsage = assistantContextUsage;
            if (isOpenChat()) setContextUsage(assistantContextUsage);
          }
        }
      }
      if (assistantText.trim() || assistantImageUrl) {
        try {
          const savedResult = await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              text: assistantText || assistantImageCaption || 'Educational visual generated.',
              provider: replyProvider,
              thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
              ...(assistantThinking.trim() ? { thinking: assistantThinking } : {}),
              sources: assistantSources,
              warnings: assistantWarnings,
              contextUsage: assistantContextUsage,
              ...(assistantQuiz ? { quizCreated: assistantQuiz } : {}),
              ...imageFields(assistantImageUrl, assistantImageCaption),
              ...(assistantArtifacts.length ? { artifacts: assistantArtifacts } : {}),
              ...(assistantEmailDraft ? {
                emailDraft: { ...assistantEmailDraft, attachments: assistantEmailDraft.attachments.map(({ id }) => id) },
              } : {}),
              ...(assistantSubagents.length ? { subagents: assistantSubagents } : {}),
              ...(assistantProposals.length ? { adminProposals: assistantProposals.map((p) => p.id) } : {}),
            }),
          });
          live.summary = savedResult.thread.summary || '';
          live.contextUsage = threadContextUsage(savedResult.thread);
          if (isOpenChat()) {
            setThreadSummary(live.summary);
            setContextUsage(live.contextUsage);
          }
          appendToLast(chatKey, () => ({ threadIndex: savedResult.thread.messages.length - 1 }));
          void loadThreads();
        } catch (saveError) {
          if (isOpenChat()) setError(`The answer is shown, but it could not be saved to chat history. ${friendlyError(saveError)}`);
        }
      }
    } catch (requestError) {
      const failureText = assistantText
        ? `${assistantText}\n\n${friendlyError(requestError)}`
        : `Sorry, I couldn't complete that request. ${friendlyError(requestError)}`;
      appendToLast(chatKey, () => ({ content: failureText }));
      if (userMessageSaved && activeThreadId) {
        try {
          const failedResult = await apiJSON(`/ai/threads/${encodeURIComponent(activeThreadId)}/messages`, {
            method: 'POST',
            body: JSON.stringify({
              role: 'assistant',
              text: failureText,
              provider: replyProvider,
              thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
              ...(assistantThinking.trim() ? { thinking: assistantThinking } : {}),
              ...imageFields(assistantImageUrl, assistantImageCaption),
              ...(assistantArtifacts.length ? { artifacts: assistantArtifacts } : {}),
              ...(assistantEmailDraft ? {
                emailDraft: { ...assistantEmailDraft, attachments: assistantEmailDraft.attachments.map(({ id }) => id) },
              } : {}),
              ...(assistantSubagents.length ? { subagents: assistantSubagents } : {}),
              ...(assistantProposals.length ? { adminProposals: assistantProposals.map((p) => p.id) } : {}),
            }),
          });
          appendToLast(chatKey, () => ({ threadIndex: failedResult.thread.messages.length - 1 }));
          void loadThreads();
        } catch (saveError) {
          if (isOpenChat()) setError(`The reply failed and could not be saved to chat history. ${friendlyError(saveError)}`);
        }
      }
    } finally {
      if (responseStreamStarted) {
        appendToLast(chatKey, () => ({
          thinkingStatus: assistantThinking.trim() ? 'available' : 'unavailable',
        }));
      }
      // The next queued message of this chat goes now; otherwise the chat is idle again.
      const queue = queuesRef.current.get(chatKey) || [];
      const next = queue.shift();
      if (!queue.length) queuesRef.current.delete(chatKey);
      setQueueVersion((version) => version + 1);
      if (next) {
        void runReply(chatKey, next);
      } else {
        liveChatsRef.current.delete(chatKey);
        setBusy(chatKey, false);
      }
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

  const contextPercentage = Math.min(100, Math.max(0, Number(contextUsage.percentage) || 0));
  const ringColor = contextPercentage >= 85
    ? '#f97316'
    : contextPercentage >= 60
      ? '#f59e0b'
      : '#6366f1';
  const contextStatus = contextUsage.compacting
    ? 'Compacting older messages…'
    : contextUsage.compacted
      ? 'Compacted older messages'
      : 'Active (not compacted yet)';

  return (
    <>
      {!isOpen && (
        <div className="feham-fab-root" style={{ right: '1.25rem', bottom: '1.25rem' }}>
          <button type="button" className="feham-fab" aria-label="Ask Feham AI" onClick={() => setIsOpen(true)}>
            <span className="feham-fab-label max-sm:hidden">
              Ask Feham AI <span aria-hidden="true">✨</span>
            </span>
            <span className="feham-fab-orb" aria-hidden="true">
              <img src="/feham-ai-bot-face.png" alt="" className="feham-fab-robot" />
            </span>
          </button>
        </div>
      )}

      {isOpen && (
        // A drawer that slides in from the right over part of the page (full screen on phones); the rest of the page
        // stays visible and usable beside it.
        <section
          role="dialog"
          aria-label="Feham AI"
          className={`feham-ai-panel feham-ai-drawer ${panel ? 'has-sheet' : ''} flex flex-col overflow-hidden`}
        >
          <header className="feham-ai-head">
            <div className="feham-ai-head-main">
              <span className="feham-ai-avatar" aria-hidden="true">
                <img src="/feham-ai-bot-face.png" alt="" />
              </span>
              <div className="min-w-0">
                <h2 className="feham-ai-title">
                  <span className="feham-ai-title-text">{threadTitle || 'Feham AI'}</span>
                  <span className="feham-ai-online"><i aria-hidden="true" /> Online</span>
                </h2>
                <p className="feham-ai-sub">
                  <span className="feham-ai-role" title={`AI provider: ${AI_PROVIDERS.find(({ id }) => id === profile?.provider)?.label || 'not chosen'}`}><RoleIcon size={11} aria-hidden="true" /> {chatRole.badge}</span>
                  <span className="feham-ai-provider" title="AI provider">
                    {AI_PROVIDERS.find(({ id }) => id === profile?.provider)?.label || 'Choose a provider'}
                    {profile?.model && profile.model !== 'default' ? ` · ${profile.model}` : ''}
                  </span>
                </p>
              </div>
            </div>
            <div className="feham-ai-head-actions">
              <button
                onClick={() => {
                  const opening = panel !== 'threads';
                  setPanel(opening ? 'threads' : null);
                  if (opening) void loadThreads();
                }}
                className="feham-ai-icon-btn"
                aria-label="Chat history"
                title="Chat history"
              >
                <History size={17} />
              </button>
              <button
                onClick={startNewChat}
                disabled={isLoadingThread}
                className="feham-ai-icon-btn disabled:opacity-50"
                aria-label="New chat"
                title="New chat"
              >
                <Plus size={17} />
              </button>
              <button
                onClick={() => {
                  setIsWorkspaceOpen((open) => !open);
                  setPanel(null);
                }}
                className="feham-ai-icon-btn"
                aria-label="Workspace"
                aria-expanded={isWorkspaceOpen}
                title="Workspace"
              >
                <FolderOpen size={17} />
              </button>
              <button
                onClick={openMemories}
                className="feham-ai-icon-btn"
                aria-label="Manage saved memories"
                title="Manage memories"
              >
                <FileText size={17} />
              </button>
              <button
                onClick={() => setPanel((current) => current === 'settings' ? null : 'settings')}
                className="feham-ai-icon-btn"
                aria-label="AI settings"
                title="AI settings"
              >
                <Settings2 size={17} />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="feham-ai-icon-btn"
                aria-label="Close chat"
              >
                <X size={17} />
              </button>
            </div>
          </header>

          {isWorkspaceOpen && (
            <div className="feham-ai-workspace absolute inset-0 z-30 flex flex-col">
              <div className="feham-ai-head">
                <div className="min-w-0">
                  <h2 className="feham-ai-title text-base">Workspace</h2>
                  <p className="feham-ai-sub">Open an item to preview it, or pin it to your next message.</p>
                </div>
                <div className="feham-ai-head-actions items-center">
                  <Link
                    to="/workspace"
                    onClick={() => setIsWorkspaceOpen(false)}
                    className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#d6e0ec] hover:bg-white/10"
                  >
                    Full page
                  </Link>
                  <button
                    type="button"
                    onClick={() => setIsWorkspaceOpen(false)}
                    className="feham-ai-icon-btn"
                    aria-label="Close Workspace"
                  >
                    <X size={17} />
                  </button>
                </div>
              </div>
              <div className="feham-ai-workspace-body flex-1 overflow-y-auto p-3">
                <WorkspaceBrowser
                  compact
                  selectedId={previewId}
                  onSelect={setPreviewId}
                  onPin={isQuizMode ? undefined : pinArtifact}
                  onOpenChat={openSourceChat}
                  onItemChanged={workspaceItemChanged}
                  onItemDeleted={workspaceItemDeleted}
                  showWorkspaceLink
                />
              </div>
            </div>
          )}

          {panel && (
            <div className="feham-ai-sheet text-[#eef3f9]">
              {panel === 'settings' ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display font-bold text-white">Chat settings</h3>
                    <button onClick={() => setPanel(null)} className="feham-ai-icon-btn" aria-label="Close settings">
                      <X size={16} />
                    </button>
                  </div>
                  <label className="block text-sm font-medium text-[#a7b6cc]">
                    AI provider
                    <select
                      value={profile?.provider || 'gemini'}
                      onChange={(event) => {
                        setKeyDraft('');
                        void updateProfile({ provider: event.target.value });
                      }}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 p-2 text-[#eef3f9] outline-none focus:border-[#5eead4]/60"
                      disabled={isSaving}
                    >
                      {AI_PROVIDERS.map(({ id, label }) => (
                        <option key={id} value={id} className="text-slate-800">
                          {label}{profile?.configuredProviders?.includes(id) ? ' · key saved' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-[#a7b6cc]">
                    Model
                    <input
                      list="provider-models"
                      value={modelDraft}
                      onChange={(event) => setModelDraft(event.target.value)}
                      placeholder={AI_PROVIDERS.find(({ id }) => id === profile?.provider)?.modelPlaceholder || 'Model ID'}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 p-2 text-[#eef3f9] placeholder:text-[#94a6bf] outline-none focus:border-[#5eead4]/60"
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
                    <label className="block text-sm font-medium text-[#a7b6cc]">
                      OpenAI-compatible API base URL
                      <input
                        type="url"
                        value={baseUrlDraft}
                        onChange={(event) => setBaseUrlDraft(event.target.value)}
                        placeholder="https://api.example.com/v1"
                        className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 p-2 text-[#eef3f9] placeholder:text-[#94a6bf] outline-none focus:border-[#5eead4]/60"
                      />
                    </label>
                  )}
                  <label className="block text-sm font-medium text-[#a7b6cc]">
                    Reasoning effort (where supported)
                    <select
                      value={profile?.effort || 'medium'}
                      onChange={(event) => void updateProfile({ effort: event.target.value })}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-white/5 p-2 text-[#eef3f9] outline-none focus:border-[#5eead4]/60"
                      disabled={isSaving}
                    >
                      <option value="low" className="text-slate-800">Low</option>
                      <option value="medium" className="text-slate-800">Medium</option>
                      <option value="high" className="text-slate-800">High</option>
                    </select>
                  </label>
                  <button
                    onClick={() => void updateProfile({
                      model: modelDraft.trim(),
                      ...(profile?.provider === 'custom' ? { customBaseUrl: baseUrlDraft.trim() } : {}),
                    })}
                    disabled={isSaving || !modelDraft.trim() || (profile?.provider === 'custom' && !baseUrlDraft.trim())}
                    className="w-full rounded-lg bg-gradient-to-r from-[#2dd4bf] to-[#0d8f84] px-3 py-2 text-sm font-semibold text-white shadow-lg shadow-[#2dd4bf]/25 transition hover:brightness-110 disabled:opacity-50"
                  >
                    {isSaving ? 'Saving…' : 'Save provider settings'}
                  </button>

                  {profile?.provider && (
                    <form onSubmit={saveProviderKey} className="space-y-2 border-t border-white/10 pt-4">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-[#d6e0ec]">
                          {AI_PROVIDERS.find(({ id }) => id === profile.provider)?.keyLabel || 'Provider API key'}
                        </h4>
                        {profile.configuredProviders?.includes(profile.provider) && (
                          <span className="flex items-center gap-1 text-xs text-emerald-300">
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
                        className="w-full rounded-lg border border-white/15 bg-white/5 p-2 text-sm text-[#eef3f9] placeholder:text-[#94a6bf] outline-none focus:border-[#5eead4]/60"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={isSaving || !keyDraft.trim()}
                          className="flex-1 rounded-lg bg-gradient-to-r from-[#2dd4bf] to-[#0d8f84] px-3 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                        >
                          Save key
                        </button>
                        {profile.configuredProviders?.includes(profile.provider) && (
                          <button
                            type="button"
                            onClick={() => void removeProviderKey()}
                            disabled={isSaving}
                            className="rounded-lg border border-white/20 px-3 py-2 text-sm text-[#d6e0ec] hover:bg-white/10"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-[#94a6bf]">
                        Your key is encrypted before storage, sent only to your selected provider, and never shown again.
                      </p>
                    </form>
                  )}
                  <p className="text-xs text-[#94a6bf]">
                    AI chat, quizzes, assignment reviews, and memory extraction use your selected provider key. Chat messages are saved in private threads; useful details may also be saved as memories.
                  </p>
                </div>
              ) : panel === 'memories' ? (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h3 className="font-display font-bold text-white">Saved memories</h3>
                      <p className="text-xs text-[#94a6bf]">Only used to personalize your conversations.</p>
                    </div>
                    <button onClick={() => setPanel(null)} className="feham-ai-icon-btn" aria-label="Close memories">
                      <X size={16} />
                    </button>
                  </div>
                  {isLoadingPanel ? (
                    <div className="flex justify-center py-4"><Loader2 className="animate-spin text-[#2dd4bf]" size={20} /></div>
                  ) : memories.length ? (
                    <div className="space-y-2">
                      {memories.map((memory) => (
                        <div key={memory.id} className="flex items-start gap-2 rounded-lg border border-white/10 bg-white/5 p-3 text-sm">
                          <p className="flex-1 whitespace-pre-wrap text-[#d6e0ec]">{memory.memory}</p>
                          <button
                            onClick={() => void deleteMemory(memory.id)}
                            className="text-[#94a6bf] hover:text-red-400"
                            aria-label="Delete memory"
                            title="Delete memory"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() => void deleteAllMemories()}
                        className="mt-2 text-sm font-medium text-red-400 hover:text-red-300"
                      >
                        Delete all memories
                      </button>
                    </div>
                  ) : (
                    <p className="rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-[#94a6bf]">
                      No saved memories yet. The assistant may save useful details from your chats.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div>
                      <h3 className="font-display font-bold text-white">Previous chats</h3>
                      <p className="text-xs text-[#94a6bf]">Saved conversations from your account.</p>
                    </div>
                    <button onClick={() => setPanel(null)} className="feham-ai-icon-btn" aria-label="Close chat history">
                      <X size={16} />
                    </button>
                  </div>
                  {isLoadingThreads || isLoadingThread ? (
                    <div className="flex justify-center py-4"><Loader2 className="animate-spin text-[#2dd4bf]" size={20} /></div>
                  ) : threads.length ? (
                    <div className="space-y-2">
                      {threads.map((thread) => (
                        <div key={thread._id} className={`feham-ai-thread ${thread._id === threadId ? 'is-current' : ''}`}>
                          {renaming?.id === thread._id ? (
                            <form
                              className="feham-ai-thread-rename"
                              onSubmit={(event) => { event.preventDefault(); void renameThread(); }}
                            >
                              <input
                                autoFocus
                                value={renaming.title}
                                maxLength={80}
                                aria-label="Chat name"
                                onChange={(event) => setRenaming({ id: thread._id, title: event.target.value })}
                                onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); setRenaming(null); } }}
                              />
                              <button type="submit" aria-label="Save name" title="Save"><Check size={15} /></button>
                              <button type="button" aria-label="Cancel rename" title="Cancel" onClick={() => setRenaming(null)}><X size={15} /></button>
                            </form>
                          ) : (
                          <>
                          <button
                            type="button"
                            onClick={() => void openThread(thread._id)}
                            disabled={isLoadingThread || isDeleting}
                            className="feham-ai-thread-open"
                          >
                            <span className="flex items-center gap-2 text-sm font-medium text-[#eef3f9]">
                              <span className="truncate">{thread.title}</span>
                              {busyChats.has(thread._id) && (
                                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-normal text-[#5eead4]" title="A reply is still being written in this chat">
                                  <Loader2 className="animate-spin" size={12} /> Working
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block text-xs text-[#94a6bf]">
                              {new Date(thread.updatedAt).toLocaleDateString()}
                            </span>
                          </button>
                          {confirmDelete === thread._id ? (
                            <span className="feham-ai-thread-confirm">
                              <button type="button" className="is-danger" disabled={isDeleting} onClick={() => void deleteThreads(thread._id)}>
                                {isDeleting ? <Loader2 size={13} className="animate-spin" /> : 'Delete'}
                              </button>
                              <button type="button" disabled={isDeleting} onClick={() => setConfirmDelete(null)}>Cancel</button>
                            </span>
                          ) : (
                            <>
                            <button
                              type="button"
                              className="feham-ai-thread-del is-edit"
                              aria-label={`Rename chat ${thread.title}`}
                              title="Rename this chat"
                              disabled={busyChats.has(thread._id) || isDeleting}
                              onClick={() => { setConfirmDelete(null); setRenaming({ id: thread._id, title: thread.title }); }}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="feham-ai-thread-del"
                              aria-label={`Delete chat ${thread.title}`}
                              title="Delete this chat"
                              disabled={busyChats.has(thread._id) || isDeleting}
                              onClick={() => setConfirmDelete(thread._id)}
                            >
                              <Trash2 size={15} />
                            </button>
                            </>
                          )}
                          </>
                          )}
                        </div>
                      ))}
                      {confirmDelete === 'all' ? (
                        <div className="feham-ai-clear-confirm" role="alert">
                          <p>{threads.length === 1 ? 'Delete this chat?' : `Delete all ${threads.length} chats?`} This cannot be undone. Saved Workspace items stay.</p>
                          <span>
                            <button type="button" className="is-danger" disabled={isDeleting} onClick={() => void deleteThreads('all')}>
                              {isDeleting ? <Loader2 size={13} className="animate-spin" /> : 'Yes, delete all'}
                            </button>
                            <button type="button" disabled={isDeleting} onClick={() => setConfirmDelete(null)}>Cancel</button>
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="feham-ai-clear-all"
                          disabled={busyChats.size > 0 || isDeleting}
                          onClick={() => setConfirmDelete('all')}
                        >
                          <Trash2 size={14} /> Clear all history
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-white/10 bg-white/5 p-3 text-sm text-[#94a6bf]">No previous chats yet.</p>
                  )}
                  <button
                    onClick={startNewChat}
                    className="mt-3 w-full rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#1e3150] px-3 py-2 text-sm font-semibold text-white transition hover:brightness-110"
                  >
                    New chat
                  </button>
                </div>
              )}
            </div>
          )}

          {error && (
            <div role="alert" className="mx-3 mt-3 flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/15 px-3 py-2 text-sm text-red-200">
              <span className="flex-1">{error}</span>
              <button className="font-semibold text-red-200 hover:text-white" onClick={() => setError('')} aria-label="Dismiss error">×</button>
            </div>
          )}

          {isQuizMode && (
            <div className="feham-ai-quiz-banner">
              Attachments, web search, connected-app tools, and task skills are disabled during an active quiz.
            </div>
          )}

          <div className="feham-ai-body">
            {messages.length === 0 && (
              <div className="feham-ai-suggest">
                <div className="mb-3 flex flex-col items-center text-center">
                  <span className="feham-ai-mark is-lg mb-2" aria-hidden="true">
                    <img src="/feham-ai-bot-face.png" alt="" />
                  </span>
                  <p className="font-display text-base font-bold text-white">
                    Assalam-o-Alaikum{authUser?.name ? `, ${authUser.name.split(' ')[0]}` : ''}! 👋
                  </p>
                  <span className="feham-ai-role is-lg mt-1.5"><RoleIcon size={12} aria-hidden="true" /> {chatRole.badge}</span>
                  <p className="mt-2 text-sm text-[#a7b6cc]">{chatRole.greeting}</p>
                </div>
                <ul className="feham-ai-scope" aria-label="What I can do">
                  {chatRole.can.map(({ icon: Icon, text }) => (
                    <li key={text}><Icon size={14} aria-hidden="true" /><span>{text}</span></li>
                  ))}
                </ul>
                <p className="feham-ai-limit">{chatRole.limit}</p>
                <p className="feham-ai-suggest-title">Try asking</p>
                <div className="feham-ai-chips">
                  {chatRole.starters.map(({ icon: Icon, text }) => (
                    <button
                      key={text}
                      type="button"
                      onClick={() => {
                        setInput(text);
                        window.requestAnimationFrame(() => inputRef.current?.focus());
                      }}
                    >
                      <Icon size={16} />
                      <span>{text}</span>
                    </button>
                  ))}
                </div>
                <div className="flex justify-center">
                  <span className="feham-ai-brand"><img src="/feham-logo.png" alt="" /> FEHAM UNIVERSITY AI</span>
                </div>
              </div>
            )}
            {messages.map((message, index) => {
              const activeAssistant = isStreaming && index === messages.length - 1;
              const hasThinking = Boolean(message.thinking?.trim());
              const hasActivity = Boolean(message.activity);
              const isThinkingExpanded = expandedThinkingIndex === index;
              const showProgress = message.role === 'assistant'
                && (hasThinking || hasActivity || activeAssistant || (message.thinkingStatus && message.thinkingStatus !== 'unavailable'));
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
                className={`feham-ai-row ${message.role === 'user' ? 'is-user' : 'is-bot'}`}
              >
                {message.role !== 'user' && (
                  <span className="feham-ai-bubble-avatar" aria-hidden="true">
                    <img src="/feham-ai-bot-face.png" alt="" />
                  </span>
                )}
                <div
                  className={message.role === 'user'
                    ? 'feham-ai-bubble'
                    : 'feham-ai-reply relative max-w-[88%] rounded-2xl rounded-bl-md px-3.5 py-3'}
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
                {message.content && (message.role === 'assistant'
                  ? <MarkdownPreview content={message.content} compact />
                  : <p className="whitespace-pre-wrap text-sm">{message.content}</p>)}
                {message.role === 'assistant' && authUser?.role === 'Admin' && !activeAssistant && (
                  <ChatReportActions text={message.content} />
                )}
                <EducationalImageCard
                  key={message.imageUrl || 'image-pending'}
                  imageUrl={message.imageUrl}
                  caption={message.imageCaption}
                  loading={message.imageStatus === 'generating'}
                />
                {message.quizzes?.map((quiz) => (
                  <div key={quiz.id} className="mt-3 rounded-xl border border-teal-200 bg-white p-3">
                    <p className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <Check size={14} /> Quiz created
                    </p>
                    <p className="mt-1 text-sm font-medium text-slate-800">{quiz.title}</p>
                    <p className="text-xs text-slate-500">{quiz.questionCount} questions</p>
                    {quiz.accessCode && (
                      <p className="mt-1 text-xs text-slate-600">Teacher access code: <strong>{quiz.accessCode}</strong></p>
                    )}
                    <a href={quiz.path} className="mt-2 inline-block text-sm font-medium text-teal-700 underline">
                      Open quiz
                    </a>
                  </div>
                ))}
                {message.role === 'assistant' && (
                  <SubAgentPills subagents={message.subagents} onOpen={setInspectedRunId} onStatus={updateSubagentStatus} />
                )}
                {message.role === 'assistant' && message.adminProposals?.map((proposal) => (
                  <AdminProposalCard key={proposal.id} proposal={proposal} />
                ))}
                {message.role === 'assistant' && message.emailDraft && (
                  <EmailDraftCard
                    draft={message.emailDraft}
                    canSend={!activeAssistant && Number.isInteger(message.threadIndex)}
                    onSend={(reviewed) => sendEmailDraft(message, index, reviewed)}
                  />
                )}
                <MessageArtifacts
                  refs={message.role === 'user' ? message.pinnedArtifacts : message.artifacts}
                  kind={message.role === 'user' ? 'pinned' : 'saved'}
                  onOpen={setPreviewId}
                  onDark={message.role === 'user'}
                />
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
                  <span className="feham-ai-typing" role="status" aria-label="Feham AI is typing"><i /><i /><i /></span>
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
                        className="block truncate text-xs text-teal-700 underline"
                      >
                        {source.title}
                      </a>
                    ))}
                  </div>
                )}
                {message.role === 'assistant' && !activeAssistant && Number.isInteger(message.threadIndex)
                  && (message.content?.trim() || message.imageUrl) && (saveDraft?.index === index ? (
                  <form
                    onSubmit={(event) => void saveToWorkspace(event, message, index)}
                    className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-white p-2"
                  >
                    <label className="block text-xs font-medium text-slate-600">
                      Title
                      <input
                        value={saveDraft.title}
                        onChange={(event) => setSaveDraft((draft) => ({ ...draft, title: event.target.value }))}
                        maxLength={160}
                        autoFocus
                        className="mt-1 w-full rounded border border-slate-300 px-2 py-1 text-sm"
                      />
                    </label>
                    <label className="block text-xs font-medium text-slate-600">
                      Type
                      <select
                        value={saveDraft.type}
                        onChange={(event) => setSaveDraft((draft) => ({ ...draft, type: event.target.value }))}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm"
                      >
                        {SAVE_TYPES.filter((type) => type !== 'diagram' || message.imageUrl).map((type) => (
                          <option key={type} value={type}>{TYPE_LABELS[type]}</option>
                        ))}
                      </select>
                    </label>
                    {saveDraft.error && <p role="alert" className="text-xs text-red-600">{saveDraft.error}</p>}
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={saveDraft.saving}
                        className="flex-1 rounded bg-teal-600 px-2 py-1 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        {saveDraft.saving ? 'Saving…' : 'Save to Workspace'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSaveDraft(null)}
                        className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openSaveForm(message, index)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-teal-700"
                    >
                      <BookmarkPlus size={13} /> Save to Workspace
                    </button>
                    {message.savedNote && <span role="status" className="text-xs text-emerald-700">{message.savedNote}</span>}
                  </div>
                ))}
                </div>
              </div>
              );
            })}
            {(queuesRef.current.get(viewKey) || []).map((job, position) => (
              <div key={job.id} className="ml-auto max-w-[85%] rounded-2xl border border-dashed border-[#2dd4bf]/40 bg-[#2dd4bf]/10 px-3 py-2 text-sm text-[#e7f5f2]">
                <div className="flex items-center justify-between gap-3 text-xs text-[#86ada6]">
                  <span className="inline-flex items-center gap-1">
                    <Clock size={12} /> Queued{position ? ` (#${position + 1})` : ''}: sends when the current reply finishes
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelQueued(job.id)}
                    className="rounded p-0.5 hover:bg-white/10"
                    aria-label="Remove this queued message"
                    title="Remove from queue"
                  >
                    <X size={12} />
                  </button>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words">{job.messageText}</p>
                {job.attachments.length > 0 && (
                  <p className="mt-1 text-xs text-[#86ada6]">{job.attachments.map((file) => file.name).join(', ')}</p>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={sendMessage} className="feham-ai-composer">
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {attachments.map((file, index) => (
                  <span key={`${file.name}-${index}`} className="flex max-w-full items-center gap-1 rounded-lg border border-white/12 bg-white/8 px-2 py-1 text-xs text-[#d6e0ec]">
                    {file.type.startsWith('image/') ? <Image size={13} /> : <FileText size={13} />}
                    <span className="max-w-40 truncate">{file.name}</span>
                    <button type="button" onClick={() => removeAttachment(index)} aria-label={`Remove ${file.name}`}>
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <PinnedChips
              pins={pinned}
              onOpen={setPreviewId}
              onRemove={(id) => setPinned((current) => current.filter((pin) => pin.id !== id))}
            />
            {isQuizMode && pinned.length > 0 && (
              <p className="text-xs text-amber-300">Pinned items are not used while a quiz is active.</p>
            )}
            {(webSearch || appTools) && (
              <div className="flex gap-2">
                {webSearch && <button type="button" onClick={() => setWebSearch(false)} className="rounded-full border border-[#2dd4bf]/30 bg-[#2dd4bf]/15 px-2.5 py-1 text-xs font-semibold text-[#5eead4]">Web search ×</button>}
                {appTools && <button type="button" onClick={() => setAppTools(false)} className="rounded-full border border-emerald-400/30 bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-200">Connected apps ×</button>}
              </div>
            )}
            <div className="relative">
              {slashMenuOpen && filteredActions.length > 0 && (
                <div className="absolute bottom-full left-0 z-10 mb-2 w-full overflow-hidden rounded-xl border border-white/12 bg-[#16263f] shadow-xl">
                  {filteredActions.map((action) => (
                    <button
                      key={action.command}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => runSlashAction(action.command)}
                      disabled={isQuizMode && action.command !== '/memory'}
                      className="flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-white/8 disabled:opacity-50"
                    >
                      <span className="mt-0.5 rounded bg-white/10 px-1.5 py-0.5 text-xs font-mono text-[#5eead4]">{action.command}</span>
                      <span>
                        <span className="block text-sm font-medium text-[#eef3f9]">{action.label}</span>
                        <span className="block text-xs text-[#94a6bf]">{action.description}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {mentionOpen && (
                <MentionMenu
                  query={mention.query}
                  results={mentionSearch.results}
                  loading={mentionSearch.loading}
                  error={mentionSearch.error}
                  activeIndex={mentionIndex}
                  onHover={setMentionIndex}
                  onPick={pinArtifact}
                  onBrowse={() => setIsWorkspaceOpen(true)}
                  pinnedIds={pinned.map(({ id }) => id)}
                />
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
              <div className="feham-ai-input-row">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isQuizMode}
                className="feham-ai-wand"
                aria-label="Attach files"
                title="Attach files"
              >
                <Paperclip size={18} />
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={startMention}
                disabled={isQuizMode}
                className="feham-ai-wand"
                aria-label="Pin a Workspace item"
                title="Pin a Workspace item (@)"
              >
                <AtSign size={18} />
              </button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  updateMention(event.target.value, event.target.selectionStart);
                }}
                onSelect={(event) => updateMention(event.currentTarget.value, event.currentTarget.selectionStart)}
                onBlur={() => window.setTimeout(() => setMention(null), 150)}
                aria-controls={mentionOpen ? 'workspace-mention-menu' : undefined}
                aria-activedescendant={mentionOpen && mentionSearch.results.length ? `workspace-mention-${mentionIndex}` : undefined}
                onKeyDown={(event) => {
                  if (mentionOpen && handleMentionKey(event)) return;
                  if (event.key === 'Enter' && !event.shiftKey && !slashMenuOpen) {
                    event.preventDefault();
                    void sendMessage(event);
                  }
                  if (event.key === 'Escape' && slashMenuOpen) setInput('');
                }}
                placeholder={isStreaming ? 'Type your next message: it sends when this reply finishes…' : 'Message Feham AI…'}
                title="Type / for options, @ to pin a Workspace item. Shift + Enter for a new line."
                rows={1}
                className="feham-ai-textarea"
              />
              <button
                type="button"
                onClick={() => setIsContextPopoverOpen((open) => !open)}
                aria-label="Show context usage"
                aria-expanded={isContextPopoverOpen}
                title="Context usage"
                className="feham-ai-wand"
              >
                <svg
                  viewBox="0 0 24 24"
                  className={`h-7 w-7 ${contextUsage.compacting ? 'animate-pulse' : ''}`}
                  role="img"
                  aria-label={`${Math.round(contextPercentage)}% context used`}
                >
                  <circle cx="12" cy="12" r="9" fill="none" stroke="#e2e8f0" strokeWidth="2.5" />
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    fill="none"
                    stroke={ringColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={`${2 * Math.PI * 9}`}
                    strokeDashoffset={`${2 * Math.PI * 9 * (1 - contextPercentage / 100)}`}
                    transform="rotate(-90 12 12)"
                  />
                </svg>
              </button>
              <button
                type="submit"
                disabled={(!input.trim() && attachments.length === 0 && (isQuizMode || !pinned.length)) || slashMenuOpen}
                className="feham-ai-send"
                aria-label={isStreaming ? 'Queue message' : 'Send message'}
                title={isStreaming ? 'Queue: sends when the current reply finishes' : 'Send'}
              >
                {isStreaming
                  ? (input.trim() || attachments.length ? <Clock size={18} /> : <Loader2 className="animate-spin" size={18} />)
                  : <Send size={18} />}
              </button>
              </div>
              {isContextPopoverOpen && (
                <div className="absolute bottom-full right-0 z-30 mb-2 w-72 rounded-xl border border-white/12 bg-[#16263f] p-4 text-[#d6e0ec] shadow-xl">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">Context window</p>
                      <p className="mt-1 text-xs text-[#94a6bf]">
                        {formatTokenCount(contextUsage.usedTokens)} / 400k tokens ({contextPercentage.toFixed(1)}%)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsContextPopoverOpen(false)}
                      aria-label="Close context usage"
                      className="text-[#94a6bf] hover:text-white"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${contextPercentage}%`, backgroundColor: ringColor }}
                    />
                  </div>
                  <dl className="mt-3 space-y-2 text-xs">
                    <div className="flex justify-between gap-3">
                      <dt>System + Memory</dt>
                      <dd className="font-medium text-[#eef3f9]">{formatTokenCount(contextUsage.systemAndMemoryTokens)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>Compacted Summary</dt>
                      <dd className="font-medium text-[#eef3f9]">{formatTokenCount(contextUsage.summaryTokens)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>Recent Messages ({contextUsage.recentMessageCount})</dt>
                      <dd className="font-medium text-[#eef3f9]">{formatTokenCount(contextUsage.recentMessagesTokens)}</dd>
                    </div>
                  </dl>
                  <p className="mt-3 border-t border-white/10 pt-2 text-xs text-[#94a6bf]">{contextStatus}</p>
                  {contextUsage.compactionError && (
                    <p role="alert" className="mt-2 text-xs text-rose-300">{contextUsage.compactionError}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => void compactNow()}
                    disabled={!threadId || isStreaming || isManualCompacting || contextUsage.compacting}
                    className="mt-3 w-full rounded-lg bg-gradient-to-r from-[#2dd4bf] to-[#0d8f84] px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                  >
                    {isManualCompacting || contextUsage.compacting ? 'Compacting…' : 'Compact now'}
                  </button>
                </div>
              )}
            </div>
          </form>
        </section>
      )}

      {inspectedRunId && (
        <SubAgentInspector
          runId={inspectedRunId}
          onClose={() => setInspectedRunId(null)}
          onOpenArtifact={(id) => setPreviewId(id)}
        />
      )}

      {previewId && !isWorkspaceOpen && (
        <ArtifactPreview
          artifactId={previewId}
          onClose={() => setPreviewId(null)}
          onChanged={workspaceItemChanged}
          onDeleted={workspaceItemDeleted}
          onOpenChat={openSourceChat}
          onPin={isQuizMode ? undefined : pinArtifact}
          showWorkspaceLink
        />
      )}
    </>
  );
}
