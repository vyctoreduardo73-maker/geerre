// Biometria no navegador: detecção, landmarks e descritor 128-d (face-api / TensorFlow.js).
// O navegador NUNCA recebe templates cadastrados: ele apenas extrai descritores e métricas
// de prova de vida, que são reavaliados e comparados no servidor.
let faceapi = null;
let loading = null;

export async function loadModels(onProgress) {
  if (faceapi) return faceapi;
  if (!loading) {
    loading = (async () => {
      onProgress?.('Carregando módulo de reconhecimento facial…');
      const mod = await import('@vladmandic/face-api');
      const api = mod.default || mod;
      await api.tf.setBackend('webgl').catch(() => api.tf.setBackend('cpu'));
      await api.tf.ready();
      onProgress?.('Carregando modelos neurais…');
      await Promise.all([
        api.nets.tinyFaceDetector.loadFromUri('/models'),
        api.nets.faceLandmark68Net.loadFromUri('/models'),
        api.nets.faceRecognitionNet.loadFromUri('/models'),
        api.nets.faceExpressionNet.loadFromUri('/models'),
      ]);
      faceapi = api;
      return api;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function eyeAspectRatio(eye) {
  // EAR = (|p2-p6| + |p3-p5|) / (2|p1-p4|)
  return (dist(eye[1], eye[5]) + dist(eye[2], eye[4])) / (2 * dist(eye[0], eye[3]));
}

/** Métricas de um quadro: abertura dos olhos, rotação (yaw), sorriso */
export function metrics(det) {
  const lm = det.landmarks;
  const le = lm.getLeftEye(); const re = lm.getRightEye(); const nose = lm.getNose();
  const ear = (eyeAspectRatio(le) + eyeAspectRatio(re)) / 2;
  const lc = { x: le.reduce((s, p) => s + p.x, 0) / 6, y: le.reduce((s, p) => s + p.y, 0) / 6 };
  const rc = { x: re.reduce((s, p) => s + p.x, 0) / 6, y: re.reduce((s, p) => s + p.y, 0) / 6 };
  const mid = { x: (lc.x + rc.x) / 2, y: (lc.y + rc.y) / 2 };
  const iod = dist(lc, rc);
  const tip = nose[3];
  const yaw = (tip.x - mid.x) / iod; // coordenadas da imagem NÃO espelhada
  const smile = det.expressions?.happy ?? 0;
  return { ear, yaw, smile, score: det.detection.score, box: det.detection.box };
}

export async function detect(video) {
  const api = await loadModels();
  return api.detectSingleFace(video, new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 }))
    .withFaceLandmarks().withFaceExpressions().withFaceDescriptor();
}

/** Avaliação local de cada ação (espelha a verificação do servidor para dar feedback imediato) */
export function actionDone(action, trace) {
  const n = trace.length;
  if (n < 2) return false;
  const f = trace[n - 1];
  const hadFrontal = trace.some((x) => Math.abs(x.yaw) < 0.12);
  switch (action) {
    case 'blink': {
      const idx = trace.findIndex((x, i) => i > 0 && x.ear < 0.2 && trace.slice(0, i).some((y) => y.ear > 0.24));
      return idx > 0 && trace.slice(idx + 1).some((y) => y.ear > 0.24);
    }
    case 'turn_left': return hadFrontal && f.yaw > 0.2;
    case 'turn_right': return hadFrontal && f.yaw < -0.2;
    case 'smile': return f.smile > 0.7 && trace.some((x) => x.smile < 0.4);
    default: return false;
  }
}

export function snapshot(video, maxW = 480) {
  const scale = Math.min(1, maxW / video.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(video.videoWidth * scale);
  c.height = Math.round(video.videoHeight * scale);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

export function cameraErrorMessage(e) {
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador não permite acesso à câmera. Use um navegador atualizado com HTTPS.';
  switch (e?.name) {
    case 'NotAllowedError': return 'Permissão de câmera negada. Libere o acesso à câmera nas configurações do navegador.';
    case 'NotFoundError': return 'Nenhuma câmera encontrada neste dispositivo.';
    case 'NotReadableError': return 'A câmera está em uso por outro aplicativo.';
    default: return `Não foi possível acessar a câmera${e?.message ? `: ${e.message}` : ''}.`;
  }
}
