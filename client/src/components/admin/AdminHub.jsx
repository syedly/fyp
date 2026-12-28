import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { can, TAB_PERMS } from '../../lib/permissions';
import { AcademicShell, PageHead } from './AcademicUI';
import { EmbedContext } from './embed';
import HubStats from './HubStats';

/**
 * One admin page with tabs (?tab=key), each tab an existing page rendered without its own layout.
 * tabs: [{ key, label, perm: '/admin/…' (TAB_PERMS key), group?, element }] — tabs the admin may not open are hidden.
 */
export default function AdminHub({ title, subtitle, tabs }) {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const hub = useLocation().pathname.split('/').filter(Boolean).pop();
  const visible = tabs.filter((t) => can(user, TAB_PERMS[t.perm]));
  const active = visible.find((t) => t.key === params.get('tab')) || visible[0];

  // On narrow screens the tab bar scrolls sideways: keep the open tab in view (e.g. after opening an old link).
  const barRef = useRef(null);
  const activeKey = active?.key;
  useEffect(() => {
    const bar = barRef.current;
    const tab = bar?.querySelector('.hub-tab.is-active');
    if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return;
    const b = bar.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    bar.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
  }, [activeKey]);

  return (
    <AcademicShell>
      <PageHead title={title} subtitle={subtitle} />
      <div className="hub-tabs-wrap">
      <div className="hub-tabs" role="tablist" aria-label={title} ref={barRef}>
        {visible.map((t, i) => (
          <span key={t.key} className="hub-tab-item">
          {t.group && t.group !== visible[i - 1]?.group && <span className="hub-tab-group">{t.group.replace(/\s*[·•]\s*/, ' • ')}</span>}
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={t.key === active?.key}
            className={`hub-tab ${t.key === active?.key ? 'is-active' : ''}`}
            onClick={() => setParams({ tab: t.key }, { replace: true })}
          >
            {t.label}
          </button>
          </span>
        ))}
      </div>
      </div>
      <HubStats hub={hub} refreshKey={active?.key} />
      <EmbedContext.Provider value>
        <div className="hub-panel" role="tabpanel" key={`${active?.key} ${params.get('q') || ''}`}>{active?.element}</div>
      </EmbedContext.Provider>
    </AcademicShell>
  );
}
