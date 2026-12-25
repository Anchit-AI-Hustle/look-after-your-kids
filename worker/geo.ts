export type Pt = [number, number];
const R = 6371000, rad = (d: number) => (d * Math.PI) / 180;
export function metres([a, b]: Pt, [c, d]: Pt) {
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Shortest distance from a point to a polyline, on a local flat projection. Good to well under 1% at city scale. */
export function metresToPath(p: Pt, path: Pt[]) {
  if (!path.length) return 0;
  if (path.length === 1) return metres(p, path[0]);
  const kx = rad(1) * R * Math.cos(rad(p[0])), ky = rad(1) * R;
  let best = Infinity;
  for (let i = 1; i < path.length; i++) {
    const ax = (path[i - 1][1] - p[1]) * kx, ay = (path[i - 1][0] - p[0]) * ky, bx = (path[i][1] - p[1]) * kx, by = (path[i][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
/** null means "can't tell": the reading is too vague, or it sits on the boundary. Keeps a jittery GPS from flapping. */
export function insideZone(p: Pt, accuracy: number, z: { lat: number; lng: number; radius_m: number }): boolean | null {
  const d = metres(p, [z.lat, z.lng]), slack = Math.min(accuracy, z.radius_m / 2);
  if (accuracy > Math.max(150, z.radius_m)) return null;
  if (d <= z.radius_m - slack / 2) return true;
  if (d >= z.radius_m + slack) return false;
  return null;
}
