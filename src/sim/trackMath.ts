import type { RouteDef } from '../types/sim';
import { gpsToWorld, worldToGps } from './geo';

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  heading: number; // radians around Y (0 = -Z North, +PI/2 = +X East)
  dx: number;
  dz: number;
  lat: number;
  lon: number;
}

interface CachedRoutePath {
  worldPts: Array<{ x: number; z: number; distM: number }>;
  totalDistM: number;
}

const routePathCache = new Map<string, CachedRoutePath>();

function getCachedPath(route: RouteDef): CachedRoutePath {
  let cached = routePathCache.get(route.id);
  if (cached) return cached;

  const worldPts = route.stations.map((st) => {
    const p = gpsToWorld(st.lat, st.lon);
    return { x: p.x, z: p.z, distM: st.distanceM };
  });

  // Extend slightly past the final station along the final segment direction
  if (worldPts.length >= 2) {
    const a = worldPts[worldPts.length - 2];
    const b = worldPts[worldPts.length - 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    worldPts.push({
      x: b.x + (dx / len) * 400,
      z: b.z + (dz / len) * 400,
      distM: b.distM + 400,
    });
  }

  cached = {
    worldPts,
    totalDistM: worldPts[worldPts.length - 1]?.distM ?? route.totalLengthM,
  };
  routePathCache.set(route.id, cached);
  return cached;
}

/**
 * Catmull-Rom interpolation helper for smooth real-world railway curves
 * while passing accurately through every real GPS station coordinate.
 */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleWorldXZ(route: RouteDef, s: number): { x: number; z: number } {
  const { worldPts } = getCachedPath(route);
  if (worldPts.length === 0) return { x: 0, z: -s };
  if (worldPts.length === 1) return { x: worldPts[0].x, z: worldPts[0].z - s };

  // Extrapolate smoothly before station 0 (for trailing cars at start)
  if (s <= worldPts[0].distM) {
    const p0 = worldPts[0];
    const p1 = worldPts[1];
    const segLen = Math.max(1, p1.distM - p0.distM);
    const dx = (p1.x - p0.x) / segLen;
    const dz = (p1.z - p0.z) / segLen;
    const delta = s - p0.distM;
    return { x: p0.x + dx * delta, z: p0.z + dz * delta };
  }

  // Binary search for segment containing distance s
  let lo = 0;
  let hi = worldPts.length - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s < worldPts[mid].distM) {
      hi = mid - 1;
    } else if (s > worldPts[mid + 1].distM) {
      lo = mid + 1;
    } else {
      lo = mid;
      break;
    }
  }
  const idx = Math.max(0, Math.min(worldPts.length - 2, lo));
  const p1 = worldPts[idx];
  const p2 = worldPts[idx + 1];
  const p0 = worldPts[Math.max(0, idx - 1)];
  const p3 = worldPts[Math.min(worldPts.length - 1, idx + 2)];

  const segSpan = Math.max(1, p2.distM - p1.distM);
  const t = Math.max(0, Math.min(1, (s - p1.distM) / segSpan));

  // Blend Catmull-Rom with linear near station platforms (within 100m) so platforms align straight
  const distToStation = Math.min(s - p1.distM, p2.distM - s);
  const curveBlend = Math.max(0, Math.min(1, (distToStation - 70) / 110));

  const linX = p1.x + (p2.x - p1.x) * t;
  const linZ = p1.z + (p2.z - p1.z) * t;
  const crX = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
  const crZ = catmullRom(p0.z, p1.z, p2.z, p3.z, t);

  return {
    x: linX + (crX - linX) * curveBlend,
    z: linZ + (crZ - linZ) * curveBlend,
  };
}

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * Returns true when a Shinkansen route is passing through open rural Japanese countryside
 * (lakes, terraced rice paddies, forested hills) away from major city station centers.
 */
export function isRuralSectionAt(route: RouteDef, s: number): boolean {
  if (route.environment !== 'shinkansen') return false;
  for (const st of route.stations) {
    if (Math.abs(s - st.distanceM) < 1300) {
      return false; // Urban / town area around major stations
    }
  }
  return true;
}

/**
 * Realistic variable track elevation:
 * - Subway: underground y = 0
 * - Coastal (Enoshima Line): ground-level y = 0.08m along streets & ocean shore
 * - Urban (Yamanote/Chuo/Osaka): alternates smoothly between ground-level tracks (0.25m) & elevated city viaducts (6.5m)
 * - Shinkansen: ground-level embankments (0.5m) in rural lake/paddy stretches, elevated viaducts (8.5m) in cities & river crossings
 */
export function getTrackY(route: RouteDef, s: number): number {
  if (route.environment === 'subway') return 0;
  if (route.environment === 'coastal') return 0.08;

  if (route.environment === 'urban') {
    // Smooth periodic ground-level vs elevated viaduct transition (~3.6 km cycle)
    const wave = Math.sin(s * 0.00175 + 0.6);
    const elevFactor = smoothstep01((wave + 0.15) * 2.2);
    return 0.25 + elevFactor * 6.25;
  }

  // Shinkansen: primarily ground-level embankments (0.32m), smoothly rising onto elevated viaducts
  // only right around major city terminals, river bridges, and occasional brief highway overpasses!
  let minStationDist = Infinity;
  for (const st of route.stations) {
    const d = Math.abs(s - st.distanceM);
    if (d < minStationDist) minStationDist = d;
  }

  if (isRiverBridgeAt(route, s)) return 8.2;

  // Smooth river bridge approach ramps (500m before/after river bridges)
  const bridgeRamp =
    isRiverBridgeAt(route, s - 380) || isRiverBridgeAt(route, s + 380) ? 0.6 : 0;

  // Short elevated station approach (within 550m of major stations, then smoothly descends to ground!)
  const cityElevated = 1.0 - smoothstep01((minStationDist - 420) / 520);
  // Occasional brief elevated overpass in countryside (~15% of rural stretch)
  const overpassWave = smoothstep01((Math.sin(s * 0.00048) - 0.68) * 3.8);
  const elevFactor = Math.max(cityElevated * 0.72, overpassWave * 0.75, bridgeRamp);

  return 0.32 + elevFactor * 7.2;
}

export function getTrackPoint(route: RouteDef, s: number): TrackPoint {
  const eps = 1.0;
  const p = sampleWorldXZ(route, s);
  const pNext = sampleWorldXZ(route, s + eps);
  const y = getTrackY(route, s);

  const dx = pNext.x - p.x;
  const dz = pNext.z - p.z;
  const len = Math.hypot(dx, dz) || 1;
  const ndx = dx / len;
  const ndz = dz / len;

  // heading = atan2(dx, -dz) so heading=0 points straight North (-Z), +PI/2 = East (+X)
  const heading = Math.atan2(ndx, -ndz);
  const gps = worldToGps(p.x, p.z);

  return {
    x: p.x,
    y,
    z: p.z,
    heading,
    dx: ndx,
    dz: ndz,
    lat: gps.lat,
    lon: gps.lon,
  };
}

/**
 * Major Tokaido Shinkansen river crossings (Tama River, Sagami River, Sakawa River, Fuji River)
 * placed at their approximate 1:1 km markers from Tokyo Station.
 */
export function isRiverBridgeAt(route: RouteDef, s: number): boolean {
  if (route.id !== 'tokaido') return false;
  return (
    (s >= 14500 && s <= 15100) || // Tama River
    (s >= 53000 && s <= 53700) || // Sagami River
    (s >= 72000 && s <= 72600) || // Sakawa River
    (s >= 131500 && s <= 132400)  // Fuji River (iconic Mt. Fuji bridge view!)
  );
}
