import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import BrandMark from './BrandMark';
import NotificationBell from './comm/NotificationBell';
import StudentDashLayout from './StudentDashLayout';
import TeacherDashLayout, { useTeacherCourses } from './TeacherDashLayout';
import EmbeddedBody from './portal/EmbeddedBody';
import { useEmbedded } from './admin/embed';
import { useInPortal } from './portal/frame';

function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

/** A teacher page in the teacher portal (sidebar), with the page heading the AppShell props describe. */
function TeacherShell({ title, subtitle, kicker, actions, children }) {
  const { courses, loading } = useTeacherCourses();
  return (
    <TeacherDashLayout courses={courses} coursesLoading={loading}>
      {(title || subtitle || actions) && (
        <div className="tdash-page-head">
          <div className="min-w-0">
            {kicker && <p className="tdash-hero-kicker mb-1">{kicker}</p>}
            {title && <h1 className="tdash-page-title">{title}</h1>}
            {subtitle && <p className="tdash-lead">{subtitle}</p>}
          </div>
          {actions && <div className="tdash-page-actions">{actions}</div>}
        </div>
      )}
      {children}
    </TeacherDashLayout>
  );
}

/**
 * Shared authenticated chrome. Students and teachers get their portal (sidebar, like the admin portal); inside a
 * hub tab only the content is drawn; anyone else gets the sticky top nav.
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
  // Inside a hub tab, or a page already framed by the portal, only the content is drawn.
  const inHub = useEmbedded();
  const framed = useInPortal();
  const embedded = inHub || framed;
  const pageActions = (actions || primaryAction) ? <>{actions}{primaryAction}</> : null;

  // Students and teachers get their sidebar portal (same look as the admin dashboard); the sidebar replaces `links`.
  if (embedded) return <EmbeddedBody kicker={kicker} title={title} subtitle={subtitle} actions={pageActions}>{children}</EmbeddedBody>;
  if (user?.role === 'Student') {
    return <StudentDashLayout kicker={kicker} title={title} subtitle={subtitle} actions={pageActions}>{children}</StudentDashLayout>;
  }
  if (user?.role === 'Teacher') {
    return <TeacherShell kicker={kicker} title={title} subtitle={subtitle} actions={pageActions}>{children}</TeacherShell>;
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
