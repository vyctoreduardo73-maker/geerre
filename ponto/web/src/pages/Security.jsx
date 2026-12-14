import { useState } from 'react';
import { ShieldCheck, ShieldAlert, Image as ImageIcon } from 'lucide-react';
import { api, blobUrl } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { PageHead, useLoad, Loading, Alert, Tabs, Empty, Badge, Modal } from '../components/ui.jsx';
import MapView from '../components/MapView.jsx';
import { fmtDateTime, PUNCH_LABELS } from '../lib/format.js';

export default function Security() {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState('attempts');
  const attempts = useLoad(() => api('/security/attempts'));
  const susp = useLoad(() => api('/security/suspicious'));
  const map = useLoad(() => api('/locations/map/data?days=30'));
  const integrity = useLoad(() => (isAdmin ? api('/security/integrity') : Promise.resolve(null)));
  const [photo, setPhoto] = useState(null);
  return (
    <>
      <PageHead title="Segurança e prevenção a fraudes" subtitle="Tentativas bloqueadas, registros suspeitos e integridade dos registros." />
      <Alert tone="info" title="Sobre a localização do navegador">As coordenadas informadas pelo navegador podem ser falsificadas por aplicativos ou ferramentas. O sistema aplica heurísticas (precisão irrealista, leituras sem variação, deslocamento impossível, fuso divergente, coordenadas digitadas) e sinaliza os casos suspeitos para revisão — isso reduz, mas não elimina, o risco.</Alert>
      {integrity.data && <div style={{ marginTop: 12 }}>{integrity.data.ok
        ? <Alert tone="good" title="Cadeia de integridade válida"><ShieldCheck size={14} /> {integrity.data.total} registros verificados — nenhuma alteração detectada nos hashes SHA-256.</Alert>
        : <Alert tone="bad" title="Inconsistência na cadeia de registros">{integrity.data.broken.length} registro(s) com hash inválido: {integrity.data.broken.map((b) => b.nsr).join(', ')}</Alert>}</div>}
      <div style={{ marginTop: 16 }}><Tabs value={tab} onChange={setTab} tabs={[['attempts', `Tentativas bloqueadas (${attempts.data?.length ?? '…'})`], ['suspicious', `Registros suspeitos (${susp.data?.length ?? '…'})`], ['map', 'Mapa']]} /></div>
      {tab === 'attempts' && (attempts.loading ? <Loading /> : <div className="card table-wrap">{!attempts.data?.length ? <Empty icon={ShieldCheck}>Nenhuma tentativa bloqueada.</Empty> :
        <table className="table"><thead><tr><th>Quando</th><th>Funcionário</th><th>Motivo</th><th>Distância</th><th>Detalhes</th><th>IP</th></tr></thead>
          <tbody>{attempts.data.map((a) => <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.full_name || <i>não identificado</i>}</td>
            <td className="wrap">{a.message}{a.suspicious && <> <Badge tone="b-bad" icon={ShieldAlert}>Suspeito</Badge></>}</td>
            <td className="nowrap">{a.distance_m != null ? `${Math.round(a.distance_m)} m${a.location ? ` de ${a.location}` : ''}` : '—'}</td>
            <td className="wrap subtle">{[...(a.details?.suspicious || []), ...(a.details?.reasons || [])].join('; ') || '—'}</td><td className="mono subtle">{a.ip}</td></tr>)}</tbody></table>}</div>)}
      {tab === 'suspicious' && (susp.loading ? <Loading /> : <div className="card table-wrap">{!susp.data?.length ? <Empty icon={ShieldCheck}>Nenhum registro suspeito.</Empty> :
        <table className="table"><thead><tr><th>Quando</th><th>Funcionário</th><th>Tipo</th><th>Local</th><th>Indícios</th><th /></tr></thead>
          <tbody>{susp.data.map((p) => <tr key={p.id}><td className="nowrap">{fmtDateTime(p.punched_at)}</td><td>{p.full_name}</td><td>{PUNCH_LABELS[p.type]}</td><td>{p.location_name} ({Math.round(p.distance_m)} m)</td>
            <td className="wrap">{p.suspicion_reasons.map((r) => <Badge key={r} tone="b-warn">{r}</Badge>)}</td>
            <td className="actions"><button className="btn btn-sm btn-ghost" onClick={async () => { try { setPhoto(await blobUrl(`/punch/${p.id}/evidence`)); } catch (e) { alert(e.message); } }}><ImageIcon /> Evidência</button></td></tr>)}</tbody></table>}</div>)}
      {tab === 'map' && map.data && <div className="card card-pad stack">
        <MapView height={520} circles={map.data.locations.map((l) => ({ lat: l.lat, lng: l.lng, radius: l.radius_m, label: l.name }))}
          points={[...map.data.punches.filter((p) => p.suspicious).map((p) => ({ lat: p.lat, lng: p.lng, label: `Suspeito: ${p.full_name}`, color: '#f2a600' })),
            ...map.data.attempts.map((a) => ({ lat: a.lat, lng: a.lng, label: `${a.full_name || '?'}: ${a.message}`, color: '#c62828' }))]} />
        <div className="legend"><span><i style={{ background: '#c62828' }} />Tentativa bloqueada</span><span><i style={{ background: '#f2a600' }} />Registro suspeito</span><span><i style={{ background: '#2557d6', opacity: 0.3 }} />Área autorizada</span></div>
      </div>}
      {photo && <Modal title="Foto de evidência" onClose={() => { URL.revokeObjectURL(photo); setPhoto(null); }}><img src={photo} alt="Evidência" style={{ width: '100%', borderRadius: 8 }} /></Modal>}
    </>
  );
}
