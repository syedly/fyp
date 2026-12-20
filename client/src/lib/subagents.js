// Sub-agents the chat assistant starts for parts of a bigger task: reading a run, and keeping it current
// (a quick read every few seconds, only while it is queued or running).
import { useEffect, useState } from 'react';
import { apiJSON, friendlyError } from './api';

export const ACTIVE_STATUSES = new Set(['queued', 'running']);
const POLL_MS = 2000;

export const STATUS_LABELS = {
  queued: 'Queued', running: 'Running', completed: 'Done', failed: 'Failed',
};

export async function getSubAgentRun(id) {
  return (await apiJSON(`/subagents/${encodeURIComponent(id)}`)).run;
}

// The run, read now and then again while it is active. Pass enabled=false to skip reading a run whose
// final status is already known.
export function useSubAgentRun(id, { enabled = true } = {}) {
  const [run, setRun] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!enabled || !id) return undefined;
    let cancelled = false;
    let timer;
    const load = async () => {
      try {
        const next = await getSubAgentRun(id);
        if (cancelled) return;
        setRun(next);
        setError('');
        if (ACTIVE_STATUSES.has(next.status)) timer = window.setTimeout(load, POLL_MS);
      } catch (requestError) {
        if (cancelled) return;
        setError(requestError.status === 404 ? 'This sub-agent run is no longer available.' : friendlyError(requestError));
        if (requestError.status !== 404) timer = window.setTimeout(load, POLL_MS * 3);
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [id, enabled]);

  return { run, error };
}

// Adds or updates one sub-agent reference in a reply's list.
export function withSubagent(refs, ref) {
  const list = refs || [];
  return list.some((item) => item.id === ref.id)
    ? list.map((item) => (item.id === ref.id ? { ...item, ...ref } : item))
    : [...list, ref].slice(-6);
}
