import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import { ROUTES } from '../data/routes';
import { TRAINS } from '../data/trains';
import { TrainPhysics } from '../sim/physics';
import { getTrackPoint } from '../sim/trackMath';
import type { CameraMode, HudSnapshot, NotchValue, SimConfig } from '../types/sim';
import { loadCustomTrainModel } from './CustomModelLoader';
import { createEnvironment, type EnvironmentRig } from './EnvironmentSky';
import { JapanMapTiles } from './JapanMapTiles';
import { PostPipeline } from './PostPipeline';
import { buildCockpitInterior, buildTrainConsist, type CockpitRig, type TrainRig } from './TrainModels';
import { WorldStreamer } from './WorldStreamer';

export class SimEngine {
  private container: HTMLElement;
  private config: SimConfig;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private postPipeline: PostPipeline;

  private physics: TrainPhysics;
  private sound: SoundEngine;
  private trainRig: TrainRig;
  private cockpitRig: CockpitRig;
  private worldStreamer: WorldStreamer;
  private mapTiles: JapanMapTiles;
  private envRig: EnvironmentRig;

  private cameraMode: CameraMode = 'cockpit';
  private headlightsOn = true;
  private wipersOn = false;

  // Fixed Chase Camera spherical orbit offsets (heroic 3/4 view framing nose + consist + Mt. Fuji)
  private readonly defaultChaseYaw = 0.46;
  private readonly defaultChasePitch = 0.16;
  private readonly defaultChaseDistance = 24;

  private chaseYaw = 0.46;
  private chasePitch = 0.16;
  private chaseDistance = 24;
  private smoothedCamPos = new THREE.Vector3();
  private smoothedLookAt = new THREE.Vector3();
  private chaseInitialized = false;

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
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    // 5 & 12: WebGLRenderer with PCFSoftShadowMap and ACESFilmicToneMapping (applied in OutputPass)
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = config.timeOfDay === 'night' ? 1.12 : 1.02;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, width / height, 0.15, 3600);
    this.scene.add(this.camera);

    // Audio & Physics (supports Start Station & Station vs. Free Drive Mode)
    this.sound = new SoundEngine(config.trainId, config.routeId);
    this.physics = new TrainPhysics(
      trainSpec,
      routeDef,
      {
        onDoorOpen: () => {
          this.sound.playDoorChime();
        },
        onHasshaMelody: () => {
          this.sound.playHasshaMelody();
        },
      },
      config.startStationIndex,
      config.driveMode
    );

    // Environment (14° warm sun + 4K texel-snapped shadows + PMREM IBL + 1:1 GPS Mt. Fuji)
    this.envRig = createEnvironment(this.scene, this.renderer, routeDef, config.timeOfDay);
    this.mapTiles = new JapanMapTiles(this.scene, routeDef, config.timeOfDay);
    this.worldStreamer = new WorldStreamer(
      this.scene,
      routeDef,
      config.timeOfDay,
      config.driveMode
    );
    this.trainRig = buildTrainConsist(
      trainSpec,
      config.timeOfDay,
      routeDef.environment === 'subway'
    );
    for (const car of this.trainRig.cars) {
      this.scene.add(car);
    }

    // Optional custom free .glb/.gltf train model uploaded from Start Screen (e.g. TurboSquid Free)
    if (config.customModelUrl) {
      void loadCustomTrainModel(config.customModelUrl, trainSpec).then((loadedCar) => {
        if (!loadedCar || this.disposed) return;
        for (let i = 0; i < this.trainRig.cars.length; i++) {
          const car = this.trainRig.cars[i];
          const keep = car.children.filter(
            (ch) => ch === this.trainRig.headlightBeam || ch === this.trainRig.headlightTarget
          );
          car.clear();
          for (const k of keep) car.add(k);
          car.add(i === 0 ? loadedCar : loadedCar.clone());
        }
      });
    }

    this.cockpitRig = buildCockpitInterior(trainSpec);
    this.camera.add(this.cockpitRig.group);

    this.trainRig.setLeadExteriorVisible(false);
    this.cockpitRig.group.visible = true;

    this.headlightsOn = routeDef.environment === 'subway' || config.timeOfDay !== 'day';
    this.trainRig.setHeadlights(this.headlightsOn);

    // 4, 9, 10, 11, 12: Full HDR Post-Processing Pipeline
    this.postPipeline = new PostPipeline(this.renderer, this.scene, this.camera, width, height);

    const startPt = getTrackPoint(routeDef, this.physics.distanceM);
    this.mapTiles.update(startPt.x, startPt.z);
    this.updateTrainTransform();
    this.updateCamera(0, 0.016);
    this.bindEvents();
    this.emitHudSnapshot();
    this.startLoop();
  }

  public jumpToStation(stationIndex: number): void {
    this.sound.init();
    this.physics.jumpToStation(stationIndex);
    this.chaseInitialized = false;
    this.worldStreamer.update(this.physics.distanceM);
    const routeDef = ROUTES[this.config.routeId];
    const pt = getTrackPoint(routeDef, this.physics.distanceM);
    this.mapTiles.update(pt.x, pt.z);
    this.updateTrainTransform();
    this.emitHudSnapshot();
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
    const isCockpit = this.cameraMode === 'cockpit';
    this.cockpitRig.group.visible = isCockpit;
    this.trainRig.setLeadExteriorVisible(!isCockpit);
    if (!isCockpit) {
      // Snap cleanly on switch into chase camera without jarring whip
      this.chaseInitialized = false;
    }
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

  public toggleLofi(): void {
    this.sound.init();
    this.sound.setLofiEnabled(!this.sound.isLofiEnabled());
    this.emitHudSnapshot();
  }

  public soundHorn(): void {
    this.sound.playHorn();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (
      e.repeat &&
      (e.code === 'KeyC' || e.code === 'KeyL' || e.code === 'KeyH' || e.code === 'KeyV' || e.code === 'KeyM')
    ) {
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
      case 'KeyM':
        this.toggleLofi();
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

    this.chaseYaw -= dx * 0.006;
    this.chasePitch = Math.max(0.06, Math.min(0.85, this.chasePitch + dy * 0.005));
  };

  private handlePointerUp = () => {
    this.isDragging = false;
  };

  private handleDoubleClick = () => {
    if (this.cameraMode !== 'chase') return;
    this.chaseYaw = this.defaultChaseYaw;
    this.chasePitch = this.defaultChasePitch;
    this.chaseDistance = this.defaultChaseDistance;
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.cameraMode !== 'chase') return;
    this.chaseDistance = Math.max(10, Math.min(58, this.chaseDistance + e.deltaY * 0.025));
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postPipeline.resize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('resize', this.handleResize);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('dblclick', this.handleDoubleClick);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: true });
  }

  private unbindEvents(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('resize', this.handleResize);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('dblclick', this.handleDoubleClick);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('wheel', this.handleWheel);
  }

  private updateTrainTransform(): void {
    const trainSpec = TRAINS[this.config.trainId];
    const routeDef = ROUTES[this.config.routeId];
    const spacing = trainSpec.carLength + 0.35;

    for (let i = 0; i < this.trainRig.cars.length; i++) {
      const carCenterS = this.physics.distanceM - trainSpec.carLength * 0.5 - i * spacing;
      const pt = getTrackPoint(routeDef, carCenterS);
      const car = this.trainRig.cars[i];
      car.position.set(pt.x, pt.y, pt.z);
      car.rotation.set(0, -pt.heading, 0);
    }
  }

  private updateCamera(timeS: number, dt: number): void {
    const trainSpec = TRAINS[this.config.trainId];
    const routeDef = ROUTES[this.config.routeId];
    const isSubway = routeDef.environment === 'subway';

    // Subtle speed-dependent cab vibration
    const vibAmp = Math.min(0.015, (this.physics.speedKmh / 300) * 0.015);
    const vibY = Math.sin(timeS * 28) * vibAmp;
    const vibX = Math.cos(timeS * 19) * vibAmp * 0.55;

    if (this.cameraMode === 'cockpit') {
      // FIXED COCKPIT PERSPECTIVE:
      // Positioned cleanly at the front cab eye-level with unobstructed forward view of rails, stop line & Mt. Fuji
      const cabS = this.physics.distanceM - 0.15;
      const lookS = this.physics.distanceM + 55;
      const cabPt = getTrackPoint(routeDef, cabS);
      const lookPt = getTrackPoint(routeDef, lookS);

      this.camera.position.set(cabPt.x + vibX, cabPt.y + 2.55 + vibY, cabPt.z);
      this.camera.lookAt(lookPt.x, lookPt.y + 2.15, lookPt.z);

      this.cockpitRig.group.visible = true;
      this.cockpitRig.update(
        this.physics.notch,
        this.physics.speedKmh / trainSpec.maxSpeedKmh,
        this.wipersOn,
        timeS
      );
    } else {
      // FIXED CHASE PERSPECTIVE:
      // Anchors on the sculpted lead car so the nose, spinning wheels, clearcoat, and horizon are heroically framed.
      // Automatically stays inside tunnel bounds on the Ginza Line and avoids station canopy clipping!
      const anchorS = this.physics.distanceM - trainSpec.carLength * 0.55;
      const anchorPt = getTrackPoint(routeDef, anchorS);
      const desiredTarget = new THREE.Vector3(anchorPt.x, anchorPt.y + 2.15, anchorPt.z);

      // Constrain distance & pitch inside underground subway tunnels so camera never clips through tunnel walls/ceiling
      const effectiveDist = isSubway ? Math.min(this.chaseDistance, 11.5) : this.chaseDistance;
      const effectivePitch = isSubway ? Math.min(this.chasePitch, 0.13) : this.chasePitch;
      const effectiveYaw = isSubway
        ? THREE.MathUtils.clamp(this.chaseYaw, -0.22, 0.22)
        : this.chaseYaw;

      const totalYaw = -anchorPt.heading + effectiveYaw;
      const horizDist = Math.cos(effectivePitch) * effectiveDist;
      const camX = desiredTarget.x + Math.sin(totalYaw) * horizDist;
      const camY = desiredTarget.y + Math.sin(effectivePitch) * effectiveDist + (isSubway ? 0.45 : 1.2);
      const camZ = desiredTarget.z + Math.cos(totalYaw) * horizDist;

      // Clamp height cleanly above viaduct/below subway ceiling
      const clampedY = isSubway
        ? Math.min(anchorPt.y + 4.05, Math.max(anchorPt.y + 1.4, camY))
        : Math.max(anchorPt.y + 1.5, camY);

      const desiredPos = new THREE.Vector3(camX, clampedY, camZ);

      if (!this.chaseInitialized) {
        this.smoothedCamPos.copy(desiredPos);
        this.smoothedLookAt.copy(desiredTarget);
        this.chaseInitialized = true;
      } else {
        const damp = 1 - Math.exp(-10 * dt);
        this.smoothedCamPos.lerp(desiredPos, damp);
        this.smoothedLookAt.lerp(desiredTarget, damp);
      }

      this.camera.position.copy(this.smoothedCamPos);
      this.camera.lookAt(this.smoothedLookAt);
      this.cockpitRig.group.visible = false;
    }

    const routeProgress = Math.min(1, Math.max(0, this.physics.distanceM / routeDef.totalLengthM));
    const curPt = getTrackPoint(routeDef, this.physics.distanceM);
    const forwardDir = new THREE.Vector3(curPt.dx, 0, curPt.dz).normalize();
    this.envRig.update(this.camera.position, forwardDir, routeProgress);
  }

  private emitHudSnapshot(): void {
    const routeDef = ROUTES[this.config.routeId];
    const limit = this.physics.speedLimitKmh;
    const speedKmh = this.physics.speedKmh;
    const pt = getTrackPoint(routeDef, this.physics.distanceM);
    const headingDeg = ((THREE.MathUtils.radToDeg(pt.heading) % 360) + 360) % 360;

    this.onHudUpdate({
      speedKmh,
      speedLimitKmh: limit,
      isOverspeed: speedKmh > limit + 3,
      notch: this.physics.notch,
      distanceM: this.physics.distanceM,
      totalLengthM: routeDef.totalLengthM,
      gpsLat: pt.lat,
      gpsLon: pt.lon,
      headingDeg,
      driveMode: this.config.driveMode,
      nextStation: this.physics.nextStation,
      distanceToNextStationM: this.physics.distanceToNextStationM,
      cameraMode: this.cameraMode,
      headlightsOn: this.headlightsOn,
      wipersOn: this.wipersOn,
      soundMuted: this.sound.isMuted(),
      lofiEnabled: this.sound.isLofiEnabled(),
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

      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (this.fpsAccum >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      const routeDef = ROUTES[this.config.routeId];

      // Step simulation
      this.physics.update(dt);
      const curPt = getTrackPoint(routeDef, this.physics.distanceM);
      this.mapTiles.update(curPt.x, curPt.z);
      this.worldStreamer.update(this.physics.distanceM);
      this.worldStreamer.updateStationAnimations(
        this.physics.stationPhase,
        this.physics.dwellRemainingS,
        this.physics.nextStation?.id ?? null,
        now * 0.001
      );
      this.updateTrainTransform();
      this.trainRig.updateDynamic(this.physics.speedMs, dt, this.physics.notch, now * 0.001);
      this.updateCamera(now * 0.001, dt);
      this.sound.update(this.physics.speedMs, this.physics.notch, dt);

      // Render through HDR PostPipeline (SSAO -> Volumetric Fog -> Motion Blur -> Bloom -> ACES)
      this.postPipeline.render({
        camera: this.camera,
        sunDirection: this.envRig.sunDirection,
        fogColor: this.envRig.fogColor,
        sunTintColor: this.envRig.sunTintColor,
        speedKmh: this.physics.speedKmh,
        isCockpit: this.cameraMode === 'cockpit',
        isSubway: routeDef.environment === 'subway',
      });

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
    this.postPipeline.dispose();
    this.mapTiles.dispose();
    this.worldStreamer.dispose();
    this.envRig.dispose();
    this.sound.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
