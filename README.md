# Larkhaven Air Rally

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Nasan-Duodushu/makefun-flight-game-20261220/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Nasan-Duodushu/makefun-flight-game-20261220/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

A complete 3D flight game in the browser: thread ten golden rings over a
procedural island coast — old town, harbour, river bend, suspension bridge,
pine hills, wind turbines and snow peaks — then bring the club's cream-and-teal
tourer home and grease the landing on runway 36. Centre of each ring scores
most, the clock always runs, and the touchdown is judged for smoothness.

Everything is original and generated from code: a hand-written WebGL renderer
(no engine, no library, no assets), a seeded heightfield world with ~680 pines,
a pastel town, sailboats, gulls and drifting cumulus, a lit instrument panel
with compass ribbon, airspeed/altitude tapes, attitude ball, dials, warning
lamps and a moving-map minimap, and a fully synthesised WebAudio soundscape
(engine, wind, ring chimes, tyre thump). Static files only — it plays offline.

## How to play

- **← → / A D** — bank and turn · **↑ ↓** — pitch (or hold the mouse and drag)
- **W / S** — throttle · **G** gear · **F** flaps · **B** wheel brake
- **C** camera (chase / cockpit / wing) · **P** pause · **M** mute · **R** restart
- Three difficulties: Cadet (big rings, forgiving instructor), Captain, and
  Ace (tight rings, gusty wind, double score). Touch drag also steers.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve the `game/` folder with any static HTTP server and open
`game/index.html` in desktop Chrome. No build step, no network requests.

To produce the make.fun dossier locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=93j9ghwz&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
