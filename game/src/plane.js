// plane.js — the club's rally aircraft, "Larkspur": a cream-and-teal low-wing
// tourer modelled from lathed fuselage sections, tapered wings, a bubble canopy,
// spinning propeller and fixed tricycle gear. Nose toward -Z, wings along X.

import { MeshBuilder, hex, mixc, D2R } from './gl.js';

const CREAM = hex(0xf6efdd), TEAL = hex(0x14707e), RED = hex(0xc93a30),
      DARK = hex(0x22303a), GLASS = hex(0x2a5a74), METAL = hex(0xb9c4c9);

// Lathed fuselage: [z, radius, centreY] sections from spinner to tail cone.
// Colour bands: teal cheatline along the flanks, cream elsewhere, red tail tip.
function fuselage(b) {
  const sections = [
    [-13.5, 0.4, 0.4], [-12.6, 2.5, 0.3], [-10.5, 3.4, 0.2], [-7, 3.8, 0.25],
    [-3, 4.0, 0.45], [1, 3.9, 0.6], [5, 3.4, 0.85], [9, 2.7, 1.1],
    [13, 1.9, 1.35], [16.5, 1.15, 1.55], [18.5, 0.45, 1.7],
  ];
  const SEG = 14;
  const point = (s, i) => {
    const [z, r, cy] = sections[s];
    const a = (i / SEG) * Math.PI * 2;
    return [Math.cos(a) * r, cy + Math.sin(a) * r * 0.94, z];
  };
  for (let s = 0; s < sections.length - 1; s++) {
    for (let i = 0; i < SEG; i++) {
      const aMid = ((i + 0.5) / SEG) * Math.PI * 2;
      const side = Math.abs(Math.cos(aMid));          // 1 at the flanks
      const height = Math.sin(aMid);                  // 1 at the top
      let color = CREAM;
      if (side > 0.72 && height > -0.45 && height < 0.35 && s > 1 && s < 9) color = TEAL;  // cheatline
      if (height < -0.75) color = mixc(CREAM, TEAL, 0.35);                                 // belly shading
      if (s >= 9) color = RED;
      if (s === 0) color = RED;                                                            // spinner
      b.quad(point(s, i), point(s, i + 1), point(s + 1, i + 1), point(s + 1, i), color);
    }
  }
  // Exhaust stubs + cooling inlets on the cowling.
  for (const sgn of [-1, 1]) {
    b.tube([sgn * 2.9, -1.4, -9.5], [sgn * 3.6, -2.1, -6.5], 0.55, DARK, 6);
    b.sphere(sgn * 2.2, 0.7, -12.2, 1.05, DARK, 8, 0.8);
  }
}

// Tapered, slightly swept wing panel from root to tip (one side).
function wingPanel(b, sgn, rootX, tipX, rootLead, rootTrail, tipLead, tipTrail, y, thick, color, tipColor) {
  const P = (x, yy, z) => [sgn * x, yy, z];
  const t = thick / 2;
  const top = [P(rootX, y + t, rootLead), P(tipX, y + t, tipLead), P(tipX, y + t, tipTrail), P(rootX, y + t, rootTrail)];
  const bot = top.map(([x, yy, z]) => [x, yy - thick, z]);
  if (sgn > 0) { b.quad(top[3], top[2], top[1], top[0], color); b.quad(bot[0], bot[1], bot[2], bot[3], mixc(color, DARK, 0.25)); }
  else { b.quad(top[0], top[1], top[2], top[3], color); b.quad(bot[3], bot[2], bot[1], bot[0], mixc(color, DARK, 0.25)); }
  b.quad(top[0], bot[0], bot[1], top[1], color);   // leading edge
  b.quad(top[2], bot[2], bot[3], top[3], color);   // trailing edge
  b.quad(top[1], bot[1], bot[2], top[2], tipColor); // tip cap
}

export function buildPlane(renderer) {
  const b = new MeshBuilder();
  fuselage(b);

  // Bubble canopy with a cream frame spine.
  b.sphere(0, 3.1, -1.6, 3.1, GLASS, 12, 0.78);
  b.box(0, 5.15, -1.6, 0.7, 0.8, 6.4, CREAM);
  b.box(0, 3.4, 2.6, 4.6, 2.6, 1.4, CREAM);         // headrest fairing

  // Main wing (low wing, red tips, teal aileron bands) + tailplane + fin.
  for (const sgn of [-1, 1]) {
    wingPanel(b, sgn, 2.6, 21.5, -5.6, 1.8, -4.1, 0.9, -1.7, 1.15, CREAM, RED);
    wingPanel(b, sgn, 13.5, 21.2, 0.4, 1.55, -0.1, 0.85, -1.62, 1.24, TEAL, RED);
    wingPanel(b, sgn, 1.2, 8.6, 13.6, 17.6, 14.6, 17.4, 2.1, 0.8, CREAM, TEAL);
    // Navigation lights: red port, green starboard.
    b.sphere(sgn * 21.6, -1.5, -1.6, 0.85, sgn < 0 ? hex(0xff3020) : hex(0x20e070), 8);
    // Fixed gear: leg fairing, wheel, spat stripe.
    b.tube([sgn * 6.4, -2.2, -2.6], [sgn * 7.6, -6.4, -2.2], 0.85, TEAL, 7);
    b.tube([sgn * 7.6, -6.6, -2.2], [sgn * 8.9, -6.6, -2.2], 2.15, DARK, 10);
    b.sphere(sgn * 8.95, -6.6, -2.2, 1.05, METAL, 8);
  }
  // Fin + rudder with a red flash.
  b.quad([0, 2.2, 11.5], [0, 9.6, 15.2], [0, 9.2, 18.2], [0, 2.4, 18.4], CREAM);
  b.quad([0.28, 5.4, 14.2], [0.28, 9.6, 15.2], [0.28, 9.2, 18.2], [0.28, 5.2, 18.3], RED);
  b.quad([-0.28, 9.6, 15.2], [-0.28, 5.4, 14.2], [-0.28, 5.2, 18.3], [-0.28, 9.2, 18.2], RED);
  b.sphere(0, 9.8, 16.6, 0.8, hex(0xff4030), 8);    // tail beacon

  // Nose gear.
  b.tube([0, -2.6, -9.8], [0, -6.2, -10.1], 0.7, METAL, 6);
  b.tube([-0.85, -6.7, -10.1], [0.85, -6.7, -10.1], 1.75, DARK, 10);

  // Pitot tube + aerial mast + wire to the fin.
  b.tube([-13, -2.6, -4.4], [-13, -2.6, -7.4], 0.22, METAL, 4);
  b.tube([0, 5.2, 1.8], [0, 8.0, 2.6], 0.28, DARK, 4);
  b.tube([0, 8.0, 2.6], [0, 9.4, 15.6], 0.09, DARK, 3);

  return renderer.upload(b);
}

// Propeller: three blades + a translucent blur disc, spun around Z at the nose.
export function buildProp(renderer) {
  const b = new MeshBuilder();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const px = -dy, py = dx;
    b.quad(
      [dx * 1.6 - px * 0.95, dy * 1.6 - py * 0.95, 0],
      [dx * 1.6 + px * 0.95, dy * 1.6 + py * 0.95, 0],
      [dx * 8.6 + px * 0.55, dy * 8.6 + py * 0.55, 0],
      [dx * 8.6 - px * 0.55, dy * 8.6 - py * 0.55, 0], DARK);
    b.quad(
      [dx * 7.5 - px * 0.62, dy * 7.5 - py * 0.62, 0.06],
      [dx * 7.5 + px * 0.62, dy * 7.5 + py * 0.62, 0.06],
      [dx * 8.6 + px * 0.55, dy * 8.6 + py * 0.55, 0.06],
      [dx * 8.6 - px * 0.55, dy * 8.6 - py * 0.55, 0.06], hex(0xffc94d));
  }
  b.sphere(0, 0, -0.4, 1.5, RED, 10, 1);
  const blades = renderer.upload(b);

  const d = new MeshBuilder();
  const SEG = 36;
  for (let i = 0; i < SEG; i++) {
    const a1 = (i / SEG) * Math.PI * 2, a2 = ((i + 1) / SEG) * Math.PI * 2;
    d.tri([0, 0, 0],
      [Math.cos(a1) * 8.8, Math.sin(a1) * 8.8, 0],
      [Math.cos(a2) * 8.8, Math.sin(a2) * 8.8, 0], hex(0x9fb6c0));
  }
  const disc = renderer.upload(d);
  return { blades, disc };
}

// Soft elliptical blob shadow, laid on the terrain under the aircraft.
export function buildBlobShadow(renderer) {
  const b = new MeshBuilder();
  const SEG = 28;
  for (let i = 0; i < SEG; i++) {
    const a1 = (i / SEG) * Math.PI * 2, a2 = ((i + 1) / SEG) * Math.PI * 2;
    b.tri([0, 0, 0],
      [Math.cos(a1) * 24, 0, Math.sin(a1) * 15],
      [Math.cos(a2) * 24, 0, Math.sin(a2) * 15], hex(0x10222e));
  }
  return renderer.upload(b);
}

export { D2R };
