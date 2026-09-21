# CLAUDE.md

Guidance for Claude Code working in this repository.

Read `README.md` first (running it), then `SCENES_README.md` (layout and design decisions) and
`HOW_IT_WORKS.md` (the teacher-facing walkthrough; keep it accurate when code changes).

## What this is

A four-scene first-person flight sim for a **college assignment the user must explain to a
teacher**. Scene 1 is the terminal (walk, look at the plane, press E at the gate - now with a
self check-in kiosk, a coffee stall and a wayfinding sign too), scene 2 is the cabin (walk the
aisle, press E in the cockpit). **All four scenes are built.** Scenes 3 (take-off/cruise) and 4
(landing) put you in the same cockpit, fully manual from the first frame - `FlightSequence` no
longer scripts any part of the flight for you. Throttle (W/S), brake (B), climb/descend
(up/down arrows), bank to turn (A/D), gear (G), and a first/third person view toggle that shows
the plane from outside (`SharedParts.ExteriorAirliner`) are all live the instant the scene loads.
A leg ends, and the next zone switches on, once the player's own flying meets the scene's finish
condition (climbed to cruise for take-off, back down and slowed off for landing) - see
`FlightSequence.finishWorldY`/`finishClimbing`/`finishMaxSpeed`. Flying far enough in one
direction loops the world back on itself rather than running out into empty space - see
`FlightLayout.Flight.WorldLoopDistance`. Landing's end zone loads scene 2 again rather than ending
the game - you land, and you're back in the cabin, ready to do it again.

Unity **6000.0.83f1**, **Built-in RP**, old Input Manager (`activeInputHandler: 0`), no packages
beyond Unity's built-in modules. The editor lives at `~/Unity/Editors/6000.0.83f1/`.

Explainability is a hard requirement: every script has a plain-English summary, inspector fields
carry tooltips, every runtime step logs a tag (`[PLAYER] [SCENE] [INTERACT] [HUD]`), and every
number sits in `FlightLayout.cs`. Keep new code to that standard.

## The rules that bite

- **Scene files are build output.** All four builders create them from nothing. Editing a scene in
  the inspector is undone by the next Build Scenes. Change the builder or `FlightLayout`.
- **Shared materials are updated in place, never recreated.** `AssetDatabase.CreateAsset` deletes
  what's at the path first, and all four scenes are built in one run off one palette. `CockpitKit`
  deliberately reuses scene 2's cockpit material names for exactly this reason.
- **`CharacterController.minMoveDistance` must be 0** (set in `SceneKit.Player`). The default
  0.001 m discards any smaller move, and a headless play-mode run renders thousands of frames a
  second, so every step was discarded and the playtest reported the player "stuck" in open floor.
  It was first misread as a wall-clock timing problem. The playtest also uses game time
  (`Time.time`) for its stuck timer, which is correct, but that was not the cause.
- **Run Unity from PowerShell with `Start-Process -Wait`.** Unity.exe is a GUI binary, so `& $u`
  returns immediately. Snapshot and Playtest need graphics: no `-nographics`.
- **Glass**: `Prim.Glass` sets the Fade blend state and keywords explicitly. Setting `_Mode` alone
  renders opaque.
- **TextMesh faces −Z.** It reads correctly to a viewer looking along +Z. Rotate Y 180 for a viewer
  looking −Z, 90 for +X, −90 for −X. Signs use `FlightSim/Text3D` so they don't draw through walls.
- **Cylinder and Capsule meshes are 2 tall, 1 wide.** Use `Prim.Cyl` / `Prim.Capsule`.
- **Cabin aisle clearance is tight by design**: seat blocks start at z = ±0.31 and the player
  radius is 0.25. Widening the player breaks the cabin walk, and the playtest will say so.
- **A custom struct on a MonoBehaviour field needs `[System.Serializable]`, or the scene loses it
  silently.** `FlightMilestone[]` on `FlightSequence` is set by the builder before the scene is
  saved; without the attribute, Unity's scene serializer drops the array on save with no error, and
  the flavour messages it drives would just silently never fire. Caught by reading, not by a failed
  build; there is no compiler or Playtest check that would catch it, since the scene still saves
  and loads fine either way.
- **A "not built yet" scene name is still how a flavour zone works.** `SceneFader` shows
  `notBuiltMessage` when `Application.CanStreamedLevelBeLoaded(sceneToLoad)` is false. The
  terminal's kiosk and cafe zones use `sceneToLoad = ""`, which is never found, on purpose, to show
  a one-off reply instead of loading anything - the same mechanism scene 2's take-off button used
  before scene 3 existed. Scene 4's end zone used to rely on this to end the game; it now loads
  `FlightLayout.CabinScene` for real instead, since landing sends you back into the cabin.
- **`FlightSequence` moves "World", never the player.** Scenes 3 and 4 fake flight by moving a
  world object past a cockpit that never moves, rather than moving the player through the world -
  see `HOW_IT_WORKS.md` for why (it avoids fighting `PlayerController.Look()`, which sets
  `transform.rotation` every frame regardless). Don't try to animate the Player object directly in
  these scenes; it won't stick. The same is true in third person: switching views repositions the
  camera and swaps which of `cockpitInterior` / `exteriorPlane` is active, it never moves the
  player or the world differently.
- **Playtest has to fly the plane itself now.** Since `FlightSequence` no longer flies any part of
  a leg automatically, a run left alone would just sit at its starting speed and altitude forever
  and time out. `Playtest.StartAutoFly()` switches on `FlightSequence.autoFlyForTesting` - a
  testing-only autopilot, never set outside `Playtest.cs`, that climbs or descends flat out towards
  the scene's finish condition - the moment scene 3 or 4 loads. If you add a new required input to
  manual flying (a new key, a new finish condition), check whether `autoFlyForTesting`'s synthetic
  input in `FlightSequence.Update()` still reaches it, or Playtest will time out in
  `WaitForTakeoffZone`/`WaitForLandingZone` even though a real player could fly it fine.

## Verifying a change

```powershell
$u = "$HOME\Unity\Editors\6000.0.83f1\Editor\Unity.exe"; $p = "$HOME\projects\flight-sim"
Start-Process $u -Wait -NoNewWindow -ArgumentList "-batchmode","-nographics","-projectPath",$p,"-executeMethod","FlightSim.Build.BuildAll.BatchBuild","-logFile","$p\Logs\build.log"
Start-Process $u -Wait -NoNewWindow -ArgumentList "-batchmode","-projectPath",$p,"-executeMethod","FlightSim.Build.SceneSnapshot.BatchSnapshot","-logFile","$p\Logs\snapshot.log"
Start-Process $u -Wait -NoNewWindow -ArgumentList "-batchmode","-projectPath",$p,"-executeMethod","FlightSim.Build.Playtest.BatchPlaytest","-logFile","$p\Logs\playtest.log"
```

Then look at `Snapshots/*.png`, and check that `Logs/playtest.log` contains `[Playtest] PASSED`.

## Git

Own repository, public at `biyonjose10/flight-sim`. Commit after each milestone and **stage
explicit paths, never `git add -A`**, because the user runs concurrent Claude sessions. `Snapshots/` is
committed; `Library/`, `Logs/`, `Playtest/`, `Build/` are ignored.
