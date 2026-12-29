import { getSpeedLimitAt } from '../data/routes';
import type {
  DriveMode,
  NotchValue,
  RouteDef,
  StationDef,
  StationPhase,
  StopEvaluation,
  TrainSpec,
} from '../types/sim';

export interface PhysicsCallbacks {
  onDoorOpen?: (station: StationDef, evaluation: StopEvaluation) => void;
  onHasshaMelody?: (station: StationDef) => void;
  onDoorsClosed?: (station: StationDef) => void;
  onRouteFinished?: () => void;
}

export class TrainPhysics {
  public distanceM = 0;
  public speedMs = 0;
  public notch: NotchValue = 0;
  public nextStationIndex = 1;
  public stationPhase: StationPhase = 'driving';
  public dwellRemainingS = 0;
  public totalScore = 0;
  public totalStars = 0;
  public completedStations = 0;
  public lastStopEval: StopEvaluation | null = null;
  public driveMode: DriveMode;

  private hasshaPlayedForStation = false;
  private train: TrainSpec;
  private route: RouteDef;
  private callbacks: PhysicsCallbacks;

  constructor(
    train: TrainSpec,
    route: RouteDef,
    callbacks: PhysicsCallbacks = {},
    startStationIndex = 0,
    driveMode: DriveMode = 'station'
  ) {
    this.train = train;
    this.route = route;
    this.callbacks = callbacks;
    this.driveMode = driveMode;
    const clampedStart = Math.max(0, Math.min(route.stations.length - 1, startStationIndex));
    this.distanceM = route.stations[clampedStart]?.distanceM ?? 0;
    this.nextStationIndex = Math.min(route.stations.length - 1, clampedStart + 1);
  }

  public get speedKmh(): number {
    return this.speedMs * 3.6;
  }

  public get speedLimitKmh(): number {
    return getSpeedLimitAt(this.route, this.distanceM);
  }

  public get nextStation(): StationDef | null {
    if (this.nextStationIndex >= this.route.stations.length) return null;
    return this.route.stations[this.nextStationIndex];
  }

  public get distanceToNextStationM(): number {
    const st = this.nextStation;
    if (!st) return 0;
    return st.distanceM - this.distanceM;
  }

  public setNotch(next: NotchValue): void {
    const clamped = Math.max(-5, Math.min(4, next)) as NotchValue;
    // Prevent accelerating while doors are open
    if (this.stationPhase === 'doors_open' && clamped > 0) {
      return;
    }
    this.notch = clamped;
  }

  public stepNotch(delta: number): void {
    if (this.notch === -5 && delta > 0) {
      this.setNotch(-4);
      return;
    }
    this.setNotch((this.notch + delta) as NotchValue);
  }

  public engageEmergencyBrake(): void {
    this.notch = -5;
  }

  public jumpToStation(stationIndex: number): void {
    const idx = Math.max(0, Math.min(this.route.stations.length - 1, stationIndex));
    const st = this.route.stations[idx];
    if (!st) return;
    this.distanceM = st.distanceM;
    this.speedMs = 0;
    this.notch = 0;
    this.stationPhase = 'driving';
    this.dwellRemainingS = 0;
    this.hasshaPlayedForStation = false;
    this.nextStationIndex = Math.min(this.route.stations.length - 1, idx + 1);
  }

  public update(dt: number): void {
    const clampedDt = Math.min(dt, 0.05);

    // Handle station dwell phase
    if (this.stationPhase === 'doors_open' || this.stationPhase === 'departing') {
      this.speedMs = 0;
      if (this.notch > 0 && this.stationPhase === 'doors_open') {
        this.notch = 0;
      }
      this.dwellRemainingS = Math.max(0, this.dwellRemainingS - clampedDt);

      // Play Hassha Melody (departure chime) 2.6 seconds before doors close
      if (
        this.stationPhase === 'doors_open' &&
        !this.hasshaPlayedForStation &&
        this.dwellRemainingS <= 2.6
      ) {
        this.hasshaPlayedForStation = true;
        this.stationPhase = 'departing';
        const st = this.route.stations[this.nextStationIndex];
        if (st) this.callbacks.onHasshaMelody?.(st);
      }

      if (this.dwellRemainingS <= 0) {
        const st = this.route.stations[this.nextStationIndex];
        if (st) this.callbacks.onDoorsClosed?.(st);
        this.nextStationIndex += 1;
        this.hasshaPlayedForStation = false;
        if (this.nextStationIndex >= this.route.stations.length) {
          this.stationPhase = 'finished';
          this.callbacks.onRouteFinished?.();
        } else {
          this.stationPhase = 'driving';
        }
      }
      return;
    }

    if (this.stationPhase === 'finished') {
      this.speedMs = Math.max(0, this.speedMs - 2.0 * clampedDt);
      return;
    }

    // Calculate longitudinal forces
    const maxSpeedMs = this.train.maxSpeedKmh / 3.6;
    let accel = 0;

    if (this.notch > 0) {
      const throttleRatio = this.notch / 4; // 0.25..1.0
      // Realistic tractive effort taper near top speed
      const speedRatio = Math.min(1, this.speedMs / maxSpeedMs);
      const powerTaper = Math.max(0.08, 1 - Math.pow(speedRatio, 2.2));
      accel = this.train.maxAccelMs2 * throttleRatio * powerTaper;
    } else if (this.notch < 0) {
      if (this.notch === -5) {
        accel = -this.train.emergencyBrakeMs2;
      } else {
        const brakeRatio = Math.abs(this.notch) / 4;
        accel = -this.train.maxBrakeMs2 * brakeRatio;
      }
    }

    // Rolling resistance + aerodynamic drag
    const rollingDrag = this.speedMs > 0.05 ? 0.018 : 0;
    const aeroDrag = this.train.dragCoeff * this.speedMs * this.speedMs;

    const netAccel = accel - rollingDrag - aeroDrag;
    this.speedMs = Math.max(0, Math.min(maxSpeedMs * 1.03, this.speedMs + netAccel * clampedDt));

    // Prevent creeping backwards or endless tiny speed when braking
    if (this.notch < 0 && this.speedMs < 0.06) {
      this.speedMs = 0;
    }

    this.distanceM += this.speedMs * clampedDt;

    // Clamp at route end buffer
    if (this.distanceM >= this.route.totalLengthM) {
      this.distanceM = this.route.totalLengthM;
      this.speedMs = 0;
    }

    // Check station stop / overshoot
    const targetStation = this.nextStation;
    if (targetStation) {
      const signedError = this.distanceM - targetStation.distanceM;
      const absError = Math.abs(signedError);

      if (this.driveMode === 'free') {
        // Free drive: advance station tracker cleanly without forcing stops or penalties
        if (signedError > 30 && this.nextStationIndex < this.route.stations.length - 1) {
          this.nextStationIndex += 1;
        }
      } else {
        // Station timetable mode: evaluate precision stop & trigger passenger boarding/Hassha melody
        if (this.speedMs < 0.08 && absError <= 25) {
          this.evaluateStationStop(targetStation, signedError);
        } else if (signedError > 30) {
          const evalResult: StopEvaluation = {
            stationId: targetStation.id,
            stationName: targetStation.name,
            stationJp: targetStation.japaneseName,
            errorMeters: signedError,
            absErrorMeters: absError,
            stars: 0,
            points: 0,
            label: 'Bahnhof überfahren',
            timestamp: Date.now(),
          };
          this.lastStopEval = evalResult;
          this.completedStations += 1;
          this.nextStationIndex += 1;
          if (this.nextStationIndex >= this.route.stations.length) {
            this.stationPhase = 'finished';
            this.callbacks.onRouteFinished?.();
          }
        }
      }
    }
  }

  private evaluateStationStop(station: StationDef, signedError: number): void {
    const absError = Math.abs(signedError);
    let stars: 0 | 1 | 2 | 3 = 0;
    let points = 0;
    let label = 'Ungenau gehalten';

    if (absError <= 1.8) {
      stars = 3;
      points = 1000;
      label = 'Perfekter Halt! (完璧)';
    } else if (absError <= 5.0) {
      stars = 2;
      points = 650;
      label = 'Sehr guter Halt (良好)';
    } else if (absError <= 12.0) {
      stars = 1;
      points = 300;
      label = 'Halt im Bereich (合格)';
    } else {
      stars = 0;
      points = 50;
      label = 'Außerhalb der Markierung';
    }

    const evaluation: StopEvaluation = {
      stationId: station.id,
      stationName: station.name,
      stationJp: station.japaneseName,
      errorMeters: signedError,
      absErrorMeters: absError,
      stars,
      points,
      label,
      timestamp: Date.now(),
    };

    this.lastStopEval = evaluation;
    this.totalScore += points;
    this.totalStars += stars;
    this.completedStations += 1;

    // Open doors and begin dwell timer
    this.stationPhase = 'doors_open';
    this.dwellRemainingS = 5.2;
    this.hasshaPlayedForStation = false;
    if (this.notch > 0) this.notch = 0;

    this.callbacks.onDoorOpen?.(station, evaluation);
  }
}
