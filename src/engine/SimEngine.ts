import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { ROUTES } from '../data/routes';
import { TRAINS } from '../data/trains';
import { TrainPhysics } from '../sim/physics';
import { getTrackPoint } from '../sim/trackMath';
import type { CameraMode, HudSnapshot, NotchValue, SimConfig } from '../types/sim';
import { createEnvironment, type EnvironmentRig } from './EnvironmentSky';
import { buildCockpitInterior, buildTrainConsist, type CockpitRig, type TrainRig } from './TrainModels';
import { WorldStreamer } from './WorldStreamer';

export class SimEngine {
  private container: HTMLElement;
  private config: SimConfig;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private physics: TrainPhysics;
  private sound: SoundEngine;
  private trainRig: TrainRig;
  private cockpitRig: CockpitRig;
  private worldStreamer: WorldStreamer;
  private envRig: EnvironmentRig;

  private cameraMode: CameraMode = 'cockpit';
  private headlightsOn = true;
  private wipersOn = false;

  // Chase camera spherical orbit offsets (controlled via mouse drag + scroll)
  private chaseYaw = 0.42;
  private chasePitch = 0.24;
  private chaseDistance = 26;
  private isDragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private rafId: number | null = null;
  private lastFrameTime = performance.now();
  private lastHudEmitTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private disposed = false;

  constructor(
    container: HTMLElement,
    config: SimConfig,
    onHudUpdate: (snapshot: HudSnapshot) => void
  ) {
    this.container = container;
    this.config = config;
    this.onHudUpdate = onHudUpdate;

    const trainSpec = TRAINS[config.trainId];
    const routeDef = ROUTES[config.routeId];

    // 1) WebGL Renderer tuned for crisp 60 FPS
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = config.timeOfDay === 'night' ? 1.15 : 1.05;
    container.appendChild(this.renderer.domElement);

    // 2) Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.15,
      3600
    );
    this.scene.add(this.camera);

    // 3) Audio & Physics
    this.sound = new SoundEngine(config.trainId, config.routeId);
    this.physics = new TrainPhysics(trainSpec, routeDef, {
      onDoorOpen: () => {
        this.sound.playDoorChime();
      },
      onHasshaMelody: () => {
        this.sound.playHasshaMelody();
      },
    });

    // 4) Environment, World Streamer, Train Consist & 3D Cockpit
    this.envRig = createEnvironment(this.scene, routeDef, config.timeOfDay);
    this.worldStreamer = new WorldStreamer(this.scene, routeDef, config.timeOfDay);
    this.trainRig = buildTrainConsist(
      trainSpec,
      config.timeOfDay,
      routeDef.environment === 'subway'
    );
    for (const car of this.trainRig.cars) {
      this.scene.add(car);
    }

    this.cockpitRig = buildCockpitInterior(trainSpec);
    this.camera.add(this.cockpitRig.group);

    this.headlightsOn = routeDef.environment === 'subway' || config.timeOfDay !== 'day';
    this.trainRig.setHeadlights(this.headlightsOn);

    // Initial placement
    this.updateTrainTransform();
    this.updateCamera(0);
    this.bindEvents();
    this.emitHudSnapshot();
    this.startLoop();
  }

  public setNotch(notch: NotchValue): void {
    this.sound.init();
    this.physics.setNotch(notch);
    this.emitHudSnapshot();
  }

  public stepNotch(delta: number): void {
    this.sound.init();
    this.physics.stepNotch(delta);
    this.emitHudSnapshot();
  }

  public engageEmergencyBrake(): void {
    this.sound.init();
    this.physics.engageEmergencyBrake();
    this.emitHudSnapshot();
  }

  public toggleCamera(): void {
    this.cameraMode = this.cameraMode === 'cockpit' ? 'chase' : 'cockpit';
    this.cockpitRig.group.visible = this.cameraMode === 'cockpit';
    this.emitHudSnapshot();
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
    this.trainRig.setHeadlights(this.headlightsOn);
    this.emitHudSnapshot();
  }

  public toggleWipers(): void {
    this.wipersOn = !this.wipersOn;
    this.emitHudSnapshot();
  }

  public toggleMute(): void {
    this.sound.init();
    this.sound.setMuted(!this.sound.isMuted());
    this.emitHudSnapshot();
  }

  public soundHorn(): void {
    this.sound.playHorn();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat && (e.code === 'KeyC' || e.code === 'KeyL' || e.code === 'KeyH' || e.code === 'KeyV')) {
      return;
    }

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        e.preventDefault();
        this.stepNotch(1);
        break;
      case 'KeyS':
      case 'ArrowDown':
        e.preventDefault();
        this.stepNotch(-1);
        break;
      case 'Space':
        e.preventDefault();
        this.engageEmergencyBrake();
        break;
      case 'KeyH':
        this.soundHorn();
        break;
      case 'KeyC':
        this.toggleCamera();
        break;
      case 'KeyL':
        this.toggleHeadlights();
        break;
      case 'KeyV':
        this.toggleWipers();
        break;
    }
  };

  private handlePointerDown = (e: PointerEvent) => {
    this.sound.init();
    if (this.cameraMode !== 'chase') return;
    this.isDragging = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent) => {
    if (!this.isDragging || this.cameraMode !== 'chase') return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    this.chaseYaw -= dx * 0.0065;
    this.chasePitch = Math.max(0.05, Math.min(1.15, this.chasePitch + dy * 0.0055));
  };

  private handlePointerUp = () => {
    this.isDragging = false;
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.cameraMode !== 'chase') return;
    this.chaseDistance = Math.max(12, Math.min(68, this.chaseDistance + e.deltaY * 0.025));
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('resize', this.handleResize);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.handleResize);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
  }

  private updateTrainTransform(): void {
    const trainSpec = TRAINS[this.config.trainId];
    const routeDef = ROUTES[this.config.routeId];
    const spacing = trainSpec.carLength + 0.35;

    for (let i = 0; i < this.trainRig.cars.length; i++) {
      // Lead car nose aligns with physics.distanceM, so car center is slightly behind
      const carCenterS = this.physics.distanceM - trainSpec.carLength * 0.5 - i * spacing;
      const pt = getTrackPoint(routeDef, carCenterS);
      const car = this.trainRig.cars[i];
      car.position.set(pt.x, pt.y, pt.z);
      car.rotation.set(0, -pt.heading, 0);
    }
  }

  private updateCamera(timeS: number): void {
    const trainSpec = TRAINS[this.config.trainId];
    const routeDef = ROUTES[this.config.routeId];

    // Subtle speed-dependent cab vibration for authentic rail immersion
    const vibAmp = Math.min(0.018, (this.physics.speedKmh / 300) * 0.018);
    const vibY = Math.sin(timeS * 28) * vibAmp;
    const vibX = Math.cos(timeS * 19) * vibAmp * 0.6;

    if (this.cameraMode === 'cockpit') {
      const cabS = this.physics.distanceM - 0.55;
      const lookS = this.physics.distanceM + 42;
      const cabPt = getTrackPoint(routeDef, cabS);
      const lookPt = getTrackPoint(routeDef, lookS);

      this.camera.position.set(cabPt.x + vibX, cabPt.y + 2.45 + vibY, cabPt.z);
      this.camera.lookAt(lookPt.x, lookPt.y + 2.2, lookPt.z);

      this.cockpitRig.group.visible = true;
      this.cockpitRig.update(
        this.physics.notch,
        this.physics.speedKmh / trainSpec.maxSpeedKmh,
        this.wipersOn,
        timeS
      );
    } else {
      // Free-orbiting Chase Camera centered on lead/second car
      const anchorS = this.physics.distanceM - trainSpec.carLength * 0.9;
      const anchorPt = getTrackPoint(routeDef, anchorS);
      const target = new THREE.Vector3(anchorPt.x, anchorPt.y + 2.4, anchorPt.z);

      const totalYaw = -anchorPt.heading + this.chaseYaw;
      const horizDist = Math.cos(this.chasePitch) * this.chaseDistance;
      const camX = target.x + Math.sin(totalYaw) * horizDist;
      const camY = target.y + Math.sin(this.chasePitch) * this.chaseDistance;
      const camZ = target.z + Math.cos(totalYaw) * horizDist;

      this.camera.position.set(camX, Math.max(anchorPt.y + 1.1, camY), camZ);
      this.camera.lookAt(target);
      this.cockpitRig.group.visible = false;
    }

    // Update sky dome & Mt. Fuji parallax
    const routeProgress = Math.min(1, Math.max(0, this.physics.distanceM / routeDef.totalLengthM));
    this.envRig.update(this.camera.position, routeProgress);
  }

  private emitHudSnapshot(): void {
    const routeDef = ROUTES[this.config.routeId];
    const limit = this.physics.speedLimitKmh;
    const speedKmh = this.physics.speedKmh;

    this.onHudUpdate({
      speedKmh,
      speedLimitKmh: limit,
      isOverspeed: speedKmh > limit + 3,
      notch: this.physics.notch,
      distanceM: this.physics.distanceM,
      totalLengthM: routeDef.totalLengthM,
      nextStation: this.physics.nextStation,
      distanceToNextStationM: this.physics.distanceToNextStationM,
      cameraMode: this.cameraMode,
      headlightsOn: this.headlightsOn,
      wipersOn: this.wipersOn,
      soundMuted: this.sound.isMuted(),
      stationPhase: this.physics.stationPhase,
      dwellRemainingS: this.physics.dwellRemainingS,
      totalScore: this.physics.totalScore,
      totalStars: this.physics.totalStars,
      maxPossibleStars: Math.max(1, routeDef.stations.length - 1) * 3,
      completedStations: this.physics.completedStations,
      lastStopEval: this.physics.lastStopEval,
      fps: this.currentFps,
    });
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
      this.lastFrameTime = now;

      // Track FPS
      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      // Step simulation
      this.physics.update(dt);
      this.worldStreamer.update(this.physics.distanceM);
      this.updateTrainTransform();
      this.updateCamera(now * 0.001);
      this.sound.update(this.physics.speedMs, this.physics.notch, dt);

      // Render WebGL
      this.renderer.render(this.scene, this.camera);

      // Emit React HUD snapshot at ~20 Hz to keep React overhead negligible
      if (now - this.lastHudEmitTime >= 50) {
        this.lastHudEmitTime = now;
        this.emitHudSnapshot();
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unbindEvents();
    this.worldStreamer.dispose();
    this.envRig.dispose();
    this.sound.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
