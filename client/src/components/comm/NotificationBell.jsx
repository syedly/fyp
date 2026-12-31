/**
 * The notification bell: unread badge, a dropdown of recent notifications, live updates from the
 * 'notification' socket event (passed on to the open page as the window event 'feham:notification'). `alert` adds one pinned item on top (e.g. pending leave requests).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { getSocket } from '../../lib/socket';
import * as comm from '../../lib/commStore';

export default function NotificationBell({ className = 'tdash-icon-btn', alert = null }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();
  const box = useRef(null);

  const load = useCallback(() => comm.notifications({ limit: 15 }).then((d) => { setItems(d.notifications || []); setUnread(d.unread || 0); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);

  // Live updates; the socket may connect after this mounts, so re-check briefly.
  useEffect(() => {
    let socket = null;
    const onNote = (n) => { setItems((xs) => [{ ...n, readAt: null }, ...xs].slice(0, 15)); setUnread((u) => u + 1); window.dispatchEvent(new CustomEvent('feham:notification', { detail: n })); };
    const attach = () => {
      const s = getSocket();
      if (!s || s === socket) return;
      socket?.off('notification', onNote);
      socket = s;
      socket.on('notification', onNote);
    };
    attach();
    const timer = setInterval(attach, 2000);
    return () => { clearInterval(timer); socket?.off('notification', onNote); };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  async function openItem(n) {
    setOpen(false);
    if (!n.readAt && n._id) {
      setItems((xs) => xs.map((x) => (x._id === n._id ? { ...x, readAt: new Date().toISOString() } : x)));
      setUnread((u) => Math.max(0, u - 1));
      comm.readNotification(n._id).catch(() => {});
    }
    if (n.link) navigate(n.link);
  }

  async function readAll() {
    await comm.readAllNotifications().catch(() => {});
    setItems((xs) => xs.map((x) => ({ ...x, readAt: x.readAt || new Date().toISOString() })));
    setUnread(0);
  }

  const badge = unread || (alert?.active ? 1 : 0); // the pinned item usually has its own notification too
  return (
    <div className="relative" ref={box}>
      <button type="button" className={`${className} relative`} aria-label={`Notifications${badge ? ` (${badge} unread)` : ''}`} aria-expanded={open} onClick={() => { setOpen((o) => !o); if (!open) load(); }}>
        <Bell className="w-4 h-4" />
        {badge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold leading-[1.1rem] text-center">{badge > 9 ? '9+' : badge}</span>
        )}
      </button>
      {open && (
        <div className="notif-panel absolute right-0 mt-2 w-80 max-w-[90vw] bg-white rounded-xl shadow-xl border border-gray-200 z-50 text-left" role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between px-4 py-2 border-b">
            <p className="font-semibold text-gray-800 text-sm">Notifications</p>
            {unread > 0 && <button type="button" className="text-xs text-teal-700 inline-flex items-center gap-1" onClick={readAll}><CheckCheck className="w-3.5 h-3.5" /> Mark all read</button>}
          </div>
          <ul className="max-h-96 overflow-y-auto divide-y">
            {alert?.active && (
              <li><button type="button" className="w-full text-left px-4 py-3 bg-amber-50 hover:bg-amber-100" onClick={() => { setOpen(false); navigate(alert.to); }}><p className="text-sm font-medium text-amber-900">{alert.label}</p></button></li>
            )}
            {items.length === 0 && !alert?.active && <li className="px-4 py-6 text-sm text-gray-500 text-center">You are all caught up.</li>}
            {items.map((n, i) => (
              <li key={n._id || i}>
                <button type="button" className={`w-full text-left px-4 py-3 hover:bg-gray-50 ${n.readAt ? '' : 'bg-teal-50/60'}`} onClick={() => openItem(n)}>
                  <p className={`text-sm ${n.readAt ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>{n.title}</p>
                  {n.body && <p className="text-xs text-gray-500 line-clamp-2 mt-0.5">{n.body}</p>}
                  <p className="text-[11px] text-gray-400 mt-1">{comm.ago(n.createdAt)}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
