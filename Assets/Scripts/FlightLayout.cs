using UnityEngine;

namespace FlightSim
{
    /// <summary>
    /// Every number that decides how big something is and where it goes.
    ///
    /// The two scenes are not hand-made. The editor scripts in Scripts/Editor build them, and
    /// they read every size and position from this file. To move something, change the number
    /// here and run Tools > Flight Sim > Build Scenes again. Dragging an object around in the
    /// editor only lasts until the next rebuild, which puts it back.
    ///
    /// Units are metres. The floor you walk on is always y = 0.
    /// </summary>
    public static class FlightLayout
    {
        // ------------------------------------------------------------------------- scenes

        public const string SceneFolder = "Assets/Scenes";
        public const string TerminalScene = "01_Terminal";
        public const string CabinScene = "02_Cabin";

        /// <summary>Scene 3: take-off, climb and cruise, flown automatically from the cockpit.</summary>
        public const string TakeoffScene = "03_Takeoff";

        /// <summary>Scene 4: descent, landing and taxi to the gate - the last scene.</summary>
        public const string LandingScene = "04_Landing";

        // ------------------------------------------------------------------------- player

        public const float PlayerHeight = 1.8f;
        public const float PlayerRadius = 0.25f;   // narrow enough to fit down the cabin aisle
        public const float EyeHeight = 1.65f;

        // ----------------------------------------------------------------- scene 1: terminal

        /// <summary>
        /// The departure hall. +Z points out of the big window towards the plane and the runway.
        /// </summary>
        public static class Terminal
        {
            // The hall is a box: x from -20 to +20, z from the back wall to the window.
            public const float HalfWidth = 20f;
            public const float BackWallZ = -7f;      // the departures board hangs here
            public const float WindowZ = 7f;         // the glass wall
            public const float CeilingY = 6f;
            public const float WindowSillY = 0.4f;
            public const float WindowHeadY = 5.6f;

            /// <summary>The apron sits 4 m below the hall, so you look down onto the plane.</summary>
            public const float GroundY = -4f;

            // Where you start: in the middle of the hall, facing the window.
            public static readonly Vector3 PlayerSpawn = new Vector3(0f, 0f, -5f);
            public const float PlayerSpawnYaw = 0f;

            // Seating: four benches of eight seats, in two rows, all facing the window.
            // The gap between x = -4.3 and x = +4.3 is left clear as the walkway.
            public static readonly float[] BenchCentresX = { -12f, -6.5f, 6.5f, 12f };
            public static readonly float[] BenchRowsZ = { -3.5f, -0.5f };
            public const int SeatsPerBench = 8;
            public const float SeatWidth = 0.55f;

            // The gate: a door in the glass wall leading onto the jet bridge.
            public const float GateX = 14f;
            public const float GateDoorWidth = 2f;
            public const float GateDoorHeight = 2.6f;
            public static readonly Vector3 GateDeskCentre = new Vector3(17f, 0f, 4.5f);

            /// <summary>Stand inside this box and "Press E to board" appears.</summary>
            public static readonly Vector3 BoardingZoneCentre = new Vector3(14f, 1.2f, 5.2f);
            public static readonly Vector3 BoardingZoneSize = new Vector3(3f, 2.4f, 2.6f);

            // The plane parked outside, side-on to the window, nose pointing east (+X).
            public static readonly Vector3 PlaneCentre = new Vector3(0f, -0.2f, 30f);
            public const float FuselageLength = 36f;
            public const float FuselageRadius = 2f;
            public const float PlaneDoorX = 14f;      // lines up with the gate, so the jet bridge is straight

            // The runway, beyond the plane, running east-west.
            public const float RunwayCentreZ = 85f;
            public const float RunwayWidth = 45f;
            public const float RunwayLength = 1200f;

            /// <summary>The automated playtest walks this path: up the walkway, along the window, to the gate.</summary>
            public static readonly Vector3[] PlaytestRoute =
            {
                new Vector3(0f, 0f, 3.5f),
                new Vector3(14f, 0f, 3.5f),
                new Vector3(14f, 0f, 5.2f)
            };
        }

        // -------------------------------------------------------------------- scene 2: cabin

        /// <summary>
        /// Inside the plane. +X points to the nose (the cockpit), so the aisle runs along X.
        /// Negative Z is the left-hand side, where the boarding door and the terminal are.
        /// </summary>
        public static class Cabin
        {
            public const float HalfWidth = 1.95f;     // wall to wall is 3.9 m, like an A320
            public const float CeilingY = 2.25f;
            public const float RearWallX = -12.6f;
            public const float BulkheadX = 6.8f;      // the wall between the cabin and the cockpit
            public const float NoseX = 10.4f;         // the windscreen
            public const float CockpitHalfWidth = 1.6f;
            public const float CockpitDoorHalfWidth = 0.45f;
            public const float CockpitCeilingY = 2.1f;

            /// <summary>The ground outside, 3.6 m below the cabin floor.</summary>
            public const float GroundY = -3.6f;

            // Seats: 20 rows, three each side of the aisle ("3+3"), 0.8 m apart.
            public const int Rows = 20;
            public const float FirstRowX = 3.2f;
            public const float RowPitch = 0.8f;
            public static readonly float[] SeatZ = { -1.55f, -1.05f, -0.55f, 0.55f, 1.05f, 1.55f };
            public const float SeatWidth = 0.48f;

            /// <summary>Half the aisle width. The seat blocks start here, which is what keeps you in the aisle.</summary>
            public const float AisleHalfWidth = 0.31f;

            // The window strip in each side wall.
            public const float WindowBottomY = 0.95f;
            public const float WindowTopY = 1.4f;
            public const float WindowWidth = 0.35f;

            // The front of the cabin: the boarding door on the left, the galley on the right.
            public const float BoardingDoorX = 5f;

            // Where you start: just inside the boarding door, looking towards the cockpit door.
            public static readonly Vector3 PlayerSpawn = new Vector3(4.6f, 0f, -0.9f);
            public const float PlayerSpawnYaw = 68f;

            // The cockpit.
            public const float PilotSeatX = 8.2f;
            public const float PilotSeatZ = 0.7f;
            public const float PanelX = 9.6f;
            public static readonly Vector3 ThrottleCentre = new Vector3(8.9f, 0f, 0f);

            /// <summary>Stand inside this box (between the two pilot seats) and "Press E to take off" appears.</summary>
            public static readonly Vector3 TakeoffZoneCentre = new Vector3(8.2f, 1f, 0f);
            public static readonly Vector3 TakeoffZoneSize = new Vector3(1.8f, 2f, 1.0f);

            /// <summary>The automated playtest walks this path: down the aisle, back, then into the cockpit.</summary>
            public static readonly Vector3[] PlaytestRoute =
            {
                new Vector3(5f, 0f, 0f),
                new Vector3(-8f, 0f, 0f),
                new Vector3(5f, 0f, 0f),
                new Vector3(8.1f, 0f, 0f)
            };
        }

        // ------------------------------------------------------------ scenes 3 & 4: in the air

        /// <summary>
        /// Scenes 3 and 4 both rebuild the same cockpit shell (see CockpitKit) standing on its
        /// own, with the bulkhead sealed at x = 0 rather than opening onto a cabin - the door is
        /// shut for departure. The windscreen is at x = NoseX. These numbers are the same
        /// distances scene 2's cockpit uses, just measured from the bulkhead instead of from the
        /// terminal, so it is recognisably the same flight deck in every scene.
        /// </summary>
        public static class Flight
        {
            public const float CockpitHalfWidth = 1.6f;
            public const float CockpitCeilingY = 2.1f;
            public const float CockpitDoorHalfWidth = 0.45f;
            public const float NoseX = 3.6f;
            public const float SideWindowFromX = 2.2f;

            public const float PilotSeatX = 1.4f;
            public const float PilotSeatZ = 0.7f;
            public const float PanelX = 2.8f;
            public static readonly Vector3 ThrottleCentre = new Vector3(2.1f, 0f, 0f);

            /// <summary>Where you start in both scenes: standing between the pilot seats, facing the nose.</summary>
            public static readonly Vector3 PlayerSpawn = new Vector3(PilotSeatX, 0f, 0f);
            public const float PlayerSpawnYaw = 0f;

            /// <summary>
            /// You're already standing in this box at spawn. FlightSequence switches its
            /// Interactable on once the flight's automatic part finishes, so pressing E does
            /// nothing until then.
            /// </summary>
            public static readonly Vector3 ZoneCentre = new Vector3(PilotSeatX, 1f, 0f);
            public static readonly Vector3 ZoneSize = new Vector3(1.8f, 2f, 1.0f);

            // The runway outside the cockpit windows, in both scenes - the same width and length
            // as Terminal's, so take-off and landing are recognisably the same airport.
            public const float RunwayWidth = Terminal.RunwayWidth;
            public const float RunwayLength = Terminal.RunwayLength;

            // ----------------------------------------------------- manual flying feel

            /// <summary>Units/second² the plane slows by while the brake key is held - faster than just releasing the throttle.</summary>
            public const float ManualBrakeRate = 55f;

            /// <summary>
            /// Degrees of heading change per second, for every degree the plane is currently
            /// banked - a coordinated turn, the way rolling into a bank actually turns a real
            /// aircraft rather than just tilting the view.
            /// </summary>
            public const float ManualTurnRatePerDegreeOfBank = 0.55f;

            /// <summary>
            /// Below this airspeed, while airborne, the wings aren't making enough lift to fly
            /// properly - a stall. FlightSequence.Update() ramps pitch and roll authority down as
            /// speed falls towards zero below this, and gravity starts winning the fight for the
            /// nose (see StallNoseDropDegrees) and for altitude (see StallSinkRate), the same way
            /// hauling back on the stick doesn't hold a real stalled aircraft's nose up - it just
            /// stays stalled. Set below FlightSequence.minimumLiftSpeed, so climbing authority is
            /// already fading out on its own before an outright stall sets in. Never applies on
            /// the ground - see the "airborne" check in Update() - so sitting stationary on the
            /// runway before take-off isn't a stall.
            /// </summary>
            public const float StallSpeed = 35f;

            /// <summary>The nose angle, in degrees, gravity pulls towards during a full stall - see StallSpeed.</summary>
            public const float StallNoseDropDegrees = 10f;

            /// <summary>Extra units/second worldY drifts towards the ground during a full stall, on top of whatever pitch alone would do - see StallSpeed.</summary>
            public const float StallSinkRate = 70f;

            /// <summary>
            /// Units/second speed changes at full pitch deflection, purely from gravity acting
            /// along the flight path - climbing (positive pitch) costs this much speed, diving
            /// (negative pitch) gains it. This is what ties altitude and airspeed together into one
            /// energy budget, the way a real aircraft can't climb for free: pull up too hard for
            /// too long without the throttle to back it up and you'll bleed off into a stall.
            /// </summary>
            public const float PitchSpeedCouplingRate = 16f;

            /// <summary>Units/second speed bleeds off at full bank, from the extra drag a banked turn costs a real aircraft (induced drag) - so a hard turn costs you energy, not just a tighter circle.</summary>
            public const float TurnDragRate = 9f;

            /// <summary>
            /// Passive drag coefficient - every frame, speed loses coefficient * speed² on top of
            /// whatever throttle/braking/pitch/bank are doing, so idling (or just not touching the
            /// throttle) actually bleeds speed off over time instead of holding forever, and it
            /// bleeds off faster the faster you're going, the same quadratic relationship real
            /// aerodynamic drag has. Tuned so it roughly balances full throttle
            /// (manualThrottleRate) right around manualMaxSpeed, so top speed under full power
            /// settles there naturally instead of only ever being hit by the hard clamp.
            /// </summary>
            public const float PassiveDragCoefficient = 0.0005f;

            /// <summary>
            /// The speed roll (bank) authority is fullest at - a simplified stand-in for a real
            /// aircraft's G-force limiter and the "corner speed" it creates. Below this, banking is
            /// already limited by StallSpeed at the low end; above it, roll authority scales back
            /// down roughly in proportion to the extra speed, the same way a G-limiter reduces how
            /// far a real aircraft will actually roll into a turn as speed climbs, to stop a full
            /// control input pulling more Gs than the airframe (or the pilot) can take. The result
            /// is the same real shape: turn rate builds as speed climbs towards this, then falls
            /// off again past it, rather than a hard turn always being available at any speed.
            /// </summary>
            public const float CornerSpeed = 140f;

            // -------------------------------------------------------- ground contact / landing

            /// <summary>
            /// How close worldY has to come back to 0 (true ground level) to count as the
            /// aircraft actually touching down, for FlightSequence's ground-contact check - see
            /// HandleGroundContact(). A little short of 0 rather than exactly 0, since a single
            /// fast-moving frame could step slightly past 0 before the clamp catches it. This is
            /// the sim's stand-in for a ground/runway contact threshold - there's no physics
            /// collider here to trigger off instead.
            /// </summary>
            public const float GroundContactWorldY = -3f;

            /// <summary>Beyond this many degrees of pitch, up or down, a touchdown counts as not level - see FlightSequence.ReachedFinish() and HandleGroundContact() (which doubles this for its own, more forgiving, crash-level threshold).</summary>
            public const float SafeLandingPitchDegrees = 8f;

            /// <summary>Beyond this many degrees of bank, a touchdown counts as not level - see FlightSequence.ReachedFinish() and HandleGroundContact() (which doubles this for its own, more forgiving, crash-level threshold).</summary>
            public const float SafeLandingRollDegrees = 12f;

            // ------------------------------------------------ automated-testing autopilot

            /// <summary>
            /// The worldY the auto-fly landing stand-in (see FlightSequence.autoFlyForTesting)
            /// switches from diving to flaring - levelling the nose and slowing down - at. Well
            /// short of finishWorldY, so there's plenty of room for pitch to actually reach level
            /// and speed to actually reach AutoFlyTouchdownSpeed before the ground-contact/finish
            /// checks run.
            /// </summary>
            public const float AutoFlyFlareWorldY = -300f;

            /// <summary>
            /// The speed the auto-fly landing stand-in slows to during the flare, then holds -
            /// comfortably under finishMaxSpeed, but well clear of 0, so it never drags pitch into
            /// a full stall attitude right as it's trying to land cleanly (see StallSpeed).
            /// </summary>
            public const float AutoFlyTouchdownSpeed = 15f;

            /// <summary>
            /// -worldY is multiplied by this to get the number the altimeter shows. worldY is a
            /// compressed visual value, not literal metres, so this scale is chosen to land
            /// roughly on the numbers the builders' finishWorldY/milestones already call out
            /// ("Climbing through 10,000 ft", "Cruising at Flight Level 350") rather than derived
            /// from any real unit conversion.
            /// </summary>
            public const float AltitudeDisplayScale = 10f;

            // ------------------------------------------------- third-person chase camera

            /// <summary>
            /// The chase camera's position, as a direction from the exterior plane's own centre,
            /// expressed in the plane's local axes (+X is the nose - see SharedParts.ExteriorAirliner)
            /// so the shot stays behind-above-and-to-one-side of the plane however it's banked.
            /// Not normalised; only the direction matters.
            /// </summary>
            public static readonly Vector3 ThirdPersonViewDir = new Vector3(-1f, 0.42f, 0.62f);

            /// <summary>
            /// How far back the chase camera sits, as a multiple of the exterior plane's bounding
            /// radius - big enough that the whole aircraft, nose to tail and wingtip to wingtip,
            /// stays inside the camera's field of view.
            /// </summary>
            public const float ThirdPersonFramingFactor = 2.4f;

            // ------------------------------------------------------- world-loop barrier

            /// <summary>
            /// How far scrollX/scrollZ (see FlightSequence) can travel from the origin, on either
            /// axis, before the world snaps back by twice this distance and the same static
            /// scenery repeats - the "barrier" that stops you ever flying out past the edge of the
            /// built terrain instead of running out into empty space. The snap itself is a
            /// deliberate hard cut rather than an attempt at seamless tiling, but it should never
            /// be visible as one: see WorldSize below for why, and keep the two in step if either
            /// changes.
            /// </summary>
            public const float WorldLoopDistance = 1300f;

            /// <summary>
            /// The side length of the square "Grass" ground box each of the take-off and landing
            /// worlds is built on (and the spread SharedParts.DistantScenery scatters hills and
            /// towns across, in Takeoff/LandingBuilder). Made deliberately much bigger than twice
            /// WorldLoopDistance: half of WorldSize is how far the ground's own edge sits from the
            /// origin, and WorldLoopDistance is the furthest the camera's effective position on
            /// that ground ever gets (see WrapWorldLoop) - so the gap between them,
            /// WorldSize / 2 - WorldLoopDistance, is the closest the edge ever comes. That gap is
            /// kept comfortably past groundFogEnd (see the builders' fog settings, up to 1400) so
            /// the ground's edge is always hidden in fog before the world ever wraps. Without that
            /// margin the edge of the flat ground box becomes visible just before the snap - a
            /// floating slab with a visible boundary, i.e. exactly the "block world with an end"
            /// look this exists to prevent - rather than the wrap reading as an endless world.
            /// </summary>
            public const float WorldSize = 5600f;

            /// <summary>
            /// How far below world's local y = 0 the actual ground (grass, runway, apron, control
            /// tower, distant scenery) is built, in both Takeoff/LandingBuilder. y = 0 lines up
            /// with the cockpit floor - see PlayerSpawn - but SharedParts.ExteriorAirliner's
            /// landing gear hangs its wheels about 3.85 units below the exterior model's own pivot
            /// (the fuselage centreline, also at y = 0, since the model never moves). Building the
            /// ground flush with y = 0 - as it used to be, offset by only a few centimetres - put
            /// the wheels underground the moment worldY came anywhere near the maximum of its
            /// clamp (see FlightSequence.Update()): on the take-off runway, on a landing rollout,
            /// or just standing still in third person. This constant is the fix: everything at
            /// "ground level" is built this far below y = 0 instead, matching where the wheels
            /// actually are, the same way Terminal.GroundY/Cabin.GroundY already sit a comparable
            /// distance below their own floors.
            /// </summary>
            public const float GroundClearance = 3.9f;
        }
    }
}
