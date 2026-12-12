/*
 * ColorMatch Grader  v2.1
 * After Effects 2020 (17.x) and newer  -  ExtendScript / ScriptUI
 *
 * WHAT IT DOES
 *   Pick a reference (a movie still, a frame grab, or a whole video clip). Select one or more
 *   layers in your comp and press "Match". The script measures the colour of the reference and
 *   of your clip and gives your clip the reference's look. There are two ways to do that:
 *
 *   EXACT MATCH (3D LUT) - the closest match
 *     The script compares your clip with the reference, works out a colour change, writes it as
 *     a standard .cube 3D LUT file, and applies it with AE's built-in Apply Color LUT effect. A 3D
 *     LUT can represent any colour change that works pixel by pixel, so this one effect covers
 *     everything Curves, Lumetri, Looks, Selective Color, Hue/Saturation, film emulations etc.
 *     could do together, even if a given effect isn't in your copy of AE. Two methods:
 *       SMART (default) - matches colour by colour: the clip's skin goes towards the reference's
 *         skin, its shadows towards the reference's shadows, skies and backgrounds towards
 *         similar colours in the reference. Skin is protected from odd tints, and the tone curve
 *         can't crush detail. The look is applied where it belongs instead of "slapped on".
 *       FULL - copies the reference's whole colour spread as exactly as possible. Strongest match,
 *         but it can push colours where they don't belong when the shots have different content.
 *     After Effects does not let scripts set the LUT file and always opens a file box, so a small
 *     helper fills that box in and presses Enter for you (PowerShell on Windows, AppleScript on a
 *     Mac). If it can't, pick the file yourself: its path is on your clipboard.
 *
 *   KEEP IT CRISP (HD look, on by default)
 *     Switches the project to 16 bits per channel (no banding in skies and skin after the grade)
 *     and adds a gentle Unsharp Mask after the grade to bring back fine detail.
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
 * HOW SMART MATCH WORKS
 *   Colours are compared in Oklab (a colour space where equal steps look equally different, with
 *   brightness separate from colour).
 *     1. Tone: the clip's brightness is matched to the reference's by percentiles, but no part of
 *        the curve may get flatter or steeper than set limits, so detail is never crushed.
 *     2. Colour families: each shot's colours are grouped (k-means) into families: skin, shadows,
 *        sky, bright neutrals ... Each clip family is compared with the reference families that
 *        look like it AND with the clip's own families that look like it; the move is the
 *        difference between the two. A colour the two shots already share stays put, and a shot
 *        matched to itself doesn't change at all.
 *     3. Tint by brightness: the reference's average colour at each brightness (teal shadows,
 *        warm highlights ...) minus the clip's, so the grade's overall tint comes through too.
 *     4. Skin (any colour that looks like skin) keeps most of its own hue and can only move a
 *        little, whatever the colours around it do.
 *     5. All moves are blended smoothly through the colour cube (no edges, no banding) and baked
 *        into the LUT.
 *
 * HOW FULL MATCH WORKS (colour distribution transfer, Pitie et al. 2005)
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
    var VERSION = "2.1";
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
        CRISP:    FX_PREFIX + "Crisp Detail",
        UPSCALE:  FX_PREFIX + "Upscale"
    };

    // Ways to name an effect: match names first, then the English display name (both are accepted
    // by addProperty / canAddProperty).
    var LUT_EFFECT = ["ADBE Apply Color LUT2", "ADBE Apply Color LUT", "Apply Color LUT"];
    // "Keep it crisp": a gentle Unsharp Mask (or plain Sharpen if Unsharp Mask is missing).
    var CRISP_EFFECT = ["ADBE Unsharp Mask2", "ADBE Unsharp Mask", "Unsharp Mask", "ADBE Sharpen", "Sharpen"];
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

    // Quality presets: how much is measured. Fast is several times quicker than Best.
    var QUALITY = [
        { label: "Fast", gridX: 10, exactGridX: 16, refFrames: 2, clipFrames: 1, passes: 3, iterations: 6, lutCompute: 17, families: 6 },
        { label: "Balanced", gridX: 12, exactGridX: 24, refFrames: 3, clipFrames: 2, passes: 4, iterations: 8, lutCompute: 25, families: 8 },
        { label: "Best", gridX: 16, exactGridX: 32, refFrames: 5, clipFrames: 3, passes: 5, iterations: 10, lutCompute: 33, families: 10 }
    ];
    var DEFAULT_QUALITY = 1;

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
        // Exact match (3D LUT)
        exactGridYMax: 20,
        lutKnots: 24,       // points on each 1D remapping curve (fewer = smoother)
        lutQLo: 0.01,       // percentile range the curves are built from (ignores stray pixels)
        lutQHi: 0.99,
        lutTable: 256,      // each curve is stored as a lookup table of this many steps
        lutSmooth: 1,       // smoothing passes over the finished LUT (stops banding)
        lutComputeSize: 25, // the transfer is evaluated on this grid, then resized to the LUT size
        cubeLinesPerStep: 6000,
        histBins: 1024,     // histogram resolution used for percentiles
        // Keeping After Effects responsive: work runs in slices with breaks in between.
        sliceMs: 250,       // longest slice of work before handing control back to AE
        tickDelayMs: 15,    // break between slices
        measureMaxWidth: 960,   // while measuring, comps render at reduced resolution down to ~this width
        lutSizes: [17, 25, 33],
        // Smart match (see "Smart match" below). Oklab units: L 0..1, a/b roughly -0.3..0.3.
        smart: {
            families: 8,        // colour families per shot (k-means clusters)
            kmeansIters: 12,
            chromaWeight: 2,    // colour counts double vs. brightness when grouping and matching
            matchL: 0.15,       // how far apart in brightness families can be and still match
            matchAB: 0.10,      // ... and in colour
            maxShift: 0.09,     // biggest colour move for a family
            hueKeep: 0.2,       // share of a family's own hue that is kept (0 = take the reference's)
            skinHueKeep: 0.65,  // skin keeps most of its hue ...
            skinMaxShift: 0.04, // ... and can only move a little
            skinHueMin: 20, skinHueMax: 80, skinCMin: 0.025, skinCMax: 0.17, skinLMin: 0.35, skinLMax: 0.93,
            sigmaMin: 0.06, sigmaMax: 0.22,   // how far each family's move spreads through the colour cube
            globalWeight: 0.02, // small overall move for colours far from every family
            bandSigma: 0.06,    // brightness width used for the "tint at this brightness" comparison
            bandTable: 64,      // brightness levels in that tint table
            bandMix: 0.8,       // share of each pixel's colour move that comes from that table ...
            skinBandCut: 0.8,   // ... reduced by this share on skin
            toneKnots: 16,
            toneQLo: 0.01, toneQHi: 0.99,
            toneAmount: 1.0,    // 1 = match the reference's brightness fully
            slopeMin: 0.4,      // tone curve never flatter than this (keeps detail) ...
            slopeMax: 2.5       // ... or steeper than this (no harsh contrast / banding)
        },
        crisp: { amount: 40, radius: 1.2, threshold: 3, sharpen: 12 },
        defaultLutSize: 33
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

    /*
     * Percentiles without sorting: count the values into a fine histogram, then walk it.
     * ExtendScript sorts slowly; this is one pass over the data. qs must be in ascending order.
     * Accurate to 1/CFG.histBins of the value range, far finer than 8-bit colour.
     */
    function quantiles(values, qs) {
        var n = values.length, lo = Infinity, hi = -Infinity, k, out = [];
        for (k = 0; k < n; k++) { var v = values[k]; if (v < lo) { lo = v; } if (v > hi) { hi = v; } }
        if (n === 0) { for (k = 0; k < qs.length; k++) { out.push(0); } return out; }
        if (hi - lo < 1e-9) { for (k = 0; k < qs.length; k++) { out.push(lo); } return out; }
        var B = CFG.histBins, h = new Array(B), scale = B / (hi - lo), b;
        for (b = 0; b < B; b++) { h[b] = 0; }
        for (k = 0; k < n; k++) {
            b = Math.floor((values[k] - lo) * scale);
            h[b >= B ? B - 1 : b]++;
        }
        var cum = 0, qi = 0;
        b = 0;
        for (qi = 0; qi < qs.length; qi++) {
            var target = qs[qi] * n;
            while (b < B - 1 && cum + h[b] < target) { cum += h[b]; b++; }
            var f = h[b] > 0 ? clamp((target - cum) / h[b], 0, 1) : 0;
            out.push(lo + (b + f) / scale);
        }
        return out;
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
        var ch = [new Array(n), new Array(n), new Array(n)], L = new Array(n), chromaSum = 0, mean = [0, 0, 0];
        for (k = 0; k < n; k++) {
            var s = samples[k];
            ch[0][k] = s[0]; ch[1][k] = s[1]; ch[2][k] = s[2];
            mean[0] += s[0]; mean[1] += s[1]; mean[2] += s[2];
            L[k] = luma(s[0], s[1], s[2]);
            chromaSum += Math.max(s[0], s[1], s[2]) - Math.min(s[0], s[1], s[2]);
        }
        for (c = 0; c < 3; c++) { mean[c] /= n; }
        var cq = [], lq = quantiles(L, [CFG.loPct, 0.25, 0.5, 0.75, CFG.hiPct]);
        for (c = 0; c < 3; c++) { cq.push(quantiles(ch[c], [CFG.loPct, CFG.hiPct])); }

        var l25 = lq[1], l75 = lq[3];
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
            lo: [cq[0][0], cq[1][0], cq[2][0]],
            hi: [cq[0][1], cq[1][1], cq[2][1]],
            medLuma: lq[2],
            lumaLo: lq[0],
            lumaHi: lq[4],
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
        var K = CFG.lutKnots, qs = [], k;
        for (k = 0; k < K; k++) { qs.push(CFG.lutQLo + (CFG.lutQHi - CFG.lutQLo) * k / (K - 1)); }
        var qa = quantiles(ps, qs), qr = quantiles(pr, qs), xs = [], ys = [];
        for (k = 0; k < K; k++) {
            if (xs.length > 0 && qa[k] <= xs[xs.length - 1] + 1e-4) {    // flat spot: merge knots
                ys[ys.length - 1] = (ys[ys.length - 1] + qr[k]) / 2;
                continue;
            }
            xs.push(qa[k]); ys.push(qr[k]);
        }
        if (xs.length < 2) {                                          // no spread: just shift
            var sh = ys.length ? ys[0] - xs[0] : 0;
            return { lo: 0, hi: 1, step: 1, d: [sh, sh] };
        }
        var lo = xs[0], hi = xs[xs.length - 1], T = CFG.lutTable, d = new Array(T), j = 0, t;
        for (t = 0; t < T; t++) {
            var xv = lo + (hi - lo) * t / (T - 1);
            while (j < xs.length - 2 && xv > xs[j + 1]) { j++; }
            var f = clamp((xv - xs[j]) / (xs[j + 1] - xs[j]), 0, 1);
            d[t] = ys[j] + f * (ys[j + 1] - ys[j]) - xv;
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

    // Moves one colour (array, changed in place) through one round of three directions.
    function applyStep(step, c) {
        for (var a = 0; a < 3; a++) {
            var ax = step.axes[a], s = mapShift(step.maps[a], c[0] * ax[0] + c[1] * ax[1] + c[2] * ax[2]);
            c[0] += s * ax[0]; c[1] += s * ax[1]; c[2] += s * ax[2];
        }
    }

    /*
     * Builds the transfer from the clip's samples `src` to the reference's samples `ref` (both
     * lists of [r,g,b]), one round per step() call so the work can be spread out. step() returns
     * true when all rounds are done; result() is then { steps: [...] }.
     */
    function TransferBuilder(src, ref, iterations) {
        this.cur = [];
        for (var k = 0; k < src.length; k++) { this.cur.push([src[k][0], src[k][1], src[k][2]]); }
        this.ref = ref;
        this.bases = transferBases(iterations);
        this.n = iterations;
        this.steps = [];
    }
    TransferBuilder.prototype.step = function () {
        if (this.steps.length >= this.n) { return true; }
        var axes = this.bases[this.steps.length], maps = [], a, k, cur = this.cur, ref = this.ref;
        for (a = 0; a < 3; a++) {
            var ax = axes[a], ps = new Array(cur.length), pr = new Array(ref.length);
            for (k = 0; k < cur.length; k++) { ps[k] = cur[k][0] * ax[0] + cur[k][1] * ax[1] + cur[k][2] * ax[2]; }
            for (k = 0; k < ref.length; k++) { pr[k] = ref[k][0] * ax[0] + ref[k][1] * ax[1] + ref[k][2] * ax[2]; }
            maps.push(makeAxisMap(ps, pr));
        }
        var step = { axes: axes, maps: maps };
        for (k = 0; k < cur.length; k++) { applyStep(step, cur[k]); }
        this.steps.push(step);
        return this.steps.length >= this.n;
    };
    TransferBuilder.prototype.result = function () {
        var steps = this.steps;
        return {
            steps: steps,
            apply: function (c) { for (var i = 0; i < steps.length; i++) { applyStep(steps[i], c); } }
        };
    };

    function buildTransfer(src, ref, iterations) {
        var tb = new TransferBuilder(src, ref, iterations);
        while (!tb.step()) { /* keep going */ }
        return tb.result();
    }

    // Runs one colour through a transfer (either method). Returns a new [r,g,b].
    function applyTransfer(T, rgb) {
        var c = [rgb[0], rgb[1], rgb[2]];
        T.apply(c);
        return c;
    }


    // ---------------------------------------------------------------------------------------------
    // Smart match: colour-by-colour transfer that keeps the clip looking natural.
    //
    // The "Full" transfer above makes the clip's whole colour spread copy the reference's. When
    // the two shots contain different things (a reference that is mostly teal sky vs. a clip that
    // is mostly faces), that drags colours where they don't belong and looks "slapped on". Smart
    // match instead:
    //   1. works in Oklab, a colour space where distances look even to the eye
    //      (L = brightness, a/b = colour);
    //   2. matches brightness with a tone curve whose steepness is limited, so it can't crush
    //      shadows, clip highlights or flatten detail (that's what keeps it looking HD);
    //   3. groups the colours of each shot into families with k-means (skin, sky, foliage, dark
    //      shadows, bright neutrals ...);
    //   4. moves each of the clip's families towards the reference families that are most like it
    //      in brightness and colour. So skin goes towards the reference's skin or warm tones,
    //      shadows take the reference's shadow tint, skies take its sky colour. Skin tones are
    //      protected from big hue changes;
    //   5. blends those moves smoothly through the colour cube, so every colour in between
    //      changes gradually (no edges, no banding).
    // ---------------------------------------------------------------------------------------------
    function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    function linearToSrgb(c) {
        c = clamp(c, 0, 1);
        return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    }
    function cbrt(x) { return x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3); }

    // sRGB (0..1) -> Oklab [L, a, b] (Bjorn Ottosson's published matrices).
    function toOklab(rgb, out) {
        var r = srgbToLinear(clamp(rgb[0], 0, 1)), g = srgbToLinear(clamp(rgb[1], 0, 1)),
            b = srgbToLinear(clamp(rgb[2], 0, 1));
        var l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
        var m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
        var s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
        out = out || [0, 0, 0];
        out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
        out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
        out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
        return out;
    }

    function fromOklab(lab, out) {
        var l = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
        var m = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
        var s = lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2];
        l = l * l * l; m = m * m * m; s = s * s * s;
        out = out || [0, 0, 0];
        out[0] = linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
        out[1] = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
        out[2] = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076764010 * s);
        return out;
    }

    function isSkinTone(L, a, b) {
        var C = Math.sqrt(a * a + b * b), h = Math.atan2(b, a) * 180 / Math.PI;
        var S = CFG.smart;
        return C >= S.skinCMin && C <= S.skinCMax && h >= S.skinHueMin && h <= S.skinHueMax &&
            L >= S.skinLMin && L <= S.skinLMax;
    }

    // 0..1: how much a colour looks like skin (soft edges around the isSkinTone box).
    function skinWeight(L, a, b) {
        var S = CFG.smart, C = Math.sqrt(a * a + b * b), h = Math.atan2(b, a) * 180 / Math.PI;
        var ramp = function (v, lo, hi, soft) {
            if (v < lo - soft || v > hi + soft) { return 0; }
            if (v < lo) { return (v - lo + soft) / soft; }
            if (v > hi) { return (hi + soft - v) / soft; }
            return 1;
        };
        return ramp(h, S.skinHueMin, S.skinHueMax, 12) * ramp(C, S.skinCMin, S.skinCMax, 0.015) *
            ramp(L, S.skinLMin, S.skinLMax, 0.08);
    }

    /*
     * Brightness curve: percentile-matches the clip's L to the reference's L, then limits how
     * steep or flat any part of the curve may be (CFG.smart.slopeMin..slopeMax), working outwards
     * from the midtones. Stored like makeAxisMap: a table of shifts.
     */
    function makeToneCurve(srcL, refL) {
        var S = CFG.smart, K = S.toneKnots, qs = [], k;
        for (k = 0; k < K; k++) { qs.push(S.toneQLo + (S.toneQHi - S.toneQLo) * k / (K - 1)); }
        var qa = quantiles(srcL, qs), qr = quantiles(refL, qs), xs = [], ys = [];
        for (k = 0; k < K; k++) {
            if (xs.length > 0 && qa[k] <= xs[xs.length - 1] + 1e-3) { continue; }
            xs.push(qa[k]); ys.push(qa[k] + S.toneAmount * (qr[k] - qa[k]));
        }
        if (xs.length < 2) {
            var sh = ys.length ? ys[0] - xs[0] : 0;
            return { lo: 0, hi: 1, step: 1, d: [sh, sh] };
        }
        var mid = Math.floor(xs.length / 2), slope;
        for (k = mid + 1; k < xs.length; k++) {
            slope = clamp((ys[k] - ys[k - 1]) / (xs[k] - xs[k - 1]), S.slopeMin, S.slopeMax);
            ys[k] = ys[k - 1] + slope * (xs[k] - xs[k - 1]);
        }
        for (k = mid - 1; k >= 0; k--) {
            slope = clamp((ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]), S.slopeMin, S.slopeMax);
            ys[k] = ys[k + 1] - slope * (xs[k + 1] - xs[k]);
        }
        var lo = xs[0], hi = xs[xs.length - 1], T = CFG.lutTable, d = new Array(T), j = 0, t;
        for (t = 0; t < T; t++) {
            var xv = lo + (hi - lo) * t / (T - 1);
            while (j < xs.length - 2 && xv > xs[j + 1]) { j++; }
            var f = clamp((xv - xs[j]) / (xs[j + 1] - xs[j]), 0, 1);
            d[t] = ys[j] + f * (ys[j + 1] - ys[j]) - xv;
        }
        return { lo: lo, hi: hi, step: (hi - lo) / (T - 1), d: d };
    }

    /*
     * k-means on Oklab points (colour weighted by CFG.smart.chromaWeight). Starts from
     * brightness bands plus the most distinct colours, so different hues at the same brightness
     * (skin vs. sky) get their own families. Returns [{ L, a, b, n, spread }].
     */
    function kmeansLab(pts, K, iters) {
        var n = pts.length, cw = CFG.smart.chromaWeight, P = new Array(n), i, j, k, it;
        for (i = 0; i < n; i++) { P[i] = [pts[i][0], pts[i][1] * cw, pts[i][2] * cw]; }
        K = Math.min(K, n);
        var centers = [], K1 = Math.ceil(K / 2), Ls = new Array(n);
        for (i = 0; i < n; i++) { Ls[i] = P[i][0]; }
        var bounds = [];
        for (k = 0; k <= K1; k++) { bounds.push(k / K1); }
        var cuts = quantiles(Ls, bounds);
        for (k = 0; k < K1; k++) {
            var sum = [0, 0, 0], cnt = 0;
            for (i = 0; i < n; i++) {
                if (P[i][0] >= cuts[k] && (P[i][0] < cuts[k + 1] || k === K1 - 1)) {
                    sum[0] += P[i][0]; sum[1] += P[i][1]; sum[2] += P[i][2]; cnt++;
                }
            }
            if (cnt > 0) { centers.push([sum[0] / cnt, sum[1] / cnt, sum[2] / cnt]); }
        }
        var minD = new Array(n);
        for (i = 0; i < n; i++) { minD[i] = Infinity; }
        while (centers.length < K) {                     // add the most distinct colours
            var best = -1, bestD = -1, cl = centers[centers.length - 1];
            for (i = 0; i < n; i++) {
                var dx = P[i][0] - cl[0], dy = P[i][1] - cl[1], dz = P[i][2] - cl[2];
                var dd = dx * dx + dy * dy + dz * dz;
                if (dd < minD[i]) { minD[i] = dd; }
                if (minD[i] > bestD) { bestD = minD[i]; best = i; }
            }
            if (best < 0 || bestD <= 1e-8) { break; }
            centers.push([P[best][0], P[best][1], P[best][2]]);
        }
        var assign = new Array(n);
        for (it = 0; it < iters; it++) {
            for (i = 0; i < n; i++) {
                var bk = 0, bd = Infinity;
                for (k = 0; k < centers.length; k++) {
                    var ex = P[i][0] - centers[k][0], ey = P[i][1] - centers[k][1], ez = P[i][2] - centers[k][2];
                    var e = ex * ex + ey * ey + ez * ez;
                    if (e < bd) { bd = e; bk = k; }
                }
                assign[i] = bk;
            }
            var acc = [];
            for (k = 0; k < centers.length; k++) { acc.push([0, 0, 0, 0]); }
            for (i = 0; i < n; i++) {
                var A = acc[assign[i]];
                A[0] += P[i][0]; A[1] += P[i][1]; A[2] += P[i][2]; A[3]++;
            }
            for (k = 0; k < centers.length; k++) {
                if (acc[k][3] > 0) { centers[k] = [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3]]; }
            }
        }
        var out = [], spread = [], cnts = [];
        for (k = 0; k < centers.length; k++) { spread.push(0); cnts.push(0); }
        for (i = 0; i < n; i++) {
            k = assign[i];
            var fx = P[i][0] - centers[k][0], fy = P[i][1] - centers[k][1], fz = P[i][2] - centers[k][2];
            spread[k] += fx * fx + fy * fy + fz * fz; cnts[k]++;
        }
        for (k = 0; k < centers.length; k++) {
            if (cnts[k] === 0) { continue; }
            out.push({ L: centers[k][0], a: centers[k][1] / cw, b: centers[k][2] / cw, n: cnts[k],
                spread: Math.sqrt(spread[k] / cnts[k]) });
        }
        return out;
    }

    /*
     * Builds the Smart transfer, one stage per step() call (convert, tone curve, cluster clip,
     * cluster reference, match). result() then has apply(c) for any colour.
     */
    function SmartBuilder(src, ref, opts) {
        this.src = src; this.ref = ref; this.stage = 0;
        this.K = (opts && opts.families) || CFG.smart.families;
        this.iters = CFG.smart.kmeansIters;
    }
    SmartBuilder.prototype.step = function () {
        var S = CFG.smart, i, j;
        if (this.stage === 0) {
            this.sl = []; this.rl = [];
            for (i = 0; i < this.src.length; i++) { this.sl.push(toOklab(this.src[i])); }
            for (i = 0; i < this.ref.length; i++) { this.rl.push(toOklab(this.ref[i])); }
        } else if (this.stage === 1) {
            var sL = new Array(this.sl.length), rL = new Array(this.rl.length);
            for (i = 0; i < this.sl.length; i++) { sL[i] = this.sl[i][0]; }
            for (i = 0; i < this.rl.length; i++) { rL[i] = this.rl[i][0]; }
            this.tone = makeToneCurve(sL, rL);
            for (i = 0; i < this.sl.length; i++) {           // clip colours after the tone curve
                this.sl[i] = [this.sl[i][0] + mapShift(this.tone, this.sl[i][0]), this.sl[i][1], this.sl[i][2]];
            }
        } else if (this.stage === 2) {
            this.clipFam = kmeansLab(this.sl, this.K, this.iters);
        } else if (this.stage === 3) {
            this.refFam = kmeansLab(this.rl, this.K, this.iters);
        } else if (this.stage === 4) {
            // Each clip family is compared with the reference families that look like it AND with
            // the clip families that look like it, using the same weights. The move is the
            // difference between the two neighbourhoods, so a colour the two shots already share
            // stays put, and identical shots give no change at all.
            var N = this.sl.length, M = this.rl.length, kernels = [], ga = 0, gb = 0, cw = S.chromaWeight;
            var self = this;
            var hood = function (f, fams, total) {
                var ws = 0, a = 0, b = 0, cc = 0, best = null, bestCost = Infinity, q;
                for (q = 0; q < fams.length; q++) {
                    var r = fams[q], dL = f.L - r.L, da0 = f.a - r.a, db0 = f.b - r.b;
                    var cost = dL * dL / (S.matchL * S.matchL) + (da0 * da0 + db0 * db0) / (S.matchAB * S.matchAB);
                    var w = (r.n / total) * Math.exp(-0.5 * cost);
                    if (cost < bestCost) { bestCost = cost; best = r; }
                    ws += w; a += w * r.a; b += w * r.b; cc += w * Math.sqrt(r.a * r.a + r.b * r.b);
                }
                if (ws < 1e-12) { return { a: best.a, b: best.b, C: Math.sqrt(best.a * best.a + best.b * best.b) }; }
                return { a: a / ws, b: b / ws, C: cc / ws };
            };
            for (i = 0; i < this.clipFam.length; i++) {
                var f = this.clipFam[i], hr = hood(f, this.refFam, M), hc = hood(f, self.clipFam, N);
                var fC = Math.sqrt(f.a * f.a + f.b * f.b), skin = isSkinTone(f.L, f.a, f.b);
                // target: the family's colour moved by the hue/colour difference of the two neighbourhoods
                var ta = f.a + (hr.a - hc.a), tb = f.b + (hr.b - hc.b);
                var tC = Math.max(0, fC + (hr.C - hc.C)), tm = Math.sqrt(ta * ta + tb * tb);
                if (tm > 1e-4) { ta *= tC / tm; tb *= tC / tm; }
                var keep = skin ? S.skinHueKeep : S.hueKeep;
                if (fC > 0.02 && tC > 0.02 && keep > 0) {       // keep part of the clip's own hue
                    var hO = Math.atan2(f.b, f.a), hT = Math.atan2(tb, ta), dh = hT - hO;
                    while (dh > Math.PI) { dh -= 2 * Math.PI; }
                    while (dh < -Math.PI) { dh += 2 * Math.PI; }
                    var h = hO + (1 - keep) * dh;
                    ta = tC * Math.cos(h); tb = tC * Math.sin(h);
                }
                var sa = ta - f.a, sb = tb - f.b, sm = Math.sqrt(sa * sa + sb * sb);
                var maxS = skin ? S.skinMaxShift : S.maxShift;
                if (sm > maxS) { sa *= maxS / sm; sb *= maxS / sm; }
                kernels.push({ c: [f.L, f.a * cw, f.b * cw], s2: Math.pow(clamp(f.spread, S.sigmaMin, S.sigmaMax), 2),
                    w: Math.sqrt(f.n / N), da: sa, db: sb, skin: skin });
                ga += f.n * sa; gb += f.n * sb;
            }
            this.kernels = kernels;
            this.global = { da: ga / N, db: gb / N };
            // The overall tint at each brightness (teal shadows, warm highlights ...): the
            // reference's average colour at that brightness minus the clip's. Used per pixel, so
            // whites and blacks that belong to no family still get the grade's tint.
            // (each shot is first binned by brightness, so this stays quick in ExtendScript)
            var BT = S.bandTable, band = [], s2 = S.bandSigma * S.bandSigma, HB = 256;
            var binned = function (pts) {
                var h = [], q, k2;
                for (q = 0; q < HB; q++) { h.push([0, 0, 0]); }
                for (q = 0; q < pts.length; q++) {
                    k2 = clamp(Math.floor(pts[q][0] * HB), 0, HB - 1);
                    h[k2][0]++; h[k2][1] += pts[q][1]; h[k2][2] += pts[q][2];
                }
                return h;
            };
            var rl = binned(this.rl), sl = binned(this.sl);
            var avgAt = function (L, h) {
                var ws = 0, a = 0, b = 0, q;
                for (q = 0; q < HB; q++) {
                    if (h[q][0] === 0) { continue; }
                    var d = (q + 0.5) / HB - L, w = Math.exp(-0.5 * d * d / s2);
                    ws += w * h[q][0]; a += w * h[q][1]; b += w * h[q][2];
                }
                return ws > 1e-6 ? [a / ws, b / ws, ws] : null;
            };
            for (i = 0; i < BT; i++) {
                var Lb = i / (BT - 1), ar = avgAt(Lb, rl), ac = avgAt(Lb, sl), ba = 0, bb = 0;
                if (ar && ac) {
                    ba = ar[0] - ac[0]; bb = ar[1] - ac[1];
                    var bm = Math.sqrt(ba * ba + bb * bb);
                    if (bm > S.maxShift) { ba *= S.maxShift / bm; bb *= S.maxShift / bm; }
                }
                band.push([ba, bb]);
            }
            // brightness levels neither shot has use the nearest level that both have
            for (i = 1; i < BT; i++) { if (band[i][0] === 0 && band[i][1] === 0) { band[i] = band[i - 1]; } }
            for (i = BT - 2; i >= 0; i--) { if (band[i][0] === 0 && band[i][1] === 0) { band[i] = band[i + 1]; } }
            this.band = band;
        }
        this.stage++;
        return this.stage >= 5;
    };
    SmartBuilder.prototype.result = function () {
        var tone = this.tone, kernels = this.kernels, glob = this.global, band = this.band, S = CFG.smart;
        var cw = S.chromaWeight, BT = band.length, mix = S.bandMix, lab = [0, 0, 0];
        return {
            kernels: kernels, tone: tone, band: band,
            apply: function (c) {
                toOklab(c, lab);
                var L = lab[0] + mapShift(tone, lab[0]);
                var ws = S.globalWeight, sa = S.globalWeight * glob.da, sb = S.globalWeight * glob.db, k;
                for (k = 0; k < kernels.length; k++) {
                    var K = kernels[k], dx = L - K.c[0], dy = lab[1] * cw - K.c[1], dz = lab[2] * cw - K.c[2];
                    var w = K.w * Math.exp(-0.5 * (dx * dx + dy * dy + dz * dz) / K.s2);
                    ws += w; sa += w * K.da; sb += w * K.db;
                }
                sa /= ws; sb /= ws;
                // tint for this brightness, eased off on skin
                var x = clamp(L, 0, 1) * (BT - 1), i0 = Math.min(BT - 2, Math.floor(x)), f = x - i0;
                var skinW = skinWeight(lab[0], lab[1], lab[2]);
                var bmix = mix * (1 - S.skinBandCut * skinW);
                sa = (1 - mix) * sa + bmix * (band[i0][0] + f * (band[i0 + 1][0] - band[i0][0]));
                sb = (1 - mix) * sb + bmix * (band[i0][1] + f * (band[i0 + 1][1] - band[i0][1]));
                // skin can only move a little, whatever the families around it do
                var cap = S.maxShift + skinW * (S.skinMaxShift - S.maxShift), m = Math.sqrt(sa * sa + sb * sb);
                if (m > cap) { sa *= cap / m; sb *= cap / m; }
                lab[0] = L; lab[1] += sa; lab[2] += sb;
                fromOklab(lab, c);
            }
        };
    };

    function buildSmartTransfer(src, ref, opts) {
        var sb = new SmartBuilder(src, ref, opts);
        while (!sb.step()) { /* keep going */ }
        return sb.result();
    }

    /*
     * Bakes the transfer into a LUT. The transfer is evaluated on a small M x M x M grid (one blue
     * slice per step() call), smoothed, and then smoothly resized to the output size N in finish().
     * The transfer is smooth, so this looks the same as evaluating every point of a big LUT, at a
     * fraction of the work (17^3 = 4,913 points instead of 33^3 = 35,937).
     */
    function LutBaker(T, M) {
        this.T = T; this.M = M; this.b = 0;
        this.d = new Array(M * M * M * 3);
    }
    LutBaker.prototype.step = function () {
        var M = this.M, b = this.b, T = this.T, d = this.d, g, r, c = [0, 0, 0];
        if (b >= M) { return true; }
        for (g = 0; g < M; g++) {
            for (r = 0; r < M; r++) {
                c[0] = r / (M - 1); c[1] = g / (M - 1); c[2] = b / (M - 1);
                T.apply(c);
                var i = ((b * M + g) * M + r) * 3;
                d[i] = c[0] - r / (M - 1); d[i + 1] = c[1] - g / (M - 1); d[i + 2] = c[2] - b / (M - 1);
            }
        }
        this.b++;
        return this.b >= M;
    };
    // strength 0..1 blends with "no change"; `smooth` passes of a [1 2 1] filter along each axis
    // stop neighbouring points jumping apart (no banding); N = output LUT size. finishStep() does
    // the smoothing, then one blue slice of the output per call; it returns true when done.
    LutBaker.prototype.finishStep = function (strength, smooth, N) {
        var M = this.M, r, g, b, c, i;
        if (!this.smoothed) {
            var n3 = M * M * M, d = this.d, pass, axis, strides = [3, M * 3, M * M * 3];
            for (pass = 0; pass < smooth; pass++) {
                for (axis = 0; axis < 3; axis++) {
                    var nd = new Array(n3 * 3), st = strides[axis];
                    for (b = 0; b < M; b++) {
                        for (g = 0; g < M; g++) {
                            for (r = 0; r < M; r++) {
                                var pos = (axis === 0) ? r : (axis === 1 ? g : b);
                                i = ((b * M + g) * M + r) * 3;
                                var lo = pos > 0 ? i - st : i, hi = pos < M - 1 ? i + st : i;
                                for (c = 0; c < 3; c++) { nd[i + c] = (d[lo + c] + 2 * d[i + c] + d[hi + c]) / 4; }
                            }
                        }
                    }
                    d = nd;
                }
            }
            this.small = { size: M, data: d };
            this.out = new Array(N * N * N * 3);
            this.ob = 0;
            this.smoothed = true;
            return false;
        }
        var data = this.out, sh = [0, 0, 0], x = [0, 0, 0];
        b = this.ob;
        for (g = 0; g < N; g++) {
            for (r = 0; r < N; r++) {
                x[0] = r / (N - 1); x[1] = g / (N - 1); x[2] = b / (N - 1);
                trilinear(this.small, x, sh);
                i = ((b * N + g) * N + r) * 3;
                data[i] = clamp(x[0] + strength * sh[0], 0, 1);
                data[i + 1] = clamp(x[1] + strength * sh[1], 0, 1);
                data[i + 2] = clamp(x[2] + strength * sh[2], 0, 1);
            }
        }
        this.ob++;
        return this.ob >= N;
    };
    LutBaker.prototype.result = function (N) { return { size: N, data: this.out }; };
    LutBaker.prototype.finish = function (strength, smooth, N) {
        while (!this.finishStep(strength, smooth, N)) { /* keep going */ }
        return this.result(N);
    };

    // Trilinear lookup in a grid { size, data }, written into `out`.
    function trilinear(grid, rgb, out) {
        var N = grid.size, m = N - 1, D = grid.data, p0, p1, p2, f0, f1, f2, x;
        x = clamp(rgb[0], 0, 1) * m; p0 = Math.min(Math.floor(x), m - 1); f0 = x - p0;
        x = clamp(rgb[1], 0, 1) * m; p1 = Math.min(Math.floor(x), m - 1); f1 = x - p1;
        x = clamp(rgb[2], 0, 1) * m; p2 = Math.min(Math.floor(x), m - 1); f2 = x - p2;
        out[0] = 0; out[1] = 0; out[2] = 0;
        for (var db = 0; db < 2; db++) {
            for (var dg = 0; dg < 2; dg++) {
                for (var dr = 0; dr < 2; dr++) {
                    var w = (dr ? f0 : 1 - f0) * (dg ? f1 : 1 - f1) * (db ? f2 : 1 - f2);
                    var i = (((p2 + db) * N + (p1 + dg)) * N + (p0 + dr)) * 3;
                    out[0] += w * D[i]; out[1] += w * D[i + 1]; out[2] += w * D[i + 2];
                }
            }
        }
        return out;
    }

    function buildLut(T, N, strength, smooth) {
        var baker = new LutBaker(T, Math.min(N, CFG.lutComputeSize));
        while (!baker.step()) { /* keep going */ }
        return baker.finish(strength, smooth, N);
    }

    // Looks a colour up in a LUT (used to predict the result).
    function sampleLut(lut, rgb) { return trilinear(lut, rgb, [0, 0, 0]); }

    // Writes the LUT as the text of a standard .cube file (Adobe / Resolve format), a slice of
    // lines per step() call. text() once step() has returned true.
    function CubeWriter(lut, title) {
        this.lut = lut; this.i = 0;
        this.parts = [
            "TITLE \"" + String(title).replace(/"/g, "'") + "\"",
            "# Made by " + SCRIPT_NAME + " " + VERSION,
            "LUT_3D_SIZE " + lut.size,
            "DOMAIN_MIN 0.0 0.0 0.0",
            "DOMAIN_MAX 1.0 1.0 1.0"
        ];
    }
    CubeWriter.prototype.step = function () {
        var D = this.lut.data, total = this.lut.size * this.lut.size * this.lut.size;
        var end = Math.min(total, this.i + CFG.cubeLinesPerStep), lines = [], i;
        for (i = this.i; i < end; i++) {
            lines.push(D[i * 3].toFixed(5) + " " + D[i * 3 + 1].toFixed(5) + " " + D[i * 3 + 2].toFixed(5));
        }
        this.parts.push(lines.join("\n"));
        this.i = end;
        return this.i >= total;
    };
    CubeWriter.prototype.text = function () { return this.parts.join("\n") + "\n"; };

    function lutToCube(lut, title) {
        var w = new CubeWriter(lut, title);
        while (!w.step()) { /* keep going */ }
        return w.text();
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
            sampleLut: sampleLut, lutToCube: lutToCube, transferBases: transferBases, quantiles: quantiles,
            TransferBuilder: TransferBuilder, LutBaker: LutBaker, CubeWriter: CubeWriter,
            SmartBuilder: SmartBuilder, buildSmartTransfer: buildSmartTransfer, toOklab: toOklab,
            fromOklab: fromOklab, isSkinTone: isSkinTone, kmeansLab: kmeansLab,
            QUALITY: QUALITY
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

    Probe.prototype.remove = function () {
        try { this.text.remove(); } catch (e) { /* already gone */ }
    };

    function snapToFrame(t, frameDuration) {
        return Math.floor(t / frameDuration + 1e-6) * frameDuration;
    }

    function isStill(item) {
        try { return item instanceof FootageItem && item.mainSource.isStill; } catch (e) { return false; }
    }

    // Reference analysis results are cached, so matching more shots to the same look is quick.
    var refCache = { key: null, info: null };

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

    // Writes a plain-ASCII text file (helper scripts: no byte-order mark, which would break them).
    // Line endings are written out explicitly (CR LF for Windows scripts), not left to translation.
    function writeAsciiFile(file, text, windowsLines) {
        file.encoding = "BINARY";
        file.lineFeed = "Unix";
        if (!file.open("w")) { throw new Error("Couldn't write " + file.fsName + " (" + file.error + ")"); }
        file.write(windowsLines ? text.replace(/\r?\n/g, "\r\n") : text);
        file.close();
    }

    /*
     * Filling in AE's LUT file box automatically.
     *
     * After Effects doesn't let scripts set Apply Color LUT's file: it always opens a file box when
     * the effect is added, and the script is paused until that box closes. So, just before adding
     * the effect, the script starts a tiny helper program in the background. The helper waits for
     * After Effects' file box to appear, types the LUT's path into it and presses Enter. A "stop"
     * file tells the helper to quit once the effect is in (it also gives up by itself after
     * 25 seconds), so it never touches any other window.
     *   Windows: a PowerShell script, started hidden through a one-line VBScript (so no console
     *            window flashes up and AE isn't kept waiting).
     *   Mac:     an AppleScript run by osascript. macOS asks once for Accessibility permission
     *            (System Settings > Privacy & Security > Accessibility) before it can type.
     * If the helper can't do its job, the file box simply stays open for the user to pick the file
     * (its path is also on the clipboard), and the check after applying says if the LUT is missing.
     */
    var AUTOFILL_PS1 = [
        "param([string]$Lut, [string]$Flag)",
        "$ErrorActionPreference = 'SilentlyContinue'",
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -TypeDefinition @'",
        "using System; using System.Text; using System.Runtime.InteropServices;",
        "public static class ColorMatchWin {",
        "  [DllImport(\"user32.dll\")] public static extern IntPtr GetForegroundWindow();",
        "  [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);",
        "  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);",
        "}",
        "'@",
        "$deadline = (Get-Date).AddSeconds(25)",
        "while ((Get-Date) -lt $deadline) {",
        "  if (Test-Path -LiteralPath $Flag) { exit }",
        "  $h = [ColorMatchWin]::GetForegroundWindow()",
        "  if ($h -ne [IntPtr]::Zero) {",
        "    $sb = New-Object System.Text.StringBuilder 64",
        "    [void][ColorMatchWin]::GetClassName($h, $sb, 64)",
        "    if ($sb.ToString() -eq '#32770') {",
        "      $owner = 0",
        "      [void][ColorMatchWin]::GetWindowThreadProcessId($h, [ref]$owner)",
        "      $p = Get-Process -Id $owner",
        "      if ($p -and $p.ProcessName -like 'AfterFX*') {",
        "        Start-Sleep -Milliseconds 500",
        "        [System.Windows.Forms.Clipboard]::SetText($Lut)",
        "        [System.Windows.Forms.SendKeys]::SendWait('^a')",
        "        [System.Windows.Forms.SendKeys]::SendWait('^v')",
        "        Start-Sleep -Milliseconds 200",
        "        [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')",
        "        exit",
        "      }",
        "    }",
        "  }",
        "  Start-Sleep -Milliseconds 150",
        "}"
    ].join("\n");

    var AUTOFILL_VBS = [
        "' Starts the ColorMatch helper hidden, without waiting for it.",
        "Set a = WScript.Arguments",
        "q = Chr(34)",
        "CreateObject(\"WScript.Shell\").Run \"powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File \" & q & a(0) & q & \" -Lut \" & q & a(1) & q & \" -Flag \" & q & a(2) & q, 0, False"
    ].join("\n");

    var AUTOFILL_APPLESCRIPT = [
        "on run argv",
        "  set lutPath to item 1 of argv",
        "  set flagPath to item 2 of argv",
        "  repeat 160 times",
        "    if (do shell script \"test -e \" & quoted form of flagPath & \" && echo y || echo n\") is \"y\" then return",
        "    try",
        "      tell application \"System Events\"",
        "        set p to first application process whose frontmost is true",
        "        if name of p starts with \"After Effects\" then",
        "          set w to window 1 of p",
        "          if (subrole of w is \"AXDialog\") or ((count of sheets of w) > 0) then",
        "            delay 0.5",
        "            keystroke \"g\" using {command down, shift down}",
        "            delay 0.7",
        "            keystroke lutPath",
        "            delay 0.4",
        "            keystroke return",
        "            delay 0.9",
        "            keystroke return",
        "            return",
        "          end if",
        "        end if",
        "      end tell",
        "    end try",
        "    delay 0.15",
        "  end repeat",
        "end run"
    ].join("\n");

    function shellQuote(t) { return "'" + String(t).replace(/'/g, "'\\''") + "'"; }

    // Starts the helper. Returns a function that tells it to stop, or null if it couldn't start.
    function startLutAutoFill(cubeFile, log) {
        try {
            var tmp = Folder.temp.fsName, isWin = $.os.indexOf("Windows") !== -1;
            var flag = new File(tmp + "/ColorMatch_autofill.stop");
            if (flag.exists) { flag.remove(); }
            if (isWin) {
                var ps1 = new File(tmp + "/ColorMatch_autofill.ps1"), vbs = new File(tmp + "/ColorMatch_autofill.vbs");
                writeAsciiFile(ps1, AUTOFILL_PS1, true);
                writeAsciiFile(vbs, AUTOFILL_VBS, true);
                system.callSystem("wscript.exe //B //Nologo \"" + vbs.fsName + "\" \"" + ps1.fsName + "\" \"" +
                    cubeFile.fsName + "\" \"" + flag.fsName + "\"");
            } else {
                var scpt = new File(tmp + "/ColorMatch_autofill.applescript");
                writeAsciiFile(scpt, AUTOFILL_APPLESCRIPT, false);
                copyToClipboard(cubeFile.fsName);
                system.callSystem("osascript " + shellQuote(scpt.fsName) + " " + shellQuote(cubeFile.fsName) + " " +
                    shellQuote(flag.fsName) + " > /dev/null 2>&1 &");
            }
            return function () {
                try { writeAsciiFile(flag, "stop", false); } catch (e) { /* the helper times out anyway */ }
            };
        } catch (err) {
            if (log) { log("   (couldn't start the file-box helper: " + err.message + ")"); }
            return null;
        }
    }

    // One-time note for Mac users about the Accessibility permission the helper needs.
    function explainMacAutoFillOnce() {
        if ($.os.indexOf("Windows") !== -1) { return; }
        var sec = "ColorMatchGrader", key = "macAutoFillExplained";
        try { if (app.settings.haveSetting(sec, key)) { return; } } catch (e) { return; }
        alert("ColorMatch Grader fills in After Effects' LUT file box for you.\n\nThe first time, macOS may ask " +
            "to let After Effects / osascript control your computer (System Settings > Privacy & Security > " +
            "Accessibility). Allow it once and the LUT is loaded automatically from then on.\n\nIf the file box " +
            "stays open, paste the path (it's on your clipboard) or pick the file shown in the panel's log.", SCRIPT_NAME);
        try { app.settings.saveSetting(sec, key, "1"); } catch (e2) { /* ignore */ }
    }

    /*
     * Adds Apply Color LUT for a LUT file. After Effects doesn't let scripts set the LUT path, and
     * it asks for the file itself when the effect is added. With autoFill the helper above answers
     * that file box; without it, the user is told exactly which file to pick first.
     * Returns false if this copy of AE has no Apply Color LUT.
     */
    function addLutEffect(layer, cubeFile, autoFill, log) {
        var mn = firstAddable(layer, LUT_EFFECT);
        if (!mn) { return false; }
        var stop = null;
        if (autoFill) {
            explainMacAutoFillOnce();
            stop = startLutAutoFill(cubeFile, log);
        }
        if (!stop) {
            var clip = copyToClipboard(cubeFile.fsName);
            alert("After Effects will now ask you for a LUT file.\n\nPick this one:\n\n" + cubeFile.fsName +
                (clip ? "\n\n(The path is on your clipboard: paste it into the File name box.)" : ""),
                SCRIPT_NAME);
        }
        try {
            var e = effectsOf(layer).addProperty(mn);
            e.name = FX.LUT;
        } finally {
            if (stop) { stop(); }
        }
        return true;
    }

    /*
     * "Keep it crisp (HD look)": the grade is calculated and stored in 16 bits per channel (so
     * smooth skies and skin don't break into bands), and a gentle Unsharp Mask brings back the
     * fine detail a colour change can soften. Small radius and a threshold, so it sharpens edges
     * and texture, not noise.
     */
    function useHighBitDepth(log) {
        try {
            if (app.project.bitsPerChannel === 8) {
                app.project.bitsPerChannel = 16;
                log("   project switched to 16 bits per channel (smoother gradients, no banding)");
            }
        } catch (e) { /* not important enough to stop for */ }
    }

    function addCrisp(layer, log) {
        var mn = firstAddable(layer, CRISP_EFFECT);
        if (!mn) { log("   (no Unsharp Mask or Sharpen effect available - skipped the crisp detail)"); return null; }
        var e = effectsOf(layer).addProperty(mn);
        e.name = FX.CRISP;
        if (/Unsharp/.test(mn)) {
            setProp(e, mn === "Unsharp Mask" ? null : mn + "-0001", "Amount", 1, CFG.crisp.amount);
            setProp(e, mn === "Unsharp Mask" ? null : mn + "-0002", "Radius", 2, CFG.crisp.radius);
            setProp(e, mn === "Unsharp Mask" ? null : mn + "-0003", "Threshold", 3, CFG.crisp.threshold);
            log("   crisp detail: Unsharp Mask amount " + CFG.crisp.amount + ", radius " + CFG.crisp.radius +
                ", threshold " + CFG.crisp.threshold);
        } else {
            setProp(e, mn === "Sharpen" ? null : mn + "-0001", "Sharpen Amount", 1, CFG.crisp.sharpen);
            log("   crisp detail: Sharpen " + CFG.crisp.sharpen + " (Unsharp Mask isn't available)");
        }
        return e;
    }

    // =============================================================================================
    // Background jobs: keeping After Effects responsive.
    //
    // A script that runs for more than a few seconds in one go freezes After Effects ("Not
    // responding"), because AE can't redraw while a script runs. So a match is planned as a list
    // of small steps, and app.scheduleTask() runs a slice of them (about a quarter of a second),
    // hands control back to AE so it can breathe and redraw, then carries on. Measuring happens on
    // a temporary copy of each layer, and the finished grade is put on the real layer in one
    // step, so one Ctrl+Z removes it.
    // =============================================================================================
    function now() { return new Date().getTime(); }

    var activeJob = null;
    $.global.ColorMatchGraderTick = function () { if (activeJob) { activeJob.tick(); } };

    function Job(ui, log) {
        this.ui = ui; this.log = log; this.steps = []; this.i = 0;
        this.cancelled = false; this.cleanups = []; this.finishers = [];
        this.started = now(); this.timers = {}; this.timerOrder = [];
    }
    // fn() returns false to be called again (more to do), anything else when the step is done.
    // opts: heavy = makes AE render, so give AE a break after it; undo = name of an undo step
    // (such steps get a slice of their own, so they are a single Ctrl+Z); phase = timing bucket.
    Job.prototype.add = function (label, fn, opts) {
        opts = opts || {};
        this.steps.push({ label: label, fn: fn, heavy: !!opts.heavy, undo: opts.undo || null,
            phase: opts.phase || "other" });
    };
    Job.prototype.onCleanup = function (fn) { this.cleanups.push(fn); };   // runs on cancel / error / end
    Job.prototype.onFinish = function (fn) { this.finishers.push(fn); };   // runs after success only
    Job.prototype.start = function () {
        activeJob = this;
        this.ui.busy(true);
        if (typeof app.scheduleTask === "function") { this.schedule(); }
        else { while (activeJob === this) { this.tick(); } }     // very old AE: run straight through
    };
    Job.prototype.schedule = function () {
        app.scheduleTask("ColorMatchGraderTick()", CFG.tickDelayMs, false);
    };
    Job.prototype.tick = function () {
        if (this.cancelled) { this.end("Cancelled."); return; }
        var t0 = now(), ran = 0;
        var first = this.steps[this.i];
        app.beginUndoGroup(SCRIPT_NAME + ": " + (first.undo || "measuring"));
        try {
            while (this.i < this.steps.length) {
                var st = this.steps[this.i];
                if (st.undo && ran > 0) { break; }                // undo steps start their own slice
                this.ui.status(st.label);
                var ts = now(), result = st.fn();
                if (!this.timers.hasOwnProperty(st.phase)) { this.timers[st.phase] = 0; this.timerOrder.push(st.phase); }
                this.timers[st.phase] += now() - ts;
                ran++;
                if (result !== false) { this.i++; }
                if (st.heavy || st.undo || now() - t0 > CFG.sliceMs) { break; }
                if (this.i < this.steps.length && this.steps[this.i].undo) { break; }
            }
        } catch (e) {
            app.endUndoGroup();
            this.fail(e);
            return;
        }
        app.endUndoGroup();
        this.ui.progress(this.i / this.steps.length);
        if (this.i >= this.steps.length) { this.end(null); } else { this.schedule(); }
    };
    Job.prototype.runCleanups = function () {
        if (this.cleanups.length === 0) { return; }
        app.beginUndoGroup(SCRIPT_NAME + ": tidy up");
        for (var k = this.cleanups.length - 1; k >= 0; k--) {
            try { this.cleanups[k](); } catch (e) { /* already gone */ }
        }
        app.endUndoGroup();
        this.cleanups = [];
    };
    Job.prototype.timingText = function () {
        var parts = [], k;
        for (k = 0; k < this.timerOrder.length; k++) {
            var ph = this.timerOrder[k];
            if (this.timers[ph] >= 50) { parts.push(ph + " " + fmt(this.timers[ph] / 1000, 1) + " s"); }
        }
        return "Total " + fmt((now() - this.started) / 1000, 1) + " s" + (parts.length ? " (" + parts.join(", ") + ")" : "");
    };
    Job.prototype.end = function (message) {
        this.runCleanups();
        activeJob = null;
        if (!message) {
            for (var k = 0; k < this.finishers.length; k++) {
                try { this.finishers[k](); } catch (e) { /* cosmetic only */ }
            }
        }
        this.ui.busy(false);
        this.ui.progress(message ? 0 : 1);
        this.ui.status(message || "Done.");
        this.log((message || "Done.") + " " + this.timingText());
    };
    Job.prototype.fail = function (e) {
        this.runCleanups();
        activeJob = null;
        this.ui.busy(false);
        this.ui.progress(0);
        this.ui.status("Stopped: " + e.toString());
        this.log("ERROR: " + e.toString() + (e.line ? " (line " + e.line + ")" : ""));
        this.log(this.timingText());
        alert("Something went wrong:\n" + e.toString(), SCRIPT_NAME);
    };

    // ---------------------------------------------------------------------------------------------
    // Measuring a layer on a temporary copy, at reduced comp resolution.
    // ---------------------------------------------------------------------------------------------
    var DUP_NAME = "__ColorMatch measuring copy__";

    // Renders at 1/2, 1/3... resolution while measuring: sampleImage() still works in full-size
    // layer coordinates, but each frame costs a fraction to render.
    function setMeasureResolution(comp) {
        var old = comp.resolutionFactor;
        var f = Math.max(1, Math.ceil(comp.width / CFG.measureMaxWidth));
        try { comp.resolutionFactor = [f, f]; } catch (e) { /* leave as is */ }
        return old;
    }

    // M = state object for one layer. Makes the copy and the probe.
    function startMeasure(job, comp, layer, gridX, M) {
        M.dup = layer.duplicate();
        M.dup.name = DUP_NAME;
        removeOurEffects(M.dup);                        // measure without an old ColorMatch grade
        M.probe = new Probe(comp, M.dup, gridX, CFG.exactGridYMax);
        M.oldRes = setMeasureResolution(comp);
        M.samples = [];
        job.onCleanup(function () { endMeasure(comp, M); });
    }

    function endMeasure(comp, M) {
        if (M.probe) { M.probe.remove(); M.probe = null; }
        if (M.dup) { try { M.dup.remove(); } catch (e) { /* gone */ } M.dup = null; }
        if (M.oldRes) { try { comp.resolutionFactor = M.oldRes; } catch (e2) { /* ignore */ } M.oldRes = null; }
    }

    // ---------------------------------------------------------------------------------------------
    // Planning a match as steps.
    // ---------------------------------------------------------------------------------------------

    // Reference: S.ref gets { stats, samples }.
    function planReference(job, item, Q, exact, S, log) {
        var gridX = exact ? Q.exactGridX : Q.gridX;
        var still = isStill(item), n = still ? 1 : Q.refFrames;
        var key = item.id + "/" + n + "/" + gridX, R = {};
        job.add("Opening the reference", function () {
            if (refCache.key === key && refCache.info) { S.ref = refCache.info; R.cached = true; return; }
            var fps = (item.frameRate && item.frameRate > 0) ? item.frameRate : 24;
            var dur = (!still && item.duration > 0) ? item.duration : 1;
            R.comp = app.project.items.addComp(REF_COMP_NAME, item.width, item.height,
                item.pixelAspect || 1, dur, fps);
            job.onCleanup(function () { if (R.comp) { try { R.comp.remove(); } catch (e) { /* gone */ } R.comp = null; } });
            var lyr = R.comp.layers.add(item);
            lyr.startTime = 0;
            setMeasureResolution(R.comp);
            R.probe = new Probe(R.comp, lyr, gridX, CFG.exactGridYMax);
            R.times = [];
            for (var k = 0; k < n; k++) { R.times.push(snapToFrame(dur * (k + 0.5) / n, R.comp.frameDuration)); }
            R.samples = [];
        }, { phase: "reference" });
        function frameStep(k) {
            return function () {
                if (R.cached) { return; }
                var got = R.probe.sampleFrame(R.times[k]);
                for (var j = 0; j < got.length; j++) { R.samples.push(got[j]); }
            };
        }
        for (var k = 0; k < n; k++) {
            job.add("Reading the reference (frame " + (k + 1) + " of " + n + ")", frameStep(k),
                { heavy: true, phase: "reference" });
        }
        job.add("Analysing the reference", function () {
            if (!R.cached) {
                R.probe.remove();
                R.comp.remove(); R.comp = null;
                S.ref = { stats: computeStats(R.samples), samples: R.samples };
                refCache = { key: key, info: S.ref };
            }
            var st = S.ref.stats;
            log("   reference: black " + fmt3(st.lo) + "  white " + fmt3(st.hi) + "  mid " + fmt(st.medLuma) +
                "  chroma " + fmt(st.chroma, 3) + "  (" + st.n + " samples" + (R.cached ? ", cached" : "") + ")");
            if (S.onReference) { S.onReference(st); }
        }, { phase: "reference" });
    }

    // Adds steps that read the clip's frames (on the copy) into M.samples. The first frame's
    // samples are also kept on their own (M.firstFrame, at time M.times[0]) for the final check.
    function planClipFrames(job, comp, layer, Q, M, label, phase, resetFirst) {
        var times = clipTimes(comp, layer, Q.clipFrames);
        M.times = times;
        function frameStep(k) {
            return function () {
                if (k === 0 && resetFirst) { M.samples = []; }
                var got = M.probe.sampleFrame(times[k]);
                if (k === 0) { M.firstFrame = got; }
                for (var j = 0; j < got.length; j++) { M.samples.push(got[j]); }
            };
        }
        for (var k = 0; k < times.length; k++) {
            job.add(label + " (frame " + (k + 1) + " of " + times.length + ")", frameStep(k),
                { heavy: true, phase: phase });
        }
    }

    function planExact(job, comp, layer, Q, opts, S, log, made) {
        var name = layer.name, M = {}, L = {};
        job.add("Preparing '" + name + "'", function () {
            log("Matching '" + name + "' - exact (3D LUT)...");
            startMeasure(job, comp, layer, Q.exactGridX, M);
        }, { phase: "measuring clip" });
        planClipFrames(job, comp, layer, Q, M, "Reading '" + name + "'", "measuring clip", false);
        job.add("Tidying up", function () { endMeasure(comp, M); }, { phase: "measuring clip" });

        job.add("Comparing '" + name + "' with the reference", function () {
            if (!L.tb) {
                L.before = computeStats(M.samples);
                if (opts.method === "full") {
                    log("   method: Full - copies the reference's whole colour spread");
                    L.tb = new TransferBuilder(M.samples, S.ref.samples, Q.iterations);
                } else {
                    log("   method: Smart - matches colour by colour (skin to skin, shadows to shadows, sky to sky)");
                    L.tb = new SmartBuilder(M.samples, S.ref.samples, { families: Q.families });
                }
            }
            return L.tb.step();
        }, { phase: "LUT maths" });
        job.add("Baking the LUT for '" + name + "'", function () {
            if (!L.baker) { L.baker = new LutBaker(L.tb.result(), Math.min(Q.lutCompute, opts.lutSize)); }
            return L.baker.step();
        }, { phase: "LUT maths" });
        job.add("Smoothing the LUT for '" + name + "'", function () {
            return L.baker.finishStep(opts.strength, CFG.lutSmooth, opts.lutSize);
        }, { phase: "LUT maths" });
        job.add("Checking the LUT for '" + name + "'", function () {
            L.lut = L.baker.result(opts.lutSize);
            var pred = [], k;
            for (k = 0; k < M.samples.length; k++) { pred.push(sampleLut(L.lut, M.samples[k])); }
            L.predicted = computeStats(pred);
            var predFirst = [];
            for (k = 0; k < M.firstFrame.length; k++) { predFirst.push(sampleLut(L.lut, M.firstFrame[k])); }
            L.expectFirst = statDistance(computeStats(predFirst), S.ref.stats);
            L.beforeFirst = statDistance(computeStats(M.firstFrame), S.ref.stats);
            L.writer = new CubeWriter(L.lut, "ColorMatch: " + name);
        }, { phase: "LUT maths" });
        job.add("Writing the LUT file for '" + name + "'", function () {
            if (!L.writer.step()) { return false; }
            var stamp = now().toString(36);
            L.file = new File(lutFolder().fsName + "/ColorMatch_" + safeName(name) + "_" + stamp + ".cube");
            writeTextFile(L.file, L.writer.text());
            log("   LUT written: " + L.file.fsName);
        }, { phase: "LUT maths" });

        job.add("Applying the grade to '" + name + "'", function () {
            removeOurEffects(layer);
            var target = opts.useAdjustmentLayer ? makeAdjustmentLayer(comp, layer) : layer;
            if (opts.crisp) { useHighBitDepth(log); }
            if (!addLutEffect(target, L.file, opts.autoFillLut, log)) {
                if (target !== layer) { target.remove(); }
                throw new Error("This copy of After Effects has no Apply Color LUT effect. " +
                    "Use 'Editable effects', or load the .cube file in Lumetri Color > Creative > Look.");
            }
            made.push(target);
            var dBefore = statDistance(L.before, S.ref.stats), dPred = statDistance(L.predicted, S.ref.stats);
            log("   before: black " + fmt3(L.before.lo) + "  white " + fmt3(L.before.hi) +
                "  mid " + fmt(L.before.medLuma) + "  chroma " + fmt(L.before.chroma, 3));
            log("   LUT   : black " + fmt3(L.predicted.lo) + "  white " + fmt3(L.predicted.hi) +
                "  mid " + fmt(L.predicted.medLuma) + "  chroma " + fmt(L.predicted.chroma, 3) +
                "  (predicted at " + Math.round(opts.strength * 100) + "% strength)");
            log("   difference " + fmt(dBefore, 3) + " -> " + fmt(dPred, 3) + " (predicted)");
            // Check what AE actually did, on the first measured frame, against what the LUT should
            // give on that same frame (only possible with the LUT on the layer itself).
            if (target === layer) {
                var check = new Probe(comp, layer, Q.exactGridX, CFG.exactGridYMax), got;
                var oldRes = setMeasureResolution(comp);
                try {
                    got = computeStats(check.sampleFrame(M.times[0]));
                } finally {
                    check.remove();
                    try { comp.resolutionFactor = oldRes; } catch (e) { /* ignore */ }
                }
                var dGot = statDistance(got, S.ref.stats);
                log("   check in AE (one frame): difference " + fmt(L.beforeFirst, 3) + " -> " + fmt(dGot, 3) +
                    " (expected " + fmt(L.expectFirst, 3) + ")");
                if (L.expectFirst < L.beforeFirst * 0.7 && dGot > L.beforeFirst * 0.85) {
                    log("   ! The clip barely changed: the LUT probably wasn't loaded. Select '" + FX.LUT +
                        "' in Effect Controls and choose the file above.");
                } else if (dGot > L.expectFirst + 0.1) {
                    log("   ! AE's result differs from the expected one. Check that '" + FX.LUT +
                        "' is the last effect on the layer and uses the file above.");
                }
            }
            if (opts.crisp) { addCrisp(target, log); }
        }, { undo: "apply grade", phase: "applying" });
    }

    function planEffects(job, comp, layer, Q, opts, S, log, made) {
        var name = layer.name, M = {}, L = { opts: {} }, k;
        for (k in opts) { if (opts.hasOwnProperty(k)) { L.opts[k] = opts[k]; } }   // own copy per layer
        job.add("Preparing '" + name + "'", function () {
            log("Matching '" + name + "' - editable effects...");
            startMeasure(job, comp, layer, Q.gridX, M);
            createGradeEffects(M.dup, L.opts, log);
            L.solver = createSolver(S.ref.stats, L.opts);
            applyParams(M.dup, L.solver.params, L.opts);
        }, { phase: "measuring clip" });
        function adjustStep(pass) {
            return function () {
                var cur = computeStats(M.samples);
                if (pass === 0) { L.before = cur; }
                L.after = cur;
                if (pass < Q.passes) {
                    L.solver.update(cur);
                    applyParams(M.dup, L.solver.params, L.opts);
                    log("   pass " + (pass + 1) + "/" + Q.passes + "  difference " + fmt(statDistance(cur, S.ref.stats), 3));
                }
            };
        }
        for (var pass = 0; pass <= Q.passes; pass++) {
            planClipFrames(job, comp, layer, Q, M, "Measuring '" + name + "' pass " + pass + "/" + Q.passes,
                "measuring clip", true);
            job.add("Adjusting '" + name + "'", adjustStep(pass), { phase: "solving" });
        }
        job.add("Tidying up", function () { endMeasure(comp, M); }, { phase: "measuring clip" });
        job.add("Applying the grade to '" + name + "'", function () {
            removeOurEffects(layer);
            var P = blendParams(L.solver.params, opts.strength);
            var target = opts.useAdjustmentLayer ? makeAdjustmentLayer(comp, layer) : layer;
            if (opts.crisp) { useHighBitDepth(log); }
            createGradeEffects(target, L.opts, null);
            applyParams(target, P, L.opts);
            if (opts.crisp) { addCrisp(target, log); }
            made.push(target);
            log("   before: black " + fmt3(L.before.lo) + "  white " + fmt3(L.before.hi) +
                "  mid " + fmt(L.before.medLuma) + "  chroma " + fmt(L.before.chroma, 3));
            log("   after : black " + fmt3(L.after.lo) + "  white " + fmt3(L.after.hi) +
                "  mid " + fmt(L.after.medLuma) + "  chroma " + fmt(L.after.chroma, 3) + "  (at 100% strength)");
            log("   grade : gain " + fmt3([P.gain[0] * 100, P.gain[1] * 100, P.gain[2] * 100], 0) +
                "%  const " + fmt3([P.offset[0] * 100, P.offset[1] * 100, P.offset[2] * 100], 1) +
                "%  gamma " + fmt(P.gamma) + "  tint " + fmt3(P.tint, 0) + "  sat " + fmt(P.saturation, 0));
        }, { undo: "apply grade", phase: "applying" });
    }

    // The whole match: reference, then each layer, then the optional upscale.
    function planMatch(job, comp, layers, refItem, opts, log, onReference) {
        var Q = QUALITY[opts.quality], S = { onReference: onReference }, made = [], i;
        planReference(job, refItem, Q, opts.exact, S, log);
        for (i = 0; i < layers.length; i++) {
            (opts.exact ? planExact : planEffects)(job, comp, layers[i], Q, opts, S, log, made);
        }
        if (opts.upscale) {
            job.add("Making the upscaled comp", function () {
                makeUpscaledComp(comp, opts.upscaleTarget, opts.renderQueue, log);
            }, { undo: "upscale", phase: "upscale" });
        }
        job.onFinish(function () {
            for (var k = 1; k <= comp.numLayers; k++) { comp.layer(k).selected = false; }
            for (k = 0; k < made.length; k++) { made[k].selected = true; }
            log("Tweak the 'ColorMatch' effects in the Effect Controls panel if you like.");
        });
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


        // --- 2. How to match ----------------------------------------------------------------
        var optPanel = win.add("panel", undefined, "2. How to match");
        optPanel.alignChildren = ["left", "top"];
        optPanel.margins = [10, 14, 10, 8];
        var modeRow = optPanel.add("group");
        var rbExact = modeRow.add("radiobutton", undefined, "Exact match (3D LUT)");
        var rbEffects = modeRow.add("radiobutton", undefined, "Editable effects");
        rbExact.value = true;
        rbExact.helpTip = "Closest match. Compares your clip with the reference and applies the result as one " +
            "Apply Color LUT effect (the script loads the LUT file it writes for you).";
        rbEffects.helpTip = "A grade made of Levels, Channel Mixer, Color Balance and Vibrance that " +
            "you can tweak and keyframe afterwards. Close, but not as exact.";

        var exactGroup = optPanel.add("group");
        exactGroup.orientation = "column";
        exactGroup.alignChildren = ["left", "top"];
        exactGroup.spacing = 4;
        var methodRow = exactGroup.add("group");
        methodRow.add("statictext", undefined, "Method:");
        var methodDd = methodRow.add("dropdownlist", undefined, []);
        methodDd.add("item", "Smart (natural, colour by colour)");
        methodDd.add("item", "Full (copy the whole colour spread)");
        methodDd.selection = 0;
        methodDd.helpTip = "Smart compares the two shots part by part: skin is matched to the reference's skin, " +
            "shadows to its shadows, skies and backgrounds to similar colours, and skin is protected from odd " +
            "tints. Tones are changed without crushing detail. Looks natural, not 'slapped on'.\n\n" +
            "Full copies the reference's whole colour spread onto the clip, as exactly as possible. Strongest " +
            "match, but can push colours where they don't belong when the two shots have different content.";
        var lutRow = exactGroup.add("group");
        lutRow.add("statictext", undefined, "LUT size:");
        var lutSizeDd = lutRow.add("dropdownlist", undefined, []);
        for (var ls = 0; ls < CFG.lutSizes.length; ls++) {
            var n3 = CFG.lutSizes[ls];
            lutSizeDd.add("item", n3 + " x " + n3 + " x " + n3);
            if (n3 === CFG.defaultLutSize) { lutSizeDd.selection = ls; }
        }
        lutSizeDd.helpTip = "33 is the usual size. 17 is quicker to build.";
        var cbAutoFill = exactGroup.add("checkbox", undefined, "Load the LUT automatically (fill in AE's file box)");
        cbAutoFill.value = true;
        cbAutoFill.helpTip = "After Effects always opens a file box for Apply Color LUT. With this on, a small helper " +
            "fills it in and presses Enter for you. Turn it off to pick the file yourself.";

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

        var qRow = optPanel.add("group");
        qRow.add("statictext", undefined, "Quality:");
        var qualityDd = qRow.add("dropdownlist", undefined, []);
        for (var qi = 0; qi < QUALITY.length; qi++) { qualityDd.add("item", QUALITY[qi].label); }
        qualityDd.selection = DEFAULT_QUALITY;
        qualityDd.helpTip = "How much is measured. Fast: 1 frame of your clip, 2 of the reference. " +
            "Balanced: 2 and 3. Best: 3 and 5, with more sample points. Fast is several times quicker than Best.";

        var cbCrisp = optPanel.add("checkbox", undefined, "Keep it crisp (HD look: 16-bit colour + fine detail)");
        cbCrisp.value = true;
        cbCrisp.helpTip = "Switches the project to 16 bits per channel so gradients (sky, skin) don't band, and adds " +
            "a gentle Unsharp Mask after the grade to bring back fine detail. For a real resolution increase, " +
            "use 3. Upscale as well.";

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

        var progRow = win.add("group");
        progRow.alignChildren = ["fill", "center"];
        var progBar = progRow.add("progressbar", undefined, 0, 100);
        progBar.preferredSize.width = 260;
        var cancelBtn = progRow.add("button", undefined, "Cancel");
        cancelBtn.enabled = false;
        var statusTxt = win.add("statictext", undefined, "Ready.");
        statusTxt.preferredSize.width = 380;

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

        // What the background job shows while it works.
        var ui = {
            busy: function (on) {
                matchBtn.enabled = removeBtn.enabled = checkBtn.enabled = upNowBtn.enabled = !on;
                cancelBtn.enabled = on;
            },
            status: function (text) { statusTxt.text = text; },
            progress: function (f) { progBar.value = Math.round(clamp(f, 0, 1) * 100); }
        };
        cancelBtn.onClick = function () {
            if (activeJob) { activeJob.cancelled = true; statusTxt.text = "Cancelling..."; }
        };

        function updateMode() {
            var exact = rbExact.value;
            exactGroup.enabled = exact;
            effGroup.enabled = !exact;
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
            if (activeJob) { alert("A match is already running. Wait for it, or press Cancel.", SCRIPT_NAME); return; }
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
                method: (methodDd.selection && methodDd.selection.index === 1) ? "full" : "smart",
                autoFillLut: cbAutoFill.value,
                crisp: cbCrisp.value,
                upscale: cbUpscale.value,
                upscaleTarget: UPSCALE_TARGETS[upDd.selection ? upDd.selection.index : 0],
                renderQueue: cbRenderQ.value,
                matchLevels: cbLevels.value,
                matchBrightness: cbBright.value,
                matchTint: cbTint.value,
                matchSaturation: cbSat.value,
                strength: clamp(strSlider.value / 100, 0, 1),
                quality: qualityDd.selection ? qualityDd.selection.index : DEFAULT_QUALITY,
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
            log("Analysing reference '" + refName + "' (" + QUALITY[opts.quality].label + " quality, " +
                (opts.exact ? "exact 3D LUT" : "editable effects") + ")...");
            var job = new Job(ui, log);
            planMatch(job, comp, layers, ref, opts, log, showSwatches);
            job.start();      // runs in the background; the panel and After Effects stay usable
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
