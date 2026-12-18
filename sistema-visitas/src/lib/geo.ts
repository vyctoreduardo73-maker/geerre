'use client';
export type Geo = { latitude: number; longitude: number; accuracy: number } | null;
// Solicita a localização (com autorização do usuário). Retorna null se negado/indisponível.
export function getPosition(timeout = 12000): Promise<Geo> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}
