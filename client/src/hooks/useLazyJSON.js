import { useEffect, useState } from 'react';
import { apiJSON, friendlyError } from '../lib/api';

/** Loads `path` when `enabled` becomes true; returns { data, loading, error, reload }. */
export function useLazyJSON(path, enabled) {
  const [state, setState] = useState({ data: null, loading: false, error: '' });
  function reload() {
    setState((s) => ({ ...s, loading: true, error: '' }));
    apiJSON(path)
      .then((data) => setState({ data, loading: false, error: '' }))
      .catch((err) => setState({ data: null, loading: false, error: friendlyError(err) }));
  }
  useEffect(() => { if (enabled && !state.data && !state.loading) reload(); }, [enabled, path]);
  return { ...state, reload };
}
