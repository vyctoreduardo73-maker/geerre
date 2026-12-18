'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { cacheGet, cacheSet, isNetworkError } from '@/lib/offline';
import { DEFAULT_COLORS, type ColorGroup } from '@/lib/constants';

export type Me = {
  user: { id: string; name: string; email: string; role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE'; companyId: string; employeeId: string | null };
  company: { id: string; name: string; logo: string | null; visitTypes: string[]; statusColors: Record<ColorGroup, string>; defaultDuration: number; openTime: string; closeTime: string; workDays: number[]; reminderOffsets: number[] };
  unread: number;
};

type Ctx = { me: Me | null; refresh: () => Promise<void>; colors: Record<ColorGroup, string>; isStaff: boolean; isAdmin: boolean };
const AppCtx = createContext<Ctx>({ me: null, refresh: async () => {}, colors: DEFAULT_COLORS, isStaff: false, isAdmin: false });

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const refresh = useCallback(async () => {
    try { const m = await api<Me>('/api/auth/me'); setMe(m); cacheSet('me', m); }
    catch (e) { if (isNetworkError(e)) { const c = cacheGet<Me>('me'); if (c) setMe(c.data); } /* 401: redirecionado */ }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 60_000); // atualiza contador de notificações
    return () => clearInterval(t);
  }, [refresh]);
  const colors = { ...DEFAULT_COLORS, ...(me?.company?.statusColors ?? {}) };
  const role = me?.user.role;
  return <AppCtx.Provider value={{ me, refresh, colors, isStaff: role === 'ADMIN' || role === 'MANAGER', isAdmin: role === 'ADMIN' }}>{children}</AppCtx.Provider>;
}
export const useApp = () => useContext(AppCtx);
