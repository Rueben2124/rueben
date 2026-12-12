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
| Frames to study in a reference video | Frames spread across the reference clip that are pooled. A still always uses 1. |
| LUT size | 33×33×33 is the usual size; 17 builds faster. |
| Strength | 100% = full match. Lower values blend back towards the original (baked into the LUT in Exact mode). |
| Refine passes | Editable mode only: measure-and-adjust rounds. 3-6 is plenty. |
| Clip frames | Frames across each of your clips that are measured. |
| Put the grade on the layer / on an adjustment layer | An adjustment layer is trimmed to the clip and placed right above it. Note that it also affects anything underneath it. |
| Remove Grade | Removes the `ColorMatch ...` effects from the selected layers, or deletes a selected ColorMatch adjustment layer. |
| Check Effects | Lists which colour correction effects your copy of AE has. |

Running Match again replaces the old grade rather than adding a second one on top. Each button
press is a single **Undo** step.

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
before writing the file, then measures the clip in AE to confirm it.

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
- Building a 33³ LUT in ExtendScript can take several seconds or more on slower machines. Pick
  17 for speed.

## Tests (no After Effects needed)

```bash
node tests/solver-sim.js     # effects solver + LUT transfer against simulated effects
node tests/ae-mock-run.js    # the whole panel against a mock of the AE / ScriptUI API
```

The mock runs the real script and evaluates the real `sampleImage()` expression against fake
pixels. It parses the `.cube` the script writes, the way AE would, and applies it with its own
trilinear lookup. It checks both match modes, effect substitutes, a cancelled file box, the
file-permission message, adjustment layers, Remove, upscaling with and without Detail-preserving
Upscale, the Render Queue and Check Effects. On a "whole colour spread" measure (sliced
Wasserstein distance), Exact match gets about 2-4x closer to the reference than Editable effects.
The mock can't prove how After Effects itself renders, so the first real run in AE is still the
final test.
