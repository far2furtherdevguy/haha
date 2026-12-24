import { Mesh, shade, norm, cross, dot, sub, MATTE, GLOSS, EMIT } from "./geo.js";
import { KERB, GRAVEL } from "./track.js";
import { clamp, mod, rng } from "./util.js";

export const THEMES = {
  day: { top: [0.22, 0.46, 0.9], horizon: [0.74, 0.85, 0.96], fog: [0.7, 0.81, 0.93], sun: [0.45, 0.3, 0.8],
    sunCol: [1.05, 0.98, 0.88], amb: [0.5, 0.58, 0.72], gnd: [0.26, 0.25, 0.22], fogRange: [160, 1500],
    neon: [[0.1, 0.8, 1], [1, 0.3, 0.7]], night: false, grass: [0.17, 0.33, 0.13] },
  dusk: { top: [0.14, 0.14, 0.38], horizon: [1, 0.5, 0.28], fog: [0.78, 0.46, 0.4], sun: [0.8, 0.18, 0.28],
    sunCol: [1.05, 0.58, 0.32], amb: [0.38, 0.32, 0.5], gnd: [0.2, 0.15, 0.17], fogRange: [140, 1300],
    neon: [[1, 0.45, 0.1], [0.9, 0.2, 0.6]], night: false, grass: [0.14, 0.24, 0.12] },
  // night is lit brighter than the old version so the road stays readable on phone screens
  night: { top: [0.005, 0.01, 0.06], horizon: [0.07, 0.09, 0.24], fog: [0.04, 0.06, 0.15], sun: [-0.35, 0.45, 0.62],
    sunCol: [0.55, 0.65, 1.0], amb: [0.45, 0.52, 0.8], gnd: [0.18, 0.2, 0.3], fogRange: [160, 1300],
    neon: [[0, 1, 0.9], [1, 0.15, 0.85]], night: true, grass: [0.09, 0.19, 0.1] },
};

const hash = (i, k = 0) => ((((i * 73856093) ^ (k * 19349663) ^ 0x5bd1e995) >>> 0) % 1000) / 1000;
const UP = [0, 0, 1];
const GROUP = 32;

export function buildStatic(T, themeName, quality) {
  const th = THEMES[themeName], rnd = rng(T.seed * 31 + 7), { N, hw, X, Y, Z, NX, NY, TH, K } = T;
  const groups = new Map();
  const grp = (i) => {
    const g = Math.floor(mod(i, N) / GROUP);
    if (!groups.has(g)) groups.set(g, new Mesh());
    return groups.get(g);
  };
  const P = (i, lat, dz = 0) => { i = mod(i, N); return [X[i] + NX[i] * lat, Y[i] + NY[i] * lat, Z[i] + dz]; };
  const white = [0.85, 0.86, 0.9], [neonA, neonB] = th.neon;
  // flat base must sit under the lowest piece of road, or it covers the track
  const base = T.minz - 4;

  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, mb = grp(i), ac = shade([0.105, 0.11, 0.125], 0.92 + 0.18 * hash(i));
    const lat = [-hw, -hw + 0.3, -hw + 0.62, -0.14, 0.14, hw - 0.62, hw - 0.3, hw];
    let bands;
    if (i < 2) {
      bands = Array.from({ length: 8 }, (_, b) => [-hw + hw * b / 4, -hw + hw * (b + 1) / 4, (b + i) % 2 === 0 ? white : [0.03, 0.03, 0.04]]);
    } else {
      bands = [[lat[0], lat[1], ac], [lat[1], lat[2], white]];
      if (i % 4 < 2) bands.push([lat[2], lat[3], ac], [lat[3], lat[4], [0.95, 0.85, 0.35]], [lat[4], lat[5], ac]);
      else bands.push([lat[2], lat[5], ac]);
      bands.push([lat[5], lat[6], white], [lat[6], lat[7], ac]);
    }
    for (const [a, b, col] of bands) mb.quad(P(i, a), P(i, b), P(j, b), P(j, a), col, UP);
    const corner = Math.abs(K[i]) > 1 / 260;
    for (const s of [1, -1]) {
      const a = hw * s, b = (hw + KERB) * s, c = (hw + KERB + GRAVEL) * s, d = T.wall * s;
      const kc = corner ? (i % 2 === 0 ? [0.82, 0.07, 0.1] : [0.92, 0.92, 0.94]) : [0.55, 0.58, 0.68];
      mb.quad(P(i, a), P(i, b), P(j, b), P(j, a), kc, UP);
      mb.quad(P(i, b), P(i, c), P(j, c), P(j, b), shade([0.56, 0.48, 0.35], 0.9 + 0.2 * hash(i, 3)), UP);
      mb.quad(P(i, c), P(i, d), P(j, d), P(j, c), shade(th.grass, 0.85 + 0.3 * hash(i, 5)), UP);
      const bc = Math.floor(i / 2) % 2 === 0 ? [0.12, 0.3, 0.8] : [0.88, 0.89, 0.92];
      mb.quad(P(i, d), P(j, d), P(j, d, 1.1), P(i, d, 1.1), bc, [-NX[i] * s, -NY[i] * s, 0], GLOSS);
      const e = d + 0.45 * s, f = d + 11 * s;
      mb.quad(P(i, d, 1.1), P(j, d, 1.1), P(j, e, 1.1), P(i, e, 1.1), Math.floor(i / 8) % 2 === 0 ? neonA : neonB, UP, EMIT);
      mb.quad(P(i, e, 1.1), P(j, e, 1.1), P(j, f, -1.6), P(i, f, -1.6), shade(th.grass, 0.8), UP);
    }
  }

  // start gantry
  let mb = grp(0);
  for (const s of [1, -1]) {
    const [x, y, z] = P(0, (hw + 2.4) * s);
    mb.box(x, y, z + 3.6, 0.7, 0.7, 7.2, [0.22, 0.23, 0.28], GLOSS, TH[0]);
  }
  mb.box(X[0], Y[0], Z[0] + 7, 0.8, 2 * hw + 6, 1.2, [0.15, 0.16, 0.2], GLOSS, TH[0]);
  const fx = Math.cos(TH[0]), fy = Math.sin(TH[0]);
  for (let b = 0; b < 14; b++) {
    const l0 = -hw - 2.5 + (2 * hw + 5) * b / 14, l1 = -hw - 2.5 + (2 * hw + 5) * (b + 1) / 14;
    const at = (l, z) => [X[0] + NX[0] * l - fx * 0.45, Y[0] + NY[0] * l - fy * 0.45, Z[0] + z];
    mb.quad(at(l0, 6.5), at(l1, 6.5), at(l1, 7.5), at(l0, 7.5), b % 2 === 0 ? [1, 1, 1] : [0.05, 0.05, 0.08], [-fx, -fy, 0], EMIT);
  }
  // grandstand
  for (let i = -22; i < 24; i += 2) {
    const m = grp(i), yaw = TH[mod(i, N)];
    for (let tier = 0; tier < 4; tier++) {
      const lat = hw + 17 + tier * 2.4, zt = 0.8 + tier * 1.1, p = P(i, lat);
      m.box(p[0], p[1], p[2] + zt / 2, 2.4, 7, zt, [0.2, 0.22, 0.3], MATTE, yaw);
      for (let k = 0; k < 3; k++) {
        const col = [0, 1, 2].map(() => rnd() * 0.8 + 0.2), q = P(i, lat - 1);
        m.box(q[0] + Math.cos(yaw) * (k - 1) * 2, q[1] + Math.sin(yaw) * (k - 1) * 2, q[2] + zt + 0.2, 0.5, 0.5, 0.45, col, MATTE, yaw);
      }
    }
  }
  // light poles
  const step = quality >= 1 ? 7 : 11;
  for (let i = 3; i < N; i += step) {
    const s = Math.floor(i / step) % 2 === 0 ? 1 : -1, m = grp(i), p = P(i, (T.wall + 1.6) * s), q = P(i, (T.wall + 0.2) * s);
    m.box(p[0], p[1], p[2] + 3.6, 0.22, 0.22, 7.2, [0.3, 0.31, 0.36]);
    m.box(q[0], q[1], q[2] + 7.1, 0.5, 0.5, 0.18, [1, 0.95, 0.7], EMIT);
    m.box((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2] + 7.2, 1.8, 0.2, 0.15, [0.3, 0.31, 0.36], MATTE, TH[i] + Math.PI / 2);
  }
  // corner billboards
  T.corners.forEach(([, apex], ci) => {
    if (ci % 2 === 1 && quality < 2) return;
    const m = grp(apex), p = P(apex, (T.wall + 4) * (K[apex] > 0 ? -1 : 1)), col = ci % 2 === 0 ? neonA : neonB;
    m.box(p[0], p[1], p[2] + 3, 0.3, 0.3, 6, [0.2, 0.2, 0.25]);
    m.box(p[0], p[1], p[2] + 7, 9, 0.4, 3.6, shade(col, 0.5), EMIT, TH[apex]);
    m.box(p[0], p[1], p[2] + 7, 7.6, 0.45, 2.4, [0.03, 0.03, 0.05], MATTE, TH[apex]);
    m.box(p[0], p[1], p[2] + 7, 6.4, 0.5, 0.5, col, EMIT, TH[apex]);
  });
  // trees
  for (let t = 0, n = [90, 220, 420][quality]; t < n; t++) {
    const i = rnd.int(N), p = P(i, (T.wall + 20 + rnd() * 70) * rnd.pick([-1, 1]));
    const [i2, , d2] = T.locate(p[0], p[1]);
    if (d2 < T.wall + 16) continue;
    const gz = groundZ(T, p[0], p[1], base) - 0.3, h = 4 + rnd() * 5, m = grp(i);
    let g = shade(th.grass, 0.55 + rnd() * 0.35);
    g = [g[0], Math.min(1, g[1] * 1.5), g[2]];
    m.cylZ(p[0], p[1], gz, 0.28, h * 0.35, [0.28, 0.18, 0.1], 5);
    m.coneZ(p[0], p[1], gz + h * 0.25, h * 0.38, h * 0.55, g);
    m.coneZ(p[0], p[1], gz + h * 0.55, h * 0.28, h * 0.5, shade(g, 1.1));
  }

  // ramps, barriers, boost pads
  for (const f of T.features) {
    const m = grp(f.i), { half, lat } = f;
    const at = (p, q, dz = 0) => {
      const u = p / T.ds, k = Math.floor(u), t = u - k, a = P(f.i + k, lat + q, dz), b = P(f.i + k + 1, lat + q, dz);
      return a.map((v, i) => v + (b[i] - v) * t);
    };
    const chevron = (p, q, col, dz = 0.05) => {
      for (const s of [1, -1]) m.quad(at(p, q, dz), at(p - 1.2, q + 1.3 * s, dz), at(p - 0.4, q + 1.3 * s, dz), at(p + 0.8, q, dz), col, UP, EMIT);
    };
    if (f.type === "pad") for (const p of [-2, 0, 2]) chevron(p, 0, neonA);
    else if (f.type === "ramp") {
      for (let k = 0; k < 4; k++) m.quad(at(k, -half, 0.02 + 0.225 * k), at(k, half, 0.02 + 0.225 * k), at(k + 1, half, 0.02 + 0.225 * (k + 1)),
        at(k + 1, -half, 0.02 + 0.225 * (k + 1)), k % 2 ? [0.95, 0.75, 0.1] : [0.12, 0.12, 0.14], UP);
      m.quad(at(4, -half), at(4, half), at(4, half, 0.92), at(4, -half, 0.92), [0.18, 0.18, 0.2], [Math.cos(TH[f.i]), Math.sin(TH[f.i]), 0]);
      for (const s of [-1, 1]) m.poly([at(0, half * s), at(4, half * s), at(4, half * s, 0.92)], [0.3, 0.3, 0.34], [NX[f.i] * s, NY[f.i] * s, 0]);
      // marker posts so the ramp can be seen coming
      for (const s of [-1, 1]) { const c = at(4, (half + 0.25) * s); m.box(c[0], c[1], c[2] + 1.1, 0.25, 0.25, 2.2, [1, 0.75, 0.05], EMIT, TH[f.i]); }
    } else {
      const n = 6;
      for (let k = 0; k < n; k++) {
        const c = at(0, -half + (k + 0.5) * 2 * half / n);
        m.box(c[0], c[1], c[2] + 0.55, 0.8, 2 * half / n, 1.1, k % 2 ? [0.9, 0.9, 0.92] : [0.85, 0.08, 0.08], MATTE, TH[f.i]);
        if (k % 2 === 0) m.box(c[0], c[1], c[2] + 1.25, 0.25, 0.25, 0.25, [1, 0.7, 0.1], EMIT, TH[f.i]);
      }
      // painted warning arrows on the way in, pointing at the open side
      const open = -Math.sign(lat);
      for (const p of [-48, -34, -20])
        for (const s of [1, -1]) m.quad(at(p, open * 1.4, 0.05), at(p + 1.3 * s, open * -0.2, 0.05), at(p + 0.7 * s, open * -0.6, 0.05), at(p, open * 0.5, 0.05), [1, 0.75, 0.1], UP, EMIT);
    }
  }
  // chevron boards on the outside of the tight corners
  for (const [, apex] of T.corners) {
    if (Math.abs(K[apex]) < 1 / 70) continue;
    const out = K[apex] > 0 ? -1 : 1;
    for (let d = -8; d <= 8; d += 4) {
      const i = mod(apex + d, N), m = grp(i), p = P(i, (T.wall + 0.5) * out);
      m.box(p[0], p[1], p[2] + 1.9, 2.4, 0.2, 1.3, [0.95, 0.75, 0.05], EMIT, TH[i]);
      m.box(p[0] - NX[i] * out * 0.13, p[1] - NY[i] * out * 0.13, p[2] + 1.9, 0.6, 0.08, 1.1, [0.05, 0.05, 0.07], MATTE, TH[i]);
    }
  }
  // arches over the road
  for (const frac of [0.27, 0.52, 0.77]) {
    const i = Math.floor(N * frac), m = grp(i);
    for (const s of [1, -1]) { const p = P(i, (hw + 3) * s); m.box(p[0], p[1], p[2] + 3.4, 0.6, 0.6, 6.8, [0.2, 0.2, 0.26], GLOSS, TH[i]); }
    m.box(X[i], Y[i], Z[i] + 7, 0.5, 2 * hw + 6.6, 0.6, [0.15, 0.16, 0.2], GLOSS, TH[i]);
    m.box(X[i], Y[i], Z[i] + 6.6, 0.55, 2 * hw + 5, 0.14, frac === 0.52 ? neonB : neonA, EMIT, TH[i]);
  }

  const ground = new Mesh(), R = 9000;
  ground.quad([-R, -R, base], [R, -R, base], [R, R, base], [-R, R, base], shade(th.grass, 0.9), UP);
  return { meshes: [...groups.values(), ...terrain(T, quality, th, base), far(T, themeName, rnd, quality, base), ground], base };
}

function groundZ(T, x, y, base) {
  const [idx, , d] = T.locate(x, y);
  const t = clamp((d - (T.hw + KERB + GRAVEL + 14)) / 160, 0, 1), s = t * t * (3 - 2 * t);
  const hills = 5 * Math.sin(x * 0.0041 + 1.3) * Math.cos(y * 0.0033) + 3 * Math.sin(y * 0.0071 + x * 0.002) - 2;
  return Math.max(base, (T.Z[idx] - 1.8) * (1 - s) + hills * s);
}

function terrain(T, quality, th, base) {
  const cell = [48, 36, 28][quality], x0 = T.minx - 280, y0 = T.miny - 280;
  const nx = Math.floor((T.maxx + 280 - x0) / cell) + 1, ny = Math.floor((T.maxy + 280 - y0) / cell) + 1;
  // cap every grid point below all road samples within one and a half cells
  const cap = new Map();
  for (let i = 0; i < T.N; i++) {
    const cx = Math.round((T.X[i] - x0) / cell), cy = Math.round((T.Y[i] - y0) / cell);
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const gx = x0 + (cx + a) * cell, gy = y0 + (cy + b) * cell;
        if (Math.hypot(gx - T.X[i], gy - T.Y[i]) > cell * 1.5 + T.wall) continue;
        const k = `${cx + a},${cy + b}`;
        cap.set(k, Math.min(cap.get(k) ?? 1e9, T.Z[i] - 1.8));
      }
  }
  const hts = new Map();
  const H = (ix, iy) => {
    const k = `${ix},${iy}`;
    if (!hts.has(k)) {
      const f = clamp(Math.min(ix, iy, nx - ix, ny - iy) / 3, 0, 1);
      const z = groundZ(T, x0 + ix * cell, y0 + iy * cell, base) * f + base * (1 - f);
      hts.set(k, Math.min(z, cap.get(k) ?? 1e9));
    }
    return hts.get(k);
  };
  const tiles = new Map();
  for (let ix = 0; ix < nx; ix++)
    for (let iy = 0; iy < ny; iy++) {
      const key = `${ix >> 3},${iy >> 3}`;
      if (!tiles.has(key)) tiles.set(key, new Mesh());
      const x = x0 + ix * cell, y = y0 + iy * cell;
      const p00 = [x, y, H(ix, iy)], p11 = [x + cell, y + cell, H(ix + 1, iy + 1)];
      const col = shade(th.grass, 0.8 + 0.35 * hash(ix * 977 + iy, 9) + 0.01 * (p00[2] + p11[2]));
      tiles.get(key).quad(p00, [x + cell, y, H(ix + 1, iy)], p11, [x, y + cell, H(ix, iy + 1)], col, UP);
    }
  return [...tiles.values()];
}

function far(T, themeName, rnd, quality, base) {
  const th = THEMES[themeName], mb = new Mesh();
  const cx = (T.minx + T.maxx) / 2, cy = (T.miny + T.maxy) / 2;
  const R = Math.max(T.maxx - T.minx, T.maxy - T.miny) / 2 + 700, n = quality ? 26 : 16;
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n + rnd.uniform(-0.1, 0.1);
    if (th.night) {
      const r = R + rnd.uniform(-60, 120), x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      const w = rnd.uniform(40, 90), h = rnd.uniform(70, 260);
      mb.box(x, y, base + h / 2, w, w, h, [0.05, 0.06, 0.12], MATTE, a);
      for (let rr = 0; rr < Math.floor(h / 16); rr++)
        for (let cc = 0; cc < 3; cc++)
          if (rnd() < 0.45) {
            const wc = rnd() < 0.7 ? [1, 0.85, 0.45] : [0.4, 0.8, 1], off = (cc - 1) * w * 0.28, d = w / 2 + 0.3;
            mb.box(x - Math.cos(a) * d - Math.sin(a) * off, y - Math.sin(a) * d + Math.cos(a) * off, base + 8 + rr * 16,
              0.4, w * 0.16, 6, wc, EMIT, a);
          }
    } else {
      const r = R + rnd.uniform(0, 400), h = rnd.uniform(160, 420), rad = rnd.uniform(260, 520);
      const col = shade(themeName === "day" ? [0.34, 0.4, 0.52] : [0.4, 0.28, 0.36], rnd.uniform(0.8, 1.1));
      mb.coneZ(cx + r * Math.cos(a), cy + r * Math.sin(a), base, rad, h, col, 7, shade(col, 0.82));
    }
  }
  return mb;
}

export function buildSky(themeName) {
  const th = THEMES[themeName], mb = new Mesh(), R = 400, segs = 20;
  const mix = (k) => th.horizon.map((h, i) => h * (1 - k) + th.top[i] * k);
  const rings = [[-0.25, th.fog], [0, th.horizon], [0.18, th.horizon], [0.45, mix(0.4)], [0.75, mix(0.75)], [1, th.top]]
    .map(([el, col]) => {
      const e = el * Math.PI / 2;
      return [Array.from({ length: segs }, (_, k) => [R * Math.cos(e) * Math.cos(2 * Math.PI * k / segs),
        R * Math.cos(e) * Math.sin(2 * Math.PI * k / segs), R * Math.sin(e)]), col];
    });
  for (let r = 0; r < rings.length - 1; r++) {
    const [a, ca] = rings[r], [b, cb] = rings[r + 1];
    for (let k = 0; k < segs; k++) {
      const k2 = (k + 1) % segs, q = [a[k], a[k2], b[k2], b[k]];
      const hint = [-(a[k][0] + b[k2][0]) / 2, -(a[k][1] + b[k2][1]) / 2, -(a[k][2] + b[k2][2]) / 2];
      let order = [[q[0], ca], [q[1], ca], [q[2], cb], [q[3], cb]];
      if (dot(cross(sub(q[1], q[0]), sub(q[3], q[0])), hint) < 0) order.reverse();
      const ix = order.map(([p, c]) => mb.vert(p, norm(hint), c, EMIT));
      mb.T.push(ix[0], ix[1], ix[2], ix[0], ix[2], ix[3]);
    }
  }
  const card = (p, size, col) => {
    const d = norm(p), ax = norm(cross(d, UP)), ay = norm(cross(ax, d));
    mb.quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => p.map((v, i) => v + (ax[i] * sx + ay[i] * sy) * size)),
      col, [-d[0], -d[1], -d[2]], EMIT);
  };
  // round sun / moon
  {
    const d = norm(th.sun), ax = norm(cross(d, UP)), ay = norm(cross(ax, d)), size = th.night ? 13 : 22;
    mb.poly(Array.from({ length: 16 }, (_, k) => d.map((v, i) => v * 380 + (ax[i] * Math.cos(k * Math.PI / 8) + ay[i] * Math.sin(k * Math.PI / 8)) * size)),
      th.night ? [0.85, 0.9, 1] : [1, 0.95, 0.8], [-d[0], -d[1], -d[2]], EMIT);
  }
  if (th.night) {
    const r = rng(5);
    for (let i = 0; i < 140; i++) {
      const a = r.uniform(0, 2 * Math.PI), e = r.uniform(0.15, 1.5), b = r.uniform(0.6, 1);
      card([395 * Math.cos(e) * Math.cos(a), 395 * Math.cos(e) * Math.sin(a), 395 * Math.sin(e)], r.uniform(0.7, 1.6), [b, b, Math.min(1, b + 0.1)]);
    }
  }
  return mb;
}
