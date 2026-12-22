/**
 * Searchable multi-select with checkboxes and removable chips.
 * options: [{ value, label, group?, hint? }]. With `creatable`, a typed value that is not in the list can be added.
 * `onRemove(value)` may return false to keep the value (e.g. after the user cancels a confirmation).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export default function MultiSelect({
  options = [], value = [], onChange, onRemove, placeholder = 'Select…', searchPlaceholder = 'Search…',
  creatable = false, onCreate, emptyText = 'Nothing to choose from', disabled = false, label,
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef(null);
  const input = useRef(null);
  const listId = useId();
  const selected = useMemo(() => new Set(value.map(String)), [value]);
  const byValue = useMemo(() => new Map(options.map((o) => [String(o.value), o])), [options]);

  useEffect(() => {
    if (!open) return undefined;
    function away(e) { if (box.current && !box.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);

  const needle = q.trim().toLowerCase();
  const shown = options.filter((o) => !needle || `${o.label} ${o.group || ''} ${o.hint || ''}`.toLowerCase().includes(needle));
  const exact = options.some((o) => o.label.toLowerCase() === needle) || value.some((v) => String(v).toLowerCase() === needle);
  const canCreate = creatable && needle.length >= 2 && !exact;

  function remove(v) {
    if (onRemove && onRemove(v) === false) return;
    onChange(value.filter((x) => String(x) !== String(v)));
  }
  function toggle(v) {
    if (selected.has(String(v))) remove(v);
    else onChange([...value, v]);
  }
  async function create() {
    const name = q.trim().replace(/\s+/g, ' ');
    if (!name) return;
    const created = onCreate ? await onCreate(name) : name;
    if (created) onChange([...value, created]);
    setQ('');
  }

  let lastGroup = null;
  return (
    <div className={`msel ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''}`} ref={box}>
      <div
        className="msel-control"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label || placeholder}
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
          if (e.key === 'Escape') setOpen(false);
        }}
      >
        {value.length ? (
          <span className="msel-chips">
            {value.map((v) => {
              const o = byValue.get(String(v));
              return (
                <span key={String(v)} className="msel-chip">
                  {o?.label || String(v)}
                  {!disabled && (
                    <button type="button" aria-label={`Remove ${o?.label || v}`} onClick={(e) => { e.stopPropagation(); remove(v); }}>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              );
            })}
          </span>
        ) : <span className="msel-placeholder">{placeholder}</span>}
        <ChevronDown className="msel-caret w-4 h-4" aria-hidden="true" />
      </div>

      {open && (
        <div className="msel-pop">
          <div className="msel-search">
            <Search className="w-4 h-4" aria-hidden="true" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter') { e.preventDefault(); if (canCreate) create(); }
              }}
            />
          </div>
          <ul className="msel-list" id={listId} role="listbox" aria-multiselectable="true">
            {shown.map((o) => {
              const head = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group || lastGroup;
              const on = selected.has(String(o.value));
              return [
                head && <li key={`g-${head}`} className="msel-group" role="presentation">{head}</li>,
                <li key={String(o.value)} role="option" aria-selected={on}>
                  <button type="button" className={`msel-option ${on ? 'is-on' : ''}`} onClick={() => toggle(o.value)}>
                    <span className="msel-check" aria-hidden="true">{on && <Check className="w-3 h-3" />}</span>
                    <span className="msel-text">{o.label}{o.hint && <small>{o.hint}</small>}</span>
                  </button>
                </li>,
              ];
            })}
            {!shown.length && !canCreate && <li className="msel-empty">{needle ? 'No match' : emptyText}</li>}
            {canCreate && (
              <li>
                <button type="button" className="msel-option msel-create" onClick={create}>
                  <Plus className="w-4 h-4" aria-hidden="true" /> Add “{q.trim()}”
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
