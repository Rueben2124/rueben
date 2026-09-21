# How it works

A plain-English walkthrough of the Flight Sim project, written to explain it to someone else. It
covers what happens when you press Play, what every script does, the Unity ideas it relies on, and
the questions you're likely to be asked.

---

## 1. The big picture

There are two kinds of script in this project.

**Game scripts** (`Assets/Scripts/`) run while you play:

| Script | Its one job |
|---|---|
| `PlayerController` | Walk with WASD, look with the mouse |
| `Interactable` | "Is the player standing here? If they press E, go to the next scene" |
| `SceneFader` | Fade to black, load the next scene, fade back in |
| `PromptHUD` | Draw the text on screen |
| `BlinkingLight` | Flash the plane's beacon and the cockpit's caution light |
| `PassengerIdle` | Make passengers turn their heads now and then |
| `FlightSequence` | Run scenes 3 and 4: script the ground roll/gear/final approach, hand the middle of the flight to the player, move the world, show messages |
| `FlightLayout` | Not a behaviour: a list of every size and position |

**Editor scripts** (`Assets/Scripts/Editor/`) never run in the game. They **build the scenes**:

| Script | Its one job |
|---|---|
| `BuildAll` | The Tools → Flight Sim menu; runs all four builders |
| `TerminalBuilder` | Creates scene 1: the hall, the window, the plane, the runway |
| `CabinBuilder` | Creates scene 2: the cabin, the seats, the cockpit |
| `CockpitKit` | The cockpit shell scenes 3 and 4 share - a sealed-off copy of scene 2's |
| `TakeoffBuilder` | Creates scene 3: the cockpit, the runway, take-off and climb to cruise |
| `LandingBuilder` | Creates scene 4: the cockpit, descent, landing, taxi to the gate |
| `SharedParts` | Wings, engines, runway, jet bridge, clouds - used by more than one builder |
| `Figures` | Builds a sitting or standing person from simple shapes |
| `SceneKit` | The sun, sky, player, HUD and fader every scene needs |
| `Prim` | Places a cube/cylinder/sphere with a colour; makes materials |
| `SceneSnapshot` | Takes 12 pictures across the four scenes |
| `Playtest` | Plays the whole game by itself and reports PASSED/FAILED |

How they connect:

```mermaid
flowchart LR
    subgraph Editor["Editor time (Tools → Flight Sim → Build Scenes)"]
        L[FlightLayout<br/>all the numbers] --> TB[TerminalBuilder]
        L --> CB[CabinBuilder]
        L --> KB[TakeoffBuilder]
        L --> LB[LandingBuilder]
        CK[CockpitKit] --> KB
        CK --> LB
        TB --> S1[(01_Terminal.unity)]
        CB --> S2[(02_Cabin.unity)]
        KB --> S3[(03_Takeoff.unity)]
        LB --> S4[(04_Landing.unity)]
    end

    subgraph Play["Play time"]
        P[PlayerController] -->|position| I[Interactable]
        I -->|prompt text| H[PromptHUD]
        I -->|E pressed| F[SceneFader]
        F -->|next scene exists| Load[load the next scene]
        F -->|scene missing| H
        FS[FlightSequence] -->|moves| W[World: ground, runway, clouds]
        FS -->|messages| H
        FS -->|switches on when done| I
    end
```

---

## 2. What happens when you press Play

1. **Scene 1 loads.** Unity creates every object saved in `01_Terminal.unity`: the floor, the
   walls, the plane, the player, and an object called **Game Systems** that carries `PromptHUD`
   and `SceneFader`.
2. **`Awake` runs on everything.** `PromptHUD` and `SceneFader` each register themselves as
   `Instance`, so other scripts can find them without a reference.
3. **`Start` runs on everything.**
   - `PlayerController` reads which way it's facing and locks the mouse cursor. Logs `[PLAYER] Spawned at ...`.
   - `SceneFader` logs `[SCENE] Now in '01_Terminal'` and starts fading from black.
   - `Interactable` (the boarding zone) finds the player so it can watch where they are.
4. **Every frame, `Update` runs:**
   - `PlayerController` reads the mouse and turns the body (left/right) and camera (up/down).
     It reads WASD, builds a direction relative to where you're facing, and moves the
     CharacterController, which stops at walls.
   - `Interactable` checks whether the player is inside its box. When that changes, it tells
     `PromptHUD` to show or hide **Press E to board the plane**.
   - `BlinkingLight` turns the beacon on or off depending on the clock.
   - `PassengerIdle` turns each passenger's head a little.
5. **Every frame, `OnGUI` runs:** `PromptHUD` draws the crosshair, the title, and the prompt if
   one is set. `SceneFader` draws a black rectangle over the screen while it's fading.
6. **You press E in the zone.** `Interactable.Use()` calls `SceneFader.GoTo("02_Cabin")`.
   - The fader checks the scene is in Build Settings. It is.
   - It switches off player input, fades to black over 0.8 s, and calls `SceneManager.LoadScene`.
7. **Scene 2 loads**, and everything from step 2 happens again, this time in the cabin. Scene 1's
   objects are destroyed.
8. **In the cockpit you press E.** `SceneFader.GoTo("03_Takeoff")` finds scene 3 is in Build
   Settings, so it loads.
9. **Scene 3 loads**, in the same cockpit (built fresh by `CockpitKit`, door now shut) at the same
   spot the take-off zone left you standing. `FlightSequence.Start()` switches off
   `PlayerController.inputEnabled` (no walking - you're belted in) but leaves `canLook` on (you
   can still look around), and switches its zone's `Interactable` off so you can't skip ahead.
10. **Every frame, `FlightSequence.Update()` runs**, alongside everything from step 4: W/S changes
    `speed` (0 by default until you throttle up - nothing here moves on its own), A/D eases `roll`
    towards a bank angle, and the up/down arrows ease `pitch` (the nose angle) the same way -
    `worldY`'s climb rate then ramps up as `pitch` does, rather than jumping the instant a key is
    pressed, so pulling up visibly raises the nose before the plane actually starts to climb.
    Banking turns `heading`, which steers which way `speed` scrolls the world. There is no
    scripted phase to hand off from any more - this runs identically from the very first frame. It
    moves and re-colours `world` from those numbers, blends the fog purely from the current
    altitude, and fires a milestone's message the instant its altitude is crossed.
11. **The leg ends the moment the player's own flying meets the scene's finish condition** - climbed
    to cruise altitude for take-off, or back down near the ground and slowed off for landing (see
    `FlightSequence.finishWorldY`/`finishClimbing`/`finishMaxSpeed`, set per scene by
    `TakeoffBuilder`/`LandingBuilder`). `FlightSequence` switches `inputEnabled` back on and
    switches the zone back on; the next frame the zone notices you're standing in it (you never
    left) and shows its prompt - **Press E to begin descent** in scene 3, **Press E to head back to
    the cabin** in scene 4.
12. **You press E** in scene 3, and scene 4 loads: steps 9-11 happen again for the descent, starting
    at cruise and finishing once you've brought it back down and slowed off. **You press E** in
    scene 4, and `SceneFader.GoTo("02_Cabin")` finds it in Build Settings and loads it - you're back
    in the cabin, ready to walk to the cockpit and fly again.

Pressing **V** at any point in scenes 3 or 4 swaps between sitting in the cockpit and a
third-person view from behind the plane: `FlightSequence.HandleViewToggle()` activates whichever
of `cockpitInterior` or `exteriorPlane` should be visible, and `LateUpdate()` then keeps the
camera at a chase position worked out every frame from the exterior model's own bounding box (see
`ComputeExteriorBounds`/`LateUpdate`), so the whole aircraft stays framed however it's banked.
Pressing **G** toggles the landing gear (`HandleGearToggle()`) by enabling or disabling the
exterior plane's "Landing Gear" child - nothing raises or lowers it automatically any more, it's
the player's call entirely.

Flying far enough in one direction loops the world back on itself rather than running out: every
frame, `WrapWorldLoop()` snaps `scrollX`/`scrollZ` back by twice `FlightLayout.Flight.WorldLoopDistance`
the moment either passes that distance from the origin, so the same static scenery reappears - a
deliberate hard cut, not seamless tiling.

---

## 3. The game scripts, one by one

### `PlayerController`: walking and looking

- Uses a **CharacterController** component, Unity's ready-made "person" collider. You give it
  a movement vector with `Move()`, and it slides along walls instead of passing through them.
- **Two angles:** `yaw` (left/right) rotates the whole body; `pitch` (up/down) rotates only the
  camera, which is a child of the body. Because the body never tilts, "forward" stays flat, so
  looking up doesn't make you walk into the air.
- `Input.GetAxis("Mouse X")` gives how far the mouse moved this frame. `Input.GetAxisRaw("Horizontal")`
  gives −1, 0 or 1 from A/D.
- **Movement direction** = `transform.right × sideways + transform.forward × forwards`. If both keys
  are held that vector is longer than 1, so it's normalised; otherwise diagonal walking would be about 41% faster.
- **Gravity:** while `isGrounded`, a small downward speed keeps you pressed onto the floor.
  Otherwise the speed grows by −9.81 every second.
- Everything is multiplied by `Time.deltaTime` (the seconds since the last frame), so you walk the
  same speed at 30 fps and 144 fps.
- The CharacterController's **Min Move Distance is set to 0**. Unity's default ignores any move
  shorter than 1 mm, and at very high frame rates every frame's step is shorter than that, so
  the player would barely move. The automated playtest caught this.
- **Cursor:** Esc unlocks it; clicking locks it again.
- **Autopilot (`WalkTo`)** is used only by the automated playtest. It walks towards a point and
  turns to face it.

### `Interactable`: "press E here"

- Has a **box size** (`zoneSize`), a **prompt**, a **key** and a **scene to load**.
- Every frame: `transform.InverseTransformPoint(playerPosition)` converts the player's position
  into the zone's own coordinates, where the zone's centre is (0,0,0). Then the player is inside
  if each coordinate is within half the box size.
- It only tells the HUD when "inside" **changes**, so it isn't spamming the HUD every frame.
- `OnDrawGizmos` draws the box as a yellow wireframe in the Scene view, so you can see the zone.

### `SceneFader`: changing scenes

- `alpha` is how black the screen is (1 = black). Each scene starts at 1 and fades to 0.
- The fade is a **coroutine**: a function that pauses at `yield return null` and continues next
  frame. That lets a 0.8 s fade be written as a simple loop.
- `Application.CanStreamedLevelBeLoaded(name)` is true only for scenes listed in Build Settings,
  which is how it knows scene 3 doesn't exist yet.
- It draws the black overlay in `OnGUI` with `GUI.depth = -1000`, which puts it in front of the HUD.

### `PromptHUD`: text on screen

- Stores the current prompt (and who owns it), and the current message with an expiry time.
- `OnGUI` redraws everything every frame: the crosshair, the title for the first 4 seconds, the
  controls hint for 12 seconds, the prompt box, and the message box.
- Font size follows the window height, so it looks the same in the small editor view and full screen.
- **Only the zone that showed a prompt can hide it**, so two zones can't clear each other's prompt.

### `BlinkingLight`

`Mathf.Repeat(time, onSeconds + offSeconds)` wraps the clock into one cycle, and the light is on
during the first `onSeconds` of each cycle. There's no timer variable to manage. `offset` staggers
lights so they don't flash in unison.

### `PassengerIdle`

Head angle = `sin(t) × sin(0.37 t) × 35°`. Multiplying two sine waves of different speeds gives
mostly-still with occasional glances, which looks less robotic than a steady back-and-forth. Each
passenger gets a different `phase`.

### `FlightSequence`

Runs scenes 3 and 4, fully manually - there's no scripted phase and no timeline to blend. Its
starting numbers (`startSpeed`, `startWorldY`, `startGearDown`), its finish condition
(`finishWorldY`, `finishClimbing`, `finishMaxSpeed`), its fog presets and its flavour messages
(`milestones`, an array of `FlightMilestone`) are all set by `TakeoffBuilder`/`LandingBuilder`
before the scene is saved.

Every `Update()`:
1. Handles the gear toggle (**G**) and the view toggle (**V**) first, and returns early once
   `finished` is set.
2. Reads W/S into a throttle change and B into braking, clamping `speed` between 0 and
   `manualMaxSpeed` - nothing moves it except the player, so the plane just sits still until
   throttled up. A/D eases `roll` towards a bank angle and the up/down arrows ease `pitch` (the
   nose angle) towards its own, both with the same `Mathf.Lerp`, so neither snaps to its target
   instantly. `worldY`'s climb rate is then derived from how far `pitch` has actually come up or
   down (`pitch / ManualMaxPitchDegrees * manualClimbRate`), not from the raw key press - the nose
   has to visibly rise or fall before altitude meaningfully changes. No animation curves, timeline
   asset, lift, drag or stalling anywhere - just throttle, an eased pitch and an eased bank, read
   every frame.
3. Turns banking into an actual turn: `heading` accumulates from `roll`, and both `scrollX`/`scrollZ`
   (not just `scrollX`) and an extra Y-rotation on `world` are driven from it, so banking steers the
   flight path rather than just tilting the view. `exteriorPlane` gets `pitch`, `heading` and `-roll`
   applied directly (the mirror image of what `world` gets), so in third person the aircraft's nose
   visibly rises, falls and swings into its turns rather than just banking on the spot.
4. Wraps `scrollX`/`scrollZ` back by twice `FlightLayout.Flight.WorldLoopDistance` the instant
   either passes that distance from the origin (`WrapWorldLoop()`) - the "barrier" that loops the
   same static scenery back into view instead of ever running out of built terrain.
5. Moves `world.localPosition`/`localRotation` from `scrollX`/`scrollZ`/`worldY`/`heading`/`roll`
   plus a small sine-wave wobble for a sense of turbulence, blends the fog purely from the current
   altitude (`UpdateFog()`), and updates the HUD telemetry line.
6. Fires each `FlightMilestone`'s message once, the instant its altitude is crossed
   (`CheckMilestones()`), and calls `Finish()` the moment the player's flying satisfies the finish
   condition (`ReachedFinish()`) - once, via the `finished` flag, which also holds the world exactly
   where the player left it rather than resetting anything.

**Views.** `cockpitInterior` and `exteriorPlane` are both built and both present in the saved
scene; only one is ever active. Pressing **V** flips which one is `SetActive`; in third person,
`LateUpdate()` then positions the camera every frame from the exterior model's own bounding box
(captured once in `Start()` by `ComputeExteriorBounds()`, re-projected each frame with
`TransformPoint`/`TransformDirection` so it stays framed as the plane banks) rather than a fixed
local offset - nothing about the player or the world changes, so the illusion (world moves, plane
doesn't) still holds in third person too.

**Gear.** `exteriorPlane` has one child, "Landing Gear", holding every strut and wheel.
`SetGear(bool)` is one `SetActive` call on that child, triggered only by **G** - nothing raises or
lowers it automatically, it's entirely the player's decision when to move it. There's no gear on
the interior cockpit model, so first person shows no visible change - only the message and (in
third person) the exterior model.

**It never moves the player.** Real flight would mean either driving `PlayerController`'s own
`CharacterController` through banking, climbing motion (rewriting how it moves), or rotating the
player's transform (which `PlayerController.Look()` overwrites every frame anyway, fighting it).
Moving the world instead reads identically from a camera that never moves, and needed no changes
to how the player works - only splitting "walking" from "looking" into two switches (see
`PlayerController` above), so you can still look around while `inputEnabled` is off.

**Testing without a keyboard.** `Editor/Playtest.cs` can't press W or the up arrow, so
`autoFlyForTesting` - set only by `Playtest.StartAutoFly()`, never by a player - swaps the real
`Input.GetKey` reads in step 2 for synthetic input that climbs or descends flat out towards the
finish condition, the flight equivalent of `PlayerController.WalkTo`.

`[System.Serializable]` on `FlightMilestone` isn't decorative: without it, Unity's scene serializer
drops the array silently when the scene is saved, and the built scene's flavour messages would
just never fire.

### `FlightLayout`

Not a component: a `static class` of constants. The builders read it to place things, and the
playtest reads it for its walking route. **Change a number here and rebuild** to move anything.

---

## 4. The editor scripts, one by one

### `BuildAll`
Adds the **Tools → Flight Sim** menu using `[MenuItem]`. **Build Scenes** sets a few project
settings (linear colour space, 8 per-pixel lights, shadows), runs all four builders in order, and
writes the scene list into Build Settings.

### `TerminalBuilder` and `CabinBuilder`
Each one creates an empty scene, calls a series of small functions (`Shell`, `WindowWall`,
`Seating`, `Gate`, …), adds the sun, the player, the zone and the HUD, and saves the scene. Each
function is a list of "put a box of this size and colour here" calls, reading positions from
`FlightLayout`.

Two ideas worth knowing:
- **Solid or not.** Walls, floors, glass and seat blocks keep their colliders. Decoration
  (screens, lights, seat cushions) has them removed, which saves the physics engine checking
  thousands of shapes you can never touch.
- **Invisible blockers.** In the cabin, one invisible box covers each side's seats. That one box is
  what keeps you in the aisle, rather than 120 individual seat colliders.

### `CockpitKit`, `TakeoffBuilder` and `LandingBuilder`
`CockpitKit.Build()` is the cockpit shell shared by scenes 3 and 4: the floor, windows, windscreen,
instrument panel, thrust levers, pilot seats and a sealed rear wall with a shut door, at a
standalone local frame (bulkhead at x = 0). It's a second copy of scene 2's cockpit code rather
than scene 2's reused, because scene 2's opens onto a cabin and these don't - and duplicating it
left the already-built, already-played scene 2 completely unchanged.

`TakeoffBuilder` and `LandingBuilder` each build that cockpit, build `SharedParts.ExteriorAirliner`
too (hidden, for third person), build a "World" object (the runway, ground, the control tower and
a cloud layer from `SharedParts.CloudLayer`) positioned to match their first keyframe, add a
switched-off zone, and attach a `FlightSequence` with their own keyframe timeline (a plain array
literal in the builder, the same pattern `TerminalBuilder.DeparturesBoard` uses for its flight
list - scene-specific content lives in the builder, not in `FlightLayout`) plus which leg of it is
manual and when the gear moves on its own.

### `SharedParts`
The wings, engines, runway, jet bridge, cloud layer, exterior plane and control tower, used by
more than one scene so they match. A wing is a flat box rotated by the sweep angle. Its centre is
found by rotating "half a wing length sideways" by the same angle. `CloudLayer` scatters
flattened-sphere "puffs" over a square area using a seeded `System.Random`, so the same clouds
come back on every rebuild. `ExteriorAirliner` is a simplified rebuild of the plane's outside for
scenes 3 and 4's third-person view - a separate copy from `TerminalBuilder.Airliner`, so the
already-approved terminal scene never has to change - with every gear piece parented under one
child, "Landing Gear", so `FlightSequence` can show or hide the whole group at once. `ATCTower`
builds one control tower and a couple of ops buildings around its base; called with a different
position from the terminal and both flight scenes, so it's the same landmark seen from the ground
and from the air.

### `Figures`
A person is a capsule body, box legs and arms, and a head pivot holding a sphere, hair and a nose.
Colours are picked from lists by a number, so each person looks different but a rebuild gives the
same result.

### `SceneKit`
Creates the sun (a directional light), the procedural sky, the ambient light colours, the fog,
the player (a CharacterController body with a camera child at eye height), and the Game Systems
object.

### `Prim`
Helpers that wrap `GameObject.CreatePrimitive`. It also hides a Unity quirk: the cylinder mesh is
2 units tall and 1 wide, so a cylinder of radius r and length L needs scale (2r, L/2, 2r).
Materials are **updated in place** rather than recreated, because both scenes share them.

### `SceneSnapshot` and `Playtest`
`SceneSnapshot` places a temporary camera at 12 fixed viewpoints across the four scenes and saves
each render as a PNG - scenes 3 and 4 only ever at rest, since it never enters play mode and so
never sees `FlightSequence` move anything. `Playtest` enters play mode and uses the player's
autopilot to walk the routes in scenes 1 and 2, then - since nothing it presses can speed up
scenes 3 and 4 - waits for each `FlightSequence` to finish on its own and switch its zone on before
pressing it. It records any error message and fails if the player is stuck, a zone isn't reached, a
flight sequence never finishes, or a scene never loads.

---

## 5. Unity ideas used

| Idea | Where |
|---|---|
| **GameObject + components**: an object is a container; behaviour comes from components attached to it | Everywhere |
| **Transform**: position, rotation, scale, and parent/child relationships | The camera is a child of the player; screens are children of the tilted panel |
| **MonoBehaviour lifecycle**: `Awake` → `Start` → `Update` every frame → `OnGUI` | All game scripts |
| **CharacterController**: movement with collision, without physics simulation | `PlayerController` |
| **Colliders**: invisible shapes that block movement | Walls, floor, glass, seat blocks |
| **Local vs world space**: `InverseTransformPoint` | `Interactable` |
| **Coroutines**: functions that run across several frames | `SceneFader` |
| **Scene management and Build Settings** | `SceneFader`, `BuildAll` |
| **Materials and shaders**: Standard shader, emission for glowing things, Fade mode for glass | `Prim` |
| **Lights**: directional (sun), point (ceiling lights) | `SceneKit`, both builders |
| **Editor scripting**: `[MenuItem]`, `EditorSceneManager` | `BuildAll`, all four builders |
| **Linear interpolation (Lerp)**: blending smoothly between two values | `FlightSequence` |
| **Custom serializable structs**: `[System.Serializable]` on a plain struct so Unity can save an array of them | `FlightMilestone` |

---

## 6. Likely questions, with answers

**Why a CharacterController instead of a Rigidbody?**
A Rigidbody is a physics object. It can be pushed, can tip over, and needs friction, drag and
rotation locks to behave like a person. A CharacterController is made for exactly this: you tell it
where to move, it stops at walls and climbs small steps, and nothing can knock it over.

**How does the game know you're at the gate?**
The boarding zone is an invisible box. Every frame it converts the player's position into the box's
own coordinates and checks whether it's within half the box's size on every axis. If so it shows
the prompt, and pressing E loads the next scene.

**Why not use a trigger collider for that?**
Triggers work, but they depend on several things being set up correctly (a Rigidbody or
CharacterController, the right layers, the right callback) and fail silently when one is wrong. A
box check is one short function with no hidden requirements.

**How does the scene change work?**
`SceneFader` fades the screen to black with a coroutine, then calls `SceneManager.LoadScene`. The
new scene has its own fader, which starts black and fades in.

**What happens when you press take-off?**
The fader asks `Application.CanStreamedLevelBeLoaded("03_Takeoff")`. It's true - scene 3 is in
Build Settings - so it fades out and loads it.

**What happens at the very end, after landing?**
The end-of-flight zone's `sceneToLoad` is `FlightLayout.CabinScene`, a real scene in Build
Settings, so the fader fades out and loads it like any other scene change - you're back in the
cabin. (Before scene 4 had somewhere to send you, its zone used an empty `sceneToLoad`, which
`Application.CanStreamedLevelBeLoaded` can never find, to show a "Flight complete" message instead
- the terminal's kiosk and cafe zones still use that trick today, for a one-line reply that isn't
a scene change.)

**How does the plane actually fly in scenes 3 and 4, without a flight model?**
It doesn't move at all - `FlightSequence` moves everything *else*. "World" (the ground, the
runway, the clouds) slides and drops relative to a cockpit that stays exactly where it was built,
which looks identical to the plane moving from a camera that never does. The player's own W/S,
up/down arrow and A/D input drives `speed`, `pitch` and `roll` every frame, from the moment the
scene starts - `pitch` and `roll` ease towards their target the same way, and `worldY`'s climb
rate follows how far `pitch` has actually eased rather than jumping instantly. It's still not a
flight model (no lift, drag or stalling), just a few numbers read straight from the keyboard and
turned into how fast, and in which direction, "World" moves.

**How do you switch to third person, if the plane never actually moves?**
It doesn't need to. `SharedParts.ExteriorAirliner` builds a second, simplified copy of the plane's
outside at the same spot the cockpit sits, built once and left hidden. Pressing V swaps which one
is active (`cockpitInterior` or `exteriorPlane`) - `FlightSequence.LateUpdate()` then positions the
camera every frame from the exterior model's own bounding box, measured once in `Start()`, so the
whole aircraft always stays framed however it's pitched, banked or turned, rather than sitting at
one fixed offset. Since "World" already does all the moving, the exterior view keeps working
exactly the same way, just watched from further back.

**Why move the world instead of the plane?**
`PlayerController` already owns the player's position and rotation every frame (`Look()` sets
`transform.rotation` unconditionally). Making the plane climb or bank would mean either fighting
that every frame or rewriting how the player moves. Moving the backdrop needed no changes to
`PlayerController` beyond one new switch (see below).

**Why can I still look around during take-off and landing, if I can't walk?**
`PlayerController` has two separate switches: `inputEnabled` (WASD) and `canLook` (the mouse).
`FlightSequence` only turns off `inputEnabled`, so the camera still follows the mouse while you're
"strapped in".

**Why were the scenes made by code instead of dragging objects in?**
It's repeatable (a rebuild always gives the same scene), every measurement is in one file
(`FlightLayout`), mistakes are undone by rebuilding, and the whole scene can be explained by reading
code. The trade-off is that editor changes don't survive a rebuild.

**Why do you multiply by `Time.deltaTime`?**
Update runs once per frame, and frame rates vary. Multiplying a speed (metres per second) by the
seconds since the last frame gives the distance for *this* frame, so the player walks at the same
real speed on any computer.

**Why is only the camera tilted up and down, not the whole player?**
If the body tilted, "forward" would point into the floor or the sky, and looking down while pressing W
would push you into the ground. Keeping the body level means forward is always along the floor.

**Why normalise the movement vector?**
Holding W and D gives a vector of (1, 0, 1), which is about 1.41 long, so diagonal walking would be
41% faster. Normalising makes it length 1.

**How is the glass see-through?**
Its material uses the Standard shader's Fade mode with a low alpha (about 15% opaque). Glass also
doesn't cast shadows, so sunlight reaches the cabin floor through the windows.

**How do you stop the player walking into the seats in the cabin?**
One invisible box collider covers all the seats on each side. The gap between the two boxes is the
aisle, 0.62 m wide, and the player is 0.5 m wide.

**How do you know it works?**
The Playtest tool plays the whole game by itself: it walks to the gate, boards, walks the aisle,
enters the cockpit, takes off, waits for the climb-to-cruise sequence to finish, begins descent,
waits for the landing sequence to finish, and ends the flight. It fails if there's any error, if
the player gets stuck, if a flight sequence never finishes, or if a scene doesn't load. The Console
also logs each step with a tag (`[PLAYER]`, `[INTERACT]`, `[SCENE]`, `[FLIGHT]`).

---

## 7. Changing things

| To… | Change… then **Tools → Flight Sim → Build Scenes** |
|---|---|
| Move the plane outside the terminal | `FlightLayout.Terminal.PlaneCentre` |
| Change where you start | `PlayerSpawn` / `PlayerSpawnYaw` in `Terminal`, `Cabin` or `Flight` |
| Add seat rows | `FlightLayout.Cabin.Rows` (also move `RearWallX` back 0.8 m per row) |
| Make the gate zone bigger | `FlightLayout.Terminal.BoardingZoneSize` |
| Change the prompt text | the `SceneKit.Zone(...)` call in the relevant builder's `Build` |
| Walk faster | `walkSpeed` on the Player's `PlayerController` (also fine to change in the Inspector while testing) |
| Make take-off or landing need more or less altitude change | `seq.finishWorldY` in `TakeoffBuilder.Build()` / `LandingBuilder.Build()` |
| Require slowing down more or less before landing counts as finished | `seq.finishMaxSpeed` in `LandingBuilder.Build()` |
| Change what a flight sequence says, or at what altitude | the `worldY` and `message` on a `FlightMilestone` in the same two methods |
| Make the climb/descent feel steeper | `manualClimbRate` on the `FlightSequence` component |
| Add turbulence, or calm it down | `FlightSequence.turbulenceDegrees` on the "Game Systems" object |
| Make manual throttle, climb or bank more or less responsive | `manualThrottleRate`, `manualClimbRate`, or the `18f` bank-angle constant in `FlightSequence.Update()` |
| Change how far you can fly before the world loops | `FlightLayout.Flight.WorldLoopDistance` |
| Move the third-person camera | `FlightLayout.Flight.ThirdPersonViewDir` / `ThirdPersonFramingFactor` |
| Move the control tower, or add it to a new scene | `SharedParts.ATCTower(parent, position)` - called once each from `TerminalBuilder.Ground`, `TakeoffBuilder.BuildWorld`, `LandingBuilder.BuildWorld` |
| Add or change a terminal flavour zone (kiosk, cafe) | `TerminalBuilder.Kiosk` / `TerminalBuilder.Cafe` - `SceneKit.Zone(..., "", "reply text")` never changes scene |
