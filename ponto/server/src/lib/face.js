// Biometria facial — comparação de descritores (128-d) e verificação de
// prova de vida (liveness) por desafio aleatório.
//
// Fluxo: o servidor sorteia ações (virar o rosto, sorrir) e emite
// um desafio de uso único com validade curta. O navegador captura vários
// quadros, extrai descritores faciais e métricas de pontos de referência
// (landmarks) e envia ao servidor, que REAVALIA a sequência, a coerência
// dos descritores e faz a comparação 1:1 e 1:N contra templates
// criptografados. Nenhum template biométrico é enviado ao navegador.

import { config } from '../config.js';
import { encryptString, decryptString } from './crypto.js';

export const DESCRIPTOR_LEN = 128;
// Piscar foi retirado do sorteio (pouco confiável em câmeras comuns); a verificação
// de 'blink' continua existindo para desafios antigos.
export const ACTIONS = ['turn_left', 'turn_right', 'smile'];
export const ACTION_LABELS = {
  blink: 'Pisque os olhos',
  turn_left: 'Vire levemente o rosto para a esquerda',
  turn_right: 'Vire levemente o rosto para a direita',
  smile: 'Sorria',
};

export function isDescriptor(d) {
  return Array.isArray(d) && d.length === DESCRIPTOR_LEN && d.every((x) => Number.isFinite(x) && Math.abs(x) < 2);
}

export function distance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}

export function mean(descs) {
  const out = new Array(DESCRIPTOR_LEN).fill(0);
  for (const d of descs) for (let i = 0; i < DESCRIPTOR_LEN; i++) out[i] += d[i] / descs.length;
  return out;
}

export const encryptDescriptor = (d) => encryptString(JSON.stringify(d.map((x) => Number(x.toFixed(7)))), config.biometricKey);
export const decryptDescriptor = (s) => JSON.parse(decryptString(s, config.biometricKey));

export function pickActions(n = 2) {
  // embaralha (Fisher-Yates) e pega n ações distintas, em ordem aleatória
  const pool = [...ACTIONS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(n, pool.length));
}

/**
 * Coerência dos descritores capturados ao longo do desafio:
 *  - todos devem ser da mesma pessoa;
 *  - não podem ser idênticos (replay de vetor fixo / imagem estática injetada).
 */
export function checkDescriptorSet(descs) {
  const reasons = [];
  if (!Array.isArray(descs) || descs.length < 3 || !descs.every(isDescriptor)) {
    return { ok: false, reasons: ['Quantidade insuficiente de quadros faciais válidos'] };
  }
  let maxD = 0;
  for (let i = 0; i < descs.length; i++) for (let j = i + 1; j < descs.length; j++) maxD = Math.max(maxD, distance(descs[i], descs[j]));
  if (maxD > 0.55) reasons.push('Rostos diferentes detectados durante a captura');
  if (maxD < 1e-4) reasons.push('Quadros idênticos (possível injeção de imagem estática)');
  return { ok: reasons.length === 0, reasons, spread: maxD };
}

/**
 * Reavalia a sequência de métricas por quadro enviada pelo cliente.
 * trace: [{t (ms), ear (abertura dos olhos), yaw (rotação normalizada), smile (0..1), score (confiança da detecção)}]
 * Convenção de yaw: posição horizontal do nariz relativa ao centro dos olhos,
 * normalizada pela distância interocular, em coordenadas da imagem NÃO espelhada.
 */
export function verifyLiveness(actions, trace) {
  const reasons = [];
  if (!Array.isArray(trace) || trace.length < 8) return { ok: false, score: 0, reasons: ['Captura muito curta para prova de vida'] };
  const fr = trace.filter((f) => f && Number.isFinite(f.t) && Number.isFinite(f.ear) && Number.isFinite(f.yaw) && Number.isFinite(f.smile));
  if (fr.length < 8) return { ok: false, score: 0, reasons: ['Dados de prova de vida inválidos'] };
  for (let i = 1; i < fr.length; i++) if (fr[i].t < fr[i - 1].t) return { ok: false, score: 0, reasons: ['Sequência temporal inválida'] };
  const duration = fr[fr.length - 1].t - fr[0].t;
  if (duration < 1200) reasons.push('Captura rápida demais para ser humana');
  if (duration > 120_000) reasons.push('Captura excessivamente longa');

  // variação natural: rosto real apresenta micro-movimentos
  const yawVals = fr.map((f) => f.yaw);
  const earVals = fr.map((f) => f.ear);
  const range = (a) => Math.max(...a) - Math.min(...a);
  if (range(yawVals) < 0.01 && range(earVals) < 0.005) reasons.push('Ausência total de movimento (possível foto)');

  const frontal = fr.some((f) => Math.abs(f.yaw) < 0.12);
  if (!frontal) reasons.push('Nenhum quadro frontal detectado');

  let idx = 0;
  let passed = 0;
  for (const action of actions) {
    const found = findAction(action, fr, idx);
    if (found < 0) { reasons.push(`Ação de prova de vida não detectada: ${ACTION_LABELS[action] || action}`); break; }
    idx = found; passed++;
  }
  const score = Math.max(0, (passed / actions.length) - (reasons.length ? 0.25 : 0));
  return { ok: reasons.length === 0 && passed === actions.length, score: Number(score.toFixed(2)), reasons };
}

function findAction(action, fr, start) {
  for (let i = Math.max(start, 1); i < fr.length; i++) {
    const f = fr[i];
    switch (action) {
      case 'blink': {
        if (f.ear < 0.2) {
          const before = fr.slice(0, i).some((x) => x.ear > 0.24);
          const after = fr.slice(i + 1).some((x) => x.ear > 0.24);
          if (before && after) return i;
        }
        break;
      }
      case 'turn_left':
        if (f.yaw > 0.2 && fr.slice(0, i).some((x) => Math.abs(x.yaw) < 0.12)) return i;
        break;
      case 'turn_right':
        if (f.yaw < -0.2 && fr.slice(0, i).some((x) => Math.abs(x.yaw) < 0.12)) return i;
        break;
      case 'smile':
        if (f.smile > 0.7 && fr.slice(0, i).some((x) => x.smile < 0.4)) return i;
        break;
      default:
        return -1;
    }
  }
  return -1;
}

/**
 * Identificação 1:N. templates: [{employee_id, descriptor}]
 * Retorna o melhor e o segundo melhor (de outro funcionário).
 */
export function identify(probe, templates) {
  const byEmp = new Map();
  for (const t of templates) {
    const d = distance(probe, t.descriptor);
    if (!byEmp.has(t.employee_id) || d < byEmp.get(t.employee_id)) byEmp.set(t.employee_id, d);
  }
  const ranked = [...byEmp.entries()].map(([employee_id, d]) => ({ employee_id, distance: d })).sort((a, b) => a.distance - b.distance);
  return { best: ranked[0] || null, second: ranked[1] || null, ranked };
}
