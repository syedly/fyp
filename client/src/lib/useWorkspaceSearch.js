import { useEffect, useState } from 'react';
import { friendlyError } from './api';
import { listArtifacts } from './workspace';

const SHOWN = 8;

// Workspace items matching what the user typed after "@" (all items, newest first, when nothing yet).
export function useWorkspaceSearch(query, enabled) {
  const [state, setState] = useState({ results: [], loading: false, error: '' });

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    const timer = window.setTimeout(async () => {
      try {
        const results = await listArtifacts({ q: query, scope: 'all', signal: controller.signal });
        setState({ results: results.slice(0, SHOWN), loading: false, error: '' });
      } catch (error) {
        if (error.name !== 'AbortError') setState({ results: [], loading: false, error: friendlyError(error) });
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, enabled]);

  return state;
}
