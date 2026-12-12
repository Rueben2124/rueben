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
};
class Prop { constructor(name, v) { this.name = name; this.value = v; } setValue(v) { this.value = v; } }
class Effect {
  constructor(parade, mn) { this.parade = parade; this.matchName = mn; this.name = mn; this.props = FX_DEFS[mn].map(([n, v]) => new Prop(n, v)); }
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
  canAddProperty(mn) { return !!FX_DEFS[mn]; }
  addProperty(mn) { const e = new Effect(this, mn); this.list.push(e); return e; }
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
  property(k) { if (k === "ADBE Effect Parade") return this.parade; if (k === "ADBE Text Properties") return this.textProps; return null; }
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
  constructor(name, w, h, pa, dur, fps) { super(name); this.width = w; this.height = h; this.pixelAspect = pa; this.duration = dur;
    this.frameRate = fps; this.frameDuration = 1 / fps; this.list = []; const self = this;
    this.layers = {
      addText(txt) { const L = new AVLayer(self, txt, self.width, self.height, () => [0, 0, 0]); const d = new TextDocProp(self);
        L.textProps = { property: k => k === "ADBE Text Document" ? d : null }; self.list.unshift(L); return L; },
      add(item) { const L = new AVLayer(self, item.name, item.width, item.height, item.pixelFn); L.source = item; self.list.unshift(L); return L; },
      addSolid(col, name, w, h, pa, dur) { const L = new AVLayer(self, name, w, h, () => col); self.list.unshift(L); return L; },
    };
  }
  get numLayers() { return this.list.length; }
  layer(i) { return this.list[i - 1]; }
  get selectedLayers() { return this.list.filter(l => l.selected); }
  remove() { project.all.splice(project.all.indexOf(this), 1); }
}
const project = {
  all: [],
  items: null,
  activeItem: null,
};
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
class Window extends Widget { center() {} show() {} }
const alerts = [];
const sandbox = {
  app: { project, version: "17.0.0", beginUndoGroup() {}, endUndoGroup() {} },
  CompItem, FootageItem, FolderItem, AVLayer, SolidSource, PlaceholderSource, Panel, Window,
  $: { os: "Windows 10" }, writeLn() {}, alert: (m) => { alerts.push(m); console.log("ALERT:", m); },
  File: { openDialog() { return null; } }, Folder: function () {},
};
sandbox.thisPanel = new Panel("panel");
vm.runInNewContext(src.replace(/\}\)\(this\);\s*$/, "})(thisPanel);"), sandbox);

const find = (type, text) => widgets.find(w => w.type === type && w.text === text);
const logBox = widgets.find(w => w.type === "edittext" && w.text.indexOf("ready") !== -1);
const refList = widgets.find(w => w.type === "dropdownlist");
console.log("Reference list:", refList.items.map(i => i.text));
refList.selection = refList.items.findIndex(i => i.text.indexOf("movie_still") === 0);

let failures = 0;
function check(ok, msg) { console.log((ok ? "PASS  " : "FAIL  ") + msg); if (!ok) failures++; }

// 1. Match on the layer.
find("button", "Match Selected Layer(s)").onClick();
console.log(logBox.text);
check(alerts.length === 0, "no alerts");
check(!comp.list.some(l => l.name.indexOf("__ColorMatch") === 0), "probe layer removed");
check(!project.all.some(i => i.name.indexOf("__ColorMatch") === 0), "temporary reference comp removed");
check(clip.parade.list.map(e => e.name).join("|") ===
  "ColorMatch Brightness (Levels)|ColorMatch Levels & Cast (Channel Mixer)|ColorMatch Midtone Tint (Color Balance)|ColorMatch Saturation (Vibrance)",
  "four named effects on the clip, in order");
const diffs = (logBox.text.match(/difference ([\d.]+)/g) || []).map(s => parseFloat(s.split(" ")[1]));
check(diffs.length === 5 && diffs[4] < diffs[0] * 0.5, "difference shrinks over the passes: " + diffs.join(" -> "));
// Compare final graded stats against the reference via the exported core maths.
const core = {}; vm.runInNewContext(src, core); const C = core.ColorMatchCore;
const grid = (fn) => { const s = []; for (let j = 0; j < 9; j++) for (let i = 0; i < 16; i++) s.push(fn((i + .5) / 16, (j + .5) / 9)); return s; };
const refStats = C.computeStats(C.stripBars(grid(refPixel), 16, 9));
const gradedStats = C.computeStats(grid((u, v) => applyEffects(clipPixel(u, v, 5), clip.parade)));
const rawStats = C.computeStats(grid((u, v) => clipPixel(u, v, 5)));
check(C.statDistance(gradedStats, refStats) < C.statDistance(rawStats, refStats) * 0.5,
  `graded clip is closer to the reference (${C.statDistance(rawStats, refStats).toFixed(3)} -> ${C.statDistance(gradedStats, refStats).toFixed(3)})`);

// 2. Re-run replaces the grade instead of stacking it.
find("button", "Match Selected Layer(s)").onClick();
check(clip.parade.list.length === 4, "re-running replaces the old grade (still 4 effects)");

// 3. Adjustment layer mode.
clip.selected = true; comp.list.forEach(l => { if (l !== clip) l.selected = false; });
find("radiobutton", "on an adjustment layer").value = true;
find("radiobutton", "on the layer").value = false;
find("button", "Match Selected Layer(s)").onClick();
const adj = comp.list.find(l => l.adjustmentLayer);
check(!!adj && adj.index === clip.index - 1, "adjustment layer created directly above the clip");
check(clip.parade.list.length === 0 && adj.parade.list.length === 4, "effects moved to the adjustment layer");

// 4. Remove.
comp.list.forEach(l => l.selected = (l === adj));
find("button", "Remove Grade").onClick();
check(!comp.list.some(l => l.adjustmentLayer), "Remove Grade deletes the adjustment layer");

process.exit(failures ? 1 : 0);
