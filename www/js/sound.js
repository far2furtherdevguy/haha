// all sounds are synthesised, no asset files
import { clamp, rng } from "./util.js";

const RATE = 22050;
const tone = (dur, fn) => Float32Array.from({ length: Math.floor(RATE * dur) }, (_, i) => fn(i / RATE, i));
const beep = (f, dur, vol = 0.5) => tone(dur, (t) => Math.sin(2 * Math.PI * f * t) * vol * Math.min(1, (dur - t) / 0.04));

export class Sound {
  constructor(volume) { this.volume = volume; this.ctx = null; this.buf = {}; this.loops = null; }
  // must be called from a touch/click
  unlock() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const r = rng(3);
    const data = {
      engine: tone(1, (t) => {
        let s = 0.25 * Math.sin(2 * Math.PI * 22.5 * t);
        for (let k = 1; k < 14; k++) s += Math.sin(2 * Math.PI * 45 * k * t + k * 0.7) / k ** 0.9;
        return s * 0.22;
      }),
      squeal: tone(1, (t) => (Math.sin(2 * Math.PI * 1520 * t) * 0.5 + Math.sin(2 * Math.PI * 2140 * t + 1) * 0.35 +
        Math.sin(2 * Math.PI * 3010 * t + 2) * 0.2) * (0.55 + 0.45 * Math.sin(2 * Math.PI * 7 * t)) * 0.28),
      beep: beep(660, 0.18), go: beep(1100, 0.45),
      crash: tone(0.45, (t) => (r() * 2 - 1) * Math.exp(-t / 0.09) * 0.7),
      chime: Float32Array.from([...beep(880, 0.12, 0.4), ...beep(1320, 0.22, 0.4)]),
    };
    for (const k in data) {
      this.buf[k] = this.ctx.createBuffer(1, data[k].length, RATE);
      this.buf[k].copyToChannel(data[k], 0);
    }
  }
  node(name, vol, loop) {
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    src.buffer = this.buf[name]; src.loop = loop; gain.gain.value = vol;
    src.connect(gain).connect(this.ctx.destination);
    src.start();
    return { src, gain };
  }
  startEngine() {
    this.stopEngine();
    if (this.ctx) this.loops = { engine: this.node("engine", 0, true), squeal: this.node("squeal", 0, true) };
  }
  stopEngine() {
    if (this.loops) Object.values(this.loops).forEach((l) => l.src.stop());
    this.loops = null;
  }
  update(rpm, thr, slip) {
    if (!this.loops) return;
    const { engine, squeal } = this.loops;
    engine.src.playbackRate.value = 0.6 + 2.2 * clamp(rpm, 0, 1.1);
    engine.gain.gain.value = this.volume * (0.35 + 0.4 * thr);
    squeal.gain.gain.value = this.volume * 0.5 * clamp((slip - 0.1) * 5, 0, 1);
  }
  play(name, vol = 1) { if (this.ctx) this.node(name, this.volume * vol, false); }
}
