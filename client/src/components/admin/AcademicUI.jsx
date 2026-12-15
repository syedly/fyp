import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Search, X } from 'lucide-react';
import AdminDashLayout from '../AdminDashLayout';
import { EmptyState, ErrorState, LoadingState } from '../ui';

export function AcademicShell({ children, rightPanel = false }) {
  return (
    <AdminDashLayout rightPanel={rightPanel} bodyClassName="afac-body">
      <div className="afac acad">{children}</div>
    </AdminDashLayout>
  );
}

export function PageHead({ title, subtitle, actions }) {
  return (
    <div className="tdash-page-head afac-head">
      <div className="afac-head-copy">
        <h1 className="tdash-page-title">{title}</h1>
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

export function RowActions({ children }) {
  return <div className="afac-row-actions">{children}</div>;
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
