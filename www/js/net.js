// lobby and race messages. The host owns the lobby; every phone simulates its own car.
import { cleanTune } from "./physics.js";
export const PROTO = 2;

// Capacitor native plugin in the app; tests can supply window.LanTransport instead
export function transport() {
  if (window.LanTransport) return window.LanTransport;
  const p = window.Capacitor?.Plugins?.Lan;
  if (!p) return null;
  return {
    host: () => p.host(), discover: () => p.discover(), connect: (ip) => p.connect({ ip }),
    announce: (data) => p.announce({ data }), send: (id, data) => p.send({ id, data }),
    kick: (id) => p.kick({ id }), stop: () => p.stop(), on: (fn) => p.addListener("lan", fn),
  };
}

const clean = (v, n) => (Number.isInteger(v) && v >= 0 && v < n ? v : 0);

export class Session {
  // app: { onLobby(), onStart(msg), onState(id, st), onFinish(id, time), onLeft(id), onEnd(rows), onLost(reason) }
  constructor(net, app) {
    Object.assign(this, { net, app, role: null, myId: 0, players: [], opts: { track: 0, laps: 3, catchUp: true }, racing: false,
      ips: [], hosts: new Map(), status: "" });
    if (!net.wired) { net.wired = true; net.on((e) => net.session?.handle(e)); }
    net.session = this;
  }
  me(profile) { return { name: String(profile.name).slice(0, 12), car: clean(profile.car, 7), color: clean(profile.color, 12),
      tune: cleanTune(profile.tune || profile.tunes?.[clean(profile.car, 7)]) }; }

  async host(profile, opts) {
    this.role = "host"; this.opts = opts;
    this.players = [{ id: 0, ...this.me(profile), ready: true }];
    const r = await this.net.host();
    this.ips = r?.ips || [];
    this.pushLobby();
  }
  async search() {
    this.role = "search"; this.hosts.clear();
    await this.net.discover();
  }
  async join(ip, profile) {
    this.role = "client"; this.profile = this.me(profile); this.status = "Connecting to " + ip + "...";
    this.app.onLobby();
    await this.net.connect(ip);
  }
  close() {
    this.role = null;
    if (this.net.session === this) this.net.session = null;
    this.net.stop();
  }

  send(id, msg) { this.net.send(id, JSON.stringify(msg)); }
  broadcast(msg, skip) { for (const p of this.players) if (p.id && p.id !== skip) this.send(p.id, msg); }
  pushLobby() {
    this.broadcast({ t: "lobby", players: this.players, opts: this.opts, racing: this.racing });
    this.net.announce(JSON.stringify({ name: this.players[0].name, n: this.players.length, racing: this.racing }));
    this.app.onLobby();
  }
  setOpts(opts) { Object.assign(this.opts, opts); this.pushLobby(); }
  setReady(ready) { this.send(0, { t: "ready", ready }); }
  canStart() { return this.players.every((p) => p.ready); }
  start() {
    if (this.role !== "host" || this.racing || !this.canStart()) return;
    this.racing = true;
    const msg = { t: "start", ...this.opts, seed: 1 + Math.floor(Math.random() * 99999),
      players: this.players.map((p, slot) => ({ ...p, slot })) };
    this.broadcast(msg);
    this.pushLobby();
    this.app.onStart(msg);
  }
  state(st) {
    const msg = { t: "st", id: this.myId, st };
    if (this.role === "host") this.broadcast(msg);
    else this.send(0, msg);
  }
  finish(time) {
    if (this.role === "host") { this.broadcast({ t: "fin", id: 0, time }); this.app.onFinish(0, time); }
    else this.send(0, { t: "fin", time });
  }
  end(rows) {
    this.racing = false;
    this.broadcast({ t: "end", rows });
    for (const p of this.players) p.ready = p.id === 0;
    this.pushLobby();
    this.app.onEnd(rows);
  }

  handle({ type, id, data }) {
    if (type === "found") {
      const cut = data.indexOf(" ");
      try {
        this.hosts.set(data.slice(0, cut), { ...JSON.parse(data.slice(cut + 1)), seen: Date.now() });
        this.app.onLobby();
      } catch { /* ignore junk */ }
      return;
    }
    if (type === "failed") { this.app.onLost("Could not reach the host. Check both phones are on the same Wi-Fi or hotspot."); return; }
    if (type === "connected") { this.send(0, { t: "hello", v: PROTO, ...this.profile }); return; }
    if (type === "leave") {
      if (this.role === "host") {
        if (!this.players.some((p) => p.id === id)) return;
        this.players = this.players.filter((p) => p.id !== id);
        this.broadcast({ t: "left", id });
        this.app.onLeft(id);
        this.pushLobby();
      } else if (this.role === "client") this.app.onLost(this.status || "Lost the connection to the host.");
      return;
    }
    if (type !== "msg") return;
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (this.role === "host") this.fromClient(id, m);
    else this.fromHost(m);
  }
  fromClient(id, m) {
    const p = this.players.find((q) => q.id === id);
    if (m.t === "hello" && !p) {
      const why = m.v !== PROTO ? "Your game version is different from the host's." : this.racing ? "A race is already running." : "";
      if (why) { this.send(id, { t: "no", why }); setTimeout(() => this.net.kick(id), 500); return; }
      this.players.push({ id, ...this.me(m), ready: false });
      this.send(id, { t: "welcome", id });
      this.pushLobby();
    } else if (!p) return;
    else if (m.t === "ready") { p.ready = !!m.ready; this.pushLobby(); }
    else if (m.t === "st" && this.racing) { this.broadcast({ t: "st", id, st: m.st }, id); this.app.onState(id, m.st); }
    else if (m.t === "fin" && this.racing) { this.broadcast({ t: "fin", id, time: m.time }); this.app.onFinish(id, m.time); }
  }
  fromHost(m) {
    if (m.t === "welcome") { this.myId = m.id; this.status = ""; }
    else if (m.t === "no") this.status = m.why;
    else if (m.t === "lobby") { this.players = m.players; this.opts = m.opts; this.racing = m.racing; this.app.onLobby(); }
    else if (m.t === "start") { this.racing = true; this.app.onStart(m); }
    else if (m.t === "st") this.app.onState(m.id, m.st);
    else if (m.t === "fin") this.app.onFinish(m.id, m.time);
    else if (m.t === "left") this.app.onLeft(m.id);
    else if (m.t === "end") { this.racing = false; this.app.onEnd(m.rows); }
  }
}
