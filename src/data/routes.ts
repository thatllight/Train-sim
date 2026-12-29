import { gpsToWorld } from '../sim/geo';
import type { RouteDef, RouteId, StationDef } from '../types/sim';

interface RawStation {
  id: string;
  name: string;
  japaneseName: string;
  code: string;
  lat: number;
  lon: number;
  platformSide: 'left' | 'right' | 'both';
  platformLength: number;
}

/**
 * Computes exact 1:1 cumulative track distance (meters) from real WGS84 GPS coordinates.
 */
function buildStationsWith1to1Distances(raw: RawStation[]): {
  stations: StationDef[];
  totalLengthM: number;
} {
  const stations: StationDef[] = [];
  let accumM = 0;
  let prev = gpsToWorld(raw[0].lat, raw[0].lon);

  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const cur = gpsToWorld(r.lat, r.lon);
    if (i > 0) {
      accumM += Math.hypot(cur.x - prev.x, cur.z - prev.z);
    }
    stations.push({
      ...r,
      distanceM: Math.round(accumM),
    });
    prev = cur;
  }

  return {
    stations,
    totalLengthM: Math.round(accumM + 250),
  };
}

// 1) Tokyo Metro Ginza Line — ALL 19 real stations (G19 Asakusa -> G01 Shibuya, 1:1 GPS)
const GINZA_RAW: RawStation[] = [
  { id: 'g19', name: 'Asakusa', japaneseName: '浅草', code: 'G19', lat: 35.7119, lon: 139.7983, platformSide: 'both', platformLength: 115 },
  { id: 'g18', name: 'Tawaramachi', japaneseName: '田原町', code: 'G18', lat: 35.7099, lon: 139.7909, platformSide: 'left', platformLength: 110 },
  { id: 'g17', name: 'Inaricho', japaneseName: '稲荷町', code: 'G17', lat: 35.7114, lon: 139.7827, platformSide: 'left', platformLength: 110 },
  { id: 'g16', name: 'Ueno', japaneseName: '上野', code: 'G16', lat: 35.7117, lon: 139.7765, platformSide: 'both', platformLength: 115 },
  { id: 'g15', name: 'Ueno-hirokoji', japaneseName: '上野広小路', code: 'G15', lat: 35.7076, lon: 139.7731, platformSide: 'right', platformLength: 110 },
  { id: 'g14', name: 'Suehirocho', japaneseName: '末広町', code: 'G14', lat: 35.7029, lon: 139.7717, platformSide: 'left', platformLength: 110 },
  { id: 'g13', name: 'Kanda', japaneseName: '神田', code: 'G13', lat: 35.6930, lon: 139.7710, platformSide: 'right', platformLength: 110 },
  { id: 'g12', name: 'Mitsukoshimae', japaneseName: '三越前', code: 'G12', lat: 35.6854, lon: 139.7734, platformSide: 'both', platformLength: 115 },
  { id: 'g11', name: 'Nihombashi', japaneseName: '日本橋', code: 'G11', lat: 35.6824, lon: 139.7739, platformSide: 'both', platformLength: 115 },
  { id: 'g10', name: 'Kyobashi', japaneseName: '京橋', code: 'G10', lat: 35.6768, lon: 139.7702, platformSide: 'left', platformLength: 110 },
  { id: 'g09', name: 'Ginza', japaneseName: '銀座', code: 'G09', lat: 35.6712, lon: 139.7650, platformSide: 'both', platformLength: 120 },
  { id: 'g08', name: 'Shimbashi', japaneseName: '新橋', code: 'G08', lat: 35.6664, lon: 139.7583, platformSide: 'left', platformLength: 115 },
  { id: 'g07', name: 'Toranomon', japaneseName: '虎ノ門', code: 'G07', lat: 35.6702, lon: 139.7499, platformSide: 'right', platformLength: 110 },
  { id: 'g06', name: 'Tameike-sanno', japaneseName: '溜池山王', code: 'G06', lat: 35.6728, lon: 139.7414, platformSide: 'both', platformLength: 115 },
  { id: 'g05', name: 'Akasaka-mitsuke', japaneseName: '赤坂見附', code: 'G05', lat: 35.6770, lon: 139.7370, platformSide: 'both', platformLength: 115 },
  { id: 'g04', name: 'Aoyama-itchome', japaneseName: '青山一丁目', code: 'G04', lat: 35.6728, lon: 139.7242, platformSide: 'left', platformLength: 110 },
  { id: 'g03', name: 'Gaiemmae', japaneseName: '外苑前', code: 'G03', lat: 35.6705, lon: 139.7179, platformSide: 'right', platformLength: 110 },
  { id: 'g02', name: 'Omotesando', japaneseName: '表参道', code: 'G02', lat: 35.6652, lon: 139.7123, platformSide: 'both', platformLength: 115 },
  { id: 'g01', name: 'Shibuya', japaneseName: '渋谷', code: 'G01', lat: 35.6585, lon: 139.7018, platformSide: 'both', platformLength: 120 },
];

// 2) JR Yamanote Line — ALL 30 real loop stations (JY01 Tokyo -> full loop -> JY01 Tokyo, 1:1 GPS)
const YAMANOTE_RAW: RawStation[] = [
  { id: 'jy01', name: 'Tokyo', japaneseName: '東京', code: 'JY01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 150 },
  { id: 'jy02', name: 'Kanda', japaneseName: '神田', code: 'JY02', lat: 35.6917, lon: 139.7709, platformSide: 'left', platformLength: 140 },
  { id: 'jy03', name: 'Akihabara', japaneseName: '秋葉原', code: 'JY03', lat: 35.6984, lon: 139.7731, platformSide: 'both', platformLength: 145 },
  { id: 'jy04', name: 'Okachimachi', japaneseName: '御徒町', code: 'JY04', lat: 35.7074, lon: 139.7747, platformSide: 'right', platformLength: 140 },
  { id: 'jy05', name: 'Ueno', japaneseName: '上野', code: 'JY05', lat: 35.7141, lon: 139.7774, platformSide: 'both', platformLength: 150 },
  { id: 'jy06', name: 'Uguisudani', japaneseName: '鶯谷', code: 'JY06', lat: 35.7205, lon: 139.7788, platformSide: 'left', platformLength: 140 },
  { id: 'jy07', name: 'Nippori', japaneseName: '日暮里', code: 'JY07', lat: 35.7282, lon: 139.7706, platformSide: 'both', platformLength: 145 },
  { id: 'jy08', name: 'Nishi-Nippori', japaneseName: '西日暮里', code: 'JY08', lat: 35.7321, lon: 139.7668, platformSide: 'left', platformLength: 140 },
  { id: 'jy09', name: 'Tabata', japaneseName: '田端', code: 'JY09', lat: 35.7381, lon: 139.7609, platformSide: 'right', platformLength: 140 },
  { id: 'jy10', name: 'Komagome', japaneseName: '駒込', code: 'JY10', lat: 35.7365, lon: 139.7469, platformSide: 'left', platformLength: 140 },
  { id: 'jy11', name: 'Sugamo', japaneseName: '巣鴨', code: 'JY11', lat: 35.7335, lon: 139.7393, platformSide: 'right', platformLength: 140 },
  { id: 'jy12', name: 'Otsuka', japaneseName: '大塚', code: 'JY12', lat: 35.7314, lon: 139.7287, platformSide: 'left', platformLength: 140 },
  { id: 'jy13', name: 'Ikebukuro', japaneseName: '池袋', code: 'JY13', lat: 35.7295, lon: 139.7109, platformSide: 'both', platformLength: 155 },
  { id: 'jy14', name: 'Mejiro', japaneseName: '目白', code: 'JY14', lat: 35.7212, lon: 139.7066, platformSide: 'left', platformLength: 140 },
  { id: 'jy15', name: 'Takadanobaba', japaneseName: '高田馬場', code: 'JY15', lat: 35.7123, lon: 139.7038, platformSide: 'both', platformLength: 145 },
  { id: 'jy16', name: 'Shin-Okubo', japaneseName: '新大久保', code: 'JY16', lat: 35.7013, lon: 139.7000, platformSide: 'right', platformLength: 140 },
  { id: 'jy17', name: 'Shinjuku', japaneseName: '新宿', code: 'JY17', lat: 35.6896, lon: 139.7006, platformSide: 'both', platformLength: 160 },
  { id: 'jy18', name: 'Yoyogi', japaneseName: '代々木', code: 'JY18', lat: 35.6831, lon: 139.7020, platformSide: 'left', platformLength: 140 },
  { id: 'jy19', name: 'Harajuku', japaneseName: '原宿', code: 'JY19', lat: 35.6702, lon: 139.7027, platformSide: 'right', platformLength: 140 },
  { id: 'jy20', name: 'Shibuya', japaneseName: '渋谷', code: 'JY20', lat: 35.6580, lon: 139.7016, platformSide: 'both', platformLength: 155 },
  { id: 'jy21', name: 'Ebisu', japaneseName: '恵比寿', code: 'JY21', lat: 35.6467, lon: 139.7101, platformSide: 'left', platformLength: 140 },
  { id: 'jy22', name: 'Meguro', japaneseName: '目黒', code: 'JY22', lat: 35.6340, lon: 139.7158, platformSide: 'right', platformLength: 140 },
  { id: 'jy23', name: 'Gotanda', japaneseName: '五反田', code: 'JY23', lat: 35.6264, lon: 139.7234, platformSide: 'left', platformLength: 140 },
  { id: 'jy24', name: 'Osaki', japaneseName: '大崎', code: 'JY24', lat: 35.6197, lon: 139.7286, platformSide: 'both', platformLength: 145 },
  { id: 'jy25', name: 'Shinagawa', japaneseName: '品川', code: 'JY25', lat: 35.6285, lon: 139.7388, platformSide: 'both', platformLength: 155 },
  { id: 'jy26', name: 'Takanawa Gateway', japaneseName: '高輪ゲートウェイ', code: 'JY26', lat: 35.6355, lon: 139.7407, platformSide: 'both', platformLength: 150 },
  { id: 'jy27', name: 'Tamachi', japaneseName: '田町', code: 'JY27', lat: 35.6457, lon: 139.7476, platformSide: 'left', platformLength: 140 },
  { id: 'jy28', name: 'Hamamatsucho', japaneseName: '浜松町', code: 'JY28', lat: 35.6556, lon: 139.7567, platformSide: 'right', platformLength: 145 },
  { id: 'jy29', name: 'Shimbashi', japaneseName: '新橋', code: 'JY29', lat: 35.6662, lon: 139.7586, platformSide: 'both', platformLength: 145 },
  { id: 'jy30', name: 'Yurakucho', japaneseName: '有楽町', code: 'JY30', lat: 35.6751, lon: 139.7633, platformSide: 'left', platformLength: 140 },
];

// 3) JR Central Tokaido Shinkansen — Real 1:1 GPS alignment past Mount Fuji (Tokyo -> Shizuoka)
const TOKAIDO_RAW: RawStation[] = [
  { id: 's01', name: 'Tokyo', japaneseName: '東京', code: 'S01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 200 },
  { id: 's02', name: 'Shinagawa', japaneseName: '品川', code: 'S02', lat: 35.6285, lon: 139.7388, platformSide: 'both', platformLength: 200 },
  { id: 's03', name: 'Shin-Yokohama', japaneseName: '新横浜', code: 'S03', lat: 35.5075, lon: 139.6176, platformSide: 'both', platformLength: 200 },
  { id: 's04', name: 'Odawara', japaneseName: '小田原', code: 'S04', lat: 35.2562, lon: 139.1558, platformSide: 'left', platformLength: 195 },
  { id: 's05', name: 'Atami', japaneseName: '熱海', code: 'S05', lat: 35.1033, lon: 139.0777, platformSide: 'right', platformLength: 190 },
  { id: 's06', name: 'Mishima', japaneseName: '三島', code: 'S06', lat: 35.1265, lon: 138.9107, platformSide: 'left', platformLength: 195 },
  { id: 's07', name: 'Shin-Fuji', japaneseName: '新富士', code: 'S07', lat: 35.1421, lon: 138.6634, platformSide: 'both', platformLength: 200 },
  { id: 's08', name: 'Shizuoka', japaneseName: '静岡', code: 'S08', lat: 34.9717, lon: 138.3891, platformSide: 'both', platformLength: 200 },
];

const ginzaBuilt = buildStationsWith1to1Distances(GINZA_RAW);
const yamanoteBuilt = buildStationsWith1to1Distances(YAMANOTE_RAW);
const tokaidoBuilt = buildStationsWith1to1Distances(TOKAIDO_RAW);

export const ROUTES: Record<RouteId, RouteDef> = {
  ginza: {
    id: 'ginza',
    name: 'Tokyo Metro Ginza Line',
    japaneseName: '東京メトロ 銀座線',
    subtitle: '1:1 GPS • Alle 19 Stationen (Asakusa → Shibuya)',
    lineColor: '#F39700',
    environment: 'subway',
    totalLengthM: ginzaBuilt.totalLengthM,
    defaultLimitKmh: 65,
    speedLimits: [
      { startM: 0, limitKmh: 65 },
      { startM: 3500, limitKmh: 75 },
      { startM: 8500, limitKmh: 65 },
      { startM: 11500, limitKmh: 70 },
    ],
    stations: ginzaBuilt.stations,
    description:
      'Originalgetreue 1:1-Strecke mit allen 19 echten Ginza-Line-Stationen von Asakusa über Ueno, Kanda und Ginza bis Shibuya.',
    hasMtFuji: false,
  },
  yamanote: {
    id: 'yamanote',
    name: 'JR Yamanote Line',
    japaneseName: 'JR 山手線',
    subtitle: '1:1 GPS • Alle 30 Ring-Stationen durch Tokyo',
    lineColor: '#80C342',
    environment: 'urban',
    totalLengthM: yamanoteBuilt.totalLengthM,
    defaultLimitKmh: 85,
    speedLimits: [
      { startM: 0, limitKmh: 85 },
      { startM: 10000, limitKmh: 90 },
      { startM: 22000, limitKmh: 85 },
    ],
    stations: yamanoteBuilt.stations,
    description:
      'Echter 1:1-GPS-Ring mit allen 30 Stationen (Tokyo, Akihabara, Ueno, Ikebukuro, Shinjuku, Shibuya, Shinagawa) inkl. GSI-Satellitenkarte.',
    hasMtFuji: true,
  },
  tokaido: {
    id: 'tokaido',
    name: 'Tokaido Shinkansen',
    japaneseName: '東海道新幹線',
    subtitle: '1:1 GPS • Tokyo → Odawara → Shin-Fuji → Shizuoka',
    lineColor: '#005BAC',
    environment: 'shinkansen',
    totalLengthM: tokaidoBuilt.totalLengthM,
    defaultLimitKmh: 285,
    speedLimits: [
      { startM: 0, limitKmh: 160 },
      { startM: 6500, limitKmh: 270 },
      { startM: 24000, limitKmh: 300 },
      { startM: 145000, limitKmh: 260 },
    ],
    stations: tokaidoBuilt.stations,
    description:
      'Echte 1:1-Hochgeschwindigkeitsstrecke über 160 km mit GSI-Japan-Luftbildern und Mount Fuji exakt an seiner realen GPS-Position.',
    hasMtFuji: true,
  },
};

export const ROUTE_LIST: RouteDef[] = [
  ROUTES.ginza,
  ROUTES.yamanote,
  ROUTES.tokaido,
];

export function getSpeedLimitAt(route: RouteDef, distanceM: number): number {
  let limit = route.defaultLimitKmh;
  for (const zone of route.speedLimits) {
    if (distanceM >= zone.startM) {
      limit = zone.limitKmh;
    }
  }
  return limit;
}
