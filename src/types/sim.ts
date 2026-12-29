export type TrainId = 'metro' | 'yamanote' | 'shinkansen';
export type RouteId = 'ginza' | 'yamanote' | 'tokaido';
export type TimeOfDay = 'day' | 'sunset' | 'night';
export type CameraMode = 'cockpit' | 'chase';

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
  maxAccelMs2: number;      // Max acceleration at P4 (m/s^2)
  maxBrakeMs2: number;      // Max service braking at B4 (m/s^2)
  emergencyBrakeMs2: number; // Emergency braking at EB (m/s^2)
  dragCoeff: number;        // Aerodynamic drag factor
  carCount: number;
  carLength: number;        // meters
  carWidth: number;         // meters
  carHeight: number;        // meters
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
  distanceM: number;        // Stop line position along track (meters)
  platformSide: 'left' | 'right' | 'both';
  platformLength: number;   // meters
}

export interface SpeedLimitZone {
  startM: number;
  limitKmh: number;
}

export interface RouteDef {
  id: RouteId;
  name: string;
  japaneseName: string;
  subtitle: string;
  lineColor: string;
  environment: 'subway' | 'urban' | 'shinkansen';
  totalLengthM: number;
  defaultLimitKmh: number;
  speedLimits: SpeedLimitZone[];
  stations: StationDef[];
  description: string;
  hasMtFuji: boolean;
}

export interface StopEvaluation {
  stationId: string;
  stationName: string;
  stationJp: string;
  errorMeters: number;      // signed: negative = short, positive = overshoot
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
  timeOfDay: TimeOfDay;
}

export interface HudSnapshot {
  speedKmh: number;
  speedLimitKmh: number;
  isOverspeed: boolean;
  notch: NotchValue;
  distanceM: number;
  totalLengthM: number;
  nextStation: StationDef | null;
  distanceToNextStationM: number;
  cameraMode: CameraMode;
  headlightsOn: boolean;
  wipersOn: boolean;
  soundMuted: boolean;
  stationPhase: StationPhase;
  dwellRemainingS: number;
  totalScore: number;
  totalStars: number;
  maxPossibleStars: number;
  completedStations: number;
  lastStopEval: StopEvaluation | null;
  fps: number;
}
