import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, Copy, Inbox, Loader2 } from 'lucide-react';
import BrandMark from './BrandMark';
import { useInPortal } from './portal/frame';
import { useEmbedded } from './admin/embed';

// Same nav bar as the other inner pages: back link on the left, optional title/actions on the right.
export function PageNav({ back = '/dashboard', backLabel = 'Dashboard', children, title }) {
  const inPortal = useInPortal();
  const embedded = useEmbedded();
  // Inside the portal the sidebar and top bar already give the way around: keep a slim bar with the back link (unless
  // it only goes to the dashboard), the title and the page's actions. Inside a hub tab, only the actions.
  if (inPortal || embedded) {
    const showBack = !embedded && back !== '/dashboard';
    const showTitle = !embedded && title;
    if (!showBack && !showTitle && !children) return null;
    return (
      <div className="portal-pagebar" aria-label="Page">
        <div className="portal-pagebar-start">
          {showBack && <Link to={back} className="portal-pagebar-back">← {backLabel}</Link>}
          {showTitle && <span className="portal-pagebar-title">{title}</span>}
        </div>
        {children && <div className="portal-pagebar-actions">{children}</div>}
      </div>
    );
  }
  return (
    <nav className="feham-nav" aria-label="Page">
      <div className="feham-nav-inner">
        <div className="flex items-center gap-3 min-w-0">
          <BrandMark size="sm" variant="light" className="rounded-lg" to="/dashboard" />
          <Link to={back} className="feham-nav-link">← {backLabel}</Link>
          {title && <span className="hidden md:inline text-sm font-semibold text-gray-600 truncate">{title}</span>}
        </div>
        <div className="flex flex-wrap gap-2 items-center">{children}</div>
      </div>
    </nav>
  );
}

export function LoadingState({ text = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 text-gray-500 py-16" role="status" aria-live="polite">
      <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
      <p className="text-sm font-medium">{text}</p>
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  if (!message) return null;
  return (
    <div className="feham-alert feham-alert-error" role="alert">
      <AlertTriangle className="w-5 h-5 shrink-0" />
      <div className="flex-1 text-sm font-medium">{message}</div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="feham-btn-ghost px-3 py-1.5 text-sm font-bold rounded-lg">
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className="feham-empty feham-panel">
      <div className="feham-empty-icon" aria-hidden="true">
        <Inbox className="w-5 h-5" />
      </div>
      {title && <p className="font-display font-bold text-gray-700 mb-1">{title}</p>}
      <div className="text-sm">{children}</div>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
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
    <button type="button" onClick={copy} className="feham-action feham-action-navy">
      {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

export function LiveBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-red-50 text-red-700 border border-red-200 px-2.5 py-1 rounded-full">
      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> LIVE
    </span>
  );
}

export function formatDate(value) {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

export const SOURCE_LABELS = {
  prompt: 'AI · topic',
  url: 'AI · web page',
  youtube: 'AI · YouTube',
  pdf: 'AI · PDF',
  manual: 'Manual',
};
