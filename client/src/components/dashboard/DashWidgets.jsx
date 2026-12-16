import { CalendarDays } from 'lucide-react';
import { shortDate } from '../../lib/dashboardStore';

/** Upcoming academic calendar events (from System Settings), used on every role's dashboard. */
export function CalendarList({ events = [], className = '' }) {
  if (!events.length) return <p className={`text-sm text-gray-500 ${className}`}>No upcoming events on the academic calendar.</p>;
  return (
    <ul className={`space-y-2 text-sm ${className}`}>
      {events.map((e, i) => (
        <li key={`${e.title}-${i}`} className="flex items-start gap-2">
          <CalendarDays className="w-4 h-4 mt-0.5 text-[#0d8f84] shrink-0" />
          <span className="min-w-0">
            <span className="font-semibold text-gray-700">{e.title}</span>
            {e.type && <span className="text-gray-500"> · {e.type}</span>}
            <span className="block text-gray-500 text-xs">
              {shortDate(e.startDate)}{e.endDate && shortDate(e.endDate) !== shortDate(e.startDate) ? ` – ${shortDate(e.endDate)}` : ''}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Small "label / value" list for a widget card. */
export function StatList({ items = [] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-gray-500 text-xs truncate" title={it.label}>{it.label}</dt>
          <dd className="font-bold text-gray-800 text-lg leading-tight">{Number(it.value || 0).toLocaleString('en-US')}</dd>
        </div>
      ))}
    </dl>
  );
}
