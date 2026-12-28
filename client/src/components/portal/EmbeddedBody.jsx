/**
 * A student or teacher screen shown inside a portal hub tab: the hub already draws the sidebar, top bar and page
 * title, so the screen keeps only its content. Its title becomes a section heading (h2), as in the admin hubs, and a
 * side panel (insights) sits beside the content on wide screens and under it on smaller ones.
 */
export default function EmbeddedBody({ title, subtitle, kicker, actions, rightPanel, bodyClassName = '', children }) {
  const head = title || subtitle || actions;
  return (
    <div className={`acad-embedded portal-embedded ${bodyClassName}`.trim()}>
      {head && (
        <div className="tdash-page-head">
          <div className="min-w-0">
            {kicker && <p className="tdash-hero-kicker mb-1">{kicker}</p>}
            {title && <h2 className="tdash-page-title">{title}</h2>}
            {subtitle && <p className="tdash-lead">{subtitle}</p>}
          </div>
          {actions && <div className="tdash-page-actions">{actions}</div>}
        </div>
      )}
      {rightPanel ? (
        <div className="portal-embed-split">
          <div className="portal-embed-main">{children}</div>
          <aside className="portal-embed-side" aria-label="Insights">{rightPanel}</aside>
        </div>
      ) : children}
    </div>
  );
}
