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
  if (!message?.text) return null;
  const bad = message.tone === 'error';
  return <p className={`afac-toast${bad ? ' is-error' : ''}`} role={bad ? 'alert' : 'status'}>{message.text}</p>;
}

export function useFlash() {
  const [toast, setToast] = useState(null); // { text, tone }
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  /** Shows a message on the page; tone 'error' for something that did not work: red, and longer in sight. */
  function flash(msg, tone = 'ok') {
    setToast({ text: msg, tone });
    // The toast is on the page, behind an open form: the form shows the message itself (see Modal).
    window.dispatchEvent(new CustomEvent('feham:flash', { detail: msg }));
    window.clearTimeout(timer.current); // an earlier message must not take this one away
    timer.current = window.setTimeout(() => setToast(null), tone === 'error' ? 6000 : 2800);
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

/** filtered: a search or filter is on, so an empty list means "nothing matches", not "nothing exists". */
export function DataTable({ columns, rows, rowKey = '_id', empty, loading, filtered }) {
  if (loading) return <LoadingState text="Loading…" />;
  if (!rows?.length && filtered) return <EmptyState title="Nothing found">No record matches your search or filters. Try other words, or clear the filters.</EmptyState>;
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
  // A message sent while the form stays open (usually why it could not be saved) is shown inside the form.
  const [note, setNote] = useState('');
  const noteRef = useRef(null);
  useEffect(() => {
    const onFlash = (e) => setNote(String(e.detail || ''));
    window.addEventListener('feham:flash', onFlash);
    return () => window.removeEventListener('feham:flash', onFlash);
  }, []);
  useEffect(() => { if (note) noteRef.current?.scrollIntoView({ block: 'nearest' }); }, [note]);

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
        <div className="afac-modal-body" onSubmitCapture={() => setNote('')}>
          {note && <p ref={noteRef} className="afac-modal-note" role="alert">{note}</p>}
          {children}
        </div>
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

  if (!items.length) return <span className="tdash-muted">—</span>; // nothing this account may do here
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

const idOf = (v) => String(v?._id || v || '');

/**
 * Faculty → department → program filter selects that narrow each other: a department list shows only the
 * chosen faculty's departments, a program list only the programs of the chosen department (or faculty).
 * value: { facultyId, departmentId, programId }; onChange gets the whole new value, with stale children cleared.
 * levels: which selects to show, e.g. ['faculty', 'department'].
 */
export function StructureFilters({ lookups = {}, value, onChange, levels = ['faculty', 'department', 'program'], programLabel = (p) => p.name, allPrograms: showAllPrograms = true }) {
  const faculties = lookups.faculties || [];
  const allDepts = lookups.departments || [];
  const allPrograms = lookups.programs || [];
  const depts = value.facultyId ? allDepts.filter((d) => idOf(d.facultyId) === value.facultyId) : allDepts;
  const deptIds = new Set(depts.map((d) => idOf(d)));
  const programs = value.departmentId
    ? allPrograms.filter((p) => idOf(p.departmentId) === value.departmentId)
    : value.facultyId ? allPrograms.filter((p) => deptIds.has(idOf(p.departmentId))) : allPrograms;

  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <>
      {levels.includes('faculty') && (
        <select className="feham-field" aria-label="Faculty" value={value.facultyId || ''} onChange={(e) => set({ facultyId: e.target.value, departmentId: '', programId: '' })}>
          <option value="">All faculties</option>
          {faculties.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
        </select>
      )}
      {levels.includes('department') && (
        <select className="feham-field" aria-label="Department" value={value.departmentId || ''} onChange={(e) => set({ departmentId: e.target.value, programId: '' })}>
          <option value="">{value.facultyId ? `All departments (${depts.length})` : 'All departments'}</option>
          {depts.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
        </select>
      )}
      {levels.includes('program') && (
        <select className="feham-field" aria-label="Degree program" value={value.programId || ''} onChange={(e) => set({ programId: e.target.value })}>
          {showAllPrograms && <option value="">{value.facultyId || value.departmentId ? `All programs (${programs.length})` : 'All programs'}</option>}
          {programs.map((p) => <option key={p._id} value={p._id}>{programLabel(p)}</option>)}
        </select>
      )}
    </>
  );
}

function pageList(page, pages) {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const set = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out = [];
  [...set].sort((a, b) => a - b).forEach((n, i, arr) => {
    if (i && n - arr[i - 1] > 1) out.push(`gap-${n}`);
    out.push(n);
  });
  return out;
}

/** Numbered pager: "Showing 16–30 of 44" with ‹ 1 2 3 › buttons. */
export function Pager({ page, pages, total, limit, onPage, disabled }) {
  if (!total && pages <= 1) return null;
  const from = total ? (page - 1) * limit + 1 : 0;
  const to = Math.min(total, page * limit);
  return (
    <div className="afac-pager">
      <p>{total ? `Showing ${from}–${to} of ${total}` : `Page ${page} of ${pages}`}</p>
      <div className="afac-pager-controls">
        <button type="button" className="afac-page-btn" aria-label="Previous page" disabled={disabled || page <= 1} onClick={() => onPage(page - 1)}>‹</button>
        {pageList(page, pages).map((n) => (typeof n === 'string'
          ? <span key={n} className="afac-page-gap">…</span>
          : (
            <button key={n} type="button" className={`afac-page-btn ${n === page ? 'is-active' : ''}`} aria-current={n === page ? 'page' : undefined} disabled={disabled} onClick={() => onPage(n)}>{n}</button>
          )))}
        <button type="button" className="afac-page-btn" aria-label="Next page" disabled={disabled || page >= pages} onClick={() => onPage(page + 1)}>›</button>
      </div>
    </div>
  );
}
