import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { adminTitle } from '../lib/permissions';

// Shown when a logged-in user opens a page their permissions don't include.
export default function Forbidden() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#f4f7f9]">
      <div className="tdash-card max-w-md w-full text-center p-8" role="alert">
        <div className="mx-auto mb-4 w-12 h-12 rounded-full bg-[#fdecec] flex items-center justify-center">
          <ShieldOff className="w-6 h-6 text-[#c0392b]" aria-hidden="true" />
        </div>
        <h1 className="tdash-page-title text-xl mb-2">You don&apos;t have access to this page</h1>
        <p className="tdash-muted text-sm mb-6">
          Your account ({adminTitle(user)}) does not include the permission for this module.
          Ask the Super Admin if you need it.
        </p>
        <Link to="/dashboard" className="tdash-btn-primary inline-flex">Back to dashboard</Link>
      </div>
    </div>
  );
}
