import { clamp, wrapPi } from "./util.js";
import { Car, carCollision } from "./physics.js";
import { AIDriver } from "./ai.js";

export class Racer {
  constructor(id, name, kind, body = 0, color = 0) {
    Object.assign(this, { id, name, kind, body, color, car: new Car(), ai: null, idx: 0, off: 0, surf: 0,
      started: false, lapsDone: 0, cp: 0, lapT0: 0, bestLap: null, finished: false, finishTime: null,
      prog: 0, place: 1, wrongWay: false, goodIdx: 0, pidx: 0, snaps: [], tune: null, hold: 0 });
  }
}

export class Race {
  constructor(track, laps = 3, mode = "race") {
    Object.assign(this, { track, laps, mode, racers: [], state: "countdown", countdown: 4, time: 0, events: [],
      human: null, input: [0, 0, 0, 0], assists: [true, true, true], endTimer: null,
      ghostCur: [], ghostBest: null, ghostAcc: 0, clock: 0, catchUp: true });
  }
  add(r, slot) {
    const T = this.track, [x, y, z, th, idx] = T.gridSlot(slot);
    r.car.place(x, y, z, th);
    r.car.setStats(r.body, r.tune);
    r.idx = r.goodIdx = r.pidx = idx;
    r.prog = T.along(idx, x, y) - T.length;
    this.racers.push(r);
    if (r.kind === "human") this.human = r;
    return r;
  }
  addAI(id, name, body, color, level, seed, slot) {
    const r = new Racer(id, name, "ai", body, color);
    r.ai = new AIDriver(this.track, level, seed, body);
    return this.add(r, slot);
  }
  event(...e) { this.events.push(e); }
  popEvents() { const e = this.events; this.events = []; return e; }
  respawn(r) {
    const T = this.track, i = (r.goodIdx - 2 + T.N) % T.N;
    r.car.place(T.X[i], T.Y[i], T.Z[i], T.TH[i]);
    r.car.temp = Math.max(r.car.temp, 70);
    r.idx = i; r.off = 0;
    if (r.ai) Object.assign(r.ai, { needsReset: false, stuckT: 0, curOff: 0 });
  }
  update(dt) {
    dt = Math.min(dt, 0.05);
    this.clock += dt;
    this.remotes(dt);
    if (this.state === "countdown") {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after >= 1) this.event("beep", after);
      if (this.countdown <= 0) { this.state = "racing"; this.time = 0; this.event("go"); }
      this.order();
      return;
    }
    this.time += dt;
    const T = this.track;
    for (const r of this.racers) {
      if (r.kind === "remote") continue;
      const c = r.car, mine = r.kind === "human";
      let cmd;
      if (mine && !r.finished) cmd = this.input;
      else {
        if (!r.ai) { r.ai = new AIDriver(T, 1, 99); r.ai.cruise = true; }
        const gap = this.human && !mine && this.mode === "race" ? r.prog - this.human.prog : 0;
        r.ai.raceTime = this.time;
        cmd = r.ai.update(dt, r, this.racers, gap);
        if (r.ai.needsReset && !r.finished) { this.respawn(r); continue; }
      }
      c.nitroOn = mine && !r.finished ? !!cmd[4] : !!r.ai?.nitro;
      this.rubberBand(r);
      const slope = T.slope(r.idx) * Math.cos(wrapPi(c.th - T.TH[r.idx]));
      c.step(dt, cmd[0], cmd[1], cmd[2], cmd[3], r.surf, slope, ...(mine ? this.assists : [true, true, true]));
      this.locate(r);
      this.walls(r);
      this.features(r, dt);
    }
    const n = this.racers.length;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = this.racers[i], b = this.racers[j];
        if (Math.abs(a.car.x - b.car.x) > 5 || Math.abs(a.car.y - b.car.y) > 5) continue;
        if (a.kind === "remote" && b.kind === "remote") continue;
        const imp = a.kind === "remote" ? carCollision(b.car, a.car, false) : carCollision(a.car, b.car, b.kind !== "remote");
        for (const r of [a, b]) r.ai?.onContact(clamp(imp / 8, 0, 1));
        if (imp > 0.5) this.event("hit", b === this.human ? b : a, imp);
      }
    for (const r of this.racers) if (r.kind !== "remote") this.progress(r);
    this.ghost(dt);
    this.order();
    if (this.mode !== "mp" && this.state === "racing" && this.human?.finished) {
      this.endTimer = (this.endTimer ?? 4) - dt;
      if (this.endTimer <= 0) { this.state = "finished"; this.event("results"); }
    }
  }
  // st = [x, y, z, th, u, v, steer, progress, lapsDone]
  snapshot(id, st) {
    const r = this.racers.find((q) => q.id === id && q.kind === "remote");
    if (!r || !Array.isArray(st) || st.length < 9 || !st.every(Number.isFinite)) return;
    r.snaps.push([this.clock, st]);
    if (r.snaps.length > 12) r.snaps.shift();
  }
  // draw other phones' cars slightly in the past, blending between their updates
  remotes(dt) {
    const now = this.clock - 0.1;
    for (const r of this.racers) {
      if (r.kind !== "remote" || !r.snaps.length) continue;
      const s = r.snaps;
      let a = s[s.length - 1], b = a;
      if (now < a[0]) {
        a = b = s[0];
        for (let i = 0; i < s.length - 1; i++) if (s[i][0] <= now && now <= s[i + 1][0]) { a = s[i]; b = s[i + 1]; }
      }
      const f = b[0] > a[0] ? clamp((now - a[0]) / (b[0] - a[0]), 0, 1) : 1;
      const mix = (k) => a[1][k] + (b[1][k] - a[1][k]) * f, c = r.car;
      c.x = mix(0); c.y = mix(1); c.z = mix(2);
      c.th = a[1][3] + wrapPi(b[1][3] - a[1][3]) * f;
      c.u = mix(4); c.v = mix(5); c.steer = mix(6);
      c.wheelRot += c.u / 0.33 * dt;
      r.prog = b[1][7]; r.lapsDone = b[1][8];
      [r.idx, r.off] = this.track.locate(c.x, c.y, r.idx);
    }
  }
  // trailing cars get a little more power and grip, runaway leaders a little less
  rubberBand(r) {
    const c = r.car;
    c.assistPower = c.assistGrip = 1;
    if (!this.catchUp || this.time < 8 || this.mode === "time") return;
    let gap;                                    // metres this car is behind what it chases
    if (this.mode === "mp") gap = Math.max(...this.racers.map((q) => q.prog)) - r.prog;
    else if (r === this.human) gap = Math.max(...this.racers.map((q) => q.prog)) - r.prog;
    else gap = this.human.prog - r.prog;
    const k = clamp((Math.abs(gap) - 15) / 160, 0, 1) * Math.sign(gap);
    const mine = r === this.human;
    c.assistPower = 1 + (k > 0 ? (mine ? 0.12 : 0.28) : 0.16) * k;
    c.assistGrip = 1 + (k > 0 ? (mine ? 0.05 : 0.1) : 0.06) * k;
  }
  // ramps, boost pads, barriers and flight
  features(r, dt) {
    const T = this.track, c = r.car, road = T.heightAt(r.idx, c.x, c.y);
    if (c.air) {
      c.vz -= 14 * dt;
      c.z += c.vz * dt;
      if (c.z <= road) {
        c.z = road; c.air = false;
        if (c.vz < -5) this.event("land", r, -c.vz);
        c.vz = 0;
      }
    } else c.z = road;
    r.hold = Math.max(0, r.hold - dt);
    for (const f of T.features) {
      let di = r.idx - f.i;
      if (Math.abs(di) > 3) continue;
      const p = T.along(r.idx, c.x, c.y) - f.i * T.ds, q = r.off - f.lat;
      if (f.type === "barrier") {
        const hp = 1.9, hq = f.half + 0.9;
        if (c.z - road > 1.3 || Math.abs(p) > hp || Math.abs(q) > hq) continue;
        const tx = Math.cos(T.TH[f.i]), ty = Math.sin(T.TH[f.i]), penP = hp - Math.abs(p), penQ = hq - Math.abs(q);
        const imp = penP < penQ ? c.wallHit(Math.sign(p || -1) * tx, Math.sign(p || -1) * ty, penP)
          : c.wallHit(Math.sign(q) * -ty, Math.sign(q) * tx, penQ);
        if (imp > 1) { this.event("wall", r, imp); r.ai?.onContact(clamp(imp / 10, 0, 1)); }
        this.locate(r);
      } else if (!c.air && Math.abs(q) < f.half + 0.6) {
        if (f.type === "ramp" && p >= 0 && p <= 5) c.z = road + 0.9 * Math.min(1, p / 4);
        if (f.type === "pad" && Math.abs(p) < 3) {
          if (c.padT < 0.3) this.event("pad", r);
          c.padT = 0.9; c.nitro = Math.min(1, c.nitro + 0.6 * dt);
        } else if (f.type === "ramp" && p > 3 && p < 6.5 && c.u > 12 && !r.hold) {
          c.air = true; c.vz = clamp(c.u * 0.16, 3, 8.5); c.z = road + 0.9; r.hold = 1.5;
          c.nitro = Math.min(1, c.nitro + 0.2);
          this.event("jump", r);
        }
      }
    }
  }
  locate(r) {
    const T = this.track;
    [r.idx, r.off] = T.locate(r.car.x, r.car.y, r.idx);
    r.surf = T.surface(r.off);
    if (Math.abs(r.off) < T.hw) r.goodIdx = r.idx;
  }
  walls(r) {
    const T = this.track, a = Math.abs(r.off);
    if (a <= T.wall) return;
    const s = r.off > 0 ? -1 : 1;
    const imp = r.car.wallHit(s * T.NX[r.idx], s * T.NY[r.idx], a - T.wall + 0.05);
    if (imp > 1) { this.event("wall", r, imp); r.ai?.onContact(clamp(imp / 10, 0, 1)); }
    this.locate(r);
  }
  progress(r) {
    const T = this.track, N = T.N, prev = r.pidx, idx = r.idx;
    r.pidx = idx;
    if (prev > 0.75 * N && idx < 0.25 * N) {
      if (!r.started) { r.started = true; r.lapT0 = this.time; r.cp = 0; }
      else if (r.cp >= 3 && !r.finished) {
        const lt = this.time - r.lapT0;
        r.lapsDone++;
        if (r.bestLap == null || lt < r.bestLap) {
          r.bestLap = lt;
          if (r === this.human) this.ghostBest = this.ghostCur.slice();
        }
        r.lapT0 = this.time; r.cp = 0;
        if (r === this.human) { this.ghostCur = []; this.ghostAcc = 0; }
        r.ai?.newLap();
        this.event("lap", r, r.lapsDone, lt);
        if (r.lapsDone >= this.laps) { r.finished = true; r.finishTime = this.time; this.event("finish", r); }
      }
    }
    if (r.started && r.cp < 3) {
      const t = Math.floor((r.cp + 1) * N / 4);
      if (idx >= t && idx < t + Math.floor(N / 8)) r.cp++;
    }
    let s = T.along(idx, r.car.x, r.car.y);
    if (!r.started && idx > 0.5 * N) s -= T.length;
    r.prog = r.lapsDone * T.length + s;
    r.wrongWay = Math.cos(wrapPi(r.car.th - T.TH[idx])) < -0.2 && r.car.speed > 3;
  }
  ghost(dt) {
    const h = this.human;
    if (!h || this.mode !== "time" || !h.started) return;
    this.ghostAcc += dt;
    if (this.ghostAcc >= 0.1) { this.ghostAcc -= 0.1; this.ghostCur.push([h.car.x, h.car.y, h.car.z, h.car.th]); }
  }
  ghostPose() {
    const g = this.ghostBest, h = this.human;
    if (!g || !h.started || h.finished) return null;
    const t = (this.time - h.lapT0) / 0.1, i = Math.floor(t), a = g[i], b = g[i + 1];
    if (!a || !b) return null;
    const f = t - i;
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + wrapPi(b[3] - a[3]) * f];
  }
  results() {
    const key = (r) => (r.finished ? [0, r.finishTime] : [1, -r.prog]);
    return this.racers.slice().sort((a, b) => key(a)[0] - key(b)[0] || key(a)[1] - key(b)[1]);
  }
  order() { this.results().forEach((r, i) => (r.place = i + 1)); }
}
