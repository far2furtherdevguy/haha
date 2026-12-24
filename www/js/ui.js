// menus and HUD as plain HTML over the 3D canvas
import { PALETTE, BODY_NAMES } from "./geo.js";
import { PRESETS } from "./track.js";
import { STAT_NAMES, BASE_STATS, MAX_TUNE, cleanTune, carStats } from "./physics.js";
import { LEVELS } from "./ai.js";
import { fmtTime, clamp, saveSettings } from "./util.js";

const root = () => document.getElementById("ui");
function el(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

export class UI {
  constructor(app) { this.app = app; this.name = ""; this.hud = null; this.toastT = 0; }
  screen(name, cls = "") {
    root().textContent = "";
    this.name = name; this.hud = null;
    return el("div", "screen " + cls, null, root());
  }
  button(parent, text, fn, cls = "") {
    const b = el("button", cls, text, parent);
    b.onclick = () => { this.app.sound.unlock(); fn(); };
    return b;
  }
  row(p, label, value, dec, inc) {
    const r = el("div", "row", null, p);
    el("span", "label", label, r);
    this.button(r, "‹", dec, "small");
    el("span", "value", value, r);
    this.button(r, "›", inc, "small");
  }
  cycle(key, n, d) { const s = this.app.settings; s[key] = (s[key] + d + n) % n; saveSettings(s); }
  adjust(key, lo, hi, d) { const s = this.app.settings; s[key] = clamp(s[key] + d, lo, hi); saveSettings(s); }

  main() {
    const p = this.screen("main");
    const h = el("h1", "logo", null, p);
    el("span", "cyan", "NEON ", h); el("span", "magenta", "DRIFT", h);
    const g = el("div", "grid", null, p);
    this.button(g, "QUICK RACE", () => this.setup("race"));
    this.button(g, "TIME TRIAL", () => this.setup("time"));
    this.button(g, "CAREER", () => this.career());
    this.button(g, "MULTIPLAYER", () => this.multiplayer());
    this.button(g, "GARAGE", () => this.garage());
    this.button(g, "SETTINGS", () => this.settingsScreen());
    this.button(p, "EXIT", () => this.app.exit(), "off");
      }
  setup(mode) {
    const s = this.app.settings, p = this.screen("setup"), t = PRESETS[s.track];
    const again = () => this.setup(mode);
    el("h2", "", mode === "race" ? "QUICK RACE" : "TIME TRIAL", p);
    const cyc = (k, n) => [() => { this.cycle(k, n, -1); again(); }, () => { this.cycle(k, n, 1); again(); }];
    const adj = (k, lo, hi) => [() => { this.adjust(k, lo, hi, -1); again(); }, () => { this.adjust(k, lo, hi, 1); again(); }];
    this.row(p, "Track", t.name, ...cyc("track", PRESETS.length));
    this.row(p, "Laps", s.laps, ...adj("laps", 1, 10));
    if (mode === "race") {
      this.row(p, "Difficulty", LEVELS[s.difficulty], ...cyc("difficulty", 4));
      this.row(p, "Opponents", s.opponents, ...adj("opponents", 1, 7));
    } else if (s.best2[t.name]) el("p", "green", "Best lap: " + fmtTime(s.best2[t.name]), p);
    this.button(p, "START", () => this.app.startRace(mode), "on wide");
    this.button(p, "BACK", () => this.main(), "off");
  }
  career() {
    const s = this.app.settings, p = this.screen("career"), rnd = s.careerRound;
    el("h2", "", "CAREER", p);
    if (rnd >= 5) {
      el("p", "green", "CHAMPIONSHIP COMPLETE", p);
      el("p", "", "Total points: " + s.careerPoints, p);
    } else {
      el("p", "", `Round ${rnd + 1} / 5 · ${PRESETS[rnd].name} · ${s.careerPoints} points`, p);
      this.row(p, "Difficulty", LEVELS[s.difficulty], () => { this.cycle("difficulty", 4, -1); this.career(); },
        () => { this.cycle("difficulty", 4, 1); this.career(); });
      this.button(p, "START ROUND", () => this.app.startRace("career"), "on wide");
    }
    this.button(p, rnd >= 5 ? "NEW SEASON" : "RESET SEASON", () => {
      s.careerRound = s.careerPoints = 0; saveSettings(s); this.career();
    });
    this.button(p, "BACK", () => this.main(), "off");
  }
  garage() {
    const s = this.app.settings, scroll = document.querySelector(".screen.garage")?.scrollTop || 0;
    const p = this.screen("garage", "clear garage");
    el("h2", "", "GARAGE", p);
    const change = (k, v) => { s[k] = v; saveSettings(s); this.app.showPreview(); this.garage(); };
    const n = BODY_NAMES.length;
    this.row(p, "Car", BODY_NAMES[s.car], () => change("car", (s.car + n - 1) % n), () => change("car", (s.car + 1) % n));
    const tune = cleanTune(s.tunes[s.car]), stats = carStats(s.car, tune), free = -tune.reduce((x, y) => x + y, 0);
    el("p", "hint", free ? `${free} point${free > 1 ? "s" : ""} free: add to any stat` : "To raise a stat, first lower another", p);
    const set = (i, d) => {
      const t = tune.slice(); t[i] += d;
      if (Math.abs(t[i]) > MAX_TUNE || t.reduce((x, y) => x + y, 0) > 0) return;
      s.tunes = { ...s.tunes, [s.car]: t }; saveSettings(s); this.garage();
    };
    STAT_NAMES.forEach((label, i) => {
      const r = el("div", "row stat", null, p);
      el("span", "label", label, r);
      this.button(r, "−", () => set(i, -1), "small");
      const bar = el("span", "bar", null, r), base = BASE_STATS[s.car][i];
      for (let k = 1; k <= 10; k++) el("i", (k <= stats[i] ? "full" : "") + (k === base ? " base" : ""), null, bar);
      el("span", "num", String(stats[i]), r);
      this.button(r, "+", () => set(i, 1), "small");
    });
    el("p", "hint", `White line = default tune. Max ${MAX_TUNE} up or down per stat.`, p);
    const sw = el("div", "swatches", null, p);
    PALETTE.forEach((c, i) => {
      const b = this.button(sw, "", () => change("color", i), "swatch" + (i === s.color ? " sel" : ""));
      b.style.background = `rgb(${c.map((v) => Math.round(v * 255))})`;
    });
    const foot = el("div", "foot", null, p);
    this.button(foot, "RESET TUNE", () => { s.tunes = { ...s.tunes, [s.car]: [0, 0, 0, 0] }; saveSettings(s); this.garage(); });
    this.button(foot, "BACK", () => this.main(), "off");
    p.scrollTop = scroll;
  }
  settingsScreen() {
    const s = this.app.settings, p = this.screen("settings"), again = () => this.settingsScreen();
    el("h2", "", "SETTINGS", p);
    const q = (d) => () => { this.cycle("quality", 3, d); this.app.view.resize(s.quality); again(); };
    this.row(p, "Graphics", ["Low", "Medium", "High"][s.quality], q(-1), q(1));
    const vol = (d) => () => { s.volume = clamp(Math.round((s.volume + d) * 10) / 10, 0, 1); this.app.sound.volume = s.volume; saveSettings(s); again(); };
    this.row(p, "Volume", Math.round(s.volume * 100) + "%", vol(-0.1), vol(0.1));
    const ctl = () => { s.controls = s.controls === "drag" ? "buttons" : "drag"; saveSettings(s); again(); };
    this.row(p, "Controls", s.controls === "drag" ? "Drag" : "Buttons", ctl, ctl);
    for (const [label, k] of [...(s.controls === "drag" ? [["Auto gas", "autoGas"]] : []), ["Traction control", "tc"], ["ABS brakes", "abs"], ["Steering help", "steerAssist"], ["Catch-up (rubber band)", "catchUp"]]) {
      const flip = () => { s[k] = !s[k]; saveSettings(s); again(); };
      this.row(p, label, s[k] ? "ON" : "OFF", flip, flip);
    }
    this.button(p, "BACK", () => this.main(), "off");
  }
  // ---- multiplayer screens ----
  multiplayer() {
    const p = this.screen("mp");
    el("h2", "", "MULTIPLAYER", p);
    el("p", "hint", "Same Wi-Fi, or friends join the host's hotspot. Up to 6 players.", p);
    const name = el("input", "", null, p);
    name.id = "name"; name.maxLength = 12; name.placeholder = "Your name"; name.value = this.app.settings.name;
    name.oninput = () => { this.app.settings.name = name.value.trim() || "Driver"; saveSettings(this.app.settings); };
    this.button(p, "HOST A RACE", () => this.app.mpHost(), "on wide");
    this.button(p, "JOIN A RACE", () => this.app.mpSearch(), "wide");
    this.button(p, "BACK", () => this.main(), "off");
  }
  join() {
    const s = this.app.session, typed = document.getElementById("ip")?.value || "";
    const focused = document.activeElement?.id === "ip";
    const p = this.screen("join");
    el("h2", "", "JOIN", p);
    el("p", "hint", s.status || "Searching for hosts...", p);
    for (const [ip, h] of s.hosts)
      this.button(p, `${h.name}  (${h.n}/6)${h.racing ? "  racing" : ""}`, () => this.app.mpJoin(ip), "on wide");
    el("p", "hint", "Not listed? Type the address shown on the host's phone:", p);
    const input = el("input", "", null, p);
    input.id = "ip"; input.inputMode = "decimal"; input.placeholder = "192.168.43.1"; input.value = typed;
    if (focused) input.focus();
    this.button(p, "CONNECT", () => { if (/^(\d{1,3}\.){3}\d{1,3}$/.test(input.value.trim())) this.app.mpJoin(input.value.trim()); });
    this.button(p, "BACK", () => this.app.mpLeave(), "off");
  }
  lobby() {
    const s = this.app.session, p = this.screen("lobby"), host = s.role === "host";
    el("h2", "", host ? "HOST LOBBY" : "LOBBY", p);
    if (host) el("p", "hint", s.ips.length ? "Your address: " + s.ips.join("  or  ") : "Turn on Wi-Fi or your hotspot, then host again.", p);
    else if (s.status) el("p", "hint", s.status, p);
    for (const q of s.players)
      el("p", q.ready ? "green" : "", `${q.name}${q.id === s.myId ? " (you)" : ""} · ${BODY_NAMES[q.car]} · ${q.id === 0 ? "HOST" : q.ready ? "READY" : "not ready"}`, p);
    if (host) {
      const n = PRESETS.length;
      this.row(p, "Track", PRESETS[s.opts.track].name, () => s.setOpts({ track: (s.opts.track + n - 1) % n }), () => s.setOpts({ track: (s.opts.track + 1) % n }));
      this.row(p, "Laps", s.opts.laps, () => s.setOpts({ laps: Math.max(1, s.opts.laps - 1) }), () => s.setOpts({ laps: Math.min(10, s.opts.laps + 1) }));
      const rb = () => s.setOpts({ catchUp: !s.opts.catchUp });
      this.row(p, "Catch-up", s.opts.catchUp ? "ON" : "OFF", rb, rb);
      this.button(p, s.canStart() ? "START RACE" : "Waiting for players...", () => s.start(), s.canStart() ? "on wide" : "off wide");
    } else if (s.players.length) {
      el("p", "", `${PRESETS[s.opts.track].name} · ${s.opts.laps} laps`, p);
      const ready = s.players.find((q) => q.id === s.myId)?.ready;
      this.button(p, ready ? "NOT READY" : "READY", () => s.setReady(!ready), ready ? "wide" : "on wide");
    }
    this.button(p, "LEAVE", () => this.app.mpLeave(), "off");
  }
  message(text) {
    const p = this.screen("message");
    el("p", "", text, p);
    this.button(p, "OK", () => this.main(), "on");
  }
  loading() { el("h2", "", "Loading race...", this.screen("loading", "solid")); }
  error(msg) {
    const p = this.screen("error", "solid");
    el("h2", "red", "Something went wrong", p);
    el("pre", "", msg, p);
    this.button(p, "RELOAD", () => location.reload(), "on");
  }
  results(rows, note, buttons) {
    const p = this.screen("results");
    el("h2", "", "RESULTS", p);
    const t = el("table", "", null, p);
    for (const [place, name, time, me] of rows) {
      const tr = el("tr", me ? "green" : "", null, t);
      for (const v of [place, name, time]) el("td", "", v, tr);
    }
    if (note) el("p", "", note, p);
    buttons.forEach(([label, fn], i) => this.button(p, label, fn, i ? "" : "on wide"));
  }
  pause() {
    const p = el("div", "screen pause", null, root());
    el("h2", "", "PAUSED", p);
    this.button(p, "RESUME", () => this.app.resume(), "on wide");
    if (this.app.race.mode !== "mp") this.button(p, "RESTART", () => this.app.startRace(this.app.lastMode), "wide");
    this.button(p, "QUIT TO MENU", () => this.app.toMenu(), "off wide");
    this.pausePanel = p;
  }
  closePause() { this.pausePanel?.remove(); this.pausePanel = null; }

  buildHud(race) {
    root().textContent = "";
    this.name = "hud";
    const h = (this.hud = { last: {} });
    for (const k of ["lap", "pos", "time", "best", "speed", "gear", "tyre", "center", "toast", "wrong", "hint"])
      h[k] = el("div", "hud " + k, "", root());
    h.rpm = el("i", "", null, el("div", "hud rpm", null, root()));
    h.nitro = el("i", "", null, el("div", "hud nitro", null, root()));
    const btns = el("div", "hud buttons", null, root());
    this.button(btns, "II", () => this.app.pause());
    this.button(btns, "CAM", () => this.app.cycleCamera());
    this.button(btns, "RESET", () => this.app.respawn());
    h.map = el("canvas", "hud map", null, root());
    h.map.width = h.map.height = 200;
    h.ring = el("div", "ring", null, root());
    h.knob = el("div", "knob", null, root());
    const drag = this.app.settings.controls === "drag";
    if (!drag) {
      const pads = el("div", "pads", null, root());
      for (const [key, label] of [["left", "◀"], ["right", "▶"], ["drift", "DRIFT"], ["boost", "NITRO"], ["brake", "BRAKE"], ["gas", "GAS"]])
        el("div", "pad " + key, label, pads).dataset.pad = key;
    } else el("div", "pad boost", "NITRO", root()).dataset.pad = "boost";
    if (drag) h.hint.textContent = this.app.settings.autoGas ? "Touch & drag: left/right = steer, down = brake"
      : "Touch & drag: up = gas, down = brake, left/right = steer";
    this.toastT = 0;
  }
  put(k, v) {
    const h = this.hud;
    if (h && h.last[k] !== v) h[k].textContent = h.last[k] = v;
  }
  toast(text, secs = 2.5) { this.put("toast", text); this.toastT = secs; }
  updateHud(race, rpm, stick, dt) {
    const h = this.hud, me = race.human, c = me.car, T = race.track;
    if (!h) return;
    this.put("speed", `${Math.floor(c.speed * 3.6)} km/h`);
    this.put("gear", c.reversing ? "R" : String(c.gear));
    this.put("lap", `LAP ${Math.min(me.lapsDone + 1, race.laps)}/${race.laps}`);
    this.put("pos", race.mode === "time" ? "" : `P${me.place}/${race.racers.length}`);
    this.put("time", fmtTime(me.started && race.state === "racing" ? race.time - me.lapT0 : 0));
    this.put("best", me.bestLap ? "Best " + fmtTime(me.bestLap) : "");
    this.put("tyre", `Tyres ${Math.floor(100 - c.wear * 100)}%  ${Math.floor(c.temp)} C` +
      (c.damage > 0.05 ? `  Damage ${Math.floor(c.damage * 100)}%` : ""));
    this.put("wrong", me.wrongWay && race.state === "racing" ? "WRONG WAY" : "");
    h.rpm.style.width = clamp(rpm, 0, 1) * 100 + "%";
    h.nitro.style.width = c.nitro * 100 + "%";
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) this.put("toast", "");

    const g = h.map.getContext("2d"), span = Math.max(T.maxx - T.minx, T.maxy - T.miny), sc = 180 / span;
    const px = (x) => 100 + (x - (T.minx + T.maxx) / 2) * sc, py = (y) => 100 - (y - (T.miny + T.maxy) / 2) * sc;
    g.clearRect(0, 0, 200, 200);
    g.strokeStyle = "rgba(180,200,255,.9)"; g.lineWidth = 4; g.beginPath();
    for (let i = 0; i < T.N; i += 8) g.lineTo(px(T.X[i]), py(T.Y[i]));
    g.closePath(); g.stroke();
    for (const f of T.features) {
      g.fillStyle = { ramp: "#fc3", barrier: "#f44", pad: "#3ff" }[f.type];
      g.fillRect(px(T.X[f.i]) - 2, py(T.Y[f.i]) - 2, 4, 4);
    }
    for (const r of race.racers) {
      g.fillStyle = r === me ? "#fff" : `rgb(${PALETTE[r.color].map((v) => Math.round(v * 255))})`;
      const d = r === me ? 6 : 4;
      g.fillRect(px(r.car.x) - d, py(r.car.y) - d, d * 2, d * 2);
    }
    for (const [e, x, y] of [[h.ring, stick.ox, stick.oy], [h.knob, stick.kx, stick.ky]]) {
      e.style.display = stick.active ? "block" : "none";
      e.style.left = x + "px"; e.style.top = y + "px";
    }
  }
}
