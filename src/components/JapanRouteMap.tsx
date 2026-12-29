import { useState } from 'react';
import { ROUTE_LIST, ROUTES } from '../data/routes';
import type { RouteId } from '../types/sim';

interface JapanRouteMapProps {
  selectedRouteId: RouteId;
  selectedStationIndex: number;
  onSelectRoute: (routeId: RouteId) => void;
  onSelectStation: (stationIndex: number) => void;
}

type MapZoomMode = 'japan' | 'tokyo';

// Clean stylized SVG coastline paths projected in [lon 129..146, lat 30.8..45.2] -> [0..420, 0..420]
function projectJapan(lat: number, lon: number, zoom: MapZoomMode): { x: number; y: number } {
  if (zoom === 'tokyo') {
    // Tight Tokyo Metro & Yamanote viewport
    const minLon = 139.26;
    const maxLon = 139.84;
    const minLat = 35.60;
    const maxLat = 35.755;
    const x = ((lon - minLon) / (maxLon - minLon)) * 400 + 10;
    const y = ((maxLat - lat) / (maxLat - minLat)) * 340 + 20;
    return { x, y };
  }
  const minLon = 129.2;
  const maxLon = 145.6;
  const minLat = 30.8;
  const maxLat = 45.2;
  const x = ((lon - minLon) / (maxLon - minLon)) * 380 + 20;
  const y = ((maxLat - lat) / (maxLat - minLat)) * 350 + 15;
  return { x, y };
}

// Stylized silhouettes of Japan's 4 main islands in (lat, lon)
const JAPAN_ISLANDS: Array<Array<[number, number]>> = [
  // Hokkaido
  [
    [45.3, 141.7], [44.2, 144.2], [43.3, 145.6], [42.0, 143.3],
    [42.3, 141.0], [41.5, 140.1], [42.6, 139.8], [43.4, 141.2],
  ],
  // Honshu
  [
    [41.4, 140.8], [40.5, 141.8], [38.3, 141.4], [36.2, 140.8],
    [35.1, 140.0], [34.6, 138.8], [34.6, 136.9], [33.5, 135.8],
    [34.5, 134.8], [34.0, 131.0], [35.5, 132.8], [35.8, 135.6],
    [37.2, 136.9], [37.9, 139.0], [39.9, 139.8], [41.2, 140.3],
  ],
  // Shikoku
  [
    [34.3, 134.5], [33.2, 134.2], [32.8, 132.6], [33.9, 132.8],
  ],
  // Kyushu
  [
    [33.9, 130.9], [33.2, 131.9], [31.2, 131.1], [31.1, 130.3],
    [32.6, 129.8], [33.6, 129.9],
  ],
];

export function JapanRouteMap({
  selectedRouteId,
  selectedStationIndex,
  onSelectRoute,
  onSelectStation,
}: JapanRouteMapProps) {
  const [zoom, setZoom] = useState<MapZoomMode>('japan');
  const activeRoute = ROUTES[selectedRouteId];

  const islandPaths = JAPAN_ISLANDS.map((poly) =>
    poly
      .map(([lat, lon], idx) => {
        const p = projectJapan(lat, lon, 'japan');
        return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );

  // Mt. Fuji marker
  const fujiPt = projectJapan(35.3606, 138.7274, zoom);

  return (
    <div className="japan-map-panel">
      <div className="map-toolbar">
        <span className="map-title">Japan Streckenkarte (1:1 GPS)</span>
        <div className="map-zoom-tabs">
          <button
            type="button"
            className={`map-tab ${zoom === 'japan' ? 'active' : ''}`}
            onClick={() => setZoom('japan')}
          >
            Ganz Japan
          </button>
          <button
            type="button"
            className={`map-tab ${zoom === 'tokyo' ? 'active' : ''}`}
            onClick={() => setZoom('tokyo')}
          >
            Tokyo Zoom
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 420 380"
        className="japan-map-svg"
        role="img"
        aria-label="Interaktive Karte aller japanischen Zugstrecken"
      >
        {/* Subtle sea background */}
        <rect x="0" y="0" width="420" height="380" fill="#0A111C" rx="8" />

        {/* Stylized Japan islands (in full Japan view) */}
        {zoom === 'japan' &&
          islandPaths.map((d, idx) => (
            <path
              key={idx}
              d={d}
              fill="#172233"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1.2"
            />
          ))}

        {/* Subtle Tokyo Bay outline in Tokyo zoom */}
        {zoom === 'tokyo' && (
          <path
            d="M270,380 L295,295 L345,255 L420,245 L420,380 Z"
            fill="#0F1B2D"
            stroke="rgba(255,255,255,0.08)"
          />
        )}

        {/* Mt. Fuji marker */}
        {zoom === 'japan' && (
          <g transform={`translate(${fujiPt.x}, ${fujiPt.y})`}>
            <polygon points="0,-7 -6,4 6,4" fill="#E2E8F0" opacity="0.85" />
            <text x="9" y="3" fontSize="8.5" fill="#94A3B8" fontFamily="Inter, sans-serif">
              Mt. Fuji
            </text>
          </g>
        )}

        {/* Draw all 9 railway lines */}
        {ROUTE_LIST.map((route) => {
          const isSelected = route.id === selectedRouteId;
          const pts = route.stations
            .map((st) => {
              const p = projectJapan(st.lat, st.lon, zoom);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');

          return (
            <g
              key={route.id}
              onClick={() => onSelectRoute(route.id)}
              style={{ cursor: 'pointer' }}
            >
              {/* Wide invisible click hitbox */}
              <polyline
                points={pts}
                fill="none"
                stroke="transparent"
                strokeWidth="12"
              />
              {/* Visible railway line */}
              <polyline
                points={pts}
                fill="none"
                stroke={route.lineColor}
                strokeWidth={isSelected ? 4.2 : 2.1}
                strokeOpacity={isSelected ? 1 : 0.42}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {/* Draw clickable station nodes for the currently selected route */}
        {activeRoute.stations.map((st, idx) => {
          const p = projectJapan(st.lat, st.lon, zoom);
          const isStart = idx === selectedStationIndex;
          const showLabel =
            isStart ||
            idx === 0 ||
            idx === activeRoute.stations.length - 1 ||
            (zoom === 'tokyo' && idx % 3 === 0);

          return (
            <g
              key={st.id}
              transform={`translate(${p.x}, ${p.y})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectStation(idx);
              }}
              style={{ cursor: 'pointer' }}
            >
              <circle
                r={isStart ? 6.5 : 3.6}
                fill={isStart ? '#FFFFFF' : '#0C1016'}
                stroke={activeRoute.lineColor}
                strokeWidth={isStart ? 2.6 : 1.6}
              />
              {showLabel && (
                <text
                  x={8}
                  y={3}
                  fontSize={isStart ? '10' : '8.5'}
                  fontWeight={isStart ? '700' : '500'}
                  fill={isStart ? '#FFFFFF' : '#CBD5E1'}
                  fontFamily="Inter, sans-serif"
                >
                  {st.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <div className="map-hint">
        Klicke eine Linie für die Strecke oder einen Punkt für deine Start-Station ({activeRoute.stations[selectedStationIndex]?.name ?? activeRoute.stations[0].name})
      </div>
    </div>
  );
}
