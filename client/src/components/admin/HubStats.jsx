import { useEffect, useState } from 'react';
import {
  Bell, BookOpen, Building2, CalendarDays, CheckSquare, GraduationCap, Inbox, Landmark, LayoutGrid,
  Megaphone, ShieldCheck, Sparkles, Users,
} from 'lucide-react';
import { fetchHubStats } from '../../lib/adminStore';

const ICONS = {
  landmark: Landmark, building: Building2, cap: GraduationCap, book: BookOpen, calendar: CalendarDays, grid: LayoutGrid,
  users: Users, shield: ShieldCheck, inbox: Inbox, check: CheckSquare, megaphone: Megaphone, bell: Bell, sparkles: Sparkles,
};

/** The row of summary cards at the top of an admin hub. Quietly hidden if the numbers cannot be loaded. */
export default function HubStats({ hub, refreshKey }) {
  const [stats, setStats] = useState(null);

  useEffect(() => { setStats(null); }, [hub]);
  // Reload when the hub or the open tab changes, so the numbers follow what was just edited,
  // and when an admission application arrives or is decided.
  useEffect(() => {
    let off = false;
    const load = () => fetchHubStats(hub).then((s) => { if (!off) setStats(s); }).catch(() => { if (!off) setStats((cur) => cur || []); });
    const onNote = (e) => { if (e.detail?.type === 'admission') load(); };
    load();
    window.addEventListener('feham:admissions-changed', load);
    window.addEventListener('feham:notification', onNote);
    return () => { off = true; window.removeEventListener('feham:admissions-changed', load); window.removeEventListener('feham:notification', onNote); };
  }, [hub, refreshKey]);

  if (stats && !stats.length) return null;
  const items = stats || [0, 1, 2, 3].map((i) => ({ key: `s${i}`, skeleton: true }));
  return (
    <div className="hub-stats" aria-label="Summary">
      {items.map((s) => {
        if (s.skeleton) return <article key={s.key} className="hub-stat is-skeleton" aria-hidden="true"><span /><strong /></article>;
        const Icon = ICONS[s.icon] || LayoutGrid;
        return (
          <article key={s.key} className="hub-stat" data-tilt>
            <p className="hub-stat-label"><Icon className="w-4 h-4" aria-hidden="true" /> {s.label}</p>
            <p className="hub-stat-value">
              <strong>{s.value}</strong>
              {s.suffix && <span className="hub-stat-suffix">{s.suffix}</span>}
              {s.pill && <span className="hub-stat-pill">{s.pill}</span>}
            </p>
            {s.hint && <p className="hub-stat-hint">{s.hint}</p>}
          </article>
        );
      })}
    </div>
  );
}
