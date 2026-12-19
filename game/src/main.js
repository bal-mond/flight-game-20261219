// Aurora Runway — game loop and screen flow.
//
// Title (with the aeroplane circling the valley behind the menu), flight,
// pause and results. The simulation steps in fixed slices so handling feels
// the same on any refresh rate; events from the world become engine notes,
// chimes and screen changes here. Best scores live in localStorage.

import { FlightAudio } from './audio.js';
import { clamp, wrapAngle } from './config.js';
import { FlightInput } from './input.js';
import { render, resultsLayout, titleLayout } from './render.js';
import { stageShot } from './shots.js';
import { createWorld, emitContrail, finalScore, stepWorld } from './world.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = new FlightAudio();

let w = 1280;
let h = 800;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  w = window.innerWidth;
  h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

// Best score per mission, kept between visits.
const best = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem('aurora-runway-best') || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch { return []; }
})();
function saveBest(missionIndex, total) {
  if (!best[missionIndex] || total > best[missionIndex]) {
    best[missionIndex] = total;
    try { localStorage.setItem('aurora-runway-best', JSON.stringify(best)); } catch { /* private mode */ }
  }
}

// A screenshot pose (?shot=cover etc.) freezes the world in that scene.
const params = new URLSearchParams(location.search);
const shot = stageShot(params.get('shot'));

let screen = 'title'; // title | fly | pause | results
let selectedMission = 0;
let state = createWorld(0);
let resultsAt = 0;
let stallBeepAt = 0;
let trailAt = 0;

if (shot) {
  state = shot.state;
  screen = shot.screen;
  selectedMission = shot.selectedMission;
} else {
  // Title backdrop: the tourer circling south of the field, banked gently,
  // so the menu opens on a living valley rather than a still.
  const p = state.plane;
  p.x = -1250; p.z = -1750; p.alt = 660;
  p.heading = 0.9; p.roll = 0.3; p.pitch = 0.03;
  p.gear = false; p.speedKt = 112; p.throttle = 0.62;
}

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function startMission(index) {
  selectedMission = index;
  state = createWorld(index);
  screen = 'fly';
  audio.ensure();
  audio.click();
  announce(`${state.mission.name}: fly through ${state.rings.length} rings, then land on runway 36.`);
}

function toTitle() {
  screen = 'title';
  state = createWorld(selectedMission);
  const p = state.plane;
  p.x = -1250; p.z = -1750; p.alt = 660;
  p.heading = 0.9; p.roll = 0.3; p.pitch = 0.03;
  p.gear = false; p.speedKt = 112; p.throttle = 0.62;
  audio.setFlight(0, 0, false);
}

const inRect = (px, py, rect) => px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;

function onAction(action, data) {
  if (shot) return; // screenshot poses never move
  audio.ensure();
  if (screen === 'title') {
    if (action.startsWith('mission')) {
      selectedMission = Number(action.slice(-1));
      audio.click();
    } else if (action === 'confirm') startMission(selectedMission);
    else if (action === 'click') {
      const layout = titleLayout(w, h);
      const px = data.x * w;
      const py = data.y * h;
      layout.cards.forEach((card, i) => {
        if (inRect(px, py, card)) {
          if (selectedMission === i) startMission(i);
          else { selectedMission = i; audio.click(); }
        }
      });
      if (inRect(px, py, layout.fly)) startMission(selectedMission);
    }
    return;
  }
  if (screen === 'results') {
    if (action === 'restart' || action === 'confirm') startMission(state.missionIndex);
    else if (action === 'pause') toTitle();
    else if (action === 'click') {
      const layout = resultsLayout(w, h);
      const px = data.x * w;
      const py = data.y * h;
      if (inRect(px, py, layout.again)) startMission(state.missionIndex);
      if (inRect(px, py, layout.title)) toTitle();
    }
    return;
  }
  // Flying or paused.
  const p = state.plane;
  switch (action) {
    case 'pause':
      screen = screen === 'pause' ? 'fly' : 'pause';
      audio.setFlight(p.throttle, p.speedKt, screen === 'fly');
      break;
    case 'restart':
      startMission(state.missionIndex);
      break;
    case 'mute': {
      const muted = audio.toggleMute();
      state.message = muted ? 'Sound off' : 'Sound on';
      state.messageT = 1.6;
      break;
    }
    case 'flaps':
      if (screen === 'fly') {
        p.flaps = !p.flaps;
        state.message = p.flaps ? 'Flaps down' : 'Flaps up';
        state.messageT = 1.6;
        audio.gearClunk();
      }
      break;
    case 'gear':
      if (screen === 'fly' && !p.onGround) {
        p.gear = !p.gear;
        state.message = p.gear ? 'Gear down — three greens' : 'Gear up';
        state.messageT = 1.6;
        audio.gearClunk();
      }
      break;
    case 'camera':
      state.camera = state.camera === 'chase' ? 'cockpit' : 'chase';
      state.message = state.camera === 'cockpit' ? 'Cockpit view' : 'Chase view';
      state.messageT = 1.4;
      break;
    case 'fullThrottle':
      p.throttle = 1;
      break;
    case 'idleThrottle':
      p.throttle = 0;
      break;
    default:
      break;
  }
}

const input = new FlightInput(canvas, onAction);

// The title-screen aeroplane flies a lazy circle; no physics, no crashing
// into the menu.
function stepTitleBackdrop(dt, t) {
  const p = state.plane;
  const centreX = 150;
  const centreZ = -650;
  const radius = 1750;
  const angle = Math.atan2(p.x - centreX, p.z - centreZ) + dt * 0.052;
  p.x = centreX + Math.sin(angle) * radius;
  p.z = centreZ + Math.cos(angle) * radius;
  p.alt = 640 + Math.sin(t * 0.24) * 46;
  p.heading = wrapAngle(angle + Math.PI / 2 + 0.12);
  p.roll = 0.3 + Math.sin(t * 0.4) * 0.05;
  p.pitch = 0.03;
  p.propAngle = (p.propAngle + dt * 34) % (Math.PI * 2);
}

function handleEvents(events, now) {
  for (const event of events) {
    if (event === 'ring') {
      audio.ring(state.bestRingCentre);
      announce(`Ring threaded. ${state.rings.length - state.nextRing} to go.`);
    } else if (event === 'stall') {
      audio.stallBeep();
      stallBeepAt = now;
    } else if (event === 'touchdown') {
      audio.touchdown(state.landing ? state.landing.softness : 0.3);
    } else if (event === 'takeoff') {
      audio.click();
    } else if (event === 'crash') {
      audio.crash();
      audio.setFlight(0, 0, false);
      resultsAt = now + 1.5;
      announce('The aeroplane is down. Press R to fly again.');
    } else if (event === 'landed') {
      const fin = finalScore(state);
      saveBest(state.missionIndex, fin.total);
      audio.fanfare(fin.stars);
      audio.setFlight(0, 0, false);
      resultsAt = now + 1.1;
      announce(`Mission complete. Score ${fin.total}.`);
    }
  }
}

let last = performance.now();
let accumulator = 0;
const STEP = 1 / 120;

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  let dt = Math.min(0.1, (nowMs - last) / 1000);
  last = nowMs;
  if (shot) dt = 0;

  if (screen === 'title' && !shot) stepTitleBackdrop(dt, now);

  if (screen === 'fly' && !shot) {
    accumulator += dt;
    const stick = input.poll();
    let guard = 0;
    while (accumulator >= STEP && guard < 24) {
      const events = stepWorld(state, stick, STEP);
      handleEvents(events, now);
      accumulator -= STEP;
      guard += 1;
      if (state.phase !== 'fly') { accumulator = 0; break; }
    }
    // Contrails while pulling g in the damp dusk.
    if (now - trailAt > 0.05 && Math.abs(state.plane.roll) > 0.32) {
      emitContrail(state);
      trailAt = now;
    }
    if (state.plane.stalled && now - stallBeepAt > 0.85) {
      audio.stallBeep();
      stallBeepAt = now;
    }
    audio.setFlight(state.plane.throttle, state.plane.speedKt, state.phase === 'fly');
    if (state.phase !== 'fly' && resultsAt && now >= resultsAt) {
      screen = 'results';
      resultsAt = 0;
    }
  }

  render(ctx, {
    state,
    screen: shot ? shot.screen : screen,
    w,
    h,
    t: shot ? 12.4 : now,
    selectedMission,
    best,
  });
  void clamp;
}

requestAnimationFrame(frame);
