import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Rows of an admin list. `loader` returns a promise of { items, total?, pages? } (or of the rows) and must be memoised (useCallback).
 * Only the newest request may fill the list: a slow older answer (fast typing, filter changes) never replaces it.
 */
export function useCrudList(loader) {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const load = useCallback(() => {
    const id = ++latest.current;
    setLoading(true);
    setError('');
    return loader()
      .then((d) => { if (id === latest.current) { setItems(Array.isArray(d) ? d : d.items || []); setMeta({ total: d.total || 0, pages: d.pages || 1 }); } })
      .catch((e) => { if (id === latest.current) setError(e.message); })
      .finally(() => { if (id === latest.current) setLoading(false); });
  }, [loader]);
  useEffect(() => { load(); }, [load]);
  return { items, setItems, loading, error, load, ...meta };
}

/**
 * The same list, one page at a time. `fetchPage({ page, limit })` must be memoised; when it changes (a new search or
 * filter) the list starts again at page 1. `pager` holds the props of <Pager>.
 */
export function usePagedList(fetchPage, limit = 25) {
  const [page, setPage] = useState(1);
  const [source, setSource] = useState(() => fetchPage);
  if (source !== fetchPage) { setSource(() => fetchPage); setPage(1); }
  const list = useCrudList(useCallback(() => fetchPage({ page, limit }), [fetchPage, page, limit]));
  const { loading, total, pages } = list;
  // Deleting the last row of the last page leaves that page empty: go back to the new last page.
  useEffect(() => { if (!loading && total && page > pages) setPage(pages); }, [loading, total, page, pages]);
  return { ...list, pager: { page, pages, total, limit, onPage: setPage, disabled: loading } };
}
