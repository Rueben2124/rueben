using System.Collections;
using UnityEngine;
using UnityEngine.SceneManagement;
using F = FlightSim.FlightLayout.Flight;

namespace FlightSim
{
    /// <summary>
    /// A flavour line shown once, the instant the world climbs (or descends) past a given
    /// altitude - a reactive replacement for the old fixed-time keyframe messages. Order in the
    /// array doesn't matter; each one fires independently the moment its own worldY is crossed,
    /// so however fast or slow the player climbs or descends, the messages land at the right
    /// altitude rather than the right second.
    /// </summary>
    [System.Serializable]
    public struct FlightMilestone
    {
        [Tooltip("Fires when worldY reaches this (climbing: worldY <= this; descending: worldY >= this).")]
        public float worldY;
        public string message;
    }

    /// <summary>
    /// Runs scenes 3 and 4: take-off and climb to cruise, or descent and landing. Fully manual
    /// from the moment the scene starts - there is no scripted ground roll, rotation, approach or
    /// touchdown any more. W/S throttle, B brakes, the up/down arrows climb and descend, A/D bank
    /// (which actually turns the plane, not just tilts the view), G raises or lowers the gear,
    /// and V swaps between sitting in the cockpit and watching from outside. The leg ends, and
    /// nextZone switches on, only once the player's own flying meets the scene's finish condition
    /// (see finishWorldY/finishClimbing/finishMaxSpeed) - nothing here flies any part of it for you.
    ///
    /// The trick, unchanged from earlier versions, is that the player and the cockpit never move
    /// at all. Instead this script moves and re-colours "world" - the object holding everything
    /// outside the cockpit windows: the ground, the runway, the clouds - and that reads exactly
    /// like the plane moving, from a camera that never does.
    ///
    /// Banking accumulates a heading, and the world scrolls sideways as well as along X. In first
    /// person, world also gets an extra Y-rotation (-heading) on top of its pitch, bank and
    /// turbulence roll, so from the fixed cockpit it looks exactly like the ground swinging round
    /// and tilting beneath a turning, climbing aircraft. In third person that illusion isn't
    /// wanted - an outside observer sees a level world with only the AIRCRAFT rotating over it -
    /// so world's rotation drops to identity and exteriorPlane (see SharedParts.ExteriorAirliner)
    /// carries the plane's true pitch/heading/roll instead, purely cosmetic since it never
    /// actually moves either. Skipping this split was the bug that made the ground and the plane
    /// look like they were spinning together in third person, rather than just the plane turning.
    ///
    /// Climbing and descending work the same "nose first, then altitude" way real flying reads.
    /// The up/down arrows don't move worldY directly; they move pitch (the nose angle), eased in
    /// over time like the bank angle is, and worldY only starts changing as pitch swings away from
    /// level - so pulling up visibly raises the nose for a moment before the plane actually starts
    /// to climb, rather than altitude jumping in a straight line the instant a key is pressed.
    ///
    /// Altitude and airspeed are tied together in one energy budget, not two independent knobs:
    /// climbing costs speed and diving gains it (FlightLayout.Flight.PitchSpeedCouplingRate), and
    /// banking bleeds a little speed of its own too (TurnDragRate), on top of a passive drag that
    /// scales with speed squared (PassiveDragCoefficient) - the same quadratic relationship real
    /// aerodynamic drag has, so full throttle settles at a real top speed rather than only ever
    /// being stopped by the hard clamp, and coasting bleeds speed off on its own. Roll authority
    /// also fades above FlightLayout.Flight.CornerSpeed, a simplified G-force limiter - the same
    /// real trade-off that gives an aircraft a fastest-turning "corner speed" rather than turns
    /// just getting sharper the faster you fly.
    ///
    /// Pitch itself, not just the climb it produces, needs airspeed: pulling up is scaled by
    /// pitchAuthority, which ramps from near nothing at a standstill to full by
    /// minimumLiftSpeed, the same way a real elevator only really "bites" once there's enough
    /// airflow over it. Without this, the nose could rise to full deflection while still
    /// sitting slow on the runway, and the climb would suddenly "catch up" the instant speed
    /// crossed the old climb-rate threshold - reading as the plane snapping into the air rather
    /// than gradually rotating into a climb. Gating the pitch angle itself, not just the climb
    /// rate it produces, is what fixes that: build enough speed first, then pulling up actually
    /// rotates the nose, and the climb follows naturally from there. Diving isn't gated the same
    /// way - pushing the nose down works at any speed, the same way gravity doesn't need
    /// airspeed to pull it over. If speed falls further, below StallSpeed while airborne, the
    /// aircraft properly stalls: pitch and roll authority fade, gravity pulls the nose down
    /// regardless of what the player is asking for, and the aircraft sinks on its own (see the
    /// stallFactor block in Update(), and the HUD's STALL warning in UpdateTelemetry). None of
    /// this applies on the ground - see the "airborne" check - so taxiing and the take-off roll
    /// feel exactly as before.
    ///
    /// Reaching the ground is no longer either a perfect landing or a crash with nothing in
    /// between. finishWorldY/finishMaxSpeed/finishRequiresGearDown (and, for a landing, being
    /// reasonably level - see SafeLandingPitchDegrees/SafeLandingRollDegrees) still decide when
    /// the leg is genuinely finished (Finish()), but any ground contact before that point runs
    /// through HandleGroundContact() rather than crashing on the spot: a gentle touchdown (slow
    /// enough, soft enough sink rate, level, gear down - see safeLandingSpeed/
    /// maxSafeVerticalSpeed) or even a harder one (see hardLandingSpeed/crashVerticalSpeed) just
    /// keeps the aircraft rolling and slowing down (landingFriction) until ReachedFinish() picks
    /// it up on a later frame, or the player climbs back away. Only a genuinely dangerous impact -
    /// too steep a sink rate, too fast, badly off level, or gear up when required - crashes
    /// outright (Crash()), showing a message and reloading the current scene through SceneFader,
    /// the same way every other scene change works, rather than leaving the aircraft sitting
    /// there, sunk into the ground, still nominally "flying." See the ground-contact check at the
    /// end of Update() and HandleGroundContact() itself.
    ///
    /// scrollX/scrollZ - how far the world has scrolled on each axis - are wrapped once they pass
    /// FlightLayout.Flight.WorldLoopDistance from the origin, snapping back by twice that distance
    /// so the same static scenery repeats. That's the "barrier": however long the player keeps
    /// flying in one direction, they can never scroll past the edge of the built terrain into
    /// empty space, they just loop back through it again. The ground itself (FlightLayout.Flight.
    /// WorldSize) is built much bigger than the wrap distance specifically so its edge always
    /// stays past the fog before the snap happens - see WorldSize's doc comment - so what the
    /// player actually experiences is an endless-looking world, not a visible edge or a jump cut.
    ///
    /// Fog is driven purely by altitude (worldY), blending between a ground haze and a clear
    /// cruise colour over fogTransitionWorldY - so it reads correctly whether the player climbs
    /// fast or slow, or never levels off at all, rather than being tied to a fixed timeline.
    ///
    /// Mouse look stays on throughout (PlayerController.canLook) so you can look around the
    /// cockpit and out of the windows in first person, but walking is switched off (inputEnabled),
    /// since you're strapped in. In third person the camera stops following the mouse altogether -
    /// see LateUpdate - and instead chases a point worked out from the exterior model's own
    /// bounding box (behind, above and slightly to one side of it - see
    /// FlightLayout.Flight.ThirdPersonViewDir), lightly smoothed (cameraPositionSmoothTime/
    /// cameraRotationSmoothSpeed, both kept small by default) rather than snapping straight to it
    /// every frame - just enough to file off single-frame pops, not enough to visibly trail behind,
    /// so the camera still reads as rigidly attached to the plane rather than floating after it.
    /// Because that target point is derived from exteriorPlane's own current rotation every frame (not from any
    /// separate camera input), the camera never turns on its own - A/D bank and turn the aircraft
    /// (see the coordinated-turn block in Update()), and the camera only ever follows where the
    /// tail ends up. Both walking and mouse-driven first-person look come back once the finish
    /// condition is reached, along with nextZone, which is switched off until then so you can't
    /// skip the flight by pressing E early.
    /// </summary>
    public class FlightSequence : MonoBehaviour
    {
        [Header("World")]
        [Tooltip("Everything outside the cockpit. Moved and re-coloured every frame; the cockpit itself never moves.")]
        public Transform world;
        [Tooltip("Switched on once the finish condition is reached.")]
        public Interactable nextZone;
        [Tooltip("How many degrees the world gently rocks by, so the air doesn't feel dead still.")]
        public float turbulenceDegrees = 0.5f;

        [Header("Starting numbers")]
        public float startSpeed;
        public float startWorldY;
        [Tooltip("Whether the gear starts down (on the runway, taking off) or up (already at altitude, descending).")]
        public bool startGearDown = true;
        [Tooltip("Shown once, the instant the scene starts.")]
        public string startMessage;

        [Header("Manual flying feel")]
        [Tooltip("The floor speed can never drop below. 0 means the plane sits dead still on the ground until you throttle up yourself - nothing moves on its own.")]
        public float manualMinSpeed = 0f;
        public float manualMaxSpeed = 220f;
        [Tooltip("Units per second worldY changes once the nose is fully pitched up or down - see pitch in Update(). The climb ramps up to this as pitch does, it isn't hit instantly.")]
        public float manualClimbRate = 220f;
        [Tooltip("Units per second groundSpeed gains at full forward throttle input (W). Speed eases towards its target at this rate rather than jumping straight to it - see Update().")]
        public float manualThrottleRate = 25f;
        [Tooltip("Units per second groundSpeed loses at full reverse throttle input (S) - kept separate from manualThrottleRate so easing off the power can feel gentler, or sharper, than powering up. The brake key (B) is still faster than either - see FlightLayout.Flight.ManualBrakeRate.")]
        public float manualDecelRate = 25f;
        [Tooltip("How far the nose eases up or down, in degrees, at full up/down arrow input (\"Pitch Response\"). The climb rate ramps up to manualClimbRate as pitch approaches this, rather than worldY moving the instant a key is pressed.")]
        public float maxPitchDegrees = 15f;
        [Tooltip("How quickly pitch eases towards its target, per second (\"Pitch Rotation Speed\"). Lower is more gradual - at the default, the nose comes up and the climb builds in over roughly a couple of seconds rather than snapping to full deflection in a fraction of one; higher is snappier.")]
        public float pitchRotationSpeed = 1.2f;
        [Tooltip("Ground speed (\"Takeoff Speed\"/\"Minimum Lift Speed\") pitch-up authority ramps up to full by - below it, pulling up moves the nose much less, the way a real elevator barely bites until there's enough airflow over it. Only gates pitching UP; pushing the nose down still works at any speed. This is what stops the plane rotating to full nose-up while still slow, which used to make the climb \"catch up\" all at once the moment speed crossed the old threshold - see pitchAuthority in Update().")]
        public float minimumLiftSpeed = 40f;
        [Tooltip("Safety bound - the world can never be told to climb higher (more negative) than this.")]
        public float manualCeiling = -6000f;

        [Header("Landing safety")]
        [Tooltip("Ground speed at the moment of touchdown, at or below which - together with a gentle enough sink rate (maxSafeVerticalSpeed), a reasonably level attitude, and gear down if required - counts as a clean, safe touchdown. Read from the aircraft's actual tracked speed, not throttle position, so it's really how fast you're moving that matters, not how the throttle happens to be set.")]
        public float safeLandingSpeed = 60f;
        [Tooltip("Ground speed at touchdown beyond which the aircraft can no longer walk away from it - a crash (see crashVerticalSpeed too). Between safeLandingSpeed and this, touching down is a hard/rough landing: shown as a warning, not destroyed, still able to roll out and brake to a stop.")]
        public float hardLandingSpeed = 100f;
        [Tooltip("How fast the aircraft can be closing in on the ground (its vertical speed at the moment of contact) and still count as a gentle touchdown - see safeLandingSpeed. Measured in the same units/second worldY itself moves in, since there's no physics collider here to read a real impact velocity from.")]
        public float maxSafeVerticalSpeed = 50f;
        [Tooltip("Vertical closing speed at contact beyond which it's a crash outright, however slow the ground speed - a hard enough sink rate breaks the gear even on an otherwise gentle approach. Between maxSafeVerticalSpeed and this, it's a hard/rough landing rather than a crash.")]
        public float crashVerticalSpeed = 150f;
        [Tooltip("Units per second² speed bleeds off by, purely from rolling friction, once the aircraft is safely down and rolling on the runway - on top of whatever the brake key or passive air drag are already doing. This is what lets a touchdown that's still a bit too fast to finish the leg (see finishMaxSpeed) slow down and finish on its own shortly after, rather than needing the brake held the whole rollout.")]
        public float landingFriction = 20f;

        [Header("Finishing the leg")]
        [Tooltip("true: finished once worldY climbs to or past finishWorldY (take-off). false: finished once worldY descends back to or past it (landing).")]
        public bool finishClimbing = true;
        public float finishWorldY;
        [Tooltip("-1 = no speed requirement. Otherwise also required: groundSpeed at or below this (used on landing, to require slowing down).")]
        public float finishMaxSpeed = -1f;
        [Tooltip("If true, the gear must be down for the finish condition to count (used on landing - otherwise you could touch down gear-up with no consequence).")]
        public bool finishRequiresGearDown;
        [Tooltip("Shown once, the instant the finish condition is reached.")]
        public string finishMessage;

        [Header("Fog")]
        public Color groundFogColor;
        public Color cruiseFogColor;
        public float groundFogStart = 250f;
        public float groundFogEnd = 1400f;
        public float cruiseFogStart = 900f;
        public float cruiseFogEnd = 6000f;
        [Tooltip("The worldY fog finishes blending from ground to cruise at. Negative.")]
        public float fogTransitionWorldY = -900f;

        [Tooltip("Reactive flavour messages, fired by altitude rather than by a timer - see FlightMilestone.")]
        public FlightMilestone[] milestones;

        [Header("Views")]
        [Tooltip("The interior cockpit geometry, shown in first person and hidden in third.")]
        public Transform cockpitInterior;
        [Tooltip("The exterior plane model, hidden in first person and shown in third. Expects a child called 'Landing Gear'. Its bounding box is measured once in Start() and used to frame the third-person chase camera - see LateUpdate.")]
        public Transform exteriorPlane;
        [Tooltip("Roughly how long, in seconds, the third-person chase camera's position takes to catch up to where it's chasing (Vector3.SmoothDamp) - bigger numbers lag further behind and feel floatier/disconnected, 0 snaps instantly every frame. Kept small by default so the camera reads as rigidly attached to the plane, just with the single-frame pop filed off.")]
        public float cameraPositionSmoothTime = 0.04f;
        [Tooltip("How quickly the third-person chase camera's rotation catches up to the direction it should be looking (Quaternion.Slerp, framerate-independent) - bigger numbers turn to match faster and feel more rigidly attached, smaller numbers lag and feel floaty/disconnected.")]
        public float cameraRotationSmoothSpeed = 18f;

        [Header("Automated testing")]
        [Tooltip("Set only by Editor/Playtest.cs - the flight equivalent of PlayerController.WalkTo. A player never sets this. While true, throttle and climb are driven towards the finish condition on their own instead of reading Input, so the automated end-to-end test can still fly a fully manual scene without a keyboard.")]
        public bool autoFlyForTesting;

        PlayerController player;
        Transform gearGroup;
        Vector3 firstPersonCameraLocalPos;

        float speed, worldY, roll, pitch;
        float scrollX, scrollZ;
        float heading;        // degrees; accumulates while banked, so A/D actually turns the plane
        float prevWorldY;
        bool[] milestoneShown;
        bool finished;
        bool wasStalled;    // edge-triggered, just for the one-time [FLIGHT] log line - see Update()
        bool hasLeftGround; // latches true once genuinely airborne - see HandleGroundContact()
        bool landed;        // true once down and rolling after a non-crash touchdown - see HandleGroundContact()

        bool gearDown = true;
        bool thirdPerson;

        // The exterior plane's bounding box, captured once in Start() while it's still unrotated,
        // expressed as a local offset from its own transform so LateUpdate can keep the chase
        // camera framed on it correctly even after it banks (see SharedParts.ExteriorAirliner).
        Vector3 exteriorLocalCentre;
        float exteriorChaseDistance;
        bool exteriorBoundsReady;

        // SmoothDamp's own running velocity state for the chase camera's position - it needs
        // somewhere to keep track of that between frames, the same way a real spring-damper
        // would carry momentum. cameraSnapNextFrame skips the smoothing for exactly one frame,
        // the one right after switching into third person, so the camera cuts straight to the
        // chase position instead of visibly flying there from wherever first person last left it.
        Vector3 cameraVelocity;
        bool cameraSnapNextFrame;

        void Start()
        {
            player = FindFirstObjectByType<PlayerController>();
            if (player != null) player.inputEnabled = false;
            if (nextZone != null) nextZone.enabled = false;

            if (player != null && player.playerCamera != null)
                firstPersonCameraLocalPos = player.playerCamera.localPosition;

            gearDown = startGearDown;
            gearGroup = exteriorPlane != null ? exteriorPlane.Find("Landing Gear") : null;
            if (gearGroup != null) gearGroup.gameObject.SetActive(gearDown);
            if (exteriorPlane != null) exteriorPlane.gameObject.SetActive(false);
            if (cockpitInterior != null) cockpitInterior.gameObject.SetActive(true);

            ComputeExteriorBounds();

            speed = startSpeed;
            worldY = startWorldY;
            prevWorldY = startWorldY;
            milestoneShown = milestones != null ? new bool[milestones.Length] : null;

            // Landing scenes start already well up in the air, so they're airborne from frame
            // one - the ground-contact check (see HandleGroundContact()) has to be live
            // immediately, not just once the player has climbed away from a standing start the
            // way take-off does.
            hasLeftGround = startWorldY < -5f;

            if (world != null) world.localPosition = new Vector3(0f, startWorldY, 0f);
            UpdateFog();   // sets the initial fog straight from startWorldY, instead of always starting at ground haze

            Debug.Log("[FLIGHT] Sequence started - fully manual, finishing once worldY " +
                     (finishClimbing ? "reaches " : "returns to ") + finishWorldY +
                     (finishMaxSpeed >= 0f ? " at or under " + finishMaxSpeed + " kt" : ""));

            if (!string.IsNullOrEmpty(startMessage) && PromptHUD.Instance != null)
                PromptHUD.Instance.ShowMessage(startMessage, 6f);
        }

        void Update()
        {
            HandleGearToggle();
            HandleViewToggle();

            if (finished) return;

            float throttleInput, climbInput, rollInput;
            bool braking;

            if (autoFlyForTesting)
            {
                rollInput = 0f;

                if (finishClimbing)
                {
                    // Straight up under full power, exactly like a real player trying to climb
                    // out as directly as possible.
                    throttleInput = 1f;
                    climbInput = 1f;
                    braking = false;
                }
                else
                {
                    // Dive, then flare: full nose-down until close to the ground (see
                    // AutoFlyFlareWorldY), then level out and bleed off to a safe touchdown speed
                    // and hold it there - the same shape a real landing has. This isn't optional
                    // dressing any more: ReachedFinish() now also requires the aircraft to be
                    // reasonably level (see SafeLandingPitchDegrees/SafeLandingRollDegrees), and
                    // continuing to brake all the way to a dead stop would drag speed under
                    // StallSpeed and let gravity pull pitch into a several-degree stall attitude
                    // right when a clean landing needs it level - see the stallFactor block below.
                    bool flaring = worldY > F.AutoFlyFlareWorldY;
                    climbInput = flaring ? 0f : -1f;

                    bool needsToSlow = flaring && speed > F.AutoFlyTouchdownSpeed;
                    throttleInput = needsToSlow ? -1f : 0f;
                    braking = needsToSlow;
                }

                // A real player would lower the gear before landing; the auto-fly stand-in does
                // it the instant it starts, since gear is a plain instant toggle with nothing to
                // ease in - otherwise finishRequiresGearDown would leave it waiting forever.
                if (finishRequiresGearDown && !gearDown) SetGear(true);
            }
            else
            {
                throttleInput = (Input.GetKey(KeyCode.W) ? 1f : 0f) - (Input.GetKey(KeyCode.S) ? 1f : 0f);
                climbInput = (Input.GetKey(KeyCode.UpArrow) ? 1f : 0f) - (Input.GetKey(KeyCode.DownArrow) ? 1f : 0f);
                rollInput = (Input.GetKey(KeyCode.D) ? 1f : 0f) - (Input.GetKey(KeyCode.A) ? 1f : 0f);
                braking = Input.GetKey(KeyCode.B);
            }

            // manualMinSpeed is 0 by default, so nothing here moves the plane on its own - speed
            // only ever changes because throttleInput or braking said so (or, below, because of
            // what pitch and bank are doing), rather than snapping back to some default. Power
            // and off-power use separate rates (manualThrottleRate/manualDecelRate) so easing off
            // can feel different from powering up, but both are still rates, not an instant jump
            // to a target speed - Mathf.Clamp only ever bounds the result, it doesn't teleport it.
            float throttleRate = throttleInput >= 0f ? manualThrottleRate : manualDecelRate;
            speed = Mathf.Clamp(speed + throttleInput * throttleRate * Time.deltaTime, manualMinSpeed, manualMaxSpeed);
            if (braking) speed = Mathf.Clamp(speed - F.ManualBrakeRate * Time.deltaTime, manualMinSpeed, manualMaxSpeed);

            // Passive drag - quadratic with speed, the same relationship real aerodynamic drag
            // has, so idling (or just not touching the throttle) bleeds speed off on its own over
            // time, faster the faster you're going. This is what gives full throttle a real top
            // speed - thrust and drag balancing out - instead of speed only ever being capped by
            // the hard clamp below.
            speed = Mathf.Clamp(speed - F.PassiveDragCoefficient * speed * speed * Time.deltaTime, manualMinSpeed, manualMaxSpeed);

            // How stalled the aircraft is right now: 0 at or above StallSpeed, ramping to 1 as
            // speed falls towards zero. Gated to airborne flight only (worldY meaningfully below
            // 0) - a stationary aircraft on the runway before take-off isn't stalled, it's parked,
            // however slow "speed" reads.
            bool airborne = worldY < -0.5f;
            float stallFactor = airborne ? Mathf.Clamp01(1f - speed / F.StallSpeed) : 0f;

            // A simplified G-force limiter: full roll authority up to CornerSpeed, then scaled
            // back down roughly in proportion to how far past it speed has climbed - the same
            // real trade-off that gives an aircraft a "corner speed", the fastest it can actually
            // turn, rather than turns just getting sharper the faster you go.
            float gLimitFactor = speed > F.CornerSpeed ? F.CornerSpeed / speed : 1f;

            // Roll authority fades as the stall deepens - up to 60% of it gone at a full stall,
            // banking sloppy and unreliable rather than crisp - and fades again past CornerSpeed
            // from the G-limiter above.
            roll = Mathf.Lerp(roll, rollInput * 18f * (1f - stallFactor * 0.6f) * gLimitFactor, Time.deltaTime * 3f);

            // Pitch (the nose angle) normally eases towards the input the same way roll does. A
            // stall overrides that: the target blends towards a fixed nose-down attitude as
            // stallFactor climbs, gravity winning the fight for the nose the less airspeed there
            // is to fly with - so holding the stick back through a stall doesn't hold the nose up,
            // it just stays stalled for longer, exactly like the real thing.
            //
            // Pulling the nose up also needs airspeed, the way a real aircraft needs enough speed
            // before the elevator actually bites - below minimumLiftSpeed, pitchAuthority scales
            // the nose-up target down towards nothing, so pulling up while stationary on the
            // runway just doesn't move the nose, rather than snapping it to full deflection
            // immediately and then having the climb rate "catch up" abruptly once speed crosses a
            // threshold. Pushing the nose down isn't gated the same way - gravity doesn't need
            // airspeed to work, and gating it too would fight landing's own descent (see
            // autoFlyForTesting above, which relies on being able to keep descending while it
            // slows down for finishMaxSpeed).
            //
            // Altitude, below, only ever follows how far the nose has actually come up or down,
            // not the raw key press - so pulling up visibly raises the nose for a moment before
            // the climb rate builds, instead of worldY moving in an instant straight line the
            // instant a key is touched.
            float pitchAuthority = climbInput > 0f ? Mathf.Clamp01(speed / Mathf.Max(minimumLiftSpeed, 0.01f)) : 1f;
            float pitchTarget = Mathf.Lerp(climbInput * pitchAuthority * maxPitchDegrees, -F.StallNoseDropDegrees, stallFactor);
            pitch = Mathf.Lerp(pitch, pitchTarget, Time.deltaTime * pitchRotationSpeed);
            float pitchFraction = pitch / maxPitchDegrees;

            // The energy trade-off that ties altitude and airspeed together: climbing (positive
            // pitch) costs speed, diving (negative pitch) gains it, purely from gravity acting
            // along the flight path - a real aircraft can't climb for free. Banking bleeds a
            // little speed of its own too (induced drag), so a hard turn costs energy, not just a
            // tighter circle. Together with the stall above, this is what gives the plane real
            // momentum instead of speed just being whatever the throttle says this instant: pull
            // up too hard for too long without the throttle to back it up, and airspeed - and
            // eventually control - bleeds away.
            speed -= pitchFraction * F.PitchSpeedCouplingRate * Time.deltaTime;
            speed -= Mathf.Abs(roll) / 18f * F.TurnDragRate * Time.deltaTime;
            speed = Mathf.Clamp(speed, manualMinSpeed, manualMaxSpeed);

            // Climb rate just follows however far the nose has actually come up (pitchFraction) -
            // pitchAuthority above already keeps the nose from coming up at all below
            // minimumLiftSpeed, so there's no separate speed gate needed here any more.
            float climbRate = pitchFraction * manualClimbRate;

            // A stall sinks the aircraft on its own, on top of whatever the nose is doing - gravity,
            // not the player, deciding the flight path once there's not enough airspeed to fly.
            float stallSink = stallFactor * F.StallSinkRate;
            worldY = Mathf.Clamp(worldY - climbRate * Time.deltaTime + stallSink * Time.deltaTime, manualCeiling, 0f);

            if (stallFactor > 0.05f != wasStalled)
            {
                wasStalled = stallFactor > 0.05f;
                Debug.Log(wasStalled ? "[FLIGHT] Stalling - not enough airspeed to fly cleanly" : "[FLIGHT] Stall recovered");
            }

            // A coordinated turn: banking doesn't just tilt the view, it steers the direction the
            // world scrolls past in.
            heading += roll * F.ManualTurnRatePerDegreeOfBank * Time.deltaTime;
            heading = Mathf.Repeat(heading, 360f);

            float headingRad = heading * Mathf.Deg2Rad;
            Vector3 travelDir = new Vector3(Mathf.Cos(headingRad), 0f, Mathf.Sin(headingRad));
            scrollX -= travelDir.x * speed * Time.deltaTime;
            scrollZ -= travelDir.z * speed * Time.deltaTime;
            WrapWorldLoop();

            float wobble = Mathf.Sin(Time.time * 0.6f) * turbulenceDegrees;

            if (world != null)
            {
                world.localPosition = new Vector3(scrollX, worldY, scrollZ);

                // World only rotates to fake the view from a fixed cockpit - a trick that's only
                // valid in first person. In third person there IS no fixed cockpit to fake for;
                // an outside observer sees a level, un-rotating world with only the aircraft
                // itself pitching, banking and turning over it, so world stays level there and
                // exteriorPlane (below) carries the entire visible attitude instead. Without this
                // split, the ground and the plane both looked like they were spinning together in
                // third person, since the ground was rotating on top of the plane's own rotation.
                world.localRotation = thirdPerson ? Quaternion.identity : Quaternion.Euler(-pitch, -heading, roll + wobble);
            }

            // The exterior model never actually moves - like the cockpit, it's the fixed point the
            // world scrolls past - but it visibly pitches, yaws and banks to match, purely
            // cosmetic, so third person shows the aircraft's nose genuinely rising, falling and
            // swinging into its turns instead of just tilting on the spot. This is the model's
            // TRUE attitude (unlike world's rotation above, which is only ever a first-person
            // illusion), so it's applied here regardless of which view is active.
            //
            // IMPORTANT axis note: Quaternion.Euler(x, y, z) always rotates an object around its
            // OWN local X/Y/Z axes, whatever direction that object's geometry treats as "forward".
            // world (above) has no shape of its own, so its rotation is free to use the standard
            // Unity convention (X=pitch, Y=yaw, Z=roll) that matches the standard-convention
            // cockpit camera it's faking. SharedParts.ExteriorAirliner is different: its fuselage
            // is built along local +X (Prim.AxisX), i.e. THIS model's nose points along X, not the
            // usual +Z. For a model shaped that way, spinning it around its own local X axis is
            // actually ROLL (spinning around the nose-to-tail line), and spinning it around local Z
            // is actually PITCH (nose up/down, rotating around the wingtip-to-wingtip line) - the
            // opposite slots from the standard convention. So pitch and roll are placed on the
            // opposite axes here versus the world rotation above; heading/yaw (Y) is unaffected
            // either way since "up" doesn't depend on which way the nose points. Signs are carried
            // over unverified from the old (buggy) line - if a turn or pitch ever reads as inverted
            // once you're flying it, flip the sign on that one axis here.
            if (exteriorPlane != null) exteriorPlane.localRotation = Quaternion.Euler(-roll, heading, pitch);

            UpdateFog();
            UpdateTelemetry(speed, worldY, stallFactor);
            CheckMilestones();

            // Vertical closure rate - how fast worldY closed in on the ground this frame, using
            // the OLD prevWorldY before it's overwritten at the very end of this method. Positive
            // means descending (worldY rising back towards 0). This is the closest equivalent
            // this sim has to a real physics collider's impact velocity, since nothing here
            // actually collides - see HandleGroundContact(), which uses it to tell a gentle
            // touchdown from a hard one.
            float verticalRate = Mathf.Max(0f, (worldY - prevWorldY) / Mathf.Max(Time.deltaTime, 0.0001f));

            if (worldY < -5f) hasLeftGround = true;

            // "Near the ground" for contact purposes, not just "low altitude" - see
            // FlightLayout.Flight.GroundContactWorldY. Reset the landed latch once the aircraft
            // climbs back away from it, so a genuine later touchdown (after a go-around, or just
            // climbing back out) is treated as a fresh contact rather than assumed to still be
            // the same rollout.
            bool nearGround = worldY > F.GroundContactWorldY;
            if (!nearGround) landed = false;

            if (ReachedFinish())
            {
                Finish();
            }
            else if (hasLeftGround && nearGround)
            {
                // worldY has come close enough to true ground level to count as contact, without
                // ever satisfying ReachedFinish() first - either the take-off scene lost altitude
                // and came back down mid climb-out, or the landing scene reached the ground before
                // fully qualifying as a finished leg (still a bit fast, not perfectly level, gear
                // still coming down, or similar). That's not automatically a crash any more - see
                // HandleGroundContact(), which only crashes a genuinely dangerous impact and lets
                // anything gentler keep rolling and slowing down towards ReachedFinish() on its own.
                HandleGroundContact(verticalRate);
            }

            prevWorldY = worldY;
        }

        /// <summary>
        /// Once scrollX or scrollZ passes FlightLayout.Flight.WorldLoopDistance from the origin on
        /// either axis, snap it back by twice that distance. The world is static scenery, so this
        /// makes the same terrain reappear - a hard cut rather than seamless tiling, but one that
        /// should never be visible as a cut: the ground and scattered scenery are built far enough
        /// past WorldLoopDistance (see FlightLayout.Flight.WorldSize) to still be hidden in fog
        /// right up to the moment it happens, so what stops the player scrolling out past the edge
        /// of the built world reads as flying over endless terrain, not as a visible teleport.
        /// </summary>
        void WrapWorldLoop()
        {
            float loop = F.WorldLoopDistance;
            if (scrollX > loop) scrollX -= 2f * loop;
            else if (scrollX < -loop) scrollX += 2f * loop;
            if (scrollZ > loop) scrollZ -= 2f * loop;
            else if (scrollZ < -loop) scrollZ += 2f * loop;
        }

        /// <summary>Blends fog purely from the current altitude, so it's correct however fast or unevenly the player climbs or descends.</summary>
        void UpdateFog()
        {
            float t = Mathf.Clamp01(Mathf.InverseLerp(0f, fogTransitionWorldY, worldY));
            RenderSettings.fogStartDistance = Mathf.Lerp(groundFogStart, cruiseFogStart, t);
            RenderSettings.fogEndDistance = Mathf.Lerp(groundFogEnd, cruiseFogEnd, t);
            RenderSettings.fogColor = Color.Lerp(groundFogColor, cruiseFogColor, t);
        }

        void CheckMilestones()
        {
            if (milestones == null) return;

            for (int i = 0; i < milestones.Length; i++)
            {
                if (milestoneShown[i]) continue;

                bool reached = finishClimbing ? worldY <= milestones[i].worldY : worldY >= milestones[i].worldY;
                if (!reached) continue;

                milestoneShown[i] = true;
                if (!string.IsNullOrEmpty(milestones[i].message) && PromptHUD.Instance != null)
                    PromptHUD.Instance.ShowMessage(milestones[i].message, 4.5f);
            }
        }

        bool ReachedFinish()
        {
            bool altitudeOk = finishClimbing ? worldY <= finishWorldY : worldY >= finishWorldY;
            if (!altitudeOk) return false;
            if (finishMaxSpeed >= 0f && speed > finishMaxSpeed) return false;
            if (finishRequiresGearDown && !gearDown) return false;

            // A landing also has to be under control - wings level, nose not buried - or it's a
            // crash that happened to also tick the altitude/speed/gear boxes, not a landing.
            // Doesn't apply when finishClimbing (take-off reaching cruise altitude has nothing to
            // do with being level near the ground).
            if (!finishClimbing && (Mathf.Abs(pitch) > F.SafeLandingPitchDegrees || Mathf.Abs(roll) > F.SafeLandingRollDegrees))
                return false;

            return true;
        }

        /// <summary>
        /// Called every frame the aircraft is in contact with (or close enough to count as
        /// touching) the ground while airborne, without yet meeting ReachedFinish()'s stricter
        /// "safely parked" bar - see the ground-contact check at the end of Update(). Classifies
        /// the touchdown by how hard it actually was - vertical closure rate, ground speed,
        /// attitude, gear - instead of treating any contact that isn't already a perfect finish
        /// as a crash. Only a genuinely dangerous impact (see hardLandingSpeed/crashVerticalSpeed)
        /// crashes; anything gentler is a real landing, safe or rough, that keeps rolling and
        /// slowing down on its own (see landingFriction) until ReachedFinish() picks it up on a
        /// later frame, or the player climbs back away and nearGround (in Update()) goes false.
        /// </summary>
        void HandleGroundContact(float verticalRate)
        {
            bool level = Mathf.Abs(pitch) <= F.SafeLandingPitchDegrees && Mathf.Abs(roll) <= F.SafeLandingRollDegrees;
            bool gearOk = !finishRequiresGearDown || gearDown;

            // A genuinely dangerous impact - too steep a sink rate, too fast, badly off level
            // (twice the angle a normal landing tolerates - see SafeLandingPitchDegrees/
            // SafeLandingRollDegrees), or gear-up when it was required - crashes outright. These
            // sit well above the safe/hard thresholds below, so a normal firm landing never
            // reaches them.
            bool hardImpact = verticalRate > crashVerticalSpeed || speed > hardLandingSpeed || !gearOk ||
                             Mathf.Abs(pitch) > F.SafeLandingPitchDegrees * 2f ||
                             Mathf.Abs(roll) > F.SafeLandingRollDegrees * 2f;

            if (hardImpact)
            {
                Crash(verticalRate);
                return;
            }

            bool gentle = verticalRate <= maxSafeVerticalSpeed && speed <= safeLandingSpeed && level && gearOk;

            if (!landed)
            {
                landed = true;

                Debug.Log("[FLIGHT] " + (gentle ? "Safe touchdown" : "Hard landing") + " - sink " +
                         verticalRate.ToString("0") + " u/s, speed " + Mathf.RoundToInt(speed) +
                         " kt, " + (level ? "level" : "not level"));

                if (PromptHUD.Instance != null)
                {
                    PromptHUD.Instance.ShowMessage(
                        gentle ? (finishClimbing ? "Back on the runway" : "Touchdown")
                               : "Hard landing - rolling it out",
                        2.5f);
                }
            }

            // Rolling friction: on top of whatever the brake key or passive air drag are already
            // doing, this is what brings a touchdown that's still a bit too fast to finish the leg
            // (see ReachedFinish()/finishMaxSpeed) down to a safe stop on its own over the next few
            // seconds, rather than needing the brake held for the entire rollout.
            speed = Mathf.Clamp(speed - landingFriction * Time.deltaTime, manualMinSpeed, manualMaxSpeed);
        }

        /// <summary>
        /// Called instead of a landing when HandleGroundContact() decides an impact was
        /// genuinely dangerous - see there for exactly what crosses that line. Shows a message,
        /// then reloads the current scene through the same SceneFader every other scene change
        /// uses, so the player gets a clean restart rather than being left standing in a scene
        /// whose FlightSequence has permanently stopped simulating (finished, same as Finish(),
        /// just without nextZone ever switching on).
        /// </summary>
        void Crash(float verticalRate)
        {
            if (finished) return;
            finished = true;

            Debug.Log("[FLIGHT] Crashed - impact too hard to walk away from (pitch " + pitch.ToString("0.0") +
                     "°, roll " + roll.ToString("0.0") + "°, speed " + Mathf.RoundToInt(speed) +
                     " kt, sink " + verticalRate.ToString("0") + " u/s, gear " +
                     (gearDown ? "down" : "up") + ") - reloading the scene");

            if (PromptHUD.Instance != null)
                PromptHUD.Instance.ShowMessage("Crashed - too hard an impact to walk away from. Restarting the leg...", 3f);

            StartCoroutine(CrashRestart());
        }

        IEnumerator CrashRestart()
        {
            yield return new WaitForSeconds(1.6f);   // let the crash message land before the screen fades
            SceneFader.GoTo(SceneManager.GetActiveScene().name, null);
        }

        /// <summary>
        /// The bottom-of-screen instrument line: speed, altitude, heading, vertical speed, gear
        /// and view, plus a STALL warning once stallFactor (see Update()) is meaningfully above
        /// zero - the same feedback a real aircraft's stall warning gives, so mushy, sloppy
        /// controls have an obvious explanation on screen instead of just feeling broken. Altitude
        /// and vertical speed are derived from worldY via FlightLayout.Flight.AltitudeDisplayScale
        /// - see its doc comment for why that's not a literal unit conversion.
        /// </summary>
        void UpdateTelemetry(float currentSpeed, float y, float stallFactor)
        {
            if (PromptHUD.Instance == null) return;

            float altitude = -y * F.AltitudeDisplayScale;
            float verticalSpeed = ((prevWorldY - y) / Mathf.Max(Time.deltaTime, 0.0001f)) * F.AltitudeDisplayScale * 60f;
            int headingDeg = Mathf.RoundToInt(Mathf.Repeat(heading, 360f));
            string vSign = verticalSpeed >= 0f ? "+" : "-";

            string text = "SPD " + Mathf.RoundToInt(currentSpeed) + " kt   ALT " + Mathf.RoundToInt(altitude).ToString("N0") +
                         " ft   HDG " + headingDeg.ToString("000") + "°   V/S " + vSign +
                         Mathf.RoundToInt(Mathf.Abs(verticalSpeed)).ToString("N0") + " fpm   GEAR " +
                         (gearDown ? "DOWN" : "UP") + "   VIEW " + (thirdPerson ? "3RD" : "1ST") +
                         (stallFactor > 0.05f ? "   STALL" : "");

            PromptHUD.Instance.SetTelemetry(text);
        }

        void HandleGearToggle()
        {
            if (!Input.GetKeyDown(KeyCode.G)) return;

            SetGear(!gearDown);
            if (PromptHUD.Instance != null) PromptHUD.Instance.ShowMessage(gearDown ? "Gear down" : "Gear up", 2f);
        }

        void SetGear(bool down)
        {
            gearDown = down;
            if (gearGroup != null) gearGroup.gameObject.SetActive(down);
        }

        void HandleViewToggle()
        {
            if (!Input.GetKeyDown(KeyCode.V)) return;

            thirdPerson = !thirdPerson;

            if (cockpitInterior != null) cockpitInterior.gameObject.SetActive(!thirdPerson);
            if (exteriorPlane != null) exteriorPlane.gameObject.SetActive(thirdPerson);

            // Third person is framed every frame in LateUpdate instead (see there), so there's
            // nothing to set here beyond restoring the ordinary eye-height view when switching
            // back - LateUpdate stops touching the camera the instant thirdPerson goes false.
            if (!thirdPerson && player != null && player.playerCamera != null)
                player.playerCamera.localPosition = firstPersonCameraLocalPos;

            // The chase camera smooths towards its target every subsequent frame (see
            // LateUpdate), but the very first frame after switching into third person has no
            // sensible "previous" position to smooth from - without this it would visibly fly in
            // from wherever the first-person camera happened to be. Snap straight there instead,
            // just this once.
            if (thirdPerson) cameraSnapNextFrame = true;

            if (PromptHUD.Instance != null)
                PromptHUD.Instance.ShowMessage(thirdPerson ? "Third-person view" : "First-person view", 1.5f);

            Debug.Log("[FLIGHT] Switched to " + (thirdPerson ? "third" : "first") + "-person view");
        }

        /// <summary>
        /// Captures the exterior plane's bounding box once, while it's still unrotated, as a
        /// local offset from its own transform - so LateUpdate can keep re-deriving the current
        /// world-space centre from it (via TransformPoint) even after the plane banks, rather than
        /// relying on a world-space value that would go stale the moment it rotates.
        /// </summary>
        void ComputeExteriorBounds()
        {
            if (exteriorPlane == null) return;

            var renderers = exteriorPlane.GetComponentsInChildren<Renderer>(true);
            if (renderers.Length == 0) return;

            var bounds = renderers[0].bounds;
            for (int i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);

            exteriorLocalCentre = exteriorPlane.InverseTransformPoint(bounds.center);
            exteriorChaseDistance = bounds.extents.magnitude * F.ThirdPersonFramingFactor;
            exteriorBoundsReady = true;
        }

        /// <summary>
        /// The third-person chase camera. Runs after every Update() (including
        /// PlayerController's, which would otherwise keep steering the camera by mouse look), so
        /// it always has the last word on where the camera sits and points while thirdPerson is
        /// on. Position and direction are both worked out from the exterior plane's CURRENT
        /// transform (TransformPoint/TransformDirection), so the shot swings with it as it banks
        /// instead of drifting once the plane rotates away from the pose the bounds were captured
        /// in. The camera itself stays roll-stabilised (world Vector3.up), which is the more
        /// readable, common choice for a chase view - the plane banking is what shows the turn,
        /// not the horizon tipping over in the shot.
        /// </summary>
        void LateUpdate()
        {
            if (!thirdPerson || !exteriorBoundsReady || exteriorPlane == null) return;
            if (player == null || player.playerCamera == null) return;

            // Where the chase camera wants to be this frame: a fixed offset behind/above the
            // plane, expressed in the plane's OWN local axes (F.ThirdPersonViewDir) and then
            // converted to a world position/direction via the plane's current transform. Because
            // this is entirely derived from the plane's transform - not from any separate camera
            // rotation input of its own - the camera can never "independently rotate" on a
            // steering input the way a free-look camera would: bank the plane and the whole
            // offset (and the look direction below) banks and turns with it, automatically.
            Vector3 centre = exteriorPlane.TransformPoint(exteriorLocalCentre);
            Vector3 offset = exteriorPlane.TransformDirection(F.ThirdPersonViewDir.normalized) * exteriorChaseDistance;
            Vector3 camPos = centre + offset;
            Quaternion camRot = Quaternion.LookRotation((centre - camPos).normalized, Vector3.up);

            if (cameraSnapNextFrame)
            {
                // First frame after switching into third person - there's no sensible "previous"
                // position to smooth from yet, so jump straight there instead of visibly flying in
                // from wherever the first-person camera last was.
                player.playerCamera.position = camPos;
                player.playerCamera.rotation = camRot;
                cameraVelocity = Vector3.zero;
                cameraSnapNextFrame = false;
                return;
            }

            // Every other frame, ease towards the target rather than snapping straight to it -
            // SmoothDamp for position (naturally settles without overshoot) and Slerp for rotation
            // (shortest-path, framerate-independent via the smoothing speed) - so the camera reads
            // as trailing the plane smoothly instead of being rigidly welded to it.
            player.playerCamera.position = Vector3.SmoothDamp(
                player.playerCamera.position, camPos, ref cameraVelocity, cameraPositionSmoothTime);
            player.playerCamera.rotation = Quaternion.Slerp(
                player.playerCamera.rotation, camRot, Time.deltaTime * cameraRotationSmoothSpeed);
        }

        void Finish()
        {
            if (finished) return;
            finished = true;

            if (player != null) player.inputEnabled = true;
            if (nextZone != null) nextZone.enabled = true;

            if (!string.IsNullOrEmpty(finishMessage) && PromptHUD.Instance != null)
                PromptHUD.Instance.ShowMessage(finishMessage, 4.5f);

            Debug.Log("[FLIGHT] Sequence finished - you have the controls back");
        }
    }
}
