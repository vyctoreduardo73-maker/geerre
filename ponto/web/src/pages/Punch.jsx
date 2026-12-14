import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, ScanFace, Clock, CheckCircle2, XCircle, Loader2, Download, QrCode, WifiOff, ShieldCheck, AlertTriangle } from 'lucide-react';
import { api, download } from '../lib/api.js';
import { watchLocation, haversine } from '../lib/geo.js';
import { useAuth } from '../lib/auth.jsx';
import FaceCapture from '../components/FaceCapture.jsx';
import MapView from '../components/MapView.jsx';
import QrScanner from '../components/QrScanner.jsx';
import FaceEnroll from '../components/FaceEnroll.jsx';
import { Alert, Loading, PageHead, Badge, useLoad, Modal } from '../components/ui.jsx';
import { fmtDate } from '../lib/format.js';

function useServerClock(serverIso) {
  const offset = useRef(0);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (serverIso) offset.current = new Date(serverIso).getTime() - Date.now(); }, [serverIso]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now() + offset.current), 1000); return () => clearInterval(t); }, []);
  return now;
}

const Check = ({ state, title, detail }) => {
  const icon = state === 'ok' ? <CheckCircle2 color="var(--good)" /> : state === 'bad' ? <XCircle color="var(--bad)" /> : state === 'warn' ? <AlertTriangle color="var(--warn)" /> : <Loader2 className="spin" color="var(--text-3)" />;
  return <div className="check-item">{icon}<div><div className="t">{title}</div><div className="d">{detail}</div></div></div>;
};

export default function Punch() {
  const { refresh: refreshMe, role } = useAuth();
  const { data: st, error, loading, reload } = useLoad(() => api('/punch/status'));
  const [geo, setGeo] = useState({ readings: [], best: null, error: null });
  const [cam, setCam] = useState(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [type, setType] = useState('');
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState(null);
  const [qr, setQr] = useState('');
  const [scanQr, setScanQr] = useState(false);
  const now = useServerClock(st?.server_time);

  useEffect(() => watchLocation(setGeo), []);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  useEffect(() => { if (st?.allowed?.length) setType(st.allowed[0].type); }, [st]);

  const nearest = useMemo(() => {
    if (!geo.best || !st?.locations?.length) return null;
    return st.locations.map((l) => ({ ...l, distance: haversine(geo.best.lat, geo.best.lng, l.lat, l.lng) })).sort((a, b) => a.distance - b.distance)[0];
  }, [geo.best, st]);
  const inside = nearest && nearest.distance <= nearest.radius_m;

  const submit = useCallback(async (face) => {
    setFailure(null);
    if (!navigator.onLine) { setFailure({ error: 'Sem conexão com a internet. O ponto NÃO foi registrado. Conecte-se e tente novamente.' }); return; }
    try {
      const r = await api('/punch', { method: 'POST', body: {
        ...face, readings: geo.readings, gps_error: geo.error || undefined, client_tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        type: type || undefined, qr: qr || undefined, client_request_id: crypto.randomUUID(),
      } });
      setResult(r); setQr('');
      reload(); refreshMe();
    } catch (e) {
      setFailure({ error: e.message, code: e.code, body: e.body });
      reload();
    }
  }, [geo, type, qr, reload, refreshMe]);

  if (loading && !st) return <Loading />;
  if (error) return <Alert tone="bad">{error.message}</Alert>;

  const tz = st.timezone;
  const dateStr = new Date(now).toLocaleDateString('pt-BR', { timeZone: tz, weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const timeStr = new Date(now).toLocaleTimeString('pt-BR', { timeZone: tz });
  const needsQr = nearest?.require_qr;

  if (!st.employee.face_enrolled || !st.consent) {
    return (
      <>
        <PageHead title="Cadastro facial" subtitle="Antes de registrar o ponto, é necessário cadastrar sua biometria facial." />
        <FaceEnroll employeeId={st.employee.id} self onDone={() => { reload(); refreshMe(); }} />
      </>
    );
  }

  const blocked = st.blocked;
  if (role === 'employee') {
    return <SimplePunch {...{ st, now, tz, result, setResult, blocked, failure, type, setType, needsQr, qr, setScanQr, scanQr, setQr, submit, online, geo, nearest, inside, setCam }} />;
  }
  const gpsState = geo.error ? 'bad' : !geo.best ? 'wait' : geo.best.accuracy > st.max_gps_accuracy_m ? 'warn' : 'ok';

  return (
    <>
      <PageHead title="Registrar ponto" subtitle="A validação de identidade, localização e horário é feita no servidor no momento do registro." />
      {!online && <div style={{ marginBottom: 12 }}><Alert tone="bad" title="Sem conexão com a internet"><WifiOff size={14} /> Registros não podem ser confirmados offline. Reconecte-se para registrar o ponto.</Alert></div>}
      <div className="punch-grid">
        <div className="card card-pad stack">
          <div className="row between">
            <div className="row">
              <div className="avatar lg">{st.employee.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
              <div>
                <h2>{st.employee.name}</h2>
                <div className="subtle">Matrícula {st.employee.registration}{st.employee.position ? ` · ${st.employee.position}` : ''}</div>
                <div className="subtle">Escala: {st.employee.schedule || 'não definida'}</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="clock" aria-live="off">{timeStr}</div>
              <div className="subtle" style={{ textTransform: 'capitalize' }}>{dateStr}</div>
              <div className="subtle"><Clock size={11} /> Horário oficial do servidor</div>
            </div>
          </div>

          {result ? (
            <Receipt r={result} onNew={() => setResult(null)} />
          ) : blocked ? (
            <Alert tone="warn" title="Registro indisponível">{blocked.message}</Alert>
          ) : (
            <>
              {st.allowed.length > 1 && (
                <div className="row">
                  <span className="muted" style={{ fontWeight: 600 }}>Tipo de registro:</span>
                  <div className="seg">{st.allowed.map((a) => <button key={a.type} className={type === a.type ? 'on' : ''} onClick={() => setType(a.type)}>{a.label}</button>)}</div>
                </div>
              )}
              {st.allowed.length === 1 && <div className="row"><span className="muted">Próximo registro:</span> <Badge tone="b-info">{st.allowed[0].label}</Badge></div>}
              {failure && <Alert tone="bad" title="Ponto NÃO registrado">{failure.error}{failure.body?.distance_m ? ` (distância: ${failure.body.distance_m} m; raio permitido: ${failure.body.radius_m} m — ${failure.body.location})` : ''}</Alert>}
              {needsQr && (
                <div className="row">
                  <button className="btn" onClick={() => setScanQr(true)}><QrCode /> {qr ? 'QR Code lido ✓' : 'Ler QR Code do local'}</button>
                  <span className="subtle">Este local exige leitura do QR Code fixado na unidade.</span>
                </div>
              )}
              <FaceCapture purpose="punch" onCapture={submit} onStream={setCam} disabled={!online || (needsQr && !qr)} actionLabel="REGISTRAR PONTO" />
            </>
          )}
        </div>

        <div className="stack">
          <div className="card card-pad stack">
            <h3>Verificações</h3>
            <div className="check-list">
              <Check state={gpsState} title="Localização (GPS)"
                detail={geo.error || (geo.best ? `${geo.best.lat.toFixed(5)}, ${geo.best.lng.toFixed(5)} · precisão ±${Math.round(geo.best.accuracy)} m` : 'Obtendo localização…')} />
              <Check state={!nearest ? (geo.error ? 'bad' : 'wait') : inside ? 'ok' : 'bad'} title="Área autorizada"
                detail={!st.locations.length ? 'Nenhum local autorizado vinculado a você.' : nearest ? (inside ? `Dentro de "${nearest.name}" (${Math.round(nearest.distance)} m do ponto central, raio ${nearest.radius_m} m)` : `Fora da área permitida: ${Math.round(nearest.distance)} m de "${nearest.name}" (raio ${nearest.radius_m} m)`) : 'Aguardando GPS…'} />
              <Check state={cam === null ? 'wait' : cam ? 'ok' : 'bad'} title="Câmera" detail={cam === null ? 'Iniciando câmera…' : cam ? 'Câmera ativa' : 'Câmera indisponível'} />
              <Check state={online ? 'ok' : 'bad'} title="Conexão" detail={online ? 'Conectado ao servidor' : 'Sem internet — o registro não será confirmado'} />
              <Check state="ok" title="Reconhecimento facial" detail="Cadastro ativo · prova de vida exigida a cada registro" />
            </div>
            <p className="subtle"><ShieldCheck size={12} /> A verificação final de distância e identidade é sempre refeita no servidor. Tentativas inválidas são registradas.</p>
          </div>

          <div className="card card-pad stack">
            <div className="row between"><h3>Registros de {fmtDate(st.work_date)}</h3>
              {st.expected?.workday ? <Badge tone="b-info">Previsto {st.expected.start_hhmm ?? ''}{st.expected.end_hhmm ? `–${st.expected.end_hhmm}` : ''}</Badge> : <Badge>{st.expected?.reason || 'Sem jornada'}</Badge>}
            </div>
            {st.today.length === 0 ? <p className="subtle">Nenhum registro ainda.</p> : (
              <div className="timeline">
                {st.today.map((p) => (
                  <div className="ti" key={p.id}><b className="num" style={{ width: 48 }}>{p.time}</b><span>{p.label}</span><span className="subtle" style={{ marginLeft: 'auto' }}>{p.location_name}</span></div>
                ))}
              </div>
            )}
          </div>

          {st.locations.length > 0 && (
            <div className="card card-pad stack">
              <h3><MapPin size={15} /> Locais autorizados</h3>
              <MapView height={240}
                circles={st.locations.map((l) => ({ lat: l.lat, lng: l.lng, radius: l.radius_m, label: l.name }))}
                points={geo.best ? [{ lat: geo.best.lat, lng: geo.best.lng, label: 'Você está aqui', color: inside ? '#15803d' : '#c62828' }] : []} />
            </div>
          )}
        </div>
      </div>
      {scanQr && <Modal title="Ler QR Code do local" onClose={() => setScanQr(false)}><QrScanner onResult={(v) => { setQr(v); setScanQr(false); }} /></Modal>}
    </>
  );
}

/** Tela simples do funcionário: relógio, local, câmera e um botão. */
function SimplePunch({ st, now, tz, result, setResult, blocked, failure, type, setType, needsQr, qr, setScanQr, scanQr, setQr, submit, online, geo, nearest, inside, setCam }) {
  const timeStr = new Date(now).toLocaleTimeString('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
  const dateStr = new Date(now).toLocaleDateString('pt-BR', { timeZone: tz, weekday: 'long', day: '2-digit', month: 'long' }).replace(/^./, (c) => c.toUpperCase());
  const where = geo.error ? { tone: 'bad', text: geo.error }
    : !st.locations.length ? { tone: 'bad', text: 'Nenhum local liberado para você. Fale com o RH.' }
    : !nearest ? { tone: 'wait', text: 'Buscando sua localização…' }
    : inside ? { tone: 'ok', text: `Você está em ${nearest.name}` }
    : { tone: 'bad', text: `Você está fora da área permitida (${Math.round(nearest.distance)} m de ${nearest.name})` };
  return (
    <div className="ep stack">
      <div className="ep-clock">
        <div className="clock">{timeStr}</div>
        <div className="subtle">{dateStr}</div>
      </div>
      {result ? (
        <div className="ep-ok" role="status">
          <CheckCircle2 />
          <h2>Ponto registrado!</h2>
          <p><b>{result.type_label}</b> às <b>{result.local_time}</b></p>
          <p className="subtle">{result.location}</p>
          {result.suspicious && <Alert tone="warn">Registro aceito, mas enviado para revisão do gestor.</Alert>}
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn btn-primary btn-lg" onClick={() => setResult(null)}>OK</button>
            <button className="btn btn-ghost" onClick={() => download(`/punch/${result.id}/receipt.pdf`, `comprovante-${result.protocol}.pdf`)}><Download /> Comprovante</button>
          </div>
        </div>
      ) : blocked ? (
        <Alert tone="warn" title="Registro indisponível">{blocked.message}</Alert>
      ) : (
        <>
          {st.allowed.length > 1 ? (
            <div className="ep-types">{st.allowed.map((a) => <button key={a.type} className={`btn ${type === a.type ? 'btn-primary' : ''}`} onClick={() => setType(a.type)}>{a.label}</button>)}</div>
          ) : st.allowed.length === 1 && <div className="ep-next">Agora: <b>{st.allowed[0].label}</b></div>}
          <div className={`ep-where ${where.tone}`}><MapPin size={16} /> {where.text}</div>
          {!online && <Alert tone="bad"><WifiOff size={14} /> Sem internet. Conecte-se para bater o ponto.</Alert>}
          {failure && <Alert tone="bad" title="Ponto NÃO registrado">{failure.error}</Alert>}
          {needsQr && <button className="btn btn-lg" onClick={() => setScanQr(true)}><QrCode /> {qr ? 'QR Code lido ✓' : 'Ler QR Code do local'}</button>}
          <FaceCapture purpose="punch" onCapture={submit} onStream={setCam} disabled={!online || (needsQr && !qr)} actionLabel="BATER PONTO" />
        </>
      )}
      {st.today.length > 0 && (
        <div className="ep-today">
          <div className="subtle">Hoje</div>
          {st.today.map((p) => <div key={p.id} className="row between"><span>{p.label}</span><b className="num">{p.time}</b></div>)}
        </div>
      )}
      {scanQr && <Modal title="Ler QR Code do local" onClose={() => setScanQr(false)}><QrScanner onResult={(v) => { setQr(v); setScanQr(false); }} /></Modal>}
    </div>
  );
}

function Receipt({ r, onNew }) {
  return (
    <div className="receipt stack" role="status">
      <div style={{ textAlign: 'center' }}>
        <div className="big-ok"><CheckCircle2 /></div>
        <h2>Ponto registrado com sucesso!</h2>
        <p className="muted">{r.type_label} às <b>{r.local_time}</b> de {fmtDate(r.local_date)}</p>
      </div>
      <dl className="kv">
        <dt>Funcionário</dt><dd>{r.employee.name}</dd>
        <dt>Local</dt><dd>{r.location} ({Math.round(r.distance_m)} m do ponto central)</dd>
        <dt>Coordenadas</dt><dd className="mono">{r.lat?.toFixed(6)}, {r.lng?.toFixed(6)}</dd>
        <dt>Protocolo</dt><dd className="mono">{r.protocol}</dd>
        <dt>NSR</dt><dd className="mono">{r.nsr}</dd>
        <dt>Evidência</dt><dd>{r.has_evidence ? 'Foto registrada (armazenada criptografada)' : '—'}</dd>
      </dl>
      {r.suspicious && <Alert tone="warn">Este registro foi aceito, mas sinalizado para revisão do gestor.</Alert>}
      <EvidencePreview id={r.id} />
      <div className="row">
        <button className="btn" onClick={() => download(`/punch/${r.id}/receipt.pdf`, `comprovante-${r.protocol}.pdf`)}><Download /> Comprovante (PDF)</button>
        <Link className="btn" to="/espelho">Ver espelho</Link>
        <button className="btn btn-ghost" onClick={onNew}>Fechar</button>
      </div>
    </div>
  );
}

function EvidencePreview({ id }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u;
    import('../lib/api.js').then(({ blobUrl }) => blobUrl(`/punch/${id}/evidence`)).then((x) => { u = x; setUrl(x); }).catch(() => {});
    return () => u && URL.revokeObjectURL(u);
  }, [id]);
  if (!url) return null;
  return <img src={url} alt="Foto de evidência do registro" style={{ width: 120, borderRadius: 8, alignSelf: 'center' }} />;
}

export { ScanFace };
