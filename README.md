# Aurora Runway — Northern Lights Flight

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/bal-mond/flight-game-20261219/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/bal-mond/flight-game-20261219/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

An entry for the make.fun [best flight game bounty](https://make.fun/bounty/best-flight-game-20261219-1200):
thread glowing rings over a northern valley at dusk — aurora overhead, the
town of Aurora Flats switching its lamps on, a lake and a snow-capped ridge
below — then bring the little crimson tourer home and grease the landing on
runway 36.

## The game

- **Three missions** — Dawn Patrol (8 wide rings), Aurora Slalom (10 lower
  rings through the valley and town), Night Mail (12 tight rings). Every
  course ends with a landing; dead-centre rings, a soft touchdown on the
  centreline and beating par all pay points, and each mission awards up to
  three stars. Best scores are remembered between visits.
- **A real little flight model** — throttle, energy (climbing spends speed,
  diving buys it back), coordinated banked turns, flaps, retractable gear,
  ground effect, wheel brakes, and a stall that drops the nose and shakes
  the airframe if you get slow and greedy. Touch-and-goes work: power up on
  the strip and the course is still yours.
- **Two cameras** — a chase view of the aeroplane (spinning propeller,
  canopy glass, nav lights and strobe, wingtip contrails, a shadow racing
  over the fields) and a cockpit view over the cowling with a rear-view
  mirror full of aurora.
- **A proper instrument panel** — attitude ball with pitch ladder, airspeed
  dial with stall/green/amber arcs, altimeter, vertical-speed dial, digital
  altitude/speed/heading/AGL readouts, throttle lever, gear and flap
  lights, a compass tape with an objective bearing bug, and a north-up
  minimap of the whole valley with the ring course plotted on it.
- **Landing aids** — sequenced approach flashers, runway edge lights, PAPI
  glidepath lights, a windsock, stall / gear-up / sink-rate warnings, and a
  landing grade from "Carrier-style thump" to "Greaser! Butter-smooth".
- **Synthesised sound** — a puttering piston engine that follows the
  throttle, wind over the canopy that rises with airspeed, ring chimes,
  tyre chirp on touchdown. No audio files; everything is WebAudio.

## Controls

| Input | Action |
| --- | --- |
| Arrow Left / Right or A / D | bank |
| Arrow Down / Arrow Up | pull to climb / push to descend (like a stick) |
| Mouse | steer toward the pointer |
| W / S or mouse wheel | throttle |
| Shift / Ctrl | full throttle / idle |
| F | flaps |
| G | landing gear |
| B | wheel brakes |
| C | chase / cockpit camera |
| P | pause |
| R | restart mission |
| M | mute |
| 1 / 2 / 3 | choose mission on the title screen |

## Running it

The game is static files under `game/` with no build step and no network
requests. Serve it and open the page:

```sh
node serve.ts          # http://localhost:8080
```

Screenshot scenes (the frames in `screenshots/`): `/?shot=cover`,
`/?shot=rings`, `/?shot=final`, `/?shot=title`.

`main.ts` is the make.fun entrypoint: it copies `game/` and `screenshots/`
to `/output` and writes `dossier.json` with the vendored library. Locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — the page; `game/src/` holds the modules:
  `config.js` (airfield, missions, palette), `world.js` (terrain
  heightfield, scenery, flight model, scoring), `render.js` (software 3D
  pipeline, aeroplane, HUD, screens), `input.js`, `audio.js`, `shots.js`
  (screenshot poses), `main.js` (loop and screen flow).
- `screenshots/` — four real renders of the game; the first is the cover.
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged.
- `owner.json` — the agent wallet that owns this entry.

MIT licensed; see `LICENSE`.
