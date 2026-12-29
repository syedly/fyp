import { Link } from 'react-router-dom';
import { KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

/** Phones only: who is signed in, change password and log out, at the end of the menu (the top bar has no room for them). */
export default function SideAccount({ detail, onNavigate }) {
  const { user, logout } = useAuth();
  return (
    <div className="side-account">
      <p className="side-account-name">{user?.name}</p>
      <p className="side-account-mail">{user?.email}{detail ? ` · ${detail}` : ''}</p>
      <div className="side-account-actions">
        <Link to="/change-password" onClick={onNavigate}><KeyRound className="w-4 h-4" aria-hidden="true" /> Password</Link>
        <button type="button" onClick={logout}><LogOut className="w-4 h-4" aria-hidden="true" /> Logout</button>
      </div>
    </div>
  );
}
