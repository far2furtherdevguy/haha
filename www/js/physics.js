import { clamp, sign } from "./util.js";

const G = 9.81;
// every car shares these stats; bodies are cosmetic
export const Spec = {
  mass: 1250, wheelbase: 2.6, a: 1.25, b: 1.35, h: 0.52, iz: 1900, wheelR: 0.33, mu: 1.55, B: 14, C: 1.35,
  frontBias: 1.0, rearBias: 0.97, cdA: 0.45, downforce: 0.85, crr: 0.012, idle: 950, redline: 7500,
  peakTorque: 285, gears: [3.55, 2.35, 1.74, 1.34, 1.08, 0.89], reverseRatio: 3.3, final: 3.7, eff: 0.9,
  brakeMax: 1.25 * 1250 * G, brakeFront: 0.62, maxSteer: 0.5, steerRate: 3.2, circleR: 1.0, circleOff: 1.2,
};
const RPM = [900, 2000, 3500, 5000, 6500, 7500];
const TQ = [0.6, 0.8, 0.95, 1.0, 0.95, 0.8];
function torqueCurve(rpm) {
  if (rpm <= RPM[0]) return TQ[0];
  for (let i = 1; i < RPM.length; i++)
    if (rpm <= RPM[i]) return TQ[i - 1] + (TQ[i] - TQ[i - 1]) * (rpm - RPM[i - 1]) / (RPM[i] - RPM[i - 1]);
  return TQ[TQ.length - 1];
}
// surfaces: asphalt, kerb, gravel, grass
const SURF_MU = [1.0, 1.0, 0.86, 0.76];
const SURF_CRR = [0.0, 0.002, 0.045, 0.035];

// ---- per-car stats ----  [speed, acceleration, grip, brakes], 1..10
export const STAT_NAMES = ["Top speed", "Acceleration", "Grip", "Brakes"];
export const BASE_STATS = [[7, 6, 6, 5], [8, 7, 4, 5], [5, 7, 7, 5], [6, 5, 6, 7], [4, 6, 7, 7], [5, 8, 4, 7], [7, 4, 8, 5]];
export const MAX_TUNE = 2;
// a tune moves points between stats: each within +-MAX_TUNE, and never more added than removed
export function cleanTune(t) {
  const v = [0, 1, 2, 3].map((i) => clamp(Math.round(Number(t?.[i]) || 0), -MAX_TUNE, MAX_TUNE));
  return v.reduce((a, b) => a + b, 0) > 0 ? [0, 0, 0, 0] : v;
}
export const carStats = (body, tune) => BASE_STATS[body].map((b, i) => clamp(b + cleanTune(tune)[i], 1, 10));
export function statFactors([top, acc, grip, brk]) {
  return { drag: 1 - 0.075 * (top - 6), power: (1 + 0.025 * (top - 6)) * (1 + 0.06 * (acc - 6)),
    grip: 1 + 0.035 * (grip - 6), brake: 1 + 0.06 * (brk - 6), top: 1 + 0.03 * (top - 6) };
}

export class Car {
  constructor() {
    Object.assign(this, {
      x: 0, y: 0, z: 0, th: 0, u: 0, v: 0, w: 0, steerCmd: 0, steer: 0, gear: 1, rpm: Spec.idle, shiftCut: 0,
      shiftCool: 0, ax: 0, temp: 62, wear: 0, damage: 0, pull: 0, slipF: 0, slipR: 0, wheelspin: 0, locked: 0,
      reversing: false, wheelRot: 0, k: statFactors([6, 6, 6, 6]), assistPower: 1, assistGrip: 1,
      vz: 0, air: false, nitro: 0.35, nitroOn: false, padT: 0,
    });
  }
  setStats(body, tune) { this.k = statFactors(carStats(body, tune));
  }
  get speed() { return Math.abs(this.u); }
  place(x, y, z, th) {
    Object.assign(this, { x, y, z, th, vz: 0, air: false, padT: 0, nitroOn: false, u: 0, v: 0, w: 0, steerCmd: 0, steer: 0, gear: 1, rpm: Spec.idle, ax: 0 });
  }
  velWorld() {
    const c = Math.cos(this.th), s = Math.sin(this.th);
    return [this.u * c - this.v * s, this.u * s + this.v * c];
  }
  setVelWorld(vx, vy) {
    const c = Math.cos(this.th), s = Math.sin(this.th);
    this.u = vx * c + vy * s;
    this.v = -vx * s + vy * c;
  }
  circles() {
    const c = Math.cos(this.th) * Spec.circleOff, s = Math.sin(this.th) * Spec.circleOff;
    return [[this.x + c, this.y + s], [this.x - c, this.y - s]];
  }
  gripMult() {
    const dt = (this.temp - 92) / 50;
    return (1 - 0.18 * Math.min(dt * dt, 1.6)) * (1 - 0.22 * clamp(this.wear, 0, 1));
  }
  step(dt, steer, thr, brk, hb, surf = 0, slope = 0, tc = true, abs = true, assist = true) {
    const n = clamp(Math.ceil(dt / 0.01), 1, 6);
    for (let i = 0; i < n; i++) this._step(dt / n, steer, thr, brk, hb, surf, slope, tc, abs, assist);
  }
  _step(dt, steerIn, thr, brk, hb, surf, slope, tc, absOn, assist) {
    this.padT = Math.max(0, this.padT - dt);
    const boosting = this.nitroOn && this.nitro > 0 && !this.air;
    this.nitro = clamp(this.nitro + (boosting ? -0.32 : 0.025) * dt, 0, 1);
    if (this.air) {          // no tyres in the air: keep flying, settle the spin
      this.w *= Math.exp(-4 * dt);
      const [vx, vy] = this.velWorld();
      this.th += this.w * dt;
      this.setVelWorld(vx, vy);
      this.v *= Math.exp(-2.5 * dt);
      this.x += vx * dt; this.y += vy * dt;
      return;
    }
    const S = Spec, m = S.mass, u = this.u, v = this.v, w = this.w, speed = Math.abs(u);
    const sg = clamp(u / 0.5, -1, 1);
    thr = clamp(thr, 0, 1); brk = clamp(brk, 0, 1); steerIn = clamp(steerIn, -1, 1);

    const maxSt = S.maxSteer / (1 + (speed / 30) ** 2 * (assist ? 1.6 : 1));
    const dmax = S.steerRate * dt;
    this.steerCmd += clamp(steerIn * maxSt - this.steerCmd, -dmax, dmax);

    const muS = SURF_MU[surf] * this.gripMult() * this.k.grip * this.assistGrip;
    const down = S.downforce * u * u, L = S.wheelbase, fmin = 0.12 * m * G;
    const fzf = Math.max(m * G * S.b / L - m * this.ax * S.h / L + 0.45 * down, fmin);
    const fzr = Math.max(m * G * S.a / L + m * this.ax * S.h / L + 0.55 * down, fmin);
    const limF = S.mu * S.frontBias * muS * fzf, limR = S.mu * S.rearBias * muS * fzr;

    let drive = 0, reverse = 0, brake = 0;
    if (u > 0.5) { if (thr > 0.02) drive = thr; if (brk > 0.02) brake = brk; }
    else if (u < -0.5) { if (brk > 0.02) reverse = brk; if (thr > 0.02) brake = thr; }
    else if (thr > 0.02) drive = thr;
    else if (brk > 0.02) reverse = brk;
    this.reversing = reverse > 0 || u < -0.5;

    this.shiftCut = Math.max(0, this.shiftCut - dt);
    this.shiftCool = Math.max(0, this.shiftCool - dt);
    const ng = S.gears.length, wheel = 2 * Math.PI * S.wheelR;
    const ratio = (this.reversing ? S.reverseRatio : S.gears[this.gear - 1]) * S.final;
    const wheelRpm = speed / wheel * 60 * ratio;
    const launch = S.idle + (3300 - S.idle) * Math.max(drive, reverse);
    const rpm = Math.max(wheelRpm, speed < 9 ? launch : S.idle);
    if (!this.reversing && this.shiftCool <= 0) {
      if (rpm > S.redline * 0.93 && this.gear < ng && drive > 0.1) {
        this.gear++; this.shiftCut = 0.16; this.shiftCool = 0.4;
      } else if (this.gear > 1 && wheelRpm < S.redline * 0.4 &&
                 speed / wheel * 60 * S.gears[this.gear - 2] * S.final < S.redline * 0.88) {
        this.gear--; this.shiftCool = 0.3;
      }
    }
    this.rpm += (Math.min(rpm, S.redline * 1.02) - this.rpm) * clamp(dt * 14, 0, 1);

    let fdrive = 0;
    if (this.shiftCut <= 0 && this.rpm < S.redline) {
      const cmd = this.reversing ? reverse : drive;
      if (cmd > 0) {
        fdrive = torqueCurve(this.rpm) * S.peakTorque * cmd * (1 - 0.3 * this.damage) * this.k.power * this.assistPower * ratio * S.eff / S.wheelR;
        if (this.reversing && speed > 11) fdrive = 0;
      }
    }
    let engBrake = 0;
    if (drive <= 0.02 && reverse <= 0.02 && speed > 1) engBrake = 0.05 * m * G * (this.rpm / S.redline);

    this.wheelspin = 0;
    if (fdrive > 0) {
      const cap = tc ? 0.92 * limR : limR;
      if (fdrive > cap) {
        this.wheelspin = clamp((fdrive - cap) / Math.max(cap, 1), 0, 1);
        fdrive = tc ? cap : cap * 0.96;
      }
    }
    let fxr = this.reversing ? -fdrive : fdrive;

    let fbf = 0, fbr = 0;
    this.locked = 0;
    if (brake > 0) { fbf = brake * S.brakeMax * this.k.brake * S.brakeFront; fbr = brake * S.brakeMax * this.k.brake * (1 - S.brakeFront); }
    if (hb > 0) fbr += hb * 0.95 * limR;
    const bf = limF * this.k.brake, br = limR * this.k.brake;   // brake stat also shortens stops under ABS
    if (absOn) {
      fbf = Math.min(fbf, 0.93 * bf);
      fbr = Math.min(fbr, (hb <= 0 ? 0.93 : 1) * br);
    } else {
      if (fbf > bf) { fbf = 0.84 * bf; this.locked = 1; }
      if (fbr > br) { fbr = 0.84 * br; this.locked = 1; }
    }
    fbf = Math.min(fbf, bf); fbr = Math.min(fbr, br);
    if (hb > 0.4) this.locked = Math.max(this.locked, 0.5);

    const bsg = speed > 0.2 ? sg : 0;
    const fxf = -bsg * fbf;
    fxr += -bsg * (fbr + engBrake);

    let delta = this.steerCmd + this.pull;
    const ud = Math.max(speed, 1), sgn = sign(u);
    let af = Math.atan2(v + S.a * w, ud) - delta * sgn;
    const ar = Math.atan2(v - S.b * w, ud);
    if (assist && hb <= 0 && speed > 6) {
      delta += clamp(0.9 * (ar - clamp(ar, -0.1, 0.1)), -0.25, 0.25);
      af = Math.atan2(v + S.a * w, ud) - delta * sgn;
    }
    this.slipF = af; this.slipR = ar; this.steer = delta;

    const capf = Math.sqrt(Math.max(limF * limF - fxf * fxf, (0.15 * limF) ** 2));
    let capr = Math.sqrt(Math.max(limR * limR - fxr * fxr, (0.15 * limR) ** 2));
    if (hb > 0) capr *= 1 - 0.55 * hb;
    const fade = clamp(speed / 2, 0, 1);
    const fyf = -capf * Math.sin(S.C * Math.atan(S.B * af)) * fade;
    const fyr = -capr * Math.sin(S.C * Math.atan(S.B * ar)) * fade;

    const fres = -sg * (S.crr + SURF_CRR[surf]) * m * G - S.cdA * this.k.drag * (boosting ? 0.8 : 1) * u * speed - m * G * slope * sgn * Math.min(1, speed);
    const cd = Math.cos(delta), sd = Math.sin(delta);
    const push = u > -0.5 ? (boosting ? 5 : 0) + (this.padT > 0 ? 7 : 0) : 0;
    const ax = (fxr + fxf * cd - fyf * sd + fres) / m + push;
    const ay = (fyr + fyf * cd + fxf * sd) / m;
    const mz = S.a * (fyf * cd + fxf * sd) - S.b * fyr;
    const du = (ax + v * w) * dt;

    if (speed < 0.25 && drive <= 0 && reverse <= 0 && Math.abs(du) > speed) this.u = 0;
    else this.u = u + du;
    this.v = v + (ay - u * w) * dt;
    this.w = w + mz / S.iz * dt;
    this.ax += (ax - this.ax) * clamp(dt * 8, 0, 1);

    const sp = Math.abs(this.u);
    if (sp < 6) {
      const kb = clamp(dt * 8, 0, 1) * (1 - sp / 6);
      this.w += (this.u * Math.tan(delta) / S.wheelbase - this.w) * kb;
      this.v -= this.v * kb;
    }
    // stability: unless the handbrake is pulled, the car goes where it points
    if (hb <= 0 && sp > 6) {
      const g = muS * S.mu * G;                       // lateral acceleration the tyres can give
      const wMax = 1.05 * g / sp;
      if (assist) {
        this.v *= Math.exp(-5 * dt);
        const target = clamp(this.u * Math.tan(delta) / S.wheelbase, -wMax * 0.9, wMax * 0.9);
        this.w += (target - this.w) * clamp(5 * dt, 0, 1);
      }
      this.w = clamp(this.w, -wMax, wMax);
    }
    this.th += this.w * dt;
    const c = Math.cos(this.th), s = Math.sin(this.th);
    this.x += (this.u * c - this.v * s) * dt;
    this.y += (this.u * s + this.v * c) * dt;
    this.wheelRot += this.u / S.wheelR * dt;

    const slip = (Math.abs(af) + Math.abs(ar)) * sp + 12 * this.wheelspin + 6 * this.locked;
    const cool = (this.temp - 30) * 0.012 * (1 + sp / 40);
    this.temp = clamp(this.temp + (0.45 * slip - cool) * dt, 30, 150);
    this.wear = clamp(this.wear + slip * 2e-4 * (1 + Math.max(0, this.temp - 110) / 20) * dt * 0.5, 0, 1);
  }
  wallHit(nx, ny, pen) {
    this.x += nx * pen; this.y += ny * pen;
    let [vx, vy] = this.velWorld();
    const vn = vx * nx + vy * ny;
    if (vn >= 0) return 0;
    vx -= 1.25 * vn * nx; vy -= 1.25 * vn * ny;
    const tx = -ny, ty = nx, vt = vx * tx + vy * ty;
    this.setVelWorld(vx - vt * 0.12 * tx, vy - vt * 0.12 * ty);
    this.w *= 0.6;
    if (-vn > 3) this.addDamage(-vn * 0.012);
    return -vn;
  }
  addDamage(d) {
    const before = this.damage;
    this.damage = clamp(this.damage + d, 0, 1);
    if (before < 0.15 && this.damage >= 0.15) this.pull = Math.trunc(this.x * 7) % 2 ? 0.012 : -0.012;
    if (this.damage > 0.15) this.pull = sign(this.pull || 1) * 0.02 * this.damage;
  }
}

// moveBoth=false: c2 is another phone's car, so only c1 reacts
export function carCollision(c1, c2, moveBoth = true) {
  let best = null;
  const r2 = (2 * Spec.circleR) ** 2;
  for (const p1 of c1.circles())
    for (const p2 of c2.circles()) {
      const dx = p1[0] - p2[0], dy = p1[1] - p2[1], d2 = dx * dx + dy * dy;
      if (d2 < r2 && (!best || d2 < best.d2)) best = { d2, p1, p2, dx, dy };
    }
  if (!best) return 0;
  let { d2, p1, p2, dx, dy } = best;
  let d = Math.sqrt(d2);
  if (d < 1e-4) { dx = 1; dy = 0; d = 1; }
  const nx = dx / d, ny = dy / d, pen = 2 * Spec.circleR - d;
  const share = moveBoth ? 0.5 : 1;
  c1.x += nx * pen * share; c1.y += ny * pen * share;
  if (moveBoth) { c2.x -= nx * pen * 0.5; c2.y -= ny * pen * 0.5; }
  const v1 = c1.velWorld(), v2 = c2.velWorld();
  const vrel = (v1[0] - v2[0]) * nx + (v1[1] - v2[1]) * ny;
  if (vrel >= 0) return 0;
  const j = -1.2 * vrel / 2;
  c1.setVelWorld(v1[0] + j * nx, v1[1] + j * ny);
  c1.w += clamp(((p1[0] - c1.x) * ny - (p1[1] - c1.y) * nx) * j * 0.12, -1.2, 1.2);
  c1.addDamage(-vrel * 0.006);
  if (moveBoth) {
    c2.setVelWorld(v2[0] - j * nx, v2[1] - j * ny);
    c2.w += clamp(((p2[0] - c2.x) * -ny - (p2[1] - c2.y) * -nx) * j * 0.12, -1.2, 1.2);
    c2.addDamage(-vrel * 0.006);
  }
  return -vrel;
}
