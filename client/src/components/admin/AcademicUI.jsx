import { Children, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal, Plus, Search, X } from 'lucide-react';
import AdminDashLayout from '../AdminDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../ui';
import { useEmbedded } from './embed';

export function AcademicShell({ children, rightPanel = false }) {
  const embedded = useEmbedded();
  if (embedded) return <div className="acad-embedded">{children}</div>;
  return (
    <AdminDashLayout rightPanel={rightPanel} bodyClassName="afac-body">
      <div className="afac acad">{children}</div>
    </AdminDashLayout>
  );
}

export function PageHead({ title, subtitle, actions }) {
  // Inside a hub tab the hub owns the page title; the tab's own heading becomes a section heading.
  const Heading = useEmbedded() ? 'h2' : 'h1';
  return (
    <div className="tdash-page-head afac-head">
      <div className="afac-head-copy">
        <Heading className="tdash-page-title">{title}</Heading>
        {subtitle && <p className="tdash-lead">{subtitle}</p>}
      </div>
      {actions && <div className="tdash-page-actions">{actions}</div>}
    </div>
  );
}

export function Toast({ message }) {
  if (!message) return null;
  return <p className="afac-toast" role="status">{message}</p>;
}

export function useFlash() {
  const [toast, setToast] = useState('');
  function flash(msg) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2800);
  }
  return { toast, flash };
}

export function Toolbar({ search, setSearch, searchPlaceholder = 'Search…', filters, actions }) {
  return (
    <div className="afac-toolbar acad-toolbar">
      <div className="afac-search">
        <Search className="w-4 h-4" aria-hidden="true" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Search"
        />
      </div>
      <div className="acad-filters">{filters}</div>
      <div className="acad-toolbar-actions">{actions}</div>
    </div>
  );
}

export function StatusPill({ status }) {
  const s = String(status || 'Active');
  const cls = /active|enrolled|completed/i.test(s)
    ? 'is-active'
    : /archiv|inactiv|drop|cancel|suspend/i.test(s)
      ? 'is-leave'
      : 'is-active';
  return <span className={`afac-status ${cls}`}>{s}</span>;
}

export function DataTable({ columns, rows, rowKey = '_id', empty, loading }) {
  if (loading) return <LoadingState text="Loading…" />;
  if (!rows?.length) return empty || <EmptyState title="No records yet">Create the first record to get started.</EmptyState>;
  return (
    <div className="tdash-card afac-table-card overflow-x-auto p-0">
      <table className="afac-table w-full">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.className}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[rowKey] || row.id}>
              {columns.map((c) => (
                <td key={c.key} className={c.className}>
                  {c.render ? c.render(row) : row[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Modal({ title, subtitle, onClose, children, wide }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="afac-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className={`afac-modal ${wide ? 'acad-modal-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="afac-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="tdash-muted text-xs">{subtitle}</p>}
          </div>
          <button type="button" className="tdash-icon-btn sm" aria-label="Close" onClick={onClose}>
            <X className="w-4 h-4" />
          </button>
        </header>
        <div className="afac-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, required, children, className = '' }) {
  return (
    <label className={`afac-modal-grid-item ${className}`.trim()}>
      <span>{label}{required ? ' *' : ''}</span>
      {children}
    </label>
  );
}

export function FormGrid({ children }) {
  return <div className="afac-modal-grid acad-form-grid">{children}</div>;
}

export function FormActions({ onCancel, saving, submitLabel = 'Save' }) {
  return (
    <footer className="afac-modal-foot">
      <button type="button" className="tdash-btn-ghost" onClick={onCancel} disabled={saving}>Cancel</button>
      <button type="submit" className="tdash-btn-primary" disabled={saving}>
        {saving ? 'Saving…' : submitLabel}
      </button>
    </footer>
  );
}

export function PrimaryAdd({ onClick, label = 'Add' }) {
  return (
    <button type="button" className="tdash-btn-primary" onClick={onClick}>
      <Plus className="w-4 h-4" /> {label}
    </button>
  );
}

/**
 * Row buttons: the first one stays in the row, any further ones fold into a "…" menu (two buttons stay side by side).
 * The menu is a fixed-position portal so a table's horizontal scroll never clips it.
 */
export function RowActions({ children }) {
  const items = Children.toArray(children).filter(Boolean);
  const [pos, setPos] = useState(null);
  const btn = useRef(null);
  const inline = items.length <= 2 ? items : items.slice(0, 1);
  const more = items.length <= 2 ? [] : items.slice(1);

  useEffect(() => {
    if (!pos) return undefined;
    const close = () => setPos(null);
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);

  function toggle() {
    if (pos) return setPos(null);
    const r = btn.current.getBoundingClientRect();
    const w = 200;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w));
    const below = window.innerHeight - r.bottom;
    setPos(below < 60 + more.length * 38 ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  }

  return (
    <div className="afac-row-actions">
      {inline}
      {more.length > 0 && (
        <>
          <button ref={btn} type="button" className="afac-more" aria-label="More actions" aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}>
            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
          {pos && createPortal(
            <>
              <div className="afac-rowmenu-scrim" onClick={() => setPos(null)} />
              <div className="afac-rowmenu" role="menu" style={pos} onClick={() => setPos(null)}>{more}</div>
            </>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

export function selectValue(obj) {
  if (!obj) return '';
  if (typeof obj === 'string') return obj;
  return obj._id || '';
}

export function labelOf(obj, fallback = '—') {
  if (!obj) return fallback;
  if (typeof obj === 'string') return obj;
  return obj.name || obj.title || obj.code || fallback;
}

export { ErrorState, LoadingState, EmptyState };
