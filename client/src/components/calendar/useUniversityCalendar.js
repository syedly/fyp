/**
 * Loads the university calendar for a date range and keeps it fresh: the server broadcasts 'calendar:changed'
 * whenever an admin adds, edits or deletes an event (or a semester date changes), and every open dashboard reloads.
 */
import { useCallback, useEffect, useState } from 'react';
import { getSocket } from '../../lib/socket';
import { listEvents } from '../../lib/calendarStore';

export default function useUniversityCalendar(from, to) {
  const [state, setState] = useState({ items: [], canEdit: false, types: [], audiences: [], scopes: [], loading: true, error: '' });

  const load = useCallback(() => {
    let alive = true;
    listEvents(from, to)
      .then((d) => { if (alive) setState({ items: d.items || [], canEdit: !!d.canEdit, types: d.types || [], audiences: d.audiences || [], scopes: d.scopes || [], loading: false, error: '' }); })
      .catch((e) => { if (alive) setState((s) => ({ ...s, loading: false, error: e.message || 'Could not load the calendar' })); });
    return () => { alive = false; };
  }, [from, to]);

  useEffect(() => load(), [load]);

  // Live refresh; the socket may connect after this mounts, so re-check briefly.
  useEffect(() => {
    let socket = null;
    const onChange = () => load();
    const attach = () => {
      const s = getSocket();
      if (!s || s === socket) return;
      socket?.off('calendar:changed', onChange);
      socket = s;
      socket.on('calendar:changed', onChange);
    };
    attach();
    const timer = setInterval(attach, 2000);
    return () => { clearInterval(timer); socket?.off('calendar:changed', onChange); };
  }, [load]);

  return { ...state, reload: load };
}
