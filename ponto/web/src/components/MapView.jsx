import { useEffect, useRef } from 'react';
import L from 'leaflet';

/**
 * Mapa Leaflet/OpenStreetMap.
 * circles: [{lat,lng,radius,label,color}]  points: [{lat,lng,label,color}]
 * onPick(lat,lng): modo seleção (clique no mapa)
 */
export default function MapView({ circles = [], points = [], onPick, picked, height = 380, fitKey }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    map.current = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([-15.78, -47.93], 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.on('click', (e) => pickRef.current?.(e.latlng.lat, e.latlng.lng));
    const ro = new ResizeObserver(() => map.current?.invalidateSize());
    ro.observe(el.current);
    return () => { ro.disconnect(); map.current.remove(); };
  }, []);

  useEffect(() => {
    const g = layer.current;
    g.clearLayers();
    const bounds = [];
    for (const c of circles) {
      const color = c.color || '#2557d6';
      L.circle([c.lat, c.lng], { radius: c.radius, color, weight: 2, fillOpacity: 0.12 }).bindTooltip(c.label || '').addTo(g);
      L.circleMarker([c.lat, c.lng], { radius: 5, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).addTo(g);
      bounds.push([c.lat, c.lng]);
    }
    for (const p of points) {
      L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: p.color || '#f47230', fillOpacity: 0.95 })
        .bindTooltip(p.label || '').addTo(g);
      bounds.push([p.lat, p.lng]);
    }
    if (picked) {
      L.circleMarker([picked.lat, picked.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#c62828', fillOpacity: 1 }).addTo(g);
      if (picked.radius) L.circle([picked.lat, picked.lng], { radius: picked.radius, color: '#c62828', weight: 2, fillOpacity: 0.1, dashArray: '5 5' }).addTo(g);
    }
    if (picked) map.current.setView([picked.lat, picked.lng], Math.max(map.current.getZoom(), 16));
    else if (bounds.length === 1) map.current.setView(bounds[0], 16);
    else if (bounds.length > 1) map.current.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(circles), JSON.stringify(points), picked?.lat, picked?.lng, picked?.radius, fitKey]);

  return <div ref={el} className="map" style={{ height }} role="application" aria-label="Mapa" />;
}
