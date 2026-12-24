import { clamp, mod, rng } from "./util.js";

export const WALL = 10, KERB = 1.2, GRAVEL = 4;

function curvature(pts) {
  const n = pts.length;
  return pts.map((b, i) => {
    const a = pts[mod(i - 1, n)], c = pts[(i + 1) % n];
    const abx = b[0] - a[0], aby = b[1] - a[1], bcx = c[0] - b[0], bcy = c[1] - b[1];
    const d = Math.hypot(abx, aby) * Math.hypot(bcx, bcy) * Math.hypot(a[0] - c[0], a[1] - c[1]);
    return d > 1e-9 ? 2 * (abx * bcy - aby * bcx) / d : 0;
  });
}
const smooth = (a) => a.map((v, i) => (a[mod(i - 1, a.length)] + 2 * v + a[(i + 1) % a.length]) / 4);

export class Track {
  constructor(p) {
    Object.assign(this, { seed: p.seed, targetLen: p.length, elong: p.elong, elev: p.elev, width: p.width,
      rmin: p.rmin, name: p.name, theme: p.theme, nh: p.nh });
    this._generate();
    this._racingLine();
    this._features();
  }
  _shape(harm, M) {
    const r = rng(this.seed * 7919 + 13), nh = this.nh;
    const ph = Array.from({ length: nh + 1 }, () => r.uniform(0, 2 * Math.PI));
    const amps = Array.from({ length: nh }, (_, i) => r.uniform(0.6, 1.2) / (i + 1) ** 0.3);
    const tot = amps.reduce((a, b) => a + b, 0) * harm;
    if (tot > 0.78) harm *= 0.78 / tot;
    const raw = [];
    for (let i = 0; i < M; i++) {
      const th = 2 * Math.PI * i / M;
      let rad = 1;
      for (let k = 1; k <= nh; k++) rad += harm * amps[k - 1] * Math.cos(k * th + ph[k]);
      raw.push([rad * Math.cos(th), rad * this.elong * Math.sin(th)]);
    }
    let ln = 0;
    for (let i = 0; i < M; i++) { const a = raw[mod(i - 1, M)]; ln += Math.hypot(raw[i][0] - a[0], raw[i][1] - a[1]); }
    const sc = this.targetLen / ln;
    const pts = raw.map(([x, y]) => [x * sc, y * sc]);
    let kmax = 1e-6;
    for (const k of curvature(pts)) kmax = Math.max(kmax, Math.abs(k));
    let ok = 1 / kmax >= this.rmin;
    if (ok) {
      const sub = pts.filter((_, i) => i % 6 === 0), n = sub.length;
      const lim = (this.width + 2 * (WALL + KERB + GRAVEL) + 20) ** 2;
      const gap = Math.floor(160 / (this.targetLen / n)) + 1;
      for (let i = 0; i < n && ok; i++)
        for (let j = i + gap; j < n; j++) {
          if (n - (j - i) < gap) continue;
          if ((sub[i][0] - sub[j][0]) ** 2 + (sub[i][1] - sub[j][1]) ** 2 < lim) { ok = false; break; }
        }
    }
    return [pts, ok];
  }
  _generate() {
    const flip = rng(this.seed)() < 0.5, M = 1200;
    let lo = 0.02, hi = 1.4, pts = this._shape(lo, M)[0];
    for (let it = 0; it < 11; it++) {
      const mid = (lo + hi) / 2, [p, ok] = this._shape(mid, M);
      if (ok) { lo = mid; pts = p; } else hi = mid;
    }
    if (flip) pts = pts.map(([x, y]) => [x, -y]).reverse();
    const cum = [0];
    for (let i = 1; i <= M; i++) {
      const a = pts[i - 1], b = pts[i % M];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = cum[M], N = Math.round(total / 4);
    this.N = N; this.length = total; this.ds = total / N;
    let X = [], Y = [];
    for (let i = 0, j = 0; i < N; i++) {
      const s = i * this.ds;
      while (cum[j + 1] < s) j++;
      const seg = cum[j + 1] - cum[j], t = seg > 0 ? (s - cum[j]) / seg : 0, a = pts[j], b = pts[(j + 1) % M];
      X.push(a[0] + (b[0] - a[0]) * t); Y.push(a[1] + (b[1] - a[1]) * t);
    }
    X = smooth(smooth(X)); Y = smooth(smooth(Y));
    let K = smooth(curvature(X.map((x, i) => [x, Y[i]])));
    // start line goes on the straightest stretch
    const win = Math.floor(120 / this.ds);
    let best = 1e9, bi = 0;
    for (let i = 0; i < N; i += 3) {
      let sc = 0;
      for (let d = -win; d <= win; d += 2) sc += Math.abs(K[mod(i + d, N)]);
      if (sc < best) { best = sc; bi = i; }
    }
    const rot = (a) => a.slice(bi).concat(a.slice(0, bi));
    X = rot(X); Y = rot(Y); K = rot(K);
    const zr = rng(this.seed + 991), eph = [0, 1, 2].map(() => zr.uniform(0, 2 * Math.PI));
    const Z = X.map((_, i) => {
      let z = 0;
      for (let j = 1; j <= 3; j++) z += this.elev / j * Math.cos(2 * Math.PI * j * i / N + eph[j - 1]);
      return z;
    });
    const TH = X.map((_, i) => Math.atan2(Y[(i + 1) % N] - Y[mod(i - 1, N)], X[(i + 1) % N] - X[mod(i - 1, N)]));
    Object.assign(this, { X, Y, Z, K, TH });
    this.NX = TH.map((t) => -Math.sin(t)); this.NY = TH.map(Math.cos);
    this.hw = this.width / 2;
    this.wall = this.hw + KERB + GRAVEL + 6;
    this.minx = Math.min(...X); this.maxx = Math.max(...X);
    this.miny = Math.min(...Y); this.maxy = Math.max(...Y);
    this.minz = Math.min(...Z);
  }
  // ramps, road barriers and boost pads, on the straighter bits. Same seed -> same layout.
  _features() {
    const { N, hw } = this, r = rng(this.seed * 101 + 5), found = [];
    const bend = (i, a, b) => { let m = 0; for (let d = a; d <= b; d++) m = Math.max(m, Math.abs(this.K[mod(i + d, N)])); return m; };
    const kinds = ["ramp", "barrier", "pad", "ramp", "barrier", "pad", "pad", "barrier", "ramp", "pad"];
    for (const limit of [1 / 220, 1 / 120, 1 / 75]) {
      const open = [];
      for (let i = 45; i < N - 60; i += 3) if (bend(i, -6, 14) < limit) open.push(i);
      while (found.length < kinds.length && open.length) {
        const i = open.splice(r.int(open.length), 1)[0];
        if (found.some((f) => Math.min(mod(f.i - i, N), mod(i - f.i, N)) * this.ds < 110)) continue;
        const side = r() < 0.5 ? -1 : 1, type = kinds[found.length];
        const [lat, half] = type === "ramp" ? [side * hw * 0.35, 2.8] : type === "pad" ? [side * hw * 0.45, 1.8] : [side * (hw - 2.8), 2.8];
        found.push({ type, i, lat, half });
      }
    }
    this.features = found;
  }
  // -> [index, signed lateral offset (left +), distance]
  locate(x, y, hint = -1) {
    const { N, X, Y } = this;
    let best = 1e18, bi = -1;
    const test = (i) => { const q = (x - X[i]) ** 2 + (y - Y[i]) ** 2; if (q < best) { best = q; bi = i; } };
    if (hint >= 0) {
      for (let d = -14; d <= 14; d++) test(mod(hint + d, N));
      if (best > 900) { bi = -1; best = 1e18; }
    }
    if (bi < 0) for (let i = 0; i < N; i++) test(i);
    return [bi, (x - X[bi]) * this.NX[bi] + (y - Y[bi]) * this.NY[bi], Math.sqrt(best)];
  }
  along(i, x, y) {
    return i * this.ds + (x - this.X[i]) * Math.cos(this.TH[i]) + (y - this.Y[i]) * Math.sin(this.TH[i]);
  }
  surface(off) {
    const a = Math.abs(off), hw = this.hw;
    return a <= hw ? 0 : a <= hw + KERB ? 1 : a <= hw + KERB + GRAVEL ? 2 : 3;
  }
  heightAt(i, x, y) {
    const p = (x - this.X[i]) * Math.cos(this.TH[i]) + (y - this.Y[i]) * Math.sin(this.TH[i]);
    const z1 = this.Z[mod(p >= 0 ? i + 1 : i - 1, this.N)];
    return this.Z[i] + (z1 - this.Z[i]) * Math.min(1, Math.abs(p) / this.ds);
  }
  slope(i) { return (this.Z[(i + 1) % this.N] - this.Z[mod(i - 1, this.N)]) / (2 * this.ds); }
  gridSlot(i) {
    const col = i % 2, back = 9 + Math.floor(i / 2) * 8 + (col ? 4 : 0);
    const idx = mod(-Math.round(back / this.ds), this.N), side = col ? -3.4 : 3.4;
    return [this.X[idx] + this.NX[idx] * side, this.Y[idx] + this.NY[idx] * side, this.Z[idx], this.TH[idx], idx];
  }
  _racingLine() {
    const { N, X, Y, NX, NY } = this, lim = this.hw - 1.9;
    let off = new Array(N).fill(0);
    for (let it = 0; it < 70; it++)
      for (let i = 0; i < N; i++) {
        const a = mod(i - 1, N), b = (i + 1) % N;
        const px = (X[a] + NX[a] * off[a] + X[b] + NX[b] * off[b]) / 2;
        const py = (Y[a] + NY[a] * off[a] + Y[b] + NY[b] * off[b]) / 2;
        const t = (px - X[i]) * NX[i] + (py - Y[i]) * NY[i];
        off[i] = clamp(off[i] + 1.5 * (t - off[i]), -lim, lim);
      }
    off = smooth(smooth(smooth(off)));
    this.lineOff = off;
    this.lineK = smooth(curvature(X.map((x, i) => [x + NX[i] * off[i], Y[i] + NY[i] * off[i]])));
    this.corners = [];
    for (let i = 0, start = -1; i < N; i++) {
      const c = Math.abs(this.lineK[i]) > 1 / 170;
      if (c && start < 0) start = i;
      else if (!c && start >= 0) {
        let apex = start;
        for (let q = start; q < i; q++) if (Math.abs(this.lineK[q]) > Math.abs(this.lineK[apex])) apex = q;
        this.corners.push([start, apex, i]);
        start = -1;
      }
    }
  }
  speedProfile(muScale, vmax, brakeScale) {
    const N = this.N, mu = 1.55 * muScale * 0.86, G = 9.81, mass = 1250;
    const v = this.lineK.map((k) => {
      const den = Math.abs(k) - mu * 0.85 / mass;
      return den <= 1e-6 ? vmax : Math.min(vmax, Math.sqrt(mu * G / den));
    });
    const brk = 0.8 * 1.55 * muScale * G * brakeScale, ds = this.ds;
    for (let p = 0; p < 2; p++)
      for (let i = N - 1; i > -N; i--) { const j = mod(i, N); v[j] = Math.min(v[j], Math.sqrt(v[(j + 1) % N] ** 2 + 2 * brk * ds)); }
    for (let p = 0; p < 2; p++)
      for (let i = 0; i < 2 * N; i++) {
        const j = i % N, pv = v[mod(j - 1, N)];
        const acc = clamp(175000 / (mass * Math.max(pv, 6)) - 0.45 * pv * pv / mass, 0.8, 7.5);
        v[j] = Math.min(v[j], Math.sqrt(pv * pv + 2 * acc * ds));
      }
    return v;
  }
}

export const PRESETS = [
  { name: "Neon Loop", seed: 11, length: 3500, elong: 0.72, elev: 4, width: 16, theme: "night", rmin: 30, nh: 10 },
  { name: "Harbor Sprint", seed: 27, length: 3000, elong: 0.6, elev: 3, width: 17, theme: "day", rmin: 27, nh: 11 },
  { name: "Ridge Circuit", seed: 42, length: 4300, elong: 0.8, elev: 10, width: 15, theme: "dusk", rmin: 29, nh: 12 },
  { name: "Canyon Run", seed: 63, length: 3800, elong: 0.65, elev: 8, width: 16, theme: "day", rmin: 27, nh: 12 },
  { name: "Midnight Ring", seed: 85, length: 3300, elong: 0.9, elev: 5, width: 16, theme: "night", rmin: 32, nh: 9 },
  { name: "Random Track", seed: 0, length: 3600, elong: 0.75, elev: 7, width: 16, theme: "dusk", rmin: 28, nh: 11 },
];
export function makeTrack(i, seed) {
  const p = { ...PRESETS[i % PRESETS.length] };
  if (!p.seed) p.seed = seed || 1 + Math.floor(Math.random() * 99999);
  return new Track(p);
}
