// Runs the whole script (UI + AE glue) against a small mock of the After Effects / ScriptUI API.
// The probe's sampleImage() expression is really evaluated, against fake pixels that pass
// through simulated versions of the effects the script adds. Run:  node tests/ae-mock-run.js
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "ColorMatchGrader.jsx"), "utf8");

const clamp01 = v => Math.max(0, Math.min(1, v));
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// ---------- effects ----------
const FX_DEFS = {
  "ADBE CHANNEL MIXER": [["Red-Red",100],["Red-Green",0],["Red-Blue",0],["Red-Const",0],["Green-Red",0],["Green-Green",100],["Green-Blue",0],["Green-Const",0],["Blue-Red",0],["Blue-Green",0],["Blue-Blue",100],["Blue-Const",0],["Monochrome",0]],
  "ADBE Easy Levels2": [["Channel:",1],["Histogram",0],["Input Black",0],["Input White",1],["Gamma",1],["Output Black",0],["Output White",1]],
  "ADBE Color Balance 2": [["Shadow Red Balance",0],["Shadow Green Balance",0],["Shadow Blue Balance",0],["Midtone Red Balance",0],["Midtone Green Balance",0],["Midtone Blue Balance",0],["Highlight Red Balance",0],["Highlight Green Balance",0],["Highlight Blue Balance",0],["Preserve Luminosity",0]],
  "ADBE Vibrance": [["Vibrance",0],["Saturation",0]],
  "ADBE HUE SATURATION": [["Channel Control",1],["Channel Range",0],["Master Hue",0],["Master Saturation",0],["Master Lightness",0]],
  "ADBE Apply Color LUT2": [["Choose LUT...",0]],
  "ADBE Unsharp Mask2": [["Amount",50],["Radius",1],["Threshold",0]],
  "ADBE Sharpen": [["Sharpen Amount",0]],
  // only the English display name works for the upscaler here, to exercise that fallback
  "Detail-preserving Upscale": [["Scale",100],["Fit To Comp Width",0],["Fit To Comp Height",0],["Alpha",1],["Detail",10],["Reduce Noise",0]],
};
const DISPLAY_TO_MN = { "Levels": "ADBE Easy Levels2", "Channel Mixer": "ADBE CHANNEL MIXER", "Color Balance": "ADBE Color Balance 2",
  "Vibrance": "ADBE Vibrance", "Hue/Saturation": "ADBE HUE SATURATION", "Apply Color LUT": "ADBE Apply Color LUT2" };
// Files the script writes, and the .cube a user would pick in AE's file box.
const files = {}; let lastCube = null;
// AE's LUT file box: answered by the auto-fill helper if one was started for a .cube file,
// otherwise by the "user" picking the file the script told them about (unless they cancel).
let helperFor = null, helperWorks = true; const events = [];
function parseCube(text) {
  const lines = text.split("\n"); let N = 0; const data = [];
  for (const l of lines) {
    if (l.startsWith("LUT_3D_SIZE")) N = parseInt(l.split(" ")[1], 10);
    else if (/^[\d.]+ [\d.]+ [\d.]+$/.test(l)) data.push(...l.split(" ").map(Number));
  }
  if (data.length !== N * N * N * 3) throw new Error("bad cube: " + data.length + " values for size " + N);
  return { size: N, data };
}
function lutLookup(lut, rgb) {   // trilinear, written independently of the script's sampleLut
  const N = lut.size, m = N - 1, p = rgb.map(v => Math.min(Math.floor(clamp01(v) * m), m - 1)), f = rgb.map((v, c) => clamp01(v) * m - p[c]);
  const out = [0, 0, 0];
  for (let db = 0; db < 2; db++) for (let dg = 0; dg < 2; dg++) for (let dr = 0; dr < 2; dr++) {
    const w = (dr ? f[0] : 1 - f[0]) * (dg ? f[1] : 1 - f[1]) * (db ? f[2] : 1 - f[2]);
    const i = (((p[2] + db) * N + p[1] + dg) * N + p[0] + dr) * 3;
    for (let c = 0; c < 3; c++) out[c] += w * lut.data[i + c];
  }
  return out;
}
class Prop { constructor(name, v) { this.name = name; this.value = v; } setValue(v) { this.value = v; } }
class Effect {
  constructor(parade, mn) { this.parade = parade; this.matchName = mn; this.name = mn; this.props = FX_DEFS[mn].map(([n, v]) => new Prop(n, v));
    if (mn === "ADBE Apply Color LUT2") {
      events.push("file box opened");
      const picked = helperFor ? (helperWorks ? helperFor : null) : (cancelLutDialog ? null : lastCube);
      events.push(picked ? "file box answered" : "file box cancelled");
      this.lut = picked ? parseCube(files[picked]) : null; helperFor = null; } }
  get numProperties() { return this.props.length; }
  property(k) { // match names deliberately unsupported here, to exercise the name / index fallback
    if (typeof k === "number") return this.props[k - 1] || null;
    return this.props.find(p => p.name === k) || null;
  }
  v(name) { return this.property(name).value; }
  remove() { this.parade.list.splice(this.parade.list.indexOf(this), 1); }
}
class Parade {
  constructor() { this.list = []; }
  get numProperties() { return this.list.length; }
  property(k) { return typeof k === "number" ? this.list[k - 1] : this.list.find(e => e.name === k) || null; }
  canAddProperty(mn) { mn = DISPLAY_TO_MN[mn] || mn; return !!FX_DEFS[mn] && !disabledFx.has(mn); }
  addProperty(mn) { mn = DISPLAY_TO_MN[mn] || mn; if (!this.canAddProperty(mn)) throw new Error("can't add " + mn); const e = new Effect(this, mn); this.list.push(e); return e; }
}
// How the simulated effects behave (strengths unknown to the script on purpose).
function applyEffects(rgb, parade) {
  let o = rgb.slice();
  for (const e of parade.list) {
    if (e.matchName === "ADBE CHANNEL MIXER") {
      o = [clamp01(e.v("Red-Red")/100*o[0] + e.v("Red-Const")/100), clamp01(e.v("Green-Green")/100*o[1] + e.v("Green-Const")/100), clamp01(e.v("Blue-Blue")/100*o[2] + e.v("Blue-Const")/100)];
    } else if (e.matchName === "ADBE Easy Levels2") {
      o = o.map(v => Math.pow(v, 1 / e.v("Gamma")));
    } else if (e.matchName === "ADBE Color Balance 2") {
      const l0 = luma(...o), w = 4 * l0 * (1 - l0);
      o = o.map((v, c) => v + [e.v("Midtone Red Balance"), e.v("Midtone Green Balance"), e.v("Midtone Blue Balance")][c] / 100 * 0.25 * w);
      if (e.v("Preserve Luminosity")) { const l1 = luma(...o); o = o.map(v => v + l0 - l1); }
      o = o.map(clamp01);
    } else if (e.matchName === "ADBE Vibrance") {
      const l = luma(...o); o = o.map(v => clamp01(l + (v - l) * (1 + e.v("Saturation") / 100)));
    } else if (e.matchName === "ADBE HUE SATURATION") {
      const l = luma(...o); o = o.map(v => clamp01(l + (v - l) * (1 + 0.8 * e.v("Master Saturation") / 100)));
    } else if (e.matchName === "ADBE Apply Color LUT2") {
      if (e.lut) o = lutLookup(e.lut, o);
    }
  }
  return o;
}

// ---------- project ----------
let nextId = 1;
class Item { constructor(name) { this.id = nextId++; this.name = name; this.parentFolder = null; } }
class FolderItem extends Item {}
class SolidSource {} class PlaceholderSource {}
class FileSource { constructor(still) { this.isStill = still; } }
class FootageItem extends Item {
  constructor(name, w, h, still, pixelFn) { super(name); this.width = w; this.height = h; this.pixelAspect = 1; this.hasVideo = true;
    this.mainSource = new FileSource(still); this.duration = still ? 0 : 10; this.frameRate = still ? 0 : 24; this.pixelFn = pixelFn; }
}
class AVLayer {
  constructor(comp, name, w, h, pixelFn) { this.comp = comp; this.name = name; this.width = w; this.height = h; this.pixelFn = pixelFn;
    this.inPoint = 0; this.outPoint = comp.duration; this.startTime = 0; this.enabled = true; this.guideLayer = false;
    this.adjustmentLayer = false; this.selected = false; this.label = 0; this.parade = new Parade(); this.source = null; }
  get index() { return this.comp.list.indexOf(this) + 1; }
  property(k) { if (k === "ADBE Effect Parade") return this.parade; if (k === "ADBE Text Properties") return this.textProps;
    if (k === "ADBE Transform Group") { const self = this; return { property: n => n === "ADBE Scale" ? { setValue(v) { self.scale = v; } } : null }; } return null; }
  duplicate() {
    const d = new AVLayer(this.comp, this.name, this.width, this.height, this.pixelFn);
    d.inPoint = this.inPoint; d.outPoint = this.outPoint; d.source = this.source;
    for (const e of this.parade.list) { const ne = d.parade.addProperty(e.matchName); ne.name = e.name; ne.props.forEach((p, i) => p.value = e.props[i].value); ne.lut = e.lut; }
    const l = this.comp.list; l.splice(l.indexOf(this), 0, d); return d;
  }
  moveBefore(other) { const l = this.comp.list; l.splice(l.indexOf(this), 1); l.splice(l.indexOf(other), 0, this); }
  remove() { const l = this.comp.list; l.splice(l.indexOf(this), 1); }
  sampleImage(pt, r, post, t) {
    if (t < this.inPoint || t >= this.outPoint) return [0, 0, 0, 0];
    const rgb = this.pixelFn(pt[0] / this.width, pt[1] / this.height, t);
    return (post ? applyEffects(rgb, this.parade) : rgb).concat([1]);
  }
}
class TextDocProp {
  constructor(comp) { this.comp = comp; this.expression = ""; this.expressionError = ""; this.evals = 0; }
  valueAtTime(t, pre) {
    this.evals++;
    const thisComp = { layer: i => this.comp.list[i - 1] };
    const fn = new Function("thisComp", "time", "return eval(" + JSON.stringify(this.expression) + ");");
    return { text: String(fn(thisComp, t)) };
  }
}
class CompItem extends Item {
  constructor(name, w, h, pa, dur, fps) { super(name); this.resolutionFactor = [1, 1]; this.width = w; this.height = h; this.pixelAspect = pa; this.duration = dur;
    this.frameRate = fps; this.frameDuration = 1 / fps; this.list = []; const self = this;
    this.layers = {
      addText(txt) { const L = new AVLayer(self, txt, self.width, self.height, () => [0, 0, 0]); const d = new TextDocProp(self);
        L.textProps = { property: k => k === "ADBE Text Document" ? d : null }; self.list.unshift(L); return L; },
      add(item) { const L = new AVLayer(self, item.name, item.width, item.height, item.pixelFn); L.source = item; self.list.unshift(L); return L; },
      addSolid(col, name, w, h, pa, dur) { const L = new AVLayer(self, name, w, h, () => col);
        const src = new FootageItem(name, w, h, true, () => col); src.mainSource = new SolidSource(); src.remove = () => project.all.splice(project.all.indexOf(src), 1);
        project.all.push(src); L.source = src; self.list.unshift(L); return L; },
    };
  }
  get numLayers() { return this.list.length; }
  layer(i) { return this.list[i - 1]; }
  get selectedLayers() { return this.list.filter(l => l.selected); }
  openInViewer() { this.opened = true; }
  remove() { project.all.splice(project.all.indexOf(this), 1); }
}
const project = {
  all: [],
  items: null,
  activeItem: null,
  file: null,
  bitsPerChannel: 8,
  renderQueue: { queued: [], items: { add(c) { project.renderQueue.queued.push(c); } } },
};
const disabledFx = new Set(); let cancelLutDialog = false;
project.items = new Proxy({
  get length() { return project.all.length; },
  addComp(...a) { const c = new CompItem(...a); project.all.push(c); return c; },
  addFolder(n) { const f = new FolderItem(n); project.all.push(f); return f; },
}, { get(t, k) { if (typeof k === "string" && /^\d+$/.test(k)) return project.all[+k - 1]; return t[k]; } });

// Reference: a "teal & orange" movie still with letterbox bars. Clip: neutral, flat-ish footage.
function refPixel(u, v) {
  if (v < 0.12 || v > 0.88) return [0, 0, 0];
  const l = clamp01(0.15 + 0.7 * u * (0.6 + 0.4 * Math.sin(v * 9)));
  const warm = l, cool = 1 - l;
  return [clamp01(0.05 + l * 0.85 + 0.10 * warm - 0.06 * cool), clamp01(0.06 + l * 0.80 + 0.02 * cool), clamp01(0.08 + l * 0.70 - 0.08 * warm + 0.10 * cool)];
}
function clipPixel(u, v, t) {
  const l = clamp01(0.25 + 0.5 * (u * 0.7 + v * 0.3) + 0.05 * Math.sin(t + u * 20));
  return [l, clamp01(l * 0.98), clamp01(l * 0.95)];
}
const refItem = new FootageItem("movie_still.jpg", 1920, 1080, true, refPixel);
project.all.push(refItem);
const comp = new CompItem("Shot 01", 1920, 1080, 1, 10, 24);
project.all.push(comp);
const clip = comp.layers.add(new FootageItem("my_clip.mov", 1920, 1080, false, clipPixel));
project.all.push(clip.source);
clip.selected = true;
project.activeItem = comp;

// ---------- ScriptUI ----------
const widgets = [];
class Widget {
  constructor(type, text) { this.type = type; this.text = text || ""; this.children = []; this.items = []; this.selection = null;
    this.preferredSize = { width: 0, height: 0 }; this.value = type === "slider" ? 100 : false;
    this.graphics = { BrushType: { SOLID_COLOR: 0 }, newBrush: (t, c) => ({ c }) };
    this.layout = { layout() {}, resize() {} }; widgets.push(this); }
  add(type, bounds, a, b) {
    let text = typeof a === "string" ? a : "";
    if (type === "slider") { const w = new Widget(type, ""); w.value = a; this.children.push(w); return w; }
    if (type === "item") { const it = { text: bounds, index: this.items.length }; this.items.push(it); return it; }
    const w = new Widget(type, text); this.children.push(w); return w; }
  removeAll() { this.items = []; this.selection = null; }
  set selection(v) { this._sel = (typeof v === "number") ? this.items[v] : v; }
  get selection() { return this._sel || null; }
}
class Panel extends Widget {}
class Folder { constructor(p) { this.fsName = p; this.exists = false; } create() { this.exists = true; return true; } get parent() { return new Folder(this.fsName.replace(/\/[^/]*$/, "")); } }
Folder.myDocuments = new Folder("/Users/me/Documents");
Folder.temp = new Folder("/Users/me/Temp");
class File { constructor(p) { this.fsName = p; this.error = ""; } open(m) { this.buf = ""; return true; } write(t) { this.buf += t; }
  get exists() { return files[this.fsName] !== undefined; } remove() { delete files[this.fsName]; return true; }
  close() { files[this.fsName] = this.buf; if (/\.cube$/.test(this.fsName)) lastCube = this.fsName; if (/\.stop$/.test(this.fsName)) events.push("helper told to stop"); } }
File.openDialog = () => null;
const systemCalls = [];
class Window extends Widget { center() {} show() {} }
const alerts = [], lutPrompts = [], undoGroups = [], tasks = [];
let writePref = 1;
const sandbox = {
  app: { project, version: "17.0.0", beginUndoGroup(n) { undoGroups.push(n); }, endUndoGroup() {},
         scheduleTask(code, delay, repeat) { tasks.push(code); return tasks.length; },
         preferences: { getPrefAsLong: (sec, key) => key === "Pref_SCRIPTING_FILE_NETWORK_SECURITY" ? writePref : 0 },
         settings: { store: {}, haveSetting(s, k) { return (s + "/" + k) in this.store; }, saveSetting(s, k, v) { this.store[s + "/" + k] = v; } } },
  CompItem, FootageItem, FolderItem, AVLayer, SolidSource, PlaceholderSource, Panel, Window, File, Folder,
  PropertyValueType: { OneD: 1 }, LayerQuality: { BEST: 2 }, LayerSamplingQuality: { BICUBIC: 1 },
  system: { callSystem: (c) => { systemCalls.push(c); const m = /^wscript\.exe .*"([^"]+\.cube)"/.exec(c);
    const mm = /^osascript '[^']+' '([^']+\.cube)'/.exec(c);
    if (m || mm) { helperFor = (m || mm)[1]; events.push("helper started"); } return ""; } },
  $: { os: "Windows 10", global: null }, writeLn() {},
  alert: (m) => { if (/will now ask you for a LUT file/.test(m)) { lutPrompts.push(m); return; } alerts.push(m); console.log("ALERT:", m); },
};
sandbox.thisPanel = new Panel("panel");
vm.createContext(sandbox);
sandbox.$.global = sandbox;
vm.runInContext(src.replace(/\}\)\(this\);\s*$/, "})(thisPanel);"), sandbox);
// After Effects runs scheduled tasks between its own work; here, run them until none are left.
function runTasks(limit) { let n = 0; while (tasks.length && (limit === undefined || n < limit)) { vm.runInContext(tasks.shift(), sandbox); n++; } return n; }
function match() { find("button", "Match Selected Layer(s)").onClick(); return runTasks(); }

const find = (type, text) => widgets.find(w => w.type === type && w.text === text);
const logBox = widgets.find(w => w.type === "edittext" && w.text.indexOf("ready") !== -1);
const refList = widgets.find(w => w.type === "dropdownlist");
console.log("Reference list:", refList.items.map(i => i.text));
refList.selection = refList.items.findIndex(i => i.text.indexOf("movie_still") === 0);

let failures = 0;
function check(ok, msg) { console.log((ok ? "PASS  " : "FAIL  ") + msg); if (!ok) failures++; }

const setMode = (exact) => { find("radiobutton", "Exact match (3D LUT)").value = exact; find("radiobutton", "Editable effects").value = !exact; };
const setPut = (adj) => { find("radiobutton", "on an adjustment layer").value = adj; find("radiobutton", "on the layer").value = !adj; };
const selectOnly = (L) => comp.list.forEach(l => l.selected = (l === L));
// Compare graded stats against the reference via the exported core maths.
const core = {}; vm.runInNewContext(src, core); const C = core.ColorMatchCore;
const grid = (fn) => { const s = []; for (let j = 0; j < 18; j++) for (let i = 0; i < 32; i++) s.push(fn((i + .5) / 32, (j + .5) / 18)); return s; };
const refSamples = C.stripBars(grid(refPixel), 32, 18);
const refStats = C.computeStats(refSamples);
const rawSamples = grid((u, v) => clipPixel(u, v, 5));
const rawStats = C.computeStats(rawSamples);

console.log("\n=== Editable effects mode ===");
setMode(false);
match();
console.log(logBox.text);
check(alerts.length === 0, "no alerts");
check(!comp.list.some(l => l.name.indexOf("__ColorMatch") === 0), "probe layer removed");
check(!project.all.some(i => i.name.indexOf("__ColorMatch") === 0), "temporary reference comp removed");
check(clip.parade.list.map(e => e.name + "=" + e.matchName).join("|") ===
  "ColorMatch Brightness=ADBE Easy Levels2|ColorMatch Levels & Cast=ADBE CHANNEL MIXER|ColorMatch Midtone Tint=ADBE Color Balance 2|ColorMatch Saturation=ADBE Vibrance|ColorMatch Crisp Detail=ADBE Unsharp Mask2",
  "four named grade effects on the clip, in order, then the crisp detail");
{
  const u = clip.parade.list[4];
  check(u && u.v("Amount") === 40 && u.v("Radius") === 1.2 && u.v("Threshold") === 3, "crisp detail: gentle Unsharp Mask (amount 40, radius 1.2, threshold 3)");
  check(project.bitsPerChannel === 16 && /16 bits per channel/.test(logBox.text), "project switched to 16 bits per channel");
}
const diffs = (logBox.text.match(/difference ([\d.]+)/g) || []).map(s => parseFloat(s.split(" ")[1]));
check(diffs.length === 4 && diffs[3] < diffs[0] * 0.5, "difference shrinks over the passes: " + diffs.join(" -> "));
const gradedStats = C.computeStats(grid((u, v) => applyEffects(clipPixel(u, v, 5), clip.parade)));
const effectsGraded = grid((u, v) => applyEffects(clipPixel(u, v, 5), clip.parade));
check(C.statDistance(gradedStats, refStats) < C.statDistance(rawStats, refStats) * 0.5,
  `graded clip is closer to the reference (${C.statDistance(rawStats, refStats).toFixed(3)} -> ${C.statDistance(gradedStats, refStats).toFixed(3)})`);

check(!comp.list.some(l => l.name.indexOf("__ColorMatch measuring copy") === 0), "temporary measuring copy removed");
check(comp.resolutionFactor[0] === 1, "comp resolution restored after measuring");
{
  const i = undoGroups.lastIndexOf("ColorMatch Grader: apply grade");
  check(i !== -1 && undoGroups.slice(i + 1).every(n => n !== "ColorMatch Grader: measuring"), "the grade is applied as one undo step, after all measuring");
}
// The click must return straight away and leave the work to scheduled slices.
undoGroups.length = 0;
find("button", "Match Selected Layer(s)").onClick();
const queuedAfterClick = tasks.length, slices = runTasks();
check(queuedAfterClick === 1 && slices > 5, `click returns at once; work ran in ${slices} separate slices`);
check(find("button", "Match Selected Layer(s)").enabled === true && find("button", "Cancel").enabled === false, "buttons re-enabled after the job");

// Cancel part-way: nothing left behind, clip keeps its previous grade.
const effectsBefore = clip.parade.list.map(e => e.name + e.props.map(p => p.value).join()).join("|");
find("button", "Match Selected Layer(s)").onClick();
runTasks(3);
check(find("button", "Cancel").enabled === true && find("button", "Match Selected Layer(s)").enabled === false, "while running: Cancel on, Match off");
find("button", "Cancel").onClick();
runTasks();
check(/Cancelled/.test(logBox.text), "cancel is reported");
check(!comp.list.some(l => l.name.indexOf("__ColorMatch") === 0) && !project.all.some(i => i.name.indexOf("__ColorMatch") === 0), "cancel leaves no temporary layers or comps");
check(clip.parade.list.map(e => e.name + e.props.map(p => p.value).join()).join("|") === effectsBefore, "cancel leaves the clip's grade untouched");
check(comp.resolutionFactor[0] === 1, "cancel restores the comp resolution");

// 2. Re-run replaces the grade instead of stacking it.
match();
check(clip.parade.list.length === 5, "re-running replaces the old grade (still 4 effects + crisp)");

// 3. Adjustment layer mode.
selectOnly(clip); setPut(true);
match();
const adj = comp.list.find(l => l.adjustmentLayer);
check(!!adj && adj.index === clip.index - 1, "adjustment layer created directly above the clip");
check(clip.parade.list.length === 0 && adj.parade.list.length === 5, "effects moved to the adjustment layer");

// 4. Remove.
selectOnly(adj);
find("button", "Remove Grade").onClick();
check(!comp.list.some(l => l.adjustmentLayer), "Remove Grade deletes the adjustment layer");

// 5. A missing effect gets a substitute.
disabledFx.add("ADBE Vibrance");
selectOnly(clip); setPut(false);
match();
const satFx = clip.parade.list.find(e => e.name === "ColorMatch Saturation");
check(satFx && satFx.matchName === "ADBE HUE SATURATION" && satFx.v("Master Saturation") !== 0,
  "Vibrance missing -> Hue/Saturation used instead (Master Saturation " + (satFx ? Math.round(satFx.v("Master Saturation")) : "?") + ")");
check(/Vibrance isn't available - using Hue\/Saturation/.test(logBox.text), "log says which substitute was used");
disabledFx.clear();

// ---------------------------------------------------------------------------------------------
console.log("\n=== Exact match (3D LUT) mode ===");
const sliced = (a, b) => {   // whole-colour-cloud distance, as in solver-sim.js
  let sd = 99, tot = 0; const D = 48, Q = 40;
  const r2 = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff - 0.5; };
  for (let k = 0; k < D; k++) { let v = [r2(), r2(), r2()]; const n = Math.hypot(...v); v = v.map(x => x / n);
    const pa = a.map(p => p[0]*v[0]+p[1]*v[1]+p[2]*v[2]).sort((x, y) => x - y), pb = b.map(p => p[0]*v[0]+p[1]*v[1]+p[2]*v[2]).sort((x, y) => x - y);
    for (let q = 0; q < Q; q++) { const f = (q + .5) / Q; tot += Math.abs(C.percentile(pa, f) - C.percentile(pb, f)); } }
  return tot / (D * Q); };
setMode(true); setPut(false); selectOnly(clip);
const methodDd = widgets.find(w => w.type === "dropdownlist" && w.items.length && /^Smart/.test(w.items[0].text));
check(methodDd && methodDd.selection && methodDd.selection.index === 0, "method defaults to Smart");
events.length = 0; systemCalls.length = 0;
match();
console.log(logBox.text);
check(alerts.length === 0, "no error alerts");
check(lutPrompts.length === 0, "no 'pick this LUT file' prompt: the LUT is loaded automatically");
check(lastCube && lastCube.startsWith("/Users/me/Documents/ColorMatch LUTs/ColorMatch_my_clip_mov_"), "LUT written to Documents/ColorMatch LUTs (unsaved project): " + lastCube);
check(/powershell\.exe -NoProfile -STA .*-WindowStyle Hidden -File/.test(files["/Users/me/Temp/ColorMatch_autofill.vbs"] || "") &&
  /GetForegroundWindow[\s\S]*'#32770'[\s\S]*AfterFX[\s\S]*SendWait\('\{ENTER\}'\)/.test(files["/Users/me/Temp/ColorMatch_autofill.ps1"] || ""),
  "file-box helper scripts written to the temp folder");
check(systemCalls.some(c => c.indexOf("wscript.exe //B //Nologo") === 0 && c.indexOf('"' + lastCube + '"') !== -1 && /autofill\.stop"$/.test(c)),
  "helper started hidden, with the LUT path and a stop file");
check(events.join(" > ") === "helper started > file box opened > file box answered > helper told to stop",
  "order: helper started, AE's file box answered, then helper stopped (" + events.join(" > ") + ")");
check(/method: Smart/.test(logBox.text), "log says Smart method was used");
check(clip.parade.list.map(e => e.name).join("|") === "ColorMatch Exact Match (LUT)|ColorMatch Crisp Detail", "old editable grade replaced by Apply Color LUT + crisp detail");
const lutGraded = grid((u, v) => applyEffects(clipPixel(u, v, 5), clip.parade));
const wRaw = sliced(rawSamples, refSamples), wEff = sliced(effectsGraded, refSamples), wLut = sliced(lutGraded, refSamples);
check(wLut < wRaw * 0.3, `Smart: whole colour spread vs reference: raw ${wRaw.toFixed(4)}, Smart LUT ${wLut.toFixed(4)} (editable ${wEff.toFixed(4)})`);
const aeCheck = (label, ratio) => {
  const m = /check in AE \(one frame\): difference ([\d.]+) -> ([\d.]+) \(expected ([\d.]+)\)/.exec(logBox.text);
  check(m && Math.abs(+m[2] - +m[3]) < 0.02 && +m[2] < +m[1] * ratio && !/barely changed|differs from/.test(logBox.text),
    label + ": AE's result matches the prediction on the checked frame" + (m ? ` (${m[1]} -> ${m[2]}, expected ${m[3]})` : ""));
};
aeCheck("Smart", 0.3);
check(!comp.list.some(l => l.name.indexOf("__ColorMatch") === 0), "probe layers removed");

// Full method: the closest copy of the whole colour spread.
methodDd.selection = 1;
match();
const fullGraded = grid((u, v) => applyEffects(clipPixel(u, v, 5), clip.parade));
const wFull = sliced(fullGraded, refSamples);
check(/method: Full/.test(logBox.text) && wFull < wEff && wFull < wRaw * 0.25, `Full: whole colour spread raw ${wRaw.toFixed(4)}, editable ${wEff.toFixed(4)}, Full LUT ${wFull.toFixed(4)}`);
aeCheck("Full", 0.2);
methodDd.selection = 0;

// The helper can't answer (e.g. no Accessibility permission on a Mac) -> the check says so.
helperWorks = false;
match();
check(/barely changed: the LUT probably wasn't loaded/.test(logBox.text), "LUT not loaded is detected and explained");
helperWorks = true;

// Auto-fill turned off: the old way (told which file to pick, path on the clipboard).
find("checkbox", "Load the LUT automatically (fill in AE's file box)").value = false;
systemCalls.length = 0;
match();
check(lutPrompts.length === 1 && lutPrompts[0].indexOf(lastCube) !== -1, "auto-fill off: user told which .cube file to pick");
check(systemCalls.some(c => c.indexOf(lastCube) !== -1 && /clip/.test(c)) && !systemCalls.some(c => /wscript/.test(c)), "auto-fill off: path copied to the clipboard, no helper");
cancelLutDialog = true;
match();
check(/barely changed: the LUT probably wasn't loaded/.test(logBox.text), "cancelled file box is detected and explained");
cancelLutDialog = false;
find("checkbox", "Load the LUT automatically (fill in AE's file box)").value = true;

// On a Mac: AppleScript helper run in the background by osascript, plus a one-time note about
// the Accessibility permission it needs.
sandbox.$.os = "Macintosh OS 13.4"; systemCalls.length = 0; alerts.length = 0;
helperWorks = true;
match();
{
  const call = systemCalls.find(c => /^osascript /.test(c));
  check(call && call.indexOf("'" + lastCube + "'") !== -1 && /autofill\.stop' > \/dev\/null 2>&1 &$/.test(call) &&
    /keystroke "g" using \{command down, shift down\}/.test(files["/Users/me/Temp/ColorMatch_autofill.applescript"] || ""),
    "Mac: AppleScript helper started in the background with the LUT path");
  check(alerts.length === 1 && /Accessibility/.test(alerts[0]), "Mac: explains the Accessibility permission once");
  alerts.length = 0; match();
  check(alerts.length === 0, "Mac: ... and only once");
}
sandbox.$.os = "Windows 10"; alerts.length = 0;

// Crisp off: just the LUT.
find("checkbox", "Keep it crisp (HD look: 16-bit colour + fine detail)").value = false;
match();
check(clip.parade.list.map(e => e.name).join("|") === "ColorMatch Exact Match (LUT)", "crisp off: only the LUT effect");
find("checkbox", "Keep it crisp (HD look: 16-bit colour + fine detail)").value = true;

// Exact match on an adjustment layer.
setPut(true); selectOnly(clip);
match();
const adj2 = comp.list.find(l => l.adjustmentLayer);
check(adj2 && adj2.parade.list.length === 2 && adj2.parade.list[0].lut && clip.parade.list.length === 0, "exact match on an adjustment layer");
selectOnly(adj2); find("button", "Remove Grade").onClick();

// Writing files not allowed -> clear message, nothing done.
writePref = 0; alerts.length = 0; setPut(false); selectOnly(clip);
match();
check(alerts.length === 1 && /Allow Scripts to Write Files/.test(alerts[0]), "explains the 'Allow Scripts to Write Files' preference");
writePref = 1; alerts.length = 0;

// ---------------------------------------------------------------------------------------------
console.log("\n=== Upscale ===");
find("checkbox", "After matching, make an upscaled comp:").value = true;   // 4K UHD is the default choice
find("checkbox", "Add it to the Render Queue").value = true;
selectOnly(clip);
match();
const up = project.all.find(i => i instanceof CompItem && /Upscaled/.test(i.name));
check(up && up.name === "Shot 01 - Upscaled 3840x2160" && up.width === 3840 && up.height === 2160, "upscaled comp made: " + (up && up.name));
const upFx = up && up.list[0].parade.list[0];
check(upFx && upFx.matchName === "Detail-preserving Upscale" && upFx.v("Scale") === 200, "Detail-preserving Upscale at 200% (found by display name)");
check(project.renderQueue.queued.includes(up) && up.opened, "added to the Render Queue and opened");
check(clip.parade.list.length === 2, "the original comp is untouched by the upscale");
disabledFx.add("Detail-preserving Upscale");
const upDd = widgets.find(w => w.type === "dropdownlist" && w.items.some(i => i.text === "2x size"));
upDd.selection = 0;   // 2x
find("button", "Upscale Active Comp Now").onClick();
const up2 = project.all.find(i => i instanceof CompItem && i.name === "Shot 01 - Upscaled 3840x2160" && i !== up);
check(up2 && up2.list[0].scale && up2.list[0].scale[0] === 200 && up2.list[0].parade.list.length === 0, "no upscaler -> plain bicubic layer scaling instead");
disabledFx.clear();

// ---------------------------------------------------------------------------------------------
console.log("\n=== Check Effects ===");
logBox.text = "";
find("button", "Check Effects").onClick();
console.log(logBox.text);
check(/Available \(\d+\): .*Levels.*Apply Color LUT/.test(logBox.text) && /Not found/.test(logBox.text), "lists available and missing effects");
check(!project.all.some(i => i.name.indexOf("__ColorMatch") === 0), "temporary comps removed");

process.exit(failures ? 1 : 0);
