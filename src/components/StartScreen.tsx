import { Moon, Play, Sun, Sunset, TrainFront, MapPin } from 'lucide-react';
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

  return (
    <main className="start-screen">
      <div className="start-container">
        <header className="start-header">
          <div className="brand-block">
            <span className="brand-jp">日本鉄道シミュレーター</span>
            <h1 className="brand-title">NIHON RAIL 3D</h1>
            <p className="brand-sub">
              Realistische Zugsimulation durch Tokyo und entlang des Mount Fuji
            </p>
          </div>
          <div className="key-hints" style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
            W/S · Fahrstufen &nbsp;|&nbsp; Space · Notbremse &nbsp;|&nbsp; C · Kamera &nbsp;|&nbsp; H · Horn
          </div>
        </header>

        {/* 1. Train Selection */}
        <section className="section-block" aria-label="Zugauswahl">
          <div className="section-label">
            <TrainFront size={15} />
            <span>1. Zug wählen</span>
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
            <span>2. Strecke wählen (1:2 Korridor)</span>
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
                    <span>{route.hasMtFuji ? 'Mt. Fuji Sicht' : route.environment === 'subway' ? 'Tunnel' : 'Tokyo Skyline'}</span>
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
