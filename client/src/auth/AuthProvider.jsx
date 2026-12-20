import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getMe, login as loginRequest, logout as logoutRequest } from '../api/auth';
import { AuthContext } from './AuthContext';
import { SIGNED_OUT_EVENT, clearToken, getToken, setToken } from './token';

export default function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState(() => (getToken() ? 'loading' : 'ready')); // loading | ready | error

  const forget = useCallback(() => {
    clearToken();
    queryClient.clear(); // never leave one person's data on screen for the next
    setUser(null);
    setStatus('ready');
  }, [queryClient]);

  const load = useCallback(() => {
    getMe()
      .then(res => { setUser(res.data.user); setStatus('ready'); })
      // A 401 is handled by the signed-out event; anything else is a connection problem
      .catch(err => { if (err.response?.status !== 401) setStatus('error'); });
  }, []);

  useEffect(() => {
    window.addEventListener(SIGNED_OUT_EVENT, forget);
    if (getToken()) load();
    return () => window.removeEventListener(SIGNED_OUT_EVENT, forget);
  }, [forget, load]);

  const value = useMemo(() => ({
    user,
    status,
    setUser,
    retry: () => { setStatus('loading'); load(); },
    login: async (email, password) => {
      const { data } = await loginRequest(email, password);
      queryClient.clear();
      setToken(data.token);
      setUser(data.user);
    },
    logout: async () => {
      try { await logoutRequest(); } catch { /* signed out on this device either way */ }
      forget();
    },
  }), [user, status, load, forget, queryClient]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
