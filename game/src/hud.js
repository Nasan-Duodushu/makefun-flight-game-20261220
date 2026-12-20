// hud.js — the lit instrument panel and glass-cockpit tapes: compass ribbon,
// airspeed and altitude tapes, attitude ball, dials, throttle quadrant, warning
// lamps and a moving-map minimap of Larkhaven. Drawn on a 2D canvas over the 3D view.

import { clamp, D2R } from './gl.js';
import { RINGS, RUNWAY, TOWN, terrainHeight } from './world.js';

const AMBER = '#ffd76a', CYAN = '#8fe3ff', GREEN = '#7dff9a', RED = '#ff5a4a';
const PANEL = 'rgba(7,26,38,0.72)', EDGE = 'rgba(140,215,245,0.5)';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function panel(ctx, x, y, w, h, r = 12) {
  rr(ctx, x, y, w, h, r);
  ctx.fillStyle = PANEL; ctx.fill();
  ctx.strokeStyle = EDGE; ctx.lineWidth = 1.2; ctx.stroke();
}
const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s % 1) * 10)}`;

export function drawHud(ctx, W, H, s) {
  ctx.clearRect(0, 0, W, H);
  const u = clamp(Math.min(W, H) / 800, 0.72, 1.25);   // HUD scale unit
  ctx.textBaseline = 'middle';

  drawCompass(ctx, W, s, u);
  drawMissionCard(ctx, s, u);
  drawMinimap(ctx, W, s, u);
  drawTape(ctx, 18 * u, H * 0.30, s.speedKt, 'KT', 10, CYAN, u, false);
  drawTape(ctx, W - 92 * u, H * 0.30, s.altFt, 'FT', 100, AMBER, u, true);
  drawReticle(ctx, W, H, s, u);
  drawInstrumentPanel(ctx, W, H, s, u);
  if (s.warning) drawWarning(ctx, W, H, s, u);

  // Gentle vignette so the corners feel like a canopy frame.
  const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.52, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(4,20,32,0.28)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);
}

function drawCompass(ctx, W, s, u) {
  const w = 430 * u, h = 46 * u, x = W / 2 - w / 2, y = 14 * u;
  panel(ctx, x, y, w, h, 10);
  ctx.save();
  rr(ctx, x, y, w, h, 10); ctx.clip();
  const pxPerDeg = w / 90;
  ctx.font = `700 ${15 * u}px "Segoe UI", Arial`;
  ctx.textAlign = 'center';
  for (let d = -60; d <= 60; d += 5) {
    const heading = ((Math.round(s.heading / 5) * 5 + d) % 360 + 360) % 360;
    const offset = ((heading - s.heading + 540) % 360) - 180;
    const tx = W / 2 + offset * pxPerDeg;
    if (tx < x + 6 || tx > x + w - 6) continue;
    const major = heading % 30 === 0;
    ctx.strokeStyle = major ? AMBER : 'rgba(200,235,250,0.65)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(tx, y + h - 8 * u); ctx.lineTo(tx, y + h - (major ? 20 : 14) * u); ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[heading] ?? String(heading / 10).padStart(2, '0');
      ctx.fillStyle = heading % 90 === 0 ? AMBER : '#dff3fc';
      ctx.fillText(label, tx, y + 15 * u);
    }
  }
  // Objective bug on the ribbon.
  if (s.objectiveBearing !== null) {
    const off = clamp(((s.objectiveBearing - s.heading + 540) % 360) - 180, -44, 44);
    const bx = W / 2 + off * pxPerDeg;
    ctx.fillStyle = GREEN;
    ctx.beginPath();
    ctx.moveTo(bx, y + h - 3 * u); ctx.lineTo(bx - 7 * u, y + h - 15 * u); ctx.lineTo(bx + 7 * u, y + h - 15 * u);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // Centre lubber + digital heading.
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.moveTo(W / 2, y + h + 2); ctx.lineTo(W / 2 - 8 * u, y + h + 13 * u); ctx.lineTo(W / 2 + 8 * u, y + h + 13 * u);
  ctx.closePath(); ctx.fill();
  ctx.font = `800 ${17 * u}px ui-monospace, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0,30,50,0.8)'; ctx.shadowBlur = 6;
  ctx.fillText(`${String(Math.round(s.heading) % 360).padStart(3, '0')}°`, W / 2, y + h + 27 * u);
  ctx.shadowBlur = 0;
}

function drawMissionCard(ctx, s, u) {
  const x = 16 * u, y = 14 * u, w = 258 * u, h = 134 * u;
  panel(ctx, x, y, w, h, 14);
  ctx.textAlign = 'left';
  ctx.fillStyle = AMBER;
  ctx.font = `800 ${13 * u}px "Segoe UI", Arial`;
  ctx.fillText(s.phase === 'land' ? '✦ FINAL — LAND ON RWY 36' : `✦ RING ${Math.min(s.ringIdx + 1, s.ringTotal)} / ${s.ringTotal}`, x + 16 * u, y + 22 * u);
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${19 * u}px "Segoe UI", Arial`;
  ctx.fillText(s.objectiveName, x + 16 * u, y + 48 * u);
  ctx.font = `600 ${14.5 * u}px ui-monospace, Consolas, monospace`;
  ctx.fillStyle = CYAN;
  const distTxt = s.objectiveDist > 950 ? `${(s.objectiveDist / 1000).toFixed(2)} km` : `${Math.round(s.objectiveDist)} m`;
  ctx.fillText(`${distTxt}   ⏱ ${fmtTime(s.time)}`, x + 16 * u, y + 74 * u);
  ctx.fillStyle = GREEN;
  ctx.font = `800 ${17 * u}px ui-monospace, Consolas, monospace`;
  ctx.fillText(`SCORE ${s.score.toLocaleString('en-GB')}`, x + 16 * u, y + 99 * u);
  // Ring progress pips.
  for (let i = 0; i < s.ringTotal; i++) {
    ctx.beginPath();
    ctx.arc(x + 20 * u + i * 17 * u, y + 119 * u, 5.5 * u, 0, Math.PI * 2);
    ctx.fillStyle = i < s.ringIdx ? GREEN : i === s.ringIdx ? AMBER : 'rgba(255,255,255,0.28)';
    ctx.fill();
  }
}

function drawMinimap(ctx, W, s, u) {
  const R = 82 * u, cx = W - R - 18 * u, cy = R + 16 * u;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
  // Sea + landmass sampled from the real heightfield.
  ctx.fillStyle = '#2e7fa8'; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  const span = 6400, cell = 13 * u;
  for (let gy = -R; gy < R; gy += cell) for (let gx = -R; gx < R; gx += cell) {
    const wx = (gx / R) * (span / 2), wz = (gy / R) * (span / 2);
    const h = terrainHeight(wx, wz);
    if (h < 1) continue;
    ctx.fillStyle = h > 380 ? '#e8eef0' : h > 170 ? '#7d9a52' : h > 40 ? '#5f9e46' : '#8fbf57';
    ctx.fillRect(cx + gx, cy + gy, cell + 1, cell + 1);
  }
  const plot = (wx, wz) => [cx + (wx / (span / 2)) * R, cy + (wz / (span / 2)) * R];
  // Town blob + runway.
  let [tx, ty] = plot(TOWN.x, TOWN.z);
  ctx.fillStyle = '#e8c9a0'; ctx.beginPath(); ctx.arc(tx, ty, 9 * u, 0, Math.PI * 2); ctx.fill();
  const [rx, ry] = plot(RUNWAY.x, RUNWAY.z);
  ctx.save(); ctx.translate(rx, ry); ctx.fillStyle = '#222';
  ctx.fillRect(-2.4 * u, -13 * u, 4.8 * u, 26 * u); ctx.restore();
  // Rings: done green, next pulsing amber, upcoming pale.
  RINGS.forEach((ring, i) => {
    const [px, py] = plot(ring.x, ring.z);
    ctx.beginPath();
    ctx.arc(px, py, (i === s.ringIdx ? 6.5 + Math.sin(s.now * 5) * 1.6 : 4.2) * u, 0, Math.PI * 2);
    ctx.fillStyle = i < s.ringIdx ? GREEN : i === s.ringIdx ? AMBER : 'rgba(255,255,255,0.75)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,30,44,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  });
  // Aircraft arrow.
  const [ax, ay] = plot(s.x, s.z);
  ctx.save();
  ctx.translate(clamp(ax, cx - R + 8, cx + R - 8), clamp(ay, cy - R + 8, cy + R - 8));
  ctx.rotate(s.heading * D2R);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#c93a30'; ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -11 * u); ctx.lineTo(7 * u, 8 * u); ctx.lineTo(0, 4 * u); ctx.lineTo(-7 * u, 8 * u);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.strokeStyle = EDGE; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = AMBER; ctx.font = `800 ${13 * u}px "Segoe UI", Arial`; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - R + 12 * u);
}

function drawTape(ctx, x, y, value, unit, step, color, u, rightSide) {
  const w = 74 * u, h = 300 * u;
  panel(ctx, x, y, w, h, 12);
  ctx.save();
  rr(ctx, x, y, w, h, 12); ctx.clip();
  const pxPerUnit = (h * 0.42) / step;
  ctx.font = `600 ${13.5 * u}px ui-monospace, Consolas, monospace`;
  ctx.textAlign = rightSide ? 'left' : 'right';
  const base = Math.round(value / step) * step;
  for (let d = -3; d <= 3; d++) {
    const v = base + d * step;
    if (v < 0) continue;
    const ty = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(210,240,252,0.7)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    if (rightSide) { ctx.moveTo(x, ty); ctx.lineTo(x + 12 * u, ty); }
    else { ctx.moveTo(x + w - 12 * u, ty); ctx.lineTo(x + w, ty); }
    ctx.stroke();
    ctx.fillStyle = '#dff3fc';
    ctx.fillText(String(v), rightSide ? x + 16 * u : x + w - 16 * u, ty);
  }
  ctx.restore();
  // Current value box.
  const bw = w + 10 * u, bx = rightSide ? x - 10 * u : x, by = y + h / 2 - 21 * u;
  rr(ctx, bx, by, bw, 42 * u, 8);
  ctx.fillStyle = 'rgba(4,20,30,0.92)'; ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `800 ${23 * u}px ui-monospace, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(value)), bx + bw / 2, by + 17 * u);
  ctx.font = `700 ${11 * u}px "Segoe UI", Arial`;
  ctx.fillStyle = '#bfe2f2';
  ctx.fillText(unit, bx + bw / 2, by + 33 * u);
}

function drawReticle(ctx, W, H, s, u) {
  const cx = W / 2, cy = H * 0.46;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2;
  ctx.shadowColor = 'rgba(0,30,50,0.7)'; ctx.shadowBlur = 4;
  ctx.beginPath(); ctx.arc(cx, cy, 15 * u, 0, Math.PI * 2); ctx.stroke();
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 22 * u, cy + dy * 22 * u);
    ctx.lineTo(cx + dx * 38 * u, cy + dy * 38 * u);
    ctx.stroke();
  }
  // Flight-path marker, offset by pitch/roll feel.
  const fx = cx + clamp(s.roll, -40, 40) * 0.9 * u, fy = cy - clamp(s.pitch, -25, 25) * 2.2 * u;
  ctx.strokeStyle = GREEN;
  ctx.beginPath(); ctx.arc(fx, fy, 9 * u, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(fx - 20 * u, fy); ctx.lineTo(fx - 11 * u, fy);
  ctx.moveTo(fx + 11 * u, fy); ctx.lineTo(fx + 20 * u, fy);
  ctx.moveTo(fx, fy - 16 * u); ctx.lineTo(fx, fy - 11 * u);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Objective diamond (projected in main.js); edge arrow when off-screen.
  if (s.targetScreen) {
    const t = s.targetScreen;
    const onScreen = t.x > 40 && t.x < W - 40 && t.y > 40 && t.y < H - 40;
    const px = clamp(t.x, 54 * u, W - 54 * u), py = clamp(t.y, 90 * u, H - 150 * u);
    const r = (onScreen ? 17 : 13) * u;
    ctx.save();
    ctx.translate(px, py); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = AMBER; ctx.lineWidth = 3;
    ctx.shadowColor = 'rgba(255,160,0,0.8)'; ctx.shadowBlur = 10;
    ctx.strokeRect(-r / 1.4, -r / 1.4, r * 1.42, r * 1.42);
    ctx.restore();
    ctx.fillStyle = '#fff';
    ctx.font = `800 ${14 * u}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,30,50,0.85)'; ctx.shadowBlur = 5;
    ctx.fillText(s.objectiveDist > 950 ? `${(s.objectiveDist / 1000).toFixed(1)} km` : `${Math.round(s.objectiveDist)} m`, px, py + 30 * u);
    ctx.shadowBlur = 0;
  }
}

function dial(ctx, cx, cy, r, label, frac, color, u, needleAngle) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(5,18,28,0.95)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,106,0.75)'; ctx.lineWidth = 2; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = i % 5 === 0 ? '#fff' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const a = needleAngle !== undefined ? needleAngle : Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, r * 0.13, 0, Math.PI * 2);
  ctx.fillStyle = AMBER; ctx.fill();
  ctx.fillStyle = '#cfe9f5';
  ctx.font = `700 ${10.5 * u}px "Segoe UI", Arial`;
  ctx.textAlign = 'center';
  ctx.fillText(label, cx, cy + r * 0.58);
}

function attitudeBall(ctx, cx, cy, r, pitch, roll, u) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-roll * D2R);
  const py = clamp(pitch, -30, 30) * r * 0.022;
  ctx.fillStyle = '#3d8fc4'; ctx.fillRect(-r * 1.6, -r * 1.6 + py, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a6a42'; ctx.fillRect(-r * 1.6, py, r * 3.2, r * 1.6);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, py); ctx.lineTo(r * 1.6, py); ctx.stroke();
  ctx.lineWidth = 1.4;
  for (const d of [-20, -10, 10, 20]) {
    const w = (Math.abs(d) === 10 ? 0.34 : 0.2) * r;
    ctx.beginPath(); ctx.moveTo(-w, py - d * r * 0.022); ctx.lineTo(w, py - d * r * 0.022); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,215,106,0.85)'; ctx.lineWidth = 2.4; ctx.stroke();
  // Fixed aircraft symbol + bank pointer.
  ctx.strokeStyle = AMBER; ctx.lineWidth = 3.6; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + r * 0.16);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + r * 0.16);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.4 * u, 0, Math.PI * 2); ctx.fillStyle = AMBER; ctx.fill();
  ctx.fillStyle = '#cfe9f5'; ctx.font = `700 ${10.5 * u}px "Segoe UI", Arial`; ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, cy + r * 0.74);
}

function drawInstrumentPanel(ctx, W, H, s, u) {
  const w = Math.min(760 * u, W * 0.86), h = 148 * u;
  const x = W / 2 - w / 2, y = H - h - 14 * u;
  // Wood-and-leather club panel with a brass edge.
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, 'rgba(38,30,24,0.88)');
  grad.addColorStop(0.5, 'rgba(16,34,46,0.90)');
  grad.addColorStop(1, 'rgba(8,24,36,0.94)');
  rr(ctx, x, y, w, h, 18);
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = 'rgba(255,199,77,0.65)'; ctx.lineWidth = 1.8; ctx.stroke();

  const cy = y + h / 2 - 4 * u, r = 52 * u;
  const slots = [0.10, 0.26, 0.50, 0.74, 0.90].map((f) => x + w * f);
  dial(ctx, slots[0], cy, r * 0.88, 'AIRSPEED KT', s.speedKt / 200, CYAN, u);
  dial(ctx, slots[1], cy, r * 0.88, 'ALTIMETER FT', (s.altFt % 1000) / 1000, AMBER, u);
  attitudeBall(ctx, slots[2], cy, r, s.pitch, s.roll, u);
  // Heading gyro: needle points at current heading on a compass rose.
  dial(ctx, slots[3], cy, r * 0.88, 'HEADING', 0, GREEN, u, (s.heading - 90) * D2R);
  ctx.fillStyle = '#fff'; ctx.font = `800 ${12 * u}px "Segoe UI", Arial`; ctx.textAlign = 'center';
  ctx.fillText('N', slots[3], cy - r * 0.88 + 11 * u);
  dial(ctx, slots[4], cy, r * 0.88, 'VERT SPEED', clamp(0.5 + s.vsiFpm / 4000, 0, 1), s.vsiFpm >= 0 ? GREEN : RED, u);

  // Throttle quadrant + gear/flap lamps along the panel foot.
  const ty = y + h - 22 * u;
  ctx.fillStyle = '#cfe9f5'; ctx.font = `700 ${11 * u}px "Segoe UI", Arial`; ctx.textAlign = 'left';
  ctx.fillText('THR', x + 18 * u, ty);
  rr(ctx, x + 52 * u, ty - 7 * u, 150 * u, 14 * u, 7);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fill();
  rr(ctx, x + 52 * u, ty - 7 * u, 150 * u * clamp(s.throttle, 0, 1), 14 * u, 7);
  ctx.fillStyle = s.throttle > 0.85 ? RED : AMBER; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `700 ${12 * u}px ui-monospace, Consolas, monospace`;
  ctx.fillText(`${Math.round(s.throttle * 100)}%`, x + 210 * u, ty);

  const lamp = (lx, label, on, color) => {
    ctx.beginPath(); ctx.arc(lx, ty, 7 * u, 0, Math.PI * 2);
    ctx.fillStyle = on ? color : 'rgba(255,255,255,0.18)'; ctx.fill();
    if (on) { ctx.shadowColor = color; ctx.shadowBlur = 12; ctx.fill(); ctx.shadowBlur = 0; }
    ctx.fillStyle = '#cfe9f5'; ctx.font = `700 ${11 * u}px "Segoe UI", Arial`; ctx.textAlign = 'left';
    ctx.fillText(label, lx + 12 * u, ty);
  };
  lamp(x + w * 0.40, s.gear ? 'GEAR ▼' : 'GEAR ▲', true, s.gear ? GREEN : AMBER);
  lamp(x + w * 0.53, 'FLAPS', s.flaps, CYAN);
  lamp(x + w * 0.64, 'BRAKE', s.brake, RED);
  ctx.textAlign = 'right';
  ctx.fillStyle = AMBER; ctx.font = `800 ${13 * u}px "Segoe UI", Arial`;
  ctx.fillText(`LARKSPUR · ${s.difficultyLabel}`, x + w - 18 * u, ty);
}

function drawWarning(ctx, W, H, s, u) {
  const blink = Math.sin(s.now * 9) > -0.2;
  if (!blink) return;
  const w = 300 * u, h = 44 * u, x = W / 2 - w / 2, y = H * 0.60;
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = 'rgba(140,18,8,0.88)'; ctx.fill();
  ctx.strokeStyle = '#ffb0a0'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = `900 ${20 * u}px "Segoe UI", Arial`;
  ctx.textAlign = 'center';
  ctx.fillText(`⚠ ${s.warning}`, W / 2, y + h / 2 + 1);
}
