import type { ChangeEvent } from 'react';
import { Moon, Play, Sun, Sunset, TrainFront, MapPin, Upload, X } from 'lucide-react';
import { ROUTE_LIST } from '../data/routes';
import { TRAIN_LIST } from '../data/trains';
import type { RouteId, SimConfig, TimeOfDay, TrainId } from '../types/sim';

interface StartScreenProps {
  config: SimConfig;
  onChange: (next: SimConfig) => void;
  onStart: () => void;
}

const TIME_OPTIONS: Array<{ id: TimeOfDay; label: string; icon: typeof Sun }> = [
  { id: 'day', label: 'Tag (Mt. Fuji klar)', icon: Sun },
  { id: 'sunset', label: 'Sonnenuntergang', icon: Sunset },
  { id: 'night', label: 'Nacht (Neon)', icon: Moon },
];

export function StartScreen({ config, onChange, onStart }: StartScreenProps) {
  const handleSelectTrain = (trainId: TrainId, recommendedRoute: RouteId) => {
    onChange({
      ...config,
      trainId,
      routeId: recommendedRoute,
    });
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
      <div className="start-container">
        <header className="start-header">
          <div className="brand-block">
            <span className="brand-jp">日本鉄道シミュレーター • 1:1 GPS JAPAN</span>
            <h1 className="brand-title">NIHON RAIL 3D</h1>
            <p className="brand-sub">
              1:1 GPS-Strecken durch Japan mit echten GSI-Luftbildern, allen Original-Stationen &amp; Street-View-Anbindung
            </p>
          </div>
          <div className="key-hints" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            W/S · Fahrstufen &nbsp;|&nbsp; Space · Notbremse &nbsp;|&nbsp; C · Kamera &nbsp;|&nbsp; H · Horn
          </div>
        </header>

        {/* 1. Train Selection + Free GLB/GLTF Upload */}
        <section className="section-block" aria-label="Zugauswahl">
          <div className="section-label" style={{ justifyContent: 'space-between' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <TrainFront size={15} />
              <span>1. Zug wählen</span>
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              {config.customModelName ? (
                <span className="time-pill active" style={{ padding: '4px 10px', fontSize: '0.74rem' }}>
                  <span>3D-Modell: {config.customModelName}</span>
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
                <label className="time-pill" style={{ padding: '4px 10px', fontSize: '0.74rem', cursor: 'pointer' }}>
                  <Upload size={13} />
                  <span>Eigenes .glb/.gltf Modell laden (z. B. TurboSquid Free)</span>
                  <input
                    type="file"
                    accept=".glb,.gltf"
                    onChange={handleModelUpload}
                    style={{ display: 'none' }}
                  />
                </label>
              )}
            </div>
          </div>
          <div className="card-grid-3">
            {TRAIN_LIST.map((train) => {
              const active = config.trainId === train.id;
              const stripeColor =
                train.id === 'metro'
                  ? 'var(--accent-ginza)'
                  : train.id === 'yamanote'
                    ? 'var(--accent-yamanote)'
                    : 'var(--accent-shinkansen)';
              return (
                <button
                  key={train.id}
                  id={`select-train-${train.id}`}
                  type="button"
                  className={`select-card ${active ? 'active' : ''}`}
                  onClick={() => handleSelectTrain(train.id, train.recommendedRoute)}
                >
                  <span className="card-stripe" style={{ backgroundColor: stripeColor }} />
                  <div className="card-head">
                    <div>
                      <div className="card-title">{train.name}</div>
                      <div className="card-jp">{train.japaneseName}</div>
                    </div>
                    <span className="card-stat">{train.maxSpeedKmh} km/h</span>
                  </div>
                  <p className="card-desc">{train.description}</p>
                  <div className="card-meta">
                    <span>{train.carCount} Wagen</span>
                    <span>•</span>
                    <span>{train.subtitle}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Route Selection */}
        <section className="section-block" aria-label="Streckenauswahl">
          <div className="section-label">
            <MapPin size={15} />
            <span>2. 1:1 GPS-Strecke wählen (echte Koordinaten &amp; alle Stationen)</span>
          </div>
          <div className="card-grid-3">
            {ROUTE_LIST.map((route) => {
              const active = config.routeId === route.id;
              return (
                <button
                  key={route.id}
                  id={`select-route-${route.id}`}
                  type="button"
                  className={`select-card ${active ? 'active' : ''}`}
                  onClick={() => onChange({ ...config, routeId: route.id })}
                >
                  <span className="card-stripe" style={{ backgroundColor: route.lineColor }} />
                  <div className="card-head">
                    <div>
                      <div className="card-title">{route.name}</div>
                      <div className="card-jp">{route.japaneseName}</div>
                    </div>
                    <span className="card-stat">{(route.totalLengthM / 1000).toFixed(1)} km</span>
                  </div>
                  <p className="card-desc">{route.description}</p>
                  <div className="card-meta">
                    <span>{route.stations.length} Stationen</span>
                    <span>•</span>
                    <span>{route.hasMtFuji ? 'GSI Luftbild & Mt. Fuji' : '1:1 Tokyo U-Bahn'}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 3. Time of Day + Start CTA */}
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
            <span>Fahrt starten</span>
          </button>
        </footer>
      </div>
    </main>
  );
}
