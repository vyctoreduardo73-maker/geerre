import { useEffect, useState } from 'react';
import { Plus, Pencil, QrCode, Search, Crosshair, RefreshCw, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { PageHead, useLoad, Loading, Alert, Modal, Field, useAction, Badge, Empty } from '../components/ui.jsx';
import MapView from '../components/MapView.jsx';

export default function Locations() {
  const { data, loading, error, reload } = useLoad(() => api('/locations'));
  const [edit, setEdit] = useState(null);
  const [qr, setQr] = useState(null);
  return (
    <>
      <PageHead title="Locais autorizados" subtitle="O ponto só é aceito dentro do raio configurado para cada local.">
        <button className="btn btn-primary" onClick={() => setEdit({})}><Plus /> Novo local</button>
      </PageHead>
      {error && <Alert tone="bad">{error.message}</Alert>}
      {loading && !data ? <Loading /> : <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card table-wrap">
          {!data.length ? <Empty>Nenhum local cadastrado.</Empty> : <table className="table">
            <thead><tr><th>Local</th><th>Raio</th><th>Vínculos</th><th>Status</th><th /></tr></thead>
            <tbody>{data.map((l) => <tr key={l.id}>
              <td><b>{l.name}</b><div className="subtle">{l.address || `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`}{l.branch ? ` · ${l.branch}` : ''}</div></td>
              <td className="nowrap">{l.radius_m} m</td>
              <td>{l.applies_to_all ? <Badge tone="b-info">Todos</Badge> : <span className="subtle">{l.employee_ids.length} func. · {l.department_ids.length} depto.</span>}{l.require_qr && <> <Badge>QR</Badge></>}</td>
              <td>{l.active ? <Badge tone="b-good">Ativo</Badge> : <Badge>Inativo</Badge>}</td>
              <td className="actions"><button className="btn btn-sm btn-ghost" title="QR Code" onClick={() => setQr(l)}><QrCode /></button><button className="btn btn-sm btn-ghost" title="Editar" onClick={() => setEdit(l)}><Pencil /></button></td>
            </tr>)}</tbody></table>}
        </div>
        <div className="card card-pad"><MapView height={460} circles={data.map((l) => ({ lat: l.lat, lng: l.lng, radius: l.radius_m, label: `${l.name} (${l.radius_m} m)`, color: l.active ? '#2557d6' : '#7a889c' }))} /></div>
      </div>}
      {edit && <LocationForm loc={edit} onClose={() => setEdit(null)} onDone={reload} />}
      {qr && <QrModal loc={qr} onClose={() => setQr(null)} />}
    </>
  );
}

function LocationForm({ loc, onClose, onDone }) {
  const isNew = !loc.id;
  const [f, setF] = useState({ name: loc.name || '', address: loc.address || '', branch_id: loc.branch_id || '', lat: loc.lat ?? null, lng: loc.lng ?? null, radius_m: loc.radius_m || 100,
    applies_to_all: loc.applies_to_all || false, require_qr: loc.require_qr || false, active: loc.active ?? true, employee_ids: loc.employee_ids || [], department_ids: loc.department_ids || [] });
  const [opts, setOpts] = useState(null);
  const [q, setQ] = useState(loc.address || '');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState('');
  const [run, busy] = useAction();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { Promise.all([api('/org/branches'), api('/org/departments'), api('/employees?active=true')]).then(([branches, departments, employees]) => setOpts({ branches, departments, employees })); }, []);

  const searchAddr = async () => {
    setSearching(true); setSearchErr('');
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=br&q=${encodeURIComponent(q)}`, { headers: { 'Accept-Language': 'pt-BR' } });
      const j = await r.json();
      setResults(j);
      if (!j.length) setSearchErr('Endereço não encontrado. Selecione o ponto diretamente no mapa.');
    } catch { setSearchErr('Busca de endereço indisponível. Selecione o ponto no mapa ou informe as coordenadas.'); } finally { setSearching(false); }
  };
  const useMyPos = () => navigator.geolocation.getCurrentPosition((p) => { set('lat', +p.coords.latitude.toFixed(6)); set('lng', +p.coords.longitude.toFixed(6)); }, () => alert('Não foi possível obter sua localização.'), { enableHighAccuracy: true });
  const save = () => run(() => api(isNew ? '/locations' : `/locations/${loc.id}`, { method: isNew ? 'POST' : 'PUT', body: { ...f, branch_id: f.branch_id || null, lat: Number(f.lat), lng: Number(f.lng), radius_m: Number(f.radius_m) } }),
    'Local salvo.').then(() => { onDone(); onClose(); });

  return (
    <Modal title={isNew ? 'Novo local autorizado' : `Editar — ${loc.name}`} wide onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={busy || f.lat === null || !f.name} onClick={save}>Salvar</button></>}>
      <div className="form-grid">
        <Field label="Nome do local *"><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Ex.: Matriz, Filial 01, Obra…" /></Field>
        <Field label="Filial"><select className="input" value={f.branch_id} onChange={(e) => set('branch_id', e.target.value)}><option value="">—</option>{opts?.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <div className="full field"><span>Pesquisar endereço</span>
          <div className="row"><input className="input" style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchAddr()} placeholder="Rua, número, cidade" />
            <button className="btn" onClick={searchAddr} disabled={searching || !q}><Search /> Buscar</button>
            <button className="btn" onClick={useMyPos} title="Usar minha posição atual"><Crosshair /> Minha posição</button></div>
          {searchErr && <small style={{ color: 'var(--warn)' }}>{searchErr}</small>}
          {results.length > 0 && <div className="stack" style={{ gap: 4 }}>{results.map((r) => <button key={r.place_id} className="btn btn-sm btn-ghost" style={{ justifyContent: 'flex-start', whiteSpace: 'normal', height: 'auto', padding: 6, textAlign: 'left' }}
            onClick={() => { set('lat', +Number(r.lat).toFixed(6)); set('lng', +Number(r.lon).toFixed(6)); set('address', r.display_name.slice(0, 290)); setResults([]); }}>{r.display_name}</button>)}</div>}
        </div>
        <div className="full"><MapView height={300} picked={f.lat !== null ? { lat: Number(f.lat), lng: Number(f.lng), radius: Number(f.radius_m) } : null} onPick={(lat, lng) => { set('lat', +lat.toFixed(6)); set('lng', +lng.toFixed(6)); }} />
          <small className="subtle">Clique no mapa para ajustar o ponto central.</small></div>
        <Field label="Latitude"><input className="input" type="number" step="0.000001" value={f.lat ?? ''} onChange={(e) => set('lat', e.target.value)} /></Field>
        <Field label="Longitude"><input className="input" type="number" step="0.000001" value={f.lng ?? ''} onChange={(e) => set('lng', e.target.value)} /></Field>
        <Field label={`Raio de autorização: ${f.radius_m} m`}><input type="range" min="10" max="1000" step="10" value={f.radius_m} onChange={(e) => set('radius_m', Number(e.target.value))} /></Field>
        <Field label="Endereço"><input className="input" value={f.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <div className="full row">
          <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />Local ativo</label>
          <label className="check"><input type="checkbox" checked={f.applies_to_all} onChange={(e) => set('applies_to_all', e.target.checked)} />Válido para todos os funcionários</label>
          <label className="check"><input type="checkbox" checked={f.require_qr} onChange={(e) => set('require_qr', e.target.checked)} />Exigir leitura de QR Code no local</label>
        </div>
        {!f.applies_to_all && opts && <>
          <div className="field"><span>Departamentos vinculados</span><div className="stack" style={{ gap: 4, maxHeight: 160, overflow: 'auto' }}>{opts.departments.map((d) => <label key={d.id} className="check">
            <input type="checkbox" checked={f.department_ids.includes(d.id)} onChange={(e) => set('department_ids', e.target.checked ? [...f.department_ids, d.id] : f.department_ids.filter((x) => x !== d.id))} />{d.name}</label>)}</div></div>
          <div className="field"><span>Funcionários vinculados</span><div className="stack" style={{ gap: 4, maxHeight: 160, overflow: 'auto' }}>{opts.employees.map((d) => <label key={d.id} className="check">
            <input type="checkbox" checked={f.employee_ids.includes(d.id)} onChange={(e) => set('employee_ids', e.target.checked ? [...f.employee_ids, d.id] : f.employee_ids.filter((x) => x !== d.id))} />{d.full_name}</label>)}</div></div>
        </>}
      </div>
    </Modal>
  );
}

function QrModal({ loc, onClose }) {
  const { data, reload } = useLoad(() => api(`/locations/${loc.id}/qrcode`), [loc.id]);
  const [run] = useAction();
  return (
    <Modal title={`QR Code — ${loc.name}`} onClose={onClose} footer={<>
      <button className="btn" onClick={() => confirm('Gerar novo código? O QR impresso atual deixará de funcionar.') && run(() => api(`/locations/${loc.id}/qrcode/rotate`, { method: 'POST' }), 'Novo QR Code gerado.').then(reload)}><RefreshCw /> Gerar novo</button>
      <button className="btn btn-primary" onClick={() => { const w = window.open(''); w.document.write(`<title>QR ${loc.name}</title><div style="text-align:center;font-family:sans-serif"><h1>${loc.name}</h1><img src="${data.qr}" width="420"><p>Escaneie no momento do registro de ponto</p></div>`); w.print(); }} disabled={!data}><Printer /> Imprimir</button>
    </>}>
      <div style={{ textAlign: 'center' }}>{data ? <img src={data.qr} alt="QR Code do local" width={300} style={{ background: '#fff', borderRadius: 10 }} /> : <Loading />}
        <p className="subtle">Fixe este código no local. Com a opção "Exigir QR Code" ativa, o funcionário precisa escaneá-lo como identificação complementar.</p></div>
    </Modal>
  );
}
