/*
 * ColorMatch Grader  v1.0
 * After Effects 2020 (17.x) and newer  -  ExtendScript / ScriptUI
 *
 * WHAT IT DOES
 *   Pick a reference (a movie still, a frame grab, or a whole video clip). Select one or more
 *   layers in your comp and press "Match". The script measures the colour of the reference and
 *   of your clip, then builds a grade out of After Effects' own built-in effects so your clip
 *   takes on the reference's look:
 *
 *     1. Levels         -> where the midtones sit between black and white (gamma)
 *     2. Channel Mixer  -> black point, white point and colour cast, per channel
 *                          (lifted/teal shadows, warm highlights, crushed blacks, faded whites...)
 *     3. Color Balance  -> midtone tint (with Preserve Luminosity on)
 *     4. Vibrance       -> overall saturation (punchy vs. bleach-bypass vs. black & white)
 *
 *   Every effect is a normal, editable AE effect named "ColorMatch ...", so you can tweak, keyframe
 *   or switch off any part of the grade afterwards. No third-party plug-ins are needed.
 *
 * HOW IT "SEES" PIXELS
 *   ExtendScript cannot read pixels directly, but the expression method sampleImage() can. The
 *   script adds a hidden text layer whose Source Text expression samples a grid of points on the
 *   layer and writes them out as a string of hex colours. The script reads that string back with
 *   valueAtTime(), turns it into statistics, and deletes the helper layer when it is done.
 *
 * HOW IT SOLVES THE GRADE
 *   Both images are reduced to the same statistics:
 *     - black point / white point per channel (3rd / 97th percentile)
 *     - median brightness (luma), and where it sits between the darkest and brightest parts
 *     - average colour of the midtones relative to their brightness (the "tint")
 *     - average chroma (how colourful)
 *   The grade starts neutral. On each "refine pass" the script measures the graded clip (after
 *   the effects), compares it with the reference, and nudges each effect towards the target.
 *   Measuring the real result each pass means it does not need to know exactly how strongly
 *   each effect reacts.
 *   Levels comes *before* the Channel Mixer on purpose: a straight-line remap after the gamma
 *   keeps the midtones in the same place between black and white. So the gamma only decides
 *   that shape and the Mixer only decides the end points, and the two never pull against each other.
 *
 * INSTALL
 *   Dockable panel: copy this file to
 *     Windows: C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\Scripts\ScriptUI Panels\
 *     macOS:   /Applications/Adobe After Effects 2020/Scripts/ScriptUI Panels/
 *   restart AE, then open it from the Window menu.
 *   Or run it once from File > Scripts > Run Script File...
 */

(function ColorMatchGrader(thisObj) {

    // =============================================================================================
    // Settings. Every number the script uses lives here.
    // =============================================================================================
    var SCRIPT_NAME = "ColorMatch Grader";
    var VERSION = "1.0";
    var FX_PREFIX = "ColorMatch ";            // every effect/layer the script makes starts with this
    var PROBE_NAME = "__ColorMatch probe__";  // temporary helper text layer
    var REF_COMP_NAME = "__ColorMatch reference probe__";
    var REF_FOLDER_NAME = "ColorMatch References";
    var ADJ_LAYER_NAME = FX_PREFIX + "Grade";

    var FX = {
        MIXER:    FX_PREFIX + "Levels & Cast (Channel Mixer)",
        LEVELS:   FX_PREFIX + "Brightness (Levels)",
        BALANCE:  FX_PREFIX + "Midtone Tint (Color Balance)",
        VIBRANCE: FX_PREFIX + "Saturation (Vibrance)"
    };

    var CFG = {
        gridX: 16,          // sample columns across the frame (rows follow the aspect ratio)
        gridYMin: 6,
        gridYMax: 16,
        radiusDiv: 6,       // sample radius = cell width / radiusDiv  (small blur against noise)
        loPct: 0.03,        // percentile used as the "black point"
        hiPct: 0.97,        // percentile used as the "white point"
        barLuma: 0.035,     // rows/columns darker than this everywhere count as letterbox bars
        minSamples: 12,     // fewer usable samples than this = something went wrong
        damp: 0.75,         // how far each refine pass moves towards the target (0..1)
        gainMin: 0.25, gainMax: 2.0,      // Channel Mixer gain limits (x100 = percent)
        offsetMin: -1.0, offsetMax: 1.0,  // Channel Mixer constant limits (x100 = percent)
        gammaMin: 0.33, gammaMax: 3.0,    // Levels gamma limits
        tintK0: 300,        // first guess: Color Balance units per 1.0 of tint error
        satK0: 250,         // first guess: Vibrance saturation units per 1.0 of chroma error
        defaultPasses: 5,
        defaultRefFrames: 5,
        defaultClipFrames: 3
    };

    // =============================================================================================
    // Pure maths (no After Effects calls) - statistics and the solver.
    // =============================================================================================

    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

    // Rec.709 brightness of an RGB triplet (0..1).
    function luma(r, g, b) { return 0.2126 * r + 0.7152 * g + 0.0722 * b; }

    function numSort(a, b) { return a - b; }

    // Linear-interpolated percentile of an already sorted array.
    function percentile(sorted, p) {
        var n = sorted.length;
        if (n === 0) { return 0; }
        var x = p * (n - 1), i = Math.floor(x), f = x - i;
        return (i + 1 < n) ? sorted[i] * (1 - f) + sorted[i + 1] * f : sorted[i];
    }

    function zoneMean(list) {
        var s = [0, 0, 0], k, n = list.length;
        if (n === 0) { return null; }
        for (k = 0; k < n; k++) { s[0] += list[k][0]; s[1] += list[k][1]; s[2] += list[k][2]; }
        s[0] /= n; s[1] /= n; s[2] /= n;
        return { rgb: s, luma: luma(s[0], s[1], s[2]), n: n };
    }

    /*
     * Turns a list of [r,g,b] samples (0..1) into the numbers the solver compares:
     *   lo[c], hi[c]   black and white point of each channel
     *   medLuma        median brightness
     *   lumaLo, lumaHi brightness black / white point, midPos = where medLuma sits between them
     *   shadows/mids/highs   average colour of the darkest 25%, middle 50% and brightest 25%
     *   midTint[c]     midtone colour minus midtone brightness (what colour the mids lean to)
     *   chroma         average (max channel - min channel): how colourful the image is
     */
    function computeStats(samples) {
        var n = samples.length, c, k;
        if (n < CFG.minSamples) {
            throw new Error("Only " + n + " usable colour samples were found (need " +
                CFG.minSamples + "). Is the layer visible / opaque at the sampled times?");
        }
        var ch = [[], [], []], L = new Array(n), Ls = new Array(n), chromaSum = 0, mean = [0, 0, 0];
        for (k = 0; k < n; k++) {
            var s = samples[k];
            ch[0].push(s[0]); ch[1].push(s[1]); ch[2].push(s[2]);
            mean[0] += s[0]; mean[1] += s[1]; mean[2] += s[2];
            L[k] = luma(s[0], s[1], s[2]);
            Ls[k] = L[k];
            chromaSum += Math.max(s[0], s[1], s[2]) - Math.min(s[0], s[1], s[2]);
        }
        for (c = 0; c < 3; c++) { ch[c].sort(numSort); mean[c] /= n; }
        Ls.sort(numSort);

        var l25 = percentile(Ls, 0.25), l75 = percentile(Ls, 0.75);
        var sh = [], mid = [], hl = [];
        for (k = 0; k < n; k++) {
            if (L[k] <= l25) { sh.push(samples[k]); }
            if (L[k] >= l75) { hl.push(samples[k]); }
            if (L[k] > l25 && L[k] < l75) { mid.push(samples[k]); }
        }
        if (mid.length === 0) { mid = samples; }   // flat image: everything is "midtone"
        if (sh.length === 0) { sh = samples; }
        if (hl.length === 0) { hl = samples; }

        var mids = zoneMean(mid);
        var st = {
            n: n,
            lo: [percentile(ch[0], CFG.loPct), percentile(ch[1], CFG.loPct), percentile(ch[2], CFG.loPct)],
            hi: [percentile(ch[0], CFG.hiPct), percentile(ch[1], CFG.hiPct), percentile(ch[2], CFG.hiPct)],
            medLuma: percentile(Ls, 0.5),
            lumaLo: percentile(Ls, CFG.loPct),
            lumaHi: percentile(Ls, CFG.hiPct),
            mean: mean,
            shadows: zoneMean(sh),
            mids: mids,
            highs: zoneMean(hl),
            midTint: [mids.rgb[0] - mids.luma, mids.rgb[1] - mids.luma, mids.rgb[2] - mids.luma],
            chroma: chromaSum / n
        };
        var lspan = st.lumaHi - st.lumaLo;
        st.midPos = (lspan > 0.01) ? clamp((st.medLuma - st.lumaLo) / lspan, 0, 1) : 0.5;
        return st;
    }

    /*
     * Removes letterbox / pillarbox bars from one sampled frame, so the black bars of a
     * 2.39:1 movie still don't get mistaken for "this film has deep blacks".
     * cells: array (row by row, nx * ny) of [r,g,b] or null for transparent samples.
     * Returns the list of usable samples.
     */
    function stripBars(cells, nx, ny) {
        function dark(i, j) {
            var s = cells[j * nx + i];
            return !s || luma(s[0], s[1], s[2]) < CFG.barLuma;
        }
        function rowDark(j, i0, i1) { for (var i = i0; i <= i1; i++) { if (!dark(i, j)) { return false; } } return true; }
        function colDark(i, j0, j1) { for (var j = j0; j <= j1; j++) { if (!dark(i, j)) { return false; } } return true; }

        var top = 0, bottom = ny - 1, left = 0, right = nx - 1;
        while (top <= bottom && rowDark(top, 0, nx - 1)) { top++; }
        while (bottom >= top && rowDark(bottom, 0, nx - 1)) { bottom--; }
        if (bottom - top + 1 < ny * 0.4) { top = 0; bottom = ny - 1; }        // a dark shot, not bars
        while (left <= right && colDark(left, top, bottom)) { left++; }
        while (right >= left && colDark(right, top, bottom)) { right--; }
        if (right - left + 1 < nx * 0.4) { left = 0; right = nx - 1; }

        var out = [];
        for (var j = top; j <= bottom; j++) {
            for (var i = left; i <= right; i++) {
                var s = cells[j * nx + i];
                if (s) { out.push(s); }
            }
        }
        return out;
    }

    // Parses the probe's output: 6 hex digits per sample, "xxxxxx" for a transparent sample.
    function parseProbeString(str, count) {
        var cells = [], k;
        for (k = 0; k < count; k++) {
            var chunk = str.substr(k * 6, 6);
            if (chunk.length < 6 || chunk === "xxxxxx") { cells.push(null); continue; }
            var r = parseInt(chunk.substr(0, 2), 16), g = parseInt(chunk.substr(2, 2), 16),
                b = parseInt(chunk.substr(4, 2), 16);
            if (isNaN(r) || isNaN(g) || isNaN(b)) { cells.push(null); continue; }
            cells.push([r / 255, g / 255, b / 255]);
        }
        return cells;
    }

    // The grade, in plain numbers. Identity = no change.
    function identityParams() {
        return {
            gain: [1, 1, 1],        // Channel Mixer Red-Red / Green-Green / Blue-Blue (1 = 100%)
            offset: [0, 0, 0],      // Channel Mixer Red-Const / Green-Const / Blue-Const (1 = 100%)
            gamma: 1,               // Levels gamma
            tint: [0, 0, 0],        // Color Balance midtone red / green / blue (-100..100)
            saturation: 0           // Vibrance saturation (-100..100)
        };
    }

    function copyParams(p) {
        return {
            gain: [p.gain[0], p.gain[1], p.gain[2]],
            offset: [p.offset[0], p.offset[1], p.offset[2]],
            gamma: p.gamma,
            tint: [p.tint[0], p.tint[1], p.tint[2]],
            saturation: p.saturation
        };
    }

    // Mixes a solved grade with "no grade" - the Strength slider.
    function blendParams(p, s) {
        var o = copyParams(p), c;
        for (c = 0; c < 3; c++) {
            o.gain[c] = 1 + s * (p.gain[c] - 1);
            o.offset[c] = s * p.offset[c];
            o.tint[c] = s * p.tint[c];
        }
        o.gamma = Math.pow(p.gamma, s);
        o.saturation = s * p.saturation;
        return o;
    }

    /*
     * A one-knob controller. Each pass it moves its value by k * error. It also learns k from
     * what actually happened last pass (value change / measured change), so it adapts to how
     * strongly the real AE effect responds. k keeps its sign and stays within 1/4x..4x of the
     * first guess, so one noisy measurement cannot send it off the rails.
     */
    function Knob(k0, lo, hi) {
        this.k0 = k0; this.k = k0; this.v = 0; this.lo = lo; this.hi = hi;
        this.prevV = null; this.prevM = null;
    }
    Knob.prototype.step = function (measured, target, damp) {
        if (this.prevV !== null) {
            var dv = this.v - this.prevV, dm = measured - this.prevM;
            if (Math.abs(dv) > 0.5 && dv * dm > 0 && Math.abs(dm) > 1e-4) {
                var est = clamp(dv / dm, this.k0 / 4, this.k0 * 4);
                this.k = Math.sqrt(this.k * est);       // geometric smoothing
            }
        }
        this.prevV = this.v; this.prevM = measured;
        this.v = clamp(this.v + damp * this.k * (target - measured), this.lo, this.hi);
    };

    /*
     * The solver. update(current) takes the stats of the clip as it looks *with the current
     * grade applied* and moves the grade one step closer to the reference.
     */
    function createSolver(ref, opts) {
        var P = identityParams();
        var tintKnobs = [new Knob(CFG.tintK0, -100, 100), new Knob(CFG.tintK0, -100, 100),
                         new Knob(CFG.tintK0, -100, 100)];
        var satKnob = new Knob(CFG.satK0, -100, 100);
        var damp = CFG.damp;

        // Predicts a measured output value v of channel c if the Levels gamma changed from
        // gOld to gNew, by undoing the Mixer (v = gain * x + offset) and the old gamma.
        function regamma(v, c, gOld, gNew) {
            if (gOld === gNew || P.gain[c] <= 0) { return v; }
            var x = clamp((v - P.offset[c]) / P.gain[c], 0, 1);      // Levels output
            var x2 = Math.pow(Math.pow(x, gOld), 1 / gNew);          // same input, new gamma
            return P.gain[c] * x2 + P.offset[c];
        }

        function update(cur) {
            var c;
            // 1. Midtone brightness (Levels gamma, first in the stack). Levels output =
            //    input^(1/gamma), so the gamma that moves a value m to t is gamma * ln(m)/ln(t).
            //    With the Mixer also on, the value matched is the median's *position* between the
            //    black and white points, because the Mixer after it sets the end points.
            //    Otherwise it's the plain median brightness.
            var gOld = P.gamma;
            if (opts.matchBrightness) {
                var mc, mr;
                if (opts.matchLevels) { mc = cur.midPos; mr = ref.midPos; }
                else { mc = cur.medLuma; mr = ref.medLuma; }
                mc = clamp(mc, 0.02, 0.98); mr = clamp(mr, 0.02, 0.98);
                P.gamma = clamp(P.gamma * Math.pow(Math.log(mc) / Math.log(mr), damp),
                    CFG.gammaMin, CFG.gammaMax);
            }
            // 2. Black/white point per channel (Channel Mixer): compose a straight-line correction
            //    into the Mixer so the clip's [lo, hi] lands (part of the way) on the reference's.
            //    The gamma may have just changed, so first predict where lo / hi will be with
            //    the new gamma (both formulas are known), then correct from there.
            if (opts.matchLevels) {
                for (c = 0; c < 3; c++) {
                    var cLo = regamma(cur.lo[c], c, gOld, P.gamma), cHi = regamma(cur.hi[c], c, gOld, P.gamma);
                    var span = cHi - cLo;
                    if (span < 0.02) { continue; }     // flat channel: nothing to stretch
                    var loT = cLo + damp * (ref.lo[c] - cLo);
                    var hiT = cHi + damp * (ref.hi[c] - cHi);
                    var a = clamp((hiT - loT) / span, 0.5, 2.0);
                    var b = loT - a * cLo;
                    P.gain[c] = clamp(a * P.gain[c], CFG.gainMin, CFG.gainMax);
                    P.offset[c] = clamp(a * P.offset[c] + b, CFG.offsetMin, CFG.offsetMax);
                }
            }
            // 3. Midtone tint: push each Color Balance midtone slider until the clip's mids lean
            //    the same way as the reference's mids.
            if (opts.matchTint) {
                for (c = 0; c < 3; c++) {
                    tintKnobs[c].step(cur.midTint[c], ref.midTint[c], damp);
                    P.tint[c] = tintKnobs[c].v;
                }
            }
            // 4. Saturation.
            if (opts.matchSaturation) {
                satKnob.step(cur.chroma, ref.chroma, damp);
                P.saturation = satKnob.v;
            }
        }

        return { params: P, update: update };
    }

    // How far apart two sets of stats are (for the report). Lower is better.
    function statDistance(a, b) {
        var d = 0, c;
        for (c = 0; c < 3; c++) {
            d += Math.abs(a.lo[c] - b.lo[c]) + Math.abs(a.hi[c] - b.hi[c]) +
                2 * Math.abs(a.midTint[c] - b.midTint[c]);
        }
        d += 2 * Math.abs(a.medLuma - b.medLuma) + 2 * Math.abs(a.chroma - b.chroma);
        return d;
    }

    // ---------------------------------------------------------------------------------------------
    // Outside After Effects (e.g. the Node test harness) export the maths and stop here.
    // ---------------------------------------------------------------------------------------------
    if (typeof app === "undefined" || typeof CompItem === "undefined") {
        thisObj.ColorMatchCore = {
            CFG: CFG, luma: luma, percentile: percentile, computeStats: computeStats,
            stripBars: stripBars, parseProbeString: parseProbeString, identityParams: identityParams,
            blendParams: blendParams, createSolver: createSolver, statDistance: statDistance
        };
        return;
    }

    // =============================================================================================
    // After Effects side: sampling pixels, applying effects.
    // =============================================================================================

    function fmt(v, d) { var m = Math.pow(10, (d === undefined) ? 2 : d); return String(Math.round(v * m) / m); }
    function fmt3(a, d) { return fmt(a[0], d) + " / " + fmt(a[1], d) + " / " + fmt(a[2], d); }

    function effectsOf(layer) { return layer.property("ADBE Effect Parade"); }

    function findEffect(layer, name) {
        var fx = effectsOf(layer), i;
        for (i = 1; i <= fx.numProperties; i++) {
            if (fx.property(i).name === name) { return fx.property(i); }
        }
        return null;
    }

    // NOTE: adding or removing an effect invalidates other effect objects in AE scripting,
    // so the script always looks effects up again by name instead of keeping references.
    function addEffect(layer, matchName, name) {
        var fx = effectsOf(layer);
        if (!fx.canAddProperty(matchName)) {
            throw new Error("This copy of After Effects can't add the effect '" + matchName + "'.");
        }
        var e = fx.addProperty(matchName);
        e.name = name;
        return e;
    }

    function removeOurEffects(layer) {
        var i;
        for (i = effectsOf(layer).numProperties; i >= 1; i--) {
            var e = effectsOf(layer).property(i);
            if (e.name.indexOf(FX_PREFIX) === 0) { e.remove(); }
        }
    }

    // Finds an effect property by match name, then English display name, then index, so it also
    // works in non-English versions of AE.
    function getProp(effect, matchName, name, index) {
        var p = null;
        try { p = effect.property(matchName); } catch (e1) { p = null; }
        if (!p) { try { p = effect.property(name); } catch (e2) { p = null; } }
        if (!p && index) { try { p = effect.property(index); } catch (e3) { p = null; } }
        return p;
    }

    function setProp(effect, matchName, name, index, value) {
        var p = getProp(effect, matchName, name, index);
        if (!p) { throw new Error("Couldn't find '" + name + "' on effect '" + effect.name + "'."); }
        p.setValue(value);
    }

    // Adds the effects the chosen options need, in a fixed order, all set to "no change".
    function createGradeEffects(layer, opts) {
        if (opts.matchBrightness) { addEffect(layer, "ADBE Easy Levels2", FX.LEVELS); }
        if (opts.matchLevels) { addEffect(layer, "ADBE CHANNEL MIXER", FX.MIXER); }
        if (opts.matchTint) {
            addEffect(layer, "ADBE Color Balance 2", FX.BALANCE);
            var cb = findEffect(layer, FX.BALANCE);
            setProp(cb, "ADBE Color Balance 2-0010", "Preserve Luminosity", 10, 1);
        }
        if (opts.matchSaturation) { addEffect(layer, "ADBE Vibrance", FX.VIBRANCE); }
    }

    // Writes a set of grade numbers into the effects on a layer.
    function applyParams(layer, P, opts) {
        var e;
        if (opts.matchLevels && (e = findEffect(layer, FX.MIXER))) {
            setProp(e, "ADBE CHANNEL MIXER-0001", "Red-Red", 1, P.gain[0] * 100);
            setProp(e, "ADBE CHANNEL MIXER-0004", "Red-Const", 4, P.offset[0] * 100);
            setProp(e, "ADBE CHANNEL MIXER-0006", "Green-Green", 6, P.gain[1] * 100);
            setProp(e, "ADBE CHANNEL MIXER-0008", "Green-Const", 8, P.offset[1] * 100);
            setProp(e, "ADBE CHANNEL MIXER-0011", "Blue-Blue", 11, P.gain[2] * 100);
            setProp(e, "ADBE CHANNEL MIXER-0012", "Blue-Const", 12, P.offset[2] * 100);
        }
        if (opts.matchBrightness && (e = findEffect(layer, FX.LEVELS))) {
            setProp(e, "ADBE Easy Levels2-0005", "Gamma", 5, P.gamma);
        }
        if (opts.matchTint && (e = findEffect(layer, FX.BALANCE))) {
            setProp(e, "ADBE Color Balance 2-0004", "Midtone Red Balance", 4, P.tint[0]);
            setProp(e, "ADBE Color Balance 2-0005", "Midtone Green Balance", 5, P.tint[1]);
            setProp(e, "ADBE Color Balance 2-0006", "Midtone Blue Balance", 6, P.tint[2]);
        }
        if (opts.matchSaturation && (e = findEffect(layer, FX.VIBRANCE))) {
            setProp(e, "ADBE Vibrance-0002", "Saturation", 2, P.saturation);
        }
    }

    // ---------------------------------------------------------------------------------------------
    // The probe: a hidden text layer whose expression reads pixels with sampleImage().
    // ---------------------------------------------------------------------------------------------
    function Probe(comp, layer) {
        this.comp = comp;
        this.layer = layer;
        this.count = 0;
        this.text = comp.layers.addText("ColorMatch");
        this.text.name = PROBE_NAME;
        this.text.enabled = false;
        this.text.guideLayer = true;
        var w = layer.width, h = layer.height;
        this.nx = CFG.gridX;
        this.ny = clamp(Math.round(CFG.gridX * h / w), CFG.gridYMin, CFG.gridYMax);
        this.radius = Math.max(1, (w / this.nx) / CFG.radiusDiv);
        this.radiusY = Math.max(1, (h / this.ny) / CFG.radiusDiv);
    }

    // Returns the usable samples of one frame (comp time t), letterbox bars removed.
    // postEffect = true samples the layer *after* its effects (masks + effects, incl. our grade).
    Probe.prototype.sampleFrame = function (t) {
        var L = this.layer, idx = L.index;   // index looked up fresh: adding layers shifts it
        var expr =
            "var L=thisComp.layer(" + idx + ");" +
            "var w=" + L.width + ",h=" + L.height + ",nx=" + this.nx + ",ny=" + this.ny + ";" +
            "var r=[" + this.radius + "," + this.radiusY + "],t=" + t + ",o=[];" +
            "function hx(v){v=Math.round(Math.max(0,Math.min(1,v))*255);return (v<16?'0':'')+v.toString(16);}" +
            "for(var j=0;j<ny;j++){for(var i=0;i<nx;i++){" +
            "var c=L.sampleImage([(i+0.5)*w/nx,(j+0.5)*h/ny],r,true,t);" +
            "o.push(c[3]<0.5?'xxxxxx':hx(c[0])+hx(c[1])+hx(c[2]));}}" +
            "o.join('');" +
            "/*" + (this.count++) + "*/";   // changing the text forces a fresh evaluation
        var src = this.text.property("ADBE Text Properties").property("ADBE Text Document");
        src.expression = expr;
        var doc = src.valueAtTime(t, false);
        if (src.expressionError && src.expressionError !== "") {
            throw new Error("Pixel-sampling expression failed: " + src.expressionError);
        }
        var cells = parseProbeString(String(doc.text), this.nx * this.ny);
        return stripBars(cells, this.nx, this.ny);
    };

    Probe.prototype.sampleTimes = function (times) {
        var all = [], k, j;
        for (k = 0; k < times.length; k++) {
            var s = this.sampleFrame(times[k]);
            for (j = 0; j < s.length; j++) { all.push(s[j]); }
        }
        return all;
    };

    Probe.prototype.remove = function () {
        try { this.text.remove(); } catch (e) { /* already gone */ }
    };

    function snapToFrame(t, frameDuration) {
        return Math.floor(t / frameDuration + 1e-6) * frameDuration;
    }

    function isStill(item) {
        try { return item instanceof FootageItem && item.mainSource.isStill; } catch (e) { return false; }
    }

    // ---------------------------------------------------------------------------------------------
    // Reference analysis (cached so re-running on more shots is quick).
    // ---------------------------------------------------------------------------------------------
    var refCache = { id: null, frames: null, stats: null };

    function analyzeReference(item, nFrames) {
        if (refCache.id === item.id && refCache.frames === nFrames && refCache.stats) {
            return refCache.stats;
        }
        var still = isStill(item);
        var fps = (item.frameRate && item.frameRate > 0) ? item.frameRate : 24;
        var dur = (!still && item.duration > 0) ? item.duration : 1;
        var comp = app.project.items.addComp(REF_COMP_NAME, item.width, item.height,
            item.pixelAspect || 1, dur, fps);
        var stats;
        try {
            var lyr = comp.layers.add(item);
            lyr.startTime = 0;
            var probe = new Probe(comp, lyr);
            var times = [], k, n = still ? 1 : Math.max(1, nFrames);
            for (k = 0; k < n; k++) {
                times.push(snapToFrame(dur * (k + 0.5) / n, comp.frameDuration));
            }
            stats = computeStats(probe.sampleTimes(times));
            probe.remove();
        } finally {
            comp.remove();
        }
        refCache = { id: item.id, frames: nFrames, stats: stats };
        return stats;
    }

    // Times (comp time) at which to look at a clip: spread across its visible range.
    function clipTimes(comp, layer, n) {
        var a = Math.max(layer.inPoint, 0), b = Math.min(layer.outPoint, comp.duration);
        if (b <= a) { b = a + comp.frameDuration; }
        if (layer.source && isStill(layer.source)) { n = 1; }
        var times = [], k;
        for (k = 0; k < n; k++) {
            var t = snapToFrame(a + (b - a) * (k + 0.5) / n, comp.frameDuration);
            times.push(clamp(t, a, Math.max(a, b - comp.frameDuration)));
        }
        return times;
    }

    function makeAdjustmentLayer(comp, target) {
        var adj = comp.layers.addSolid([1, 1, 1], ADJ_LAYER_NAME + " - " + target.name,
            comp.width, comp.height, comp.pixelAspect, comp.duration);
        adj.adjustmentLayer = true;
        adj.label = 9;   // green, easy to spot
        adj.moveBefore(target);
        adj.startTime = 0;
        adj.inPoint = target.inPoint;
        adj.outPoint = target.outPoint;
        return adj;
    }

    // ---------------------------------------------------------------------------------------------
    // Match one layer to the reference.
    // ---------------------------------------------------------------------------------------------
    function matchLayer(comp, layer, ref, opts, log) {
        removeOurEffects(layer);                      // re-running replaces the old grade
        var solver = createSolver(ref, opts);
        var probe = new Probe(comp, layer);
        var before, after, finalParams, pass;
        try {
            createGradeEffects(layer, opts);
            applyParams(layer, solver.params, opts);
            var times = clipTimes(comp, layer, opts.clipFrames);
            for (pass = 0; pass <= opts.passes; pass++) {
                var cur = computeStats(probe.sampleTimes(times));
                if (pass === 0) { before = cur; }
                after = cur;
                if (pass === opts.passes) { break; }
                solver.update(cur);
                applyParams(layer, solver.params, opts);
                log("   pass " + (pass + 1) + "/" + opts.passes + "  difference " +
                    fmt(statDistance(cur, ref), 3));
            }
        } finally {
            probe.remove();
        }

        finalParams = blendParams(solver.params, opts.strength);
        var target = layer;
        if (opts.useAdjustmentLayer) {
            removeOurEffects(layer);
            target = makeAdjustmentLayer(comp, layer);
            createGradeEffects(target, opts);
        }
        applyParams(target, finalParams, opts);

        log("   before: black " + fmt3(before.lo) + "  white " + fmt3(before.hi) +
            "  mid " + fmt(before.medLuma) + "  chroma " + fmt(before.chroma, 3));
        log("   after : black " + fmt3(after.lo) + "  white " + fmt3(after.hi) +
            "  mid " + fmt(after.medLuma) + "  chroma " + fmt(after.chroma, 3) +
            "  (at 100% strength)");
        log("   grade : gain " + fmt3([finalParams.gain[0] * 100, finalParams.gain[1] * 100,
            finalParams.gain[2] * 100], 0) + "%  const " + fmt3([finalParams.offset[0] * 100,
            finalParams.offset[1] * 100, finalParams.offset[2] * 100], 1) + "%  gamma " +
            fmt(finalParams.gamma) + "  tint " + fmt3(finalParams.tint, 0) + "  sat " +
            fmt(finalParams.saturation, 0));
        return target;
    }

    // ---------------------------------------------------------------------------------------------
    // Project helpers.
    // ---------------------------------------------------------------------------------------------
    function isUsableReference(item) {
        if (item instanceof CompItem) {
            return item.name !== REF_COMP_NAME;
        }
        if (item instanceof FootageItem) {
            try {
                if (item.mainSource instanceof SolidSource) { return false; }
                if (item.mainSource instanceof PlaceholderSource) { return false; }
            } catch (e) { return false; }
            return item.hasVideo;
        }
        return false;
    }

    function getRefFolder() {
        var i, items = app.project.items;
        for (i = 1; i <= items.length; i++) {
            if (items[i] instanceof FolderItem && items[i].name === REF_FOLDER_NAME) { return items[i]; }
        }
        return items.addFolder(REF_FOLDER_NAME);
    }

    function importReferenceFile(file) {
        var io = new ImportOptions(file);
        if (io.canImportAs(ImportAsType.FOOTAGE)) { io.importAs = ImportAsType.FOOTAGE; }
        io.sequence = false;
        var item = app.project.importFile(io);
        try { item.parentFolder = getRefFolder(); } catch (e) { /* leave it at the root */ }
        return item;
    }

    function mediaFilter() {
        var exts = "jpg;jpeg;png;tif;tiff;psd;bmp;gif;exr;dpx;tga;mov;mp4;m4v;avi;mxf;mpg;mpeg;wmv;webm";
        if ($.os.indexOf("Windows") !== -1) {
            return "Images & video:*." + exts.split(";").join(";*.") + ",All files:*.*";
        }
        var re = new RegExp("\\.(" + exts.split(";").join("|") + ")$", "i");
        return function (f) { return (f instanceof Folder) || re.test(f.name); };
    }

    // =============================================================================================
    // User interface.
    // =============================================================================================
    function buildUI(host) {
        var win = (host instanceof Panel) ? host :
            new Window("palette", SCRIPT_NAME + " " + VERSION, undefined, { resizeable: true });
        win.orientation = "column";
        win.alignChildren = ["fill", "top"];
        win.spacing = 6;
        win.margins = 10;

        // --- 1. Reference -------------------------------------------------------------------
        var refPanel = win.add("panel", undefined, "1. Reference look (movie still or clip)");
        refPanel.alignChildren = ["fill", "top"];
        refPanel.margins = [10, 14, 10, 8];
        var refRow = refPanel.add("group");
        refRow.alignChildren = ["fill", "center"];
        var refList = refRow.add("dropdownlist", undefined, []);
        refList.preferredSize.width = 190;
        refList.helpTip = "Footage or comps already in your project. Use Browse to import a new still or clip.";
        var browseBtn = refRow.add("button", undefined, "Browse...");
        browseBtn.preferredSize.width = 70;
        var refreshBtn = refRow.add("button", undefined, "Refresh");
        refreshBtn.preferredSize.width = 60;

        var swatchRow = refPanel.add("group");
        swatchRow.add("statictext", undefined, "Look:");
        var swatches = [];
        var swatchNames = ["Shadows", "Midtones", "Highlights"];
        for (var s = 0; s < 3; s++) {
            var sw = swatchRow.add("group");   // groups take a background colour on Win and Mac
            sw.preferredSize = [46, 18];
            sw.helpTip = swatchNames[s] + " colour of the reference (filled in after analysing).";
            swatches.push(sw);
        }
        var swatchLabel = swatchRow.add("statictext", undefined, "(not analysed yet)");
        swatchLabel.preferredSize.width = 140;

        var refFramesRow = refPanel.add("group");
        refFramesRow.add("statictext", undefined, "Frames to study in a reference video:");
        var refFramesEt = refFramesRow.add("edittext", undefined, String(CFG.defaultRefFrames));
        refFramesEt.characters = 4;

        // --- 2. Options ---------------------------------------------------------------------
        var optPanel = win.add("panel", undefined, "2. What to copy");
        optPanel.alignChildren = ["left", "top"];
        optPanel.margins = [10, 14, 10, 8];
        var cbBright = optPanel.add("checkbox", undefined, "Midtone brightness  (Levels gamma)");
        var cbLevels = optPanel.add("checkbox", undefined, "Black / white points + colour cast  (Channel Mixer)");
        var cbTint = optPanel.add("checkbox", undefined, "Midtone tint  (Color Balance)");
        var cbSat = optPanel.add("checkbox", undefined, "Saturation  (Vibrance)");
        cbLevels.value = cbBright.value = cbTint.value = cbSat.value = true;

        var strRow = optPanel.add("group");
        strRow.add("statictext", undefined, "Strength:");
        var strSlider = strRow.add("slider", undefined, 100, 0, 100);
        strSlider.preferredSize.width = 150;
        var strEt = strRow.add("edittext", undefined, "100");
        strEt.characters = 4;
        strRow.add("statictext", undefined, "%");
        strSlider.onChanging = function () { strEt.text = String(Math.round(strSlider.value)); };
        strEt.onChange = function () {
            var v = clamp(parseFloat(strEt.text) || 0, 0, 100);
            strEt.text = String(v); strSlider.value = v;
        };

        var numRow = optPanel.add("group");
        numRow.add("statictext", undefined, "Refine passes:");
        var passesEt = numRow.add("edittext", undefined, String(CFG.defaultPasses));
        passesEt.characters = 3;
        passesEt.helpTip = "More passes = closer match, slower. 0 = just measure, no grade. 3-6 is plenty.";
        numRow.add("statictext", undefined, "  Clip frames:");
        var clipFramesEt = numRow.add("edittext", undefined, String(CFG.defaultClipFrames));
        clipFramesEt.characters = 3;
        clipFramesEt.helpTip = "How many frames across each selected clip are measured.";

        var putRow = optPanel.add("group");
        putRow.add("statictext", undefined, "Put the grade:");
        var rbOnLayer = putRow.add("radiobutton", undefined, "on the layer");
        var rbAdj = putRow.add("radiobutton", undefined, "on an adjustment layer");
        rbOnLayer.value = true;
        rbAdj.helpTip = "Adds a trimmed adjustment layer above each clip. Note it also affects any layer under it.";

        // --- 3. Go --------------------------------------------------------------------------
        var goRow = win.add("group");
        goRow.alignChildren = ["fill", "center"];
        var matchBtn = goRow.add("button", undefined, "Match Selected Layer(s)");
        var removeBtn = goRow.add("button", undefined, "Remove Grade");
        removeBtn.helpTip = "Removes ColorMatch effects from the selected layers, or deletes a selected ColorMatch adjustment layer.";

        var logBox = win.add("edittext", undefined, "", { multiline: true, readonly: true, scrolling: true });
        logBox.preferredSize = [380, 150];
        logBox.alignment = ["fill", "fill"];

        // --- behaviour ----------------------------------------------------------------------
        var refItems = [];

        function log(line) {
            logBox.text += line + "\n";
            try { writeLn(line); } catch (e2) { /* Info panel not available */ }
            try { if (win.update) { win.update(); } } catch (e3) { /* panels can't update */ }
        }

        function fillRefList(selectItem) {
            var keepId = selectItem ? selectItem.id :
                (refList.selection ? refItems[refList.selection.index].id : null);
            refList.removeAll();
            refItems = [];
            var i, items = app.project.items, pick = null;
            for (i = 1; i <= items.length; i++) {
                var it = items[i];
                if (!isUsableReference(it)) { continue; }
                var kind = (it instanceof CompItem) ? "comp" : (isStill(it) ? "still" : "video");
                refList.add("item", it.name + "  [" + kind + "]");
                refItems.push(it);
                if (it.id === keepId) { pick = refItems.length - 1; }
            }
            if (refItems.length === 0) { refList.add("item", "(no footage yet - use Browse)"); }
            refList.selection = (pick !== null) ? pick : 0;
        }

        function showSwatches(st) {
            var zones = [st.shadows, st.mids, st.highs];
            for (var k = 0; k < 3; k++) {
                var g = swatches[k].graphics;
                var c = zones[k].rgb;
                g.backgroundColor = g.newBrush(g.BrushType.SOLID_COLOR, [c[0], c[1], c[2], 1]);
            }
            swatchLabel.text = "mid " + fmt(st.medLuma) + "  chroma " + fmt(st.chroma, 3);
            try { win.layout.layout(true); } catch (e) { /* ignore */ }
        }

        function readInt(et, def, lo, hi) {
            var v = parseInt(et.text, 10);
            if (isNaN(v)) { v = def; }
            v = clamp(v, lo, hi);
            et.text = String(v);
            return v;
        }

        refList.onChange = function () { swatchLabel.text = "(not analysed yet)"; };
        refreshBtn.onClick = function () { fillRefList(null); };

        browseBtn.onClick = function () {
            var f = File.openDialog("Choose a movie still or a video clip to copy the look from",
                mediaFilter(), false);
            if (!f) { return; }
            app.beginUndoGroup(SCRIPT_NAME + ": import reference");
            try {
                var item = importReferenceFile(f);
                fillRefList(item);
                log("Imported reference: " + item.name);
            } catch (e) {
                alert("Couldn't import that file:\n" + e.toString() +
                    "\n\nTry importing it into the project yourself (File > Import), then press " +
                    "Refresh and pick it from the list.", SCRIPT_NAME);
            } finally {
                app.endUndoGroup();
            }
        };

        matchBtn.onClick = function () {
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) {
                alert("Open a composition and select the layer(s) you want to grade.", SCRIPT_NAME);
                return;
            }
            var sel = comp.selectedLayers, layers = [], i;
            for (i = 0; i < sel.length; i++) {
                var L = sel[i];
                if (!(L instanceof AVLayer) || L.adjustmentLayer || L.name === PROBE_NAME) { continue; }
                if (L.name.indexOf(ADJ_LAYER_NAME) === 0) { continue; }
                layers.push(L);
            }
            if (layers.length === 0) {
                alert("Select at least one footage, comp or solid layer to grade " +
                    "(not an adjustment, camera or light layer).", SCRIPT_NAME);
                return;
            }
            if (refItems.length === 0 || !refList.selection) {
                alert("Choose a reference first (Browse... to import a movie still or clip).", SCRIPT_NAME);
                return;
            }
            var ref = refItems[refList.selection.index];
            try { var refName = ref.name; } catch (eGone) {
                alert("That reference was removed from the project. Press Refresh.", SCRIPT_NAME);
                return;
            }
            var opts = {
                matchLevels: cbLevels.value,
                matchBrightness: cbBright.value,
                matchTint: cbTint.value,
                matchSaturation: cbSat.value,
                strength: clamp(strSlider.value / 100, 0, 1),
                passes: readInt(passesEt, CFG.defaultPasses, 0, 12),
                clipFrames: readInt(clipFramesEt, CFG.defaultClipFrames, 1, 12),
                refFrames: readInt(refFramesEt, CFG.defaultRefFrames, 1, 24),
                useAdjustmentLayer: rbAdj.value
            };
            if (!(opts.matchLevels || opts.matchBrightness || opts.matchTint || opts.matchSaturation)) {
                alert("Tick at least one thing to copy.", SCRIPT_NAME);
                return;
            }

            logBox.text = "";
            var t0 = new Date().getTime();
            app.beginUndoGroup(SCRIPT_NAME + ": match grade");
            try {
                log("Analysing reference '" + refName + "'...");
                var refStats = analyzeReference(ref, opts.refFrames);
                showSwatches(refStats);
                log("   reference: black " + fmt3(refStats.lo) + "  white " + fmt3(refStats.hi) +
                    "  mid " + fmt(refStats.medLuma) + "  chroma " + fmt(refStats.chroma, 3) +
                    "  (" + refStats.n + " samples)");
                var made = [];
                for (i = 0; i < layers.length; i++) {
                    log("Matching '" + layers[i].name + "' (" + (i + 1) + "/" + layers.length + ")...");
                    made.push(matchLayer(comp, layers[i], refStats, opts, log));
                }
                for (i = 1; i <= comp.numLayers; i++) { comp.layer(i).selected = false; }
                for (i = 0; i < made.length; i++) { made[i].selected = true; }
                log("Done in " + fmt((new Date().getTime() - t0) / 1000, 1) + " s. " +
                    "Tweak the 'ColorMatch' effects in the Effect Controls panel if you like.");
            } catch (e) {
                log("ERROR: " + e.toString() + (e.line ? " (line " + e.line + ")" : ""));
                alert("Something went wrong:\n" + e.toString(), SCRIPT_NAME);
            } finally {
                app.endUndoGroup();
            }
        };

        removeBtn.onClick = function () {
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) { return; }
            var sel = comp.selectedLayers, i, n = 0;
            app.beginUndoGroup(SCRIPT_NAME + ": remove grade");
            try {
                for (i = 0; i < sel.length; i++) {
                    if (sel[i].adjustmentLayer && sel[i].name.indexOf(ADJ_LAYER_NAME) === 0) {
                        sel[i].remove(); n++;
                    } else if (sel[i] instanceof AVLayer) {
                        removeOurEffects(sel[i]); n++;
                    }
                }
            } finally {
                app.endUndoGroup();
            }
            log("Removed the ColorMatch grade from " + n + " layer(s).");
        };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        fillRefList(null);
        log(SCRIPT_NAME + " " + VERSION + " ready. 1) pick a reference  2) select layer(s)  3) Match.");
        if (parseFloat(app.version) < 17) {
            log("Note: written for After Effects 2020 (17.0) or newer; you are on " + app.version + ".");
        }

        win.layout.layout(true);
        win.layout.resize();
        if (win instanceof Window) { win.center(); win.show(); }
        return win;
    }

    buildUI(thisObj);

})(this);
