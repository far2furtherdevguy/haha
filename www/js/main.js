import { View, CarVisual, Smoke, Skids } from "./render.js";
import { UI } from "./ui.js";
import { Sound } from "./sound.js";
import { Race, Racer } from "./race.js";
import { NAMES } from "./ai.js";
import { Spec, cleanTune } from "./physics.js";
import { makeTrack, PRESETS } from "./track.js";
import { buildStatic } from "./scenery.js";
import { PALETTE, BODY_NAMES, Mesh, EMIT } from "./geo.js";
import { Session, transport } from "./net.js";
import { clamp, wrapPi, fmtTime, loadSettings, saveSettings } from "./util.js";
import * as THREE from "three";

const POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

class App {
  constructor() {
    this.settings = loadSettings();
    this.canvas = document.getElementById("game");
    this.view = new View(this.canvas);
    this.sound = new Sound(this.settings.volume);
    this.ui = new UI(this);
    this.state = "menu";
    this.keys = {};
    this.stick = { active: false, id: null, ox: 0, oy: 0, kx: 0, ky: 0 };
    this.menuT = 0;
    this.steerHeld = 0;
    this.menuRoot = new THREE.Group();
    this.menuRoot.add(this.view.mesh(this.menuGround()));
    this.view.scene.add(this.menuRoot);
    this.showPreview();
    this.view.setTheme("dusk");
    this.view.resize(this.settings.quality);
    this.bindInput();
    this.ui.main();
    this.last = performance.now();
    requestAnimationFrame((t) => this.frame(t));
  }
  menuGround() {
    const mb = new Mesh(), up = [0, 0, 1], R = 900, E = 84, w = 0.06;
    mb.quad([-R, -R, -0.02], [R, -R, -0.02], [R, R, -0.02], [-R, R, -0.02], [0.06, 0.07, 0.12], up);
    for (let i = -14; i <= 14; i++) {
      const c = i % 2 === 0 ? [0.1, 0.9, 1] : [1, 0.25, 0.7], a = i * 6;
      mb.quad([a - w, -E, 0], [a + w, -E, 0], [a + w, E, 0], [a - w, E, 0], c, up, EMIT);
      mb.quad([-E, a - w, 0.001], [-E, a + w, 0.001], [E, a + w, 0.001], [E, a - w, 0.001], c, up, EMIT);
    }
    return mb;
  }
  showPreview() {
    this.preview?.destroy();
    this.preview = new CarVisual(this.view, this.menuRoot, this.settings.car, this.settings.color);
    this.preview.shade(0);
  }
  bindInput() {
    addEventListener("resize", () => this.view.resize(this.settings.quality));
    addEventListener("keydown", (e) => {
      this.keys[e.code] = true;
      if (e.code === "Escape") this.back();
      if (e.code === "KeyP") this.pause();
      if (e.code === "KeyC") this.cycleCamera();
      if (e.code === "KeyR") this.respawn();
    });
    addEventListener("keyup", (e) => (this.keys[e.code] = false));
    // on-screen buttons: each finger holds whichever button it is over, so thumbs can slide
    this.touches = new Map();
    const padAt = (e) => document.elementFromPoint(e.clientX, e.clientY)?.dataset?.pad;
    const paint = () => {
      const held = new Set(this.touches.values());
      for (const b of document.querySelectorAll("[data-pad]")) b.classList.toggle("down", held.has(b.dataset.pad));
    };
    addEventListener("pointerdown", (e) => { if (padAt(e)) { this.touches.set(e.pointerId, padAt(e)); paint(); } });
    addEventListener("pointermove", (e) => { if (this.touches.has(e.pointerId)) { this.touches.set(e.pointerId, padAt(e)); paint(); } });
    for (const ev of ["pointerup", "pointercancel"]) addEventListener(ev, (e) => { this.touches.delete(e.pointerId); paint(); });
    addEventListener("contextmenu", (e) => e.preventDefault());

    const s = this.stick;
    addEventListener("pointerdown", (e) => {
      this.sound.unlock();
      if (this.settings.controls !== "drag" || this.state !== "race" || this.paused || s.active || e.target.closest("button") || e.target.dataset.pad) return;
      Object.assign(s, { active: true, id: e.pointerId, ox: e.clientX, oy: e.clientY, kx: e.clientX, ky: e.clientY });
    });
    addEventListener("pointermove", (e) => {
      if (!s.active || e.pointerId !== s.id) return;
      const R = this.stickRadius(), dx = e.clientX - s.ox, dy = e.clientY - s.oy, d = Math.hypot(dx, dy), k = d > R ? R / d : 1;
      s.kx = s.ox + dx * k; s.ky = s.oy + dy * k;
    });
    for (const ev of ["pointerup", "pointercancel"])
      addEventListener(ev, (e) => { if (e.pointerId === s.id) s.active = false; });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { this.pause(); this.sound.ctx?.suspend(); } else this.sound.ctx?.resume();
    });
    window.Capacitor?.Plugins?.App?.addListener("backButton", () => this.back());
  }
  stickRadius() { return 0.15 * Math.min(innerWidth, innerHeight); }
  readInput(dt) {
    const k = this.keys, s = this.stick, auto = this.settings.autoGas;
    let steer = (k.ArrowLeft || k.KeyA ? 1 : 0) - (k.ArrowRight || k.KeyD ? 1 : 0);
    let thr = k.ArrowUp || k.KeyW ? 1 : 0, brk = k.ArrowDown || k.KeyS ? 1 : 0, hb = k.Space ? 1 : 0;
    if (s.active) {
      const R = this.stickRadius(), dx = (s.kx - s.ox) / R, up = (s.oy - s.ky) / R;
      const sx = Math.abs(dx) < 0.06 ? 0 : Math.sign(dx) * (Math.abs(dx) - 0.06) / 0.94;
      steer = -Math.sign(sx) * Math.abs(sx) ** 1.25;
      const b = clamp((-up - 0.23) / 0.67, 0, 1);
      if (auto) {
        brk = Math.max(brk, b); thr = Math.max(thr, 1 - b);
        if (up < -0.93 && Math.abs(steer) > 0.35) hb = 1;
      } else {
        brk = Math.max(brk, b); thr = Math.max(thr, clamp((up - 0.23) / 0.67, 0, 1));
      }
    }
    if (this.settings.controls !== "drag") {
      const held = new Set(this.touches.values());
      const want = (held.has("left") ? 1 : 0) - (held.has("right") ? 1 : 0);
      // ease in while held so a tap is a small correction; centre quickly on release
      const rate = want === 0 || want * this.steerHeld < 0 ? 9 : 3.2;
      this.steerHeld += clamp(want - this.steerHeld, -rate * dt, rate * dt);
      steer = steer || this.steerHeld;
      if (held.has("gas")) thr = 1;
      if (held.has("brake")) brk = 1;
      if (held.has("drift")) hb = 1;
    }
    const boost = k.ShiftLeft || k.ShiftRight || k.KeyN || [...this.touches.values()].includes("boost") ? 1 : 0;
    return [clamp(steer, -1, 1), thr, brk, hb, boost];
  }
  back() {
    if (this.state === "race") this.paused ? this.resume() : this.pause();
    else if (this.state === "results") this.session ? this.mpLobby() : this.toMenu();
    else if (this.state === "menu" && this.session) this.mpLeave();
    else if (this.state === "menu" && this.ui.name !== "main") this.ui.main();
    else if (this.state === "menu") this.exit();
  }
  exit() { saveSettings(this.settings); window.Capacitor?.Plugins?.App?.exitApp(); }

  // ---- multiplayer ----
  openSession() {
    const net = transport();
    if (!net) { this.ui.message("Multiplayer only works in the Android app."); return null; }
    this.session?.close();
    return (this.session = new Session(net, {
      onLobby: () => {
        if (this.state !== "menu") return;
        if (this.session.role === "search" || (this.session.role === "client" && !this.session.players.length)) this.ui.join();
        else this.ui.lobby();
      },
      onStart: (msg) => {
        this.state = "loading";
        this.ui.loading();
        try { this.beginRace("mp", msg); } catch (e) { this.fail(e); }
      },
      onState: (id, st) => this.race?.snapshot(id, st),
      onFinish: (id, time) => {
        const r = this.race?.racers.find((q) => q.id === id);
        if (!r || !Number.isFinite(time)) return;
        r.finished = true; r.finishTime = time;
        this.firstFinish ??= performance.now();
      },
      onLeft: (id) => {
        const i = this.race?.racers.findIndex((q) => q.id === id) ?? -1;
        if (i < 0) return;
        this.race.racers.splice(i, 1);
        this.visuals.get(id)?.destroy();
        this.visuals.delete(id);
      },
      onEnd: (rows) => this.mpResults(rows),
      onLost: (why) => { this.toMenu(); this.ui.message(why); },
    }));
  }
  async mpHost() {
    const s = this.settings, session = this.openSession();
    try { await session?.host(s, { track: s.track, laps: s.laps }); } catch (e) { this.toMenu(); this.ui.message(String(e.message || e)); }
  }
  async mpSearch() {
    const session = this.openSession();
    if (!session) return;
    try { await session.search(); } catch (e) { session.status = String(e.message || e); }
    if (this.session === session) this.ui.join();
  }
  mpJoin(ip) { this.session.join(ip, this.settings); }
  mpLeave() { this.toMenu(); this.ui.multiplayer(); }
  mpTick(dt) {
    const race = this.race, me = race.human, s = this.session;
    if ((this.sendT += dt) >= 0.05) {
      this.sendT = 0;
      const c = me.car;
      s.state([c.x, c.y, c.z, c.th, c.u, c.v, c.steer, me.prog, me.lapsDone].map((v) => Math.round(v * 1000) / 1000));
    }
    if (me.finished && !this.sentFinish) { this.sentFinish = true; s.finish(me.finishTime); }
    // host closes the race when everyone is in, or 25 s after the winner
    if (s.role === "host" && s.racing && (race.racers.every((r) => r.finished) ||
        (this.firstFinish && performance.now() - this.firstFinish > 25000)))
      s.end(race.results().map((r) => [r.id, r.name, r.finished ? r.finishTime : null]));
  }
  mpResults(rows) {
    if (!this.race) return;
    this.sound.stopEngine();
    this.state = "results";
    const lead = rows[0]?.[2];
    this.ui.results(rows.map(([id, name, t], i) => [i + 1 + ".", name,
      t == null ? "DNF" : i === 0 ? fmtTime(t) : "+" + (t - lead).toFixed(2), id === this.session.myId]), "",
      [["BACK TO LOBBY", () => this.mpLobby()], ["LEAVE", () => this.mpLeave()]]);
  }
  mpLobby() {
    this.cleanup();
    this.menuRoot.visible = true;
    this.view.headlights(0);
    this.view.setTheme("dusk");
    this.state = "menu";
    this.ui.lobby();
  }

  startRace(mode) {
    this.lastMode = mode;
    this.state = "loading";
    this.sound.stopEngine();
    this.ui.loading();
    setTimeout(() => {
      try { this.beginRace(mode); } catch (e) { this.fail(e); }
    }, 50);
  }
  beginRace(mode, mp) {
    const s = this.settings;
    this.cleanup();
    this.career = mode === "career";
    const preset = mp ? mp.track : this.career ? s.careerRound % 5 : s.track;
    this.presetName = PRESETS[preset].name;
    const track = makeTrack(preset, mp?.seed);
    const race = (this.race = new Race(track, mp ? mp.laps : this.career ? 3 : s.laps, mp ? "mp" : mode === "time" ? "time" : "race"));
    race.assists = [s.tc, s.abs, s.steerAssist];
    race.catchUp = mp ? mp.catchUp !== false : s.catchUp;
    const myTune = cleanTune(s.tunes[s.car]);
    const player = (id, car, color) => Object.assign(new Racer(id, s.name, "human", car, color), { tune: myTune });
    if (mp) {
      for (const p of mp.players)
        race.add(Object.assign(new Racer(p.id, p.name, p.id === this.session.myId ? "human" : "remote", p.car, p.color),
          { tune: cleanTune(p.tune) }), p.slot);
      Object.assign(this, { sendT: 0, firstFinish: null, sentFinish: false });
    } else if (race.mode === "time") race.add(player(0, s.car, s.color), 0);
    else {
      const n = this.career ? 5 : s.opponents;
      const lo = Math.max(1, Math.floor(n / 2)), mine = lo + Math.floor(Math.random() * (n - lo + 1));
      race.add(player(0, s.car, s.color), mine);
      const names = NAMES.slice().sort(() => Math.random() - 0.5);
      const colors = PALETTE.map((_, i) => i).filter((i) => i !== s.color).sort(() => Math.random() - 0.5);
      for (let i = 0, slot = 0; i < n; i++, slot++) {
        if (slot === mine) slot++;
        race.addAI(i + 1, names[i], Math.floor(Math.random() * BODY_NAMES.length), colors[i], s.difficulty,
          Math.floor(Math.random() * 1e6), slot);
      }
    }
    this.world = new THREE.Group();
    for (const mb of buildStatic(track, track.theme, s.quality).meshes) if (mb.T.length) this.world.add(this.view.mesh(mb));
    this.skids = new Skids(this.view, this.world, [200, 400, 600][s.quality]);
    this.view.scene.add(this.world);
    this.view.setTheme(track.theme);
    this.menuRoot.visible = false;
    this.visuals = new Map(race.racers.map((r) => {
      const v = new CarVisual(this.view, this.world, r.body, r.color);
      v.update(r.car, 0, r.car.z);
      return [r.id, v];
    }));
    this.ghost = null;
    if (race.mode === "time") {
      this.ghost = new CarVisual(this.view, this.world, 1, 10, this.view.ghostMat);
      this.ghost.root.visible = false;
    }
    this.smoke = new Smoke(this.world, s.quality === 0 ? 24 : 36);
    Object.assign(this, { paused: false, camH: null, shake: 0, state: "race" });
    this.stick.active = false;
    this.steerHeld = 0;
    this.touches.clear();
    this.ui.buildHud(race);
    this.view.headlights(0);
    this.sound.startEngine();
  }
  cleanup() {
    this.sound.stopEngine();
    this.smoke?.dispose();
    if (this.world) this.view.dispose(this.world);
    this.world = this.race = this.smoke = this.ghost = this.skids = null;
  }
  toMenu() {
    this.session?.close();
    this.session = null;
    this.cleanup();
    this.menuRoot.visible = true;
    this.view.headlights(0);
    this.view.setTheme("dusk");
    this.state = "menu";
    this.ui.main();
  }
  pause() {
    if (this.state !== "race" || this.paused) return;
    this.paused = true; this.stick.active = false; this.touches.clear();
    this.sound.stopEngine();
    this.ui.pause();
  }
  resume() {
    if (this.state !== "race") return;
    this.paused = false;
    this.sound.startEngine();
    this.ui.closePause();
  }
  respawn() { if (this.state === "race" && !this.paused) this.race.respawn(this.race.human); }
  cycleCamera() { this.settings.camera = (this.settings.camera + 1) % 3; saveSettings(this.settings); }

  frame(now) {
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    try {
      if (this.state === "race") this.updateRace(Math.max(dt, 0));
      else if (this.state === "menu") this.updateMenu(dt);
      this.view.render();
    } catch (e) { this.fail(e); return; }
    requestAnimationFrame((t) => this.frame(t));
  }
  fail(e) {
    console.error(e);
    this.state = "error";
    this.sound.stopEngine();
    this.ui.error(String(e?.stack || e));
  }
  updateMenu(dt) {
    this.menuT += dt;
    this.preview.root.rotation.z = this.menuT * 0.5;
    const cam = this.view.camera, a = 0.35 * Math.sin(this.menuT * 0.2), d = cam.aspect > 1 ? 9 : 11.5;
    cam.position.set(Math.sin(a) * d, -Math.cos(a) * d, 2.4);
    this.view.setMinFov(55);
    // keep the car clear of the menu buttons (the garage panel sits on the right in landscape)
    const garage = this.ui.name === "garage", side = garage && cam.aspect > 1 ? 3.6 : 0;
    cam.lookAt(Math.cos(a) * side, Math.sin(a) * side, garage ? (cam.aspect > 1 ? 0.2 : -1.6) : 3.8);
  }
  updateRace(dt) {
    const race = this.race, me = race.human, T = race.track;
    if (!this.paused || race.mode === "mp") {
      race.input = this.paused ? [0, 0, 0, 0, 0] : this.readInput(dt);
      race.update(dt);
      if (race.mode === "mp") this.mpTick(dt);
    }
    for (const r of race.racers) {
      const c = r.car, slope = c.air ? clamp(c.vz / Math.max(c.u, 12), -0.35, 0.35) : T.slope(r.idx) * Math.cos(wrapPi(c.th - T.TH[r.idx]));
      this.visuals.get(r.id).update(c, slope, T.heightAt(r.idx, c.x, c.y));
    }
    if (T.theme === "night") this.view.headlights(1, me.car);
    if (this.ghost) {
      const g = race.ghostPose();
      this.ghost.root.visible = !!g;
      if (g) this.ghost.pose(...g);
      this.ghost.shadow.visible = false;
    }
    if (!this.paused) this.effects(race, dt);
    this.updateCamera(me.car, dt);
    const c = me.car, rpm = clamp((c.rpm - Spec.idle) / (Spec.redline - Spec.idle), 0, 1.05);
    if (race.state === "countdown") this.ui.put("center", race.countdown > 1 ? String(Math.ceil(race.countdown) - 1) : "");
    else this.ui.put("center", race.time < 1 ? "GO!" : "");
    if (race.time > 7) this.ui.put("hint", "");
    this.ui.updateHud(race, rpm, this.stick, dt);
    if (!this.paused) this.sound.update(rpm, race.input[1], (c.speed > 5 ? Math.max(Math.abs(c.slipF), Math.abs(c.slipR)) : 0) + 0.2 * c.wheelspin);
    for (const ev of race.popEvents()) this.onEvent(ev);
  }
  onEvent([e, who, a, b]) {
    const race = this.race, me = race?.human;
    if (e === "beep" || e === "go") this.sound.play(e);
    else if (e === "lap" && who === me) {
      if (a < race.laps) this.ui.toast(`Lap ${a}  ${fmtTime(b)}${me.bestLap === b ? "  BEST!" : ""}`);
      this.sound.play("chime");
      const best = this.settings.best2;
      if (race.mode === "time" && !(best[this.presetName] < b)) { best[this.presetName] = b; saveSettings(this.settings); }
    } else if (e === "finish" && who === me) this.ui.toast("FINISHED  P" + me.place, 4);
    else if ((e === "hit" || e === "wall") && who === me) {
      this.sound.play("crash", clamp(a / 10, 0.2, 1));
      this.shake = Math.max(this.shake, clamp(a / 14, 0.1, 0.8));
      navigator.vibrate?.(40);
    } else if (e === "jump" && who === me) this.ui.toast("AIR TIME", 1.2);
    else if (e === "land" && who === me) { this.sound.play("crash", 0.25); this.shake = Math.max(this.shake, clamp(a / 20, 0.15, 0.6)); }
    else if (e === "pad" && who === me) { this.ui.toast("BOOST", 0.9); this.sound.play("go"); }
    else if (e === "results") this.showResults();
  }
  effects(race, dt) {
    const cam = this.view.camera.position;
    for (const r of race.racers) {
      const c = r.car;
      if (Math.abs(c.x - cam.x) > 90 || Math.abs(c.y - cam.y) > 90) continue;
      const slip = Math.max(Math.abs(c.slipR), Math.abs(c.slipF));
      this.skids.track(r.id, c, !c.air && c.speed > 8 && (slip > 0.11 || c.locked > 0.4 || c.wheelspin > 0.35));
      if (c.speed > 6 && (c.wheelspin > 0.25 || slip > 0.2 || c.locked > 0.5) && Math.random() < 0.55) {
        const ct = Math.cos(c.th), st = Math.sin(c.th), side = Math.random() < 0.5 ? -0.8 : 0.8, [vx, vy] = c.velWorld();
        this.smoke.emit(c.x - ct * 1.35 - st * side, c.y - st * 1.35 + ct * side, c.z + 0.2, vx, vy);
      }
    }
    this.smoke.update(dt);
  }
  updateCamera(c, dt) {
    const cam = this.view.camera, mode = this.settings.camera, [vx, vy] = c.velWorld(), sp = Math.hypot(vx, vy);
    let target = c.th;
    if (sp > 8 && mode !== 2) target = c.th + clamp(wrapPi(Math.atan2(vy, vx) - c.th), -0.5, 0.5) * 0.6;
    this.camH ??= target;
    this.camH += wrapPi(target - this.camH) * clamp(dt * 6, 0, 1);
    const fx = Math.cos(this.camH), fy = Math.sin(this.camH);
    if (mode === 2) {
      const hx = Math.cos(c.th), hy = Math.sin(c.th);
      cam.position.set(c.x + hx * 0.5, c.y + hy * 0.5, c.z + 1.25);
      cam.lookAt(c.x + hx * 30, c.y + hy * 30, c.z + 0.9);
    } else {
      const dist = (mode === 0 ? 6.4 : 9.5) + sp * 0.03, hgt = (mode === 0 ? 2.4 : 3.6) + sp * 0.006;
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const jit = () => (Math.random() * 2 - 1) * this.shake * 0.25;
      cam.position.set(c.x - fx * dist + jit(), c.y - fy * dist, c.z + hgt + jit());
      cam.lookAt(c.x + fx * 6, c.y + fy * 6, c.z + 1);
    }
    this.view.setMinFov(clamp(60 + sp * 0.22, 60, 82));
  }
  showResults() {
    const race = this.race, s = this.settings, me = race.human, res = race.results(), lead = res[0].finishTime;
    this.sound.stopEngine();
    this.state = "results";
    const rows = res.map((r, i) => [i + 1 + ".", r.name,
      !r.finished ? "DNF" : i === 0 ? fmtTime(r.finishTime) : "+" + (r.finishTime - lead).toFixed(2), r === me]);
    let note = "";
    const buttons = [];
    if (race.mode === "time") {
      note = "Best lap: " + fmtTime(me.bestLap);
      buttons.push(["AGAIN", () => this.startRace("time")]);
    } else if (this.career) {
      const pts = POINTS[res.indexOf(me)] ?? 0;
      s.careerPoints += pts; s.careerRound++; saveSettings(s);
      note = `+${pts} points (total ${s.careerPoints})`;
      buttons.push(["CONTINUE", () => { this.toMenu(); this.ui.career(); }]);
    } else buttons.push(["RACE AGAIN", () => this.startRace("race")]);
    buttons.push(["MENU", () => this.toMenu()]);
    this.ui.results(rows, note, buttons);
  }
}

window.neon = new App();
