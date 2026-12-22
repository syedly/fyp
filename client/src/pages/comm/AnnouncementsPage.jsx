/** University, department and office announcements addressed to the signed-in user (every role). */
import { useCallback, useEffect, useState } from 'react';
import { Building2, Globe2, Landmark, Pin } from 'lucide-react';
import RoleLayout from '../../components/comm/RoleLayout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as comm from '../../lib/commStore';

export function scopeLabel(a) {
  if (a.scope === 'department') return { icon: Landmark, text: a.departmentId?.name ? `${a.departmentId.name} department` : 'Department' };
  if (a.scope === 'office') return { icon: Building2, text: `${a.office} office` };
  return { icon: Globe2, text: 'University' };
}

export function AnnouncementCard({ a, children }) {
  const { icon: Icon, text } = scopeLabel(a);
  return (
    <article className="feham-card p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mb-1">
        <span className="inline-flex items-center gap-1 font-semibold text-teal-800"><Icon className="w-3.5 h-3.5" /> {text}</span>
        {a.audience && a.audience !== 'all' && <span className="px-2 py-0.5 rounded-full bg-gray-100">for {a.audience}</span>}
        {a.pinned && <span className="inline-flex items-center gap-1 text-amber-700"><Pin className="w-3 h-3" /> pinned</span>}
        <span>· {a.authorName} · {comm.when(a.createdAt)}</span>
        {a.expiresAt && <span>· until {new Date(a.expiresAt).toLocaleDateString()}</span>}
      </div>
      <h3 className="font-semibold text-gray-900">{a.title}</h3>
      <p className="text-sm text-gray-700 whitespace-pre-wrap mt-1">{a.body}</p>
      {children}
    </article>
  );
}

export default function AnnouncementsPage() {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('all');
  const load = useCallback(() => comm.announcementFeed().then((d) => setItems(d.announcements)).catch((e) => setErr(friendlyError(e))), []);
  useEffect(() => { load(); }, [load]);
  const shown = (items || []).filter((a) => filter === 'all' || a.scope === filter);
  return (
    <RoleLayout title="Announcements" subtitle="News from the university, your department and the offices.">
      <div className="feham-tabs mb-4" role="tablist">
        {[['all', 'All'], ['university', 'University'], ['department', 'Department'], ['office', 'Offices']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={filter === k} className="feham-tab" onClick={() => setFilter(k)}>{l}</button>
        ))}
      </div>
      <ErrorState message={err} onRetry={load} />
      {!items ? <LoadingState /> : shown.length === 0 ? <EmptyState title="No announcements" /> : (
        <div className="space-y-3">{shown.map((a) => <AnnouncementCard key={a._id} a={a} />)}</div>
      )}
    </RoleLayout>
  );
}
