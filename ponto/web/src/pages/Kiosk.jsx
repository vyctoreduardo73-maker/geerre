import { useCallback, useEffect, useRef, useState } from 'react';
import { LogOut, CheckCircle2, XCircle, MapPin } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { watchLocation, haversine } from '../lib/geo.js';
import FaceCapture from '../components/FaceCapture.jsx';
import { Loading, Alert } from '../components/ui.jsx';

/** Terminal compartilhado: identifica automaticamente o funcionário pelo rosto (1:N). */
export default function Kiosk() {
  const { logout } = useAuth();
  const [info, setInfo] = useState(null);
  const [geo, setGeo] = useState({ readings: [] });
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState(null);
  const [key, setKey] = useState(0);
  const offset = useRef(0);
  useEffect(() => { api('/punch/kiosk/info').then((d) => { setInfo(d); offset.current = new Date(d.server_time) - Date.now(); }).catch((e) => setMsg({ ok: false, text: e.message })); }, []);
  useEffect(() => watchLocation(setGeo), []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now() + offset.current), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => { setMsg(null); setKey((k) => k + 1); }, 6000); return () => clearTimeout(t); }, [msg]);

  const submit = useCallback(async (face) => {
    try {
      const r = await api('/punch/kiosk', { method: 'POST', body: { ...face, readings: geo.readings, client_tz: Intl.DateTimeFormat().resolvedOptions().timeZone, client_request_id: crypto.randomUUID() } });
      setMsg({ ok: true, text: `${r.employee.name}: ${r.type_label} registrada às ${r.local_time}`, sub: `Protocolo ${r.protocol}` });
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }, [geo]);

  if (!info && !msg) return <div className="kiosk"><Loading /></div>;
  const dist = info && geo.best ? haversine(geo.best.lat, geo.best.lng, info.location.lat, info.location.lng) : null;
  return (
    <div className="kiosk">
      <div className="row between">
        <div><h1 style={{ color: '#fff' }}>{info?.company.name}</h1><div style={{ opacity: 0.7 }}><MapPin size={13} /> {info?.location.name}{dist !== null ? ` · ${Math.round(dist)} m do ponto central` : ''}</div></div>
        <div style={{ textAlign: 'right' }}><div className="clock">{new Date(now).toLocaleTimeString('pt-BR', { timeZone: info?.company.timezone })}</div>
          <div style={{ opacity: 0.7 }}>{new Date(now).toLocaleDateString('pt-BR', { timeZone: info?.company.timezone, dateStyle: 'full' })}</div></div>
      </div>
      <div style={{ maxWidth: 720, width: '100%', margin: '0 auto' }}>
        {msg ? (
          <div className="card card-pad" style={{ textAlign: 'center', padding: 40 }}>
            {msg.ok ? <CheckCircle2 size={64} color="var(--good)" /> : <XCircle size={64} color="var(--bad)" />}
            <h2 style={{ marginTop: 12 }}>{msg.text}</h2>{msg.sub && <p className="mono muted">{msg.sub}</p>}
          </div>
        ) : <FaceCapture key={key} purpose="punch" onCapture={submit} actionLabel="Registrar ponto" />}
        {geo.error && <div style={{ marginTop: 12 }}><Alert tone="bad">{geo.error}</Alert></div>}
      </div>
      <div style={{ marginTop: 'auto', textAlign: 'right' }}><button className="btn btn-ghost" style={{ color: '#aab' }} onClick={logout}><LogOut /> Sair do terminal</button></div>
    </div>
  );
}
