export type TrainId =
  | 'metro'
  | 'yamanote'
  | 'chuo'
  | 'osaka323'
  | 'enoden'
  | 'shinkansen'
  | 'e5_hayabusa'
  | 'e7_kagayaki'
  | 'kyushu800'
  | 'h5_hokkaido';

export type RouteId =
  | 'ginza'
  | 'yamanote'
  | 'chuo'
  | 'enoshima'
  | 'tokaido'
  | 'tohoku'
  | 'hokuriku'
  | 'osaka_loop'
  | 'kyushu'
  | 'hokkaido';

export type TimeOfDay = 'day' | 'sunset' | 'night';
export type CameraMode = 'cockpit' | 'chase';
export type DriveMode = 'station' | 'free';

/**
 * Master controller notch:
 *  4..1  = Power P4..P1
 *  0     = Neutral (N)
 * -1..-4 = Service Brake B1..B4
 * -5     = Emergency Brake (EB)
 */
export type NotchValue = -5 | -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4;

export interface TrainSpec {
  id: TrainId;
  name: string;
  japaneseName: string;
  subtitle: string;
  maxSpeedKmh: number;
  maxAccelMs2: number;
  maxBrakeMs2: number;
  emergencyBrakeMs2: number;
  dragCoeff: number;
  carCount: number;
  carLength: number;
  carWidth: number;
  carHeight: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  noseStyle: 'metro' | 'commuter' | 'shinkansen';
  recommendedRoute: RouteId;
  description: string;
}

export interface StationDef {
  id: string;
  name: string;
  japaneseName: string;
  code: string;
  lat: number;
  lon: number;
  distanceM: number; // 1:1 cumulative track distance in meters
  platformSide: 'left' | 'right' | 'both';
  platformLength: number;
}

export interface SpeedLimitZone {
  startM: number;
  limitKmh: number;
}

export interface RouteDef {
  id: RouteId;
  name: string;
  japaneseName: string;
  region: string;
  subtitle: string;
  lineColor: string;
  environment: 'subway' | 'urban' | 'shinkansen' | 'coastal';
  totalLengthM: number;
  defaultLimitKmh: number;
  speedLimits: SpeedLimitZone[];
  stations: StationDef[];
  description: string;
  hasMtFuji: boolean;
  recommendedTrain: TrainId;
}

export interface StopEvaluation {
  stationId: string;
  stationName: string;
  stationJp: string;
  errorMeters: number;
  absErrorMeters: number;
  stars: 0 | 1 | 2 | 3;
  points: number;
  label: string;
  timestamp: number;
}

export type StationPhase = 'driving' | 'doors_open' | 'departing' | 'finished';

export interface SimConfig {
  trainId: TrainId;
  routeId: RouteId;
  startStationIndex: number;
  driveMode: DriveMode;
  timeOfDay: TimeOfDay;
  customModelUrl?: string | null;
  customModelName?: string | null;
}

export interface HudSnapshot {
  speedKmh: number;
  speedLimitKmh: number;
  isOverspeed: boolean;
  notch: NotchValue;
  distanceM: number;
  totalLengthM: number;
  gpsLat: number;
  gpsLon: number;
  headingDeg: number;
  driveMode: DriveMode;
  nextStation: StationDef | null;
  distanceToNextStationM: number;
  cameraMode: CameraMode;
  headlightsOn: boolean;
  wipersOn: boolean;
  soundMuted: boolean;
  lofiEnabled: boolean;
  stationPhase: StationPhase;
  dwellRemainingS: number;
  totalScore: number;
  totalStars: number;
  maxPossibleStars: number;
  completedStations: number;
  lastStopEval: StopEvaluation | null;
  fps: number;
}
