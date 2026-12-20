// world.js — Larkhaven itself: a procedural island coast with an old town, a river,
// patchwork fields, pine hills, snow peaks, a lighthouse, a bridge, wind turbines,
// sailboats and runway 36. Everything is generated from a fixed seed, so the place
// is identical for every pilot. Coordinates: +X east, -Z north, metres throughout.

import { MeshBuilder, hex, mixc, clamp, lerp, smoothstep, mulberry32, D2R } from './gl.js';

export const RUNWAY = { x: 500, z: 1100, length: 920, width: 62, heading: 0, elev: 16 };
export const TOWN = { x: -520, z: 620 };

// The rally course: ten rings, then home to runway 36 (approach from the south).
export const RINGS = [
  { x: -650, y: 242, z: 900,  name: 'Harbour Gate' },
  { x: -260, y: 300, z: 330,  name: 'Old Town' },
  { x: 330,  y: 372, z: -160, name: 'River Bend' },
  { x: 940,  y: 510, z: -640, name: 'Pine Foothills' },
  { x: 1520, y: 700, z: -1240, name: 'Larkspur Pass' },
  { x: 1780, y: 640, z: -260, name: 'East Ridge' },
  { x: 1300, y: 500, z: 470,  name: 'Turbine Hill' },
  { x: 620,  y: 390, z: 1330, name: 'Field Circuit' },
  { x: -60,  y: 320, z: 1820, name: 'South Downs' },
  { x: 500,  y: 215, z: 2180, name: 'Final Approach' },
];

// River centreline, from the Larkspur hills down to the sea.
const RIVER = [
  [1900, -1750], [1500, -1300], [1150, -950], [820, -640], [470, -330],
  [120, -120], [-260, 40], [-680, 130], [-1080, 190], [-1500, 260], [-1950, 330],
];

function distToPolyline(x, z, pts) {
  let best = 1e9;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
  }
  return best;
}

// Small value-noise field for hills and colour variation.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, z, scale) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  return lerp(
    lerp(hash2(ix, iz), hash2(ix + 1, iz), sx),
    lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), sx), sz);
}

const PEAKS = [
  [1950, -1750, 440, 1050], [2350, -520, 340, 900], [1450, -2350, 320, 840],
  [2450, 650, 240, 860], [2050, 1650, 190, 760],
];

export function terrainHeight(x, z) {
  const shoreX = -1550 + 300 * Math.sin(z * 0.00055 + 1.2) + 150 * Math.sin(z * 0.0016);
  const land = smoothstep(-260, 700, x - shoreX);
  let h = -16 + land * 40;
  // Rolling ground rising to the east, then the Larkspur peaks.
  const eastness = smoothstep(-700, 1900, x);
  h += land * eastness * (70 * noise(x, z, 900) + 38 * noise(x, z, 380) + 14 * noise(x, z, 150));
  for (const [px, pz, ph, pr] of PEAKS) {
    const d = Math.hypot(x - px, z - pz);
    h += ph * Math.exp(-(d * d) / (pr * pr)) * land;
  }
  // Carve the river valley with long, gentle banks.
  const rd = distToPolyline(x, z, RIVER);
  if (rd < 560 && land > 0.05) {
    const carved = Math.min(h, 8 + Math.max(0, rd - 42) * 0.5);
    h = lerp(carved, h, smoothstep(190, 560, rd));
  }
  // South Downs: gentle farmland (before the airfield/town flattening below,
  // so the runway terrace is never buried under a field).
  const farm = smoothstep(420, 900, z) * smoothstep(1500, 900, Math.abs(x - 100));
  h = lerp(h, 22 + 16 * noise(x, z, 700), farm * 0.75 * land);
  // Flatten the airfield and the town terrace.
  const rdx = Math.abs(x - RUNWAY.x), rdz = Math.abs(z - RUNWAY.z);
  const airfield = smoothstep(300, 90, Math.max(rdx - 130, rdz - 560));
  h = lerp(h, RUNWAY.elev, airfield);
  const td = Math.hypot((x - TOWN.x) / 560, (z - TOWN.z) / 470);
  h = lerp(h, 15, smoothstep(1.15, 0.55, td));
  return h;
}

function terrainColor(x, z, h, slope) {
  const n = noise(x + 4000, z - 2000, 260);
  const sand = hex(0xe8d49a), grass = hex(0x6fae4e), meadow = hex(0x8fbf57);
  const forest = hex(0x2f6b3a), rock = hex(0x8a8578), snow = hex(0xf4f8fa);
  let c;
  if (h < 1.5) c = mixc(hex(0x9db98a), sand, smoothstep(-14, 1.5, h));       // seabed to beach
  else if (h < 6) c = sand;
  else {
    c = mixc(grass, meadow, n);
    c = mixc(c, forest, smoothstep(0.58, 0.78, noise(x, z, 520)) * 0.8);     // woodland patches
    // Patchwork fields on the flat southern farmland.
    const farm = smoothstep(520, 950, z) * smoothstep(1550, 950, Math.abs(x - 80)) * smoothstep(60, 34, h);
    if (farm > 0.03) {
      const cell = hash2(Math.floor(x / 340), Math.floor(z / 300));
      const fieldCols = [hex(0x7fb84f), hex(0xd9b95c), hex(0x9cc45e), hex(0xc8a86a), hex(0x5f9e46)];
      c = mixc(c, fieldCols[Math.floor(cell * fieldCols.length)], farm * 0.9);
    }
    c = mixc(c, hex(0x7d9a52), smoothstep(140, 320, h) * 0.55);              // high pasture
    c = mixc(c, rock, smoothstep(0.9, 1.6, slope));                          // crags
    c = mixc(c, snow, smoothstep(465, 585, h) * smoothstep(0.85, 0.35, slope));
  }
  const jitter = 0.96 + 0.08 * noise(x, z, 90);
  return [c[0] * jitter, c[1] * jitter, c[2] * jitter];
}

export function buildTerrain(renderer) {
  const SIZE = 6800, N = 152, step = SIZE / N;
  const heights = [], colors = [], normals = [];
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const x = -SIZE / 2 + i * step, z = -SIZE / 2 + j * step;
      const h = terrainHeight(x, z);
      heights.push(h);
      const e = 26;
      const dx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
      const dz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
      const slope = Math.hypot(dx, dz) / (2 * e);
      colors.push(terrainColor(x, z, h, slope));
      const inv = 1 / Math.hypot(dx / (2 * e), 1, dz / (2 * e));
      normals.push([-(dx / (2 * e)) * inv, inv, -(dz / (2 * e)) * inv]);
    }
  }
  const b = new MeshBuilder();
  const P = (i, j) => [-SIZE / 2 + i * step, heights[j * (N + 1) + i], -SIZE / 2 + j * step];
  const C = (i, j) => colors[j * (N + 1) + i];
  const Nr = (i, j) => normals[j * (N + 1) + i];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    b.triSmooth(P(i, j), P(i, j + 1), P(i + 1, j), C(i, j), C(i, j + 1), C(i + 1, j), Nr(i, j), Nr(i, j + 1), Nr(i + 1, j));
    b.triSmooth(P(i + 1, j), P(i, j + 1), P(i + 1, j + 1), C(i + 1, j), C(i, j + 1), C(i + 1, j + 1), Nr(i + 1, j), Nr(i, j + 1), Nr(i + 1, j + 1));
  }
  return renderer.upload(b);
}

export function buildSea(renderer) {
  const b = new MeshBuilder();
  const N = 28, SIZE = 11000;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x0 = -SIZE / 2 + (i / N) * SIZE, x1 = -SIZE / 2 + ((i + 1) / N) * SIZE;
    const z0 = -SIZE / 2 + (j / N) * SIZE, z1 = -SIZE / 2 + ((j + 1) / N) * SIZE;
    const cAt = (x) => mixc(hex(0x2e7fa8), hex(0x63c2c9), smoothstep(-3400, -1300, x));
    // Two triangles with per-vertex colour via three flat quads is overkill; shade by centre.
    b.quad([x0, 0, z0], [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], cAt((x0 + x1) / 2));
  }
  return renderer.upload(b);
}

// Ribbon that hugs the terrain (roads) or floats at a fixed height (river surface).
function ribbon(b, pts, width, color, yMode) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * width / 2, nz = dx / len * width / 2;
    const Y = (x, z) => yMode === 'ground' ? terrainHeight(x, z) + 0.55 : Math.max(terrainHeight(x, z) + 0.7, 2.2);
    b.quad(
      [ax - nx, Y(ax - nx, az - nz), az - nz], [ax + nx, Y(ax + nx, az + nz), az + nz],
      [bx + nx, Y(bx + nx, bz + nz), bz + nz], [bx - nx, Y(bx - nx, bz - nz), bz - nz], color);
  }
}

export function buildStatics(renderer) {
  const b = new MeshBuilder();
  const rng = mulberry32(19620612);

  // River surface + foam edge.
  ribbon(b, RIVER, 74, hex(0x3d9db8), 'water');
  ribbon(b, RIVER, 40, hex(0x6fc7d4), 'water');

  // Roads: coast road, town-to-airfield, and a lane up to Turbine Hill.
  ribbon(b, [[-1250, 2100], [-1150, 1300], [-1020, 620], [-900, -100], [-820, -900], [-700, -1700]], 15, hex(0x5a5e60), 'ground');
  ribbon(b, [[TOWN.x + 120, TOWN.z + 60], [-120, 780], [220, 920], [RUNWAY.x - 90, RUNWAY.z + 120]], 15, hex(0x5a5e60), 'ground');
  ribbon(b, [[RUNWAY.x + 60, RUNWAY.z - 420], [820, 520], [1120, 430], [1330, 380]], 11, hex(0x6b6f6a), 'ground');

  // ---- Old town: pastel houses on a slightly rotated street grid, church, harbour.
  const wallCols = [0xf2e3c6, 0xecc9a3, 0xf6efe0, 0xe8b4a0, 0xdfe8d8, 0xf3d9b8, 0xe6d3e8].map(hex);
  const roofCols = [0xb5502f, 0x9c4630, 0x6e7f8a, 0xc26a3a, 0x7a4a3a].map(hex);
  const rot = -11;
  for (let gx = -6; gx <= 6; gx++) for (let gz = -5; gz <= 5; gz++) {
    if (rng() < 0.16) continue;
    const lx = gx * 66 + (rng() - 0.5) * 18, lz = gz * 63 + (rng() - 0.5) * 16;
    const c = Math.cos(rot * D2R), s = Math.sin(rot * D2R);
    const x = TOWN.x + lx * c + lz * s, z = TOWN.z - lx * s + lz * c;
    const y = terrainHeight(x, z);
    if (y < 4) continue;
    const w = 24 + rng() * 18, d = 22 + rng() * 15, hgt = 15 + rng() * 20 + (Math.abs(gx) < 2 && Math.abs(gz) < 2 ? 13 : 0);
    b.box(x, y + hgt / 2, z, w, hgt, d, wallCols[Math.floor(rng() * wallCols.length)], rot + (rng() - 0.5) * 4);
    b.cone(x, y + hgt, z, Math.max(w, d) * 0.66, 9 + rng() * 6, roofCols[Math.floor(rng() * roofCols.length)], 4);
    // Lit shopfront strip on some ground floors.
    if (rng() < 0.4) b.box(x, y + 5, z + d / 2 + 0.6, w * 0.7, 8, 1.2, hex(0xffd98a), rot);
  }
  // Church with a spire, town square fountain, harbour pier.
  {
    const x = TOWN.x - 60, z = TOWN.z - 140, y = terrainHeight(x, z);
    b.box(x, y + 22, z, 44, 44, 86, hex(0xe8ddc8), rot);
    b.cone(x, y + 44, z, 40, 26, hex(0x5a6e7a), 4);
    b.box(x + 34, y + 46, z - 30, 26, 92, 26, hex(0xded0b4), rot);
    b.cone(x + 34, y + 92, z - 30, 21, 52, hex(0x3f6b6e), 4);
    b.sphere(x + 34, y + 148, z - 30, 4.5, hex(0xffc94d), 8);
  }
  {
    const px = -1120, pz = 760;
    b.box(px, 4, pz, 260, 7, 34, hex(0x8a7a66), 8);
    for (let i = 0; i < 7; i++) b.box(px - 110 + i * 36, 10, pz - 12, 4, 12, 4, hex(0x6e5f4e));
  }

  // Lighthouse on the point, red-and-white bands.
  {
    const x = -1240, z = -260, y = Math.max(terrainHeight(x, z), 2);
    for (let i = 0; i < 5; i++)
      b.tube([x, y + i * 17, z], [x, y + (i + 1) * 17, z], 15 - i * 1.4, i % 2 ? hex(0xf4f1e8) : hex(0xc93a30), 12);
    b.tube([x, y + 85, z], [x, y + 99, z], 10, hex(0x2c3e46), 10);
    b.sphere(x, y + 92, z, 7.5, hex(0xffe9a3), 10);
    b.cone(x, y + 99, z, 13, 12, hex(0x2c3e46), 10);
    b.box(x + 44, y + 11, z + 20, 52, 22, 36, hex(0xf2e3c6), 14);
    b.cone(x + 44, y + 22, z + 20, 38, 15, hex(0xb5502f), 4);
  }

  // Suspension bridge over the river bend.
  {
    const ax = 250, az = -275, bx = 620, bz = -55;
    const ay = 66, by = 66;
    for (let i = 0; i < 14; i++) {
      const t0 = i / 14, t1 = (i + 1) / 14;
      const sag = (t) => Math.sin(t * Math.PI) * 7;
      const p0 = [lerp(ax, bx, t0), lerp(ay, by, t0) + sag(t0), lerp(az, bz, t0)];
      const p1 = [lerp(ax, bx, t1), lerp(ay, by, t1) + sag(t1), lerp(az, bz, t1)];
      b.tube(p0, p1, 7.5, hex(0xd8dde0), 6);
      b.tube([p0[0], p0[1] + 3.4, p0[2]], [p1[0], p1[1] + 3.4, p1[2]], 1.1, hex(0xc93a30), 4);
    }
    for (const t of [0.22, 0.78]) {
      const x = lerp(ax, bx, t), z = lerp(az, bz, t);
      const gy = terrainHeight(x, z);
      b.box(x, (gy + 150) / 2, z, 13, 150 - gy, 13, hex(0xe8ecec));
      for (let i = 0; i <= 10; i++) {
        const tt = i / 10, dx = lerp(ax, bx, tt), dz = lerp(az, bz, tt);
        b.tube([x, 148, z], [dx, 70 + Math.sin(tt * Math.PI) * 7, dz], 0.55, hex(0x9fb4bc), 3);
      }
    }
  }

  // Pine forest + a few round orchard trees.
  let planted = 0, guard = 0;
  while (planted < 680 && guard++ < 9000) {
    const x = -2400 + rng() * 5200, z = -2800 + rng() * 5600;
    const h = terrainHeight(x, z);
    if (h < 9 || h > 330) continue;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < 520) continue;
    if (Math.abs(x - RUNWAY.x) < 260 && Math.abs(z - RUNWAY.z) < 720) continue;
    if (z > 560 && Math.abs(x - 80) < 1250 && rng() < 0.82) continue;   // keep farmland open
    if (noise(x, z, 520) < 0.52 && rng() < 0.75) continue;              // cluster in woods
    const s = 0.8 + rng() * 0.9;
    b.tube([x, h - 1, z], [x, h + 7 * s, z], 1.5 * s, hex(0x6e4a2f), 5);
    if (rng() < 0.78) {
      const green = mixc(hex(0x26532f), hex(0x3f7d3a), rng());
      b.cone(x, h + 5 * s, z, 9 * s, 20 * s, green, 7);
      b.cone(x, h + 15 * s, z, 6.5 * s, 15 * s, green, 7);
    } else {
      b.sphere(x, h + 14 * s, z, 9.5 * s, mixc(hex(0x4d8f3d), hex(0x7ab04c), rng()), 8, 0.85);
    }
    planted++;
  }

  // Sailboats in the bay.
  for (let i = 0; i < 9; i++) {
    const x = -1750 - rng() * 900, z = -900 + rng() * 2400, a = rng() * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const bow = [x + dx * 17, 3, z + dz * 17], sternL = [x - dx * 13 - dz * 5, 3, z - dz * 13 + dx * 5];
    const sternR = [x - dx * 13 + dz * 5, 3, z - dz * 13 - dx * 5];
    b.tri(bow, sternL, sternR, hex(0xf0ece2));
    b.tri([x, 2, z], sternL, sternR, hex(0xc93a30));
    b.tube([x, 3, z], [x, 34, z], 0.8, hex(0x8a7a66), 4);
    b.tri([x, 33, z], [x, 6, z], [x - dx * 15, 6, z - dz * 15], hex(0xffffff));
    b.tri([x, 30, z], [x + dx * 13, 6, z + dz * 13], [x, 6, z], hex(0xf6e8c8));
  }

  // Wind turbine towers (rotors are drawn separately so they can spin).
  const turbines = [[1180, 330], [1330, 470], [1470, 300], [1030, 520]];
  for (const [x, z] of turbines) {
    const y = terrainHeight(x, z);
    b.tube([x, y, z], [x, y + 96, z], 3.4, hex(0xeef2f2), 8);
    b.box(x, y + 98, z, 7, 7, 16, hex(0xdfe6e6), 24);
  }

  // ---- Airfield: runway 36, markings, threshold, PAPI, hangars, tower, windsock.
  const R = RUNWAY, y = R.elev;
  b.box(R.x, y + 0.4, R.z, R.width + 26, 0.8, R.length + 60, hex(0x7d8a72));           // apron grass strip
  b.box(R.x, y + 0.9, R.z, R.width, 1.0, R.length, hex(0x3c4147));                     // asphalt
  b.box(R.x + R.width / 2 + 66, y + 0.7, R.z + 60, 92, 0.8, 620, hex(0x565d63));       // taxiway/apron
  for (let i = 0; i < 12; i++)                                                          // centreline dashes
    b.box(R.x, y + 1.55, R.z - R.length / 2 + 60 + i * 72, 2.6, 0.3, 36, hex(0xf4f6f2));
  for (const side of [-1, 1])                                                           // edge lines
    b.box(R.x + side * (R.width / 2 - 2.4), y + 1.5, R.z, 2.2, 0.3, R.length - 16, hex(0xf4f6f2));
  for (let i = 0; i < 6; i++)                                                           // threshold piano keys (south end)
    b.box(R.x - 24 + i * 9.6, y + 1.55, R.z + R.length / 2 - 34, 5.4, 0.3, 46, hex(0xffffff));
  for (let i = 0; i < 6; i++)
    b.box(R.x - 24 + i * 9.6, y + 1.55, R.z - R.length / 2 + 34, 5.4, 0.3, 46, hex(0xffffff));
  for (let i = 0; i < 9; i++) for (const side of [-1, 1])                               // edge lights
    b.sphere(R.x + side * (R.width / 2 + 7), y + 2.4, R.z - R.length / 2 + 30 + i * (R.length - 60) / 8, 1.7, hex(0xffe9a3), 6);
  for (let i = 0; i < 4; i++)                                                           // PAPI boxes
    b.box(R.x - R.width / 2 - 20 - i * 9, y + 2, R.z + R.length / 2 - 150, 6, 3.4, 4, i < 2 ? hex(0xffffff) : hex(0xff4030));
  // Hangars + clubhouse + tower.
  for (let i = 0; i < 3; i++) {
    const hx = R.x + 190, hz = R.z - 260 + i * 190;
    b.box(hx, y + 17, hz, 92, 34, 120, i % 2 ? hex(0xb9c8cc) : hex(0x9fb6a8));
    b.cone(hx, y + 34, hz, 74, 24, hex(0x6e7f8a), 4);
    b.box(hx - 47, y + 13, hz, 2, 26, 84, hex(0x54626a));
  }
  b.box(R.x + 185, y + 13, R.z + 330, 84, 26, 60, hex(0xf2e3c6));
  b.cone(R.x + 185, y + 26, R.z + 330, 56, 20, hex(0xb5502f), 4);
  b.box(R.x + 150, y + 42, R.z + 210, 20, 84, 20, hex(0xe8ddc8));
  b.box(R.x + 150, y + 90, R.z + 210, 34, 13, 34, hex(0x274b5c));
  b.cone(R.x + 150, y + 97, R.z + 210, 27, 13, hex(0x3f6b6e), 4);
  // Parked club aircraft (simple silhouettes).
  for (let i = 0; i < 3; i++) {
    const px = R.x + 96, pz = R.z - 180 + i * 150, a = 18 + i * 24;
    b.box(px, y + 5, pz, 5, 5, 30, hex(0xf4f1e8), a);
    b.box(px, y + 7, pz, 42, 1.6, 9, [hex(0xc93a30), hex(0x2e7fa8), hex(0xffb62e)][i], a);
    b.box(px, y + 9, pz + 14, 15, 1.4, 6, hex(0xf4f1e8), a);
  }
  // Windsock.
  b.tube([R.x - 95, y, R.z + 260], [R.x - 95, y + 30, R.z + 260], 0.9, hex(0xd8dde0), 5);
  b.cone(R.x - 86, y + 24, R.z + 260, 4.6, 17, hex(0xff7a26), 8);

  return { mesh: renderer.upload(b), turbines };
}

// Puffy cumulus: merged flattened spheres, drawn translucent and drifted.
export function buildClouds(renderer) {
  const b = new MeshBuilder();
  const rng = mulberry32(777);
  for (let i = 0; i < 26; i++) {
    const cx = -3200 + rng() * 6400, cz = -3200 + rng() * 6400, cy = 980 + rng() * 460;
    const puffs = 4 + Math.floor(rng() * 4);
    for (let p = 0; p < puffs; p++) {
      const r = 55 + rng() * 95;
      b.sphere(cx + (rng() - 0.5) * 260, cy + (rng() - 0.5) * 36, cz + (rng() - 0.5) * 150,
        r, mixc(hex(0xffffff), hex(0xdfeaf2), rng() * 0.6), 11, 0.55);
    }
  }
  return renderer.upload(b);
}

// One rally ring (chequered torus) — recoloured by emissive/alpha at draw time.
export function buildRing(renderer, radius) {
  const b = new MeshBuilder();
  b.torus(0, 0, 0, radius, 2.6, hex(0xffb62e), 44, 10);
  return renderer.upload(b);
}

// Vertical beacon pillar for the next ring (additive-looking translucent gold).
export function buildBeacon(renderer) {
  const b = new MeshBuilder();
  b.tube([0, -420, 0], [0, 130, 0], 1.5, hex(0xffd76a), 8);
  return renderer.upload(b);
}

// Turbine rotor: three blades around a hub, facing -Z.
export function buildRotor(renderer) {
  const b = new MeshBuilder();
  b.sphere(0, 0, 0, 4.2, hex(0xeef2f2), 8);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const tip = [Math.cos(a) * 46, Math.sin(a) * 46, 0];
    const side = [Math.cos(a + Math.PI / 2) * 3.4, Math.sin(a + Math.PI / 2) * 3.4, 0];
    b.quad([-side[0], -side[1], 0], [side[0], side[1], 0],
      [tip[0] + side[0] * 0.25, tip[1] + side[1] * 0.25, 0],
      [tip[0] - side[0] * 0.25, tip[1] - side[1] * 0.25, 0], hex(0xf4f8f8));
  }
  return renderer.upload(b);
}
