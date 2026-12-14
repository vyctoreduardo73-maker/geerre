import { useEffect, useState } from 'react';
import { Users, UserCheck, UserX, Coffee, LogOut, Clock } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHead, useLoad, Loading, Badge, Stat, Empty, Alert } from '../components/ui.jsx';
import MapView from '../components/MapView.jsx';

const STATUS = {
  present: ['Trabalhando', 'b-good'], on_break: ['Em intervalo', 'b-info'], finished: ['Encerrou', ''], absent: ['Ausente', 'b-bad'],
  waiting: ['Aguardando horário', 'b-warn'], not_expected: ['Folga / sem jornada', ''],
};

export default function Presence() {
  const { data: d, loading, error, reload } = useLoad(() => api('/dashboard?period=today'));
  const { data: map } = useLoad(() => api('/locations/map/data?days=1'));
  const [filter, setFilter] = useState('');
  useEffect(() => { const t = setInterval(reload, 60_000); return () => clearInterval(t); }, [reload]);
  if (loading && !d) return <Loading />;
  if (error) return <Alert tone="bad">{error.message}</Alert>;
  const people = d.people.filter((p) => !filter || p.status === filter);
  return (
    <>
      <PageHead title="Presença em tempo real" subtitle="Atualizado automaticamente a cada minuto." />
      <div className="stats" style={{ marginBottom: 16 }}>
        <Stat label="Total" value={d.live.total} icon={Users} tone="info" />
        <Stat label="Trabalhando" value={d.live.present} icon={UserCheck} tone="good" />
        <Stat label="Em intervalo" value={d.live.on_break} icon={Coffee} />
        <Stat label="Encerraram" value={d.live.finished} icon={LogOut} />
        <Stat label="Ausentes" value={d.live.absent} icon={UserX} tone="bad" />
        <Stat label="Aguardando" value={d.live.waiting} icon={Clock} tone="warn" />
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="card-head"><h3>Funcionários</h3>
            <select className="input" style={{ width: 200 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar status">
              <option value="">Todos os status</option>{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}
            </select></div>
          <div className="table-wrap">
            {people.length === 0 ? <Empty /> : <table className="table"><thead><tr><th>Funcionário</th><th>Status</th><th>Último registro</th><th>Local</th></tr></thead>
              <tbody>{people.map((p) => <tr key={p.id}>
                <td><b>{p.name}</b><div className="subtle">{p.department || '—'}</div></td>
                <td><Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>{p.late_min > 0 && <> <Badge tone="b-warn">Atraso {p.late_min} min</Badge></>}</td>
                <td className="nowrap">{p.last_type ? `${p.last_type} às ${p.last_time}` : '—'}</td>
                <td>{p.location || '—'}</td>
              </tr>)}</tbody></table>}
          </div>
        </div>
        <div className="stack">
          <div className="card card-pad stack">
            <h3>Mapa de registros de hoje</h3>
            {map && <MapView circles={map.locations.filter((l) => l.active).map((l) => ({ lat: l.lat, lng: l.lng, radius: l.radius_m, label: l.name }))}
              points={[...map.punches.map((p) => ({ lat: p.lat, lng: p.lng, label: `${p.full_name} — ${new Date(p.punched_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, color: '#257de0' })),
                ...map.attempts.map((a) => ({ lat: a.lat, lng: a.lng, label: `Bloqueado: ${a.full_name || '?'} — ${a.message}`, color: '#c62828' }))]} />}
            <div className="legend"><span><i style={{ background: '#257de0' }} />Registro aceito</span><span><i style={{ background: '#c62828' }} />Tentativa bloqueada</span><span><i style={{ background: '#2557d6', opacity: 0.3 }} />Área autorizada</span></div>
          </div>
          <div className="card card-pad stack">
            <h3>Por unidade</h3>
            {d.by_unit.map((u) => <div key={u.id} className="row between"><span>{u.name}</span><Badge tone={u.present.length ? 'b-good' : ''}>{u.present.length}</Badge></div>)}
          </div>
        </div>
      </div>
    </>
  );
}
