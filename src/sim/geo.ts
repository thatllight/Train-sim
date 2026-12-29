export interface GpsPoint {
  lat: number;
  lon: number;
}

export interface WorldXZ {
  x: number; // meters East of origin
  z: number; // meters South of origin (-Z = North in Three.js)
}

/** Origin: Tokyo Station (35.681236° N, 139.767125° E) */
export const JAPAN_ORIGIN: GpsPoint = {
  lat: 35.681236,
  lon: 139.767125,
};

const METERS_PER_DEG_LAT = 111320;
const COS_ORIGIN_LAT = Math.cos((JAPAN_ORIGIN.lat * Math.PI) / 180);
const METERS_PER_DEG_LON = METERS_PER_DEG_LAT * COS_ORIGIN_LAT;

/**
 * Exact 1:1 metric tangent-plane projection from WGS84 (lat, lon) to Three.js (x, z).
 * +X = East, -Z = North.
 */
export function gpsToWorld(lat: number, lon: number): WorldXZ {
  const x = (lon - JAPAN_ORIGIN.lon) * METERS_PER_DEG_LON;
  const z = -(lat - JAPAN_ORIGIN.lat) * METERS_PER_DEG_LAT;
  return { x, z };
}

/**
 * Inverse projection from Three.js 1:1 world meters back to exact WGS84 GPS (lat, lon).
 */
export function worldToGps(x: number, z: number): GpsPoint {
  const lat = JAPAN_ORIGIN.lat - z / METERS_PER_DEG_LAT;
  const lon = JAPAN_ORIGIN.lon + x / METERS_PER_DEG_LON;
  return { lat, lon };
}

/**
 * Converts WGS84 (lat, lon) to Slippy Map tile (x, y) at zoom level z
 * (used for 1:1 GSI Japan seamless aerial photography tiles).
 */
export function gpsToTile(lat: number, lon: number, zoom: number): { tx: number; ty: number } {
  const n = Math.pow(2, zoom);
  const tx = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const ty = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return { tx, ty };
}

/**
 * Returns the exact world bounding box (meters) of a Slippy Map tile (tx, ty, zoom).
 */
export function tileBoundsWorld(tx: number, ty: number, zoom: number): {
  centerX: number;
  centerZ: number;
  widthM: number;
  heightM: number;
} {
  const n = Math.pow(2, zoom);
  const lonW = (tx / n) * 360 - 180;
  const lonE = ((tx + 1) / n) * 360 - 180;
  const latN = (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  const latS = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 1)) / n))) * 180) / Math.PI;

  const nw = gpsToWorld(latN, lonW);
  const se = gpsToWorld(latS, lonE);
  return {
    centerX: (nw.x + se.x) * 0.5,
    centerZ: (nw.z + se.z) * 0.5,
    widthM: Math.abs(se.x - nw.x),
    heightM: Math.abs(se.z - nw.z),
  };
}

/** Exact real-world GPS coordinates of iconic Japanese landmarks */
export const JAPAN_LANDMARKS = {
  mtFuji: { lat: 35.360626, lon: 138.727363, heightM: 3776 },
  tokyoTower: { lat: 35.658581, lon: 139.745433, heightM: 333 },
  tokyoSkytree: { lat: 35.710063, lon: 139.8107, heightM: 634 },
  shinjukuTocho: { lat: 35.689634, lon: 139.691578, heightM: 243 },
};
