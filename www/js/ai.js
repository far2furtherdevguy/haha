import { clamp, mod, wrapPi, rng } from "./util.js";
import { Spec, carStats, statFactors } from "./physics.js";

export const LEVELS = ["Rookie", "Racer", "Pro", "Insane"];
const PARAMS = [
  { mu: 0.58, vmax: 48, brk: 0.5, noise: 0.045, mist: 0.3, aggr: 0.2, rubber: 0.04 },
  { mu: 0.74, vmax: 58, brk: 0.62, noise: 0.028, mist: 0.17, aggr: 0.4, rubber: 0.025 },
  { mu: 0.88, vmax: 67, brk: 0.76, noise: 0.012, mist: 0.07, aggr: 0.6, rubber: 0.01 },
  { mu: 0.99, vmax: 76, brk: 0.88, noise: 0.004, mist: 0.02, aggr: 0.8, rubber: 0 },
];
export const NAMES = ["Kaito", "Rhea", "Viktor", "Mara", "Dex", "Luna", "Orion", "Zane", "Nova", "Rex",
  "Sable", "Juno", "Axel", "Ivy", "Cole", "Yuki"];

export class AIDriver {
  constructor(track, level, seed = 0, body = 0) {
    const r = (this.rnd = rng(seed));
    this.track = track;
    this.p = PARAMS[clamp(level, 0, 3)];
    const pers = r.pick(["aggressive", "clean", "cautious"]);
    this.pace = r.uniform(0.975, 1);
    Object.assign(this, { mistMult: 0.8, passGap: 14, defend: false, spacing: 1 });
    if (pers === "aggressive") {
      this.pace *= 1.008;
      Object.assign(this, { mistMult: 1.3, passGap: 9, defend: this.p.aggr > 0.5, spacing: 0.7 });
    } else if (pers === "cautious") {
      this.pace *= 0.985;
      Object.assign(this, { mistMult: 0.5, passGap: 20, spacing: 1.5 });
    }
    const k = statFactors(carStats(body));
    this.vprof = track.speedProfile(this.p.mu * k.grip, this.p.vmax * k.top, this.p.brk * k.brake * (pers === "cautious" ? 0.93 : 1));
    Object.assign(this, { lineBias: r.uniform(-1.2, 1.2), curOff: 0, passSide: 0, passUntil: 0, confidence: 0.6,
      clock: 0, raceTime: 0, nextWobble: 0, nitro: false, lastCorner: -1, mistake: null, phase: r.uniform(0, 6.28), stuckT: 0, cruise: false,
      needsReset: false, lapVar: 0 });
  }
  onContact(m) { this.confidence = clamp(this.confidence - 0.15 * m, 0.1, 1); }
  newLap() {
    this.lapVar = this.rnd.uniform(-1, 1);
    this.lineBias = clamp(this.lineBias * 0.5 + this.rnd.uniform(-1.4, 1.4), -2.2, 2.2);
  }
  update(dt, me, others, rubberGap) {
    const T = this.track, car = me.car, { N, ds, hw } = T, idx = me.idx, speed = Math.abs(car.u), p = this.p;
    this.clock += dt;
    const cor = T.corners.find(([a]) => idx >= a - 25 && idx <= a);
    const calm = this.raceTime < 15;      // nobody throws it away off the start line
    const slip = (kinds, secs) => (this.mistake = { kind: this.rnd.pick(kinds), until: this.clock + secs, amt: this.rnd.uniform(0.6, 1) });
    if (cor && cor[0] !== this.lastCorner) {
      this.lastCorner = cor[0];
      if (!calm && this.rnd() < (p.mist * 1.8 + 0.04) * this.mistMult * (1.6 - this.confidence)) slip(["late", "wide", "lift", "twitch"], 2.5);
    }
    if (!this.nextWobble) this.nextWobble = 15 + this.rnd.uniform(3, 18);
    if (this.raceTime > this.nextWobble) {
      this.nextWobble = this.raceTime + this.rnd.uniform(8, 22);
      if (this.rnd() < p.mist * 2 + 0.08) slip(["lift", "twitch", "wide"], 1.4);
    }
    if (this.mistake && this.clock > this.mistake.until) this.mistake = null;
    this.confidence = clamp(this.confidence + dt * 0.02, 0.1, 1);

    const j = (idx + Math.floor((5 + 0.3 * speed) / ds)) % N;
    let want = T.lineOff[j] + this.lineBias * 0.6 + this.lapVar * 0.5 + Math.sin(this.clock * 0.35 + this.phase) * 0.5;
    let limitV = 1e9;
    const tx = Math.cos(car.th), ty = Math.sin(car.th);
    let lead = null, beside = null, behind = null;
    for (const o of others) {
      if (o === me) continue;
      const dx = o.car.x - car.x, dy = o.car.y - car.y, gap = dx * tx + dy * ty, lat = -dx * ty + dy * tx;
      if (gap > -5 && gap < 5 && Math.abs(lat) < 2.8) {
        if (!beside || Math.abs(lat) < Math.abs(beside.lat)) beside = { o, lat, gap };
      } else if (gap > 0 && gap < 42 && Math.abs(lat) < 3.6) {
        if (!lead || gap < lead.gap) lead = { o, gap, lat };
      } else if (gap > -14 && gap <= -5 && Math.abs(lat) < 5) {
        if (!behind || gap > behind.gap) behind = { o, gap, lat };
      }
    }
    const lim = hw - 1.6;
    if (lead) {
      const { o, gap } = lead, off = o.off, closing = speed - Math.abs(o.car.u);
      if (this.clock >= this.passUntil || !this.passSide) {
        const left = lim - off, right = off + lim;
        let side = left > right ? 1 : -1;
        if ((side === 1 && left < 3.4) || (side === -1 && right < 3.4)) side = -side;
        this.passSide = side; this.passUntil = this.clock + 2.8;
      }
      if (gap < this.passGap * (1 + clamp(closing / 15, 0, 1)) && closing > -2 && p.aggr + 0.3 > 0.35) {
        want = clamp(off + this.passSide * 3.3 * this.spacing, -lim, lim);
        if (Math.abs(me.off - off) < 3) limitV = Math.min(limitV, Math.abs(o.car.u) + 4 + 8 * p.aggr);
      } else limitV = Math.min(limitV, Math.abs(o.car.u) * 0.99 + gap * 0.25);
    } else this.passSide = 0;
    if (beside) want = clamp(want + (beside.lat > 0 ? -1.6 : 1.6) * this.spacing, -lim, lim);
    if (behind && this.defend && !lead && Math.abs(T.lineK[idx]) < 1 / 450 && speed - Math.abs(behind.o.car.u) < 3)
      want = clamp(want + clamp(behind.lat, -1.5, 1.5), -lim, lim);

    let vfac = this.pace;
    if (this.mistake) {
      const { kind, amt } = this.mistake;
      if (kind === "wide") want = clamp(want + amt * 3 * (T.lineK[idx] < 0 ? 1 : -1), -hw - 1, hw + 1);
      else if (kind === "late") vfac *= 1 + 0.14 * amt;
      else if (kind === "lift") vfac *= 0.78;
    }
    vfac *= 1 + 0.03 * (this.confidence - 0.6);
    vfac *= 1 - clamp(rubberGap / 300, -1, 1) * p.rubber;

    // steer round road barriers
    let dodge = false;
    for (const f of T.features) {
      if (f.type !== "barrier") continue;
      const ahead = mod(f.i - idx, N) * ds;
      if (ahead > 110 && ahead < T.length - 6) continue;
      const clear = -Math.sign(f.lat);
      if ((want - f.lat) * clear < f.half + 2) { want = f.lat + clear * (f.half + 2.4); dodge = true; }
    }

    const rate = (dodge ? 7 : 3) * dt;
    this.curOff += clamp(want - this.curOff, -rate, rate);
    const offT = clamp(this.curOff, -(hw + 1), hw + 1);

    const gx = T.X[j] + T.NX[j] * offT - car.x, gy = T.Y[j] + T.NY[j] * offT - car.y;
    const alpha = wrapPi(Math.atan2(gy, gx) - car.th);
    const delta = Math.atan2(2 * Spec.wheelbase * Math.sin(alpha), Math.max(Math.hypot(gx, gy), 3));
    const maxSt = Spec.maxSteer / (1 + (speed / 30) ** 2 * 1.6);
    let steer = clamp(delta / Math.max(maxSt, 0.05), -1, 1);
    steer = clamp(steer + p.noise * (Math.sin(this.clock * 2.3 + this.phase) + 0.6 * Math.sin(this.clock * 5.1)), -1, 1);

    if (this.mistake?.kind === "twitch") steer = clamp(steer + Math.sin(this.clock * 9) * 0.35 * this.mistake.amt, -1, 1);

    let vt = this.vprof[mod(idx + Math.floor(speed * 0.12 / ds), N)] * vfac;
    vt = Math.min(vt, this.vprof[mod(idx + Math.floor(speed * 0.6 / ds), N)] * vfac * 1.03, limitV);
    const err0 = Math.abs(me.off - offT);
    if (err0 > 3) vt *= clamp(1 - (err0 - 3) * 0.05, 0.6, 1);
    if (Math.abs(me.off) > hw + 0.5) vt = Math.min(vt, 22);
    if (this.cruise) vt = Math.min(vt, 24);
    const err = vt - speed;
    let thr = err > 0 ? clamp(err / 3.5, 0, 1) : 0;
    const brk = err > 0 ? 0 : clamp(-err / 4, 0, 1);
    if (Math.abs(steer) > 0.55) thr *= 0.75;
    if (speed < 4 && err > 0) thr = 1;

    if (speed < 1.5 && this.clock > 6) this.stuckT += dt;
    else this.stuckT = Math.max(0, this.stuckT - dt);
    if (this.stuckT > 3.5 || (Math.abs(wrapPi(car.th - T.TH[idx])) > 2.2 && speed < 6)) this.needsReset = true;
    this.nitro = !calm && err > 8 && Math.abs(steer) < 0.15 && rubberGap < 0;
    return [steer, thr, brk, 0];
  }
}
