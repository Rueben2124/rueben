using UnityEngine;
using F = FlightSim.FlightLayout.Flight;

namespace FlightSim.Build
{
    /// <summary>
    /// Builds scene 3, take-off and climb to cruise (Assets/Scenes/03_Takeoff.unity).
    ///
    /// You start exactly where scene 2 left you: standing between the pilot seats, the cockpit
    /// door now shut for departure, gear down, stationary on the runway. Nothing here flies any
    /// part of it for you - FlightSequence hands you full manual control (W/S throttle, B brake,
    /// up/down arrows to climb, A/D to bank and turn, G for the gear, V to step outside and watch
    /// from behind the plane) from the very first frame. The scene ends, and a zone for "Press E
    /// to begin descent" (scene 4) switches on, the moment you've climbed to cruise altitude under
    /// your own control - see FlightSequence.finishWorldY below.
    ///
    /// The cockpit comes from CockpitKit, so it's the same one you were just standing in.
    /// Everything outside it - runway, ground, clouds, the control tower - is built under one
    /// "World" object that FlightSequence moves and re-colours; the cockpit itself never moves.
    /// SharedParts.ExteriorAirliner builds the plane's outside too, hidden until the player
    /// switches to third person. Flying far enough in any one direction eventually loops the
    /// world back on itself - see FlightLayout.Flight.WorldLoopDistance.
    /// </summary>
    public static class TakeoffBuilder
    {
        public static void Build()
        {
            var scene = SceneKit.NewScene();

            var cockpit = new GameObject("Cockpit").transform;
            CockpitKit.Build(cockpit);

            var exterior = SharedParts.ExteriorAirliner(null, F.NoseX);
            exterior.gameObject.SetActive(false);   // shown only once the player switches to third person

            var world = BuildWorld();

            Color haze = new Color(0.74f, 0.82f, 0.9f);
            Color cruiseBlue = new Color(0.55f, 0.72f, 0.95f);

            // Matches what FlightSequence sets on Play - so the saved scene, and a Snapshot taken
            // without entering play mode, already show the runway rather than wherever the empty
            // GameObject's default transform happens to be.
            world.localPosition = new Vector3(0f, 0f, 0f);

            SceneKit.Environment(new Vector3(20f, 40f, 0f), 1.05f, 250f, 1400f);
            RenderSettings.fogColor = haze;   // Environment's default haze, overridden to match the ground fog FlightSequence starts on

            SceneKit.Player(F.PlayerSpawn, F.PlayerSpawnYaw);

            var zone = SceneKit.Zone("Descent Zone (Thrust Levers)", F.ZoneCentre, F.ZoneSize,
                                     "Press E to begin descent", FlightLayout.LandingScene, null);
            zone.enabled = false;   // FlightSequence switches this on once cruise altitude is reached

            var systems = SceneKit.GameSystems("Flight FS 204 - Take-off",
                                               "Full manual control - W/S throttle, B brake, arrows climb, A/D bank to turn, G gear, V view");
            var seq = systems.AddComponent<FlightSequence>();
            seq.world = world;
            seq.nextZone = zone;
            seq.cockpitInterior = cockpit;
            seq.exteriorPlane = exterior;

            seq.startGearDown = true;
            seq.startSpeed = 0f;
            seq.startWorldY = 0f;
            seq.startMessage = "You have the controls - throttle up with W, then climb with the up arrow once you're fast enough to rotate. B brakes, A/D bank to turn, G gear, V to watch from outside.";

            // The same cruise altitude the old scripted climb used to end at - see
            // FlightLayout.Flight.AltitudeDisplayScale for why -3400 reads as roughly 34,000 ft.
            seq.finishClimbing = true;
            seq.finishWorldY = -3400f;
            seq.finishMessage = "Cruising at Flight Level 350 - press E to begin descent";

            seq.groundFogColor = haze;
            seq.cruiseFogColor = cruiseBlue;
            seq.groundFogStart = 250f; seq.groundFogEnd = 1400f;
            seq.cruiseFogStart = 900f; seq.cruiseFogEnd = 6000f;
            seq.fogTransitionWorldY = -900f;

            seq.milestones = new[]
            {
                new FlightMilestone { worldY = -30f,   message = "Positive rate - raise the gear with G" },
                new FlightMilestone { worldY = -1000f, message = "Climbing through 10,000 ft" },
            };

            SceneKit.Save(scene, FlightLayout.TakeoffScene);
        }

        /// <summary>Ground, runway, a cloud layer and the control tower, all built under "Ground" so they line up with the exterior model's landing gear - see FlightLayout.Flight.GroundClearance.</summary>
        static Transform BuildWorld()
        {
            var world = new GameObject("World").transform;

            // Everything at "ground level" hangs off this instead of off world directly, offset
            // down by GroundClearance so it lines up with where the exterior model's wheels
            // actually are, not with its (higher) fuselage-centreline pivot - see GroundClearance.
            var ground = Prim.Empty(world, "Ground", new Vector3(0f, -F.GroundClearance, 0f)).transform;

            // Sized so its edge always stays past FlightLayout.Flight.WorldLoopDistance by more
            // than the ground fog's own reach - see the WorldLoopDistance doc comment for why.
            // That's what keeps the world-loop wrap invisible instead of looking like flying off
            // the edge of a floating slab.
            Prim.Box(ground, "Grass", new Vector3(0f, -0.1f, 0f), new Vector3(F.WorldSize, 0.2f, F.WorldSize), SharedParts.Grass);
            Prim.Box(ground, "Apron", new Vector3(-40f, 0.01f, 0f), new Vector3(90f, 0.02f, 60f), SharedParts.Concrete);
            SharedParts.Runway(ground, new Vector3(600f, 0f, 0f), F.RunwayLength, F.RunwayWidth);
            SharedParts.ATCTower(ground, new Vector3(680f, 0f, -90f));

            // Hills and distant townships scattered across the rest of the grass, so climbing
            // out - and especially turning away from the runway heading - doesn't just show flat
            // green to the horizon in every direction. Spread matches the grass, for the same
            // reason: scattered scenery should stay fogged out at the wrap boundary too, rather
            // than popping between two positions right in front of the player. The same scenery
            // reappears once the player flies far enough to hit the world-loop barrier - see
            // FlightSequence.WrapWorldLoop.
            SharedParts.DistantScenery(ground, new Vector2(300f, 0f), F.WorldSize, 90, 511);

            // Placed above the ground so it starts out overhead, as real clouds are - the climb
            // carries the cockpit up through it, and by cruise it's below, not above. Stays under
            // world directly (not ground) - GroundClearance is only a few metres, lost in the
            // noise against a cloud layer thousands of units up.
            SharedParts.CloudLayer(world, 550f, 6000f, 26, 301);

            return world;
        }
    }
}
