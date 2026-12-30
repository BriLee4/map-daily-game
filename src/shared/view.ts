import { EARTH_RADIUS_KM, haversineKm, type Position } from "./geo.ts";

/** A round patch of the globe: what a map should show when a round opens. */
export interface View {
  center: Position;
  radiusKm: number;
  /** for places much wider than tall: how far up and down it needs to show, if less than the radius */
  halfHeightKm?: number;
}

/**
 * The smallest circle on the globe around some points. Worked out in 3D, so places on both sides of
 * the date line (Oceania) are just neighbours.
 */
export function viewAround(points: Position[]): View | null {
  if (points.length === 0) return null;
  const rad = Math.PI / 180;
  const vectors = points.map(([lng, lat]) => [
    Math.cos(lat * rad) * Math.cos(lng * rad), Math.cos(lat * rad) * Math.sin(lng * rad), Math.sin(lat * rad),
  ]);
  // Keep stepping towards the farthest point, by less each time (Bădoiu-Clarkson).
  let c = vectors[0];
  for (let i = 1; i <= 500; i++) {
    const gap = (v: number[]) => (v[0] - c[0]) ** 2 + (v[1] - c[1]) ** 2 + (v[2] - c[2]) ** 2;
    const far = vectors.reduce((a, b) => (gap(b) > gap(a) ? b : a));
    c = c.map((n, k) => n + (far[k] - n) / (i + 1));
  }
  const center: Position = [Math.atan2(c[1], c[0]) / rad, Math.atan2(c[2], Math.hypot(c[0], c[1])) / rad];
  return { center, radiusKm: Math.max(...points.map((p) => haversineKm(center, p))) };
}

/** Map zoom at which a view fills a square of `sizePx` on the globe, at most `maxZoom`. */
export function zoomFor(view: View, sizePx: number, maxZoom: number): number {
  const angle = Math.min(view.radiusKm / EARTH_RADIUS_KM, Math.PI / 2);
  const globePx = sizePx / 2 / Math.max(Math.sin(angle), 0.01);
  // MapLibre's globe has radius 512 * 2^zoom / 2π px on the equator, and grows with the centre's latitude.
  return Math.min(maxZoom, Math.log2((globePx * 2 * Math.PI * Math.cos((view.center[1] * Math.PI) / 180)) / 512));
}
