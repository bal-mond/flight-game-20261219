// Aurora Runway — screenshot scenes behind ?shot=cover|rings|final|title.
//
// Each scene poses the real world in a moment worth photographing: the
// cover is a banked chase view with the gold hoop ahead and the town
// glowing below; rings is the cockpit threading a hoop over the lake;
// final is short final to runway 36 with the approach ladder lit; title is
// the menu over a circling aeroplane. Poses are fixed, so every render of
// the same scene is the same frame the game's own code draws.

import { deg2rad } from './config.js';
import { createWorld } from './world.js';

function pose(state, { x, z, alt, headingDeg, pitch = 0.02, roll = 0, speedKt = 116, throttle = 0.64, gear = true, flaps = false, camera = 'chase', nextRing = 0, score = 0, time = 64 }) {
  const p = state.plane;
  p.x = x; p.z = z; p.alt = alt;
  p.heading = deg2rad(headingDeg);
  p.pitch = pitch;
  p.roll = roll;
  p.speedKt = speedKt;
  p.throttle = throttle;
  p.vspeed = Math.sin(pitch) * speedKt * 0.47;
  p.gear = gear;
  p.flaps = flaps;
  p.onGround = false;
  p.stalled = false;
  p.propAngle = 0.7;
  state.camera = camera;
  state.nextRing = nextRing;
  state.rings.forEach((ring, i) => { ring.passed = i < nextRing; });
  state.ringScore = score;
  state.score = score;
  state.time = time;
  state.message = '';
  state.banner = '';
  state.particles = [];
  return state;
}

/**
 * Build the named scene. Returns { state, screen, selectedMission } ready
 * for the renderer, or null when the name is not a screenshot scene.
 */
export function stageShot(name) {
  if (name === 'cover') {
    // Banked toward ring 2 over Aurora Flats, aurora overhead, lake and
    // snow ridge in frame, every instrument lit.
    const state = pose(createWorld(0), {
      x: 420, z: -1180, alt: 615, headingDeg: 38, pitch: 0.045, roll: 0.34,
      speedKt: 118, throttle: 0.68, gear: false, nextRing: 1, score: 940, time: 47,
    });
    state.message = 'Ring 1 threaded +940';
    state.messageT = 3;
    return { state, screen: 'fly', selectedMission: 0 };
  }
  if (name === 'rings') {
    // Cockpit view on the slalom, hoop dead ahead over the river bend.
    const state = pose(createWorld(1), {
      x: 1560, z: -640, alt: 495, headingDeg: 24, pitch: 0.01, roll: -0.14,
      speedKt: 121, throttle: 0.71, gear: false, camera: 'cockpit',
      nextRing: 2, score: 1750, time: 83,
    });
    return { state, screen: 'fly', selectedMission: 1 };
  }
  if (name === 'final') {
    // Short final: gear and flaps down, approach lights and PAPI ahead,
    // the 36 painted large, town lights off the right wing.
    const state = pose(createWorld(0), {
      x: -30, z: -1980, alt: 102, headingDeg: 2.5, pitch: -0.055, roll: 0.05,
      speedKt: 74, throttle: 0.34, gear: true, flaps: true,
      nextRing: 8, score: 6840, time: 138,
    });
    state.message = 'Course complete — bring her home to runway 36';
    state.messageT = 3;
    return { state, screen: 'fly', selectedMission: 0 };
  }
  if (name === 'title') {
    const state = pose(createWorld(0), {
      x: -1250, z: -1750, alt: 660, headingDeg: 52, pitch: 0.03, roll: 0.3,
      speedKt: 112, throttle: 0.62, gear: false, nextRing: 0, score: 0, time: 0,
    });
    return { state, screen: 'title', selectedMission: 0 };
  }
  return null;
}
