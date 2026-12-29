import type { RouteDef } from '../types/sim';

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  heading: number; // radians around Y (0 = -Z forward)
  dx: number;
  dz: number;
}

/**
 * Smooth envelope that attenuates track curvature near stations
 * so platforms remain straight and aligned with train doors.
 */
function stationStraightnessWeight(route: RouteDef, s: number): number {
  let minDist = Infinity;
  for (const st of route.stations) {
    const d = Math.abs(s - st.distanceM);
    if (d < minDist) minDist = d;
  }
  const flatRadius = 90;
  const blendRadius = 180;
  if (minDist <= flatRadius) return 0;
  if (minDist >= blendRadius) return 1;
  const t = (minDist - flatRadius) / (blendRadius - flatRadius);
  return t * t * (3 - 2 * t);
}

/**
 * Computes lateral X offset along the corridor for distance s (meters).
 * Forward direction is -Z (Three.js convention).
 */
export function getTrackX(route: RouteDef, s: number): number {
  const w = stationStraightnessWeight(route, s);
  if (route.id === 'ginza') {
    return (Math.sin(s * 0.0028) * 18 + Math.sin(s * 0.0065) * 6) * w;
  }
  if (route.id === 'yamanote') {
    return (Math.sin(s * 0.0021) * 26 + Math.cos(s * 0.0044) * 10) * w;
  }
  // Tokaido Shinkansen: wide, graceful high-speed curves
  return (Math.sin(s * 0.00075) * 52 + Math.sin(s * 0.0017) * 16) * w;
}

export function getTrackY(route: RouteDef, s: number): number {
  if (route.environment === 'subway') return 0;
  if (route.environment === 'urban') return 6.0; // elevated urban viaduct
  // Shinkansen viaduct with gentle bridge rise over rivers
  const riverRise = Math.max(0, Math.sin(s * 0.0012 - 1.0)) * 2.5;
  return 8.5 + riverRise;
}

export function getTrackPoint(route: RouteDef, s: number): TrackPoint {
  const eps = 0.5;
  const x = getTrackX(route, s);
  const y = getTrackY(route, s);
  const z = -s;

  const xNext = getTrackX(route, s + eps);
  const zNext = -(s + eps);

  const dx = xNext - x;
  const dz = zNext - z;
  const len = Math.hypot(dx, dz) || 1;
  const ndx = dx / len;
  const ndz = dz / len;

  // heading = atan2(dx, -dz) so heading=0 points straight along -Z
  const heading = Math.atan2(ndx, -ndz);

  return { x, y, z, heading, dx: ndx, dz: ndz };
}

/**
 * Returns true if the given distance s falls on a river crossing (Tokaido Shinkansen).
 */
export function isRiverBridgeAt(route: RouteDef, s: number): boolean {
  if (route.id !== 'tokaido') return false;
  return (
    (s >= 3400 && s <= 3950) ||
    (s >= 7800 && s <= 8450) ||
    (s >= 12100 && s <= 12650)
  );
}
