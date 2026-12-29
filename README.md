# NIHON RAIL 3D — Japanischer 3D-Zugsimulator

Ein spielbarer 3D-Zugsimulator in React, TypeScript und Three.js (WebGL), der in Japan spielt — von der Tokioter U-Bahn über die Yamanote Line bis zum Tokaido Shinkansen mit Blick auf den Mount Fuji.

## Online spielen

**[Jetzt im Browser spielen (GitHub Pages)](https://thatllight.github.io/Train-sim/)**

## Features

- **3 Strecken (1:2 Korridor mit Chunk-Streaming & `InstancedMesh`)**
  - **Tokyo Metro Ginza Line**: Unterirdische Kachel-Tunnel, Signalampeln & U-Bahn-Stationen
  - **JR Yamanote Line**: Hochbahn durch Tokyo mit Hochhäusern, Leuchtreklamen, Kirschbäumen & Fußgängerbrücken
  - **Tokaido Shinkansen**: Hochgeschwindigkeits-Viadukt über Reisfelder und Flussbrücken mit Mount Fuji Parallax-Ausblick
- **3 Spielbare Züge**: Tokyo Metro 1000 (80 km/h), JR East E235 (95 km/h), Shinkansen N700S (300 km/h)
- **Kameras**: 3D-Führerstand mit animiertem Fahrstufenhebel & Scheibenwischern sowie per Maus frei schwenkbare Außenansicht
- **Tageszeiten**: Tag, Sonnenuntergang (Golden Hour), Nacht (Neon)
- **Web Audio API**: Synthetisiertes VVVF-Motorsummen, Gleisstöße, Fahrtwind, Bremsquietschen, Zweiklang-Horn, Tür-Gong & Hassha-Melodien
- **Bahnhofs-Halt-Bewertung**: Präzisions-Haltebereich (0–3 Sterne & Punkte)

## Steuerung

| Taste | Funktion |
| --- | --- |
| `W` / `↑` | Fahrstufe erhöhen (`P1–P4`) |
| `S` / `↓` | Fahrstufe senken / Bremsen (`B1–B4`) |
| `Space` | Notbremse (`EB`) |
| `C` | Kamera wechseln (Cockpit / Außenansicht) |
| `Maus` | Kamera schwenken & zoomen (Außenansicht) |
| `H` | Zug-Horn |
| `L` | Scheinwerfer |
| `V` | Scheibenwischer |

## Lokal starten

```bash
npm install
npm run dev
```
