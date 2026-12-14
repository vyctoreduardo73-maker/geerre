import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { AuthProvider, useAuth, useTheme } from './lib/auth.jsx';
import { ToastProvider, Loading } from './components/ui.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';

const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Presence = lazy(() => import('./pages/Presence.jsx'));
const Punch = lazy(() => import('./pages/Punch.jsx'));
const Timesheet = lazy(() => import('./pages/Timesheet.jsx'));
const Requests = lazy(() => import('./pages/Requests.jsx'));
const Documents = lazy(() => import('./pages/Documents.jsx'));
const Employees = lazy(() => import('./pages/Employees.jsx'));
const Locations = lazy(() => import('./pages/Locations.jsx'));
const Schedules = lazy(() => import('./pages/Schedules.jsx'));
const SimpleCrud = lazy(() => import('./pages/SimpleCrud.jsx'));
const Reports = lazy(() => import('./pages/Reports.jsx'));
const Security = lazy(() => import('./pages/Security.jsx'));
const Audit = lazy(() => import('./pages/Audit.jsx'));
const Users = lazy(() => import('./pages/Users.jsx'));
const Settings = lazy(() => import('./pages/Settings.jsx'));
const Companies = lazy(() => import('./pages/Companies.jsx'));
const Notifications = lazy(() => import('./pages/Notifications.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Privacy = lazy(() => import('./pages/Privacy.jsx'));
const Kiosk = lazy(() => import('./pages/Kiosk.jsx'));

function Home() {
  const { role, me } = useAuth();
  if (role === 'kiosk') return <Navigate to="/terminal" replace />;
  if (role === 'employee') return <Navigate to="/ponto" replace />;
  if (role === 'superadmin' && !me.company) return <Navigate to="/empresas" replace />;
  return <Navigate to="/dashboard" replace />;
}

function Guard({ roles, children }) {
  const { role } = useAuth();
  if (roles && !roles.includes(role)) return <Navigate to="/" replace />;
  return children;
}

function Root() {
  useTheme();
  const { me } = useAuth();
  if (me === undefined) return <Loading />;
  const invite = window.location.pathname.match(/^\/cadastro\/([\w-]{10,100})$/);
  if (invite) return <Signup token={invite[1]} />;
  if (!me || me.stage !== 'full') return <Login />;
  const staff = ['manager', 'company_admin', 'superadmin'];
  const admin = ['company_admin', 'superadmin'];
  if (me.user.role === 'kiosk') {
    return <Suspense fallback={<Loading />}><Routes><Route path="*" element={<Kiosk />} /></Routes></Suspense>;
  }
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="ponto" element={<Punch />} />
          <Route path="espelho" element={<Timesheet />} />
          <Route path="solicitacoes" element={<Requests />} />
          <Route path="documentos" element={<Documents />} />
          <Route path="dashboard" element={<Guard roles={staff}><Dashboard /></Guard>} />
          <Route path="presenca" element={<Guard roles={staff}><Presence /></Guard>} />
          <Route path="funcionarios" element={<Guard roles={staff}><Employees /></Guard>} />
          <Route path="relatorios" element={<Guard roles={staff}><Reports /></Guard>} />
          <Route path="banco-horas" element={<Guard roles={staff}><Reports initial="hour_bank" /></Guard>} />
          <Route path="seguranca" element={<Guard roles={staff}><Security /></Guard>} />
          <Route path="locais" element={<Guard roles={admin}><Locations /></Guard>} />
          <Route path="escalas" element={<Guard roles={admin}><Schedules /></Guard>} />
          <Route path="departamentos" element={<Guard roles={admin}><SimpleCrud kind="departments" /></Guard>} />
          <Route path="filiais" element={<Guard roles={admin}><SimpleCrud kind="branches" /></Guard>} />
          <Route path="feriados" element={<Guard roles={admin}><SimpleCrud kind="holidays" /></Guard>} />
          <Route path="usuarios" element={<Guard roles={admin}><Users /></Guard>} />
          <Route path="auditoria" element={<Guard roles={admin}><Audit /></Guard>} />
          <Route path="configuracoes" element={<Guard roles={admin}><Settings /></Guard>} />
          <Route path="empresas" element={<Guard roles={['superadmin']}><Companies /></Guard>} />
          <Route path="notificacoes" element={<Notifications />} />
          <Route path="perfil" element={<Profile />} />
          <Route path="privacidade" element={<Privacy />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
