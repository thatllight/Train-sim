import type { RouteDef, RouteId } from '../types/sim';

export const ROUTES: Record<RouteId, RouteDef> = {
  ginza: {
    id: 'ginza',
    name: 'Tokyo Metro Ginza Line',
    japaneseName: '東京メトロ 銀座線',
    subtitle: 'Asakusa → Shibuya • Unterirdisch',
    lineColor: '#F39700',
    environment: 'subway',
    totalLengthM: 4200,
    defaultLimitKmh: 65,
    speedLimits: [
      { startM: 0, limitKmh: 65 },
      { startM: 1200, limitKmh: 75 },
      { startM: 2500, limitKmh: 65 },
      { startM: 3300, limitKmh: 70 },
    ],
    stations: [
      { id: 'asakusa', name: 'Asakusa', japaneseName: '浅草', code: 'G19', distanceM: 0, platformSide: 'both', platformLength: 105 },
      { id: 'ueno', name: 'Ueno', japaneseName: '上野', code: 'G16', distanceM: 850, platformSide: 'left', platformLength: 105 },
      { id: 'kanda', name: 'Kanda', japaneseName: '神田', code: 'G13', distanceM: 1650, platformSide: 'right', platformLength: 105 },
      { id: 'ginza', name: 'Ginza', japaneseName: '銀座', code: 'G09', distanceM: 2550, platformSide: 'both', platformLength: 110 },
      { id: 'shimbashi', name: 'Shimbashi', japaneseName: '新橋', code: 'G08', distanceM: 3350, platformSide: 'left', platformLength: 105 },
      { id: 'shibuya', name: 'Shibuya', japaneseName: '渋谷', code: 'G01', distanceM: 4100, platformSide: 'both', platformLength: 115 },
    ],
    description:
      'Enge gekachelte U-Bahn-Tunnel, beleuchtete Bahnsteige, Signalampeln und dichte Taktung unter dem Herzen Tokyos.',
    hasMtFuji: false,
  },
  yamanote: {
    id: 'yamanote',
    name: 'JR Yamanote Line',
    japaneseName: 'JR 山手線',
    subtitle: 'Tokyo → Shinjuku → Shibuya • Ringstrecke',
    lineColor: '#80C342',
    environment: 'urban',
    totalLengthM: 6000,
    defaultLimitKmh: 85,
    speedLimits: [
      { startM: 0, limitKmh: 80 },
      { startM: 1100, limitKmh: 90 },
      { startM: 3400, limitKmh: 80 },
      { startM: 4700, limitKmh: 85 },
    ],
    stations: [
      { id: 'tokyo', name: 'Tokyo Station', japaneseName: '東京', code: 'JY01', distanceM: 0, platformSide: 'both', platformLength: 130 },
      { id: 'akihabara', name: 'Akihabara', japaneseName: '秋葉原', code: 'JY03', distanceM: 1150, platformSide: 'left', platformLength: 125 },
      { id: 'ueno_y', name: 'Ueno', japaneseName: '上野', code: 'JY05', distanceM: 2250, platformSide: 'right', platformLength: 125 },
      { id: 'shinjuku', name: 'Shinjuku', japaneseName: '新宿', code: 'JY17', distanceM: 3550, platformSide: 'both', platformLength: 135 },
      { id: 'harajuku', name: 'Harajuku', japaneseName: '原宿', code: 'JY19', distanceM: 4750, platformSide: 'left', platformLength: 120 },
      { id: 'shibuya_y', name: 'Shibuya', japaneseName: '渋谷', code: 'JY20', distanceM: 5850, platformSide: 'both', platformLength: 130 },
    ],
    description:
      'Überirdische Gleise mitten durch Tokyo: Leuchtreklamen, Hochhäuser, Kirschbäume, Fußgängerbrücken und legendäre Bahnhöfe.',
    hasMtFuji: false,
  },
  tokaido: {
    id: 'tokaido',
    name: 'Tokaido Shinkansen',
    japaneseName: '東海道新幹線',
    subtitle: 'Tokyo → Odawara → Shin-Fuji • Viadukt',
    lineColor: '#005BAC',
    environment: 'shinkansen',
    totalLengthM: 14800,
    defaultLimitKmh: 285,
    speedLimits: [
      { startM: 0, limitKmh: 160 },
      { startM: 1600, limitKmh: 270 },
      { startM: 3800, limitKmh: 300 },
      { startM: 11800, limitKmh: 260 },
      { startM: 13600, limitKmh: 200 },
    ],
    stations: [
      { id: 'tokyo_s', name: 'Tokyo', japaneseName: '東京', code: 'S01', distanceM: 0, platformSide: 'both', platformLength: 175 },
      { id: 'shinagawa', name: 'Shinagawa', japaneseName: '品川', code: 'S02', distanceM: 2200, platformSide: 'left', platformLength: 175 },
      { id: 'shinyoko', name: 'Shin-Yokohama', japaneseName: '新横浜', code: 'S03', distanceM: 5600, platformSide: 'right', platformLength: 175 },
      { id: 'odawara', name: 'Odawara', japaneseName: '小田原', code: 'S04', distanceM: 10200, platformSide: 'left', platformLength: 175 },
      { id: 'shinfuji', name: 'Shin-Fuji', japaneseName: '新富士', code: 'S05', distanceM: 14550, platformSide: 'both', platformLength: 180 },
    ],
    description:
      'Hochgeschwindigkeitstrasse über Viadukte, Reisfelder und Flussbrücken mit freiem Blick auf den schneebedeckten Mount Fuji.',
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
