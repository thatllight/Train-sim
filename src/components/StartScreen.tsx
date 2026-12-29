import type { ChangeEvent } from 'react';
import {
  Compass,
  MapPin,
  Moon,
  Play,
  Sun,
  Sunset,
  TrainFront,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { ROUTE_LIST, ROUTES } from '../data/routes';
import { TRAIN_LIST } from '../data/trains';
import type { DriveMode, RouteId, SimConfig, TimeOfDay, TrainId } from '../types/sim';
import { JapanRouteMap } from './JapanRouteMap';

interface StartScreenProps {
  config: SimConfig;
  onChange: (next: SimConfig) => void;
  onStart: () => void;
}

const TIME_OPTIONS: Array<{ id: TimeOfDay; label: string; icon: typeof Sun }> = [
  { id: 'day', label: 'Tag', icon: Sun },
  { id: 'sunset', label: 'Sonnenuntergang', icon: Sunset },
  { id: 'night', label: 'Nacht', icon: Moon },
];

export function StartScreen({ config, onChange, onStart }: StartScreenProps) {
  const activeRoute = ROUTES[config.routeId];

  const handleSelectRoute = (routeId: RouteId) => {
    const route = ROUTES[routeId];
    onChange({
      ...config,
      routeId,
      trainId: route.recommendedTrain,
      startStationIndex: 0,
    });
  };

  const handleSelectTrain = (trainId: TrainId) => {
    onChange({
      ...config,
      trainId,
    });
  };

  const handleDriveMode = (driveMode: DriveMode) => {
    onChange({ ...config, driveMode });
  };

  const handleModelUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (config.customModelUrl) {
      URL.revokeObjectURL(config.customModelUrl);
    }
    const url = URL.createObjectURL(file);
    onChange({
      ...config,
      customModelUrl: url,
      customModelName: file.name,
    });
  };

  const clearCustomModel = () => {
    if (config.customModelUrl) {
      URL.revokeObjectURL(config.customModelUrl);
    }
    onChange({
      ...config,
      customModelUrl: null,
      customModelName: null,
    });
  };

  return (
    <main className="start-screen">
      <div className="start-container start-container-wide">
        <header className="start-header">
          <div className="brand-block">
            <span className="brand-jp">日本鉄道シミュレーター • ALL JAPAN RAIL NETWORK</span>
            <h1 className="brand-title">NIHON RAIL 3D</h1>
            <p className="brand-sub">
              Alle großen Zugstrecken Japans von Hokkaido bis Kyushu • Interaktive Karte, echte Züge &amp; Fahrgäste
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {config.customModelName ? (
              <span className="time-pill active" style={{ padding: '6px 12px', fontSize: '0.76rem' }}>
                <span>3D: {config.customModelName}</span>
                <button
                  type="button"
                  onClick={clearCustomModel}
                  aria-label="Eigenes 3D-Modell entfernen"
                  style={{ display: 'inline-flex', marginLeft: 4 }}
                >
                  <X size={13} />
                </button>
              </span>
            ) : (
              <label className="time-pill" style={{ padding: '6px 12px', fontSize: '0.76rem', cursor: 'pointer' }}>
                <Upload size={13} />
                <span>Eigenes .glb/.gltf laden</span>
                <input
                  type="file"
                  accept=".glb,.gltf"
                  onChange={handleModelUpload}
                  style={{ display: 'none' }}
                />
              </label>
            )}
          </div>
        </header>

        {/* Main 2-column layout: Interactive Japan Map (left) + Route/Station/Train Controls (right) */}
        <div className="start-map-layout">
          <JapanRouteMap
            selectedRouteId={config.routeId}
            selectedStationIndex={config.startStationIndex}
            onSelectRoute={handleSelectRoute}
            onSelectStation={(idx) => onChange({ ...config, startStationIndex: idx })}
          />

          <div className="start-controls-col">
            {/* 1. Route list pills */}
            <section className="section-block" aria-label="Streckenauswahl">
              <div className="section-label">
                <MapPin size={15} />
                <span>1. Strecke in Japan wählen ({ROUTE_LIST.length} Linien)</span>
              </div>
              <div className="route-chip-grid">
                {ROUTE_LIST.map((route) => {
                  const active = config.routeId === route.id;
                  return (
                    <button
                      key={route.id}
                      id={`select-route-${route.id}`}
                      type="button"
                      className={`route-chip ${active ? 'active' : ''}`}
                      onClick={() => handleSelectRoute(route.id)}
                    >
                      <span className="route-chip-dot" style={{ backgroundColor: route.lineColor }} />
                      <div className="route-chip-text">
                        <span className="route-chip-name">{route.name}</span>
                        <span className="route-chip-sub">
                          {route.region} • {route.stations.length} Stat. • {(route.totalLengthM / 1000).toFixed(0)} km
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Start Station + Drive Mode (Stationsfahrt vs Freie Fahrt) */}
            <section className="section-block" aria-label="Start-Station und Fahrmodus">
              <div className="dual-row">
                <div className="sub-field">
                  <div className="section-label">
                    <Compass size={14} />
                    <span>2. Start-Station</span>
                  </div>
                  <select
                    id="select-start-station"
                    className="station-select"
                    value={config.startStationIndex}
                    onChange={(e) =>
                      onChange({ ...config, startStationIndex: Number(e.target.value) })
                    }
                  >
                    {activeRoute.stations.map((st, idx) => (
                      <option key={st.id} value={idx}>
                        {st.code} — {st.name} ({st.japaneseName})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sub-field">
                  <div className="section-label">
                    <Users size={14} />
                    <span>3. Fahrmodus</span>
                  </div>
                  <div className="mode-toggle-group">
                    <button
                      id="mode-station"
                      type="button"
                      className={`time-pill ${config.driveMode === 'station' ? 'active' : ''}`}
                      onClick={() => handleDriveMode('station')}
                    >
                      Stationsfahrt (mit Fahrgästen)
                    </button>
                    <button
                      id="mode-free"
                      type="button"
                      className={`time-pill ${config.driveMode === 'free' ? 'active' : ''}`}
                      onClick={() => handleDriveMode('free')}
                    >
                      Freie Fahrt
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Train Selection */}
            <section className="section-block" aria-label="Zugauswahl">
              <div className="section-label">
                <TrainFront size={15} />
                <span>4. Zug wählen ({TRAIN_LIST.length} japanische Züge)</span>
              </div>
              <div className="train-chip-grid">
                {TRAIN_LIST.map((train) => {
                  const active = config.trainId === train.id;
                  return (
                    <button
                      key={train.id}
                      id={`select-train-${train.id}`}
                      type="button"
                      className={`route-chip ${active ? 'active' : ''}`}
                      onClick={() => handleSelectTrain(train.id)}
                    >
                      <span
                        className="route-chip-dot"
                        style={{ backgroundColor: train.accentColor }}
                      />
                      <div className="route-chip-text">
                        <span className="route-chip-name">{train.name}</span>
                        <span className="route-chip-sub">
                          {train.maxSpeedKmh} km/h • {train.subtitle}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Footer: Time of Day + Start CTA */}
        <footer className="start-footer">
          <div className="time-selector" role="group" aria-label="Tageszeit">
            {TIME_OPTIONS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                id={`select-time-${id}`}
                type="button"
                className={`time-pill ${config.timeOfDay === id ? 'active' : ''}`}
                onClick={() => onChange({ ...config, timeOfDay: id })}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            id="btn-start-drive"
            type="button"
            className="start-cta"
            onClick={onStart}
          >
            <Play size={18} fill="currentColor" />
            <span>
              {config.driveMode === 'station' ? 'Stationsfahrt starten' : 'Freie Fahrt starten'}
            </span>
          </button>
        </footer>
      </div>
    </main>
  );
}
