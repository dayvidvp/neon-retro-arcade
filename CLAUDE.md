# Neon Retro Arcade

Browser-arcadehal met eigen hertolkingen van klassieke arcadegames (geen ROM-emulatie). Teksten en commentaar zijn deels Nederlands, deels Engels.

## Stack
- Vanilla HTML/CSS/JavaScript, geen build-stap, geen dependencies, geen package.json.
- Rendering op `<canvas>`, audio via Web Audio API (synth), highscores/instellingen in `localStorage` (`neonarcade.*`, `neonpanic.*`, `neonbreakout.hi`, `neonphoenix.hi`).
- Enige externe resource: Google Fonts (Orbitron, Inter) in `index.html`.

## Bestanden
- `index.html`: arcadehal (lobby met cabinet-selectie) en de markup van alle games; laadt de scripts in de volgorde `arcade.js`, `panic.js`, `breakout.js`, `phoenix.js`.
- `style.css`: alle styling (neon/CRT-look).
- `arcade.js`: `window.NeonArcade`, hub: lobby, cabinet-selectie, CRT-filter (toets C), mute (M), Escape terug naar lobby.
- `panic.js`: Neon Panic (Qix/Gals Panic-achtig), `window.NeonPanic`.
- `breakout.js`: Neon Breakout DX, `window.NeonBreakout`.
- `phoenix.js`: Neon Phoenix DX, `window.NeonPhoenix`.
- `game.js`: niet door `index.html` geladen; eerdere variant van `panic.js` (zelfde opzet, ander bestandsgrootte). Waarschijnlijk legacy.

## Starten
Geen build nodig: open `index.html` in een browser, of serveer de map statisch, bv. `python -m http.server 8000` en ga naar http://localhost:8000. Er zijn geen tests of lint-commando's.

## Conventies (uit de code)
- Elk script begint met `'use strict';` en een commentaarblok over de game.
- Games zijn IIFE's die zich aan `window` hangen (`window.NeonX = (() => {...})()`); de hub roept ze aan.
- Constanten bovenin (bv. `CW = 800, CH = 600`), canvas-gebaseerde gameloop met `requestAnimationFrame`.
- Besturing: pijltjes/WASD, Space (schieten), P pauze; Phoenix: Shift/S/X voor het krachtveld.
