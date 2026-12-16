import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import StudentDashLayout from './StudentDashLayout';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

/**
 * Shared authenticated chrome. Students get StudentDashLayout (sidebar); others the sticky top nav.
 * Functionality stays in page bodies; this only improves findability / HCI.
 */
export default function AppShell({
  children,
  links = [],
  primaryAction,
  title,
  subtitle,
  kicker,
  actions,
}) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();

  // Students get the sidebar portal (same look as the teacher and admin dashboards); the sidebar replaces `links`.
  if (user?.role === 'Student') {
    const pageActions = (actions || primaryAction) ? <>{actions}{primaryAction}</> : null;
    return <StudentDashLayout kicker={kicker} title={title} subtitle={subtitle} actions={pageActions}>{children}</StudentDashLayout>;
  }

  return (
    <div className="feham-shell">
      <header className="feham-nav">
        <div className="feham-nav-inner">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark size="sm" variant="light" className="rounded-lg" to="/dashboard" />
            {kicker && <span className="hidden sm:inline feham-kicker">{kicker}</span>}
          </div>

          <nav className="feham-nav-links" aria-label="Main">
            {links.map((link) => (
              <Link
                key={link.to}
                to={link.to}
                className="feham-nav-link"
                aria-current={pathname === link.to || pathname.startsWith(`${link.to}/`) ? 'page' : undefined}
              >
                {link.icon}
                {link.label}
              </Link>
            ))}
            {primaryAction}
            {user && <NotificationBell className="feham-nav-link" />}
            <span className="feham-user-chip" title={user?.email || user?.name}>
              <span className="feham-user-avatar" aria-hidden="true">{initials(user?.name)}</span>
              <span className="truncate">{user?.name || 'Account'}</span>
            </span>
            <button type="button" onClick={logout} className="feham-btn-danger">Logout</button>
          </nav>
        </div>
      </header>

      <main className="feham-page" data-enter>
        {(title || subtitle || actions) && (
          <div className="feham-hero sm:flex sm:items-end sm:justify-between gap-4">
            <div>
              {kicker && <p className="feham-kicker sm:hidden mb-2">{kicker}</p>}
              {title && <h1 className="feham-title">{title}</h1>}
              {subtitle && <p className="feham-subtitle mt-2">{subtitle}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
