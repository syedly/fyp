import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { setAccessToken, setUnauthorizedHandler, apiJSON, silentRefresh } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';
import { can as canFor } from '../lib/permissions';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      setAccessToken(null);
      disconnectSocket();
    });

    // Silent refresh on load (silentRefresh stores the new access token; null = not logged in)
    silentRefresh()
      .then((accessToken) => (accessToken ? apiJSON('/auth/me') : null))
      .then((data) => {
        if (!data) return;
        setUser(data.user);
        connectSocket();
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    const onPasswordChangeRequired = () => {
      apiJSON('/auth/me').then((data) => setUser(data.user)).catch(() => {});
    };
    window.addEventListener('feham:password-change-required', onPasswordChangeRequired);
    return () => window.removeEventListener('feham:password-change-required', onPasswordChangeRequired);
  }, []);

  // email: university email or student registration number; remember: "Keep me signed in on this device".
  async function login(email, password, remember = true) {
    const { accessToken, user } = await apiJSON('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, remember }),
    });
    setAccessToken(accessToken);
    setUser(user);
    connectSocket();
    return user;
  }

  async function register(name, email, password, role) {
    const { accessToken, user } = await apiJSON('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password, role }),
    });
    setAccessToken(accessToken);
    setUser(user);
    connectSocket();
    return user;
  }

  async function changePassword(currentPassword, newPassword) {
    const { accessToken, user } = await apiJSON('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    setAccessToken(accessToken);
    setUser(user);
    disconnectSocket();
    connectSocket(); // reconnect with the new token
    return user;
  }

  // Re-reads the account (e.g. after an admin changed this user's permissions).
  const refreshUser = useCallback(async () => {
    const data = await apiJSON('/auth/me');
    setUser(data.user);
    return data.user;
  }, []);

  async function logout() {
    await apiJSON('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    disconnectSocket();
  }

  const can = useCallback((...perms) => canFor(user, ...perms), [user]);

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, changePassword, refreshUser, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
