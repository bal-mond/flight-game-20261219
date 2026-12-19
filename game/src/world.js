// Aurora Runway — the valley and the aeroplane.
//
// terrainHeight() is the single source of truth for the ground: the renderer
// meshes it, the physics collides with it, and the minimap shades it. The
// flight model is a friendly energy model — throttle adds energy, climbing
// spends speed, diving buys it back, bank turns the nose, and flying too
// slowly with the nose up stalls the wing.

import {
  MISSIONS, PLANE, RUNWAY, cellHash, clamp, deg2rad, ktToMs, lerp, makeRng,
  msToKt, wrapAngle,
} from './config.js';

// ---------------------------------------------------------------- terrain

// Smooth value noise over a hashed lattice, two octaves.
function noise2(x, z, scale) {
  const gx = x / scale;
  const gz = z / scale;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = cellHash(ix, iz);
  const b = cellHash(ix + 1, iz);
  const c = cellHash(ix, iz + 1);
  const d = cellHash(ix + 1, iz + 1);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
}

const smoothstep = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Ground height in metres at world (x east, z north).
 * A flat airfield bowl at the origin, patchwork valley floor, a lake to the
 * south-west, a river running north past the town, and a snow-capped ridge
 * closing the horizon on every side.
 */
export function terrainHeight(x, z) {
  const dist = Math.hypot(x, z);
  // Rolling valley floor.
  let h = 26 + noise2(x, z, 900) * 70 + noise2(x + 5000, z - 3000, 340) * 34;
  // The ridge: rises with distance, taller and more jagged to the north/east.
  const ridge = smoothstep(2600, 6200, dist);
  const jag = 0.55 + noise2(x - 9000, z + 7000, 620) * 0.9;
  h += ridge * ridge * 780 * jag;
  // A shoulder of hills west of the field so the downwind leg has scenery.
  h += smoothstep(1400, 3400, -x) * 150 * (0.6 + noise2(x, z + 2000, 700) * 0.7);
  // The lake: a smooth bowl south-west, surface at y = 2 (see WATER_Y).
  const lakeD = Math.hypot((x + 2600) / 1500, (z + 2100) / 1050);
  h = lerp(-26, h, smoothstep(0.72, 1.12, lakeD));
  // The river: a carved channel wandering north along x = riverX(z).
  const riverD = Math.abs(x - riverX(z));
  if (z > -4200 && z < 4200) h = lerp(-8, h, smoothstep(55, 190, riverD));
  // Flatten the airfield bowl so the strip and apron sit level.
  const bowl = smoothstep(750, 1750, dist);
  h = lerp(RUNWAY.elevation, h, bowl);
  // Keep the extended centreline south of the threshold clear of bumps:
  // the final approach should be about flying, not dodging hills.
  if (Math.abs(x) < 420 && z < 0 && z > -3600) {
    const clear = smoothstep(160, 420, Math.abs(x)) * smoothstep(-3600, -2600, z);
    h = lerp(Math.min(h, 14), h, Math.max(clear, bowl * 0.35));
  }
  return h;
}

export const WATER_Y = 2;
// The river centreline wanders; terrain, renderer and minimap all ask here.
export const riverX = (z) => 1750 + Math.sin(z / 1150) * 420 + Math.sin(z / 430) * 90;

export function isOnRunway(x, z, margin = 0) {
  return Math.abs(x) <= RUNWAY.width / 2 + margin
    && Math.abs(z) <= RUNWAY.length / 2 + margin;
}

// ------------------------------------------------------- scattered scenery

// Deterministic scenery, generated once: pine forest, the town of Aurora
// Flats east of the field, hangars by the apron, and drifting cloud puffs.
export const SCENERY = (() => {
  const rng = makeRng(20261219);
  const trees = [];
  for (let i = 0; i < 4600 && trees.length < 2300; i++) {
    const x = (rng() - 0.5) * 11000;
    const z = (rng() - 0.5) * 11000;
    const h = terrainHeight(x, z);
    if (h < 14 || h > 430) continue; // not in the lake, not on the snow
    if (Math.hypot(x, z) < 1050) continue; // keep the airfield clear
    if (Math.abs(x - riverX(z)) < 130) continue;
    // Forest favours the slopes; the valley floor stays patchwork fields.
    if (rng() > 0.25 + smoothstep(60, 300, h) * 0.75) continue;
    trees.push({ x, z, h, s: 0.75 + rng() * 0.9, tone: rng() });
  }
  const buildings = [];
  // Aurora Flats: a grid of little houses and shops around (1150, -350).
  for (let i = 0; i < 130; i++) {
    const gx = Math.floor(rng() * 9) - 4;
    const gz = Math.floor(rng() * 11) - 5;
    const x = 1150 + gx * 95 + (rng() - 0.5) * 44;
    const z = -350 + gz * 95 + (rng() - 0.5) * 44;
    const tall = Math.abs(gx) < 2 && Math.abs(gz) < 3;
    buildings.push({
      x, z, h: terrainHeight(x, z),
      w: 26 + rng() * 30, d: 26 + rng() * 30,
      height: tall ? 34 + rng() * 40 : 12 + rng() * 15,
      tone: rng(), lit: 0.35 + rng() * 0.6,
    });
  }
  // Hangars and the little terminal west of the strip.
  for (const [x, z, w, d, height] of [
    [-260, 420, 90, 60, 26], [-270, 240, 80, 54, 23], [-255, 60, 70, 48, 20],
    [-300, -180, 110, 40, 17], [240, 620, 60, 44, 19],
  ]) {
    buildings.push({ x, z, h: terrainHeight(x, z), w, d, height, tone: rng(), lit: 0.8, hangar: true });
  }
  const clouds = [];
  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rng() - 0.5) * 13000,
      z: (rng() - 0.5) * 13000,
      alt: 780 + rng() * 620,
      r: 260 + rng() * 520,
      puffs: 4 + Math.floor(rng() * 4),
      seed: rng() * 100,
    });
  }
  const stars = [];
  for (let i = 0; i < 340; i++) stars.push({ a: rng() * Math.PI * 2, e: Math.pow(rng(), 0.6), s: rng() });
  return { trees, buildings, clouds, stars };
})();

// ------------------------------------------------------------------- state

export function createWorld(missionIndex = 0) {
  const mission = MISSIONS[missionIndex];
  const s = mission.start;
  // Ring headings face the incoming pilot: each ring's plane is square to
  // the leg that arrives at it, so flying the course threads every hoop.
  const rings = mission.rings.map(([x, z, alt], i) => {
    const prev = i === 0 ? [s.x, s.z] : mission.rings[i - 1];
    return {
      x, z, alt, r: mission.ringRadius, passed: false, missed: false,
      heading: Math.atan2(x - prev[0], z - prev[1]), index: i,
    };
  });
  return {
    mission, missionIndex, rings, nextRing: 0,
    plane: {
      x: s.x, z: s.z, alt: s.alt,
      heading: deg2rad(s.headingDeg), pitch: 0.02, roll: 0,
      speedKt: s.speedKt, throttle: 0.62, vspeed: 0, // m/s, +up
      onGround: false, gear: true, flaps: false, stalled: false,
      propAngle: 0, groundRoll: 0,
    },
    time: 0, score: 0, ringScore: 0, phase: 'fly', // fly | landed | crashed
    message: '', messageT: 0, banner: '', bannerT: 0,
    particles: [], shake: 0, landing: null, finishedAt: 0,
    bestRingCentre: 0, camera: 'chase',
  };
}

export function objective(state) {
  if (state.nextRing < state.rings.length) {
    const r = state.rings[state.nextRing];
    return { kind: 'ring', x: r.x, z: r.z, alt: r.alt, label: `Ring ${state.nextRing + 1} of ${state.rings.length}` };
  }
  return { kind: 'runway', x: 0, z: -RUNWAY.length / 2 + 260, alt: 0, label: 'Land on runway 36' };
}

function say(state, text, banner = false) {
  if (banner) { state.banner = text; state.bannerT = 2.6; }
  else { state.message = text; state.messageT = 3.2; }
}

// ----------------------------------------------------------------- physics

/**
 * Advance the flight by dt seconds. `input` is {pitch, roll, throttle}
 * each in [-1, 1] (pitch +1 = stick back / climb, roll +1 = bank right,
 * throttle is a rate), plus {brake}. Returns an array of event names the
 * caller turns into sound and screen changes: 'ring', 'stall', 'touchdown',
 * 'landed', 'crash', 'takeoff'.
 */
export function stepWorld(state, input, dt) {
  const events = [];
  if (state.phase !== 'fly') return events;
  const p = state.plane;
  state.time += dt;
  state.messageT = Math.max(0, state.messageT - dt);
  state.bannerT = Math.max(0, state.bannerT - dt);
  state.shake = Math.max(0, state.shake - dt * 2.2);

  // Throttle lever.
  p.throttle = clamp(p.throttle + input.throttle * dt * 0.55, 0, 1);

  // Attitude: the stick commands pitch and bank, both spring back gently
  // toward level when released, like a stable little tourer should.
  const stallKt = p.flaps ? PLANE.stallFlapsKt : PLANE.stallKt;
  const authority = clamp(p.speedKt / 80, 0.25, 1); // mushy controls when slow
  const targetPitch = input.pitch * PLANE.maxPitch * authority
    - (p.stalled ? 0.34 : 0);
  p.pitch += clamp(targetPitch - p.pitch, -dt * 1.5, dt * 1.5);
  if (Math.abs(input.pitch) < 0.05 && !p.stalled) p.pitch *= Math.pow(0.55, dt);
  const targetRoll = input.roll * PLANE.maxRoll;
  p.roll += clamp(targetRoll - p.roll, -dt * 2.4, dt * 2.4);
  if (Math.abs(input.roll) < 0.05) p.roll *= Math.pow(0.4, dt);

  // Energy: engine thrust against drag, gravity trading speed for height.
  const speedMs = ktToMs(p.speedKt);
  const thrust = p.throttle * 5.6; // m/s^2 at full chat
  const dragK = 0.00075 + (p.gear ? 0.00016 : 0) + (p.flaps ? 0.0004 : 0)
    + Math.abs(p.roll) * 0.00012;
  let accel = thrust - dragK * speedMs * speedMs - Math.sin(p.pitch) * 9.81 * 0.82;
  if (p.onGround) accel -= input.brake ? 4.2 : 0.55; // rolling friction / brakes
  p.speedKt = clamp(p.speedKt + msToKt(accel * dt), 0, PLANE.maxKt + 30);

  // Stall: too slow with the nose up and the wing quits — nose drops,
  // the airframe shudders, height bleeds until speed returns.
  const wasStalled = p.stalled;
  p.stalled = !p.onGround && p.speedKt < stallKt && p.pitch > -0.05;
  if (p.stalled && !wasStalled) { events.push('stall'); say(state, 'STALL — nose down, add power'); }
  if (p.stalled) state.shake = Math.min(1, state.shake + dt * 3);

  // Heading follows bank (coordinated turn), slower when slow.
  if (!p.onGround) {
    const turn = Math.tan(clamp(p.roll, -1.2, 1.2)) * PLANE.turnRate
      * clamp(105 / Math.max(p.speedKt, 40), 0.55, 1.5);
    p.heading = wrapAngle(p.heading + turn * dt);
  }

  // Vertical speed from pitch and speed, with a little float in ground effect.
  const groundHere = terrainHeight(p.x, p.z);
  const agl = p.alt - groundHere;
  let targetVs = Math.sin(p.pitch) * ktToMs(p.speedKt) * 0.92;
  if (p.stalled) targetVs = Math.min(targetVs, -7.5);
  if (p.flaps && !p.onGround) targetVs += 0.9; // flap lift
  if (agl < 14 && targetVs < 0) targetVs *= 0.55 + agl / 30; // ground effect cushion
  p.vspeed += (targetVs - p.vspeed) * Math.min(1, dt * 2.6);

  // Move.
  const fwd = ktToMs(p.speedKt) * Math.cos(p.pitch);
  p.x += Math.sin(p.heading) * fwd * dt;
  p.z += Math.cos(p.heading) * fwd * dt;
  if (!p.onGround) p.alt += p.vspeed * dt;
  p.propAngle = (p.propAngle + dt * (6 + p.throttle * 46)) % (Math.PI * 2);

  // Keep the pilot in the valley: a soft wall of rising air at the ridge.
  const distHome = Math.hypot(p.x, p.z);
  if (distHome > 6800) {
    const push = (distHome - 6800) / distHome;
    p.x -= p.x * push; p.z -= p.z * push;
    if (state.messageT <= 0) say(state, 'The ridge winds turn you back toward the valley');
  }
  p.alt = Math.min(p.alt, 2400);

  // Ground contact.
  const ground = terrainHeight(p.x, p.z);
  if (!p.onGround && p.alt <= ground + 1.6) {
    p.alt = ground + 1.6;
    const onStrip = isOnRunway(p.x, p.z, 6);
    const headingErr = Math.abs(wrapAngle(p.heading)); // runway 36 faces north
    const gentle = p.vspeed > -3.4;
    const survivable = p.vspeed > -7 && Math.abs(p.roll) < 0.5 && p.gear;
    if (onStrip && gentle && headingErr < 0.32 && Math.abs(p.roll) < 0.35) {
      p.onGround = true;
      events.push('touchdown');
      gradeLanding(state);
    } else if (survivable && p.speedKt < 95 && ground < 200) {
      // A rough field landing: down in one piece, but the course is over.
      p.onGround = true;
      events.push('touchdown');
      gradeLanding(state, true);
    } else {
      state.phase = 'crashed';
      state.finishedAt = state.time;
      state.shake = 1;
      events.push('crash');
      say(state, crashReason(state, onStrip), true);
    }
  }

  if (p.onGround) {
    p.alt = terrainHeight(p.x, p.z) + 1.6;
    p.vspeed = 0;
    p.pitch *= Math.pow(0.02, dt);
    p.roll *= Math.pow(0.02, dt);
    p.groundRoll += ktToMs(p.speedKt) * dt;
    // Rotate and fly again if the pilot powers up on the strip.
    if (isOnRunway(p.x, p.z, 10) && p.speedKt > PLANE.rotateKt && input.pitch > 0.25) {
      p.onGround = false;
      p.alt += 2;
      events.push('takeoff');
      say(state, 'Airborne again — the course is still yours');
      if (state.landing) state.landing = null; // touch-and-go: grade the real one
    } else if (p.speedKt < 6 && state.landing) {
      state.phase = 'landed';
      state.finishedAt = state.time;
      events.push('landed');
    }
  }

  // Rings: crossing the hoop's plane within its radius threads it. Score
  // rewards dead-centre flying; a near miss still counts, just poorer.
  const ring = state.rings[state.nextRing];
  if (ring && !p.onGround) {
    const dx = p.x - ring.x;
    const dz = p.z - ring.z;
    const along = dx * Math.sin(ring.heading) + dz * Math.cos(ring.heading);
    const lateral = dx * Math.cos(ring.heading) - dz * Math.sin(ring.heading);
    const vertical = p.alt - ring.alt;
    const inPlane = Math.hypot(lateral, vertical);
    if (Math.abs(along) < ktToMs(p.speedKt) * dt + 6 && inPlane < ring.r) {
      const centre = 1 - inPlane / ring.r; // 1 = dead centre
      const points = Math.round(400 + centre * 600);
      ring.passed = true;
      state.nextRing += 1;
      state.ringScore += points;
      state.bestRingCentre = Math.max(state.bestRingCentre, centre);
      events.push('ring');
      burst(state, ring.x, ring.z, ring.alt, centre > 0.8 ? '#ffd34d' : '#3fd8c8');
      say(state, centre > 0.8
        ? `Dead centre! +${points}`
        : `Ring ${ring.index + 1} threaded +${points}`, centre > 0.8);
      if (state.nextRing >= state.rings.length) {
        say(state, 'Course complete — bring her home to runway 36', true);
      }
    }
  }

  updateParticles(state, dt);
  state.score = state.ringScore + (state.landing ? state.landing.points : 0);
  return events;
}

function crashReason(state, onStrip) {
  const p = state.plane;
  if (!p.gear) return 'Gear up! The belly met the ground first.';
  if (p.vspeed <= -7) return 'You arrived far too fast vertically.';
  if (Math.abs(p.roll) >= 0.5) return 'A wingtip dug in.';
  if (onStrip) return 'Off the centreline and out of luck.';
  return 'The valley floor is unforgiving.';
}

// Landing grade: softness, centreline, alignment and where on the strip the
// wheels kissed. A greaser on the numbers is worth a fortune of points.
function gradeLanding(state, roughField = false) {
  const p = state.plane;
  const softness = clamp(1 - Math.abs(p.vspeed) / 3.4, 0, 1);
  const centreline = clamp(1 - Math.abs(p.x) / (RUNWAY.width / 2), 0, 1);
  const alignment = clamp(1 - Math.abs(wrapAngle(p.heading)) / 0.32, 0, 1);
  const touchdownZ = p.z + RUNWAY.length / 2; // metres past the threshold
  const spot = clamp(1 - Math.abs(touchdownZ - 320) / 900, 0, 1);
  let points = Math.round(600 * softness + 500 * centreline + 300 * alignment + 400 * spot);
  if (roughField) points = Math.round(points * 0.25);
  const grade = roughField ? 'Rough field arrival'
    : softness > 0.85 && centreline > 0.8 ? 'Greaser! Butter-smooth'
    : softness > 0.6 ? 'A tidy arrival'
    : softness > 0.35 ? 'Firm, but honest'
    : 'Carrier-style thump';
  state.landing = {
    points, grade, softness, centreline, alignment, spot, roughField,
    vspeedFpm: Math.round(p.vspeed * 196.85),
    offsetM: Math.round(p.x),
  };
  say(state, `${grade} — landing +${points}`, true);
  // Tyre smoke at the mains.
  for (let i = 0; i < 16; i++) {
    state.particles.push({
      x: p.x + (Math.random() - 0.5) * 6, z: p.z + (Math.random() - 0.5) * 6,
      alt: p.alt - 1, vx: (Math.random() - 0.5) * 4, vz: -Math.sin(p.heading) * 6,
      valt: 1 + Math.random() * 2, life: 0, maxLife: 1.1 + Math.random(),
      size: 2.5 + Math.random() * 3, color: 'rgba(230,230,235,', kind: 'smoke',
    });
  }
}

// Final tally shown on the results screen, stars included.
export function finalScore(state) {
  const ringsDone = state.rings.filter((r) => r.passed).length;
  const timeBonus = state.phase === 'landed' && ringsDone === state.rings.length
    ? Math.max(0, Math.round((state.mission.par - state.time) * 8))
    : 0;
  const total = state.ringScore + (state.landing ? state.landing.points : 0) + timeBonus;
  const maxPossible = state.rings.length * 1000 + 1800 + 600;
  const ratio = total / maxPossible;
  const stars = state.phase !== 'landed' ? 0 : ratio > 0.72 ? 3 : ratio > 0.48 ? 2 : ratio > 0.25 ? 1 : 0;
  return { ringsDone, timeBonus, total, stars };
}

// --------------------------------------------------------------- particles

export function burst(state, x, z, alt, color) {
  for (let i = 0; i < 42; i++) {
    const a = (i / 42) * Math.PI * 2;
    state.particles.push({
      x, z, alt,
      vx: Math.cos(a) * (10 + Math.random() * 16),
      vz: Math.sin(a) * (10 + Math.random() * 16),
      valt: (Math.random() - 0.5) * 14,
      life: 0, maxLife: 0.9 + Math.random() * 0.7,
      size: 1.6 + Math.random() * 2.2, color, kind: 'spark',
    });
  }
}

// Wingtip contrails while manoeuvring hard or in the damp dusk air.
export function emitContrail(state) {
  const p = state.plane;
  if (p.onGround || p.speedKt < 70) return;
  const side = 7.4; // half wingspan, metres
  const rx = Math.cos(p.heading);
  const rz = -Math.sin(p.heading);
  for (const s of [-1, 1]) {
    state.particles.push({
      x: p.x + rx * side * s, z: p.z + rz * side * s, alt: p.alt - 0.4,
      vx: 0, vz: 0, valt: -0.6, life: 0, maxLife: 1.6,
      size: 1.1, color: 'rgba(255,255,255,', kind: 'trail',
    });
  }
  if (state.particles.length > 900) state.particles.splice(0, state.particles.length - 900);
}

function updateParticles(state, dt) {
  const list = state.particles;
  for (let i = list.length - 1; i >= 0; i--) {
    const pt = list[i];
    pt.life += dt;
    if (pt.life >= pt.maxLife) { list.splice(i, 1); continue; }
    pt.x += pt.vx * dt;
    pt.z += pt.vz * dt;
    pt.alt += pt.valt * dt;
    if (pt.kind === 'smoke') pt.size += dt * 5;
    if (pt.kind === 'trail') pt.size += dt * 2.4;
  }
}
