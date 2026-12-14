// Coleta de leituras de GPS. Várias leituras permitem ao servidor detectar
// simulação (ausência de variação natural, precisão irrealista etc.).
export function geoErrorMessage(err) {
  if (!('geolocation' in navigator)) return 'Este dispositivo/navegador não oferece geolocalização.';
  switch (err?.code) {
    case 1: return 'Permissão de localização negada. Libere o acesso à localização nas configurações do navegador.';
    case 2: return 'Localização indisponível. Verifique se o GPS/serviço de localização está ativado.';
    case 3: return 'Tempo esgotado ao obter a localização. Vá para um local aberto e tente novamente.';
    default: return 'Não foi possível obter a localização.';
  }
}

/**
 * Observa a posição continuamente. onUpdate({readings, best, error})
 * Retorna função para parar.
 */
export function watchLocation(onUpdate) {
  if (!('geolocation' in navigator)) {
    onUpdate({ readings: [], best: null, error: geoErrorMessage(null) });
    return () => {};
  }
  let readings = [];
  const id = navigator.geolocation.watchPosition(
    (pos) => {
      const r = {
        lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy,
        timestamp: pos.timestamp, altitude: pos.coords.altitude, speed: pos.coords.speed,
      };
      readings = [...readings, r].slice(-6);
      const best = [...readings].sort((a, b) => a.accuracy - b.accuracy)[0];
      onUpdate({ readings, best, error: null });
    },
    (err) => onUpdate({ readings, best: readings[0] || null, error: geoErrorMessage(err) }),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}

export function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371008.8; const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
