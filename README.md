# Flight Sim

A first-person airport-to-cockpit-to-destination flight. You wait at Gate 7, look out of the
window at your plane and the runway, board, walk down the cabin to the cockpit, take off, and fly
the whole route - climb, cruise, descent, landing, taxi to the gate - before stepping off at the
other end.

**All four scenes are built.** Scenes 1 and 2 are the walking, first-person part; scenes 3 and 4
(take-off/cruise and descent/landing) start automatically - thrust set, rotation, gear up - but
the moment you're climbing (or, on the way down, the moment descent begins) you have the controls:
throttle, climb/descend, bank, the gear, and a switch between sitting in the cockpit and watching
from outside the plane. The final approach and touchdown fly themselves again, picking up from
wherever you left the plane (see `FlightSequence` in `HOW_IT_WORKS.md`).

**You only ever open scene 1 and press Play.** Every other scene loads by itself: board at the
gate, take off from the cockpit, fly the middle of the flight yourself, land - and scene 4's end
zone sends you straight back into the cabin (scene 2) rather than ending the game, so you can fly
again.

---

## Just want to play it? One file, no Unity

Open the project once, run **Tools → Flight Sim → Build Windows Player**, then double-click
**`Build/FlightSim/FlightSim.exe`**. It boots straight into scene 1.

The `Build/` folder is deliberately **not committed**. A Unity player is a few hundred MB, and git
would carry that weight in every clone forever.

---

## Working on it in Unity

### What you need

| | |
|---|---|
| **Unity** | **6000.0.83f1**, the version this project was built and tested in |
| Render pipeline | Built-in (nothing to install) |
| Git | to clone the repo |
| Disk | about 1 GB once Unity has built its Library |

Unity Hub → **Installs** → **Install Editor** → **Archive** tab → find **6000.0.83f1**. The free
Personal licence is fine: sign in to Unity Hub once and it activates.

### Getting it

```bash
git clone https://github.com/biyonjose10/flight-sim.git
```

That's everything. Scenes, scripts and materials are all committed. There are **no Asset Store
packs** to download: every object is built from Unity's own shapes.

### Opening it

1. **Unity Hub** → **Projects** → **Add** → **Add project from disk** → pick the `flight-sim` folder.
2. Check the Editor Version column says **6000.0.83f1**, then click the project.
3. **The first open takes a few minutes** while Unity builds its Library. That only happens once.
4. Menu bar → **Tools → Flight Sim → Open Scene 1 (Terminal)**.

---

## Running it

**Press Play** with scene 1 open. Click in the Game view once so it captures the mouse.

### Controls

| Key | Does |
|---|---|
| **W A S D** | Walk (scenes 1 and 2); throttle up/down (scenes 3 and 4, during the manual leg) |
| **Up / Down arrows** | Climb or descend (scenes 3 and 4, during the manual leg) |
| **A / D** | Bank left or right (scenes 3 and 4, during the manual leg) |
| **G** | Raise or lower the landing gear (scenes 3 and 4) |
| **V** | Swap between the cockpit and a third-person view of the plane (scenes 3 and 4) |
| **Mouse** | Look around, at any point in the game |
| **E** | Use: board at the gate, take off in the cockpit, begin descent, head back to the cabin |
| **Esc** | Free the mouse cursor (click the Game view to capture it again) |

### What should happen

1. The screen fades in on the departure hall. **Gate 7 - Departures** appears, with a controls
   hint in the top left.
2. You're standing in the middle of the hall facing a long glass wall. Through it: your plane
   parked side-on with a red beacon flashing, the jet bridge on the right, and the runway beyond.
3. Walk around. The benches, walls, pillars, glass and people are solid. The departures board is
   on the wall behind you where you started.
4. Walk to the **GATE 7** door (right-hand end of the window, by the queue posts) - or try the
   check-in kiosk or the coffee stall against the back wall first, both good for a one-line reply.
   **Press E to board the plane** appears.
5. Press **E**. The screen fades to black and **scene 2** loads.
6. You're just inside the plane's door, looking at the galley and the open **FLIGHT DECK** door.
   Turn round to see the cabin: 20 rows of 3+3 seats, passengers, and the wings through the windows.
7. Walk through the cockpit door and stand between the two pilot seats.
   **Press E to take off** appears.
8. Press **E**. The screen fades to black and **scene 3** loads, in the same cockpit with the door
   now shut. Walking is off, but you can still look around with the mouse.
9. **"You have the controls"** appears immediately, and the whole take-off and climb is yours from
   the first frame: **W/S** for throttle, **B** to brake, the **up/down arrows** to climb or level
   off, **A/D** to bank and turn, **G** for the gear, **V** to step outside and watch the climb
   from behind the plane. Climb it yourself up to cruise altitude, and **Cruising at Flight Level
   350** appears along with **Press E to begin descent**.
10. Press **E**. **Scene 4** loads at cruise, and the same controls fly the descent: bring it down
    and slow it off yourself, lowering the gear with **G**, until you're back near the ground at
    low speed, ending **Parked on stand**.
11. **Press E to head back to the cabin.** The screen fades to black and **scene 2** loads again -
    you're back where you started, ready to walk to the cockpit and fly it again.

The Console logs every step, which is the quickest way to confirm it is working:

| Tag | Logged when |
|---|---|
| `[PLAYER]` | You spawn (with position and facing) |
| `[SCENE]` | A scene starts, a scene is loading, or a scene isn't built yet |
| `[INTERACT]` | You enter or leave a zone, or press E in one |
| `[HUD]` | An on-screen message is shown |
| `[FLIGHT]` | A flight sequence (scene 3 or 4) starts or finishes |

---

## If something looks wrong

**Unity opens on an empty "Untitled" scene.**
Use **Tools → Flight Sim → Open Scene 1 (Terminal)**.

**You start inside the plane.**
You have scene 2 open on its own. That's fine for editing it, but open scene 1 to play from the start.

**The mouse doesn't turn the view.**
Click inside the Game view. After you press Esc, the game waits for a click before it takes the
mouse back.

**Pressing E at the gate does nothing, or the Console says `'02_Cabin' is not in the build yet`.**
Run **Tools → Flight Sim → Add Scenes To Build Settings**. One scene can only load another if both
are listed there.

**You moved something in the editor and it moved back.**
The scenes are generated (see below). Change the number in `FlightLayout.cs` and rebuild instead.

**Everything is pink.**
A shader failed to load, usually because the project was opened in a different Unity version. Use
6000.0.83f1 and run **Build Scenes** again.

---

## Editor menu

Everything lives under **Tools → Flight Sim**:

| Item | Does |
|---|---|
| **Build Scenes** | Rebuilds all four scenes from the scripts, and lists them in Build Settings |
| **Open Scene 1 (Terminal)** | The one you press Play on |
| **Open Scene 2 (Cabin)** | The plane on its own, for editing |
| **Open Scene 3 (Takeoff)** | The cockpit in flight, for editing |
| **Open Scene 4 (Landing)** | The cockpit descending, for editing |
| **Add Scenes To Build Settings** | Registers all four scenes so each can load the next |
| **Snapshot Scenes** | Saves 12 pictures across all four scenes to `Snapshots/` |
| **Playtest** | Plays the whole game by itself, start to finish, and reports PASSED or FAILED |
| **Build Windows Player** | Writes `Build/FlightSim/FlightSim.exe` |

---

## How the scenes are made

All four `.unity` files are **generated by C# scripts**, not placed by hand.
`Assets/Scripts/Editor/TerminalBuilder.cs`, `CabinBuilder.cs`, `TakeoffBuilder.cs` and
`LandingBuilder.cs` create every floor, wall, seat, light and person from code, and
**Tools → Flight Sim → Build Scenes** runs all four.

Every size and position lives in **`Assets/Scripts/FlightLayout.cs`**. To move the plane, add seat
rows or widen the aisle, **change the number there and run Build Scenes**. Dragging objects in the
editor works until the next rebuild, which puts them back.

- **`HOW_IT_WORKS.md`**: a plain-English walkthrough of every script, written for explaining
  the project, with likely questions and answers.
- **`SCENES_README.md`**: the layout numbers and why each design decision was made.

### Checking a change

1. **Build Scenes**
2. **Snapshot Scenes**, then look at the pictures in `Snapshots/`
3. **Playtest**: the Console must end with `[Playtest] PASSED`

---

## Going back

```bash
git tag -n1                     # list the restore points
git reset --hard working-v1     # back to a known good state
```

- **`working-v1`**: scenes 1 and 2 complete, playtest passing.

---

## Honest status

- **There is no sound.** The user chose a silent build for now.
- **The manual leg is throttle and climb rate, not a flight model.** Pressing W/S and the arrow
  keys moves the plane the same way the automatic parts do - by changing how fast and how high
  `FlightSequence`'s "World" object is drawn relative to a cockpit that never moves, not by
  simulating lift, drag or stalling. There's no way to crash or stall; you can only fly slower,
  faster, higher or lower within generous limits. See `HOW_IT_WORKS.md` for why the world moves
  instead of the plane, and why that's a deliberate choice rather than an unfinished shortcut.
- **The exterior plane in third person is a second, simplified copy of the one parked at the
  terminal** (`SharedParts.ExteriorAirliner`), built fresh for scenes 3 and 4 so the
  already-approved terminal scene doesn't have to change. It has no interior - you can't walk
  around inside it - it's there to be looked at from behind while `FlightSequence` flies.
- **Everything is made from basic shapes** (cubes, cylinders, spheres, capsules) in one low-poly
  style. There are no imported models, so nothing needs downloading, but nothing is photo-realistic either.
- **The passengers don't walk.** They sit or stand, and turn their heads now and then.
- **The plane in scene 2 is lined up at the start of the runway** (so the windscreen looks down
  it) while also being connected to the jet bridge. A real plane is towed away from the gate first. It's a
  deliberate shortcut, so the cockpit view shows the runway you're about to take off from.
- Seated passengers have no colliders. You can't reach them anyway, because the seat blocks keep you in the aisle.
- Verified in Unity 6000.0.83f1 on Windows only.
