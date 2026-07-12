import React, { createContext, useContext, useEffect, useState } from 'react';
import { setAccessToken, setUnauthorizedHandler, apiJSON } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';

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

    // Silent refresh on load
    apiJSON('/auth/refresh', { method: 'POST' })
      .then(({ accessToken }) => {
        setAccessToken(accessToken);
        return apiJSON('/auth/me');
      })
      .then(({ user }) => {
        setUser(user);
        connectSocket();
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function login(email, password) {
    const { accessToken, user } = await apiJSON('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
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

  async function logout() {
    await apiJSON('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    disconnectSocket();
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
