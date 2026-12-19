// Aurora Runway — rendering.
//
// A small software 3D pipeline on Canvas 2D: a chase or cockpit camera, a
// heightfield terrain mesh built fresh each frame from terrainHeight(),
// projected runway markings, glowing ring hoops, the town, pine forest and
// cloud puffs, all fogged toward a dusk horizon under aurora ribbons. The
// aeroplane is drawn as layered vector shapes; the HUD is a proper little
// instrument panel — attitude ball, airspeed and altimeter dials, compass
// tape, throttle, minimap and waypoint guidance.

import {
  CONTROLS, GAME_NAME, GAME_TAGLINE, MISSIONS, PALETTE, RUNWAY, cellHash,
  clamp, lerp, mToFt, rad2deg, wrapAngle,
} from './config.js';
import { SCENERY, WATER_Y, finalScore, objective, terrainHeight } from './world.js';

const FONT = '"Avenir Next", "Segoe UI", system-ui, -apple-system, sans-serif';
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ camera

function makeCamera(state) {
  const p = state.plane;
  const fwdX = Math.sin(p.heading);
  const fwdZ = Math.cos(p.heading);
  if (state.camera === 'cockpit') {
    return {
      x: p.x + fwdX * 2.2, z: p.z + fwdZ * 2.2, alt: p.alt + 1.35,
      heading: p.heading, pitch: p.pitch * 0.82 - 0.015, roll: p.roll * 0.92,
    };
  }
  // Chase: behind and above, looking slightly down the nose. The camera
  // takes up part of the bank so the world tilts and the plane banks
  // against it, the way a chase plane's footage looks.
  return {
    x: p.x - fwdX * 41, z: p.z - fwdZ * 41, alt: p.alt + 12.5,
    heading: p.heading, pitch: p.pitch * 0.48 - 0.105, roll: p.roll * 0.42,
  };
}

// A projector closure for one frame: world point -> screen point + depth.
function makeProjector(cam, w, h, shake, t) {
  const f = h * 0.96;
  const cx = w / 2;
  const cy = h * 0.47;
  const sinH = Math.sin(cam.heading);
  const cosH = Math.cos(cam.heading);
  const sinP = Math.sin(cam.pitch);
  const cosP = Math.cos(cam.pitch);
  const rollA = -cam.roll;
  const cosR = Math.cos(rollA);
  const sinR = Math.sin(rollA);
  const shakeX = shake > 0 ? Math.sin(t * 61) * shake * 5 : 0;
  const shakeY = shake > 0 ? Math.cos(t * 53) * shake * 4 : 0;
  return (x, z, alt) => {
    const dx = x - cam.x;
    const dz = z - cam.z;
    const dy = alt - cam.alt;
    const xc = dx * cosH - dz * sinH;
    const zc0 = dx * sinH + dz * cosH;
    const yc = dy * cosP - zc0 * sinP;
    const zc = zc0 * cosP + dy * sinP;
    if (zc < 1.5) return null;
    const sx = cx + (xc / zc) * f;
    const sy = cy - (yc / zc) * f;
    const ox = sx - cx;
    const oy = sy - cy;
    return {
      x: cx + ox * cosR - oy * sinR + shakeX,
      y: cy + ox * sinR + oy * cosR + shakeY,
      depth: zc,
      scale: f / zc, // pixels per metre at this depth
    };
  };
}

// --------------------------------------------------------------------- sky

function drawSky(ctx, cam, w, h, t) {
  const horizonY = h * (0.47 + Math.tan(-cam.pitch) * 0.96);
  const grad = ctx.createLinearGradient(0, 0, 0, Math.max(horizonY, h * 0.4));
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.42, PALETTE.skyMid);
  grad.addColorStop(0.78, PALETTE.skyLow);
  grad.addColorStop(1, PALETTE.horizon);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars fading in overhead, fixed to the world so turning sweeps them by.
  for (const star of SCENERY.stars) {
    const rel = wrapAngle(star.a - cam.heading);
    if (Math.abs(rel) > 1.25) continue;
    const sx = w / 2 + Math.tan(rel) * h * 0.96;
    const sy = horizonY - star.e * h * 0.72 + cam.pitch * h * 0.4;
    if (sy < 0 || sy > horizonY - 30) continue;
    const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * (0.6 + star.s) + star.s * 40));
    ctx.fillStyle = `rgba(235,242,255,${(0.25 + star.e * 0.65) * tw})`;
    const r = star.s > 0.92 ? 1.7 : 1.05;
    ctx.fillRect(sx - r / 2, sy - r / 2, r, r);
  }

  // The low sun, west-northwest, with a broad warm glow.
  const sunRel = wrapAngle(-1.05 - cam.heading);
  if (Math.abs(sunRel) < 1.35) {
    const sx = w / 2 + Math.tan(sunRel) * h * 0.96;
    const sy = horizonY - h * 0.055 + cam.pitch * h * 0.35;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, h * 0.62);
    glow.addColorStop(0, 'rgba(255,214,150,0.85)');
    glow.addColorStop(0.14, 'rgba(255,176,102,0.42)');
    glow.addColorStop(0.5, 'rgba(244,140,90,0.13)');
    glow.addColorStop(1, 'rgba(244,140,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(sx, sy, h * 0.033, 0, TAU);
    ctx.fillStyle = PALETTE.sun;
    ctx.fill();
  }

  // Aurora ribbons: three slow sine curtains in the northern sky.
  const northRel = wrapAngle(0.25 - cam.heading);
  const auroraStrength = clamp(1.15 - Math.abs(northRel) / 1.5, 0.12, 1);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let band = 0; band < 3; band++) {
    const baseY = h * (0.1 + band * 0.075) + cam.pitch * h * 0.3;
    const amp = h * (0.045 + band * 0.02);
    const colour = band === 1 ? PALETTE.auroraB : PALETTE.auroraA;
    const gradA = ctx.createLinearGradient(0, baseY - amp, 0, baseY + h * 0.2);
    gradA.addColorStop(0, `${colour}0)`);
    gradA.addColorStop(0.35, `${colour}${0.17 * auroraStrength})`);
    gradA.addColorStop(1, `${colour}0)`);
    ctx.fillStyle = gradA;
    ctx.beginPath();
    for (let x = -40; x <= w + 40; x += 26) {
      const y = baseY
        + Math.sin(x / (w * 0.34) + t * 0.11 + band * 1.7) * amp
        + Math.sin(x / (w * 0.13) - t * 0.07 + band) * amp * 0.45;
      if (x === -40) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    for (let x = w + 40; x >= -40; x -= 26) {
      const y = baseY + h * (0.13 + band * 0.03)
        + Math.sin(x / (w * 0.34) + t * 0.11 + band * 1.7) * amp
        + Math.sin(x / (w * 0.11) - t * 0.09) * amp * 0.7;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  return horizonY;
}

// ----------------------------------------------------------------- terrain

function terrainColour(x, z, hgt, slope, shade, fogT) {
  let c;
  if (hgt < WATER_Y + 1.2) {
    c = PALETTE.water;
    // Sun glints scattered on the lake and river.
    if (cellHash(Math.floor(x / 90), Math.floor(z / 90)) > 0.86) c = PALETTE.waterGlint;
  } else if (hgt < 11) c = PALETTE.shore;
  else if (hgt > 465) c = PALETTE.snow;
  else if (hgt > 410 || slope > 62) c = slope > 95 ? PALETTE.rockDark : PALETTE.rock;
  else if (hgt > 300) c = cellHash(Math.floor(x / 260), Math.floor(z / 260)) > 0.5
    ? PALETTE.forest : PALETTE.rock;
  else if (hgt > 120) c = cellHash(Math.floor(x / 300), Math.floor(z / 300)) > 0.34
    ? PALETTE.forest : PALETTE.meadow;
  else {
    // Patchwork valley fields, each 340 m parcel its own crop colour.
    const pick = cellHash(Math.floor(x / 270), Math.floor(z / 270));
    c = pick < 0.3 ? PALETTE.fieldA : pick < 0.55 ? PALETTE.fieldB
      : pick < 0.8 ? PALETTE.fieldC : PALETTE.fieldD;
    if (slope > 30) c = PALETTE.forest;
  }
  const fog = PALETTE.horizonRgb;
  const r = Math.round(lerp(c[0] * shade, fog[0], fogT));
  const g = Math.round(lerp(c[1] * shade, fog[1], fogT));
  const b = Math.round(lerp(c[2] * shade, fog[2], fogT));
  return `rgb(${r},${g},${b})`;
}

// The heightfield mesh: rows of ground points fanning out ahead of the
// camera, drawn far to near so ridges occlude valleys correctly.
function drawTerrain(ctx, cam, project, w, h) {
  const rows = [];
  for (let d = 46; d < 7600; d *= 1.132) rows.push(d);
  const cols = 45;
  const fwdX = Math.sin(cam.heading);
  const fwdZ = Math.cos(cam.heading);
  const rightX = Math.cos(cam.heading);
  const rightZ = -Math.sin(cam.heading);
  const grid = rows.map((d) => {
    const row = [];
    for (let i = 0; i < cols; i++) {
      const lat = ((i / (cols - 1)) * 2 - 1) * d * 1.3;
      const x = cam.x + fwdX * d + rightX * lat;
      const z = cam.z + fwdZ * d + rightZ * lat;
      const hgt = terrainHeight(x, z);
      row.push({ x, z, hgt: Math.max(hgt, WATER_Y), raw: hgt, pt: project(x, z, Math.max(hgt, WATER_Y)), d });
    }
    return row;
  });
  for (let r = grid.length - 2; r >= 0; r--) {
    const far = grid[r + 1];
    const near = grid[r];
    const fogT = clamp(1 - Math.exp(-near[22].d / 4600), 0, 0.52);
    for (let i = 0; i < cols - 1; i++) {
      const a = near[i];
      const b = near[i + 1];
      const c = far[i + 1];
      const d = far[i];
      if (!a.pt || !b.pt || !c.pt || !d.pt) continue;
      // Skip quads wholly off the sides of the screen.
      if (Math.max(a.pt.x, b.pt.x, c.pt.x, d.pt.x) < -30) continue;
      if (Math.min(a.pt.x, b.pt.x, c.pt.x, d.pt.x) > w + 30) continue;
      const avgH = (a.raw + b.raw + c.raw + d.raw) / 4;
      const slope = Math.max(a.raw, b.raw, c.raw, d.raw) - Math.min(a.raw, b.raw, c.raw, d.raw);
      const shade = clamp(0.9 + ((b.raw + c.raw) - (a.raw + d.raw)) / 230, 0.72, 1.09);
      ctx.fillStyle = terrainColour((a.x + c.x) / 2, (a.z + c.z) / 2, avgH, slope, shade, fogT);
      ctx.beginPath();
      ctx.moveTo(a.pt.x, a.pt.y);
      ctx.lineTo(b.pt.x, b.pt.y);
      ctx.lineTo(c.pt.x, c.pt.y);
      ctx.lineTo(d.pt.x, d.pt.y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

// ------------------------------------------------------------------ runway

function quad(ctx, project, corners, fill) {
  const pts = corners.map(([x, z, alt = 0.4]) => project(x, z, alt));
  if (pts.some((p) => !p)) return false;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
  return true;
}

function glowDot(ctx, pt, radius, colour, alpha = 1) {
  if (!pt) return;
  const r = Math.max(1.1, radius);
  const grad = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r * 3.2);
  grad.addColorStop(0, colour);
  grad.addColorStop(0.35, colour);
  grad.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, r * 3.2, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawRunway(ctx, state, project, t) {
  const half = RUNWAY.width / 2;
  const halfL = RUNWAY.length / 2;
  // Apron and taxiway west of the strip.
  quad(ctx, project, [[-430, 560], [-70, 560], [-70, -320], [-430, -320]], '#4a4f5c');
  quad(ctx, project, [[-70, 130], [-half, 130], [-half, 40], [-70, 40]], '#525866');
  // The strip itself, in segments so the far end fogs naturally.
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const z0 = -halfL + (i / segs) * RUNWAY.length;
    const z1 = -halfL + ((i + 1) / segs) * RUNWAY.length;
    const tone = i % 2 ? '#3c414e' : '#424755';
    quad(ctx, project, [[-half, z0], [half, z0], [half, z1], [-half, z1]], tone);
  }
  // Edge lines.
  for (const side of [-1, 1]) {
    quad(ctx, project, [
      [side * (half - 2.2), -halfL], [side * half, -halfL],
      [side * half, halfL], [side * (half - 2.2), halfL],
    ], 'rgba(240,244,250,0.92)');
  }
  // Centreline dashes.
  for (let z = -halfL + 90; z < halfL - 90; z += 120) {
    quad(ctx, project, [[-1.1, z], [1.1, z], [1.1, z + 56], [-1.1, z + 56]], 'rgba(245,248,252,0.95)');
  }
  // Threshold piano keys at both ends.
  for (const end of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = -half + 6 + i * ((RUNWAY.width - 12) / 6);
      const zNear = end * halfL - end * 12;
      const zFar = end * halfL - end * 78;
      quad(ctx, project, [[x, zNear], [x + 5.4, zNear], [x + 5.4, zFar], [x, zFar]], 'rgba(245,248,252,0.95)');
    }
    // Touchdown zone bars.
    for (const dz of [210, 330]) {
      for (const side of [-1, 1]) {
        const z = end * halfL - end * dz;
        quad(ctx, project, [
          [side * 9, z], [side * 17, z], [side * 17, z - end * 46], [side * 9, z - end * 46],
        ], 'rgba(245,248,252,0.85)');
      }
    }
  }
  // The big 36, painted for the northbound arrival.
  const numPt = project(0, -halfL + 150, 0.5);
  if (numPt && numPt.depth < 2600) {
    ctx.save();
    ctx.translate(numPt.x, numPt.y);
    const rel = wrapAngle(0 - state.plane.heading);
    ctx.rotate(clamp(rel, -0.6, 0.6) * 0.7);
    ctx.scale(1, 0.42); // foreshortened paint
    ctx.font = `800 ${Math.max(9, 30 * numPt.scale)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(245,248,252,0.92)';
    ctx.fillText('36', 0, 0);
    ctx.restore();
  }
  // Edge lights and the approach light ladder south of the threshold.
  for (let z = -halfL; z <= halfL; z += 158) {
    for (const side of [-1, 1]) {
      const pt = project(side * (half + 4), z, 1.2);
      if (pt && pt.depth < 5200) glowDot(ctx, pt, 1.5 * pt.scale, 'rgba(255,205,120,0.95)');
    }
  }
  for (let i = 1; i <= 9; i++) {
    const z = -halfL - i * 120;
    const pt = project(0, z, 1.4);
    if (pt && pt.depth < 5200) {
      const chase = 0.55 + 0.45 * Math.sin(t * 5 - i * 0.9); // sequenced flashers
      glowDot(ctx, pt, 2.1 * pt.scale, 'rgba(255,240,205,1)', chase);
    }
    if (i === 4) { // crossbar
      for (const dx of [-26, -13, 13, 26]) {
        const cpt = project(dx, z, 1.4);
        if (cpt && cpt.depth < 5200) glowDot(ctx, cpt, 1.5 * cpt.scale, 'rgba(255,240,205,0.95)');
      }
    }
  }
  // PAPI glidepath lights left of the touchdown zone: white = high,
  // red = low, two and two = on the three-degree slope.
  const p = state.plane;
  const distToThreshold = Math.max(60, -halfL - p.z + 320);
  const idealAlt = Math.tan(0.0524) * distToThreshold;
  const dev = p.alt - idealAlt;
  for (let i = 0; i < 4; i++) {
    const pt = project(-half - 16 - i * 9, -halfL + 320, 1.6);
    if (pt && pt.depth < 4200) {
      const white = dev > (1.5 - i) * 16;
      glowDot(ctx, pt, 2 * pt.scale, white ? 'rgba(255,252,240,1)' : 'rgba(255,64,54,1)');
    }
  }
  // Windsock by the apron, streaming in the valley breeze.
  const base = project(-150, -60, 0);
  const top = project(-150, -60, 11);
  if (base && top && base.depth < 2600) {
    ctx.strokeStyle = 'rgba(220,228,240,0.9)';
    ctx.lineWidth = Math.max(1, 0.5 * base.scale);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
    const wave = Math.sin(t * 2.6) * 0.16;
    const tip = project(-150 + Math.cos(wave) * 8.5, -60 + Math.sin(wave) * 8.5 - 2, 10.2);
    if (tip) {
      ctx.strokeStyle = '#ff7a2f';
      ctx.lineWidth = Math.max(1.6, 1.7 * base.scale);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    }
  }
}

// -------------------------------------------------------------------- rings

function drawRings(ctx, state, project, t) {
  // Faint course line threading the remaining hoops.
  ctx.save();
  ctx.strokeStyle = 'rgba(120,225,215,0.28)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([3, 9]);
  ctx.beginPath();
  let started = false;
  for (let i = state.nextRing; i < state.rings.length; i++) {
    const r = state.rings[i];
    const pt = project(r.x, r.z, r.alt);
    if (!pt) { started = false; continue; }
    if (!started) { ctx.moveTo(pt.x, pt.y); started = true; } else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
  ctx.restore();

  // Far rings first so the next hoop glows on top.
  const order = state.rings
    .map((r, i) => ({ r, i, d: Math.hypot(r.x - state.plane.x, r.z - state.plane.z) }))
    .sort((a, b) => b.d - a.d);
  for (const { r, i } of order) {
    if (r.passed) continue;
    const centre = project(r.x, r.z, r.alt);
    if (!centre || centre.depth > 9000) continue;
    const isNext = i === state.nextRing;
    const pulse = isNext ? 0.82 + 0.18 * Math.sin(t * 4.2) : 1;
    const colour = isNext ? PALETTE.ringNext : PALETTE.ringLater;
    const alpha = (isNext ? 1 : 0.5) * pulse;
    // Hoop points in the ring's own plane.
    const rightX = Math.cos(r.heading);
    const rightZ = -Math.sin(r.heading);
    const pts = [];
    for (let k = 0; k <= 44; k++) {
      const a = (k / 44) * TAU;
      const px = r.x + rightX * Math.cos(a) * r.r;
      const pz = r.z + rightZ * Math.cos(a) * r.r;
      const palt = r.alt + Math.sin(a) * r.r;
      pts.push(project(px, pz, palt));
    }
    if (pts.some((pt) => !pt)) continue;
    // Translucent membrane so the hoop reads as a target, not a wire.
    ctx.save();
    ctx.globalAlpha = isNext ? 0.1 : 0.045;
    ctx.fillStyle = colour;
    ctx.beginPath();
    pts.forEach((pt, k) => (k === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    const width = clamp(r.r * centre.scale * 0.075, 1.6, 13);
    for (const [mul, a] of [[3.4, 0.16], [1.7, 0.34], [1, 0.95]]) {
      ctx.save();
      ctx.globalAlpha = alpha * a;
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * mul;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((pt, k) => (k === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
    // Orbiting sparkles on the next hoop.
    if (isNext && centre.depth < 3200) {
      for (let k = 0; k < 5; k++) {
        const a = t * 1.7 + (k / 5) * TAU;
        const pt = project(
          r.x + rightX * Math.cos(a) * r.r,
          r.z + rightZ * Math.cos(a) * r.r,
          r.alt + Math.sin(a) * r.r,
        );
        if (pt) glowDot(ctx, pt, 2.4 * pt.scale, 'rgba(255,230,160,1)', 0.95);
      }
      // A pillar of light to the ground so the target is findable.
      const foot = project(r.x, r.z, terrainHeight(r.x, r.z));
      if (foot) {
        const grad = ctx.createLinearGradient(centre.x, centre.y, foot.x, foot.y);
        grad.addColorStop(0, 'rgba(255,211,77,0.34)');
        grad.addColorStop(1, 'rgba(255,211,77,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = clamp(3.2 * centre.scale, 1.5, 9);
        ctx.beginPath(); ctx.moveTo(centre.x, centre.y); ctx.lineTo(foot.x, foot.y); ctx.stroke();
      }
    }
  }
}

// ------------------------------------------------------------------ scenery

function drawScenery(ctx, state, project, w, h, t) {
  const p = state.plane;
  const items = [];
  for (const b of SCENERY.buildings) {
    const d = Math.hypot(b.x - p.x, b.z - p.z);
    if (d < 4600) items.push({ kind: 'building', o: b, d });
  }
  for (const tree of SCENERY.trees) {
    const d = Math.hypot(tree.x - p.x, tree.z - p.z);
    if (d < 2500) items.push({ kind: 'tree', o: tree, d });
  }
  items.sort((a, b) => b.d - a.d);
  for (const item of items) {
    if (item.kind === 'tree') drawTree(ctx, item.o, project);
    else drawBuilding(ctx, item.o, project, t);
  }
  // Cloud puffs, far to near, drifting slowly east.
  const drift = (t * 7) % 14000;
  const clouds = SCENERY.clouds
    .map((c) => {
      let x = c.x + drift;
      if (x > 7000) x -= 14000;
      return { ...c, x, d: Math.hypot(x - p.x, c.z - p.z) };
    })
    .filter((c) => c.d < 9500)
    .sort((a, b) => b.d - a.d);
  for (const cloud of clouds) {
    const pt = project(cloud.x, cloud.z, cloud.alt);
    if (!pt) continue;
    const rPx = cloud.r * pt.scale;
    if (rPx < 6 || pt.x < -rPx * 2 || pt.x > w + rPx * 2) continue;
    for (let i = 0; i < cloud.puffs; i++) {
      const off = (cellHash(Math.floor(cloud.seed * 10), i) - 0.5) * rPx * 1.5;
      const offY = (cellHash(i, Math.floor(cloud.seed * 7)) - 0.5) * rPx * 0.34;
      const pr = rPx * (0.42 + cellHash(i * 3, Math.floor(cloud.seed)) * 0.4);
      const grad = ctx.createRadialGradient(pt.x + off, pt.y + offY - pr * 0.25, 0, pt.x + off, pt.y + offY, pr);
      grad.addColorStop(0, 'rgba(252,240,238,0.25)');
      grad.addColorStop(0.65, 'rgba(238,214,224,0.14)');
      grad.addColorStop(1, 'rgba(230,200,220,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(pt.x + off, pt.y + offY, pr, pr * 0.52, 0, 0, TAU);
      ctx.fill();
    }
  }
  // Flying through a cloud whites the world out for a breath.
  for (const cloud of clouds) {
    if (cloud.d < cloud.r * 0.8 && Math.abs(p.alt - cloud.alt) < 90) {
      ctx.fillStyle = 'rgba(245,240,244,0.42)';
      ctx.fillRect(0, 0, w, h);
      break;
    }
  }
}

function drawTree(ctx, tree, project) {
  const base = project(tree.x, tree.z, tree.h);
  if (!base) return;
  const heightPx = 21 * tree.s * base.scale;
  if (heightPx < 2.2) return;
  const widthPx = heightPx * 0.42;
  const shade = 0.75 + tree.tone * 0.5;
  ctx.fillStyle = `rgb(${Math.round(34 * shade)},${Math.round(74 * shade)},${Math.round(50 * shade)})`;
  for (const [fy, fw] of [[0, 1], [0.42, 0.72], [0.72, 0.44]]) {
    ctx.beginPath();
    ctx.moveTo(base.x - widthPx * fw, base.y - heightPx * fy);
    ctx.lineTo(base.x + widthPx * fw, base.y - heightPx * fy);
    ctx.lineTo(base.x, base.y - heightPx * (fy + 0.52));
    ctx.closePath();
    ctx.fill();
  }
}

function drawBuilding(ctx, b, project, t) {
  const base = project(b.x, b.z, b.h);
  if (!base) return;
  const wPx = b.w * base.scale;
  const hPx = b.height * base.scale;
  if (wPx < 1.6 || hPx < 1.6) return;
  const tones = ['#8a7466', '#97826e', '#7c7f88', '#8f7a68', '#7e7084'];
  const wall = b.hangar ? '#7d8894' : tones[Math.floor(b.tone * tones.length) % tones.length];
  const x0 = base.x - wPx / 2;
  const y0 = base.y - hPx;
  // Side face, slightly darker, offset for a hint of depth.
  const depthPx = Math.min(wPx * 0.34, b.d * base.scale * 0.5);
  ctx.fillStyle = 'rgba(30,32,44,0.55)';
  ctx.beginPath();
  ctx.moveTo(x0 + wPx, y0);
  ctx.lineTo(x0 + wPx + depthPx, y0 - depthPx * 0.42);
  ctx.lineTo(x0 + wPx + depthPx, base.y - depthPx * 0.42);
  ctx.lineTo(x0 + wPx, base.y);
  ctx.closePath();
  ctx.fill();
  // Front wall with a dusk gradient.
  const grad = ctx.createLinearGradient(0, y0, 0, base.y);
  grad.addColorStop(0, wall);
  grad.addColorStop(1, '#3c3a44');
  ctx.fillStyle = grad;
  ctx.fillRect(x0, y0, wPx, hPx);
  // Roof: pitched for houses, arched for hangars.
  ctx.fillStyle = b.hangar ? '#98a4b0' : '#5d4250';
  ctx.beginPath();
  if (b.hangar) {
    ctx.ellipse(base.x, y0, wPx / 2, hPx * 0.34, 0, Math.PI, 0);
    ctx.closePath();
  } else {
    ctx.moveTo(x0 - wPx * 0.06, y0);
    ctx.lineTo(base.x, y0 - hPx * 0.34);
    ctx.lineTo(x0 + wPx * 1.06, y0);
    ctx.closePath();
  }
  ctx.fill();
  // Lit windows: the town switching its lamps on for the evening.
  if (wPx > 9 && hPx > 9) {
    const cols = clamp(Math.floor(wPx / 11), 1, 7);
    const rows = clamp(Math.floor(hPx / 13), 1, 8);
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const litHash = cellHash(Math.floor(b.x) + i * 13, Math.floor(b.z) + j * 29);
        if (litHash > b.lit) continue;
        const flicker = 0.82 + 0.18 * Math.sin(t * 2 + litHash * 60);
        ctx.fillStyle = `rgba(255,${196 + Math.floor(litHash * 40)},110,${0.92 * flicker})`;
        const wx = x0 + ((i + 0.5) / cols) * wPx;
        const wy = y0 + ((j + 0.55) / rows) * hPx;
        ctx.fillRect(wx - 1.7, wy - 2.3, 3.4, 4.6);
      }
    }
  }
}

function drawParticles(ctx, state, project) {
  for (const pt of state.particles) {
    const s = project(pt.x, pt.z, pt.alt);
    if (!s) continue;
    const lifeT = 1 - pt.life / pt.maxLife;
    const r = Math.max(0.8, pt.size * s.scale);
    if (pt.kind === 'spark') {
      ctx.save();
      ctx.globalAlpha = lifeT;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, TAU);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = `${pt.color}${(pt.kind === 'smoke' ? 0.34 : 0.3) * lifeT})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, TAU);
      ctx.fill();
    }
  }
}

// The aeroplane's shadow, racing over fields and water below.
function drawShadow(ctx, state, project) {
  const p = state.plane;
  const ground = terrainHeight(p.x, p.z);
  const agl = p.alt - ground;
  if (agl > 520) return;
  const pt = project(p.x, p.z, Math.max(ground, WATER_Y) + 0.6);
  if (!pt) return;
  const r = 9 * pt.scale * (1 + agl / 300);
  ctx.save();
  ctx.globalAlpha = clamp(0.34 - agl / 1600, 0.04, 0.34);
  ctx.fillStyle = '#10131f';
  ctx.beginPath();
  ctx.ellipse(pt.x, pt.y, r, r * 0.34, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------- aeroplane

// The crimson tourer from behind and above: cream wings with red tips, a
// glass canopy, striped fuselage, tall tail and a blurred propeller disc.
// `s` is pixels per metre at the plane; the drawing is built in metres.
function drawPlane(ctx, state, cx, cy, s, t) {
  const p = state.plane;
  ctx.save();
  ctx.translate(cx, cy + Math.sin(p.pitch) * -14 * (s / 19));
  ctx.rotate(p.roll * 0.58);
  const m = (v) => v * s;
  const wingY = m(-0.4);
  const halfSpan = m(7.6);

  // Tailplane first (nearest the camera, drawn under the fin).
  ctx.fillStyle = PALETTE.planeCream;
  ctx.beginPath();
  ctx.moveTo(m(-3.1), m(4.6));
  ctx.lineTo(m(-0.5), m(3.7));
  ctx.lineTo(m(0.5), m(3.7));
  ctx.lineTo(m(3.1), m(4.6));
  ctx.lineTo(m(2.7), m(5.3));
  ctx.lineTo(m(-2.7), m(5.3));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.planeRed;
  ctx.fillRect(m(-3.1), m(4.55), m(0.85), m(0.72));
  ctx.fillRect(m(2.25), m(4.55), m(0.85), m(0.72));

  // Main wings with dihedral, red tips and aileron hinge lines.
  for (const side of [-1, 1]) {
    const tipY = wingY - m(0.85);
    const grad = ctx.createLinearGradient(0, wingY, side * halfSpan, tipY);
    grad.addColorStop(0, '#f8efdb');
    grad.addColorStop(0.72, PALETTE.planeCream);
    grad.addColorStop(0.86, PALETTE.planeRed);
    grad.addColorStop(1, '#a32433');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(side * m(0.55), wingY - m(1.05));
    ctx.lineTo(side * halfSpan, tipY - m(0.55));
    ctx.lineTo(side * halfSpan, tipY + m(0.62));
    ctx.lineTo(side * m(0.55), wingY + m(1.15));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(90,50,40,0.4)';
    ctx.lineWidth = Math.max(1, m(0.045));
    ctx.beginPath();
    ctx.moveTo(side * m(3.4), wingY - m(0.18));
    ctx.lineTo(side * m(7.2), tipY + m(0.42));
    ctx.stroke();
    // Flap / aileron deflection hint.
    const defl = p.flaps ? m(0.34) : clamp(p.roll * side, -1, 1) * m(0.16);
    ctx.fillStyle = 'rgba(120,60,50,0.5)';
    ctx.beginPath();
    ctx.moveTo(side * m(1.1), wingY + m(1.02));
    ctx.lineTo(side * m(3.3), wingY + m(0.55) + defl * 0.4);
    ctx.lineTo(side * m(3.3), wingY + m(0.82) + defl);
    ctx.lineTo(side * m(1.1), wingY + m(1.3) + defl * 0.5);
    ctx.closePath();
    ctx.fill();
  }
  // Registration on the right wing.
  ctx.save();
  ctx.translate(m(4.35), wingY - m(0.28));
  ctx.rotate(-0.075);
  ctx.font = `800 ${m(0.78)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(140,32,44,0.88)';
  ctx.fillText('AUR-36', 0, 0);
  ctx.restore();

  // Fuselage: a tapered body from spinner (top) to tail (bottom).
  const body = ctx.createLinearGradient(m(-1.05), 0, m(1.05), 0);
  body.addColorStop(0, '#8e1f2c');
  body.addColorStop(0.32, PALETTE.planeRed);
  body.addColorStop(0.52, '#e0525f');
  body.addColorStop(0.72, PALETTE.planeRed);
  body.addColorStop(1, '#7c1a26');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, m(-4.35));
  ctx.bezierCurveTo(m(1.02), m(-3.9), m(1.12), m(-1.6), m(0.92), m(0.7));
  ctx.bezierCurveTo(m(0.72), m(2.7), m(0.42), m(4.3), m(0.3), m(5.15));
  ctx.lineTo(m(-0.3), m(5.15));
  ctx.bezierCurveTo(m(-0.42), m(4.3), m(-0.72), m(2.7), m(-0.92), m(0.7));
  ctx.bezierCurveTo(m(-1.12), m(-1.6), m(-1.02), m(-3.9), 0, m(-4.35));
  ctx.fill();
  // Cream cheatline down the spine.
  ctx.fillStyle = 'rgba(244,232,212,0.92)';
  ctx.beginPath();
  ctx.moveTo(m(-0.24), m(-3.5));
  ctx.lineTo(m(0.24), m(-3.5));
  ctx.lineTo(m(0.13), m(4.9));
  ctx.lineTo(m(-0.13), m(4.9));
  ctx.closePath();
  ctx.fill();

  // Canopy glass with a dusk reflection and the pilot's headrest.
  const glass = ctx.createLinearGradient(m(-0.72), m(-2.5), m(0.72), m(0.4));
  glass.addColorStop(0, '#bfe0f2');
  glass.addColorStop(0.35, '#4d7ea6');
  glass.addColorStop(0.62, '#274b6e');
  glass.addColorStop(1, '#16283e');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.ellipse(0, m(-1.15), m(0.72), m(1.62), 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,26,40,0.65)';
  ctx.lineWidth = Math.max(1, m(0.07));
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(m(-0.72), m(-0.55));
  ctx.quadraticCurveTo(0, m(-0.28), m(0.72), m(-0.55));
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,235,205,0.55)';
  ctx.beginPath();
  ctx.ellipse(m(-0.3), m(-1.95), m(0.2), m(0.62), 0.35, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#3a2c26';
  ctx.beginPath();
  ctx.ellipse(0, m(0.28), m(0.34), m(0.42), 0, 0, TAU);
  ctx.fill();

  // Vertical fin and rudder, closest to the chase camera.
  const fin = ctx.createLinearGradient(m(-0.4), 0, m(0.4), 0);
  fin.addColorStop(0, '#9c2434');
  fin.addColorStop(0.5, '#d63a49');
  fin.addColorStop(1, '#8e1f2c');
  ctx.fillStyle = fin;
  ctx.beginPath();
  ctx.moveTo(m(-0.16), m(2.9));
  ctx.quadraticCurveTo(m(-0.2), m(4.6), m(-0.34), m(5.55));
  ctx.lineTo(m(0.34), m(5.55));
  ctx.quadraticCurveTo(m(0.2), m(4.6), m(0.16), m(2.9));
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = PALETTE.planeCream;
  ctx.font = `800 ${m(0.52)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(0, m(4.75));
  ctx.fillText('36', 0, 0);
  ctx.restore();

  // Propeller: blurred disc, two blade ghosts and the spinner.
  const propY = m(-4.5);
  ctx.save();
  ctx.globalAlpha = 0.16 + p.throttle * 0.13;
  ctx.fillStyle = '#dfe9f4';
  ctx.beginPath();
  ctx.ellipse(0, propY, m(2.05), m(0.52), 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(0, propY);
  ctx.rotate(p.propAngle);
  ctx.fillStyle = 'rgba(38,34,40,0.72)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * m(1.05), 0, m(1.02), m(0.17), side * 0.1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = PALETTE.planeCream;
  ctx.beginPath();
  ctx.ellipse(0, propY, m(0.34), m(0.44), 0, 0, TAU);
  ctx.fill();

  // Landing gear legs and wheels when down.
  if (p.gear) {
    ctx.strokeStyle = '#2c3038';
    ctx.lineWidth = Math.max(1.4, m(0.13));
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * m(1.15), wingY + m(0.7));
      ctx.lineTo(side * m(1.5), wingY + m(1.75));
      ctx.stroke();
      ctx.fillStyle = '#1d2026';
      ctx.beginPath();
      ctx.ellipse(side * m(1.52), wingY + m(1.95), m(0.3), m(0.44), 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#c8ccd4';
      ctx.beginPath();
      ctx.arc(side * m(1.52), wingY + m(1.95), m(0.13), 0, TAU);
      ctx.fill();
    }
  }

  // Navigation lights and the tail strobe.
  const strobe = (t % 1.15) < 0.07;
  glowDot(ctx, { x: -halfSpan, y: wingY - m(0.85) }, m(0.16), 'rgba(255,70,60,1)');
  glowDot(ctx, { x: halfSpan, y: wingY - m(0.85) }, m(0.16), 'rgba(70,255,130,1)');
  if (strobe) glowDot(ctx, { x: 0, y: m(5.6) }, m(0.3), 'rgba(255,255,255,1)');
  ctx.restore();
}

// Cockpit view: cowling and propeller ahead, canopy frame around, and the
// instrument panel (drawn by the HUD) below.
function drawCockpit(ctx, state, w, h, t) {
  const p = state.plane;
  const cx = w / 2;
  // Cowling nose.
  const noseY = h * 0.94;
  const nose = ctx.createLinearGradient(cx - w * 0.13, 0, cx + w * 0.13, 0);
  nose.addColorStop(0, '#8e1f2c');
  nose.addColorStop(0.5, '#d63a49');
  nose.addColorStop(1, '#7c1a26');
  ctx.fillStyle = nose;
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.135, h);
  ctx.quadraticCurveTo(cx - w * 0.1, noseY - h * 0.1, cx - w * 0.028, noseY - h * 0.13);
  ctx.lineTo(cx + w * 0.028, noseY - h * 0.13);
  ctx.quadraticCurveTo(cx + w * 0.1, noseY - h * 0.1, cx + w * 0.135, h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(244,232,212,0.9)';
  ctx.fillRect(cx - w * 0.008, noseY - h * 0.13, w * 0.016, h * 0.2);
  // Propeller arc.
  ctx.save();
  ctx.translate(cx, noseY - h * 0.145);
  ctx.globalAlpha = 0.06 + p.throttle * 0.05;
  ctx.fillStyle = '#e6eef8';
  ctx.beginPath();
  ctx.arc(0, 0, h * 0.215, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 0.5;
  ctx.rotate(p.propAngle);
  ctx.fillStyle = '#26242c';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * h * 0.115, 0, h * 0.105, h * 0.014, 0, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  // Canopy frame pillars and top rail.
  ctx.fillStyle = 'rgba(24,28,40,0.92)';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + side * w * 0.5, h);
    ctx.lineTo(cx + side * w * 0.42, h * 0.34);
    ctx.quadraticCurveTo(cx + side * w * 0.4, h * 0.1, cx + side * w * 0.3, 0);
    ctx.lineTo(cx + side * w * 0.345, 0);
    ctx.quadraticCurveTo(cx + side * w * 0.45, h * 0.16, cx + side * w * 0.475, h * 0.4);
    ctx.lineTo(cx + side * w * 0.5, h * 0.72);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillRect(0, 0, w, h * 0.028);
  // Rear-view mirror with a sliver of aurora in it.
  const mw = w * 0.082;
  ctx.fillStyle = '#141824';
  roundRect(ctx, cx - mw / 2, h * 0.082, mw, h * 0.055, 7);
  ctx.fill();
  const mirror = ctx.createLinearGradient(0, h * 0.082, 0, h * 0.137);
  mirror.addColorStop(0, '#2c4470');
  mirror.addColorStop(0.6, '#3f8f74');
  mirror.addColorStop(1, '#f2a65e');
  ctx.fillStyle = mirror;
  roundRect(ctx, cx - mw / 2 + 3, h * 0.082 + 3, mw - 6, h * 0.055 - 6, 5);
  ctx.fill();
  void t;
}

// ---------------------------------------------------------------------- HUD

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = PALETTE.hudPanel;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
  ctx.strokeStyle = PALETTE.hudEdge;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function label(ctx, text, x, y, size, colour = PALETTE.hudText, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const headingDeg = (state) => ((Math.round(rad2deg(state.plane.heading)) % 360) + 360) % 360;

function drawCompass(ctx, state, w) {
  const cw = Math.min(460, w * 0.44);
  const x = w / 2 - cw / 2;
  const y = 14;
  panel(ctx, x, y, cw, 40, 10);
  const hdg = headingDeg(state);
  const pxPerDeg = cw / 110;
  ctx.save();
  roundRect(ctx, x + 2, y + 2, cw - 4, 36, 8);
  ctx.clip();
  const firstTick = Math.floor((hdg - 60) / 5) * 5;
  for (let tick = firstTick; tick <= hdg + 60; tick += 5) {
    const d = tick - hdg;
    const deg = ((tick % 360) + 360) % 360;
    const tx = w / 2 + d * pxPerDeg;
    const major = deg % 30 === 0;
    ctx.strokeStyle = major ? PALETTE.hudText : PALETTE.hudDim;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(tx, y + 30);
    ctx.lineTo(tx, y + (major ? 18 : 24));
    ctx.stroke();
    if (major) {
      const name = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[deg] ?? String(deg / 10).padStart(2, '0');
      label(ctx, name, tx, y + 11, 13, name.length === 1 ? PALETTE.amber : PALETTE.hudText, 'center', 700);
    }
  }
  // Objective bearing bug.
  const obj = objective(state);
  const bearing = rad2deg(Math.atan2(obj.x - state.plane.x, obj.z - state.plane.z));
  let rel = ((bearing - hdg + 540) % 360) - 180;
  rel = clamp(rel, -56, 56);
  const bx = w / 2 + rel * pxPerDeg;
  ctx.fillStyle = PALETTE.ringNext;
  ctx.beginPath();
  ctx.moveTo(bx, y + 33);
  ctx.lineTo(bx - 6, y + 41);
  ctx.lineTo(bx + 6, y + 41);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Centre caret and digital heading.
  ctx.fillStyle = PALETTE.amber;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 7, y);
  ctx.lineTo(w / 2 + 7, y);
  ctx.lineTo(w / 2, y + 9);
  ctx.closePath();
  ctx.fill();
  label(ctx, `${String(hdg === 0 ? 360 : hdg).padStart(3, '0')}°`, w / 2 + cw / 2 + 44, y + 20, 19, PALETTE.hudText, 'center', 800);
}

function drawDial(ctx, cx, cy, r, value, min, max, title, unit, arcs = []) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = '#101828';
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,200,240,0.5)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const a0 = Math.PI * 0.78;
  const a1 = Math.PI * 2.22;
  const angle = (v) => a0 + ((clamp(v, min, max) - min) / (max - min)) * (a1 - a0);
  for (const arc of arcs) {
    ctx.beginPath();
    ctx.arc(cx, cy, r - 5, angle(arc.from), angle(arc.to));
    ctx.strokeStyle = arc.colour;
    ctx.lineWidth = 4.5;
    ctx.stroke();
  }
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const v = min + ((max - min) * i) / steps;
    const a = angle(v);
    ctx.strokeStyle = PALETTE.hudDim;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 9), cy + Math.sin(a) * (r - 9));
    ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
    ctx.stroke();
    label(ctx, String(Math.round(v)), cx + Math.cos(a) * (r - 19), cy + Math.sin(a) * (r - 19), 10.5, PALETTE.hudDim, 'center', 600);
  }
  const na = angle(value);
  ctx.strokeStyle = PALETTE.amber;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(na) * r * 0.16, cy - Math.sin(na) * r * 0.16);
  ctx.lineTo(cx + Math.cos(na) * (r - 8), cy + Math.sin(na) * (r - 8));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 4.2, 0, TAU);
  ctx.fillStyle = '#dfe9f6';
  ctx.fill();
  label(ctx, title, cx, cy + r * 0.6, 10, PALETTE.hudDim, 'center', 700);
  label(ctx, unit, cx, cy + r * 0.6 + 12, 9, PALETTE.hudDim, 'center', 500);
}

function drawAttitude(ctx, state, cx, cy, r) {
  const p = state.plane;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-p.roll);
  const pitchPx = clamp(p.pitch, -0.7, 0.7) * r * 1.5;
  const sky = ctx.createLinearGradient(0, -r * 2, 0, pitchPx);
  sky.addColorStop(0, '#3d6ea8');
  sky.addColorStop(1, '#8fc3e8');
  ctx.fillStyle = sky;
  ctx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + pitchPx);
  const ground = ctx.createLinearGradient(0, pitchPx, 0, r * 2);
  ground.addColorStop(0, '#8a6a48');
  ground.addColorStop(1, '#4e3a28');
  ctx.fillStyle = ground;
  ctx.fillRect(-r * 2, pitchPx, r * 4, r * 2 - pitchPx);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-r * 2, pitchPx - 1.2, r * 4, 2.4);
  // Pitch ladder.
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * r * 0.026;
    const half = deg % 20 === 0 ? r * 0.34 : r * 0.22;
    ctx.beginPath();
    ctx.moveTo(-half, y);
    ctx.lineTo(half, y);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aeroplane symbol and bezel.
  ctx.strokeStyle = PALETTE.amber;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.18, cy);
  ctx.lineTo(cx - r * 0.18, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy);
  ctx.lineTo(cx + r * 0.18, cy);
  ctx.lineTo(cx + r * 0.18, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, TAU);
  ctx.fillStyle = PALETTE.amber;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(160,200,240,0.55)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  label(ctx, 'ATTITUDE', cx, cy + r + 11, 9.5, PALETTE.hudDim, 'center', 700);
}

// Minimap terrain shading, sampled once from the heightfield.
let minimapCache = null;
function minimapTiles() {
  if (minimapCache) return minimapCache;
  const n = 44;
  const range = 3800;
  const tiles = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = ((i / (n - 1)) * 2 - 1) * range;
      const z = ((j / (n - 1)) * 2 - 1) * range;
      const hgt = terrainHeight(x, z);
      const c = hgt < WATER_Y + 1 ? '#2c5a80'
        : hgt > 520 ? '#dfe6ee'
        : hgt > 330 ? '#6d6a72'
        : hgt > 140 ? '#3f6b4c'
        : hgt > 40 ? '#5d8a58'
        : '#7fa065';
      tiles.push({ i, j, c });
    }
  }
  minimapCache = { tiles, n, range };
  return minimapCache;
}

function drawMinimap(ctx, state, w, t) {
  const size = 168;
  const x = w - size - 16;
  const y = 66;
  panel(ctx, x, y, size, size + 24, 12);
  const { tiles, n, range } = minimapTiles();
  const cell = size / n;
  ctx.save();
  roundRect(ctx, x + 3, y + 3, size - 6, size - 6, 9);
  ctx.clip();
  for (const tile of tiles) {
    ctx.fillStyle = tile.c;
    // North up: row j is z, flipped so +z is toward the top.
    ctx.fillRect(x + tile.i * cell, y + (n - 1 - tile.j) * cell, cell + 0.6, cell + 0.6);
  }
  const toMap = (wx, wz) => [
    x + ((wx / range) * 0.5 + 0.5) * size,
    y + (0.5 - (wz / range) * 0.5) * size,
  ];
  // Town glow.
  const [tx, ty] = toMap(1150, -350);
  glowDot(ctx, { x: tx, y: ty }, 7, 'rgba(255,196,110,0.8)', 0.75);
  // Runway.
  const [rx0, ry0] = toMap(0, -RUNWAY.length / 2);
  const [rx1, ry1] = toMap(0, RUNWAY.length / 2);
  ctx.strokeStyle = '#f2f5fa';
  ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(rx0, ry0); ctx.lineTo(rx1, ry1); ctx.stroke();
  // Rings.
  state.rings.forEach((ring, i) => {
    const [mx, my] = toMap(ring.x, ring.z);
    ctx.beginPath();
    ctx.arc(mx, my, i === state.nextRing ? 5 + Math.sin(t * 4.2) * 1.4 : 3.6, 0, TAU);
    ctx.fillStyle = ring.passed ? PALETTE.ringDone
      : i === state.nextRing ? PALETTE.ringNext : 'rgba(63,216,200,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,16,30,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
  });
  // The aeroplane arrow.
  const p = state.plane;
  const [px, py] = toMap(clamp(p.x, -range, range), clamp(p.z, -range, range));
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(p.heading);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#c22f3d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -8.5);
  ctx.lineTo(5.4, 6.5);
  ctx.lineTo(0, 3.4);
  ctx.lineTo(-5.4, 6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  ctx.restore();
  label(ctx, 'N ↑', x + size - 8, y + size + 12, 12, PALETTE.amber, 'right', 800);
  label(ctx, 'AURORA FLATS', x + 8, y + size + 12, 10, PALETTE.hudDim, 'left', 600);
}

function drawHud(ctx, state, w, h, t, project) {
  const p = state.plane;
  drawCompass(ctx, state, w);
  drawMinimap(ctx, state, w, t);

  // Mission card, top-left.
  const obj = objective(state);
  const distM = Math.hypot(obj.x - p.x, obj.z - p.z);
  panel(ctx, 16, 66, 252, 104, 12);
  label(ctx, state.mission.name.toUpperCase(), 30, 86, 15, PALETTE.amber, 'left', 800);
  label(ctx, obj.label, 30, 110, 16.5, PALETTE.hudText, 'left', 700);
  const distText = distM > 1000 ? `${(distM / 1000).toFixed(1)} km` : `${Math.round(distM)} m`;
  label(ctx, `${distText}  ·  ${fmtTime(state.time)} / par ${fmtTime(state.mission.par)}`, 30, 133, 13.5, PALETTE.hudDim);
  label(ctx, `SCORE ${state.score.toLocaleString('en-US')}`, 30, 154, 15, PALETTE.hudText, 'left', 800);

  // Instrument panel along the bottom.
  const panelH = 128;
  const panelY = h - panelH - 12;
  const panelW = Math.min(880, w - 32);
  const panelX = w / 2 - panelW / 2;
  panel(ctx, panelX, panelY, panelW, panelH, 16);
  const cy = panelY + 58;
  const r = 44;
  const slot = panelW / 7.95;
  drawDial(ctx, panelX + slot * 0.72, cy, r, p.speedKt, 0, 180, 'AIRSPEED', 'knots', [
    { from: 0, to: 52, colour: '#e5484d' },
    { from: 52, to: 128, colour: '#57c785' },
    { from: 128, to: 180, colour: '#ffb84d' },
  ]);
  drawAttitude(ctx, state, panelX + slot * 1.95, cy, r);
  drawDial(ctx, panelX + slot * 3.18, cy, r, (mToFt(p.alt) % 1000) / 10, 0, 100, 'ALTIMETER', '×10 ft', []);
  // Vertical speed.
  drawDial(ctx, panelX + slot * 4.41, cy, r, clamp(p.vspeed * 196.85 / 100, -20, 20), -20, 20, 'VERT SPEED', '×100 fpm', [
    { from: -20, to: -10, colour: '#e5484d' },
  ]);
  // Digital readouts: altitude, speed, heading in plain figures.
  const dx = panelX + slot * 5.35;
  const rows = [
    ['ALT', `${Math.round(mToFt(p.alt)).toLocaleString('en-US')} ft`],
    ['SPD', `${Math.round(p.speedKt)} kt`],
    ['HDG', `${String(headingDeg(state) || 360).padStart(3, '0')}°`],
    ['AGL', `${Math.max(0, Math.round(mToFt(p.alt - terrainHeight(p.x, p.z))))} ft`],
  ];
  rows.forEach(([name, value], i) => {
    label(ctx, name, dx, panelY + 26 + i * 25, 11, PALETTE.hudDim, 'left', 700);
    label(ctx, value, dx + 104, panelY + 26 + i * 25, 16, PALETTE.hudText, 'right', 800);
  });
  // Throttle lever and configuration lights.
  const tx = panelX + slot * 6.72;
  label(ctx, 'THR', tx + 14, panelY + 18, 10.5, PALETTE.hudDim, 'center', 700);
  ctx.fillStyle = '#101828';
  roundRect(ctx, tx, panelY + 28, 28, 66, 6);
  ctx.fill();
  const thrH = 62 * p.throttle;
  const thrGrad = ctx.createLinearGradient(0, panelY + 94, 0, panelY + 30);
  thrGrad.addColorStop(0, '#57c785');
  thrGrad.addColorStop(0.75, '#ffd34d');
  thrGrad.addColorStop(1, '#e5484d');
  ctx.fillStyle = thrGrad;
  roundRect(ctx, tx + 3, panelY + 94 - thrH, 22, thrH, 4);
  ctx.fill();
  label(ctx, `${Math.round(p.throttle * 100)}%`, tx + 14, panelY + 106, 12, PALETTE.hudText, 'center', 800);
  const lights = [
    ['GEAR', p.gear, '#57c785'],
    ['FLAPS', p.flaps, '#ffd34d'],
  ];
  lights.forEach(([name, on, colour], i) => {
    const lx = tx + 48;
    const ly = panelY + 36 + i * 34;
    ctx.beginPath();
    ctx.arc(lx, ly, 6, 0, TAU);
    ctx.fillStyle = on ? colour : 'rgba(120,140,170,0.3)';
    ctx.fill();
    if (on) glowDot(ctx, { x: lx, y: ly }, 5, colour, 0.5);
    label(ctx, name, lx + 12, ly, 11.5, on ? PALETTE.hudText : PALETTE.hudDim, 'left', 700);
  });

  drawWaypoint(ctx, state, w, h, t, project, obj, distM);
  drawWarnings(ctx, state, w, h, t);
  drawMessages(ctx, state, w, h);
}

// Diamond marker on the objective, or an edge arrow when it is off-screen.
function drawWaypoint(ctx, state, w, h, t, project, obj, distM) {
  const pt = project(obj.x, obj.z, obj.alt);
  const distText = distM > 1000 ? `${(distM / 1000).toFixed(1)} km` : `${Math.round(distM)} m`;
  if (pt && pt.x > 30 && pt.x < w - 30 && pt.y > 70 && pt.y < h - 170) {
    const s = 11 + Math.sin(t * 4.2) * 2;
    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = PALETTE.ringNext;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-s / 1.4, -s / 1.4, s * 1.42, s * 1.42);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = 'rgba(8,10,20,0.85)';
    ctx.shadowBlur = 5;
    label(ctx, distText, pt.x, pt.y + 26, 13, PALETTE.ringNext, 'center', 800);
    ctx.restore();
    return;
  }
  // Off-screen: arrow at the screen edge pointing the way to turn.
  const p = state.plane;
  const bearing = Math.atan2(obj.x - p.x, obj.z - p.z);
  const rel = wrapAngle(bearing - p.heading);
  const cx = w / 2;
  const cy = h * 0.42;
  const ex = cx + Math.sin(rel) * (w * 0.4);
  const ey = cy - Math.cos(rel) * (h * 0.3) * (Math.abs(rel) > 2.2 ? -1 : 1);
  const angle = Math.atan2(ey - cy, ex - cx);
  ctx.save();
  ctx.translate(clamp(ex, 46, w - 46), clamp(ey, 96, h - 190));
  ctx.rotate(angle);
  ctx.fillStyle = PALETTE.ringNext;
  ctx.beginPath();
  ctx.moveTo(17, 0);
  ctx.lineTo(-9, -10);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-9, 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  label(ctx, distText, clamp(ex, 46, w - 46), clamp(ey, 96, h - 190) + 26, 13, PALETTE.ringNext, 'center', 800);
}

function drawWarnings(ctx, state, w, h, t) {
  const p = state.plane;
  const warnings = [];
  if (p.stalled && Math.sin(t * 9) > -0.25) warnings.push(['STALL', '#ff5040']);
  const agl = p.alt - terrainHeight(p.x, p.z);
  if (!p.gear && !p.onGround && agl < 150 && p.speedKt < 105) warnings.push(['GEAR UP!', PALETTE.amber]);
  if (!p.onGround && p.vspeed < -9 && agl < 220) warnings.push(['SINK RATE', '#ff5040']);
  warnings.forEach(([text, colour], i) => {
    const y = h * 0.3 + i * 44;
    ctx.fillStyle = 'rgba(40,8,10,0.66)';
    roundRect(ctx, w / 2 - 104, y - 19, 208, 38, 9);
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    label(ctx, text, w / 2, y, 21, colour, 'center', 800);
  });
}

function drawMessages(ctx, state, w, h) {
  if (state.bannerT > 0 && state.banner) {
    const alpha = clamp(state.bannerT, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 30px ${FONT}`;
    const tw = ctx.measureText(state.banner).width;
    panel(ctx, w / 2 - tw / 2 - 26, h * 0.17, tw + 52, 52, 14);
    label(ctx, state.banner, w / 2, h * 0.17 + 27, 30, PALETTE.ringNext, 'center', 800);
    ctx.restore();
  } else if (state.messageT > 0 && state.message) {
    const alpha = clamp(state.messageT, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 17px ${FONT}`;
    const tw = ctx.measureText(state.message).width;
    panel(ctx, w / 2 - tw / 2 - 20, h * 0.185, tw + 40, 38, 11);
    label(ctx, state.message, w / 2, h * 0.185 + 20, 17, PALETTE.hudText, 'center', 600);
    ctx.restore();
  }
}

// ------------------------------------------------------------------ screens

export function titleLayout(w, h) {
  const cardW = Math.min(300, w * 0.27);
  const cardH = 118;
  const gap = 18;
  const totalW = cardW * 3 + gap * 2;
  const x0 = w / 2 - totalW / 2;
  const y = h * 0.545;
  return {
    cards: MISSIONS.map((_, i) => ({ x: x0 + i * (cardW + gap), y, w: cardW, h: cardH })),
    fly: { x: w / 2 - 130, y: y + cardH + 26, w: 260, h: 56 },
  };
}

export function resultsLayout(w, h) {
  return {
    again: { x: w / 2 - 252, y: h * 0.78, w: 240, h: 52 },
    title: { x: w / 2 + 12, y: h * 0.78, w: 240, h: 52 },
  };
}

function button(ctx, rect, text, primary) {
  ctx.fillStyle = primary ? '#c22f3d' : 'rgba(16,24,42,0.82)';
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 13);
  ctx.fill();
  ctx.strokeStyle = primary ? 'rgba(255,190,170,0.7)' : PALETTE.hudEdge;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  label(ctx, text, rect.x + rect.w / 2, rect.y + rect.h / 2, 19, '#ffffff', 'center', 800);
}

function drawTitle(ctx, state, w, h, selected, best) {
  // A gentle darkening so the type sits over the valley.
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(8,12,28,0.52)');
  shade.addColorStop(0.45, 'rgba(8,12,28,0.14)');
  shade.addColorStop(1, 'rgba(8,12,28,0.58)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  try { ctx.letterSpacing = '10px'; } catch { /* older canvas */ }
  label(ctx, GAME_NAME.toUpperCase(), w / 2, h * 0.155, Math.min(74, w * 0.058), '#ffffff', 'center', 800);
  ctx.restore();
  label(ctx, GAME_TAGLINE, w / 2, h * 0.155 + 52, 21, PALETTE.amber, 'center', 600);
  label(ctx, 'Thread the glowing rings over the northern valley, then grease the landing on runway 36.',
    w / 2, h * 0.155 + 84, 16.5, 'rgba(234,243,255,0.92)', 'center', 500);

  const layout = titleLayout(w, h);
  MISSIONS.forEach((mission, i) => {
    const card = layout.cards[i];
    const isSel = i === selected;
    ctx.fillStyle = isSel ? 'rgba(24,36,64,0.92)' : 'rgba(10,16,30,0.74)';
    roundRect(ctx, card.x, card.y, card.w, card.h, 14);
    ctx.fill();
    ctx.strokeStyle = isSel ? PALETTE.ringNext : PALETTE.hudEdge;
    ctx.lineWidth = isSel ? 2.4 : 1.2;
    ctx.stroke();
    label(ctx, `${i + 1}`, card.x + 24, card.y + 27, 19, isSel ? PALETTE.ringNext : PALETTE.hudDim, 'center', 800);
    label(ctx, mission.name, card.x + 46, card.y + 27, 19, '#ffffff', 'left', 800);
    // Brief, wrapped by hand to the card width.
    ctx.font = `500 13.5px ${FONT}`;
    const words = mission.brief.split(' ');
    let line = '';
    let ly = card.y + 54;
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > card.w - 34 && line) {
        label(ctx, line, card.x + 17, ly, 13.5, PALETTE.hudDim, 'left', 500);
        line = word;
        ly += 18;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) label(ctx, line, card.x + 17, ly, 13.5, PALETTE.hudDim, 'left', 500);
    label(ctx, `${mission.rings.length} rings · par ${fmtTime(mission.par)}`,
      card.x + 17, card.y + card.h - 17, 12.5, PALETTE.amber, 'left', 700);
    if (best && best[i]) {
      label(ctx, `best ${best[i].toLocaleString('en-US')}`, card.x + card.w - 17, card.y + card.h - 17, 12.5, PALETTE.hudDim, 'right', 600);
    }
  });
  button(ctx, layout.fly, 'FLY  ▸', true);
  label(ctx, 'or press Enter', w / 2, layout.fly.y + layout.fly.h + 20, 13, 'rgba(234,243,255,0.8)', 'center', 500);

  // Controls in two quiet columns along the bottom.
  const colW = 368;
  CONTROLS.slice(0, 12).forEach(([key, what], i) => {
    const col = i < 6 ? 0 : 1;
    const row = i % 6;
    const x = w / 2 - colW + col * colW;
    const y = h - 118 + row * 18;
    label(ctx, key, x, y, 12.5, PALETTE.amber, 'left', 700);
    label(ctx, what, x + 148, y, 12.5, 'rgba(234,243,255,0.88)', 'left', 500);
  });
  void state;
}

function drawResults(ctx, state, w, h, best) {
  ctx.fillStyle = 'rgba(7,10,22,0.58)';
  ctx.fillRect(0, 0, w, h);
  const fin = finalScore(state);
  const crashed = state.phase === 'crashed';
  const pw = Math.min(560, w - 48);
  const px = w / 2 - pw / 2;
  const py = h * 0.13;
  panel(ctx, px, py, pw, h * 0.6, 18);
  label(ctx, crashed ? 'AIRCRAFT LOST' : 'MISSION COMPLETE', w / 2, py + 46, 34,
    crashed ? '#ff7a6a' : '#ffffff', 'center', 800);
  label(ctx, state.mission.name, w / 2, py + 80, 16, PALETTE.amber, 'center', 700);
  // Stars.
  for (let i = 0; i < 3; i++) {
    const sx = w / 2 + (i - 1) * 62;
    const sy = py + 126;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k / 10) * TAU;
      const rad = k % 2 === 0 ? 24 : 10.5;
      if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = i < fin.stars ? PALETTE.ringNext : 'rgba(140,160,190,0.28)';
    ctx.fill();
    if (i < fin.stars) glowDot(ctx, { x: 0, y: 0 }, 15, 'rgba(255,211,77,0.8)', 0.6);
    ctx.restore();
  }
  const rows = [
    [`Rings threaded`, `${fin.ringsDone} / ${state.rings.length}`],
    ['Ring score', state.ringScore.toLocaleString('en-US')],
  ];
  if (state.landing) {
    rows.push([`Landing — ${state.landing.grade}`, `+${state.landing.points.toLocaleString('en-US')}`]);
    rows.push(['Touchdown', `${state.landing.vspeedFpm} fpm · ${Math.abs(state.landing.offsetM)} m ${state.landing.offsetM < 0 ? 'left' : 'right'} of centre`]);
  }
  if (fin.timeBonus > 0) rows.push([`Beat par by ${fmtTime(state.mission.par - state.time)}`, `+${fin.timeBonus.toLocaleString('en-US')}`]);
  rows.push(['Flight time', fmtTime(state.time)]);
  rows.forEach(([name, value], i) => {
    const y = py + 182 + i * 31;
    label(ctx, name, px + 42, y, 16, PALETTE.hudDim, 'left', 600);
    label(ctx, value, px + pw - 42, y, 16.5, PALETTE.hudText, 'right', 800);
  });
  const totalY = py + 182 + rows.length * 31 + 16;
  ctx.strokeStyle = PALETTE.hudEdge;
  ctx.beginPath();
  ctx.moveTo(px + 42, totalY - 24);
  ctx.lineTo(px + pw - 42, totalY - 24);
  ctx.stroke();
  label(ctx, 'TOTAL', px + 42, totalY, 19, PALETTE.amber, 'left', 800);
  label(ctx, fin.total.toLocaleString('en-US'), px + pw - 42, totalY, 26, '#ffffff', 'right', 800);
  if (best) {
    label(ctx, `Best on ${state.mission.name}: ${best.toLocaleString('en-US')}`,
      w / 2, totalY + 34, 13.5, PALETTE.hudDim, 'center', 600);
  }
  const layout = resultsLayout(w, h);
  button(ctx, layout.again, 'FLY AGAIN  (R)', true);
  button(ctx, layout.title, 'TITLE SCREEN', false);
}

function drawPause(ctx, w, h) {
  ctx.fillStyle = 'rgba(7,10,22,0.55)';
  ctx.fillRect(0, 0, w, h);
  label(ctx, 'PAUSED', w / 2, h * 0.34, 44, '#ffffff', 'center', 800);
  label(ctx, 'P to resume · R to restart · M to mute', w / 2, h * 0.34 + 46, 17, PALETTE.hudDim, 'center', 600);
  CONTROLS.slice(0, 8).forEach(([key, what], i) => {
    const y = h * 0.34 + 96 + i * 23;
    label(ctx, key, w / 2 - 190, y, 14, PALETTE.amber, 'left', 700);
    label(ctx, what, w / 2 - 30, y, 14, 'rgba(234,243,255,0.92)', 'left', 500);
  });
}

// -------------------------------------------------------------------- frame

/**
 * Draw one whole frame. `view` carries the world state, which screen is up
 * (title | fly | pause | results), the selected mission and best scores for
 * the menus, and the clock the animations run on.
 */
export function render(ctx, view) {
  const { state, screen, w, h, t } = view;
  const cam = makeCamera(state);
  if (screen === 'title') cam.pitch -= 0.17;
  const project = makeProjector(cam, w, h, state.shake, t);

  drawSky(ctx, cam, w, h, t);
  drawTerrain(ctx, cam, project, w, h);
  drawShadow(ctx, state, project);
  drawRunway(ctx, state, project, t);
  drawScenery(ctx, state, project, w, h, t);
  drawRings(ctx, state, project, t);
  drawParticles(ctx, state, project);

  if (state.camera === 'cockpit' && screen !== 'title') {
    drawCockpit(ctx, state, w, h, t);
  } else {
    const pt = project(state.plane.x, state.plane.z, state.plane.alt);
    if (pt) drawPlane(ctx, state, pt.x, pt.y, pt.scale, t);
  }

  // Vignette to seat the scene.
  const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.max(w, h) * 0.78);
  vig.addColorStop(0, 'rgba(6,8,18,0)');
  vig.addColorStop(1, 'rgba(6,8,18,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  if (screen === 'title') {
    drawTitle(ctx, state, w, h, view.selectedMission ?? 0, view.best);
  } else {
    drawHud(ctx, state, w, h, t, project);
    if (screen === 'pause') drawPause(ctx, w, h);
    if (screen === 'results') drawResults(ctx, state, w, h, view.best?.[state.missionIndex]);
  }
}
