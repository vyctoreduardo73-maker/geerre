import { useState, useEffect } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ScanFace, CalendarDays, FileEdit, FileText, Users, MapPin, Clock3, Building2, BarChart3, ShieldAlert,
  ScrollText, Bell, Settings, LogOut, Menu, Moon, Sun, UserCircle, Network, CalendarOff, Landmark, KeyRound, Activity, Lock, WifiOff,
} from 'lucide-react';
import { useAuth, useTheme } from '../lib/auth.jsx';
import { ROLE_LABELS, initials } from '../lib/format.js';
import { api } from '../lib/api.js';

const NAV = [
  { group: 'Meu ponto', roles: ['manager', 'employee', 'company_admin'], needEmployee: true, items: [
    ['/ponto', 'Registrar ponto', ScanFace],
    ['/espelho', 'Espelho de ponto', CalendarDays],
    ['/solicitacoes', 'Solicitações', FileEdit],
    ['/documentos', 'Documentos e atestados', FileText],
  ] },
  { group: 'Gestão', roles: ['manager', 'company_admin', 'superadmin'], items: [
    ['/dashboard', 'Dashboard', LayoutDashboard],
    ['/presenca', 'Presença em tempo real', Activity],
    ['/funcionarios', 'Funcionários', Users],
    ['/relatorios', 'Relatórios', BarChart3],
    ['/seguranca', 'Segurança e fraudes', ShieldAlert],
  ] },
  { group: 'Cadastros', roles: ['company_admin', 'superadmin'], items: [
    ['/locais', 'Locais autorizados', MapPin],
    ['/escalas', 'Horários e escalas', Clock3],
    ['/departamentos', 'Departamentos', Network],
    ['/filiais', 'Filiais', Landmark],
    ['/feriados', 'Feriados', CalendarOff],
  ] },
  { group: 'Administração', roles: ['company_admin', 'superadmin'], items: [
    ['/usuarios', 'Usuários e acessos', KeyRound],
    ['/auditoria', 'Auditoria', ScrollText],
    ['/configuracoes', 'Configurações', Settings],
  ] },
  { group: 'Plataforma', roles: ['superadmin'], items: [['/empresas', 'Empresas', Building2]] },
];

export default function Layout() {
  const { me, role, logout, refresh } = useAuth();
  const [theme, toggleTheme] = useTheme();
  const [open, setOpen] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [companies, setCompanies] = useState([]);
  const loc = useLocation();
  const nav = useNavigate();
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  useEffect(() => { if (role === 'superadmin') api('/admin/companies').then(setCompanies).catch(() => {}); }, [role]);

  const user = me.user;
  const hasEmployee = !!user.employee_id;
  const groups = NAV.filter((g) => g.roles.includes(role) && (!g.needEmployee || hasEmployee));

  // Funcionário: tela simples, sem menu lateral — só bater o ponto
  if (role === 'employee') {
    const tabs = [['/ponto', 'Ponto', ScanFace], ['/espelho', 'Registros', CalendarDays], ['/solicitacoes', 'Pedidos', FileEdit], ['/perfil', 'Perfil', UserCircle]];
    return (
      <div className="emp-app">
        <header className="emp-top">
          <div className="brand-mark"><ScanFace size={18} color="#fff" /></div>
          <div className="emp-who"><b>{user.name.split(' ')[0]}</b><small>{me.company?.name}</small></div>
          {!online && <span className="badge b-bad"><WifiOff />Sem internet</span>}
          <button className="btn btn-ghost btn-icon" onClick={logout} aria-label="Sair" title="Sair"><LogOut /></button>
        </header>
        <main className="emp-main">
          {user.must_change_password && loc.pathname !== '/perfil' && (
            <div className="alert alert-warn" style={{ marginBottom: 12 }}><Lock /><div>Primeiro acesso: <NavLink to="/perfil">troque sua senha aqui</NavLink>.</div></div>
          )}
          <Outlet />
        </main>
        <nav className="emp-tabs" aria-label="Menu">
          {tabs.map(([to, label, Icon]) => <NavLink key={to} to={to}><Icon /><span>{label}</span></NavLink>)}
        </nav>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`} aria-label="Menu principal">
        <div className="brand">
          <div className="brand-mark"><ScanFace size={19} color="#fff" /></div>
          <div>Ponto Facial<small>{me.company?.name || 'Plataforma'}</small></div>
        </div>
        <nav className="nav">
          {groups.map((g) => (
            <div key={g.group} style={{ display: 'contents' }}>
              <div className="nav-group">{g.group}</div>
              {g.items.map(([to, label, Icon]) => (
                <NavLink key={to} to={to}><Icon />{label}</NavLink>
              ))}
            </div>
          ))}
          <div className="nav-group">Conta</div>
          <NavLink to="/notificacoes"><Bell />Notificações{me.unread > 0 && <span className="count">{me.unread}</span>}</NavLink>
          <NavLink to="/perfil"><UserCircle />Meu perfil e segurança</NavLink>
          <NavLink to="/privacidade"><Lock />Privacidade (LGPD)</NavLink>
        </nav>
      </aside>
      <div className={`backdrop ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon menu-btn" onClick={() => setOpen(true)} aria-label="Abrir menu"><Menu /></button>
          {role === 'superadmin' && (
            <select className="input" style={{ maxWidth: 260 }} value={me.company?.id || ''} aria-label="Empresa em contexto"
              onChange={async (e) => { const { setCompanyContext } = await import('../lib/api.js'); setCompanyContext(e.target.value); await refresh(); nav('/dashboard'); }}>
              <option value="">— selecione a empresa —</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <div className="spacer" />
          {!online && <span className="badge b-bad"><WifiOff />Sem internet</span>}
          <button className="btn btn-ghost btn-icon" onClick={toggleTheme} aria-label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'} title="Alternar tema">
            {theme === 'dark' ? <Sun /> : <Moon />}
          </button>
          <NavLink to="/notificacoes" className="btn btn-ghost btn-icon" aria-label="Notificações" style={{ position: 'relative' }}>
            <Bell />{me.unread > 0 && <span className="count" style={{ position: 'absolute', top: 2, right: 0, background: '#ef4444', color: '#fff', fontSize: 10, borderRadius: 99, padding: '0 5px', fontWeight: 700 }}>{me.unread}</span>}
          </NavLink>
          <div className="row" style={{ gap: 8 }}>
            <div className="avatar">{initials(user.name)}</div>
            <div style={{ lineHeight: 1.2 }} className="hide-sm">
              <div style={{ fontWeight: 600, fontSize: 13 }}>{user.name}</div>
              <div className="subtle">{ROLE_LABELS[role]}</div>
            </div>
          </div>
          <button className="btn btn-ghost btn-icon" onClick={logout} aria-label="Sair" title="Sair"><LogOut /></button>
        </header>
        <main className="content">
          {user.must_change_password && loc.pathname !== '/perfil' && (
            <div className="alert alert-warn" style={{ marginBottom: 16 }}><Lock /><div>Você está usando uma senha temporária. <NavLink to="/perfil">Altere sua senha agora</NavLink>.</div></div>
          )}
          {role === 'superadmin' && !me.company && !['/empresas', '/perfil', '/notificacoes', '/privacidade'].includes(loc.pathname)
            ? <div className="alert alert-info"><Building2 /><div>Selecione uma empresa no topo da página ou gerencie as <NavLink to="/empresas">empresas</NavLink>.</div></div>
            : <Outlet />}
        </main>
      </div>
    </div>
  );
}
