# ColorMatch Grader for After Effects 2020

A ScriptUI panel that copies the colour grade of a **reference** (a movie still, a frame grab,
or a video clip) onto **your clips**, and can make an **upscaled** copy of the result. Everything
is done with After Effects' own built-in effects, so no extra plug-ins are needed.

## The two match modes

### Exact match (3D LUT): the closest match (default)
The script matches the clip's **whole spread of colours** to the reference's, not just a few
summary numbers. That covers its tones, the colour of the shadows, midtones and highlights,
saturation, and how colour changes with brightness. It writes the result as a standard `.cube`
3D LUT and applies it with **Apply Color LUT**.

A 3D LUT can represent any colour change that works pixel by pixel. So this one effect can do
anything Curves, Lumetri Color and its Looks, Selective Color, Hue/Saturation, Channel Mixer,
Tritone and film emulations could do together, **even if your copy of AE is missing some of them**.
The `.cube` file also works in Premiere Pro, DaVinci Resolve, Photoshop and in Lumetri's Look menu.

After Effects doesn't let scripts set the LUT file inside Apply Color LUT, so **AE will show a
file box**. The script tells you which file to pick, and copies its path to your clipboard so you
can paste it into the File name box. If you cancel, the script notices that the clip didn't
change and tells you how to load the file.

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
4. Click **Match Selected Layer(s)**. In Exact mode, pick the `.cube` file when AE asks.

LUTs are saved in a `ColorMatch LUTs` folder next to your saved project, or in Documents if the
project hasn't been saved yet.

| Control | Meaning |
|---------|---------|
| Quality | Fast / Balanced / Best: how many frames and points are measured (see the table above). |
| LUT size | 33×33×33 is the usual size; 17 makes a smaller file. |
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

**Exact match.** This uses *iterative colour distribution transfer* (Pitié, Kokaram & Dahyot,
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
  beach), "same colours" can look odd. Lower the Strength.
- If your footage is in Log, put your normal conversion LUT on the layer **first**. The script
  measures the layer after its existing effects and adds its grade at the end.
- Hidden layers (eye switch off) can't be sampled.
- The LUT is built from the frames that were measured. If a shot changes a lot over time (a
  sunset, a light switching on), it fits the measured frames best. Use **Best**, or split the
  shot and match each part.

## Tests (no After Effects needed)

```bash
node tests/solver-sim.js     # effects solver + LUT transfer against simulated effects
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
