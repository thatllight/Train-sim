import { useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { StartScreen } from './components/StartScreen';
import { ROUTES } from './data/routes';
import { SimEngine } from './engine/SimEngine';
import type { HudSnapshot, NotchValue, SimConfig } from './types/sim';

function createInitialHud(config: SimConfig): HudSnapshot {
  const route = ROUTES[config.routeId];
  const startSt = route.stations[0];
  return {
    speedKmh: 0,
    speedLimitKmh: route.defaultLimitKmh,
    isOverspeed: false,
    notch: 0,
    distanceM: 0,
    totalLengthM: route.totalLengthM,
    gpsLat: startSt?.lat ?? 35.6812,
    gpsLon: startSt?.lon ?? 139.7671,
    headingDeg: 0,
    nextStation: route.stations[1] ?? null,
    distanceToNextStationM: route.stations[1]?.distanceM ?? 0,
    cameraMode: 'cockpit',
    headlightsOn: route.environment === 'subway' || config.timeOfDay !== 'day',
    wipersOn: false,
    soundMuted: false,
    stationPhase: 'driving',
    dwellRemainingS: 0,
    totalScore: 0,
    totalStars: 0,
    maxPossibleStars: Math.max(1, route.stations.length - 1) * 3,
    completedStations: 0,
    lastStopEval: null,
    fps: 60,
  };
}

export default function App() {
  const [config, setConfig] = useState<SimConfig>({
    trainId: 'shinkansen',
    routeId: 'tokaido',
    timeOfDay: 'day',
  });
  const [isDriving, setIsDriving] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const [hud, setHud] = useState<HudSnapshot>(() => createInitialHud(config));

  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SimEngine | null>(null);

  useEffect(() => {
    if (!isDriving || !mountRef.current) return;

    setHud(createInitialHud(config));
    const engine = new SimEngine(mountRef.current, config, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [isDriving, runKey, config]);

  if (!isDriving) {
    return (
      <StartScreen
        config={config}
        onChange={setConfig}
        onStart={() => {
          setRunKey((k) => k + 1);
          setIsDriving(true);
        }}
      />
    );
  }

  return (
    <div className="sim-root">
      <div ref={mountRef} className="sim-canvas-mount" />
      <HudOverlay
        config={config}
        hud={hud}
        onSelectNotch={(n: NotchValue) => engineRef.current?.setNotch(n)}
        onJumpStation={(idx: number) => engineRef.current?.jumpToStation(idx)}
        onToggleCamera={() => engineRef.current?.toggleCamera()}
        onToggleHeadlights={() => engineRef.current?.toggleHeadlights()}
        onToggleWipers={() => engineRef.current?.toggleWipers()}
        onToggleMute={() => engineRef.current?.toggleMute()}
        onHorn={() => engineRef.current?.soundHorn()}
        onRestart={() => setRunKey((k) => k + 1)}
        onExitMenu={() => setIsDriving(false)}
      />
    </div>
  );
}
