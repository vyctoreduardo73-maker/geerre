import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, onUnauthorized, setCompanyContext, getCompanyContext } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [me, setMe] = useState(undefined); // undefined = carregando
  const refresh = useCallback(async () => {
    try {
      const data = await api('/auth/me');
      setMe(data.user ? data : null);
      return data;
    } catch {
      setMe(null);
      return null;
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => onUnauthorized(() => setMe(null)), []);
  // atualiza contador de notificações periodicamente
  useEffect(() => {
    if (!me?.user || me.stage !== 'full') return undefined;
    const t = setInterval(refresh, 60_000);
    return () => clearInterval(t);
  }, [me?.user, me?.stage, refresh]);

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setCompanyContext('');
    setMe(null);
  };
  const role = me?.user?.role;
  const value = {
    me, refresh, logout, role,
    isAdmin: role === 'company_admin' || role === 'superadmin',
    isStaff: ['company_admin', 'superadmin', 'manager'].includes(role),
    companyId: me?.company?.id || getCompanyContext(),
    selectCompany: async (id) => { setCompanyContext(id); await refresh(); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

// ---------------------------------------------------------------- tema
export function useTheme() {
  const [theme, setTheme] = useState(() => localStorage.getItem('ponto.theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('ponto.theme', theme);
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))];
}
