/*
 * ColorMatch Grader  v2.0
 * After Effects 2020 (17.x) and newer  -  ExtendScript / ScriptUI
 *
 * WHAT IT DOES
 *   Pick a reference (a movie still, a frame grab, or a whole video clip). Select one or more
 *   layers in your comp and press "Match". The script measures the colour of the reference and
 *   of your clip and gives your clip the reference's look. There are two ways to do that:
 *
 *   EXACT MATCH (3D LUT) - the closest match
 *     The script matches the clip's whole spread of colours to the reference's, not just a few
 *     summary numbers, writes that as a standard .cube 3D LUT file, and applies it with AE's
 *     built-in Apply Color LUT effect. A 3D LUT can represent any colour change that works pixel
 *     by pixel, so this one effect covers everything Curves, Lumetri, Looks, Selective Color,
 *     Hue/Saturation, film emulations etc. could do together, even if a given effect isn't in
 *     your copy of AE. After Effects does not let scripts set the LUT file, so AE shows a file box
 *     and you pick the file the script just wrote (its path is copied to your clipboard).
 *
 *   EDITABLE EFFECTS - a grade you can tweak
 *     1. Levels         -> where the midtones sit between black and white (gamma)
 *     2. Channel Mixer  -> black point, white point and colour cast, per channel
 *     3. Color Balance  -> midtone tint (with Preserve Luminosity on)
 *     4. Vibrance       -> overall saturation
 *     If one of these effects isn't available, a substitute is used (Exposure for Levels,
 *     Hue/Saturation for Vibrance); if there's none, that step is skipped and the log says so.
 *
 *   UPSCALE (optional)
 *     Makes "<comp> - Upscaled WxH": a new, bigger comp holding your graded comp, enlarged with
 *     AE's built-in Detail-preserving Upscale effect (normal bicubic scaling if that's missing).
 *
 * HOW IT "SEES" PIXELS
 *   ExtendScript cannot read pixels directly, but the expression method sampleImage() can. The
 *   script adds a hidden text layer whose Source Text expression samples a grid of points on the
 *   layer and writes them out as a string of hex colours. The script reads that string back with
 *   valueAtTime(), turns it into statistics, and deletes the helper layer when it is done.
 *
 * HOW EXACT MATCH WORKS (colour distribution transfer, Pitie et al. 2005)
 *   Treat each sample as a point in a 3D colour cube. Look at both clouds of points along three
 *   perpendicular directions, and for each direction remap the clip's points so their spread along
 *   that direction matches the reference's (1D histogram matching). Repeat with the directions
 *   rotated. After about 10 rounds the clip's whole 3D colour cloud has the reference's shape:
 *   same tones, same colour casts in the shadows/mids/highlights, same saturation, same
 *   colour-to-brightness relationships. Each round is a smooth 1D remap, so it can be applied to
 *   any colour, including all 33x33x33 points of the LUT. The LUT is then lightly smoothed so it
 *   can't create banding.
 *
 * HOW EDITABLE EFFECTS WORK
 *   Both images are reduced to the same statistics:
 *     - black point / white point per channel (3rd / 97th percentile)
 *     - median brightness (luma), and where it sits between the darkest and brightest parts
 *     - average colour of the midtones relative to their brightness (the "tint")
 *     - average chroma (how colourful)
 *   The grade starts neutral. On each "refine pass" the script measures the graded clip (after
 *   the effects), compares it with the reference, and nudges each effect towards the target.
 *   Levels comes *before* the Channel Mixer on purpose: a straight-line remap after the gamma
 *   keeps the midtones in the same place between black and white. So the gamma only decides
 *   that shape and the Mixer only decides the end points, and the two never pull against each other.
 *
 * WHAT NO SCRIPT CAN DO
 *   A colour grade can only move colours around. It can't add the detail, grain, lens, lighting
 *   or set dressing of the reference. And the upscale enlarges cleanly, but it can't invent real
 *   detail the way an AI upscaler does.
 *
 * INSTALL
 *   Dockable panel: copy this file to
 *     Windows: C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\Scripts\ScriptUI Panels\
 *     macOS:   /Applications/Adobe After Effects 2020/Scripts/ScriptUI Panels/
 *   restart AE, then open it from the Window menu.
 *   Or run it once from File > Scripts > Run Script File...
 *   EXACT MATCH writes a .cube file, so turn on Edit > Preferences > Scripting & Expressions >
 *   "Allow Scripts to Write Files and Access Network".
 */

(function ColorMatchGrader(thisObj) {

    // =============================================================================================
    // Settings. Every number the script uses lives here.
    // =============================================================================================
    var SCRIPT_NAME = "ColorMatch Grader";
    var VERSION = "2.0";
    var FX_PREFIX = "ColorMatch ";            // every effect/layer the script makes starts with this
    var PROBE_NAME = "__ColorMatch probe__";  // temporary helper text layer
    var REF_COMP_NAME = "__ColorMatch reference probe__";
    var REF_FOLDER_NAME = "ColorMatch References";
    var ADJ_LAYER_NAME = FX_PREFIX + "Grade";

    var LUT_FOLDER_NAME = "ColorMatch LUTs";

    // Names given to the effects the script adds (role names, because a substitute effect may
    // stand in for the usual one).
    var FX = {
        LEVELS:   FX_PREFIX + "Brightness",
        MIXER:    FX_PREFIX + "Levels & Cast",
        BALANCE:  FX_PREFIX + "Midtone Tint",
        VIBRANCE: FX_PREFIX + "Saturation",
        LUT:      FX_PREFIX + "Exact Match (LUT)",
        UPSCALE:  FX_PREFIX + "Upscale"
    };

    // Ways to name an effect: match names first, then the English display name (both are accepted
    // by addProperty / canAddProperty).
    var LUT_EFFECT = ["ADBE Apply Color LUT2", "ADBE Apply Color LUT", "Apply Color LUT"];
    var UPSCALE_EFFECT = ["ADBE Upscale", "ADBE Detail Preserving Upscale",
                          "ADBE DetailPreservingUpscale", "Detail-preserving Upscale"];

    // Upscale targets: label, and either a factor or a width (height follows the comp's shape).
    var UPSCALE_TARGETS = [
        { label: "2x size", factor: 2 },
        { label: "1920 wide (Full HD)", width: 1920 },
        { label: "2560 wide (1440p)", width: 2560 },
        { label: "3840 wide (4K UHD)", width: 3840 },
        { label: "4096 wide (DCI 4K)", width: 4096 }
    ];

    // Every colour effect in AE 2020's Color Correction menu (plus Apply Color LUT and the
    // upscaler), for the "Check Effects" button.
    var COLOR_EFFECTS = [
        ["Lumetri Color", "ADBE Lumetri"], ["Curves", "ADBE CurvesCustom"],
        ["Levels", "ADBE Easy Levels2"], ["Levels (Individual Controls)", "ADBE Pro Levels2"],
        ["Color Balance", "ADBE Color Balance 2"], ["Color Balance (HLS)", "ADBE Color Balance (HLS)"],
        ["Channel Mixer", "ADBE CHANNEL MIXER"], ["Hue/Saturation", "ADBE HUE SATURATION"],
        ["Vibrance", "ADBE Vibrance"], ["Selective Color", "ADBE Selective Color"],
        ["Photo Filter", "ADBE Photo Filter"], ["Brightness & Contrast", "ADBE Brightness & Contrast 2"],
        ["Exposure", "ADBE Exposure2"], ["Gamma/Pedestal/Gain", "ADBE Gamma/Pedestal/Gain2"],
        ["Shadow/Highlight", "ADBE Shadow/Highlight"], ["Equalize", "ADBE Equalize"],
        ["Tint", "ADBE Tint"], ["Tritone", "ADBE Tritone"], ["CC Toner", "CC Toner"],
        ["Black & White", "ADBE Black&White"], ["Colorama", "APC Colorama"],
        ["Leave Color", "ADBE Leave Color"], ["Change Color", "ADBE Change Color"],
        ["Change to Color", "ADBE Change To Color"], ["CC Color Offset", "CC Color Offset"],
        ["CC Color Neutralizer", "CC Color Neutralizer"], ["CC Kernel", "CC Kernel"],
        ["PS Arbitrary Map", "ADBE PS Arbitrary Map"], ["Auto Color", "ADBE AutoColor"],
        ["Auto Contrast", "ADBE AutoContrast"], ["Auto Levels", "ADBE AutoLevels"],
        ["Color Stabilizer", "ADBE Color Stabilizer"], ["Color Link", "ADBE Color Link"],
        ["Broadcast Colors", "ADBE Broadcast Colors"], ["Apply Color LUT", LUT_EFFECT[0]],
        ["Detail-preserving Upscale", UPSCALE_EFFECT[0]]
    ];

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
        // Exact match (3D LUT)
        exactGridX: 32,     // denser sampling for the colour-distribution transfer
        exactGridYMax: 24,
        lutIterations: 10,  // rounds of rotate-and-match
        lutKnots: 24,       // points on each 1D remapping curve (fewer = smoother)
        lutQLo: 0.01,       // percentile range the curves are built from (ignores stray pixels)
        lutQHi: 0.99,
        lutTable: 256,      // each curve is stored as a lookup table of this many steps
        lutSmooth: 1,       // smoothing passes over the finished LUT (stops banding)
        lutSizes: [17, 25, 33],
        defaultLutSize: 33,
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
    // Exact match: colour distribution transfer and the 3D LUT.
    // ---------------------------------------------------------------------------------------------

    // A rotation matrix from three angles. Its rows are three perpendicular unit directions.
    function rotationRows(ax, ay, az) {
        var cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay),
            cz = Math.cos(az), sz = Math.sin(az);
        // R = Rz * Ry * Rx
        return [
            [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
            [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
            [-sy, cy * sx, cy * cx]
        ];
    }

    // The sets of three directions used, one set per round. Round 1 is plain R, G, B (so the first
    // round alone is per-channel histogram matching), round 2 is brightness + two colour-difference
    // directions, and the rest are an evenly spread, repeatable set of rotations.
    function transferBases(count) {
        var b = [
            [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
            [[0.5773503, 0.5773503, 0.5773503], [0.7071068, -0.7071068, 0], [0.4082483, 0.4082483, -0.8164966]]
        ];
        var k = 0;
        while (b.length < count) {
            k++;
            b.push(rotationRows(k * 2.3999632, k * 1.6180340 + 0.5, k * 0.7548777 + 1.1));
        }
        return b;
    }

    function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

    /*
     * One 1D remapping curve: makes the spread of values `ps` (clip) match the spread of `pr`
     * (reference) by matching their percentiles. Stored as a lookup table of *shifts* (output minus
     * input) over the clip's range; outside that range the end shift is kept, so far-away colours
     * move by the same amount instead of being stretched.
     */
    function makeAxisMap(ps, pr) {
        var a = ps.slice(0).sort(numSort), r = pr.slice(0).sort(numSort);
        var xs = [], ys = [], k, K = CFG.lutKnots;
        for (k = 0; k < K; k++) {
            var q = CFG.lutQLo + (CFG.lutQHi - CFG.lutQLo) * k / (K - 1);
            var x = percentile(a, q), y = percentile(r, q);
            if (xs.length > 0 && x <= xs[xs.length - 1] + 1e-4) {     // flat spot: merge knots
                ys[ys.length - 1] = (ys[ys.length - 1] + y) / 2;
                continue;
            }
            xs.push(x); ys.push(y);
        }
        if (xs.length < 2) {                                          // no spread: just shift
            return { lo: 0, hi: 1, step: 1, d: [ys.length ? ys[0] - xs[0] : 0, ys.length ? ys[0] - xs[0] : 0] };
        }
        var lo = xs[0], hi = xs[xs.length - 1], T = CFG.lutTable, d = [], j = 0, t;
        for (t = 0; t < T; t++) {
            var xv = lo + (hi - lo) * t / (T - 1);
            while (j < xs.length - 2 && xv > xs[j + 1]) { j++; }
            var f = clamp((xv - xs[j]) / (xs[j + 1] - xs[j]), 0, 1);
            d.push(ys[j] + f * (ys[j + 1] - ys[j]) - xv);
        }
        return { lo: lo, hi: hi, step: (hi - lo) / (T - 1), d: d };
    }

    function mapShift(m, x) {
        var n = m.d.length;
        if (x <= m.lo) { return m.d[0]; }
        if (x >= m.hi) { return m.d[n - 1]; }
        var u = (x - m.lo) / m.step, i = Math.floor(u);
        if (i >= n - 1) { return m.d[n - 1]; }
        var f = u - i;
        return m.d[i] * (1 - f) + m.d[i + 1] * f;
    }

    // Moves one colour through one round (three perpendicular directions).
    function applyStep(step, c) {
        for (var a = 0; a < 3; a++) {
            var ax = step.axes[a], s = mapShift(step.maps[a], dot3(c, ax));
            c[0] += s * ax[0]; c[1] += s * ax[1]; c[2] += s * ax[2];
        }
    }

    /*
     * Builds the transfer from the clip's samples `src` to the reference's samples `ref` (both
     * lists of [r,g,b]). Returns { steps: [...] }; applyTransfer() runs any colour through it.
     */
    function buildTransfer(src, ref, iterations) {
        var bases = transferBases(iterations), steps = [], cur = [], it, k, a;
        for (k = 0; k < src.length; k++) { cur.push([src[k][0], src[k][1], src[k][2]]); }
        for (it = 0; it < iterations; it++) {
            var axes = bases[it], maps = [];
            for (a = 0; a < 3; a++) {
                var ps = [], pr = [];
                for (k = 0; k < cur.length; k++) { ps.push(dot3(cur[k], axes[a])); }
                for (k = 0; k < ref.length; k++) { pr.push(dot3(ref[k], axes[a])); }
                maps.push(makeAxisMap(ps, pr));
            }
            var step = { axes: axes, maps: maps };
            for (k = 0; k < cur.length; k++) { applyStep(step, cur[k]); }
            steps.push(step);
        }
        return { steps: steps };
    }

    function applyTransfer(T, rgb) {
        var c = [rgb[0], rgb[1], rgb[2]];
        for (var i = 0; i < T.steps.length; i++) { applyStep(T.steps[i], c); }
        return c;
    }

    /*
     * Bakes the transfer into an N x N x N LUT (red changes fastest, as .cube files expect).
     * strength 0..1 blends with "no change". The shifts are smoothed `smooth` times with a
     * [1 2 1] filter along each axis, so neighbouring LUT points can't jump apart (no banding).
     */
    function buildLut(T, N, strength, smooth) {
        var n3 = N * N * N, d = new Array(n3 * 3), r, g, b, i, c, pass, axis;
        for (b = 0; b < N; b++) {
            for (g = 0; g < N; g++) {
                for (r = 0; r < N; r++) {
                    var inp = [r / (N - 1), g / (N - 1), b / (N - 1)];
                    var out = applyTransfer(T, inp);
                    i = ((b * N + g) * N + r) * 3;
                    d[i] = out[0] - inp[0]; d[i + 1] = out[1] - inp[1]; d[i + 2] = out[2] - inp[2];
                }
            }
        }
        var strides = [3, N * 3, N * N * 3];
        for (pass = 0; pass < smooth; pass++) {
            for (axis = 0; axis < 3; axis++) {
                var nd = new Array(n3 * 3), st = strides[axis];
                for (b = 0; b < N; b++) {
                    for (g = 0; g < N; g++) {
                        for (r = 0; r < N; r++) {
                            var pos = [r, g, b][axis];
                            i = ((b * N + g) * N + r) * 3;
                            var lo = pos > 0 ? i - st : i, hi = pos < N - 1 ? i + st : i;
                            for (c = 0; c < 3; c++) { nd[i + c] = (d[lo + c] + 2 * d[i + c] + d[hi + c]) / 4; }
                        }
                    }
                }
                d = nd;
            }
        }
        var data = new Array(n3 * 3);
        for (b = 0; b < N; b++) {
            for (g = 0; g < N; g++) {
                for (r = 0; r < N; r++) {
                    i = ((b * N + g) * N + r) * 3;
                    data[i] = clamp(r / (N - 1) + strength * d[i], 0, 1);
                    data[i + 1] = clamp(g / (N - 1) + strength * d[i + 1], 0, 1);
                    data[i + 2] = clamp(b / (N - 1) + strength * d[i + 2], 0, 1);
                }
            }
        }
        return { size: N, data: data };
    }

    // Looks a colour up in a LUT with trilinear interpolation (used to predict the result).
    function sampleLut(lut, rgb) {
        var N = lut.size, m = N - 1, D = lut.data, p = [], f = [], c;
        for (c = 0; c < 3; c++) {
            var x = clamp(rgb[c], 0, 1) * m, i0 = Math.min(Math.floor(x), m - 1);
            p.push(i0); f.push(x - i0);
        }
        var out = [0, 0, 0], dr, dg, db;
        for (db = 0; db < 2; db++) {
            for (dg = 0; dg < 2; dg++) {
                for (dr = 0; dr < 2; dr++) {
                    var w = (dr ? f[0] : 1 - f[0]) * (dg ? f[1] : 1 - f[1]) * (db ? f[2] : 1 - f[2]);
                    var i = (((p[2] + db) * N + (p[1] + dg)) * N + (p[0] + dr)) * 3;
                    out[0] += w * D[i]; out[1] += w * D[i + 1]; out[2] += w * D[i + 2];
                }
            }
        }
        return out;
    }

    // The LUT as the text of a standard .cube file (Adobe / Resolve format).
    function lutToCube(lut, title) {
        var N = lut.size, D = lut.data, lines = [], i;
        lines.push("TITLE \"" + String(title).replace(/"/g, "'") + "\"");
        lines.push("# Made by " + SCRIPT_NAME + " " + VERSION);
        lines.push("LUT_3D_SIZE " + N);
        lines.push("DOMAIN_MIN 0.0 0.0 0.0");
        lines.push("DOMAIN_MAX 1.0 1.0 1.0");
        for (i = 0; i < N * N * N; i++) {
            lines.push(D[i * 3].toFixed(6) + " " + D[i * 3 + 1].toFixed(6) + " " + D[i * 3 + 2].toFixed(6));
        }
        return lines.join("\n") + "\n";
    }

    // ---------------------------------------------------------------------------------------------
    // Outside After Effects (e.g. the Node test harness) export the maths and stop here.
    // ---------------------------------------------------------------------------------------------
    if (typeof app === "undefined" || typeof CompItem === "undefined") {
        thisObj.ColorMatchCore = {
            CFG: CFG, luma: luma, percentile: percentile, computeStats: computeStats,
            stripBars: stripBars, parseProbeString: parseProbeString, identityParams: identityParams,
            blendParams: blendParams, createSolver: createSolver, statDistance: statDistance,
            buildTransfer: buildTransfer, applyTransfer: applyTransfer, buildLut: buildLut,
            sampleLut: sampleLut, lutToCube: lutToCube, transferBases: transferBases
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
        if (matchName) { try { p = effect.property(matchName); } catch (e1) { p = null; } }
        if (!p) { try { p = effect.property(name); } catch (e2) { p = null; } }
        if (!p && index) { try { p = effect.property(index); } catch (e3) { p = null; } }
        return p;
    }

    function setProp(effect, matchName, name, index, value) {
        var p = getProp(effect, matchName, name, index);
        if (!p) { throw new Error("Couldn't find '" + name + "' on effect '" + effect.name + "'."); }
        p.setValue(value);
    }

    /*
     * Each step of the editable grade has a list of effects that can do it, best first. If the
     * first isn't available in this copy of AE, the next one is used. Each entry knows how to
     * write the solver's numbers into its own controls.
     */
    var ROLES = [
        { key: "matchBrightness", name: FX.LEVELS, label: "midtone brightness", choices: [
            { mn: "ADBE Easy Levels2", title: "Levels",
              set: function (e, P) { setProp(e, "ADBE Easy Levels2-0005", "Gamma", 5, P.gamma); } },
            { mn: "ADBE Exposure2", title: "Exposure",
              set: function (e, P) { setProp(e, null, "Gamma Correction", 0, P.gamma); } }
        ] },
        { key: "matchLevels", name: FX.MIXER, label: "black/white points + colour cast", choices: [
            { mn: "ADBE CHANNEL MIXER", title: "Channel Mixer",
              set: function (e, P) {
                  setProp(e, "ADBE CHANNEL MIXER-0001", "Red-Red", 1, P.gain[0] * 100);
                  setProp(e, "ADBE CHANNEL MIXER-0004", "Red-Const", 4, P.offset[0] * 100);
                  setProp(e, "ADBE CHANNEL MIXER-0006", "Green-Green", 6, P.gain[1] * 100);
                  setProp(e, "ADBE CHANNEL MIXER-0008", "Green-Const", 8, P.offset[1] * 100);
                  setProp(e, "ADBE CHANNEL MIXER-0011", "Blue-Blue", 11, P.gain[2] * 100);
                  setProp(e, "ADBE CHANNEL MIXER-0012", "Blue-Const", 12, P.offset[2] * 100);
              } }
        ] },
        { key: "matchTint", name: FX.BALANCE, label: "midtone tint", choices: [
            { mn: "ADBE Color Balance 2", title: "Color Balance",
              init: function (e) { setProp(e, "ADBE Color Balance 2-0010", "Preserve Luminosity", 10, 1); },
              set: function (e, P) {
                  setProp(e, "ADBE Color Balance 2-0004", "Midtone Red Balance", 4, P.tint[0]);
                  setProp(e, "ADBE Color Balance 2-0005", "Midtone Green Balance", 5, P.tint[1]);
                  setProp(e, "ADBE Color Balance 2-0006", "Midtone Blue Balance", 6, P.tint[2]);
              } }
        ] },
        { key: "matchSaturation", name: FX.VIBRANCE, label: "saturation", choices: [
            { mn: "ADBE Vibrance", title: "Vibrance",
              set: function (e, P) { setProp(e, "ADBE Vibrance-0002", "Saturation", 2, P.saturation); } },
            { mn: "ADBE HUE SATURATION", title: "Hue/Saturation",
              set: function (e, P) { setProp(e, null, "Master Saturation", 0, P.saturation); } }
        ] }
    ];

    function choiceFor(role, matchName) {
        for (var i = 0; i < role.choices.length; i++) {
            if (role.choices[i].mn === matchName) { return role.choices[i]; }
        }
        return null;
    }

    // First name in `names` this layer can take, or null.
    function firstAddable(layer, names) {
        var fx = effectsOf(layer);
        for (var i = 0; i < names.length; i++) {
            try { if (fx.canAddProperty(names[i])) { return names[i]; } } catch (e) { /* try next */ }
        }
        return null;
    }

    /*
     * Adds the effects the chosen options need, in a fixed order, all set to "no change".
     * Switches off (in opts) any step that has no available effect, and logs what was used.
     */
    function createGradeEffects(layer, opts, log) {
        for (var r = 0; r < ROLES.length; r++) {
            var role = ROLES[r];
            if (!opts[role.key]) { continue; }
            var names = [], i;
            for (i = 0; i < role.choices.length; i++) { names.push(role.choices[i].mn); }
            var mn = firstAddable(layer, names);
            if (!mn) {
                opts[role.key] = false;
                if (log) { log("   ! no effect available for " + role.label + " - skipped (Exact match mode can still do it)"); }
                continue;
            }
            var choice = choiceFor(role, mn);
            if (log && mn !== role.choices[0].mn) {
                log("   " + role.choices[0].title + " isn't available - using " + choice.title + " for " + role.label);
            }
            addEffect(layer, mn, role.name);
            if (choice.init) { choice.init(findEffect(layer, role.name)); }
        }
    }

    // Writes a set of grade numbers into the effects on a layer.
    function applyParams(layer, P, opts) {
        for (var r = 0; r < ROLES.length; r++) {
            var role = ROLES[r], e;
            if (!opts[role.key] || !(e = findEffect(layer, role.name))) { continue; }
            var choice = choiceFor(role, e.matchName);
            if (choice) { choice.set(e, P); }
        }
    }

    // ---------------------------------------------------------------------------------------------
    // The probe: a hidden text layer whose expression reads pixels with sampleImage().
    // ---------------------------------------------------------------------------------------------
    function Probe(comp, layer, gridX, gridYMax) {
        this.comp = comp;
        this.layer = layer;
        this.count = 0;
        this.text = comp.layers.addText("ColorMatch");
        this.text.name = PROBE_NAME;
        this.text.enabled = false;
        this.text.guideLayer = true;
        var w = layer.width, h = layer.height;
        this.nx = gridX || CFG.gridX;
        this.ny = clamp(Math.round(this.nx * h / w), CFG.gridYMin, gridYMax || CFG.gridYMax);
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
    var refCache = { key: null, info: null };

    // Returns { stats, samples } for a reference item. gridX = sample columns per frame.
    function analyzeReference(item, nFrames, gridX, gridYMax) {
        var key = item.id + "/" + nFrames + "/" + gridX;
        if (refCache.key === key && refCache.info) { return refCache.info; }
        var still = isStill(item);
        var fps = (item.frameRate && item.frameRate > 0) ? item.frameRate : 24;
        var dur = (!still && item.duration > 0) ? item.duration : 1;
        var comp = app.project.items.addComp(REF_COMP_NAME, item.width, item.height,
            item.pixelAspect || 1, dur, fps);
        var samples;
        try {
            var lyr = comp.layers.add(item);
            lyr.startTime = 0;
            var probe = new Probe(comp, lyr, gridX, gridYMax);
            var times = [], k, n = still ? 1 : Math.max(1, nFrames);
            for (k = 0; k < n; k++) {
                times.push(snapToFrame(dur * (k + 0.5) / n, comp.frameDuration));
            }
            samples = probe.sampleTimes(times);
            probe.remove();
        } finally {
            comp.remove();
        }
        var info = { stats: computeStats(samples), samples: samples };
        refCache = { key: key, info: info };
        return info;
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
            createGradeEffects(layer, opts, log);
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
    // Exact match: write a .cube LUT and apply it with Apply Color LUT.
    // ---------------------------------------------------------------------------------------------

    // True if Preferences > Scripting & Expressions > "Allow Scripts to Write Files..." is on.
    function canWriteFiles() {
        try {
            return app.preferences.getPrefAsLong("Main Pref Section",
                "Pref_SCRIPTING_FILE_NETWORK_SECURITY") === 1;
        } catch (e) {
            return true;    // can't tell: try, and report the error if writing fails
        }
    }

    // LUTs go next to the saved project, or in Documents if the project isn't saved yet.
    function lutFolder() {
        var base = (app.project.file) ? app.project.file.parent : Folder.myDocuments;
        var f = new Folder(base.fsName + "/" + LUT_FOLDER_NAME);
        if (!f.exists && !f.create()) { throw new Error("Couldn't create the folder " + f.fsName); }
        return f;
    }

    function safeName(s) { return String(s).replace(/[^A-Za-z0-9_\-]+/g, "_").substr(0, 40); }

    function writeTextFile(file, text) {
        file.encoding = "UTF-8";
        file.lineFeed = "Unix";
        if (!file.open("w")) { throw new Error("Couldn't write " + file.fsName + " (" + file.error + ")"); }
        file.write(text);
        file.close();
    }

    // Best effort: puts text on the clipboard so it can be pasted into AE's file box.
    function copyToClipboard(text) {
        try {
            if ($.os.indexOf("Windows") !== -1) {
                system.callSystem("cmd.exe /c \"<nul set /p =" + text + "| clip\"");
            } else {
                system.callSystem("/bin/echo -n '" + String(text).replace(/'/g, "'\\''") + "' | pbcopy");
            }
            return true;
        } catch (e) {
            return false;
        }
    }

    /*
     * Adds Apply Color LUT for a LUT file. After Effects doesn't let scripts set the LUT path, and
     * it asks for the file itself when the effect is added, so the user is told exactly which file
     * to pick first. Returns false if this copy of AE has no Apply Color LUT.
     */
    function addLutEffect(layer, cubeFile) {
        var mn = firstAddable(layer, LUT_EFFECT);
        if (!mn) { return false; }
        var clip = copyToClipboard(cubeFile.fsName);
        alert("After Effects will now ask you for a LUT file.\n\nPick this one:\n\n" + cubeFile.fsName +
            (clip ? "\n\n(The path is on your clipboard: paste it into the File name box.)" : ""),
            SCRIPT_NAME);
        var e = effectsOf(layer).addProperty(mn);
        e.name = FX.LUT;
        return true;
    }

    // Exact-match one layer: transfer the clip's colour distribution onto the reference's.
    function matchLayerExact(comp, layer, refInfo, opts, log) {
        removeOurEffects(layer);                      // measure the clip without an old grade
        var probe = new Probe(comp, layer, CFG.exactGridX, CFG.exactGridYMax), src;
        try {
            src = probe.sampleTimes(clipTimes(comp, layer, opts.clipFrames));
        } finally {
            probe.remove();
        }
        var before = computeStats(src);
        log("   " + src.length + " clip samples; building the colour transfer...");
        var T = buildTransfer(src, refInfo.samples, CFG.lutIterations);
        log("   baking a " + opts.lutSize + "x" + opts.lutSize + "x" + opts.lutSize + " LUT (can take a few seconds)...");
        var lut = buildLut(T, opts.lutSize, opts.strength, CFG.lutSmooth);

        var predictedSamples = [], k;
        for (k = 0; k < src.length; k++) { predictedSamples.push(sampleLut(lut, src[k])); }
        var predicted = computeStats(predictedSamples);

        var stamp = new Date().getTime().toString(36);
        var file = new File(lutFolder().fsName + "/ColorMatch_" + safeName(layer.name) + "_" + stamp + ".cube");
        writeTextFile(file, lutToCube(lut, "ColorMatch: " + layer.name));
        log("   LUT written: " + file.fsName);

        var target = opts.useAdjustmentLayer ? makeAdjustmentLayer(comp, layer) : layer;
        if (!addLutEffect(target, file)) {
            if (target !== layer) { target.remove(); }
            throw new Error("This copy of After Effects has no Apply Color LUT effect. " +
                "Use 'Editable effects' mode, or load the .cube file in Lumetri Color > Creative > Look.");
        }

        var dBefore = statDistance(before, refInfo.stats), dPred = statDistance(predicted, refInfo.stats);
        log("   before: black " + fmt3(before.lo) + "  white " + fmt3(before.hi) +
            "  mid " + fmt(before.medLuma) + "  chroma " + fmt(before.chroma, 3));
        log("   LUT   : black " + fmt3(predicted.lo) + "  white " + fmt3(predicted.hi) +
            "  mid " + fmt(predicted.medLuma) + "  chroma " + fmt(predicted.chroma, 3) +
            "  (predicted at " + Math.round(opts.strength * 100) + "% strength)");
        log("   difference " + fmt(dBefore, 3) + " -> " + fmt(dPred, 3) + " (predicted)");

        // Check what AE actually did (only possible when the LUT is on the layer itself).
        if (target === layer) {
            var check = new Probe(comp, layer, CFG.exactGridX, CFG.exactGridYMax), got;
            try {
                got = computeStats(check.sampleTimes(clipTimes(comp, layer, opts.clipFrames)));
            } finally {
                check.remove();
            }
            var dGot = statDistance(got, refInfo.stats);
            log("   measured in AE: difference " + fmt(dGot, 3));
            if (dPred < dBefore * 0.7 && dGot > dBefore * 0.85) {
                log("   ! The clip barely changed: the LUT probably wasn't loaded. Select '" + FX.LUT +
                    "' in Effect Controls and choose the file above.");
            }
        }
        return target;
    }

    // ---------------------------------------------------------------------------------------------
    // Upscale: a bigger comp that holds the graded comp, enlarged with Detail-preserving Upscale.
    // ---------------------------------------------------------------------------------------------
    function upscaleSize(comp, target) {
        var w = target.factor ? Math.round(comp.width * target.factor) : target.width;
        var h = Math.round(w * comp.height / comp.width);
        w = Math.min(30000, w + (w % 2)); h = Math.min(30000, h + (h % 2));   // even, within AE's limit
        return [w, h];
    }

    // Finds the effect's Scale control: by name, else the first 1-D control sitting at 100.
    function findScaleProp(e) {
        var p = getProp(e, null, "Scale", 0), i;
        if (p) { return p; }
        for (i = 1; i <= e.numProperties; i++) {
            try {
                var q = e.property(i);
                if (q.propertyValueType === PropertyValueType.OneD && q.value === 100) { return q; }
            } catch (x) { /* skip groups / buttons */ }
        }
        return null;
    }

    function makeUpscaledComp(comp, target, addToRenderQueue, log) {
        var size = upscaleSize(comp, target), W = size[0], H = size[1];
        var scale = Math.min(W / comp.width, H / comp.height);
        var up = app.project.items.addComp(comp.name + " - Upscaled " + W + "x" + H, W, H,
            comp.pixelAspect, comp.duration, comp.frameRate);
        try { up.parentFolder = comp.parentFolder; } catch (e0) { /* keep at root */ }
        var L = up.layers.add(comp);
        var method = "";
        var mn = (scale > 1) ? firstAddable(L, UPSCALE_EFFECT) : null;
        var done = false;
        if (mn) {
            var e = effectsOf(L).addProperty(mn);
            e.name = FX.UPSCALE;
            var sp = findScaleProp(findEffect(L, FX.UPSCALE));
            if (sp) { sp.setValue(scale * 100); done = true; method = "Detail-preserving Upscale"; }
            else { removeOurEffects(L); }
        }
        if (!done) {
            L.property("ADBE Transform Group").property("ADBE Scale").setValue([scale * 100, scale * 100]);
            try { L.quality = LayerQuality.BEST; } catch (e1) { /* older AE */ }
            try { L.samplingQuality = LayerSamplingQuality.BICUBIC; } catch (e2) { /* older AE */ }
            method = "bicubic layer scaling (Detail-preserving Upscale not available)";
        }
        if (addToRenderQueue) { app.project.renderQueue.items.add(up); }
        try { up.openInViewer(); } catch (e3) { /* not available in this version */ }
        log("Upscaled comp: '" + up.name + "' (" + fmt(scale * 100, 0) + "%, " + method + ")" +
            (addToRenderQueue ? ", added to the Render Queue." : "."));
        return up;
    }

    // ---------------------------------------------------------------------------------------------
    // Check Effects: which colour effects this copy of AE has.
    // ---------------------------------------------------------------------------------------------
    function checkEffects(log) {
        var comp = app.project.items.addComp(REF_COMP_NAME, 100, 100, 1, 1, 24);
        var have = [], missing = [], i, solid = null;
        try {
            var L = comp.layers.addSolid([0.5, 0.5, 0.5], REF_COMP_NAME, 100, 100, 1, 1);
            solid = L.source;
            for (i = 0; i < COLOR_EFFECTS.length; i++) {
                var ok = firstAddable(L, [COLOR_EFFECTS[i][1], COLOR_EFFECTS[i][0]]) !== null;
                (ok ? have : missing).push(COLOR_EFFECTS[i][0]);
            }
        } finally {
            comp.remove();
            try { if (solid) { solid.remove(); } } catch (e) { /* already gone */ }   // removing a comp leaves its solids behind
        }
        log("Available (" + have.length + "): " + have.join(", "));
        log("Not found (" + missing.length + "): " + (missing.length ? missing.join(", ") : "none"));
        log("Exact match needs only Apply Color LUT: its LUT can do the job of any of these colour effects.");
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

        // --- 2. How to match ----------------------------------------------------------------
        var optPanel = win.add("panel", undefined, "2. How to match");
        optPanel.alignChildren = ["left", "top"];
        optPanel.margins = [10, 14, 10, 8];
        var modeRow = optPanel.add("group");
        var rbExact = modeRow.add("radiobutton", undefined, "Exact match (3D LUT)");
        var rbEffects = modeRow.add("radiobutton", undefined, "Editable effects");
        rbExact.value = true;
        rbExact.helpTip = "Closest match. Matches the whole spread of colours and applies it as one " +
            "Apply Color LUT effect. AE will ask you to pick the LUT file the script writes.";
        rbEffects.helpTip = "A grade made of Levels, Channel Mixer, Color Balance and Vibrance that " +
            "you can tweak and keyframe afterwards. Close, but not as exact.";

        var exactGroup = optPanel.add("group");
        exactGroup.add("statictext", undefined, "LUT size:");
        var lutSizeDd = exactGroup.add("dropdownlist", undefined, []);
        for (var ls = 0; ls < CFG.lutSizes.length; ls++) {
            var n3 = CFG.lutSizes[ls];
            lutSizeDd.add("item", n3 + " x " + n3 + " x " + n3);
            if (n3 === CFG.defaultLutSize) { lutSizeDd.selection = ls; }
        }
        lutSizeDd.helpTip = "33 is the usual size. 17 is quicker to build.";

        var effGroup = optPanel.add("group");
        effGroup.orientation = "column";
        effGroup.alignChildren = ["left", "top"];
        effGroup.spacing = 2;
        var cbBright = effGroup.add("checkbox", undefined, "Midtone brightness  (Levels gamma)");
        var cbLevels = effGroup.add("checkbox", undefined, "Black / white points + colour cast  (Channel Mixer)");
        var cbTint = effGroup.add("checkbox", undefined, "Midtone tint  (Color Balance)");
        var cbSat = effGroup.add("checkbox", undefined, "Saturation  (Vibrance)");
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
        var passesLbl = numRow.add("statictext", undefined, "Refine passes:");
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

        // --- 3. Upscale ---------------------------------------------------------------------
        var upPanel = win.add("panel", undefined, "3. Upscale (optional)");
        upPanel.alignChildren = ["left", "top"];
        upPanel.margins = [10, 14, 10, 8];
        var upRow1 = upPanel.add("group");
        var cbUpscale = upRow1.add("checkbox", undefined, "After matching, make an upscaled comp:");
        var upDd = upRow1.add("dropdownlist", undefined, []);
        for (var ut = 0; ut < UPSCALE_TARGETS.length; ut++) { upDd.add("item", UPSCALE_TARGETS[ut].label); }
        upDd.selection = 3;
        cbUpscale.helpTip = "Makes a new, bigger comp holding the graded comp, enlarged with " +
            "Detail-preserving Upscale. Your original comp is not changed.";
        var upRow2 = upPanel.add("group");
        var cbRenderQ = upRow2.add("checkbox", undefined, "Add it to the Render Queue");
        var upNowBtn = upRow2.add("button", undefined, "Upscale Active Comp Now");

        // --- Go -----------------------------------------------------------------------------
        var goRow = win.add("group");
        goRow.alignChildren = ["fill", "center"];
        var matchBtn = goRow.add("button", undefined, "Match Selected Layer(s)");
        var removeBtn = goRow.add("button", undefined, "Remove Grade");
        removeBtn.helpTip = "Removes ColorMatch effects from the selected layers, or deletes a selected ColorMatch adjustment layer.";
        var checkBtn = goRow.add("button", undefined, "Check Effects");
        checkBtn.helpTip = "Lists which colour correction effects this copy of After Effects has.";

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

        function updateMode() {
            var exact = rbExact.value;
            exactGroup.enabled = exact;
            effGroup.enabled = !exact;
            passesLbl.enabled = passesEt.enabled = !exact;
        }
        rbExact.onClick = rbEffects.onClick = updateMode;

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
                exact: rbExact.value,
                lutSize: CFG.lutSizes[lutSizeDd.selection ? lutSizeDd.selection.index : 0],
                upscale: cbUpscale.value,
                upscaleTarget: UPSCALE_TARGETS[upDd.selection ? upDd.selection.index : 0],
                renderQueue: cbRenderQ.value,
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
            if (!opts.exact && !(opts.matchLevels || opts.matchBrightness || opts.matchTint || opts.matchSaturation)) {
                alert("Tick at least one thing to copy.", SCRIPT_NAME);
                return;
            }
            if (opts.exact && !canWriteFiles()) {
                alert("Exact match writes a .cube LUT file, which After Effects only allows when\n" +
                    "Edit > Preferences > Scripting & Expressions >\n" +
                    "'Allow Scripts to Write Files and Access Network' is ticked.\n\n" +
                    "Tick it and press Match again, or use 'Editable effects'.", SCRIPT_NAME);
                return;
            }

            logBox.text = "";
            var t0 = new Date().getTime();
            app.beginUndoGroup(SCRIPT_NAME + ": match grade");
            try {
                log("Analysing reference '" + refName + "'...");
                var refInfo = opts.exact ?
                    analyzeReference(ref, opts.refFrames, CFG.exactGridX, CFG.exactGridYMax) :
                    analyzeReference(ref, opts.refFrames, CFG.gridX, CFG.gridYMax);
                var refStats = refInfo.stats;
                showSwatches(refStats);
                log("   reference: black " + fmt3(refStats.lo) + "  white " + fmt3(refStats.hi) +
                    "  mid " + fmt(refStats.medLuma) + "  chroma " + fmt(refStats.chroma, 3) +
                    "  (" + refStats.n + " samples)");
                var made = [];
                for (i = 0; i < layers.length; i++) {
                    log("Matching '" + layers[i].name + "' (" + (i + 1) + "/" + layers.length + ")" +
                        (opts.exact ? " - exact (3D LUT)..." : " - editable effects..."));
                    made.push(opts.exact ? matchLayerExact(comp, layers[i], refInfo, opts, log) :
                        matchLayer(comp, layers[i], refStats, opts, log));
                }
                for (i = 1; i <= comp.numLayers; i++) { comp.layer(i).selected = false; }
                for (i = 0; i < made.length; i++) { made[i].selected = true; }
                if (opts.upscale) { makeUpscaledComp(comp, opts.upscaleTarget, opts.renderQueue, log); }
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

        upNowBtn.onClick = function () {
            var comp = app.project.activeItem;
            if (!(comp instanceof CompItem)) { alert("Open the comp you want to upscale.", SCRIPT_NAME); return; }
            app.beginUndoGroup(SCRIPT_NAME + ": upscale");
            try {
                makeUpscaledComp(comp, UPSCALE_TARGETS[upDd.selection ? upDd.selection.index : 0],
                    cbRenderQ.value, log);
            } catch (e) {
                log("ERROR: " + e.toString());
                alert("Couldn't upscale:\n" + e.toString(), SCRIPT_NAME);
            } finally {
                app.endUndoGroup();
            }
        };

        checkBtn.onClick = function () {
            app.beginUndoGroup(SCRIPT_NAME + ": check effects");
            try { checkEffects(log); } catch (e) { log("ERROR: " + e.toString()); }
            finally { app.endUndoGroup(); }
        };

        win.onResizing = win.onResize = function () { this.layout.resize(); };
        updateMode();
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
