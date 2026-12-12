// Node test harness: runs the script's maths outside After Effects against a simulated set of
// effects, to check the solver converges. Run:  node tests/solver-sim.js
// The simulated effects deliberately use strengths the solver doesn't know (scale factors below),
// because the real AE effects' exact response curves aren't documented.
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "ColorMatchGrader.jsx"), "utf8");
const sandbox = {};
vm.runInNewContext(src, sandbox);
const C = sandbox.ColorMatchCore;
if (!C) throw new Error("ColorMatchCore not exported");

let seed = 12345;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
const clamp01 = v => Math.max(0, Math.min(1, v));
const q8 = v => Math.round(clamp01(v) * 255) / 255;            // the probe returns 8-bit values

// A fake "image": samples with a spread of brightness and some colour.
function makeImage(n, base, spread, colour) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const l = clamp01(base + (rnd() - 0.5) * spread);
    out.push([l * (1 + (rnd() - 0.5) * colour), l * (1 + (rnd() - 0.5) * colour), l * (1 + (rnd() - 0.5) * colour)].map(clamp01));
  }
  return out;
}

// A "film look" applied to a different image to make the reference.
function filmLook(px) {
  return px.map(([r, g, b]) => {
    const l = C.luma(r, g, b);
    let o = [r, g, b];
    o = o.map(v => 0.06 + v * 0.86);                              // lifted blacks, soft whites
    const sh = Math.max(0, 1 - l * 2), hl = Math.max(0, l * 2 - 1);
    o[0] += 0.10 * hl - 0.04 * sh; o[1] += 0.02 * hl + 0.02 * sh; o[2] += -0.08 * hl + 0.06 * sh;
    const ll = C.luma(o[0], o[1], o[2]);
    o = o.map(v => ll + (v - ll) * 0.75);                         // a bit desaturated
    return o.map(q8);
  });
}

// Simulated AE effect stack: Levels gamma -> Channel Mixer -> Color Balance mids -> Vibrance sat.
function render(px, P, k) {
  return px.map(([r, g, b]) => {
    let o = [r, g, b].map(v => Math.pow(v, 1 / P.gamma));
    o = o.map((v, c) => clamp01(P.gain[c] * v + P.offset[c]));
    const l0 = C.luma(o[0], o[1], o[2]), w = 4 * l0 * (1 - l0);
    o = o.map((v, c) => v + P.tint[c] / 100 * k.tint * w);
    const l1 = C.luma(o[0], o[1], o[2]);
    o = o.map(v => clamp01(v + (l0 - l1)));                         // preserve luminosity
    const l2 = C.luma(o[0], o[1], o[2]);
    o = o.map(v => clamp01(l2 + (v - l2) * (1 + P.saturation / 100 * k.sat)));
    return o.map(q8);
  });
}

function run(name, k, opts) {
  seed = 777;
  const clip = makeImage(400, 0.45, 0.8, 0.5).map(p => p.map(q8));
  const refImg = filmLook(makeImage(400, 0.5, 0.9, 0.6));
  const ref = C.computeStats(refImg);
  const solver = C.createSolver(ref, opts);
  let cur, first;
  for (let pass = 0; pass <= opts.passes; pass++) {
    cur = C.computeStats(render(clip, solver.params, k));
    if (pass === 0) first = C.statDistance(cur, ref);
    if (pass === opts.passes) break;
    solver.update(cur);
  }
  const last = C.statDistance(cur, ref);
  const ok = last < first * 0.35;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(42)} difference ${first.toFixed(3)} -> ${last.toFixed(3)}`);
  return ok;
}

const all = { matchLevels: true, matchBrightness: true, matchTint: true, matchSaturation: true, passes: 4 };
let ok = true;
ok = run("all on, effects as guessed", { tint: 0.3, sat: 1.0 }, all) && ok;
ok = run("all on, weak Color Balance / Vibrance", { tint: 0.1, sat: 0.4 }, all) && ok;
ok = run("all on, strong Color Balance / Vibrance", { tint: 0.8, sat: 2.0 }, all) && ok;
ok = run("all on, 8 passes", { tint: 0.3, sat: 1.0 }, Object.assign({}, all, { passes: 8 })) && ok;
ok = run("levels + brightness only", { tint: 0.3, sat: 1.0 }, Object.assign({}, all, { matchTint: false, matchSaturation: false })) && ok;

// Letterbox removal: a 16x9 grid whose top and bottom 2 rows are black bars.
const nx = 16, ny = 9, cells = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) cells.push(j < 2 || j >= ny - 2 ? [0, 0, 0] : [0.5, 0.4, 0.3]);
const kept = C.stripBars(cells, nx, ny);
const lbOk = kept.length === nx * (ny - 4);
console.log(`${lbOk ? "PASS" : "FAIL"}  letterbox bars stripped (${kept.length} of ${cells.length} kept)`);
ok = ok && lbOk;
// A genuinely dark shot must not be thrown away.
const darkKept = C.stripBars(cells.map(() => [0.01, 0.01, 0.02]), nx, ny).length;
const darkOk = darkKept === nx * ny;
console.log(`${darkOk ? "PASS" : "FAIL"}  dark shot kept whole (${darkKept} of ${cells.length})`);
ok = ok && darkOk;

// Probe string parsing.
const parsed = C.parseProbeString("ff8000xxxxxx00ff10", 3);
const pOk = parsed[0][0] === 1 && Math.abs(parsed[0][1] - 128 / 255) < 1e-9 && parsed[1] === null && parsed[2][2] === 16 / 255;
console.log(`${pOk ? "PASS" : "FAIL"}  probe string parsing`);
ok = ok && pOk;

process.exit(ok ? 0 : 1);
