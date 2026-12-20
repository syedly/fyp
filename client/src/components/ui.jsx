import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, Copy, Inbox, Loader2 } from 'lucide-react';

// Same nav bar as the other inner pages: back link on the left, optional title/actions on the right.
export function PageNav({ back = '/dashboard', backLabel = 'Dashboard', children }) {
  return (
    <nav className="bg-white shadow px-4 sm:px-6 py-3 flex flex-wrap gap-x-4 gap-y-2 justify-between items-center">
      <Link to={back} className="font-bold text-blue-700">← {backLabel}</Link>
      <div className="flex flex-wrap gap-x-4 gap-y-2 items-center">
        <Link to="/workspace" className="text-sm text-gray-600 hover:text-blue-600">Workspace</Link>
        <Link to="/schedules" className="text-sm text-gray-600 hover:text-blue-600">Schedules</Link>
        {children}
      </div>
    </nav>
  );
}

export function LoadingState({ text = 'Loading...' }) {
  return (
    <div className="flex items-center justify-center gap-2 text-gray-500 py-12">
      <Loader2 className="w-5 h-5 animate-spin" /> {text}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 flex items-start gap-3 mb-4" role="alert">
      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="flex-1">{message}</div>
      {onRetry && <button onClick={onRetry} className="text-sm underline hover:no-underline">Try again</button>}
    </div>
  );
}

export function EmptyState({ children }) {
  return (
    <div className="text-gray-500 text-center py-8 flex flex-col items-center gap-2">
      <Inbox className="w-8 h-8 text-gray-300" />
      <div>{children}</div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy this:', text);
    }
  }
  return (
    <button type="button" onClick={copy} className="inline-flex items-center gap-1 border px-3 py-1 rounded text-sm hover:bg-gray-50">
      {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

export function LiveBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded">
      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> LIVE
    </span>
  );
}

export function formatDate(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

export const SOURCE_LABELS = { prompt: 'AI · topic', url: 'AI · web page', youtube: 'AI · YouTube', pdf: 'AI · PDF', manual: 'Manual' };
