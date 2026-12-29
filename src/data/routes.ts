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

// 1) Tokyo Metro Ginza Line — ALL 19 real stations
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

// 2) JR Yamanote Line — ALL 30 real loop stations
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

// 3) JR Chuo Rapid Line (Tokyo -> Shinjuku -> Nakano -> Kichijoji -> Tachikawa -> Hachioji -> Takao)
const CHUO_RAW: RawStation[] = [
  { id: 'jc01', name: 'Tokyo', japaneseName: '東京', code: 'JC01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 155 },
  { id: 'jc02', name: 'Kanda', japaneseName: '神田', code: 'JC02', lat: 35.6917, lon: 139.7709, platformSide: 'left', platformLength: 145 },
  { id: 'jc03', name: 'Ochanomizu', japaneseName: '御茶ノ水', code: 'JC03', lat: 35.6996, lon: 139.7652, platformSide: 'both', platformLength: 145 },
  { id: 'jc04', name: 'Yotsuya', japaneseName: '四ツ谷', code: 'JC04', lat: 35.6860, lon: 139.7302, platformSide: 'right', platformLength: 145 },
  { id: 'jc05', name: 'Shinjuku', japaneseName: '新宿', code: 'JC05', lat: 35.6896, lon: 139.7006, platformSide: 'both', platformLength: 160 },
  { id: 'jc06', name: 'Nakano', japaneseName: '中野', code: 'JC06', lat: 35.7058, lon: 139.6658, platformSide: 'both', platformLength: 145 },
  { id: 'jc10', name: 'Ogikubo', japaneseName: '荻窪', code: 'JC10', lat: 35.7044, lon: 139.6201, platformSide: 'left', platformLength: 145 },
  { id: 'jc11', name: 'Kichijoji', japaneseName: '吉祥寺', code: 'JC11', lat: 35.7031, lon: 139.5798, platformSide: 'both', platformLength: 150 },
  { id: 'jc12', name: 'Mitaka', japaneseName: '三鷹', code: 'JC12', lat: 35.7027, lon: 139.5608, platformSide: 'both', platformLength: 145 },
  { id: 'jc19', name: 'Tachikawa', japaneseName: '立川', code: 'JC19', lat: 35.6981, lon: 139.4137, platformSide: 'both', platformLength: 155 },
  { id: 'jc22', name: 'Hachioji', japaneseName: '八王子', code: 'JC22', lat: 35.6556, lon: 139.3389, platformSide: 'both', platformLength: 150 },
  { id: 'jc24', name: 'Takao', japaneseName: '高尾', code: 'JC24', lat: 35.6421, lon: 139.2818, platformSide: 'both', platformLength: 145 },
];

// 4) JR Central Tokaido Shinkansen (Tokyo -> Shin-Fuji -> Nagoya -> Kyoto -> Shin-Osaka)
const TOKAIDO_RAW: RawStation[] = [
  { id: 'tk01', name: 'Tokyo', japaneseName: '東京', code: 'TK01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 200 },
  { id: 'tk02', name: 'Shinagawa', japaneseName: '品川', code: 'TK02', lat: 35.6285, lon: 139.7388, platformSide: 'both', platformLength: 200 },
  { id: 'tk03', name: 'Shin-Yokohama', japaneseName: '新横浜', code: 'TK03', lat: 35.5075, lon: 139.6176, platformSide: 'both', platformLength: 200 },
  { id: 'tk04', name: 'Odawara', japaneseName: '小田原', code: 'TK04', lat: 35.2562, lon: 139.1558, platformSide: 'left', platformLength: 195 },
  { id: 'tk05', name: 'Atami', japaneseName: '熱海', code: 'TK05', lat: 35.1033, lon: 139.0777, platformSide: 'right', platformLength: 190 },
  { id: 'tk06', name: 'Mishima', japaneseName: '三島', code: 'TK06', lat: 35.1265, lon: 138.9107, platformSide: 'left', platformLength: 195 },
  { id: 'tk07', name: 'Shin-Fuji', japaneseName: '新富士', code: 'TK07', lat: 35.1421, lon: 138.6634, platformSide: 'both', platformLength: 200 },
  { id: 'tk08', name: 'Shizuoka', japaneseName: '静岡', code: 'TK08', lat: 34.9717, lon: 138.3891, platformSide: 'both', platformLength: 200 },
  { id: 'tk09', name: 'Hamamatsu', japaneseName: '浜松', code: 'TK09', lat: 34.7038, lon: 137.7347, platformSide: 'left', platformLength: 200 },
  { id: 'tk10', name: 'Nagoya', japaneseName: '名古屋', code: 'TK10', lat: 35.1709, lon: 136.8815, platformSide: 'both', platformLength: 205 },
  { id: 'tk11', name: 'Kyoto', japaneseName: '京都', code: 'TK11', lat: 34.9858, lon: 135.7588, platformSide: 'both', platformLength: 205 },
  { id: 'tk12', name: 'Shin-Osaka', japaneseName: '新大阪', code: 'TK12', lat: 34.7335, lon: 135.5003, platformSide: 'both', platformLength: 205 },
];

// 5) JR East Tohoku Shinkansen (Tokyo -> Omiya -> Utsunomiya -> Sendai -> Morioka -> Shin-Aomori)
const TOHOKU_RAW: RawStation[] = [
  { id: 'th01', name: 'Tokyo', japaneseName: '東京', code: 'TH01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 200 },
  { id: 'th02', name: 'Ueno', japaneseName: '上野', code: 'TH02', lat: 35.7141, lon: 139.7774, platformSide: 'both', platformLength: 195 },
  { id: 'th03', name: 'Omiya', japaneseName: '大宮', code: 'TH03', lat: 35.9063, lon: 139.6240, platformSide: 'both', platformLength: 200 },
  { id: 'th04', name: 'Utsunomiya', japaneseName: '宇都宮', code: 'TH04', lat: 36.5590, lon: 139.8981, platformSide: 'left', platformLength: 195 },
  { id: 'th05', name: 'Koriyama', japaneseName: '郡山', code: 'TH05', lat: 37.3982, lon: 140.3883, platformSide: 'right', platformLength: 195 },
  { id: 'th06', name: 'Fukushima', japaneseName: '福島', code: 'TH06', lat: 37.7540, lon: 140.4593, platformSide: 'left', platformLength: 195 },
  { id: 'th07', name: 'Sendai', japaneseName: '仙台', code: 'TH07', lat: 38.2601, lon: 140.8824, platformSide: 'both', platformLength: 205 },
  { id: 'th08', name: 'Morioka', japaneseName: '盛岡', code: 'TH08', lat: 39.7016, lon: 141.1361, platformSide: 'both', platformLength: 200 },
  { id: 'th09', name: 'Hachinohe', japaneseName: '八戸', code: 'TH09', lat: 40.5094, lon: 141.4314, platformSide: 'left', platformLength: 195 },
  { id: 'th10', name: 'Shin-Aomori', japaneseName: '新青森', code: 'TH10', lat: 40.8275, lon: 140.6934, platformSide: 'both', platformLength: 200 },
];

// 6) JR Hokuriku Shinkansen (Tokyo -> Takasaki -> Karuizawa -> Nagano -> Toyama -> Kanazawa)
const HOKURIKU_RAW: RawStation[] = [
  { id: 'hk01', name: 'Tokyo', japaneseName: '東京', code: 'HK01', lat: 35.6812, lon: 139.7671, platformSide: 'both', platformLength: 200 },
  { id: 'hk02', name: 'Omiya', japaneseName: '大宮', code: 'HK02', lat: 35.9063, lon: 139.6240, platformSide: 'both', platformLength: 200 },
  { id: 'hk03', name: 'Takasaki', japaneseName: '高崎', code: 'HK03', lat: 36.3224, lon: 139.0127, platformSide: 'both', platformLength: 195 },
  { id: 'hk04', name: 'Karuizawa', japaneseName: '軽井沢', code: 'HK04', lat: 36.3426, lon: 138.6350, platformSide: 'left', platformLength: 190 },
  { id: 'hk05', name: 'Nagano', japaneseName: '長野', code: 'HK05', lat: 36.6431, lon: 138.1887, platformSide: 'both', platformLength: 200 },
  { id: 'hk06', name: 'Joetsumyoko', japaneseName: '上越妙高', code: 'HK06', lat: 37.0812, lon: 138.2481, platformSide: 'right', platformLength: 190 },
  { id: 'hk07', name: 'Toyama', japaneseName: '富山', code: 'HK07', lat: 36.7016, lon: 137.2133, platformSide: 'both', platformLength: 200 },
  { id: 'hk08', name: 'Kanazawa', japaneseName: '金沢', code: 'HK08', lat: 36.5781, lon: 136.6478, platformSide: 'both', platformLength: 205 },
];

// 7) JR West Osaka Loop Line (Osaka -> Kyobashi -> Tennoji -> Nishikujo -> Osaka)
const OSAKA_RAW: RawStation[] = [
  { id: 'o11', name: 'Osaka', japaneseName: '大阪', code: 'O11', lat: 34.7025, lon: 135.4959, platformSide: 'both', platformLength: 155 },
  { id: 'o10', name: 'Temma', japaneseName: '天満', code: 'O10', lat: 34.7049, lon: 135.5122, platformSide: 'left', platformLength: 140 },
  { id: 'o08', name: 'Kyobashi', japaneseName: '京橋', code: 'O08', lat: 34.6966, lon: 135.5342, platformSide: 'both', platformLength: 150 },
  { id: 'o07', name: 'Osakajokoen', japaneseName: '大阪城公園', code: 'O07', lat: 34.6887, lon: 135.5343, platformSide: 'right', platformLength: 140 },
  { id: 'o06', name: 'Morinomiya', japaneseName: '森ノ宮', code: 'O06', lat: 34.6812, lon: 135.5341, platformSide: 'left', platformLength: 140 },
  { id: 'o04', name: 'Tsuruhashi', japaneseName: '鶴橋', code: 'O04', lat: 34.6652, lon: 135.5303, platformSide: 'both', platformLength: 145 },
  { id: 'o01', name: 'Tennoji', japaneseName: '天王寺', code: 'O01', lat: 34.6475, lon: 135.5135, platformSide: 'both', platformLength: 155 },
  { id: 'o19', name: 'Shin-Imamiya', japaneseName: '新今宮', code: 'O19', lat: 34.6500, lon: 135.5008, platformSide: 'left', platformLength: 145 },
  { id: 'o17', name: 'Taisho', japaneseName: '大正', code: 'O17', lat: 34.6654, lon: 135.4795, platformSide: 'right', platformLength: 140 },
  { id: 'o15', name: 'Bentencho', japaneseName: '弁天町', code: 'O15', lat: 34.6693, lon: 135.4628, platformSide: 'left', platformLength: 140 },
  { id: 'o14', name: 'Nishikujo', japaneseName: '西九条', code: 'O14', lat: 34.6828, lon: 135.4667, platformSide: 'both', platformLength: 145 },
  { id: 'o12', name: 'Fukushima', japaneseName: '福島', code: 'O12', lat: 34.6968, lon: 135.4867, platformSide: 'left', platformLength: 140 },
];

// 8) JR Kyushu Shinkansen (Hakata -> Kurume -> Kumamoto -> Sendai -> Kagoshima-Chuo)
const KYUSHU_RAW: RawStation[] = [
  { id: 'ks01', name: 'Hakata', japaneseName: '博多', code: 'KS01', lat: 33.5902, lon: 130.4207, platformSide: 'both', platformLength: 200 },
  { id: 'ks02', name: 'Shin-Tosu', japaneseName: '新鳥栖', code: 'KS02', lat: 33.3702, lon: 130.4912, platformSide: 'left', platformLength: 190 },
  { id: 'ks03', name: 'Kurume', japaneseName: '久留米', code: 'KS03', lat: 33.3193, lon: 130.5015, platformSide: 'right', platformLength: 190 },
  { id: 'ks04', name: 'Kumamoto', japaneseName: '熊本', code: 'KS04', lat: 32.7900, lon: 130.6889, platformSide: 'both', platformLength: 200 },
  { id: 'ks05', name: 'Shin-Yatsushiro', japaneseName: '新八代', code: 'KS05', lat: 32.5179, lon: 130.6345, platformSide: 'left', platformLength: 190 },
  { id: 'ks06', name: 'Sendai (Kyushu)', japaneseName: '川内', code: 'KS06', lat: 31.8135, lon: 130.3125, platformSide: 'right', platformLength: 190 },
  { id: 'ks07', name: 'Kagoshima-Chuo', japaneseName: '鹿児島中央', code: 'KS07', lat: 31.5838, lon: 130.5414, platformSide: 'both', platformLength: 200 },
];

// 9) JR Hokkaido Shinkansen & Sapporo Corridor (Shin-Aomori -> Shin-Hakodate-Hokuto -> Otaru -> Sapporo)
const HOKKAIDO_RAW: RawStation[] = [
  { id: 'hd01', name: 'Shin-Aomori', japaneseName: '新青森', code: 'HD01', lat: 40.8275, lon: 140.6934, platformSide: 'both', platformLength: 200 },
  { id: 'hd02', name: 'Kikonai', japaneseName: '木古内', code: 'HD02', lat: 41.6780, lon: 140.4342, platformSide: 'left', platformLength: 190 },
  { id: 'hd03', name: 'Shin-Hakodate-Hokuto', japaneseName: '新函館北斗', code: 'HD03', lat: 41.9046, lon: 140.6484, platformSide: 'both', platformLength: 200 },
  { id: 'hd04', name: 'Shin-Yakumo', japaneseName: '新八雲', code: 'HD04', lat: 42.2485, lon: 140.2735, platformSide: 'right', platformLength: 190 },
  { id: 'hd05', name: 'Oshamambe', japaneseName: '長万部', code: 'HD05', lat: 42.5127, lon: 140.3751, platformSide: 'left', platformLength: 190 },
  { id: 'hd06', name: 'Shin-Otaru', japaneseName: '新小樽', code: 'HD06', lat: 43.1755, lon: 141.0055, platformSide: 'left', platformLength: 195 },
  { id: 'hd07', name: 'Sapporo', japaneseName: '札幌', code: 'HD07', lat: 43.0687, lon: 141.3508, platformSide: 'both', platformLength: 205 },
];

// 10) Enoshima Electric Railway (Enoden — ALL 15 real coastal stations Kamakura -> Enoshima -> Fujisawa)
const ENOSHIMA_RAW: RawStation[] = [
  { id: 'en15', name: 'Kamakura', japaneseName: '鎌倉', code: 'EN15', lat: 35.3189, lon: 139.5504, platformSide: 'both', platformLength: 62 },
  { id: 'en14', name: 'Wadazuka', japaneseName: '和田塚', code: 'EN14', lat: 35.3137, lon: 139.5453, platformSide: 'left', platformLength: 56 },
  { id: 'en13', name: 'Yuigahama', japaneseName: '由比ヶ浜', code: 'EN13', lat: 35.3127, lon: 139.5416, platformSide: 'right', platformLength: 56 },
  { id: 'en12', name: 'Hase', japaneseName: '長谷', code: 'EN12', lat: 35.3114, lon: 139.5361, platformSide: 'both', platformLength: 60 },
  { id: 'en11', name: 'Gokurakuji', japaneseName: '極楽寺', code: 'EN11', lat: 35.3093, lon: 139.5287, platformSide: 'left', platformLength: 56 },
  { id: 'en10', name: 'Inamuragasaki', japaneseName: '稲村ヶ崎', code: 'EN10', lat: 35.3045, lon: 139.5223, platformSide: 'both', platformLength: 58 },
  { id: 'en09', name: 'Shichirigahama', japaneseName: '七里ヶ浜', code: 'EN09', lat: 35.3062, lon: 139.5101, platformSide: 'right', platformLength: 56 },
  { id: 'en08', name: 'Kamakurakokomae', japaneseName: '鎌倉高校前', code: 'EN08', lat: 35.3067, lon: 139.5005, platformSide: 'right', platformLength: 58 },
  { id: 'en07', name: 'Koshigoe', japaneseName: '腰越', code: 'EN07', lat: 35.3083, lon: 139.4932, platformSide: 'left', platformLength: 56 },
  { id: 'en06', name: 'Enoshima', japaneseName: '江ノ島', code: 'EN06', lat: 35.3111, lon: 139.4875, platformSide: 'both', platformLength: 62 },
  { id: 'en05', name: 'Shonankaigankoen', japaneseName: '湘南海岸公園', code: 'EN05', lat: 35.3149, lon: 139.4838, platformSide: 'left', platformLength: 56 },
  { id: 'en04', name: 'Kugenuma', japaneseName: '鵠沼', code: 'EN04', lat: 35.3212, lon: 139.4826, platformSide: 'both', platformLength: 58 },
  { id: 'en03', name: 'Yanagikoji', japaneseName: '柳小路', code: 'EN03', lat: 35.3274, lon: 139.4852, platformSide: 'right', platformLength: 56 },
  { id: 'en02', name: 'Ishigami', japaneseName: '石上', code: 'EN02', lat: 35.3324, lon: 139.4858, platformSide: 'left', platformLength: 56 },
  { id: 'en01', name: 'Fujisawa', japaneseName: '藤沢', code: 'EN01', lat: 35.3381, lon: 139.4872, platformSide: 'both', platformLength: 64 },
];

const ginzaBuilt = buildStationsWith1to1Distances(GINZA_RAW);
const yamanoteBuilt = buildStationsWith1to1Distances(YAMANOTE_RAW);
const chuoBuilt = buildStationsWith1to1Distances(CHUO_RAW);
const enoshimaBuilt = buildStationsWith1to1Distances(ENOSHIMA_RAW);
const tokaidoBuilt = buildStationsWith1to1Distances(TOKAIDO_RAW);
const tohokuBuilt = buildStationsWith1to1Distances(TOHOKU_RAW);
const hokurikuBuilt = buildStationsWith1to1Distances(HOKURIKU_RAW);
const osakaBuilt = buildStationsWith1to1Distances(OSAKA_RAW);
const kyushuBuilt = buildStationsWith1to1Distances(KYUSHU_RAW);
const hokkaidoBuilt = buildStationsWith1to1Distances(HOKKAIDO_RAW);

export const ROUTES: Record<RouteId, RouteDef> = {
  ginza: {
    id: 'ginza',
    name: 'Tokyo Metro Ginza Line',
    japaneseName: '東京メトロ 銀座線',
    region: 'Tokyo U-Bahn',
    subtitle: 'Alle 19 Stationen • Asakusa → Shibuya',
    lineColor: '#F39700',
    environment: 'subway',
    totalLengthM: ginzaBuilt.totalLengthM,
    defaultLimitKmh: 65,
    speedLimits: [
      { startM: 0, limitKmh: 65 },
      { startM: 3500, limitKmh: 75 },
      { startM: 8500, limitKmh: 65 },
    ],
    stations: ginzaBuilt.stations,
    description: 'Unterirdische U-Bahn-Hallen mit Bahnsteigtüren, gekachelten Kurventunneln und allen 19 Originalstationen.',
    hasMtFuji: false,
    recommendedTrain: 'metro',
  },
  yamanote: {
    id: 'yamanote',
    name: 'JR Yamanote Line',
    japaneseName: 'JR 山手線',
    region: 'Tokyo Ring',
    subtitle: 'Alle 30 Stationen • Tokyo Loop',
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
    description: 'Die berühmteste Ringlinie Japans durch Shinjuku, Shibuya, Akihabara und Tokyo mit dichter Skyline.',
    hasMtFuji: true,
    recommendedTrain: 'yamanote',
  },
  chuo: {
    id: 'chuo',
    name: 'JR Chuo Rapid Line',
    japaneseName: 'JR 中央線快速',
    region: 'Tokyo West',
    subtitle: 'Tokyo → Shinjuku → Takao',
    lineColor: '#F15A22',
    environment: 'urban',
    totalLengthM: chuoBuilt.totalLengthM,
    defaultLimitKmh: 95,
    speedLimits: [
      { startM: 0, limitKmh: 90 },
      { startM: 15000, limitKmh: 100 },
    ],
    stations: chuoBuilt.stations,
    description: 'Schnellbahn-Achse mitten durch Tokyo über Ochanomizu, Shinjuku und Kichijoji bis ins grüne Takao.',
    hasMtFuji: true,
    recommendedTrain: 'chuo',
  },
  enoshima: {
    id: 'enoshima',
    name: 'Enoshima Line (Enoden)',
    japaneseName: '江ノ島電鉄線',
    region: 'Kamakura Küste',
    subtitle: 'Alle 15 Stationen • Kamakura → Enoshima → Fujisawa',
    lineColor: '#1E6B45',
    environment: 'coastal',
    totalLengthM: enoshimaBuilt.totalLengthM,
    defaultLimitKmh: 50,
    speedLimits: [
      { startM: 0, limitKmh: 45 },
      { startM: 3200, limitKmh: 55 },
      { startM: 7500, limitKmh: 50 },
    ],
    stations: enoshimaBuilt.stations,
    description: 'Legendäre ebenerdige Küstenbahn direkt am Meer (Kamakurakokomae & Enoshima) mit Blick auf die Sagami-Bucht und Mt. Fuji.',
    hasMtFuji: true,
    recommendedTrain: 'enoden',
  },
  tokaido: {
    id: 'tokaido',
    name: 'Tokaido Shinkansen',
    japaneseName: '東海道新幹線',
    region: 'Tokyo → Osaka',
    subtitle: 'Tokyo → Shin-Fuji → Kyoto → Shin-Osaka',
    lineColor: '#005BAC',
    environment: 'shinkansen',
    totalLengthM: tokaidoBuilt.totalLengthM,
    defaultLimitKmh: 285,
    speedLimits: [
      { startM: 0, limitKmh: 160 },
      { startM: 6500, limitKmh: 270 },
      { startM: 24000, limitKmh: 300 },
    ],
    stations: tokaidoBuilt.stations,
    description: 'Japans legendäre Hauptachse am Mount Fuji vorbei über Nagoya und Kyoto bis nach Shin-Osaka.',
    hasMtFuji: true,
    recommendedTrain: 'shinkansen',
  },
  tohoku: {
    id: 'tohoku',
    name: 'Tohoku Shinkansen',
    japaneseName: '東北新幹線',
    region: 'Nord-Honshu',
    subtitle: 'Tokyo → Sendai → Morioka → Shin-Aomori',
    lineColor: '#1B8A78',
    environment: 'shinkansen',
    totalLengthM: tohokuBuilt.totalLengthM,
    defaultLimitKmh: 300,
    speedLimits: [
      { startM: 0, limitKmh: 160 },
      { startM: 30000, limitKmh: 320 },
    ],
    stations: tohokuBuilt.stations,
    description: '320 km/h Hochgeschwindigkeitsstrecke des E5 Hayabusa in den Norden Honshus bis Aomori.',
    hasMtFuji: false,
    recommendedTrain: 'e5_hayabusa',
  },
  hokuriku: {
    id: 'hokuriku',
    name: 'Hokuriku Shinkansen',
    japaneseName: '北陸新幹線',
    region: 'Japanische Alpen',
    subtitle: 'Tokyo → Nagano → Toyama → Kanazawa',
    lineColor: '#2E5B9A',
    environment: 'shinkansen',
    totalLengthM: hokurikuBuilt.totalLengthM,
    defaultLimitKmh: 260,
    speedLimits: [
      { startM: 0, limitKmh: 160 },
      { startM: 30000, limitKmh: 260 },
    ],
    stations: hokurikuBuilt.stations,
    description: 'Über Karuizawa und Nagano durch die Japanischen Alpen bis an das Japanische Meer in Kanazawa.',
    hasMtFuji: false,
    recommendedTrain: 'e7_kagayaki',
  },
  osaka_loop: {
    id: 'osaka_loop',
    name: 'JR Osaka Loop Line',
    japaneseName: 'JR 大阪環状線',
    region: 'Kansai / Osaka',
    subtitle: 'Osaka → Kyobashi → Tennoji → Nishikujo',
    lineColor: '#E85C1C',
    environment: 'urban',
    totalLengthM: osakaBuilt.totalLengthM,
    defaultLimitKmh: 85,
    speedLimits: [{ startM: 0, limitKmh: 90 }],
    stations: osakaBuilt.stations,
    description: 'Kansais ikonische Ringstrecke mitten durch Osaka vorbei an Burg Osaka, Tennoji und Shin-Imamiya.',
    hasMtFuji: false,
    recommendedTrain: 'osaka323',
  },
  kyushu: {
    id: 'kyushu',
    name: 'Kyushu Shinkansen',
    japaneseName: '九州新幹線',
    region: 'Kyushu Süd',
    subtitle: 'Hakata → Kumamoto → Kagoshima-Chuo',
    lineColor: '#D62828',
    environment: 'shinkansen',
    totalLengthM: kyushuBuilt.totalLengthM,
    defaultLimitKmh: 260,
    speedLimits: [{ startM: 0, limitKmh: 260 }],
    stations: kyushuBuilt.stations,
    description: 'Südjapans Shinkansen-Trasse von Fukuoka (Hakata) über Kumamoto bis nach Kagoshima.',
    hasMtFuji: false,
    recommendedTrain: 'kyushu800',
  },
  hokkaido: {
    id: 'hokkaido',
    name: 'Hokkaido Shinkansen',
    japaneseName: '北海道新幹線',
    region: 'Hokkaido Nord',
    subtitle: 'Shin-Aomori → Hakodate → Sapporo',
    lineColor: '#8B5CF6',
    environment: 'shinkansen',
    totalLengthM: hokkaidoBuilt.totalLengthM,
    defaultLimitKmh: 260,
    speedLimits: [{ startM: 0, limitKmh: 260 }],
    stations: hokkaidoBuilt.stations,
    description: 'Die nördlichste Hochgeschwindigkeitstrasse Japans von Aomori über Hakodate bis nach Sapporo.',
    hasMtFuji: false,
    recommendedTrain: 'h5_hokkaido',
  },
};

export const ROUTE_LIST: RouteDef[] = Object.values(ROUTES);

export function getSpeedLimitAt(route: RouteDef, distanceM: number): number {
  let limit = route.defaultLimitKmh;
  for (const zone of route.speedLimits) {
    if (distanceM >= zone.startM) {
      limit = zone.limitKmh;
    }
  }
  return limit;
}
