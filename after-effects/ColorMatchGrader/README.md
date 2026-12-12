# ColorMatch Grader for After Effects 2020

A ScriptUI panel that copies the colour grade of a **reference** (a movie still, a frame grab,
or a video clip) onto **your clips**. The grade is built only from After Effects' own built-in
effects, so it works without any extra plug-ins, and every part of it stays editable.

| Step | Built-in effect | What it copies |
|------|-----------------|----------------|
| 1 | **Levels** (gamma) | Where the midtones sit between black and white (moody and dark vs. bright and airy) |
| 2 | **Channel Mixer** | Black point, white point and colour cast per channel: lifted or teal shadows, warm highlights, crushed blacks, faded whites |
| 3 | **Color Balance** (midtones, Preserve Luminosity on) | Which way the midtones lean in colour |
| 4 | **Vibrance** (Saturation) | How colourful the image is: punchy, muted, bleach bypass, or black & white |

## Install

1. Copy `ColorMatchGrader.jsx` into the ScriptUI Panels folder:
   - Windows: `C:\Program Files\Adobe\Adobe After Effects 2020\Support Files\Scripts\ScriptUI Panels\`
   - macOS: `/Applications/Adobe After Effects 2020/Scripts/ScriptUI Panels/`
2. Restart After Effects and open **Window > ColorMatchGrader.jsx**. You can dock it like any other panel.

Or run it without installing: **File > Scripts > Run Script File...** opens it as a floating window.

## Use

1. **Reference**: click **Browse...** and choose a movie still (`.jpg`, `.png`, `.tif`...) or a
   video clip (`.mov`, `.mp4`...). It's imported into a `ColorMatch References` folder. Anything
   already in the project (footage or comps) is also listed in the dropdown.
2. **Select** one or more layers in your comp.
3. Pick what to copy, set **Strength**, and click **Match Selected Layer(s)**.

Each selected layer gets its own match, so shots that start out different all end up close to
the same look. The log at the bottom shows the reference's numbers and each clip's numbers before
and after. The three swatches show the reference's shadow, midtone and highlight colours.

| Option | Meaning |
|--------|---------|
| Frames to study in a reference video | How many frames, spread across the reference clip, are averaged. A still always uses 1. |
| Strength | 100% = full match. Lower values blend the grade back towards the original. |
| Refine passes | How many measure-and-adjust rounds to run. 3-6 is plenty; 0 adds neutral effects only. |
| Clip frames | How many frames across each of your clips are measured. |
| Put the grade on the layer / on an adjustment layer | An adjustment layer is trimmed to the clip and placed right above it. Note that it also affects anything underneath it. |
| Remove Grade | Removes the `ColorMatch ...` effects from the selected layers, or deletes a selected ColorMatch adjustment layer. |

Running Match again on the same layer replaces the old grade rather than adding a second one on top.
Everything is a single **Undo** step.

## How it works

ExtendScript can't read pixels directly, but the expression function `sampleImage()` can. The
script adds a hidden text layer whose Source Text expression samples a grid of points on the
layer and writes them out as hex colours. The script reads that text back with `valueAtTime()`,
then deletes the helper layer.

From those samples it works out, for both the reference and your clip:

- the black and white point of each channel (3rd and 97th percentile)
- the median brightness, and where it sits between the darkest and brightest parts
- the average colour lean of the midtones
- the average chroma (how colourful the image is)

Black letterbox or pillarbox bars in the reference are detected and ignored, so the bars of a
2.39:1 film still aren't read as "this film has deep blacks".

The grade starts neutral. Each refine pass measures your clip *with the grade applied*, compares
it to the reference, and moves each effect part of the way towards the target. Because it
measures the real result each pass, it doesn't need to know exactly how strongly each effect
reacts, and it corrects for the effects affecting one another.

## Limits

- It matches the **overall** look: tone, colour cast, split toning and saturation. It doesn't
  do secondary grades such as "make only the skin warmer" or "only the sky bluer", and it doesn't
  copy grain, halation, vignettes or blur.
- The result depends on the content. Matching a dark night scene to a sunny beach still can only
  go so far, and the closest match may look odd. Lower the Strength or untick an option.
- If your footage is in Log, put your normal LUT or conversion on the layer **first**. The
  script measures the layer after its existing effects and adds its own effects at the end.
- Hidden layers (eye switch off) can't be sampled. Make sure the layer is visible.

## Tests (no After Effects needed)

```bash
node tests/solver-sim.js     # the solver against simulated effects with unknown strengths
node tests/ae-mock-run.js    # the whole panel against a mock of the AE / ScriptUI API
```

The mock runs the real script, evaluates the real `sampleImage()` expression string against fake
pixels, and checks that the effects get created, the passes converge, the temporary layers and
comps get cleaned up, the adjustment-layer mode works, and Remove works. It can't prove how After
Effects itself renders, so the first real run in AE is still the final test.
