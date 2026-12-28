import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Building2, GraduationCap, Library, Search, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiJSON } from '../../lib/api';
import { TAB_PERMS } from '../../lib/permissions';
import * as academic from '../../lib/academicStore';

const PER_GROUP = 5;
const join = (parts) => parts.filter(Boolean).join(' · ');
const nameOf = (v) => (v && typeof v === 'object' ? v.name : '');
const tabLink = (tab, q) => `/admin/structure?${new URLSearchParams({ tab, q })}`;

/** What can be searched: [group, TAB_PERMS page the admin needs, icon, loader → rows]. The server checks access again. */
const SOURCES = [
  ['Students & teachers', '/admin/people-lookup', User, (q) => apiJSON(`/admin-ai/people?${new URLSearchParams({ q, limit: String(PER_GROUP) })}`)
    .then((d) => (d.items || []).map((p) => ({
      id: p._id,
      title: p.name,
      detail: p.role === 'Student' ? join(['Student', p.rollNumber, p.program]) : join([p.role, p.facultyId || p.employeeId, p.department]),
      to: p.reportPage,
    })))],
  ['Courses', '/admin/courses', BookOpen, (q) => academic.listCatalogCourses({ search: q, limit: PER_GROUP })
    .then((d) => (d.items || []).map((c) => ({ id: c._id, title: c.title, detail: join([c.code, nameOf(c.departmentId)]), to: `/admin/courses/${c._id}` })))],
  ['Degree programs', '/admin/programs', GraduationCap, (q) => academic.listPrograms({ search: q, limit: PER_GROUP })
    .then((d) => (d.items || []).map((p) => ({ id: p._id, title: p.name, detail: join([p.code, nameOf(p.departmentId)]), to: tabLink('programs', p.name) })))],
  ['Departments', '/admin/departments', Library, (q) => academic.listDepartments({ search: q, limit: PER_GROUP })
    .then((d) => (d.items || []).map((x) => ({ id: x._id, title: x.name, detail: join([x.code, nameOf(x.facultyId)]), to: tabLink('departments', x.name) })))],
  ['Faculties', '/admin/faculties', Building2, (q) => academic.listFaculties({ search: q, limit: PER_GROUP })
    .then((d) => (d.items || []).map((x) => ({ id: x._id, title: x.name, detail: x.code || '', to: tabLink('faculties', x.name) })))],
];

/** The search box in the admin top bar: people, courses and the university structure, limited to what the admin may open. */
export default function AdminQuickSearch() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ q: '', groups: [], failed: false }); // results of the last finished search
  const [cursor, setCursor] = useState(0);
  const [enterAt, setEnterAt] = useState(''); // Enter was pressed before the results came
  const box = useRef(null);
  const input = useRef(null);
  const latest = useRef(0);

  const q = query.trim();
  const searching = q.length >= 2 && state.q !== q;

  useEffect(() => {
    if (q.length < 2) { latest.current += 1; setState({ q: '', groups: [], failed: false }); return undefined; }
    const timer = window.setTimeout(async () => {
      const id = ++latest.current;
      const allowed = SOURCES.filter(([, page]) => can(...TAB_PERMS[page]));
      const answers = await Promise.allSettled(allowed.map(([, , , load]) => load(q)));
      if (id !== latest.current) return;
      setCursor(0);
      setState({
        q,
        groups: allowed.map(([title, , Icon], i) => ({ title, Icon, rows: (answers[i].value || []).slice(0, PER_GROUP) })).filter((g) => g.rows.length),
        failed: answers.length > 0 && answers.every((a) => a.status === 'rejected'),
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [q, can]);

  const rows = useMemo(() => state.groups.flatMap((g) => g.rows), [state]);

  function go(row) {
    setOpen(false);
    setQuery('');
    setEnterAt('');
    input.current?.blur();
    navigate(row.to);
  }

  useEffect(() => {
    if (enterAt && enterAt === state.q && enterAt === q) {
      setEnterAt('');
      if (rows[0]) go(rows[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enterAt, state, q]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function onKeyDown(e) {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      if (rows.length) setCursor((c) => (c + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    }
  }
  function onSubmit(e) {
    e.preventDefault();
    if (q.length < 2) return;
    setOpen(true);
    if (searching) setEnterAt(q);
    else if (rows[cursor]) go(rows[cursor]);
  }

  const showPanel = open && q.length > 0;
  return (
    <form
      ref={box}
      className="tdash-search aqs"
      role="search"
      onSubmit={onSubmit}
      onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
    >
      <Search className="w-4 h-4" aria-hidden="true" />
      <label className="sr-only" htmlFor="adash-search">Search students, teachers, courses and departments</label>
      <input
        ref={input}
        id="adash-search"
        role="combobox"
        aria-expanded={showPanel}
        aria-controls="adash-search-results"
        aria-activedescendant={showPanel && !searching && rows[cursor] ? `aqs-${rows[cursor].id}` : undefined}
        autoComplete="off"
        maxLength={80}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setEnterAt(''); }}
        onKeyDown={onKeyDown}
        placeholder="Search students, faculty, courses…"
      />
      {showPanel && (
        <div className="aqs-panel" id="adash-search-results" role="listbox" aria-label="Search results">
          {q.length < 2 && <p className="aqs-note">Type at least 2 characters.</p>}
          {searching && <p className="aqs-note" role="status">Searching…</p>}
          {q.length >= 2 && !searching && state.failed && <p className="aqs-note" role="alert">The search did not work. Please try again.</p>}
          {q.length >= 2 && !searching && !state.failed && rows.length === 0 && <p className="aqs-note" role="status">Nothing found for “{q}”.</p>}
          {!searching && state.groups.map(({ title, Icon, rows: list }) => (
            <div key={title} role="group" aria-label={title}>
              <p className="aqs-group">{title}</p>
              {list.map((r) => {
                const on = rows[cursor]?.id === r.id;
                return (
                  <button
                    key={r.id}
                    id={`aqs-${r.id}`}
                    type="button"
                    role="option"
                    aria-selected={on}
                    tabIndex={-1}
                    className={`aqs-row ${on ? 'is-on' : ''}`}
                    onMouseEnter={() => setCursor(rows.indexOf(r))}
                    onClick={() => go(r)}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span><strong>{r.title}</strong>{r.detail && <em>{r.detail}</em>}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </form>
  );
}
