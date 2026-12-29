import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Search, Sparkles, X } from 'lucide-react';
import BrandMark from '../BrandMark';
import SideAccount from './SideAccount';

const readStored = (key, fallback) => {
  try { const v = localStorage.getItem(key); return v == null ? fallback : JSON.parse(v); } catch { return fallback; }
};
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

function openAssistant() {
  window.dispatchEvent(new CustomEvent('feham:open-assistant'));
}

/** Collapsed / expanded sidebar, remembered per portal (same behaviour as the admin sidebar). */
export function useSidebarCollapsed(prefix) {
  const key = `feham-${prefix}-sidebar-collapsed`;
  const [collapsed, setCollapsed] = useState(() => readStored(key, false) === true);
  useEffect(() => store(key, collapsed), [key, collapsed]);
  return [collapsed, setCollapsed];
}

/** A link is active on its own URL, any URL under it, or any URL in `also`. */
export function linkActive(pathname, { to, exact, also = [] }) {
  if (exact) return pathname === to;
  return [to, ...also].some((p) => pathname === p || (p.endsWith('/') ? pathname.startsWith(p) : pathname.startsWith(`${p}/`)));
}

/**
 * The portal sidebar shared by the student and teacher portals; it has the admin sidebar's look and behaviour:
 * logo tile, collapse button, menu search (Ctrl/Cmd + K), groups that open and close (remembered), and the Feham AI card.
 * sections: [{ title?, icon?, items: [{ to, label, icon, exact?, also?, key?, hint? }], emptyText? }]
 */
export default function PortalSidebar({
  prefix, portal, brandSub, sections, collapsed, setCollapsed, setMobileOpen, defaultOpen, aiCopy, forceOpen = [],
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const groupsKey = `feham-${prefix}-sidebar-groups`;
  const [openGroups, setOpenGroups] = useState(() => readStored(groupsKey, null));
  const [menuQuery, setMenuQuery] = useState('');
  const menuSearchRef = useRef(null);

  const isActive = (item) => linkActive(pathname, item);
  const activeGroup = sections.find((s) => s.title && s.items.some(isActive))?.title;
  // First visit: `defaultOpen` is open; the group of the current page (and any in `forceOpen`) is always open.
  const groupOpen = (t) => t === activeGroup || forceOpen.includes(t) || (openGroups ? !!openGroups[t] : t === defaultOpen);
  function toggleGroup(t) {
    const shown = Object.fromEntries(sections.filter((s) => s.title).map((s) => [s.title, groupOpen(s.title)]));
    const next = { ...shown, [t]: !groupOpen(t) };
    setOpenGroups(next);
    store(groupsKey, next);
  }

  // Menu search: matches link and group names; matching groups are shown open.
  const mq = menuQuery.trim().toLowerCase();
  const shownSections = mq
    ? sections
      .map((s) => ({ ...s, items: (s.title || '').toLowerCase().includes(mq) ? s.items : s.items.filter((i) => i.label.toLowerCase().includes(mq)) }))
      .filter((s) => s.items.length)
    : sections;
  const firstMatch = mq ? shownSections[0]?.items[0] : null;

  // Ctrl/Cmd + K focuses the menu search.
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCollapsed(false);
        if (window.innerWidth < 1024) setMobileOpen(true);
        setTimeout(() => menuSearchRef.current?.focus(), 30);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setCollapsed, setMobileOpen]);

  return (
    <>
      <div className="tdash-brand adash-brand-row">
        <span className="adash-logo-tile"><BrandMark size="sm" variant="light" className="rounded-lg shrink-0" to="/dashboard" /></span>
        <div className="min-w-0 adash-brand-text">
          <p className="tdash-brand-name">FEHAM</p>
          <p className="tdash-brand-sub">{brandSub}</p>
        </div>
        <button
          type="button"
          className="adash-sidebar-toggle hidden lg:inline-flex"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <div
        className="adash-menu-search"
        role="search"
        title={collapsed ? 'Search menu (Ctrl+K)' : undefined}
        onClick={() => { if (collapsed) { setCollapsed(false); setTimeout(() => menuSearchRef.current?.focus(), 30); } }}
      >
        <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
        <label className="sr-only" htmlFor={`${prefix}-menu-search`}>Search menu</label>
        <input
          id={`${prefix}-menu-search`}
          ref={menuSearchRef}
          value={menuQuery}
          onChange={(e) => setMenuQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMenuQuery('');
            if (e.key === 'Enter' && firstMatch) { navigate(firstMatch.to); setMenuQuery(''); setMobileOpen(false); }
          }}
          placeholder="Search menu..."
          autoComplete="off"
        />
        {menuQuery ? (
          <button type="button" className="adash-menu-clear" aria-label="Clear menu search" onClick={() => setMenuQuery('')}><X className="w-3.5 h-3.5" /></button>
        ) : (
          <kbd className="adash-menu-kbd" aria-hidden="true">⌘K</kbd>
        )}
      </div>

      <nav className="tdash-side-nav adash-side-nav" aria-label={portal}>
        {shownSections.length === 0 && <p className="adash-menu-empty">No menu items match “{menuQuery}”.</p>}
        {shownSections.map((section, si) => {
          const open = !section.title || !!mq || groupOpen(section.title);
          const GroupIcon = section.icon;
          const groupId = `${prefix}-group-${si}`;
          return (
            <div key={section.title || `sec-${si}`} className={`adash-nav-section ${section.title ? 'is-group' : ''} ${open ? 'is-open' : ''}`}>
              {section.title && (
                <button
                  type="button"
                  className={`adash-nav-head ${section.title === activeGroup ? 'has-active' : ''}`}
                  aria-expanded={open}
                  aria-controls={groupId}
                  onClick={() => toggleGroup(section.title)}
                  disabled={!!mq}
                >
                  {GroupIcon && <GroupIcon className="adash-nav-head-icon" aria-hidden="true" />}
                  <span className="adash-nav-label">{section.title}</span>
                  {!open && <span className="adash-nav-count" aria-label={`${section.items.length} links`}>{section.items.length}</span>}
                  <ChevronDown className="adash-nav-chevron" aria-hidden="true" />
                </button>
              )}
              <div id={groupId} className="adash-nav-items">
                <div className="adash-nav-items-inner">
                  {!mq && section.emptyText && section.items.length === 0 && <p className="tdash-side-empty">{section.emptyText}</p>}
                  {section.items.map((item) => {
                    const { to, key, label, icon: Icon, hint } = item;
                    const active = isActive(item);
                    return (
                      <Link
                        key={key || to}
                        to={to}
                        className={`tdash-side-link ${active ? 'is-active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        title={hint || label}
                        tabIndex={open || collapsed ? undefined : -1}
                        onClick={() => { setMobileOpen(false); setMenuQuery(''); }}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="adash-side-label">{label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      <SideAccount onNavigate={() => setMobileOpen(false)} />

      <div className="tdash-ai-card adash-ai-card">
        <button type="button" className="adash-ai-compact" aria-label="Open Feham AI" title="Open Feham AI" onClick={openAssistant}>
          <img src="/feham-ai-bot.png" alt="" className="tdash-ai-robot" width={56} height={56} />
        </button>
        <div className="adash-ai-copy-block">
          <p className="tdash-ai-title adash-ai-title"><span className="feham-ai-mark" aria-hidden="true"><img src="/feham-ai-bot-face.png" alt="" width={24} height={24} /></span>Meet Feham AI</p>
          <p className="tdash-ai-copy">{aiCopy}</p>
          <button type="button" className="tdash-ai-btn adash-ai-btn" onClick={openAssistant}>
            <Sparkles className="w-4 h-4" aria-hidden="true" /> Chat
          </button>
        </div>
      </div>
    </>
  );
}
