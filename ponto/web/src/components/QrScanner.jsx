import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Alert } from './ui.jsx';
import { cameraErrorMessage } from '../lib/face.js';

/** Leitor de QR Code pela câmera traseira (identificação complementar do local) */
export default function QrScanner({ onResult }) {
  const video = useRef(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stream; let raf; let stopped = false;
    const canvas = document.createElement('canvas');
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        video.current.srcObject = stream;
        await video.current.play();
        const tick = () => {
          if (stopped) return;
          const v = video.current;
          if (v && v.readyState >= 2) {
            canvas.width = v.videoWidth; canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(v, 0, 0);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height);
            if (code?.data?.startsWith('PONTOQR:')) { onResult(code.data); return; }
          }
          raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (e) { setError(cameraErrorMessage(e)); }
    })();
    return () => { stopped = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onResult]);
  return (
    <div className="stack">
      {error ? <Alert tone="bad">{error}</Alert> : <video ref={video} playsInline muted style={{ width: '100%', borderRadius: 10, background: '#000' }} />}
      <p className="subtle">Aponte a câmera para o QR Code fixado no local de trabalho.</p>
    </div>
  );
}
