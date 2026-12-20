// gl.js — a tiny original WebGL1 renderer: one lit, fogged shader for everything,
// a triangle-soup mesh builder, and the matrix maths the game needs. No library,
// no network: the whole 3D world is generated from code at load.

export const hex = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
export const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const D2R = Math.PI / 180;

// Deterministic RNG so every visitor (and every screenshot) sees the same Larkhaven.
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- matrices (column-major, like WebGL expects) ----------
export const matIdentity = () => [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];

export function matMultiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

export function matPerspective(fovDeg, aspect, near, far) {
  const f = 1 / Math.tan((fovDeg * D2R) / 2);
  const o = new Array(16).fill(0);
  o[0] = f / aspect; o[5] = f;
  o[10] = (far + near) / (near - far); o[11] = -1;
  o[14] = (2 * far * near) / (near - far);
  return o;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };

export function matLookAt(eye, target, up) {
  const z = norm(sub(eye, target));            // camera looks down -z
  const x = norm(cross(up, z));
  const y = cross(z, x);
  return [
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -(x[0]*eye[0] + x[1]*eye[1] + x[2]*eye[2]),
    -(y[0]*eye[0] + y[1]*eye[1] + y[2]*eye[2]),
    -(z[0]*eye[0] + z[1]*eye[1] + z[2]*eye[2]), 1,
  ];
}

// Model matrix: translate, then yaw (Y), pitch (X), roll (Z), then uniform scale.
// Aircraft are modelled nose-toward -Z, wings along X, up +Y.
export function matModel(px, py, pz, yawDeg, pitchDeg, rollDeg, scale = 1) {
  const cy = Math.cos(yawDeg * D2R), sy = Math.sin(yawDeg * D2R);
  const cp = Math.cos(pitchDeg * D2R), sp = Math.sin(pitchDeg * D2R);
  const cr = Math.cos(rollDeg * D2R), sr = Math.sin(rollDeg * D2R);
  const Y = [cy,0,-sy,0, 0,1,0,0, sy,0,cy,0, 0,0,0,1];
  const X = [1,0,0,0, 0,cp,sp,0, 0,-sp,cp,0, 0,0,0,1];
  const Z = [cr,sr,0,0, -sr,cr,0,0, 0,0,1,0, 0,0,0,1];
  const T = [scale,0,0,0, 0,scale,0,0, 0,0,scale,0, px,py,pz,1];
  return matMultiply(T, matMultiply(Y, matMultiply(X, Z)));
}

export function projectPoint(vp, p, w, h) {
  const x = vp[0]*p[0] + vp[4]*p[1] + vp[8]*p[2] + vp[12];
  const y = vp[1]*p[0] + vp[5]*p[1] + vp[9]*p[2] + vp[13];
  const z = vp[2]*p[0] + vp[6]*p[1] + vp[10]*p[2] + vp[14];
  const ww = vp[3]*p[0] + vp[7]*p[1] + vp[11]*p[2] + vp[15];
  if (ww <= 0.1) return null;
  return { x: (x / ww * 0.5 + 0.5) * w, y: (0.5 - y / ww * 0.5) * h, depth: z / ww, behind: false };
}

// ---------- mesh builder ----------
export class MeshBuilder {
  constructor() { this.pos = []; this.col = []; this.nor = []; }
  tri(a, b, c, color) {
    const u = sub(b, a), v = sub(c, a);
    const n = norm(cross(u, v));
    for (const p of [a, b, c]) { this.pos.push(p[0], p[1], p[2]); this.col.push(...color); this.nor.push(...n); }
  }
  // Smooth-shaded triangle with explicit vertex colours/normals (terrain).
  triSmooth(a, b, c, ca, cb, cc, na, nb, nc) {
    for (const [p, col, n] of [[a, ca, na], [b, cb, nb], [c, cc, nc]]) {
      this.pos.push(p[0], p[1], p[2]); this.col.push(...col); this.nor.push(...n);
    }
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }

  // Axis-aligned or Y-rotated box. topColor defaults to color.
  box(cx, cy, cz, sx, sy, sz, color, rotYDeg = 0, topColor = null) {
    const c = Math.cos(rotYDeg * D2R), s = Math.sin(rotYDeg * D2R);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const x = sx / 2, y = sy / 2, z = sz / 2;
    const v = [
      P(-x,-y,-z), P(x,-y,-z), P(x,-y,z), P(-x,-y,z),
      P(-x, y,-z), P(x, y,-z), P(x, y,z), P(-x, y,z),
    ];
    const top = topColor || color;
    const shade = (f) => [color[0]*f, color[1]*f, color[2]*f];
    this.quad(v[7], v[6], v[5], v[4], top);                 // top
    this.quad(v[1], v[2], v[3], v[0], shade(0.55));         // bottom
    this.quad(v[2], v[6], v[7], v[3], shade(0.92));         // south
    this.quad(v[0], v[4], v[5], v[1], shade(0.78));         // north
    this.quad(v[1], v[5], v[6], v[2], shade(0.85));         // east
    this.quad(v[3], v[7], v[4], v[0], shade(0.68));         // west
  }

  cone(cx, cy, cz, r, h, color, seg = 8) {
    const apex = [cx, cy + h, cz];
    for (let i = 0; i < seg; i++) {
      const a1 = (i / seg) * Math.PI * 2, a2 = ((i + 1) / seg) * Math.PI * 2;
      const p1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
      const p2 = [cx + Math.cos(a2) * r, cy, cz + Math.sin(a2) * r];
      this.tri(p1, p2, apex, i % 2 ? color : [color[0]*0.88, color[1]*0.88, color[2]*0.88]);
    }
  }

  // Cylinder between two points (struts, masts, cables, trunks).
  tube(a, b, r, color, seg = 6) {
    const axis = norm(sub(b, a));
    const helper = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = norm(cross(axis, helper)), v = cross(axis, u);
    for (let i = 0; i < seg; i++) {
      const t1 = (i / seg) * Math.PI * 2, t2 = ((i + 1) / seg) * Math.PI * 2;
      const off = (t) => [ (u[0]*Math.cos(t) + v[0]*Math.sin(t)) * r,
                           (u[1]*Math.cos(t) + v[1]*Math.sin(t)) * r,
                           (u[2]*Math.cos(t) + v[2]*Math.sin(t)) * r ];
      const o1 = off(t1), o2 = off(t2);
      this.quad(
        [a[0]+o1[0], a[1]+o1[1], a[2]+o1[2]], [a[0]+o2[0], a[1]+o2[1], a[2]+o2[2]],
        [b[0]+o2[0], b[1]+o2[1], b[2]+o2[2]], [b[0]+o1[0], b[1]+o1[1], b[2]+o1[2]], color);
    }
  }

  sphere(cx, cy, cz, r, color, seg = 10, squashY = 1) {
    for (let i = 0; i < seg; i++) {
      const p1 = (i / seg) * Math.PI, p2 = ((i + 1) / seg) * Math.PI;
      for (let j = 0; j < seg; j++) {
        const t1 = (j / seg) * Math.PI * 2, t2 = ((j + 1) / seg) * Math.PI * 2;
        const P = (p, t) => [cx + r * Math.sin(p) * Math.cos(t),
                             cy + r * Math.cos(p) * squashY,
                             cz + r * Math.sin(p) * Math.sin(t)];
        this.quad(P(p1, t1), P(p1, t2), P(p2, t2), P(p2, t1),
          (i + j) % 2 ? color : [color[0]*0.94, color[1]*0.94, color[2]*0.94]);
      }
    }
  }

  // Torus standing in the XY plane (hole facing ±Z) — a rally ring before yaw.
  torus(cx, cy, cz, R, r, color, seg = 40, tubeSeg = 10) {
    for (let i = 0; i < seg; i++) {
      const a1 = (i / seg) * Math.PI * 2, a2 = ((i + 1) / seg) * Math.PI * 2;
      for (let j = 0; j < tubeSeg; j++) {
        const b1 = (j / tubeSeg) * Math.PI * 2, b2 = ((j + 1) / tubeSeg) * Math.PI * 2;
        const P = (a, b) => [cx + (R + r * Math.cos(b)) * Math.cos(a),
                             cy + (R + r * Math.cos(b)) * Math.sin(a),
                             cz + r * Math.sin(b)];
        // Chequered rally paint: alternate segments get a pale band.
        const c = (i % 8 < 4) ? color : mixc(color, [1, 1, 1], 0.55);
        this.quad(P(a1, b1), P(a2, b1), P(a2, b2), P(a1, b2), c);
      }
    }
  }

  get count() { return this.pos.length / 3; }
}

// ---------- renderer ----------
const VERT = `
attribute vec3 aPos; attribute vec3 aCol; attribute vec3 aNor;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld;
void main(){
  vec4 world = uModel * vec4(aPos, 1.0);
  vWorld = world.xyz;
  vNor = mat3(uModel[0].xyz, uModel[1].xyz, uModel[2].xyz) * aNor;
  vCol = aCol;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;
const FRAG = `
precision mediump float;
varying vec3 vCol; varying vec3 vNor; varying vec3 vWorld;
uniform vec3 uSunDir; uniform vec3 uCam; uniform vec3 uFogColor;
uniform float uAlpha; uniform float uEmissive; uniform float uWater; uniform float uTime;
void main(){
  vec3 n = normalize(vNor);
  float diff = max(dot(n, normalize(uSunDir)), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  vec3 lit = vCol * (0.46 + 0.46 * diff + 0.24 * hemi);
  lit = mix(lit, vCol * 1.25, uEmissive);
  if (uWater > 0.5) {
    float sparkle = sin(vWorld.x * 0.045 + uTime * 1.4) * sin(vWorld.z * 0.052 - uTime * 1.1);
    lit += vec3(0.025, 0.04, 0.045) * smoothstep(0.55, 1.0, sparkle);
  }
  float dist = distance(uCam, vWorld);
  float fog = 1.0 - exp(-dist * 0.00016);
  lit = mix(lit, uFogColor, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(lit, uAlpha);
}`;

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    this.prog = prog;
    this.loc = {};
    for (const name of ['aPos', 'aCol', 'aNor']) this.loc[name] = gl.getAttribLocation(prog, name);
    for (const name of ['uMVP', 'uModel', 'uSunDir', 'uCam', 'uFogColor', 'uAlpha', 'uEmissive', 'uWater', 'uTime'])
      this.loc[name] = gl.getUniformLocation(prog, name);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.DST_ALPHA === undefined ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE_MINUS_SRC_ALPHA);
    this.fogColor = hex(0xd7ecf4);
    this.sunDir = norm([-0.55, 0.85, -0.35]);
  }

  upload(builder) {
    const gl = this.gl;
    const make = (arr) => {
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
      return buf;
    };
    return { pos: make(builder.pos), col: make(builder.col), nor: make(builder.nor), count: builder.count };
  }

  begin(w, h, camPos, time) {
    const gl = this.gl;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.camPos = camPos;
    gl.uniform3fv(this.loc.uSunDir, this.sunDir);
    gl.uniform3fv(this.loc.uCam, camPos);
    gl.uniform3fv(this.loc.uFogColor, this.fogColor);
    gl.uniform1f(this.loc.uTime, time);
  }

  deleteMesh(mesh) {
    const gl = this.gl;
    gl.deleteBuffer(mesh.pos); gl.deleteBuffer(mesh.col); gl.deleteBuffer(mesh.nor);
  }

  draw(mesh, viewProj, model = matIdentity(), opts = {}) {
    const gl = this.gl;
    const mvp = matMultiply(viewProj, model);
    gl.uniformMatrix4fv(this.loc.uMVP, false, mvp);
    gl.uniformMatrix4fv(this.loc.uModel, false, model);
    gl.uniform1f(this.loc.uAlpha, opts.alpha ?? 1);
    gl.uniform1f(this.loc.uEmissive, opts.emissive ?? 0);
    gl.uniform1f(this.loc.uWater, opts.water ? 1 : 0);
    if (opts.alpha !== undefined && opts.alpha < 1) gl.depthMask(false); else gl.depthMask(true);
    const bind = (buf, loc) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
    };
    bind(mesh.pos, this.loc.aPos);
    bind(mesh.col, this.loc.aCol);
    bind(mesh.nor, this.loc.aNor);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.depthMask(true);
  }
}
