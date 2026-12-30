# Schallmauer

3D-Jet-Spiel im Browser: Flieg durch eine Gebirgsschlucht oder am Kanal entlang durch eine Großstadt in der Abenddämmerung. Beide Welten sind endlos und werden beim Fliegen erzeugt.

**Starten:** `index.html` im Browser öffnen. Keine Installation nötig, läuft auch offline.

## Spielmodi

- **Mission:** Ringe bringen Zeit und Punkte, eine Serie erhöht den Multiplikator (bis ×10). Drohnen abschießen gibt 250 Punkte und 3 Sekunden. Ein Absturz kostet 6 Sekunden.
- **Freiflug:** ohne Zeit und Gegner.

Tiefflug nah an Boden, Fels oder Häusern gibt Bonuspunkte, ebenso das Durchbrechen der Schallmauer.

## Steuerung

| Taste | Wirkung |
| --- | --- |
| Pfeile / WASD | lenken, steigen, sinken |
| Shift | Nachbrenner |
| Strg / X | bremsen, enger kurven |
| Leertaste | Bordkanone |
| F / Enter | Zielsuchrakete |
| Q / E | Fassrolle (weicht Schüssen aus) |
| C / P / M | Kamera / Pause / Ton |

Auf dem Handy: links auf dem Bildschirm steuern, rechts die Tasten. Gamepads funktionieren auch.

## Aufbau

- `js/gfx.js`: Grafikstufen Niedrig, Mittel, Hoch, Ultra
- PBR: `patch()` in `js/world.js` setzt Rauheit und Metallanteil, `environment()` baut die Spiegelumgebung aus dem Himmel
- `js/world.js`: Gelände, atmosphärische Streuung (`Sky`), Wellen-Shader (`WAVES`), Erosionsrauschen (`erode`, `erosion`, `grime`), Stadt, Brücken, Himmel, Shader
- `js/clouds.js`: volumetrische Wolken (Raymarching)
- `js/post.js`: Bewegungsunschärfe und Farbkorrektur
- `js/jet.js`: Jet-Modell, Partikel, Klang
- `js/game.js`: Flug, Gegner, Ringe, Anzeige, Menü
- `lib/`: [Three.js](https://threejs.org) r160 (MIT), Schrift Saira (OFL)
