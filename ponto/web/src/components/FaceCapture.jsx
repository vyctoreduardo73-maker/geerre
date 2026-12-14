import { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, RefreshCw, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { loadModels, detect, metrics, actionDone, snapshot, cameraErrorMessage } from '../lib/face.js';
import { Alert, Spinner } from './ui.jsx';

const LABELS = { blink: 'Pisque os olhos', turn_left: 'Vire o rosto levemente para a sua esquerda', turn_right: 'Vire o rosto levemente para a sua direita', smile: 'Sorria' };
const SHORT = { blink: 'Piscar', turn_left: 'Esquerda', turn_right: 'Direita', smile: 'Sorrir' };

/**
 * Captura facial com prova de vida por desafio aleatório emitido pelo servidor.
 * onCapture({challenge_id, descriptors, trace, photo}) é chamado ao concluir.
 */
export default function FaceCapture({ purpose = 'punch', onCapture, onStream, disabled, autoStart = false, actionLabel = 'Iniciar reconhecimento facial' }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const runRef = useRef(false);
  const [phase, setPhase] = useState('init'); // init | loading | ready | running | done | error
  const [msg, setMsg] = useState('Preparando câmera…');
  const [error, setError] = useState('');
  const [actions, setActions] = useState([]);
  const [doneIdx, setDoneIdx] = useState(0);
  const [faceOk, setFaceOk] = useState(false);

  const stopLoop = () => { runRef.current = false; };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(''), { name: 'Unsupported' });
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
        onStream?.(true);
        setPhase('loading');
        await loadModels(setMsg);
        if (cancelled) return;
        setPhase('ready');
        setMsg('Encaixe o rosto na moldura e toque no botão.');
      } catch (e) {
        if (cancelled) return;
        onStream?.(false);
        setPhase('error');
        setError(e?.name ? cameraErrorMessage(e) : `Falha ao carregar o reconhecimento facial: ${e.message}`);
      }
    })();
    return () => {
      cancelled = true; stopLoop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = useCallback(async () => {
    setError('');
    let ch;
    try {
      ch = await api('/face/challenge', { method: 'POST', body: { purpose } });
    } catch (e) { setError(e.message); return; }
    setActions(ch.actions); setDoneIdx(0); setPhase('running');
    const trace = []; const descriptors = []; let photo = null;
    const t0 = performance.now(); let lastDesc = 0; let idx = 0;
    runRef.current = true;
    setMsg('Olhe para a câmera…');
    while (runRef.current) {
      const now = performance.now();
      if (now - t0 > 60_000) { stopLoop(); setPhase('ready'); setError('Tempo esgotado. Tente novamente seguindo as instruções.'); return; }
      const video = videoRef.current;
      if (!video || video.readyState < 2) { await new Promise((r) => setTimeout(r, 100)); continue; }
      let det = null;
      try { det = await detect(video); } catch { det = null; }
      if (!det) { setFaceOk(false); setMsg('Rosto não detectado — centralize o rosto na moldura.'); await new Promise((r) => setTimeout(r, 60)); continue; }
      setFaceOk(true);
      const m = metrics(det);
      trace.push({ t: Math.round(now - t0), ear: +m.ear.toFixed(4), yaw: +m.yaw.toFixed(4), smile: +m.smile.toFixed(4), score: +m.score.toFixed(3) });
      if (now - lastDesc > 350 && descriptors.length < 10) { descriptors.push(Array.from(det.descriptor)); lastDesc = now; }
      if (!photo && Math.abs(m.yaw) < 0.1 && m.ear > 0.22 && m.score > 0.7) photo = snapshot(video);
      if (idx < ch.actions.length && actionDone(ch.actions[idx], trace.slice(trace.findIndex((x) => x.t >= (trace._mark || 0))))) {
        idx++; setDoneIdx(idx); trace._mark = trace[trace.length - 1].t;
      }
      if (idx < ch.actions.length) setMsg(LABELS[ch.actions[idx]]);
      else if (Math.abs(m.yaw) > 0.12) setMsg('Agora olhe de frente para a câmera');
      if (idx >= ch.actions.length && descriptors.length >= 3 && Math.abs(m.yaw) < 0.12 && trace.length >= 8 && now - t0 > 1500) {
        if (!photo) photo = snapshot(video);
        stopLoop();
        setPhase('done'); setMsg('Prova de vida concluída. Validando…');
        const cleanTrace = trace.map(({ t, ear, yaw, smile, score }) => ({ t, ear, yaw, smile, score }));
        try { await onCapture({ challenge_id: ch.id, descriptors, trace: cleanTrace, photo }); } finally { setPhase('ready'); setMsg('Encaixe o rosto na moldura e toque no botão.'); setActions([]); }
        return;
      }
    }
  }, [purpose, onCapture]);

  useEffect(() => { if (autoStart && phase === 'ready' && !disabled) start(); }, [autoStart, phase, disabled, start]);

  return (
    <div className="stack">
      <div className="cam">
        <video ref={videoRef} playsInline muted aria-label="Câmera" />
        <div className="overlay"><div className={`oval ${faceOk && phase === 'running' ? 'ok' : ''}`} /></div>
        {actions.length > 0 && (
          <div className="steps">{actions.map((a, i) => <span key={a} className={i < doneIdx ? 'done' : ''}>{i < doneIdx ? '✓ ' : ''}{SHORT[a]}</span>)}</div>
        )}
        {phase !== 'error' && <div className="instr" aria-live="polite">{phase === 'loading' || phase === 'init' ? <span className="row" style={{ justifyContent: 'center' }}><Spinner /> {msg}</span> : msg}</div>}
      </div>
      {error && <Alert tone="bad">{error}</Alert>}
      {phase !== 'error' && (
        <button className="btn btn-primary btn-lg" onClick={start} disabled={disabled || phase !== 'ready'}>
          {phase === 'running' ? <><Spinner /> Siga as instruções na tela…</> : phase === 'done' ? <><CheckCircle2 /> Validando…</> : <><Camera /> {actionLabel}</>}
        </button>
      )}
      {phase === 'error' && <button className="btn" onClick={() => location.reload()}><RefreshCw /> Tentar novamente</button>}
    </div>
  );
}
