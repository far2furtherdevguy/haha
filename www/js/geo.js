// mesh building: plain arrays (no three.js) so it can be tested in node. World is Z-up.
import { PALETTE, STATIONS } from "./cardata.js";
export { PALETTE, BODY_NAMES } from "./cardata.js";

export const MATTE = 1.0, GLOSS = 0.8, GLASS = 0.7, EMIT = 0.4;
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = Math.hypot(...a); return l < 1e-12 ? [0, 0, 1] : [a[0] / l, a[1] / l, a[2] / l]; };
export const shade = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
const ring2 = (segs) => Array.from({ length: segs }, (_, i) => [2 * Math.PI * i / segs, 2 * Math.PI * (i + 1) / segs]);

export class Mesh {
  constructor() { this.P = []; this.N = []; this.C = []; this.T = []; }
  vert(p, n, c, m) {
    this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2], m);
    return this.P.length / 3 - 1;
  }
  // convex polygon, wound so the front faces `hint`
  poly(pts, col, hint, mat = MATTE) {
    let n = [0, 0, 0];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]);
      n[1] += (a[2] - b[2]) * (a[0] + b[0]);
      n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(...n);
    if (l < 1e-10) return;
    n = [n[0] / l, n[1] / l, n[2] / l];
    if (dot(n, hint) < 0) { pts = pts.slice().reverse(); n = [-n[0], -n[1], -n[2]]; }
    const idx = pts.map((p) => this.vert(p, n, col, mat));
    for (let k = 1; k < idx.length - 1; k++) this.T.push(idx[0], idx[k], idx[k + 1]);
  }
  quad(a, b, c, d, col, hint, mat) { this.poly([a, b, c, d], col, hint, mat); }
  box(cx, cy, cz, sx, sy, sz, col, mat = MATTE, yaw = 0, pitch = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const rot = ([x, y, z]) => {
      const y2 = y * cp - z * sp, z2 = y * sp + z * cp;
      return [x * cs - y2 * sn, x * sn + y2 * cs, z2];
    };
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const c = [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz], [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]
      .map((p) => add([cx, cy, cz], rot(p)));
    const faces = [[[0, 1, 2, 3], [0, 0, -1]], [[4, 5, 6, 7], [0, 0, 1]], [[0, 1, 5, 4], [0, -1, 0]],
      [[2, 3, 7, 6], [0, 1, 0]], [[1, 2, 6, 5], [1, 0, 0]], [[3, 0, 4, 7], [-1, 0, 0]]];
    for (const [ix, h] of faces) this.poly(ix.map((i) => c[i]), col, rot(h), mat);
  }
  cylZ(cx, cy, z0, r, h, col, segs = 6) {
    for (const [a0, a1] of ring2(segs)) {
      const p = [cx + r * Math.cos(a0), cy + r * Math.sin(a0)], q = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
      const am = (a0 + a1) / 2;
      this.poly([[...p, z0], [...q, z0], [...q, z0 + h], [...p, z0 + h]], col, [Math.cos(am), Math.sin(am), 0]);
    }
  }
  coneZ(cx, cy, z0, r, h, col, segs = 6, col2 = null) {
    ring2(segs).forEach(([a0, a1], i) => {
      const am = (a0 + a1) / 2;
      this.poly([[cx + r * Math.cos(a0), cy + r * Math.sin(a0), z0], [cx + r * Math.cos(a1), cy + r * Math.sin(a1), z0], [cx, cy, z0 + h]],
        col2 && i % 2 ? col2 : col, [Math.cos(am), Math.sin(am), 0.3]);
    });
  }
  discX(x, cy, cz, r, col, hx, mat = MATTE, segs = 12) {
    this.poly(ring2(segs).map(([a]) => [x, cy + r * Math.cos(a), cz + r * Math.sin(a)]), col, [hx, 0, 0], mat);
  }
}

export const WHEEL_X = 0.84, FRONT_Y = 1.25, REAR_Y = -1.35, WHEEL_R = 0.33;

export function wheelMesh(width = 0.26) {
  const mb = new Mesh(), r = WHEEL_R;
  ring2(14).forEach(([a0, a1], i) => {
    const p = [r * Math.cos(a0), r * Math.sin(a0)], q = [r * Math.cos(a1), r * Math.sin(a1)], am = (a0 + a1) / 2;
    mb.poly([[-width / 2, ...p], [width / 2, ...p], [width / 2, ...q], [-width / 2, ...q]],
      i % 2 ? [0.07, 0.07, 0.075] : [0.035, 0.035, 0.04], [0, Math.cos(am), Math.sin(am)]);
  });
  for (const sx of [-1, 1]) {
    const x = sx * (width / 2 + 0.002);
    mb.discX(x, 0, 0, r * 0.98, [0.04, 0.04, 0.045], sx, MATTE, 14);
    mb.discX(x + sx * 0.004, 0, 0, r * 0.66, [0.7, 0.72, 0.78], sx, GLOSS, 14);
    mb.discX(x + sx * 0.008, 0, 0, r * 0.22, [0.25, 0.26, 0.3], sx, GLOSS, 8);
    for (let k = 0; k < 5; k++) {
      const a = 2 * Math.PI * k / 5, c = Math.cos(a), s = Math.sin(a), rr = r * 0.44, w = 0.028, xs = x + sx * 0.012;
      mb.poly([[xs, rr * c * 0.25 - w * s, rr * s * 0.25 + w * c], [xs, rr * c * 0.25 + w * s, rr * s * 0.25 - w * c],
        [xs, rr * 1.25 * c + w * s, rr * 1.25 * s - w * c], [xs, rr * 1.25 * c - w * s, rr * 1.25 * s + w * c]],
        [0.08, 0.08, 0.1], [sx, 0, 0], GLOSS);
    }
  }
  return mb;
}

const GLASS_COL = [0.03, 0.05, 0.08], UNDER = [0.03, 0.03, 0.035];

function ring([y, w, zb, zbelt, zroof, wr]) {
  const zmid = zb + 0.45 * (zbelt - zb), sw = Math.min(wr * 0.5, 0.17);
  const half = [[0, zb], [w * 0.9, zb], [w, zmid], [w * 0.97, zbelt], [wr, zroof], [sw, zroof], [0, zroof]];
  return [...half.map(([x, z]) => [x, y, z]), ...half.slice(1, 6).reverse().map(([x, z]) => [-x, y, z])];
}

function loft(mb, st, paint, stripe) {
  const rings = st.map(ring);
  const quads = st.slice(1).map((b, i) => {
    const a = st[i], cz = (a[2] + a[4] + b[2] + b[4]) / 4;
    return Array.from({ length: 12 }, (_, s) => {
      const q = [rings[i][s], rings[i][(s + 1) % 12], rings[i + 1][(s + 1) % 12], rings[i + 1][s]];
      const mx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, mz = (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4;
      let n = cross(sub(q[2], q[0]), sub(q[3], q[1]));
      if (Math.hypot(...n) < 1e-9) return null;
      n = norm(n);
      if (dot(n, [mx, 0, mz - cz]) < 0) n = [-n[0], -n[1], -n[2]];
      return { q, n };
    });
  });
  const color = (i, s) => {
    const a = st[i], b = st[i + 1];
    const cabin = Math.min(a[4] - a[3], b[4] - b[3]) > 0.08;
    const steep = Math.abs(a[4] - b[4]) / Math.max(Math.abs(a[0] - b[0]), 1e-3) > 0.28 && Math.max(a[4], b[4]) > Math.min(a[3], b[3]) + 0.07;
    if (s === 0 || s === 11) return [UNDER, MATTE];
    if (s === 1 || s === 10) return [shade(paint, 0.55), GLOSS];
    if (s === 2 || s === 9) return [paint, GLOSS];
    if (s === 3 || s === 8) return cabin ? [GLASS_COL, GLASS] : [paint, GLOSS];
    if (steep) return [GLASS_COL, GLASS];
    return [s === 4 || s === 7 ? paint : stripe || paint, GLOSS];
  };
  quads.forEach((row, i) => row.forEach((f, s) => {
    if (!f) return;
    const [col, mat] = color(i, s), [A, B, C, D] = f.q;
    const na = norm(add(f.n, quads[i - 1]?.[s]?.n || f.n)), nb = norm(add(f.n, quads[i + 1]?.[s]?.n || f.n));
    let order = [[A, na], [B, na], [C, nb], [D, nb]];
    if (dot(cross(sub(C, A), sub(D, B)), f.n) < 0) order.reverse();
    const ix = order.map(([p, n]) => mb.vert(p, n, col, mat));
    mb.T.push(ix[0], ix[1], ix[2], ix[0], ix[2], ix[3]);
  }));
  mb.poly(rings[0], paint, [0, 1, 0], GLOSS);
  mb.poly(rings[rings.length - 1], paint, [0, -1, 0], GLOSS);
}

function widthAt(st, y) {
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], b = st[i + 1];
    if (a[0] >= y && y >= b[0]) return a[1] + (b[1] - a[1]) * (a[0] - y) / Math.max(a[0] - b[0], 1e-6);
  }
  return st[0][1];
}

// body faces +Y, +X right, +Z up
export function carMesh(body, colorIdx) {
  const mb = new Mesh(), paint = PALETTE[colorIdx % PALETTE.length], st = STATIONS[body];
  const contrast = paint[0] + paint[1] + paint[2] < 1.9 ? [0.95, 0.95, 0.97] : [0.06, 0.06, 0.08];
  loft(mb, st, paint, (colorIdx + body) % 3 === 0 && body !== 6 ? contrast : null);
  if (body !== 6)
    for (const ay of [FRONT_Y, REAR_Y])
      for (const sx of [-1, 1]) mb.discX(sx * (widthAt(st, ay) + 0.006), ay, WHEEL_R, 0.375, [0.015, 0.015, 0.02], sx, MATTE, 14);
  const head = [1.0, 0.96, 0.8], tail = [1.0, 0.05, 0.05], plate = [0.9, 0.9, 0.85], metal = [0.55, 0.57, 0.62], dark = [0.04, 0.04, 0.05];

    if (body === 0) {
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.62, 2.12, 0.52, 0.30, 0.10, 0.08, head, EMIT, 0, -0.2);
            mb.box(sx * 0.62, -2.18, 0.66, 0.34, 0.08, 0.07, tail, EMIT);
            mb.box(sx * 0.35, -2.27, 0.28, 0.10, 0.14, 0.10, metal, GLOSS);
            mb.box(sx * 1.00, 0.45, 0.80, 0.12, 0.18, 0.09, shade(paint, 0.9), GLOSS);
        }
        mb.box(0, 2.29, 0.30, 1.30, 0.10, 0.07, dark);
        mb.box(0, 2.20, 0.17, 1.50, 0.30, 0.03, dark);
        mb.box(0, -2.20, 0.95, 1.30, 0.34, 0.04, shade(paint, 0.7), GLOSS);
        mb.box(0, -2.28, 0.46, 0.34, 0.03, 0.12, plate);
    } else if (body === 1) {
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.70, 2.16, 0.46, 0.34, 0.12, 0.05, head, EMIT, 0, -0.15);
            mb.box(sx * 0.58, -2.28, 0.66, 0.46, 0.05, 0.05, tail, EMIT);
            mb.box(sx * 0.30, -2.31, 0.38, 0.14, 0.12, 0.14, metal, GLOSS);
            mb.box(sx * 0.55, -2.05, 1.18, 0.05, 0.60, 0.22, shade(paint, 0.7), GLOSS);
            mb.box(sx * 0.80, 0.10, 0.72, 0.10, 0.45, 0.06, dark);
        }
        mb.box(0, -2.05, 1.12, 1.50, 0.40, 0.04, shade(paint, 0.7), GLOSS);
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.45, -2.05, 0.95, 0.05, 0.10, 0.28, dark);
        }
        mb.box(0, 2.32, 0.22, 1.60, 0.20, 0.04, dark);
        mb.box(0, -2.0, 0.22, 1.50, 0.40, 0.03, dark);
    } else if (body === 2) {
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.58, 1.98, 0.70, 0.30, 0.08, 0.14, head, EMIT);
            mb.box(sx * 0.72, -2.03, 0.88, 0.16, 0.06, 0.30, tail, EMIT);
            mb.box(sx * 1.00, 0.55, 0.96, 0.12, 0.18, 0.10, shade(paint, 0.9), GLOSS);
        }
        mb.box(0, 2.04, 0.50, 0.80, 0.06, 0.16, dark);
        mb.box(0, -2.04, 1.12, 1.30, 0.28, 0.04, shade(paint, 0.8), GLOSS);
        mb.box(0, -2.05, 0.45, 0.34, 0.03, 0.12, plate);
        mb.box(0.30, -2.06, 0.34, 0.08, 0.10, 0.08, metal, GLOSS);
    } else if (body === 3) {
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.66, 2.30, 0.70, 0.30, 0.08, 0.12, head, EMIT);
            mb.box(sx * 0.62, -2.47, 0.82, 0.40, 0.05, 0.10, tail, EMIT);
            mb.box(sx * 0.40, -2.50, 0.34, 0.12, 0.16, 0.12, metal, GLOSS);
            mb.box(sx * 1.00, 0.35, 0.96, 0.12, 0.18, 0.10, shade(paint, 0.9), GLOSS);
        }
        mb.box(0, 1.55, 0.92, 0.50, 0.80, 0.10, dark, MATTE, 0, 0.06);
        mb.box(0, 2.43, 0.42, 1.10, 0.06, 0.20, dark);
        mb.box(0, -2.48, 0.52, 0.34, 0.03, 0.12, plate);
        mb.box(0, -2.30, 1.02, 1.50, 0.26, 0.05, shade(paint, 0.7), GLOSS);
    } else if (body === 4) {
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.62, 2.18, 0.82, 0.30, 0.08, 0.16, head, EMIT);
            mb.box(sx * 0.80, -2.12, 0.92, 0.12, 0.06, 0.34, tail, EMIT);
            mb.box(sx * 1.00, 0.55, 1.12, 0.12, 0.20, 0.12, shade(paint, 0.9), GLOSS);
            mb.box(sx * 0.98, 1.25, 0.60, 0.10, 0.90, 0.10, dark);
            mb.box(sx * 0.98, -1.35, 0.60, 0.10, 0.90, 0.10, dark);
            mb.box(sx * 0.62, 1.5, 1.04, 0.10, 0.30, 0.05, head, EMIT);
        }
        for (let k = 0; k < 5; k++) {
            mb.box(0, -1.2 + k * 0.55, 1.70, 1.35, 0.04, 0.04, metal, GLOSS);
        }
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.67, -0.2, 1.68, 0.04, 2.4, 0.04, metal, GLOSS);
        }
        for (let k = 0; k < 4; k++) {
            mb.box(-0.45 + k * 0.3, 0.9, 1.74, 0.16, 0.08, 0.10, head, EMIT);
        }
        mb.box(0, 2.24, 0.42, 1.30, 0.10, 0.34, dark);
        mb.box(0, -2.13, 0.50, 0.34, 0.03, 0.12, plate);
    } else if (body === 5) {
        const bed = shade(paint, 0.85);
        mb.box(0, -1.40, 0.62, 1.70, 1.90, 0.08, dark);
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.90, -1.40, 0.88, 0.10, 1.95, 0.60, bed, GLOSS);
            mb.box(sx * 0.62, -2.34, 0.90, 0.16, 0.06, 0.30, tail, EMIT);
            mb.box(sx * 0.62, 2.16, 0.82, 0.30, 0.08, 0.14, head, EMIT);
            mb.box(sx * 1.00, 0.70, 1.12, 0.12, 0.20, 0.12, shade(paint, 0.9), GLOSS);
        }
        mb.box(0, -2.34, 0.88, 1.70, 0.10, 0.56, bed, GLOSS);
        mb.box(0, -0.55, 0.88, 1.70, 0.10, 0.50, bed, GLOSS);
        mb.box(0, 2.22, 0.45, 1.40, 0.10, 0.30, dark);
        mb.box(0, -2.40, 0.55, 0.34, 0.03, 0.12, plate);
        mb.box(0, -1.4, 0.70, 1.5, 1.6, 0.04, [0.10, 0.10, 0.11]);
    } else if (body === 6) {
        const wing = shade(paint, 0.85);
        mb.box(0, 2.38, 0.14, 1.90, 0.30, 0.03, dark);
        for (const sx of [-1, 1]) {
            mb.box(sx * 0.95, 2.38, 0.22, 0.04, 0.34, 0.20, wing, GLOSS);
            mb.box(sx * 0.58, 0.30, 0.36, 0.40, 1.25, 0.34, paint, GLOSS);
            mb.box(sx * 0.58, 1.00, 0.34, 0.40, 0.30, 0.20, dark);
            mb.box(sx * 0.36, -2.28, 0.98, 0.04, 0.34, 0.50, wing, GLOSS);
            mb.box(sx * 0.80, 1.25, 0.33, 0.08, 0.06, 0.06, dark);
            mb.box(sx * 0.80, -1.35, 0.33, 0.08, 0.06, 0.06, dark);
            mb.box(sx * 0.45, 1.25, 0.33, 0.50, 0.04, 0.04, dark);
            mb.box(sx * 0.45, -1.35, 0.33, 0.50, 0.04, 0.04, dark);
        }
        mb.box(0, -2.28, 1.20, 0.78, 0.30, 0.04, wing, GLOSS);
        mb.box(0, -2.28, 1.02, 0.78, 0.26, 0.03, wing, GLOSS);
        mb.box(0, -2.10, 0.70, 0.06, 0.12, 0.60, dark);
        mb.box(0, 0.20, 0.17, 1.00, 2.40, 0.03, dark);
        mb.box(0, -0.45, 0.78, 0.46, 0.04, 0.04, dark);
        mb.box(0.20, 0.00, 0.74, 0.04, 0.95, 0.04, dark, MATTE, 0, 0.12);
        mb.box(-0.20, 0.00, 0.74, 0.04, 0.95, 0.04, dark, MATTE, 0, 0.12);
        mb.box(0, 0.10, 0.70, 0.30, 0.45, 0.14, [0.8, 0.8, 0.85], GLOSS);
        mb.box(0, -2.30, 0.44, 0.12, 0.03, 0.08, tail, EMIT);
  }
  return mb;
}
