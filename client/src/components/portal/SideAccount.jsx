import { Link } from 'react-router-dom';
import { KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import UserAvatar from '../UserAvatar';
import { MyPhotoButton } from '../PhotoEditor';

/** Phones only: who is signed in (tap the photo to change it), change password and log out, at the end of the menu (the top bar has no room for them). */
export default function SideAccount({ detail, onNavigate }) {
  const { user, logout } = useAuth();
  return (
    <div className="side-account">
      <div className="side-account-who">
        <MyPhotoButton><UserAvatar id={user?._id} name={user?.name} className="user-av is-medium" /></MyPhotoButton>
        <div className="min-w-0">
          <p className="side-account-name">{user?.name}</p>
          <p className="side-account-mail">{user?.email}{detail ? ` · ${detail}` : ''}</p>
        </div>
      </div>
      <div className="side-account-actions">
        <Link to="/change-password" onClick={onNavigate}><KeyRound className="w-4 h-4" aria-hidden="true" /> Password</Link>
        <button type="button" onClick={logout}><LogOut className="w-4 h-4" aria-hidden="true" /> Logout</button>
      </div>
    </div>
  );
}
