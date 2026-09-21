# Flight Sim: all four scenes

The technical detail behind the four scenes: where things are, and why they're built the way they are.
For running the project see `README.md`. For a walkthrough of the code see `HOW_IT_WORKS.md`.

## Scene 1: `Assets/Scenes/01_Terminal.unity`

A departure hall at Gate 7. The floor is at y = 0 and **+Z points out of the window**.

| | Value | Why |
|---|---|---|
| Hall | x −20 … +20, z −7 … +7, ceiling 6 m | Big enough to wander, small enough to cross in ~15 s |
| Window | glass from y 0.4 to 5.6 along z = 7 | Almost floor to ceiling, so the plane is the first thing you see |
| Apron | y = −4, four metres below the hall | Real terminals are raised, so you look *down* onto the plane |
| Player start | (0, 0, −5), facing +Z | In the middle, looking straight at the plane |
| Benches | x = −12, −6.5, 6.5, 12; rows z = −3.5 and −0.5 | Leaves a clear walkway from x −4.3 to +4.3 |
| Gate door | x = 14, 2 m wide, 2.6 m high | Lines up with the plane's front door |
| Boarding zone | centre (14, 1.2, 5.2), size 3 × 2.4 × 2.6 | The patch of floor in front of the door |
| Plane | centre (0, −0.2, 30), fuselage 36 m long, radius 2 m | A320-sized, parked side-on to the window |
| Runway | centre z = 85, 45 m wide, 1200 m long | Beyond the plane, fading into haze at both ends |

## Scene 2: `Assets/Scenes/02_Cabin.unity`

Inside the plane. The floor is at y = 0 and **+X points to the nose**. Negative Z is the left-hand
side (the door side).

| | Value | Why |
|---|---|---|
| Cabin | x −12.6 … 6.8, 3.9 m wide, ceiling 2.25 m | A320 cabin width |
| Seats | 20 rows, 0.8 m apart, first row x = 3.2 | Standard economy seat pitch (~31 inches) |
| Seat centres (z) | ±0.55, ±1.05, ±1.55 | Three each side of the aisle |
| Aisle | 0.62 m wide (seat blocks start at z = ±0.31) | Just wider than the player (0.5 m) |
| Windows | one per row, 0.35 m wide, y 0.95 … 1.4 | One per row, so they line up with the seats |
| Player start | (4.6, 0, −0.9), facing 68° | Just inside the boarding door, looking at the cockpit door |
| Bulkhead | x = 6.8, doorway 0.9 m wide × 2 m high | Wall between cabin and cockpit |
| Cockpit | x 6.8 … 10.4, 3.2 m wide | Two seats, panel, pedestal, windscreen |
| Take-off zone | centre (8.2, 1, 0), size 1.8 × 2 × 1 | Standing between the pilot seats |
| Ground | y = −3.6 | The cabin floor sits about door-sill height above the apron |

All of these live in `Assets/Scripts/FlightLayout.cs`. **Change them there and rebuild.**

## Scenes 3 and 4: `03_Takeoff.unity` and `04_Landing.unity`

The same cockpit (from `CockpitKit`, not `CabinBuilder` - see below) in both, standing on its own
rather than opening onto a cabin. Local frame: **the sealed bulkhead is x = 0, the windscreen is
x = NoseX**, so it's the same distances scene 2's cockpit uses, just measured from the bulkhead.

| | Value | Why |
|---|---|---|
| Cockpit | x 0 … 3.6, 3.2 m wide, ceiling 2.1 m | Identical dimensions to scene 2's cockpit |
| Player start (both) | (1.4, 0, 0), facing the nose | Standing between the pilot seats, same spot the take-off zone in scene 2 leaves you |
| Zone (both) | centre (1.4, 1, 0), size 1.8 × 2 × 1 | You're already standing in it; a FlightSequence switches it on when its sequence ends |
| Runway | same width and length as `Terminal`'s | Recognisably the same airport, out and back |

Neither scene has anything to walk to - you're already standing in the zone at spawn.
`FlightSequence` doesn't fly any part of either scene itself any more - throttle, brake,
climb/descend, bank/turn, gear, and a first/third-person view toggle are all live from the first
frame - and switches walking, then the zone, back on once the player's own flying reaches that
scene's finish condition: cruise altitude for take-off, back down and slowed off for landing (see
`HOW_IT_WORKS.md`). Scene 4's zone loads `FlightLayout.CabinScene`: landing sends you back into
the cabin rather than ending the game.

| | Value | Why |
|---|---|---|
| Manual leg, scene 3 | keyframe 2 to 3, ~20s | From "Positive rate - gear up" to "Climbing through 10,000 ft" |
| Manual leg, scene 4 | keyframe 0 to 2, ~30s | From "Beginning descent" to "Gear down, flaps set for landing" |
| Third-person camera | (-16, 6, 0), relative to the player | Behind and above, looking back at `SharedParts.ExteriorAirliner` |
| Control tower | scene 1 outside the window; scenes 3 and 4 near their own runway | `SharedParts.ATCTower` - the same landmark, recognisable from the ground and the air |

## Design decisions

**Scenes are generated, not hand-placed.** The builders in `Assets/Scripts/Editor/` create each
scene from nothing every time. That makes rebuilds repeatable, lets you undo any accident by
rebuilding, keeps every number in one readable file, and means the whole scene can be explained by
reading code. The cost is that edits made in the editor don't survive a rebuild.

**Everything is made from primitive shapes.** Free airliner *interiors* basically don't exist on
the Asset Store, and mixing a downloaded terminal with a home-made cabin would give two art styles
side by side. Building everything from cubes, cylinders and spheres keeps one consistent low-poly
look, costs nothing, and means there's nothing to download before it runs.

**The player is a CharacterController, not a Rigidbody.** A CharacterController walks, slides along
walls and climbs small steps with no physics tuning, and can't be knocked over. A Rigidbody would
need friction, drag and rotation locks to stop the player tumbling.

**Zones use a box check, not physics triggers.** `Interactable` converts the player's position into
its own local space and checks it against half the box size on each axis. Trigger events need a
Rigidbody or CharacterController on the right object, the right layers and the right callback, and
fail silently when any of those is wrong. The box check has no hidden requirements and is one
readable function.

**The HUD uses OnGUI.** A Canvas needs a Canvas, a Canvas Scaler, an EventSystem and a Text object
wired together in the editor. OnGUI is one script that draws the prompt, the message, the title and
the crosshair.

**Every scene has its own fader.** The old scene fades to black and loads the next, and the next
scene starts black and fades in. Nothing has to survive between scenes, so there is no
`DontDestroyOnLoad` object to get wrong (a bug that cost a rebuild on an earlier project).

**A "scene that doesn't exist" message is still how a flavour zone replies.**
`Application.CanStreamedLevelBeLoaded` tells the fader whether the next scene is in the build. If
it isn't, a message appears instead of an error. Scene 2's take-off button relied on this before
scene 3 existed; the terminal's kiosk and cafe zones now rely on the same check with an empty
scene name, which can never be found, to give a one-line reply without loading anything. Scene 4's
end-of-flight zone used to rely on it too, to end the game; it now loads the cabin scene for real.

**Take-off and landing move the world, not the plane.** `FlightSequence` never touches the player
or the cockpit - it moves and re-colours one "World" object holding everything outside the
windows (ground, runway, clouds), which looks identical to the plane moving from a camera that
never does: the ground sinking away reads as climbing, it rising back up reads as descending, and
how fast it slides past reads as airspeed. The alternative - actually flying a
`CharacterController` through a moving, banking world, or tilting the player itself - fights
`PlayerController`'s own per-frame rotation and movement code and would need it substantially
rewritten. Moving the backdrop instead needed no changes to how the player works at all, beyond
splitting "walking" and "looking" into two separate switches (`inputEnabled` / `canLook`) so you
can still look around while belted in.

**Flying is fully manual - `FlightSequence` reads input, it doesn't blend a timeline.** Every
frame it reads W/S into `speed` (floored at 0 - nothing moves until the player throttles up), B
into braking, and the arrow keys/A/D into `pitch`/`roll`, both eased in over time rather than
snapping. `worldY`'s climb rate then follows how far `pitch` has actually come up or down, not the
raw key press, so pulling up visibly raises the nose before the plane starts to climb - the same
"ease first, then move" idea banking already used for turning. There's no scripted leg handing off
to a manual one any more; the whole scene is one continuous read of the player's input from the
first frame, and the leg ends only once that flying meets the scene's finish condition
(`FlightSequence.finishWorldY`/`finishClimbing`/`finishMaxSpeed`, set per scene by
`TakeoffBuilder`/`LandingBuilder`).

**Flying far enough loops the world rather than running out of it.** `scrollX`/`scrollZ` are
wrapped back by `2 * FlightLayout.Flight.WorldLoopDistance` the moment either passes that distance
from the origin, so the same static scenery reappears - a deliberate hard cut, not seamless
tiling, that stops the player ever scrolling past the edge of the built terrain.

**Third person swaps two pre-built objects rather than building a new one.** `TakeoffBuilder` and
`LandingBuilder` build both `CockpitKit`'s interior and `SharedParts.ExteriorAirliner`'s exterior
up front - the exterior starts hidden - and pressing V just toggles which one is active and moves
the camera to a preset position behind the plane. Nothing is instantiated or destroyed at
runtime, which is also why gear retracting or lowering is a `SetActive` on the exterior's
"Landing Gear" child rather than an animation.

**The control tower is one shared landmark, not three separate ones.** `SharedParts.ATCTower`
is called from the terminal (outside the window) and both flight scenes (near their own runway),
each with its own position, so the same tower is recognisable whether you're looking at it from
the ground or flying past it - the way a real control tower is visible from everywhere on an
airfield.

**The cockpit in scenes 3 and 4 is its own copy (`CockpitKit`), not scene 2's reused.**
`CabinBuilder`'s cockpit opens onto a cabin; scenes 3 and 4 need it sealed, with the door shut for
departure. Rather than parameterising scene 2's cockpit code to build two different rear walls,
`CockpitKit` is a second copy at a standalone local frame, sharing every material name with scene
2's cockpit (so nothing looks different) but changing nothing about the scene that's already
built, played and approved.

**`FlightMilestone` needs `[System.Serializable]`, not just for the Inspector.** Without it,
Unity's scene serializer silently drops the whole array when the scene is saved, so the built
scene's flavour messages would just never fire - no error, just nothing happening. Any new struct
field on a MonoBehaviour needs the same attribute to survive a rebuild.

**Ambient light is "trilight".** Separate sky, horizon and ground colours. Ambient light sampled
from the skybox is only correct after a lighting bake, and these scenes are never baked.

**Signs use a custom text shader** (`Assets/Shaders/Text3D.shader`). Unity's built-in 3D text
material draws on top of everything, so the departures board would show through walls. The custom
shader is identical except that it respects depth.

**Glass needs its render mode set in code.** Picking "Fade" in the material inspector sets several
hidden values at once. Setting only the mode from code does nothing, so `Prim.Glass` sets the blend
modes, keywords and render queue itself.

**Glass, lights and screens don't cast shadows**, so sunlight still comes through the windows.

## Verification

- `Tools → Flight Sim → Snapshot Scenes` renders 12 fixed views across all four scenes to
  `Snapshots/` (committed, so they can be reviewed without Unity). Scenes 3 and 4 are only ever
  shown at rest (their starting keyframe) - Snapshot never enters play mode, so it can't show
  `FlightSequence`'s motion, fog blend or messages.
- `Tools → Flight Sim → Playtest` plays the whole game by itself, start to finish: up the walkway
  and to the gate, boards, down the aisle and into the cockpit, take-off, waits for
  `FlightSequence` to finish and its zone to switch on, begins descent, waits for landing the same
  way, and presses the end-of-flight zone. It presses no flight controls during either manual leg -
  a leg left alone just holds its starting speed and altitude, which is enough for the sequence to
  still finish - and its last check is that pressing the end-of-flight zone reloads the cabin. It
  fails on any runtime error, if the player gets stuck on something solid, if a zone can't be
  reached, if a flight sequence never finishes, if a scene never loads, or if the cabin never
  reloads at the end.

## Not done yet

- Sound.
- Walking passengers.
- The manual leg is throttle and climb rate, not a flight model - there's no lift, drag, stall or
  crash. The thrust levers and sidestick in the cockpit are still just geometry; W/S and the
  arrow keys drive the numbers directly, whatever the visual controls are doing.
