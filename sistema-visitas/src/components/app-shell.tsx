'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import {
  LayoutDashboard, CalendarDays, ClipboardList, Users, UserCog, BarChart3, Bell, Settings, ShieldCheck, LogOut, Moon, Sun, Menu, X, Smartphone, Briefcase, Plus, KeyRound,
} from 'lucide-react';
import { useApp } from './app-context';
import { ROLE_LABEL } from '@/lib/constants';
import { api } from '@/lib/client';
import { clearOfflineData, listQueue } from '@/lib/offline';
import { OfflineSync } from './offline-sync';
import { ChangePasswordModal } from './change-password';

type Item = { href: string; label: string; icon: React.ElementType; roles?: ('ADMIN' | 'MANAGER' | 'EMPLOYEE')[]; employeeOnly?: boolean };

const NAV: { section?: string; items: Item[] }[] = [
  {
    items: [
      { href: '/dashboard', label: 'Painel', icon: LayoutDashboard, roles: ['ADMIN', 'MANAGER'] },
      { href: '/minha-agenda', label: 'Minha agenda', icon: Smartphone, employeeOnly: true },
      { href: '/agenda', label: 'Calendário', icon: CalendarDays },
      { href: '/visitas', label: 'Visitas', icon: ClipboardList },
      { href: '/clientes', label: 'Clientes', icon: Users, roles: ['ADMIN', 'MANAGER'] },
      { href: '/funcionarios', label: 'Funcionários', icon: Briefcase, roles: ['ADMIN', 'MANAGER'] },
      { href: '/relatorios', label: 'Relatórios', icon: BarChart3, roles: ['ADMIN', 'MANAGER'] },
      { href: '/notificacoes', label: 'Notificações', icon: Bell },
    ],
  },
  {
    section: 'Administração',
    items: [
      { href: '/usuarios', label: 'Usuários e permissões', icon: UserCog, roles: ['ADMIN'] },
      { href: '/configuracoes', label: 'Configurações', icon: Settings, roles: ['ADMIN'] },
      { href: '/auditoria', label: 'Auditoria', icon: ShieldCheck, roles: ['ADMIN'] },
    ],
  },
];

export function useTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
  };
  return { dark, toggle };
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me } = useApp();
  const pathname = usePathname();
  const router = useRouter();
  const [drawer, setDrawer] = useState(false);
  const [pwd, setPwd] = useState(false);
  const { dark, toggle } = useTheme();

  useEffect(() => setDrawer(false), [pathname]);

  const role = me?.user.role;
  const visible = (i: Item) => (!i.roles || (role && i.roles.includes(role))) && (!i.employeeOnly || !!me?.user.employeeId);
  const sections = NAV.map((s) => ({ ...s, items: s.items.filter(visible) })).filter((s) => s.items.length);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');

  const logout = async () => {
    const pending = me ? (await listQueue(me.user.id).catch(() => [])).length : 0;
    if (pending && !window.confirm(`Há ${pending} ação(ões) feitas sem sinal que ainda não foram enviadas. Elas serão enviadas quando você entrar de novo. Sair mesmo assim?`)) return;
    await api('/api/auth/logout', { method: 'POST' });
    await clearOfflineData();
    router.replace('/login');
  };

  const bottom: Item[] = role === 'EMPLOYEE'
    ? [{ href: '/minha-agenda', label: 'Hoje', icon: Smartphone }, { href: '/agenda', label: 'Calendário', icon: CalendarDays }, { href: '/visitas', label: 'Visitas', icon: ClipboardList }, { href: '/notificacoes', label: 'Avisos', icon: Bell }]
    : [{ href: '/dashboard', label: 'Painel', icon: LayoutDashboard }, { href: '/agenda', label: 'Agenda', icon: CalendarDays }, { href: '/visitas/nova', label: 'Agendar', icon: Plus }, { href: '/visitas', label: 'Visitas', icon: ClipboardList }];

  const NavList = () => (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
      {sections.map((s, idx) => (
        <div key={idx}>
          {s.section && <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s.section}</p>}
          <ul className="space-y-1">
            {s.items.map((i) => (
              <li key={i.href}>
                <Link href={i.href} className={clsx('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                  isActive(i.href) ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')}>
                  <i.icon className="h-[18px] w-[18px]" />
                  <span className="flex-1">{i.label}</span>
                  {i.href === '/notificacoes' && !!me?.unread && <span className={clsx('rounded-full px-1.5 text-[11px] font-bold', isActive(i.href) ? 'bg-white text-brand-700' : 'bg-red-500 text-white')}>{me.unread > 99 ? '99+' : me.unread}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  const Brand = () => (
    <div className="flex items-center gap-3">
      {me?.company.logo
        ? <img src={me.company.logo} alt="" className="h-9 w-9 rounded-xl object-contain" />
        : <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white"><CalendarDays className="h-5 w-5" /></div>}
      <div className="min-w-0 leading-tight">
        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{me?.company.name ?? 'Agenda de Visitas'}</p>
        <p className="text-[11px] text-slate-500">Gestão de visitas</p>
      </div>
    </div>
  );

  const UserBox = () => (
    <div className="border-t border-slate-200 p-3 dark:border-slate-800">
      <div className="flex items-center gap-3 rounded-xl px-2 py-2">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-200 text-sm font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-100">{me?.user.name?.[0]?.toUpperCase() ?? '?'}</div>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">{me?.user.name}</p>
          <p className="truncate text-xs text-slate-500">{role ? ROLE_LABEL[role] : ''}</p>
        </div>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-1">
        <button onClick={toggle} className="btn-ghost px-2 py-2" title={dark ? 'Tema claro' : 'Tema escuro'} aria-label="Alternar tema">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
        <button onClick={() => setPwd(true)} className="btn-ghost px-2 py-2" title="Alterar senha" aria-label="Alterar senha"><KeyRound className="h-4 w-4" /></button>
        <button onClick={logout} className="btn-ghost px-2 py-2 text-red-600 dark:text-red-400" title="Sair" aria-label="Sair"><LogOut className="h-4 w-4" /></button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      {/* Menu lateral (computador) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800"><Brand /></div>
        <NavList />
        <UserBox />
      </aside>

      {/* Barra superior (celular/tablet) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 lg:hidden no-print">
        <button className="btn-ghost -ml-2 p-2" onClick={() => setDrawer(true)} aria-label="Abrir menu"><Menu className="h-6 w-6" /></button>
        <Brand />
        <Link href="/notificacoes" className="btn-ghost relative -mr-2 p-2" aria-label="Notificações">
          <Bell className="h-6 w-6" />
          {!!me?.unread && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{me.unread > 9 ? '9+' : me.unread}</span>}
        </Link>
      </header>

      {/* Gaveta de menu (celular) */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setDrawer(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4 dark:border-slate-800">
              <Brand />
              <button className="btn-ghost p-2" onClick={() => setDrawer(false)} aria-label="Fechar menu"><X className="h-5 w-5" /></button>
            </div>
            <NavList />
            <UserBox />
          </aside>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8"><OfflineSync />{children}</main>

      {/* Navegação inferior (celular) */}
      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 lg:hidden no-print">
        {bottom.map((i) => (
          <Link key={i.href} href={i.href} className={clsx('flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold', isActive(i.href) && (i.href !== '/visitas' || !pathname.startsWith('/visitas/nova')) ? 'text-brand-600 dark:text-brand-400' : 'text-slate-500')}>
            <i.icon className="h-6 w-6" />{i.label}
          </Link>
        ))}
      </nav>
      <ChangePasswordModal open={pwd} onClose={() => setPwd(false)} />
    </div>
  );
}
