// Aurora Runway — shared constants: the airfield, the aircraft envelope, the
// three missions and the dusk palette every renderer draws from.
//
// Units inside the simulation are metres and metres/second; the HUD converts
// to the feet, knots and feet-per-minute a pilot expects to read.

export const GAME_NAME = 'Aurora Runway';
export const GAME_TAGLINE = 'Northern Lights Flight';

// Runway 36: a north-facing strip centred on the origin. Threshold (the
// landing end when flying north) sits at z = -RUNWAY.length / 2.
export const RUNWAY = {
  length: 1900,
  width: 64,
  headingDeg: 360,
  elevation: 0, // metres; the valley floor is flattened to this around it
};

// The little crimson tourer the player flies.
export const PLANE = {
  stallKt: 52, // below this (clean) the wing lets go
  stallFlapsKt: 44,
  maxKt: 168,
  cruiseKt: 118,
  rotateKt: 58, // takeoff rotation speed
  maxPitch: 0.62, // radians, about 36 degrees
  maxRoll: 1.15, // radians, about 66 degrees of bank
  turnRate: 0.62, // heading radians/second at full bank, scaled by speed
};

// Ring courses. Each ring is [x, z, altitudeMetres]; the course is flown in
// order and every mission ends with a landing back on runway 36, so the last
// ring always lines the pilot up south of the field, pointed home.
export const MISSIONS = [
  {
    id: 'dawn-patrol',
    name: 'Dawn Patrol',
    brief: 'Eight wide rings over the lake and the pine ridge, then bring her home.',
    par: 265, // seconds; beating par earns the time bonus
    ringRadius: 52,
    start: { x: 0, z: -2600, alt: 620, headingDeg: 8, speedKt: 112 },
    rings: [
      [120, -1500, 600],
      [1000, -600, 660],
      [1600, 600, 720],
      [800, 1600, 640],
      [-700, 1500, 560],
      [-1300, -200, 500],
      [-420, -4100, 400],
      [0, -2900, 185],
    ],
  },
  {
    id: 'aurora-slalom',
    name: 'Aurora Slalom',
    brief: 'Ten lower rings threading the valley, the town and the river bend.',
    par: 335,
    ringRadius: 44,
    start: { x: -400, z: -3000, alt: 520, headingDeg: 14, speedKt: 116 },
    rings: [
      [300, -1900, 470],
      [1300, -1200, 420],
      [1900, -100, 520],
      [1400, 1100, 460],
      [300, 1900, 540],
      [-900, 1700, 430],
      [-1700, 700, 500],
      [-1500, -600, 400],
      [-520, -4000, 390],
      [0, -2900, 185],
    ],
  },
  {
    id: 'night-mail',
    name: 'Night Mail',
    brief: 'Twelve tight rings in the dark. The mail must get through — gently.',
    par: 395,
    ringRadius: 37,
    start: { x: 600, z: -3400, alt: 700, headingDeg: 352, speedKt: 122 },
    rings: [
      [-200, -2300, 620],
      [-1300, -1700, 540],
      [-2100, -500, 640],
      [-1900, 800, 520],
      [-900, 1900, 600],
      [400, 2300, 520],
      [1600, 1800, 620],
      [2300, 600, 500],
      [2000, -700, 580],
      [1100, -1700, 460],
      [480, -4100, 410],
      [0, -2900, 185],
    ],
  },
];

// Dusk palette. Terrain colours are [r, g, b] triples so the renderer can
// fog-blend them toward the horizon colour by distance.
export const PALETTE = {
  skyTop: '#131a3d',
  skyMid: '#27396a',
  skyLow: '#6f74a0',
  horizon: '#f2a65e',
  horizonRgb: [224, 164, 122],
  sun: '#ffd9a0',
  auroraA: 'rgba(94, 255, 186, ',
  auroraB: 'rgba(150, 120, 255, ',
  water: [38, 84, 122],
  waterGlint: [250, 190, 120],
  shore: [196, 172, 128],
  fieldA: [96, 140, 74],
  fieldB: [150, 146, 86],
  fieldC: [74, 118, 66],
  fieldD: [164, 132, 84],
  forest: [44, 84, 58],
  meadow: [110, 152, 88],
  rock: [92, 90, 104],
  rockDark: [70, 68, 82],
  snow: [238, 242, 248],
  hudPanel: 'rgba(10, 16, 30, 0.72)',
  hudEdge: 'rgba(150, 200, 255, 0.35)',
  hudText: '#eaf3ff',
  hudDim: '#9db8d8',
  amber: '#ffb84d',
  ringNext: '#ffd34d',
  ringLater: '#3fd8c8',
  ringDone: '#69e58a',
  planeRed: '#c22f3d',
  planeCream: '#f4e8d4',
};

export const CONTROLS = [
  ['Arrow keys / A D', 'bank left and right'],
  ['Arrow Up / Down', 'nose down / climb (stick)'],
  ['Mouse', 'steer toward the pointer'],
  ['W / S or wheel', 'throttle up / down'],
  ['Shift / Ctrl', 'full throttle / idle'],
  ['F', 'flaps (slower stall, more drag)'],
  ['G', 'landing gear'],
  ['B', 'wheel brakes on the ground'],
  ['C', 'chase / cockpit camera'],
  ['P', 'pause'],
  ['R', 'restart the mission'],
  ['M', 'mute the engine'],
  ['1 2 3', 'choose a mission on the title screen'],
];

// Small numeric helpers shared by simulation and rendering.
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const deg2rad = (d) => (d * Math.PI) / 180;
export const rad2deg = (r) => (r * 180) / Math.PI;
// Wrap an angle to [-PI, PI].
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};
export const ktToMs = (kt) => kt * 0.514444;
export const msToKt = (ms) => ms / 0.514444;
export const mToFt = (m) => m * 3.28084;

// Deterministic RNG (mulberry32) so the valley, the town and every
// screenshot pose are identical on every load.
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Stable 2D hash for patchwork fields and sparkle: same cell, same answer.
export function cellHash(ix, iz) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
