export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mod = (a, n) => ((a % n) + n) % n;
export const wrapPi = (a) => mod(a + Math.PI, 2 * Math.PI) - Math.PI;
export const sign = (x) => (x >= 0 ? 1 : -1);

export function rng(seed) {
  let s = seed >>> 0;
  const r = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.uniform = (a, b) => a + (b - a) * r();
  r.int = (n) => Math.floor(r() * n);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  return r;
}

export function fmtTime(t) {
  if (t == null) return "--:--.--";
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(2).padStart(5, "0")}`;
}

const DEFAULTS = {
  controls: "buttons", tunes: {}, catchUp: true, quality: 1, tc: true, abs: true, steerAssist: true, autoGas: true, volume: 0.7, name: "Driver",
  car: 0, color: 0, difficulty: 1, laps: 3, opponents: 5, track: 0, camera: 0,
  careerRound: 0, careerPoints: 0, best2: {},
};

export function loadSettings() {
  const s = structuredClone(DEFAULTS);
  try {
    const d = JSON.parse(localStorage.getItem("neondrift") || "{}");
    for (const k in DEFAULTS) if (k in d) s[k] = d[k];
  } catch { /* storage unavailable: keep defaults */ }
  return s;
}

export function saveSettings(s) {
  try { localStorage.setItem("neondrift", JSON.stringify(s)); } catch { /* ignore */ }
}
