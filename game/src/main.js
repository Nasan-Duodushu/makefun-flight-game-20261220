// main.js — Larkhaven Air Rally: flight model, rally rules, cameras, input and
// the render loop. Ten rings over a procedural coast, then a judged landing on
// runway 36. Keyboard and mouse, fully offline, no assets beyond this code.

import {
  Renderer, MeshBuilder, matPerspective, matLookAt, matMultiply, matModel,
  projectPoint, clamp, lerp, hex, D2R,
} from './gl.js';
import {
  buildTerrain, buildSea, buildStatics, buildClouds, buildRing, buildBeacon,
  buildRotor, terrainHeight, RINGS, RUNWAY,
} from './world.js';
import { buildPlane, buildProp, buildBlobShadow } from './plane.js';
import { drawHud } from './hud.js';
import { FlightAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const glCanvas = $('gl'), hudCanvas = $('hud'), hudCtx = hudCanvas.getContext('2d');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

const DIFFS = {
  cadet:   { label: 'CADET',   ringR: 47, wind: 0,   par: 420, forgiving: true,  scoreMul: 1 },
  captain: { label: 'CAPTAIN', ringR: 38, wind: 2.2, par: 330, forgiving: false, scoreMul: 1.5 },
  ace:     { label: 'ACE',     ringR: 30, wind: 4.5, par: 270, forgiving: false, scoreMul: 2.2 },
};

const renderer = new Renderer(glCanvas);
const terrainMesh = buildTerrain(renderer);
const seaMesh = buildSea(renderer);
const statics = buildStatics(renderer);
const cloudMesh = buildClouds(renderer);
const ringMesh = buildRing(renderer, 38);
const beaconMesh = buildBeacon(renderer);
const rotorMesh = buildRotor(renderer);
const planeMesh = buildPlane(renderer);
const prop = buildProp(renderer);
const shadowMesh = buildBlobShadow(renderer);
const audio = new FlightAudio();

// Ring approach directions (from the previous point on the course).
const COURSE_START = { x: -880, y: 262, z: 1420 };
const ringYaw = RINGS.map((ring, i) => {
  const prev = i === 0 ? COURSE_START : RINGS[i - 1];
  const dx = ring.x - prev.x, dz = ring.z - prev.z;
  return Math.atan2(dx, -dz) / D2R;   // heading of travel through the ring
});

const S = {
  mode: 'menu',            // menu | flying | paused | results
  phase: 'rings',          // rings | land | landed | free
  diff: 'captain',
  x: COURSE_START.x, y: COURSE_START.y, z: COURSE_START.z,
  heading: 24, pitch: 1, roll: 0, speed: 58, throttle: 0.72,
  gear: true, flaps: false, brake: false, grounded: false,
  ringIdx: 0, score: 0, time: 0, camera: 0, propAngle: 0,
  vsi: 0, warning: '', stallBeep: 0, finished: false,
  camPos: null, camTarget: null, attractAngle: 0.6,
  prevX: 0, prevY: 0, prevZ: 0, landingQuality: null, cloudDrift: 0,
};
let particles = [];
let toastTimer = 0;

function toast(msg, ms = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.style.opacity = '1';
  $('status').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = '0'; }, ms);
}

function resetFlight() {
  Object.assign(S, {
    phase: 'rings', x: COURSE_START.x, y: COURSE_START.y, z: COURSE_START.z,
    heading: 24, pitch: 1, roll: 0, speed: 58, throttle: 0.72,
    gear: true, flaps: false, brake: false, grounded: false,
    ringIdx: 0, score: 0, time: 0, vsi: 0, warning: '', finished: false,
    camPos: null, camTarget: null, landingQuality: null,
  });
  particles = [];
}

function startRally() {
  audio.start(); audio.click();
  resetFlight();
  S.mode = 'flying';
  $('menu').classList.add('hidden');
  $('results').classList.add('hidden');
  $('pause').classList.add('hidden');
  toast('✈ Cleared for the rally — first ring: Harbour Gate');
}

// ---------- input ----------
const keys = new Set();
let mouseSteer = null;   // {x:-1..1, y:-1..1} while the mouse button is held (drag-stick)
let mouseDown = false;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys.add(k);
  if (S.mode === 'menu' && (k === 'enter' || k === ' ')) startRally();
  else if (S.mode === 'flying') {
    if (k === 'g') { S.gear = !S.gear; audio.gear(); toast(S.gear ? 'Gear down — three greens' : 'Gear up'); }
    if (k === 'f') { S.flaps = !S.flaps; audio.click(); toast(S.flaps ? 'Flaps down' : 'Flaps up'); }
    if (k === 'b') { S.brake = !S.brake; toast(S.brake ? 'Wheel brake on' : 'Wheel brake off'); }
    if (k === 'c') { S.camera = (S.camera + 1) % 3; toast(['Chase view', 'Cockpit view', 'Wing view'][S.camera]); }
    if (k === 'm') toast(audio.toggleMute() ? 'Sound muted' : 'Sound on');
    if (k === 'p' || k === 'escape') pauseGame(true);
    if (k === 'r') startRally();
  } else if (S.mode === 'paused' && (k === 'p' || k === 'escape')) pauseGame(false);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('mousedown', (e) => { if (e.target === glCanvas) mouseDown = true; });
addEventListener('mouseup', () => { mouseDown = false; mouseSteer = null; });
addEventListener('mousemove', (e) => {
  if (!mouseDown) return;
  mouseSteer = { x: clamp((e.clientX / innerWidth - 0.5) * 2.4, -1, 1),
                 y: clamp((e.clientY / innerHeight - 0.5) * 2.4, -1, 1) };
});
let touchStart = null;
addEventListener('touchstart', (e) => { touchStart = e.touches[0]; }, { passive: true });
addEventListener('touchmove', (e) => {
  if (!touchStart) return;
  const t = e.touches[0];
  mouseSteer = { x: clamp((t.clientX - touchStart.clientX) / 140, -1, 1),
                 y: clamp((t.clientY - touchStart.clientY) / 140, -1, 1) };
}, { passive: true });
addEventListener('touchend', () => { touchStart = null; mouseSteer = null; });

function pauseGame(on) {
  if (on && S.mode === 'flying') { S.mode = 'paused'; $('pause').classList.remove('hidden'); }
  if (!on && S.mode === 'paused') { S.mode = 'flying'; $('pause').classList.add('hidden'); }
}
document.querySelectorAll('[data-diff]').forEach((btn) => {
  btn.addEventListener('click', () => {
    S.diff = btn.dataset.diff;
    document.querySelectorAll('[data-diff]').forEach((b) => b.classList.toggle('sel', b === btn));
    audio.start(); audio.click();
  });
});
$('startBtn').addEventListener('click', startRally);
$('resumeBtn').addEventListener('click', () => pauseGame(false));
$('restartBtn').addEventListener('click', startRally);
$('againBtn').addEventListener('click', startRally);
$('freeBtn').addEventListener('click', () => {
  $('results').classList.add('hidden');
  S.mode = 'flying'; S.phase = 'free'; S.finished = false;
  if (S.grounded) { S.throttle = 0.85; }
  toast('Free flight — Larkhaven is yours');
});

// ---------- flight model ----------
function forwardVec() {
  const h = S.heading * D2R, p = S.pitch * D2R;
  return [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
}

function stepFlight(dt, now) {
  const diff = DIFFS[S.diff];
  S.prevX = S.x; S.prevY = S.y; S.prevZ = S.z;
  S.time += dt;

  // Controls: keys win over mouse; mouse is a gentle stick.
  let rollIn = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  let pitchIn = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  if (rollIn === 0 && mouseSteer) rollIn = mouseSteer.x;
  if (pitchIn === 0 && mouseSteer) pitchIn = -mouseSteer.y;
  if (keys.has('w')) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.has('s')) S.throttle = clamp(S.throttle - dt * 0.55, 0, 1);

  if (S.grounded) {
    const accel = S.throttle * 15 - S.speed * 0.10 - (S.brake ? 13 : 0);
    S.speed = Math.max(0, S.speed + accel * dt);
    S.heading = (S.heading + rollIn * clamp(S.speed, 0, 22) * 0.55 * dt + 360) % 360;
    S.pitch = lerp(S.pitch, 0, dt * 4);
    S.roll = lerp(S.roll, 0, dt * 4);
    const h = S.heading * D2R;
    S.x += Math.sin(h) * S.speed * dt;
    S.z += -Math.cos(h) * S.speed * dt;
    S.y = terrainHeight(S.x, S.z) + 5.6;
    S.vsi = 0;
    if (S.speed > 36 && pitchIn > 0.25) { S.grounded = false; S.pitch = 7; toast('Airborne again'); }
    if (S.phase === 'landed' && S.speed < 7 && !S.finished) finishRally(true);
    return;
  }

  // Attitude: roll chases the stick, pitch is direct but damped.
  const targetRoll = rollIn * 58;
  S.roll += clamp(targetRoll - S.roll, -95 * dt, 95 * dt);
  if (Math.abs(rollIn) < 0.04) S.roll = lerp(S.roll, 0, dt * 1.4);
  S.pitch = clamp(S.pitch + pitchIn * 26 * dt, -32, 30);
  if (Math.abs(pitchIn) < 0.04) S.pitch = lerp(S.pitch, 0, dt * 0.55);

  // Coordinated turn from bank; energy trades between speed and height.
  const turnRate = Math.tan(S.roll * D2R) * 9.81 / Math.max(S.speed, 18) / D2R;
  S.heading = (S.heading + turnRate * dt + 360) % 360;
  const drag = 0.0038 * S.speed * S.speed * (S.flaps ? 1.45 : 1) * (S.gear ? 1.12 : 1);
  const thrust = S.throttle * 21;
  S.speed = clamp(S.speed + (thrust - drag - Math.sin(S.pitch * D2R) * 9.4) * dt, 12, 108);

  const stallSpeed = S.flaps ? 23 : 27;
  S.warning = '';
  if (S.speed < stallSpeed) {
    S.warning = 'STALL';
    S.pitch = clamp(S.pitch - 17 * dt, -32, 30);
    S.stallBeep -= dt;
    if (S.stallBeep <= 0) { audio.stall(); S.stallBeep = 0.55; }
  } else if (!S.gear && S.y - terrainHeight(S.x, S.z) < 130 && S.phase === 'land') {
    S.warning = 'GEAR UP';
  }

  const f = forwardVec();
  const gust = diff.wind * Math.sin(now * 0.7) * Math.sin(now * 0.23 + 2);
  S.x += (f[0] * S.speed + gust) * dt;
  S.y += f[1] * S.speed * dt;
  S.z += (f[2] * S.speed + diff.wind * 0.6 * Math.cos(now * 0.5)) * dt;
  S.vsi = f[1] * S.speed;
  S.y = Math.min(S.y, 1650);
  // Soft world edge: a gentle nudge back toward Larkhaven.
  const edge = Math.hypot(S.x, S.z);
  if (edge > 3300) { S.x *= 3300 / edge; S.z *= 3300 / edge; toast('Turning back toward Larkhaven…', 1600); }

  checkRing();
  checkGround(now);
  spawnTrail(dt);
}

function checkRing() {
  if (S.phase !== 'rings') return;
  const ring = RINGS[S.ringIdx];
  const h = ringYaw[S.ringIdx] * D2R;
  const n = [Math.sin(h), 0, -Math.cos(h)];
  const dPrev = (S.prevX - ring.x) * n[0] + (S.prevZ - ring.z) * n[2];
  const dNow = (S.x - ring.x) * n[0] + (S.z - ring.z) * n[2];
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return;
  const t = dPrev / (dPrev - dNow);
  const cx = lerp(S.prevX, S.x, t), cy = lerp(S.prevY, S.y, t), cz = lerp(S.prevZ, S.z, t);
  const radial = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  const R = DIFFS[S.diff].ringR;
  if (radial <= R) {
    const accuracy = 1 - radial / R;
    const points = Math.round((420 + 680 * accuracy * accuracy) * DIFFS[S.diff].scoreMul);
    S.score += points;
    burst(ring.x, ring.y, ring.z, accuracy);
    audio.ring(accuracy);
    S.ringIdx++;
    if (S.ringIdx >= RINGS.length) {
      S.phase = 'land';
      toast(`🏁 All rings! +${points} — now land on runway 36`, 4200);
    } else {
      toast(`${accuracy > 0.85 ? '🎯 Dead centre!' : '⭕ Ring clear!'} +${points} · Next: ${RINGS[S.ringIdx].name}`);
    }
  } else if (radial < R * 2.1) {
    audio.miss();
    toast(`Just outside ${ring.name} — loop round and thread it`, 2400);
  }
}

function checkGround(now) {
  const ground = terrainHeight(S.x, S.z);
  if (S.y > ground + 5.6) return;
  const onRunway = Math.abs(S.x - RUNWAY.x) < RUNWAY.width / 2 + 8 &&
                   Math.abs(S.z - RUNWAY.z) < RUNWAY.length / 2;
  const hdgDiff = Math.min(Math.abs(S.heading % 180), 180 - Math.abs(S.heading % 180));
  const gentle = S.vsi > (DIFFS[S.diff].forgiving ? -9 : -6.5);
  if (onRunway && S.gear && hdgDiff < 26 && gentle && S.speed < 62 && Math.abs(S.roll) < 18) {
    const softness = clamp(1 - Math.abs(S.vsi) / 6.5, 0, 1);
    S.landingQuality = softness;
    S.grounded = true;
    S.y = ground + 5.6;
    audio.thump(softness);
    burst(S.x, ground + 3, S.z, 0.4, true);
    if (S.phase === 'land') {
      S.phase = 'landed';
      toast(softness > 0.8 ? '🛬 Butter-smooth touchdown!' : '🛬 Touchdown — roll her out', 3800);
    } else if (S.phase === 'rings') {
      toast('Touch-and-go! The rings are still waiting', 3200);
    }
    return;
  }
  // A field, the sea, or a arrival too firm for the club insurance.
  if (DIFFS[S.diff].forgiving && S.phase !== 'land') {
    toast('🧑‍✈️ Your instructor grabs the stick — back in the air!', 3400);
    S.y = ground + 190; S.pitch = 4; S.roll = 0; S.speed = Math.max(S.speed, 46);
    audio.miss();
    return;
  }
  crash(ground < 1 ? 'You ditched in the bay. The lifeboat crew sends their regards.'
    : !S.gear ? 'Belly landing! The club mechanic is not amused.'
    : 'That arrival bent the Larkspur. Walk away, learn, fly again.');
}

function crash(message) {
  S.finished = true;
  audio.thump(0);
  showResults(false, message);
}

function finishRally(landed) {
  S.finished = true;
  const diff = DIFFS[S.diff];
  const timeBonus = Math.max(0, Math.round((diff.par - S.time) * 6));
  const landingBonus = Math.round(350 + 750 * (S.landingQuality ?? 0));
  S.score += timeBonus + landingBonus;
  audio.fanfare();
  showResults(true, '', { timeBonus, landingBonus });
}

function showResults(won, message, bonus = {}) {
  S.mode = 'results';
  $('resultKicker').textContent = won ? 'Rally complete' : 'Rally over';
  $('resultTitle').textContent = won
    ? (S.landingQuality > 0.8 ? 'Welcome home, ace' : 'Welcome home')
    : 'The Larkspur rests';
  const mins = `${Math.floor(S.time / 60)}:${String(Math.floor(S.time % 60)).padStart(2, '0')}`;
  $('resultStats').innerHTML = won
    ? `Rings <b>${S.ringIdx} / ${RINGS.length}</b> · Time <b>${mins}</b><br>` +
      `Landing <b>${Math.round((S.landingQuality ?? 0) * 100)}% smooth</b> (+${bonus.landingBonus})<br>` +
      `Time bonus <b>+${bonus.timeBonus}</b><br>Final score <b>${S.score.toLocaleString('en-GB')}</b>`
    : `${message}<br>Rings <b>${S.ringIdx} / ${RINGS.length}</b> · Score <b>${S.score.toLocaleString('en-GB')}</b>`;
  $('freeBtn').style.display = won ? '' : 'none';
  $('results').classList.remove('hidden');
  $('status').textContent = $('resultTitle').textContent;
}

// ---------- particles & birds ----------
function burst(x, y, z, power, dust = false) {
  for (let i = 0; i < (dust ? 26 : 46); i++) {
    const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.5) * 1.6;
    const sp = (dust ? 9 : 16 + power * 22) * (0.4 + Math.random());
    particles.push({
      x, y, z,
      vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + (dust ? 5 : 3), vz: Math.sin(a) * Math.cos(e) * sp,
      life: 0, ttl: dust ? 1.1 : 1.5,
      color: dust ? hex(0xd8c9a3) : [hex(0xffc94d), hex(0x7dff9a), hex(0x8fe3ff), hex(0xff8ab0)][i % 4],
      r: dust ? 2.6 : 1.7,
    });
  }
}
let trailAcc = 0;
function spawnTrail(dt) {
  trailAcc += dt;
  const hardTurn = Math.abs(S.roll) > 34 && S.speed > 48;
  if (!hardTurn || trailAcc < 0.045) return;
  trailAcc = 0;
  const h = S.heading * D2R;
  const right = [Math.cos(h), 0, Math.sin(h)];
  for (const sgn of [-1, 1]) {
    particles.push({
      x: S.x + right[0] * 13 * sgn, y: S.y - 1.2, z: S.z + right[2] * 13 * sgn,
      vx: 0, vy: -1.2, vz: 0, life: 0, ttl: 1.6, color: hex(0xffffff), r: 2.1, soft: true,
    });
  }
}
function buildDynamicMesh(now) {
  const b = new MeshBuilder();
  for (const p of particles) {
    const fade = 1 - p.life / p.ttl;
    b.sphere(p.x, p.y, p.z, p.r * (p.soft ? 1 + p.life * 1.6 : 1), p.color, 6, 0.8);
    void fade;
  }
  // Gulls riding a thermal over the harbour.
  for (let i = 0; i < 7; i++) {
    const a = now * 0.11 + i * 0.9;
    const gx = -980 + Math.cos(a) * (150 + i * 26);
    const gz = 480 + Math.sin(a) * (150 + i * 26);
    const gy = 300 + Math.sin(now * 0.6 + i) * 16 + i * 7;
    const flap = Math.sin(now * 7 + i * 1.7) * 3.4;
    const hx = -Math.sin(a), hz = Math.cos(a);
    const rx = Math.cos(a), rz = Math.sin(a);
    const nose = [gx + hx * 6, gy, gz + hz * 6], tail = [gx - hx * 6, gy, gz - hz * 6];
    b.tri(nose, tail, [gx + rx * 13, gy + flap, gz + rz * 13], hex(0xf4f8f8));
    b.tri(tail, nose, [gx - rx * 13, gy + flap, gz - rz * 13], hex(0xe2ecee));
  }
  return b.count ? renderer.upload(b) : null;
}

// ---------- objective helpers ----------
function objective() {
  if (S.phase === 'rings') {
    const r = RINGS[S.ringIdx];
    return { x: r.x, y: r.y, z: r.z, name: r.name };
  }
  if (S.phase === 'free') return { x: RUNWAY.x, y: 60, z: RUNWAY.z, name: 'Larkhaven Field' };
  return { x: RUNWAY.x, y: RUNWAY.elev + 26, z: RUNWAY.z + 180, name: 'Runway 36 threshold' };
}

// ---------- attract mode (menu backdrop) ----------
function stepAttract(dt, now) {
  S.attractAngle += dt * 0.055;
  const a = S.attractAngle;
  const cx = -350, cz = 500, R = 1050;
  S.x = cx + Math.cos(a) * R;
  S.z = cz + Math.sin(a) * R;
  S.y = 330 + Math.sin(now * 0.24) * 42;
  // Tangent heading for counter-clockwise travel.
  S.heading = ((Math.atan2(-Math.sin(a), -Math.cos(a)) / D2R) + 360) % 360;
  S.pitch = Math.cos(now * 0.24) * 3;
  S.roll = 17;
  S.speed = 56; S.throttle = 0.68; S.gear = true;
}

// ---------- render ----------
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 1.6);
  for (const c of [glCanvas, hudCanvas]) {
    c.width = Math.round(innerWidth * dpr);
    c.height = Math.round(innerHeight * dpr);
  }
}
addEventListener('resize', resize);
resize();

let lastT = performance.now() / 1000;
let frames = 0;

function frame() {
  requestAnimationFrame(frame);
  const nowMs = performance.now();
  const now = nowMs / 1000;
  const dt = clamp(now - lastT, 0, 0.6);
  lastT = now;

  if (!SHOT && S.mode === 'menu') stepAttract(dt, now);
  else if (!SHOT && S.mode === 'flying') {
    // Fixed substeps: the rally clock runs in real time even on a slow display.
    let remaining = dt;
    while (remaining > 0 && S.mode === 'flying') {
      const step = Math.min(remaining, 1 / 30);
      stepFlight(step, now);
      remaining -= step;
    }
  }

  // Particles always drift.
  for (const p of particles) {
    p.life += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (!p.soft) p.vy -= 13 * dt;
  }
  particles = particles.filter((p) => p.life < p.ttl);
  S.propAngle = (S.propAngle + dt * (4 + S.throttle * 46)) % (Math.PI * 2);
  S.cloudDrift = (S.cloudDrift + dt * 7) % 6400;
  audio.update(0.25 + S.throttle * 0.75, clamp(S.speed / 100, 0, 1), S.mode === 'flying');

  // Camera.
  const f = forwardVec();
  const hRad = S.heading * D2R;
  const right = [Math.cos(hRad), 0, Math.sin(hRad)];
  let eye, target, up = [0, 1, 0];
  if (S.camera === 1 && S.mode !== 'menu') {
    eye = [S.x + f[0] * 3, S.y + 4.6, S.z + f[2] * 3];
    target = [S.x + f[0] * 220, S.y + 4.6 + f[1] * 220, S.z + f[2] * 220];
    const bank = -S.roll * 0.85 * D2R;
    up = [right[0] * Math.sin(bank), Math.cos(bank), right[2] * Math.sin(bank)];
    S.camPos = eye; S.camTarget = target;
  } else {
    const dist = S.camera === 2 ? 58 : 37;
    const side = S.camera === 2 ? 30 : 0;
    const height = S.camera === 2 ? 9 : 11.5;
    const desired = [
      S.x - f[0] * dist + right[0] * side,
      S.y - f[1] * dist * 0.55 + height,
      S.z - f[2] * dist + right[2] * side,
    ];
    const menuShift = S.mode === 'menu' ? 62 : 0;
    const desiredTarget = [
      S.x + f[0] * 95 - right[0] * menuShift,
      S.y + f[1] * 95 + 3,
      S.z + f[2] * 95 - right[2] * menuShift,
    ];
    const k = S.camPos ? 1 - Math.exp(-dt * 5.2) : 1;
    S.camPos = S.camPos ? S.camPos.map((v, i) => lerp(v, desired[i], k)) : desired;
    S.camTarget = S.camTarget ? S.camTarget.map((v, i) => lerp(v, desiredTarget[i], k)) : desiredTarget;
    eye = S.camPos; target = S.camTarget;
    const bank = -S.roll * 0.42 * D2R;
    up = [right[0] * Math.sin(bank), Math.cos(bank), right[2] * Math.sin(bank)];
  }
  // Never let the chase camera dip under the terrain.
  eye = [eye[0], Math.max(eye[1], terrainHeight(eye[0], eye[2]) + 5), eye[2]];

  const W = glCanvas.width, H = glCanvas.height;
  const fov = 60 + clamp((S.speed - 45) / 60, 0, 1) * 9;
  const proj = matPerspective(fov, W / H, 0.5, 14000);
  const view = matLookAt(eye, target, up);
  const vp = matMultiply(proj, view);

  renderer.begin(W, H, eye, now);
  renderer.draw(terrainMesh, vp);
  renderer.draw(seaMesh, vp, undefined, { alpha: 0.94, water: true });
  renderer.draw(statics.mesh, vp);

  // Rings: next is pulsing gold with a beacon, done are green ghosts, rest cyan.
  RINGS.forEach((ring, i) => {
    const isNext = S.phase === 'rings' && i === S.ringIdx;
    const done = i < S.ringIdx;
    const scale = (DIFFS[S.diff].ringR / 38) * (isNext ? 1 + Math.sin(now * 4.2) * 0.022 : 1);
    const model = matModel(ring.x, ring.y, ring.z, 180 - ringYaw[i], 0, 0, scale);
    if (isNext) {
      renderer.draw(beaconMesh, vp, matModel(ring.x, ring.y, ring.z, 0, 0, 0, 1),
        { alpha: 0.13 + Math.sin(now * 4.2) * 0.05, emissive: 1 });
      renderer.draw(ringMesh, vp, model, { emissive: 0.85 });
    } else if (done) {
      renderer.draw(ringMesh, vp, model, { alpha: 0.22, emissive: 0.4 });
    } else {
      renderer.draw(ringMesh, vp, model, { alpha: 0.5, emissive: 0.35 });
    }
  });
  if (S.phase === 'land') {
    renderer.draw(beaconMesh, vp, matModel(RUNWAY.x, RUNWAY.elev + 40, RUNWAY.z + 330, 0, 0, 0, 1),
      { alpha: 0.15 + Math.sin(now * 4.2) * 0.05, emissive: 1 });
  }

  // Spinning turbine rotors.
  statics.turbines.forEach(([tx, tz], i) => {
    const ty = terrainHeight(tx, tz) + 98;
    renderer.draw(rotorMesh, vp,
      matModel(tx - 6, ty, tz + 6, 24, 0, (now * 55 + i * 40) % 360, 1), {});
  });

  // Blob shadow, then the aircraft.
  const groundY = Math.max(terrainHeight(S.x, S.z), 0);
  const agl = S.y - groundY;
  renderer.draw(shadowMesh, vp, matModel(S.x + agl * 0.18, groundY + 1.3, S.z + agl * 0.1, -S.heading, 0, 0,
    clamp(0.85 - agl / 1600, 0.35, 0.85)), { alpha: clamp(0.40 - agl / 1500, 0.05, 0.40) });

  const dyn = buildDynamicMesh(now);
  if (dyn) { renderer.draw(dyn, vp, undefined, { alpha: 0.92, emissive: 0.35 }); renderer.deleteMesh(dyn); }

  if (!(S.camera === 1 && S.mode !== 'menu')) {
    const planeModel = matModel(S.x, S.y, S.z, -S.heading, -S.pitch, S.roll, 0.62);
    renderer.draw(planeMesh, vp, planeModel, {});
    // Propeller at the nose, spun around the fuselage axis.
    const nose = [S.x + f[0] * 8.6, S.y + f[1] * 8.6 + 0.25, S.z + f[2] * 8.6];
    const propModel = matMultiply(
      matModel(nose[0], nose[1], nose[2], -S.heading, -S.pitch, S.roll, 0.62),
      matModel(0, 0, 0, 0, 0, S.propAngle / D2R, 1));
    renderer.draw(prop.disc, vp, propModel, { alpha: 0.07 + S.throttle * 0.07 });
    renderer.draw(prop.blades, vp, propModel, { alpha: 0.9 });
  }

  // Clouds last, drifting east; drawn twice for the wrap.
  for (const off of [S.cloudDrift - 6400, S.cloudDrift]) {
    renderer.draw(cloudMesh, vp, matModel(off, 0, 0, 0, 0, 0, 1), { alpha: 0.92, emissive: 0.42 });
  }

  // HUD.
  const obj = objective();
  const objDist = Math.hypot(obj.x - S.x, obj.y - S.y, obj.z - S.z);
  const objBearing = ((Math.atan2(obj.x - S.x, -(obj.z - S.z)) / D2R) + 360) % 360;
  let targetScreen = projectPoint(vp, [obj.x, obj.y, obj.z], hudCanvas.width, hudCanvas.height);
  if (!targetScreen) {
    const rel = ((objBearing - S.heading + 540) % 360) - 180;
    targetScreen = { x: rel >= 0 ? hudCanvas.width - 60 : 60, y: hudCanvas.height * 0.42 };
  }
  if (S.mode !== 'menu') {
    drawHud(hudCtx, hudCanvas.width, hudCanvas.height, {
      x: S.x, z: S.z, heading: S.heading, pitch: S.pitch, roll: S.roll,
      speedKt: S.speed * 1.944, altFt: Math.max(0, (S.y - RUNWAY.elev)) * 3.281,
      vsiFpm: S.vsi * 196.85, throttle: S.throttle,
      gear: S.gear, flaps: S.flaps, brake: S.brake,
      ringIdx: S.ringIdx, ringTotal: RINGS.length, score: S.score, time: S.time,
      phase: S.phase, objectiveName: obj.name, objectiveDist: objDist,
      objectiveBearing: objBearing, targetScreen,
      warning: S.mode === 'flying' ? S.warning : '',
      difficultyLabel: DIFFS[S.diff].label, now,
    });
  } else {
    hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  }

  frames++;
  if (frames === 4) window.__shotReady = true;
}

// ---------- screenshot poses (deterministic, for the entry's screenshots) ----------
function applyShotPose() {
  if (!SHOT) return;
  const poses = {
    hero:   { x: -762, y: 252, z: 1092, heading: 29, pitch: 2, roll: -15, speed: 61, throttle: 0.78, ringIdx: 0, score: 0, time: 18 },
    town:   { x: -628, y: 288, z: 568, heading: 55, pitch: 1, roll: 19, speed: 63, throttle: 0.8, ringIdx: 1, score: 1420, time: 52 },
    runway: { x: 468, y: 108, z: 1992, heading: 3, pitch: -4, roll: 4, speed: 41, throttle: 0.34, ringIdx: 10, score: 12480, time: 286, phase: 'land', flaps: true },
    start:  null,
  };
  if (SHOT === 'start') {
    Object.assign(S, { x: -980, y: 315, z: 1300, heading: 34, pitch: 1, roll: 14,
      speed: 57, throttle: 0.7, gear: true, camPos: null, camTarget: null });
    return;
  }
  const pose = poses[SHOT] || poses.hero;
  Object.assign(S, pose, { mode: 'flying', gear: true, camPos: null, camTarget: null });
  if (!pose.phase) S.phase = 'rings';
  $('menu').classList.add('hidden');
  // A few wingtip streamers for life in the still.
  for (let i = 0; i < 14; i++) {
    particles.push({
      x: S.x + (Math.random() - 0.5) * 30, y: S.y - 2 - Math.random() * 4, z: S.z + 16 + i * 7,
      vx: 0, vy: -0.6, vz: 0, life: i * 0.05, ttl: 2.2, color: hex(0xffffff), r: 2.3, soft: true,
    });
  }
}
applyShotPose();
window.__game = { state: S, startRally, RINGS, terrainHeight };
requestAnimationFrame(frame);
