// Geolocalização: distância e análise de risco de falsificação de GPS.
// IMPORTANTE: coordenadas vindas do navegador PODEM ser falsificadas
// (apps de "fake GPS", devtools, extensões). Estas heurísticas reduzem o
// risco e sinalizam casos suspeitos — não garantem autenticidade absoluta.

const R = 6371008.8; // raio médio da Terra (m)
const rad = (d) => (d * Math.PI) / 180;

export function haversine(lat1, lng1, lat2, lng2) {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

const decimals = (n) => {
  const s = String(n);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
};

/**
 * Analisa as leituras de GPS enviadas pelo cliente.
 * @param {object} p
 * @param {Array<{lat,lng,accuracy,timestamp,altitude?,speed?}>} p.readings  leituras coletadas em sequência
 * @param {number} p.serverNow  epoch ms do servidor
 * @param {number} p.maxAccuracy precisão máxima aceita (m)
 * @param {object|null} p.lastFix  último registro conhecido {lat,lng,at(ms)}
 * @param {string|null} p.clientTz fuso horário reportado pelo navegador
 * @param {string} p.companyTz
 * @returns {{block: null|{code,message}, suspicious: string[], position: {lat,lng,accuracy}}}
 */
export function analyzeGps({ readings, serverNow, maxAccuracy, lastFix, clientTz, companyTz }) {
  const suspicious = [];
  if (!Array.isArray(readings) || readings.length === 0) {
    return { block: { code: 'GPS_UNAVAILABLE', message: 'Localização indisponível. Ative o GPS/serviços de localização e permita o acesso no navegador.' }, suspicious };
  }
  const valid = readings.filter((r) =>
    r && Number.isFinite(r.lat) && Number.isFinite(r.lng) && Math.abs(r.lat) <= 90 && Math.abs(r.lng) <= 180 &&
    Number.isFinite(r.accuracy) && r.accuracy >= 0);
  if (valid.length === 0) {
    return { block: { code: 'GPS_INVALID', message: 'Coordenadas de GPS inválidas.' }, suspicious };
  }
  // usa a leitura mais precisa
  const best = [...valid].sort((a, b) => a.accuracy - b.accuracy)[0];

  if (best.accuracy > maxAccuracy) {
    return {
      block: { code: 'GPS_LOW_ACCURACY', message: `Precisão do GPS insuficiente (${Math.round(best.accuracy)} m). Vá para um local aberto e tente novamente.` },
      suspicious, position: best,
    };
  }

  // leitura antiga demais (posição em cache) ou no futuro
  if (Number.isFinite(best.timestamp)) {
    const age = serverNow - best.timestamp;
    if (age > 5 * 60_000) {
      return { block: { code: 'GPS_STALE', message: 'A localização obtida está desatualizada. Atualize a localização e tente novamente.' }, suspicious, position: best };
    }
    if (age < -2 * 60_000) suspicious.push('Relógio do dispositivo adiantado em relação ao servidor');
    if (age > 2 * 60_000) suspicious.push('Leitura de GPS com mais de 2 minutos');
  } else {
    suspicious.push('Leitura de GPS sem carimbo de tempo');
  }

  // precisão "perfeita" demais é típica de simuladores
  if (best.accuracy < 2) suspicious.push(`Precisão irrealista (${best.accuracy} m)`);
  // poucas casas decimais = coordenada digitada manualmente
  if (decimals(best.lat) <= 4 && decimals(best.lng) <= 4) suspicious.push('Coordenadas com poucas casas decimais (possível inserção manual)');

  // GPS real oscila entre leituras; leituras idênticas com alta precisão são suspeitas
  if (valid.length >= 3) {
    const allSame = valid.every((r) => r.lat === valid[0].lat && r.lng === valid[0].lng && r.accuracy === valid[0].accuracy);
    if (allSame && best.accuracy < 20) suspicious.push('Leituras de GPS idênticas (sem variação natural)');
  }

  // deslocamento impossível desde o último registro
  if (lastFix && Number.isFinite(lastFix.lat)) {
    const dist = haversine(lastFix.lat, lastFix.lng, best.lat, best.lng);
    const hours = Math.max((serverNow - lastFix.at) / 3_600_000, 1 / 3600);
    const kmh = dist / 1000 / hours;
    if (dist > 2000 && kmh > 300) suspicious.push(`Deslocamento impossível: ${Math.round(dist / 1000)} km em ${Math.round(hours * 60)} min`);
    if (dist === 0 && lastFix.sameExact) suspicious.push('Coordenadas exatamente iguais ao registro anterior');
  }

  if (clientTz && companyTz && clientTz !== companyTz) {
    // diferença de fuso não bloqueia, mas é sinal de VPN/simulação
    suspicious.push(`Fuso do dispositivo (${clientTz}) diferente do fuso da empresa (${companyTz})`);
  }

  return { block: null, suspicious, position: { lat: best.lat, lng: best.lng, accuracy: best.accuracy } };
}

/** Encontra o local autorizado mais próximo dentre os permitidos */
export function nearestLocation(locations, lat, lng) {
  let best = null;
  for (const l of locations) {
    const d = haversine(lat, lng, l.lat, l.lng);
    if (!best || d < best.distance) best = { location: l, distance: d };
  }
  return best;
}
