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

  return (
    <AcademicShell>
      <PageHead title={title} subtitle={subtitle} />
      <div className="hub-tabs-wrap">
      <div className="hub-tabs" role="tablist" aria-label={title}>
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
        <div className="hub-panel" role="tabpanel" key={active?.key}>{active?.element}</div>
      </EmbedContext.Provider>
    </AcademicShell>
  );
}
