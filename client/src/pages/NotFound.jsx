import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import AuthShell from '../components/AuthShell';

/** Any address the app does not have: a clear message instead of a blank page. */
export default function NotFound() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const home = user ? '/dashboard' : '/login';
  return (
    <AuthShell
      title="Page not found"
      subtitle="This address is not part of Feham."
      footer={<p><Link to={home} className="feham-auth-link">{user ? 'Go to your dashboard' : 'Go to the login page'}</Link></p>}
    >
      <p className="feham-alert text-sm" role="status">
        <span className="break-all font-mono">{pathname}</span> does not exist. Check the link, or use the menu to find the page.
      </p>
    </AuthShell>
  );
}
