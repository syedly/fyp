import { useEffect, useState } from 'react';
import { StructureFilters, Toolbar } from '../admin/AcademicUI';
import { fetchLookups } from '../../lib/academicStore';

const EMPTY = { facultyId: '', departmentId: '', programId: '', semesterId: '', search: '' };

/** The filters of the office's class lists; the search waits until typing stops. `query` is what the list asks for. */
export function useClassFilters() {
  const [filters, setFilters] = useState(EMPTY);
  const [typed, setTyped] = useState('');
  const [lookups, setLookups] = useState({});
  useEffect(() => { fetchLookups().then(setLookups).catch(() => {}); }, []);
  useEffect(() => { const id = setTimeout(() => setFilters((f) => (f.search === typed.trim() ? f : { ...f, search: typed.trim() })), 350); return () => clearTimeout(id); }, [typed]);
  return { filters, setFilters, typed, setTyped, lookups, filtered: Object.values(filters).some(Boolean) };
}

export function ClassFilters({ state, placeholder }) {
  const { filters, setFilters, typed, setTyped, lookups } = state;
  return (
    <Toolbar
      search={typed}
      setSearch={setTyped}
      searchPlaceholder={placeholder}
      filters={(
        <>
          <select className="feham-field" aria-label="Term" value={filters.semesterId} onChange={(e) => setFilters({ ...filters, semesterId: e.target.value })}>
            <option value="">Running terms</option>
            {(lookups.semesters || []).map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
          </select>
          <StructureFilters lookups={lookups} value={filters} onChange={setFilters} />
        </>
      )}
    />
  );
}
