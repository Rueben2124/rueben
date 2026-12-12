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

// ---- Exact match (3D LUT) ----
{
  seed = 4242;
  const clip = makeImage(1500, 0.45, 0.8, 0.5).map(p => p.map(q8));
  const refImg = filmLook(makeImage(2500, 0.5, 0.9, 0.6));
  const ref = C.computeStats(refImg);
  const t0 = Date.now();
  const T = C.buildTransfer(clip, refImg, C.QUALITY[1].iterations);
  const lut = C.buildLut(T, 33, 1, C.CFG.lutSmooth);
  const ms = Date.now() - t0;
  const graded = clip.map(p => C.sampleLut(lut, p).map(q8));
  const before = C.statDistance(C.computeStats(clip), ref), after = C.statDistance(C.computeStats(graded), ref);
  const exOk = after < before * 0.15;
  console.log(`${exOk ? "PASS" : "FAIL"}  exact LUT match                             difference ${before.toFixed(3)} -> ${after.toFixed(3)}  (built in ${ms} ms in Node)`);
  ok = ok && exOk;
  // Compare with the effects solver on the same pair, so the "closer" claim is checked.
  const solver = C.createSolver(ref, all);
  const kk = { tint: 0.3, sat: 1.0 };
  let cur;
  for (let pass = 0; pass <= 5; pass++) { cur = C.computeStats(render(clip, solver.params, kk)); if (pass < 5) solver.update(cur); }
  // Fair judge: sliced Wasserstein distance between whole colour clouds (average, over many
  // random directions, of how far the sorted projections are apart). Neither method optimises it.
  function sliced(a, b) {
    let sd = 99, tot = 0; const D = 64, Q = 50;
    const rnd2 = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff - 0.5; };
    for (let k = 0; k < D; k++) {
      let v = [rnd2(), rnd2(), rnd2()]; const n = Math.hypot(...v); v = v.map(x => x / n);
      const pa = a.map(p => p[0]*v[0]+p[1]*v[1]+p[2]*v[2]).sort((x, y) => x - y);
      const pb = b.map(p => p[0]*v[0]+p[1]*v[1]+p[2]*v[2]).sort((x, y) => x - y);
      for (let q = 0; q < Q; q++) { const f = (q + 0.5) / Q; tot += Math.abs(C.percentile(pa, f) - C.percentile(pb, f)); }
    }
    return tot / (D * Q);
  }
  const effGraded = render(clip, solver.params, kk);
  const wRaw = sliced(clip, refImg), wLut = sliced(graded, refImg), wEff = sliced(effGraded, refImg);
  const cmpOk = wLut < wEff;
  console.log(`${cmpOk ? "PASS" : "FAIL"}  whole colour spread: LUT closer than effects  raw ${wRaw.toFixed(4)}, effects ${wEff.toFixed(4)}, LUT ${wLut.toFixed(4)}`);
  ok = ok && cmpOk;
  // Matching an image to itself must give (almost) a "do nothing" LUT.
  const Tid = C.buildTransfer(clip, clip, C.QUALITY[1].iterations);
  const lid = C.buildLut(Tid, 17, 1, C.CFG.lutSmooth);
  let maxDev = 0;
  for (let i = 0; i < 17 * 17 * 17; i++) {
    const r = i % 17, g = Math.floor(i / 17) % 17, b = Math.floor(i / 289);
    maxDev = Math.max(maxDev, Math.abs(lid.data[i * 3] - r / 16), Math.abs(lid.data[i * 3 + 1] - g / 16), Math.abs(lid.data[i * 3 + 2] - b / 16));
  }
  const idOk = maxDev < 0.04;
  console.log(`${idOk ? "PASS" : "FAIL"}  same image in = near-neutral LUT (max shift ${maxDev.toFixed(4)})`);
  ok = ok && idOk;
  // Strength 0 must be exactly neutral; output must stay in 0..1; LUT must not fold over (monotone in grey).
  const l0 = C.buildLut(T, 17, 0, 1);
  let neutral = true; for (let i = 0; i < 17 ** 3; i++) { const r = i % 17, g = Math.floor(i / 17) % 17, b = Math.floor(i / 289); if (Math.abs(l0.data[i*3]-r/16) > 1e-9 || Math.abs(l0.data[i*3+1]-g/16) > 1e-9 || Math.abs(l0.data[i*3+2]-b/16) > 1e-9) neutral = false; }
  let inRange = lut.data.every(v => v >= 0 && v <= 1);
  let mono = true, prev = -1; for (let k = 0; k < 33; k++) { const i = ((k * 33 + k) * 33 + k) * 3; const l = C.luma(lut.data[i], lut.data[i+1], lut.data[i+2]); if (l < prev - 1e-3) mono = false; prev = l; }
  const sOk = neutral && inRange && mono;
  console.log(`${sOk ? "PASS" : "FAIL"}  strength 0 neutral (${neutral}), values in 0..1 (${inRange}), grey ramp never reverses (${mono})`);
  ok = ok && sOk;
  // .cube text.
  const cube = C.lutToCube(lut, 'test "lut"');
  const lines = cube.trim().split("\n");
  const cubeOk = lines.includes("LUT_3D_SIZE 33") && lines.filter(l => /^[\d.]+ [\d.]+ [\d.]+$/.test(l)).length === 33 ** 3 && lines[0] === "TITLE \"test 'lut'\"";
  console.log(`${cubeOk ? "PASS" : "FAIL"}  .cube file format (${lines.length} lines)`);
  ok = ok && cubeOk;
}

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
