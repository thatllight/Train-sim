import {
  Bell,
  Camera,
  CloudRain,
  Compass,
  ExternalLink,
  Lightbulb,
  LogOut,
  Music,
  RotateCcw,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ROUTES } from '../data/routes';
import { TRAINS } from '../data/trains';
import type { HudSnapshot, NotchValue, SimConfig } from '../types/sim';

interface HudOverlayProps {
  config: SimConfig;
  hud: HudSnapshot;
  onSelectNotch: (n: NotchValue) => void;
  onJumpStation: (stationIndex: number) => void;
  onToggleCamera: () => void;
  onToggleHeadlights: () => void;
  onToggleWipers: () => void;
  onToggleMute: () => void;
  onToggleLofi: () => void;
  onHorn: () => void;
  onRestart: () => void;
  onExitMenu: () => void;
}

const NOTCH_SLOTS: Array<{ value: NotchValue; label: string }> = [
  { value: 4, label: 'P4' },
  { value: 3, label: 'P3' },
  { value: 2, label: 'P2' },
  { value: 1, label: 'P1' },
  { value: 0, label: 'N' },
  { value: -1, label: 'B1' },
  { value: -2, label: 'B2' },
  { value: -3, label: 'B3' },
  { value: -4, label: 'B4' },
  { value: -5, label: 'EB' },
];

function formatDistance(meters: number): string {
  const absM = Math.abs(meters);
  const sign = meters < 0 ? '+' : '';
  if (absM >= 1000) {
    return `${sign}${(absM / 1000).toFixed(2)} km`;
  }
  return `${sign}${Math.round(absM)} m`;
}

export function HudOverlay({
  config,
  hud,
  onSelectNotch,
  onJumpStation,
  onToggleCamera,
  onToggleHeadlights,
  onToggleWipers,
  onToggleMute,
  onToggleLofi,
  onHorn,
  onRestart,
  onExitMenu,
}: HudOverlayProps) {
  const route = ROUTES[config.routeId];
  const train = TRAINS[config.trainId];
  const progressPct = Math.min(100, Math.max(0, (hud.distanceM / hud.totalLengthM) * 100));

  const streetViewUrl = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${hud.gpsLat.toFixed(6)},${hud.gpsLon.toFixed(6)}&heading=${Math.round(hud.headingDeg)}`;

  const showStopBanner =
    hud.stationPhase === 'doors_open' ||
    hud.stationPhase === 'departing' ||
    (hud.lastStopEval && Date.now() - hud.lastStopEval.timestamp < 4500);

  return (
    <div className="hud-layer">
      {/* TOP BAR */}
      <div className="hud-top">
        {/* Next Station & Distance */}
        <div className="hud-station-card">
          <div
            className="station-code-badge"
            style={{ backgroundColor: route.lineColor }}
          >
            {hud.nextStation ? hud.nextStation.code : 'END'}
          </div>
          <div className="station-info">
            <span className="station-kicker">
              {hud.nextStation ? 'Nächster Halt' : 'Endbahnhof erreicht'}
            </span>
            <div className="station-name-row">
              <span className="station-name">
                {hud.nextStation ? hud.nextStation.name : route.stations[route.stations.length - 1].name}
              </span>
              <span className="station-jp">
                {hud.nextStation ? hud.nextStation.japaneseName : route.stations[route.stations.length - 1].japaneseName}
              </span>
            </div>
          </div>
          <div
            className={`station-dist ${
              hud.nextStation && hud.distanceToNextStationM <= 180 ? 'approaching' : ''
            }`}
          >
            {hud.nextStation ? formatDistance(hud.distanceToNextStationM) : '0 m'}
          </div>
        </div>

        {/* 1:1 GPS Route Progress Strip + Live Coordinates & Street View */}
        <div className="hud-route-strip hud-interactive">
          <div className="route-strip-header">
            <span>{route.name} • {train.name}</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>
              {(hud.distanceM / 1000).toFixed(2)} / {(hud.totalLengthM / 1000).toFixed(1)} km
            </span>
          </div>
          <div className="route-strip-track">
            <div className="route-strip-line" />
            <div
              className="route-strip-fill"
              style={{ width: `${progressPct}%`, backgroundColor: route.lineColor }}
            />
            {route.stations.map((st, idx) => {
              const pct = (st.distanceM / hud.totalLengthM) * 100;
              const passed = hud.distanceM >= st.distanceM - 5;
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`route-strip-dot ${passed ? 'passed' : ''}`}
                  style={{ left: `${pct}%` }}
                  title={`Springe zu ${st.code} ${st.name} (${st.japaneseName})`}
                  onClick={() => onJumpStation(idx)}
                />
              );
            })}
            <div className="route-strip-train" style={{ left: `${progressPct}%` }} />
          </div>
          <div className="route-strip-header" style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Compass size={11} />
              {hud.gpsLat.toFixed(4)}° N, {hud.gpsLon.toFixed(4)}° E
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <select
                id="select-jump-station"
                aria-label="Zur Station springen"
                defaultValue=""
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  if (!Number.isNaN(idx)) onJumpStation(idx);
                  e.target.value = '';
                }}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 4,
                  padding: '2px 6px',
                  fontSize: '0.68rem',
                  fontFamily: 'var(--font-sans)',
                  cursor: 'pointer',
                }}
              >
                <option value="" disabled style={{ color: '#000' }}>
                  Station wählen…
                </option>
                {route.stations.map((st, idx) => (
                  <option key={st.id} value={idx} style={{ color: '#000' }}>
                    {st.code} {st.name} ({st.japaneseName})
                  </option>
                ))}
              </select>
              <a
                id="link-street-view"
                href={streetViewUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  color: '#60a5fa',
                  textDecoration: 'none',
                  fontWeight: 600,
                }}
                title="Echte Google Street View an der aktuellen 1:1 GPS-Position öffnen"
              >
                <span>Street View</span>
                <ExternalLink size={11} />
              </a>
            </div>
          </div>
        </div>

        {/* Score & Exit */}
        <div className="hud-top-right hud-interactive">
          <div className="hud-score-pill">
            <Star size={14} fill="#fbbf24" color="#fbbf24" />
            <span>{hud.totalStars}/{hud.maxPossibleStars}</span>
            <span style={{ color: 'var(--text-muted)' }}>|</span>
            <span>{hud.totalScore} Pkt</span>
          </div>
          <button
            id="btn-exit-menu"
            type="button"
            className="hud-btn"
            onClick={onExitMenu}
            title="Zurück zum Startmenü"
          >
            <LogOut size={14} />
            <span>Menü</span>
          </button>
        </div>
      </div>

      {/* CENTER STOP EVALUATION / DOOR STATUS BANNER */}
      {showStopBanner && hud.lastStopEval && (
        <div className="stop-banner">
          <div className="stop-stars">
            {[1, 2, 3].map((i) => (
              <Star
                key={i}
                size={20}
                fill={i <= hud.lastStopEval!.stars ? '#fbbf24' : 'transparent'}
                color={i <= hud.lastStopEval!.stars ? '#fbbf24' : '#4b5563'}
              />
            ))}
          </div>
          <div className="stop-label">
            {hud.lastStopEval.stationName} ({hud.lastStopEval.stationJp}) — {hud.lastStopEval.label}
          </div>
          <div className="stop-meta">
            Abweichung: {hud.lastStopEval.absErrorMeters.toFixed(1)} m &nbsp;•&nbsp; +{hud.lastStopEval.points} Punkte
          </div>
          {hud.stationPhase === 'doors_open' && (
            <div className="stop-phase-tag">
              Türen geöffnet • Fahrgastwechsel ({hud.dwellRemainingS.toFixed(1)} s)
            </div>
          )}
          {hud.stationPhase === 'departing' && (
            <div className="stop-phase-tag" style={{ color: '#fbbf24' }}>
              ♪ Hassha Melody — Türen schließen, bereit zur Abfahrt
            </div>
          )}
        </div>
      )}

      {/* BOTTOM CLUSTER */}
      <div className="hud-bottom">
        {/* Master Controller Notch Lever */}
        <div className="notch-panel hud-interactive" role="group" aria-label="Fahrstufen-Hebel">
          {NOTCH_SLOTS.map(({ value, label }) => {
            const isActive = hud.notch === value;
            let cls = 'notch-slot';
            if (isActive) {
              if (value > 0) cls += ' active-power';
              else if (value === 0) cls += ' active-neutral';
              else if (value === -5) cls += ' active-eb';
              else cls += ' active-brake';
            }
            return (
              <button
                key={value}
                type="button"
                className={cls}
                onClick={() => onSelectNotch(value)}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Minimalist Authentic Speedometer + Limit */}
        <div className="speed-cluster">
          <div className="speed-readout">
            <span className={`speed-value ${hud.isOverspeed ? 'overspeed' : ''}`}>
              {Math.round(hud.speedKmh)}
            </span>
            <span className="speed-unit">km/h</span>
          </div>
          <div
            className={`speed-limit-box ${hud.isOverspeed ? 'overspeed' : ''}`}
            title="Erlaubtes Tempolimit"
          >
            <span className="speed-limit-num">{hud.speedLimitKmh}</span>
            <span className="speed-limit-lbl">Limit</span>
          </div>
        </div>

        {/* Action Buttons & Keyboard Hints */}
        <div className="controls-cluster hud-interactive">
          <div className="controls-row">
            <button
              id="btn-toggle-camera"
              type="button"
              className={`hud-btn ${hud.cameraMode === 'chase' ? 'active' : ''}`}
              onClick={onToggleCamera}
            >
              <Camera size={14} />
              <span>{hud.cameraMode === 'cockpit' ? 'Cockpit (C)' : 'Außen (C)'}</span>
            </button>
            <button
              id="btn-toggle-lights"
              type="button"
              className={`hud-btn ${hud.headlightsOn ? 'active' : ''}`}
              onClick={onToggleHeadlights}
            >
              <Lightbulb size={14} />
              <span>Licht (L)</span>
            </button>
            <button
              id="btn-toggle-wipers"
              type="button"
              className={`hud-btn ${hud.wipersOn ? 'active' : ''}`}
              onClick={onToggleWipers}
            >
              <CloudRain size={14} />
              <span>Wischer (V)</span>
            </button>
            <button id="btn-horn" type="button" className="hud-btn" onClick={onHorn}>
              <Bell size={14} />
              <span>Horn (H)</span>
            </button>
            <button
              id="btn-lofi"
              type="button"
              className={`hud-btn ${hud.lofiEnabled && !hud.soundMuted ? 'active' : ''}`}
              onClick={onToggleLofi}
              title="Lo-Fi Musik an/aus (M)"
            >
              <Music size={14} />
              <span>Lo-Fi (M)</span>
            </button>
            <button id="btn-mute" type="button" className="hud-btn" onClick={onToggleMute}>
              {hud.soundMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
            </button>
          </div>
          <div className="key-hints">
            W/S · Hebel &nbsp;|&nbsp; Space · EB &nbsp;|&nbsp; {hud.cameraMode === 'chase' ? 'Maus · Schwenken (Doppelklick Reset)' : 'C · Außenansicht'} &nbsp;|&nbsp; {hud.fps} FPS
          </div>
        </div>
      </div>

      {/* ROUTE COMPLETE MODAL */}
      {hud.stationPhase === 'finished' && (
        <div className="finish-overlay">
          <div className="finish-card">
            <span className="brand-jp">終点到着 • ENDSTATION</span>
            <h2 className="finish-title">{route.name} abgeschlossen</h2>
            <div className="finish-stats">
              <div className="finish-stat-box">
                <span className="finish-stat-val">{hud.totalScore}</span>
                <span className="finish-stat-lbl">Gesamtpunkte</span>
              </div>
              <div className="finish-stat-box">
                <span className="finish-stat-val">
                  {hud.totalStars} / {hud.maxPossibleStars} ★
                </span>
                <span className="finish-stat-lbl">Halte-Bewertung</span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '10px', marginTop: '6px' }}>
              <button type="button" className="hud-btn" onClick={onRestart}>
                <RotateCcw size={15} />
                <span>Erneut fahren</span>
              </button>
              <button type="button" className="start-cta" style={{ padding: '10px 20px', fontSize: '0.9rem' }} onClick={onExitMenu}>
                <span>Strecke wechseln</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
