import assert from "node:assert/strict";
import { Track, PRESETS, makeTrack } from "../www/js/track.js";
import { Race, Racer } from "../www/js/race.js";

for (let p = 0; p < PRESETS.length; p++) {
  const T = makeTrack(p);
  assert(T.N > 500 && T.X.every(Number.isFinite), `bad track ${p}`);
  for (let level = 0; level < 4; level += 3) {
    const race = new Race(T, 1, "race");
    const me = race.add(new Racer(0, "me", "human"), 0);
    me.finished = true;                       // let the autopilot drive the player car
    for (let i = 1; i < 6; i++) race.addAI(i, "ai" + i, 0, i, level, i * 17, i);
    let t = 0;
    while (t < 400 && race.racers.slice(1).some((r) => !r.finished)) {
      race.state === "finished" && (race.state = "racing");
      race.update(1 / 30); race.popEvents(); t += 1 / 30;
      for (const r of race.racers) assert(Number.isFinite(r.car.x + r.car.y + r.car.u), "NaN in physics");
    }
    const done = race.racers.slice(1).filter((r) => r.finished);
    console.log(PRESETS[p].name, "level", level, `${done.length}/5 AI finished`,
      done.length ? "fastest " + Math.min(...done.map((r) => r.finishTime)).toFixed(1) + "s" : "");
    assert.equal(done.length, 5);
  }
}
console.log("ALL LOGIC TESTS PASSED");

// scenery and cars build cleanly, and no ground covers the road
const { buildStatic, buildSky, THEMES } = await import("../www/js/scenery.js");
const { carMesh, wheelMesh, BODY_NAMES } = await import("../www/js/geo.js");
for (let b = 0; b < BODY_NAMES.length; b++) assert(carMesh(b, b).P.every(Number.isFinite), "car " + b);
assert(wheelMesh().T.length > 0);
for (const t in THEMES) assert(buildSky(t).P.every(Number.isFinite));
for (let p = 0; p < PRESETS.length; p++)
  for (const q of [0, 1, 2]) {
    const T = makeTrack(p), { meshes, base } = buildStatic(T, T.theme, q);
    assert(meshes.every((m) => m.P.every(Number.isFinite)));
    assert(base < T.minz);
  }
console.log("SCENERY TESTS PASSED");

// tuning can only move points around, and every track has its features
const { cleanTune, carStats, BASE_STATS } = await import("../www/js/physics.js");
assert.deepEqual(cleanTune([2, 2, 0, 0]), [0, 0, 0, 0]);
assert.deepEqual(cleanTune([9, -9, 0, 0]), [2, -2, 0, 0]);
assert.deepEqual(cleanTune("junk"), [0, 0, 0, 0]);
assert.equal(BASE_STATS.length, BODY_NAMES.length);
assert.deepEqual(carStats(0, [1, -1, 0, 0]), [8, 5, 6, 5]);
for (let p = 0; p < PRESETS.length; p++) assert(makeTrack(p).features.length >= 8, "features " + p);
console.log("TUNING TESTS PASSED");
