import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
type Pt = [number, number];
export interface MapProps { point?: Pt | null; radius?: number; zones?: { name: string; at: Pt; radius: number }[]; path?: Pt[]; trail?: Pt[]; onPick?: (p: Pt) => void; label: string }
/** OpenStreetMap tiles. The tile server sees roughly which area is viewed, never whose child it is. */
export default function Map({ point, radius, zones = [], path = [], trail = [], onPick, label }: MapProps) {
  const el = useRef<HTMLDivElement>(null), map = useRef<L.Map>(null), layer = useRef<L.LayerGroup>(null), pick = useRef(onPick), framed = useRef('');
  pick.current = onPick;
  useEffect(() => {
    const m = L.map(el.current!, { zoomAnimation: false }).setView([22.6, 79.5], 4);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
    m.on('click', (e) => pick.current?.([+e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6)]));
    layer.current = L.layerGroup().addTo(m); map.current = m;
    return () => { m.remove(); };
  }, []);
  const key = JSON.stringify([point, radius, zones, path, trail]);
  useEffect(() => {
    const g = layer.current!, b: Pt[] = []; g.clearLayers();
    for (const z of zones) { L.circle(z.at, { radius: z.radius, color: '#1F6F5C', weight: 2, fillOpacity: 0.12 }).bindTooltip(z.name).addTo(g); b.push(z.at); }
    if (path.length > 1) L.polyline(path, { color: '#17233C', weight: 4, dashArray: '2 9' }).addTo(g);
    if (trail.length > 1) L.polyline(trail, { color: '#2B5FD9', weight: 4 }).addTo(g);
    if (point) { if (radius) L.circle(point, { radius, color: '#1F6F5C', weight: 2 }).addTo(g); L.circleMarker(point, { radius: 9, color: '#17233C', weight: 3, fillColor: '#F5B700', fillOpacity: 1 }).addTo(g); }
    const all = [...b, ...path, ...trail, ...(point ? [point] : [])], sig = JSON.stringify(onPick ? point : all.length ? [b, path] : 0);
    if (all.length && framed.current !== sig) { framed.current = sig; map.current!.fitBounds(L.latLngBounds(all).pad(0.3), { maxZoom: 16, animate: false }); }
  }, [key]);
  return <div ref={el} className="map" role="application" aria-label={label} />;
}
