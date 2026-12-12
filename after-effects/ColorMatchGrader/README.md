# ColorMatch Grader for After Effects 2020

A ScriptUI panel that copies the colour grade of a **reference** (a movie still, a frame grab,
or a video clip) onto **your clips**, and can make an **upscaled** copy of the result. Everything
is done with After Effects' own built-in effects, so no extra plug-ins are needed.

## The two match modes

### Exact match (3D LUT): the closest match (default)
The script compares your clip with the reference, works out the colour change, writes it as a
standard `.cube` 3D LUT and applies it with **Apply Color LUT**. It has two methods:

- **Smart (natural, colour by colour)**, the default. It compares the two shots **part by part**.
  Your clip's skin is matched to the reference's skin, its shadows to the reference's shadows, and
  skies and backgrounds to similar colours in the reference. The reference's overall tint at each
  brightness also comes through (for example teal shadows and warm highlights). Skin is protected:
  it keeps most of its own hue and can only move a little, so faces don't turn teal or green. The
  tone curve is limited so it can't crush shadows or blow out detail. So the grade lands where it
  belongs instead of looking slapped on top.
- **Full (copy the whole colour spread)** matches the clip's whole 3D colour distribution to the
  reference's as exactly as possible. It's the strongest match, and fine when both shots have
  similar content. When they don't, it can push colours where they don't belong, for example
  dragging skin towards a mostly teal reference.

In the tests, matching a portrait (skin, grey wall, blue sky) to a teal-and-orange still:

| | Skin turned teal/green | Average skin hue vs. the still's skin | Flattest part of the tone curve | Sky's distance to the still's teal |
|---|---|---|---|---|
| Full | 31% of skin pixels | 3.8° | 0.06 (detail crushed) | ×0.21 (pushed hard) |
| **Smart** | **0%** | **1.2°** | **0.39** | ×0.71 (pushed gently) |

On a plain "film look" where the whole image is tinted the same way, Full gets closer (difference
0.390 → 0.041), and Smart gets most of the way (0.390 → 0.129).

A 3D LUT can represent any colour change that works pixel by pixel. So this one effect can do
anything Curves, Lumetri Color and its Looks, Selective Color, Hue/Saturation, Channel Mixer,
Tritone and film emulations could do together, **even if your copy of AE is missing some of them**.
The `.cube` file also works in Premiere Pro, DaVinci Resolve, Photoshop and in Lumetri's Look menu.

**The LUT is loaded automatically.** After Effects doesn't let scripts set the file inside Apply
Color LUT, and it always opens a file box when the effect is added. So, just before adding the
effect, the script starts a small helper in the background. The helper waits for AE's file box,
types the LUT's path into it and presses Enter:

- **Windows**: a hidden PowerShell script, started through a one-line VBScript so no console
  window appears. It only acts on a file box that belongs to After Effects (`AfterFX.exe`).
- **Mac**: an AppleScript run by `osascript`. The first time, macOS asks you to let After
  Effects / osascript control your computer (**System Settings > Privacy & Security >
  Accessibility**). Allow it once. The panel explains this the first time.

The helper is told to stop as soon as the effect is in, and gives up by itself after 25 seconds,
so it never touches any other window. If it can't do its job, the file box just stays open: paste
the path (it's on your clipboard) or pick the file named in the log. The script then measures the
result in AE, and if the clip didn't change it tells you the LUT wasn't loaded and how to load it.
Untick **Load the LUT automatically** to always pick the file yourself.

### Keep it crisp (HD look), on by default
- Switches the project to **16 bits per channel**, so smooth gradients like skies and skin don't
  break into bands after the grade. The log says when it does this.
- Adds a gentle **Unsharp Mask** (amount 40, radius 1.2, threshold 3) **after** the grade, named
  `ColorMatch Crisp Detail`, to bring back fine detail. The threshold keeps it off flat areas and
  noise. Sharpen is used if Unsharp Mask is missing.

Untick it if you sharpen later in your own pipeline. For a real increase in resolution, use
**Upscale** as well.

### Editable effects: a grade you can tweak
| Step | Built-in effect (substitute if missing) | What it copies |
|------|-----------------------------------------|----------------|
| 1 | **Levels** gamma (Exposure) | Where the midtones sit between black and white |
| 2 | **Channel Mixer** | Black point, white point and colour cast per channel |
| 3 | **Color Balance**, midtones | Which way the midtones lean in colour |
| 4 | **Vibrance** saturation (Hue/Saturation) | How colourful the image is |

If an effect is missing, its substitute is used. If there's no substitute, that step is skipped
and the log says so. Close, but not as exact as the LUT.

## Upscale (optional)
Tick **After matching, make an upscaled comp** and choose a size: 2x, 1920, 2560, 3840 (4K UHD)
or 4096 (DCI 4K) wide. The height follows your comp's shape. The script makes a new comp,
`<your comp> - Upscaled WxH`, which holds your graded comp enlarged with **Detail-preserving
Upscale**. If that effect isn't available it uses best-quality bicubic scaling instead. Your
original comp isn't changed. It can also add the new comp to the Render Queue. **Upscale Active
Comp Now** does the same for whatever comp is open, without matching.

Detail-preserving Upscale enlarges cleanly with sharp edges, but it can't invent real detail
that isn't in the footage. That needs an AI upscaler (e.g. Topaz Video AI), which isn't part of AE.

## Speed, and keeping After Effects responsive

A match runs **in the background, in small slices**. The script uses `app.scheduleTask()` to
do about a quarter of a second of work at a time, then hands control back to After Effects
before carrying on. So AE doesn't freeze or show "Not responding", and the panel shows a
**progress bar**, what it's doing, and a **Cancel** button. Cancel removes every temporary
layer and comp and leaves your clip exactly as it was.

| Quality | Clip frames | Reference frames | Points per frame | Renders (Exact / Editable) |
|---------|-------------|------------------|------------------|----------------------------|
| Fast | 1 | 2 | 144 / 60 | 4 / 6 |
| **Balanced** (default) | 2 | 3 | 336 / 84 | 6 / 13 |
| Best | 3 | 5 | 576 / 144 | 9 / 23 |

Other ways the script saves time:
- While measuring, comps render at reduced resolution (about 960 px wide). Colour statistics
  don't need full resolution.
- The LUT maths runs on a 17³, 25³ or 33³ grid (Fast, Balanced, Best) and is then smoothly
  resized to the LUT size you chose. That's up to 12× less work than evaluating every point,
  for the same result.
- Percentiles come from a histogram instead of sorting, which is slow in ExtendScript.
- The reference is analysed once and remembered, so matching more shots to it is quicker.

The time each part took is printed at the end of the log, for example
`Total 14.2 s (reference 5.1 s, measuring clip 4.0 s, LUT maths 3.3 s, applying 1.8 s)`.
If it's still slow, those numbers show where the time goes. Reading frames from a long H.264
or 4K reference video is often the slowest part: use **Fast**, or a still frame as the reference.

## Install

1. Copy `ColorMatchGrader.jsx` into the ScriptUI Panels folder:
   - Windows: `C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\Scripts\ScriptUI Panels\`
   - macOS: `/Applications/Adobe After Effects 2020/Scripts/ScriptUI Panels/`
2. Restart After Effects and open **Window > ColorMatchGrader.jsx**. You can dock it like any other panel.
3. For Exact match, tick **Edit > Preferences > Scripting & Expressions > Allow Scripts to Write
   Files and Access Network**, because the script has to write the `.cube` file.

Or run it without installing: **File > Scripts > Run Script File...** opens it as a floating window.

## Use

1. **Reference**: click **Browse...** and choose a movie still or a video clip. Footage and comps
   already in the project are listed too.
2. **Select** one or more layers in your comp.
3. Choose **Exact match** or **Editable effects**, set **Strength**, and optionally tick **Upscale**.
4. Click **Match Selected Layer(s)**. In Exact mode, AE's LUT file box opens and fills itself in.

LUTs are saved in a `ColorMatch LUTs` folder next to your saved project, or in Documents if the
project hasn't been saved yet.

| Control | Meaning |
|---------|---------|
| Quality | Fast / Balanced / Best: how many frames and points are measured (see the table above). |
| Method | Smart (default): matched part by part, skin protected, natural. Full: copies the whole colour spread, strongest. |
| LUT size | 33×33×33 is the usual size; 17 makes a smaller file. |
| Load the LUT automatically | Fills in AE's LUT file box for you (default on). Off: you pick the file. |
| Keep it crisp (HD look) | 16-bit project + gentle Unsharp Mask after the grade (default on). |
| Strength | 100% = full match. Lower values blend back towards the original (baked into the LUT in Exact mode). |
| Put the grade on the layer / on an adjustment layer | An adjustment layer is trimmed to the clip and placed right above it. Note that it also affects anything underneath it. |
| Remove Grade | Removes the `ColorMatch ...` effects from the selected layers, or deletes a selected ColorMatch adjustment layer. |
| Check Effects | Lists which colour correction effects your copy of AE has. |

Running Match again replaces the old grade rather than adding a second one on top. The grade is
worked out on a temporary copy of each layer and put on the real layer in one go, so a single
**Ctrl+Z** removes it. (Pressing Ctrl+Z again steps back through the script's own measuring,
which changes nothing visible.)

## How it works

**Seeing pixels.** ExtendScript can't read pixels, but the expression function `sampleImage()`
can. The script adds a hidden text layer whose Source Text expression samples a grid of points,
reads the result back with `valueAtTime()`, and deletes the helper layer. Black letterbox and
pillarbox bars are detected and ignored.

**Smart match.** Colours are compared in **Oklab**, a colour space where equal steps look
equally different and brightness is separate from colour.
1. **Tone**: the clip's brightness is matched to the reference's by percentiles. No part of the
   curve may get flatter than 0.4 or steeper than 2.5, so detail isn't crushed and contrast isn't
   harsh.
2. **Colour families**: each shot's colours are grouped (k-means, 6–10 families depending on
   Quality) into things like skin, shadows, sky and bright neutrals. Each clip family is compared
   with the reference families that look like it, *and* with the clip's own families that look
   like it, using the same weights. The move is the difference between the two. So a colour the
   two shots already share stays put, and a shot matched to itself doesn't change at all.
3. **Tint by brightness**: the reference's average colour at each brightness, minus the clip's.
   This is applied to every pixel by its brightness, so even pure whites and blacks get the
   grade's tint. It's eased off on skin.
4. **Skin**: any colour that looks like skin keeps most of its own hue, and its total move is
   capped, whatever the colours around it do.
5. All moves are blended smoothly through the colour cube (no edges, no banding) and baked into
   the LUT.

**Full match.** This uses *iterative colour distribution transfer* (Pitié, Kokaram & Dahyot,
2005). Each colour sample is a point in a 3D colour cube. Both clouds of points are viewed along
three perpendicular directions, and along each one the clip's points are remapped so their
spread matches the reference's (1D histogram matching). That's repeated 10 times with the
directions rotated, until the clip's whole 3D colour cloud has the reference's shape. Each step
is a smooth 1D curve, so any colour can be pushed through the same steps, including every point
of the LUT. The LUT is then lightly smoothed, which stops banding. The script predicts the result
before writing the file. Afterwards it measures one frame in AE and compares it with the
prediction for that same frame, which shows whether AE really loaded and applied the LUT.

**Editable effects.** The script measures black and white points, median brightness, midtone
tint and saturation. Then it measures the graded clip again each pass and nudges each effect
towards the reference.

## Limits

- A colour grade only moves colours around. It can't copy the reference's lighting, lens, set,
  grain, halation or vignette. If the content is very different (a night scene vs. a sunny
  beach), "same colours" can look odd. Use Smart, or lower the Strength.
- Smart matches by **colour**, not by position in the frame. It knows "this is a skin-like
  colour", not "this is a face". A wall painted exactly the colour of skin is treated like skin.
  Masking objects would need AI segmentation, which AE scripting doesn't have.
- The automatic LUT loading presses keys in AE's file box. It's built to only touch an After
  Effects file box, and only for a few seconds, but it's still best not to type or click elsewhere
  while that box is open.
- If your footage is in Log, put your normal conversion LUT on the layer **first**. The script
  measures the layer after its existing effects and adds its grade at the end.
- Hidden layers (eye switch off) can't be sampled.
- The LUT is built from the frames that were measured. If a shot changes a lot over time (a
  sunset, a light switching on), it fits the measured frames best. Use **Best**, or split the
  shot and match each part.

## Tests (no After Effects needed)

```bash
node tests/solver-sim.js     # effects solver, Full + Smart LUT maths (skin, tone, neutrality)
node tests/ae-mock-run.js    # the whole panel against a mock of the AE / ScriptUI API
```

The mock runs the real script and evaluates the real `sampleImage()` expression against fake
pixels. It parses the `.cube` the script writes, the way AE would, and applies it with its own
trilinear lookup. It checks both match modes, effect substitutes, a cancelled file box, the
file-permission message, adjustment layers, Remove, upscaling with and without Detail-preserving
Upscale, the Render Queue and Check Effects. It also checks the background running. The Match
click returns at once and the work runs in separate scheduled slices. Cancel part-way leaves
nothing behind. The grade lands as one undo step. And the comp's resolution is put back afterwards. On a "whole colour spread" measure (sliced
Wasserstein distance), Exact match gets about 2-4x closer to the reference than Editable effects.
The mock can't prove how After Effects itself renders, so the first real run in AE is still the
final test.
