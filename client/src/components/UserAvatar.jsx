import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { smallPhoto, usePhoto } from '../lib/photoStore';

/** "Dr. Ayesha Khan" -> "AK". */
export function initials(name = '') {
  const parts = String(name).replace(/^(Dr|Engr|Prof)\.\s*/i, '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? `${parts[0][0]}${parts[1]?.[0] || ''}`.toUpperCase() : 'U';
}

/**
 * A person's photo, or their initials when there is none. `id`: the account's id. `className` sets the look (the size
 * and colours of the initials); `size`: the pixels of the picture to load, twice what is shown.
 */
export default function UserAvatar({ id, name, className = 'user-av', size = 160 }) {
  const { user } = useAuth();
  const url = usePhoto(id, user?._id || user?.id);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const show = url && !broken;
  return (
    <span className={`${className} ${show ? 'has-photo' : ''}`.trim()} aria-hidden="true">
      {show
        ? <img className="user-photo" src={smallPhoto(url, size)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
        : initials(name)}
    </span>
  );
}
