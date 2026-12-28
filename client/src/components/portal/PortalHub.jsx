import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAiFeatures } from '../../lib/aiStore';
import { visibleTabs } from '../../lib/portalHubs';
import { PageHead } from '../admin/AcademicUI';
import { EmbedContext } from '../admin/embed';
import PortalFrame from './PortalFrame';

/**
 * A student or teacher hub: one page with tabs (?tab=key), each tab an existing screen rendered without its own
 * layout — the same pattern and look as the admin hubs. hub: an entry of lib/portalHubs; screens: path → component.
 */
export default function PortalHub({ hub, screens }) {
  const aiFeats = useAiFeatures();
  const [params, setParams] = useSearchParams();
  const tabs = visibleTabs(hub, aiFeats);
  const active = tabs.find((t) => t[0] === params.get('tab')) || tabs[0];
  const Screen = active && screens[active[2]];
  const barRef = useRef(null);

  // On narrow screens the tab bar scrolls sideways: keep the open tab in view (e.g. after opening an old link).
  useEffect(() => {
    const bar = barRef.current;
    const tab = bar?.querySelector('.hub-tab.is-active');
    if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return;
    const b = bar.getBoundingClientRect();
    const r = tab.getBoundingClientRect();
    bar.scrollLeft += r.left - b.left - (b.width - r.width) / 2;
  }, [active?.[0]]);

  return (
    <PortalFrame>
      <div className="afac acad portal-hub">
        <PageHead title={hub.title} subtitle={hub.subtitle} />
        <div className="hub-tabs-wrap">
          <div className="hub-tabs" role="tablist" aria-label={hub.title} ref={barRef}>
            {tabs.map(([key, label, , group], i) => (
              <span key={key} className="hub-tab-item">
                {group && group !== tabs[i - 1]?.[3] && <span className="hub-tab-group">{group}</span>}
                <button
                  type="button"
                  role="tab"
                  aria-selected={key === active?.[0]}
                  className={`hub-tab ${key === active?.[0] ? 'is-active' : ''}`}
                  onClick={() => setParams({ tab: key }, { replace: true })}
                >
                  {label}
                </button>
              </span>
            ))}
          </div>
        </div>
        <EmbedContext.Provider value>
          <div className="hub-panel portal-page" role="tabpanel" key={active?.[0]}>{Screen ? <Screen /> : null}</div>
        </EmbedContext.Provider>
      </div>
    </PortalFrame>
  );
}
