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
  // Smart mode on the same plain "film look": it limits contrast and colour moves, so it is
  // looser than Full, but it must still get most of the way there.
  const Ts2 = C.buildSmartTransfer(clip, refImg, { families: C.QUALITY[1].families });
  const lSmart = C.buildLut(Ts2, 33, 1, C.CFG.lutSmooth), gSmart = clip.map(p => C.sampleLut(lSmart, p).map(q8));
  const wSmart = sliced(gSmart, refImg), aSmart = C.statDistance(C.computeStats(gSmart), ref);
  const smOk = wSmart < wRaw * 0.5 && aSmart < before * 0.4;
  console.log(`${smOk ? "PASS" : "FAIL"}  Smart on a plain film look gets most of the way  spread ${wRaw.toFixed(4)} -> ${wSmart.toFixed(4)}, difference ${before.toFixed(3)} -> ${aSmart.toFixed(3)}`);
  ok = ok && smOk;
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

// ---- Smart vs Full on a portrait matched to a mostly-teal film still ----
{
  seed = 99;
  const J = (base, amt) => base.map(v => clamp01(v * (1 + (rnd() - 0.5) * amt)));
  const portrait = [], still = [];
  for (let i = 0; i < 1200; i++) {
    const r = rnd(), l = rnd();
    if (r < 0.35) portrait.push({ part: "skin", rgb: J([0.88, 0.68, 0.58].map(v => v * (0.6 + 0.4 * l)), 0.08) });
    else if (r < 0.75) portrait.push({ part: "grey", rgb: J([1, 1, 1].map(v => v * (0.12 + 0.6 * l)), 0.04) });
    else portrait.push({ part: "sky", rgb: J([0.5, 0.65, 0.9].map(v => v * (0.8 + 0.2 * l)), 0.05) });
  }
  for (let i = 0; i < 1600; i++) {
    const r = rnd(), l = rnd();
    if (r < 0.55) still.push(J([0.16, 0.42, 0.47].map(v => v * (0.25 + 1.0 * l)), 0.08));        // teal set
    else if (r < 0.70) still.push(J([0.92, 0.62, 0.45].map(v => v * (0.6 + 0.4 * l)), 0.08));     // warm skin
    else if (r < 0.85) still.push(J([1.0, 0.86, 0.62].map(v => v * (0.85 + 0.15 * l)), 0.04));    // warm highlights
    else still.push(J([0.03, 0.09, 0.11].map(v => v * (0.5 + l)), 0.1));                           // teal shadows
  }
  const clipPx = portrait.map(p => p.rgb.map(q8)), refPx = still.map(p => p.map(q8));
  const hue = (rgb) => { const o = C.toOklab(rgb); return Math.atan2(o[2], o[1]) * 180 / Math.PI; };
  const meanHue = (list) => { let a = 0, b = 0; for (const p of list) { const o = C.toOklab(p); a += o[1]; b += o[2]; } return Math.atan2(b, a) * 180 / Math.PI; };
  const meanAB = (list) => { let a = 0, b = 0; for (const p of list) { const o = C.toOklab(p); a += o[1]; b += o[2]; } return [a / list.length, b / list.length]; };
  const angle = (x, y) => { let d = Math.abs(x - y) % 360; return d > 180 ? 360 - d : d; };
  const refSkinHue = meanHue(still.slice(0).filter((p, i) => { const o = C.toOklab(p); return C.isSkinTone(o[0], o[1], o[2]); }));
  const tealAB = meanAB(refPx.filter(p => p[2] > p[0] && C.luma(...p) > 0.12));
  const results = {};
  for (const [name, T] of [["Full", C.buildTransfer(clipPx, refPx, 8)], ["Smart", C.buildSmartTransfer(clipPx, refPx, { families: 8 })]]) {
    const lut = C.buildLut(T, 33, 1, 1);
    const graded = clipPx.map(p => C.sampleLut(lut, p));
    const part = (n) => graded.filter((_, i) => portrait[i].part === n);
    const skinBefore = meanHue(clipPx.filter((_, i) => portrait[i].part === "skin"));
    const skinAfter = meanHue(part("skin"));
    // how many skin pixels end up looking teal/green (hue outside 0..110 degrees) = "slapped on"
    const badSkin = part("skin").filter(p => { const h = hue(p); return h < 0 || h > 110; }).length / part("skin").length;
    const skyAB = meanAB(part("sky")), skyBefore = meanAB(clipPx.filter((_, i) => portrait[i].part === "sky"));
    const dist = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
    // tone: smallest slope of output brightness along a grey ramp (low = crushed detail)
    let minSlope = 9; let prev = null;
    for (let k = 1; k <= 30; k++) { const g = 0.05 + 0.9 * k / 30; const o = C.toOklab(C.sampleLut(lut, [g, g, g]))[0]; const i0 = C.toOklab([g, g, g])[0];
      if (prev) minSlope = Math.min(minSlope, (o - prev[0]) / (i0 - prev[1])); prev = [o, i0]; }
    results[name] = { skinShift: angle(skinAfter, skinBefore), skinVsRef: angle(skinAfter, refSkinHue), badSkin, skyToTeal: dist(skyAB, tealAB) / dist(skyBefore, tealAB), minSlope,
      stat: C.statDistance(C.computeStats(graded.map(p => p.map(q8))), C.computeStats(refPx)) };
    const r = results[name];
    console.log(`      ${name.padEnd(5)}: skin hue moved ${r.skinShift.toFixed(1)} deg (now ${r.skinVsRef.toFixed(1)} deg from the still's skin), skin turned teal/green ${(100 * r.badSkin).toFixed(0)}%, sky distance to teal x${r.skyToTeal.toFixed(2)}, flattest tone slope ${r.minSlope.toFixed(2)}, stat difference ${r.stat.toFixed(3)}`);
  }
  const sm = results.Smart, fu = results.Full;
  const t1 = sm.badSkin < 0.02 && sm.badSkin <= fu.badSkin;
  console.log(`${t1 ? "PASS" : "FAIL"}  Smart keeps skin looking like skin (teal/green skin: Smart ${(100 * sm.badSkin).toFixed(0)}%, Full ${(100 * fu.badSkin).toFixed(0)}%)`);
  const t2 = sm.skinVsRef < 25;
  console.log(`${t2 ? "PASS" : "FAIL"}  Smart moves skin to within 25 deg of the still's skin hue (${sm.skinVsRef.toFixed(1)} deg)`);
  const t3 = sm.skyToTeal < 0.8;
  console.log(`${t3 ? "PASS" : "FAIL"}  Smart still pushes the sky towards the still's teal (distance x${sm.skyToTeal.toFixed(2)})`);
  const t4 = sm.minSlope >= 0.35;
  console.log(`${t4 ? "PASS" : "FAIL"}  Smart never flattens the tones below slope 0.35 (no crushed detail; Full: ${fu.minSlope.toFixed(2)}): ${sm.minSlope.toFixed(2)}`);
  const raw = C.statDistance(C.computeStats(clipPx), C.computeStats(refPx));
  const t4b = sm.stat < raw * 0.7;
  console.log(`${t4b ? "PASS" : "FAIL"}  Smart still moves the overall look towards the still (difference ${raw.toFixed(3)} -> ${sm.stat.toFixed(3)})`);
  ok = ok && t1 && t2 && t3 && t4 && t4b;
  // Oklab round trip
  let worst = 0; for (let i = 0; i < 500; i++) { const c = [rnd(), rnd(), rnd()]; const b = C.fromOklab(C.toOklab(c)); worst = Math.max(worst, ...b.map((v, k) => Math.abs(v - c[k]))); }
  const t5 = worst < 1e-3;
  console.log(`${t5 ? "PASS" : "FAIL"}  Oklab conversion round trip (worst error ${worst.toExponential(1)})`);
  ok = ok && t5;
  // Same image in -> near-neutral Smart LUT
  const Ts = C.buildSmartTransfer(clipPx, clipPx, { families: 8 }); const ls = C.buildLut(Ts, 17, 1, 1);
  let dev = 0; for (let i = 0; i < 17 ** 3; i++) { const r = i % 17, g = Math.floor(i / 17) % 17, b = Math.floor(i / 289); dev = Math.max(dev, Math.abs(ls.data[i*3]-r/16), Math.abs(ls.data[i*3+1]-g/16), Math.abs(ls.data[i*3+2]-b/16)); }
  const t6 = dev < 0.01;
  console.log(`${t6 ? "PASS" : "FAIL"}  Smart: same image in = near-neutral LUT (max shift ${dev.toFixed(3)})`);
  ok = ok && t6;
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
