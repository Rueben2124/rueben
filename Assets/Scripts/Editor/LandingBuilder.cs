using UnityEngine;
using F = FlightSim.FlightLayout.Flight;

namespace FlightSim.Build
{
    /// <summary>
    /// Builds scene 4, descent and landing (Assets/Scenes/04_Landing.unity) - the last scene of
    /// the flight, though not the last scene of the game: landing sends you straight back into
    /// the cabin (scene 2) rather than ending things, so you step off the same way you stepped on.
    ///
    /// Same cockpit as scene 3, same idea: full manual control from the first frame - W/S
    /// throttle, B brake, the up/down arrows to descend or level off, A/D to bank, G for the
    /// gear, V to watch from outside. Nothing here flies the approach, touchdown or roll-out for
    /// you; the scene starts at cruise (matching wherever scene 3 finished) and ends, switching
    /// the zone back to the cabin on, only once the player has brought the plane back down close
    /// to the ground and slowed right off - see FlightSequence.finishWorldY/finishMaxSpeed below.
    /// </summary>
    public static class LandingBuilder
    {
        public static void Build()
        {
            var scene = SceneKit.NewScene();

            var cockpit = new GameObject("Cockpit").transform;
            CockpitKit.Build(cockpit);

            var exterior = SharedParts.ExteriorAirliner(null, F.NoseX);
            exterior.gameObject.SetActive(false);   // shown only once the player switches to third person

            var world = BuildWorld();

            Color cruiseBlue = new Color(0.55f, 0.72f, 0.95f);
            Color haze = new Color(0.74f, 0.82f, 0.9f);

            const float startWorldY = -3400f;   // the same cruise altitude scene 3 ends its climb at

            // Matches what FlightSequence sets on Play - so the saved scene, and a Snapshot taken
            // without entering play mode, already show cruise altitude rather than wherever the
            // empty GameObject's default transform happens to be.
            world.localPosition = new Vector3(0f, startWorldY, 0f);

            SceneKit.Environment(new Vector3(15f, 18f, 0f), 0.95f, 900f, 6000f);
            RenderSettings.fogColor = cruiseBlue;   // Environment's default haze, overridden to match the cruise fog FlightSequence starts on

            SceneKit.Player(F.PlayerSpawn, F.PlayerSpawnYaw);

            var zone = SceneKit.Zone("End Zone (Thrust Levers)", F.ZoneCentre, F.ZoneSize,
                                     "Press E to head back to the cabin", FlightLayout.CabinScene, null);
            zone.enabled = false;   // FlightSequence switches this on once you've landed and parked

            var systems = SceneKit.GameSystems("Flight FS 204 - Descent",
                                               "Full manual control - W/S throttle, B brake, arrows climb/descend, A/D bank to turn, G gear, V view");
            var seq = systems.AddComponent<FlightSequence>();
            seq.world = world;
            seq.nextZone = zone;
            seq.cockpitInterior = cockpit;
            seq.exteriorPlane = exterior;

            seq.startGearDown = false;
            seq.startSpeed = 130f;
            seq.startWorldY = startWorldY;
            seq.startMessage = "You have the controls - ease off the throttle with S and descend with the down arrow. B brakes, A/D bank to turn, G lowers the gear for landing, V to watch from outside.";

            // Back close to the ground and slowed right off - the same rough touchdown/roll-out
            // feel the old scripted ending had, now reached by the player's own flying rather
            // than a fixed keyframe.
            seq.finishClimbing = false;
            seq.finishWorldY = -20f;
            seq.finishMaxSpeed = 20f;
            seq.finishRequiresGearDown = true;
            seq.finishMessage = "Parked on stand - head back to the cabin";

            seq.groundFogColor = haze;
            seq.cruiseFogColor = cruiseBlue;
            seq.groundFogStart = 250f; seq.groundFogEnd = 1400f;
            seq.cruiseFogStart = 900f; seq.cruiseFogEnd = 6000f;
            seq.fogTransitionWorldY = -900f;

            seq.milestones = new[]
            {
                new FlightMilestone { worldY = -1200f, message = "Descending through Flight Level 180" },
                new FlightMilestone { worldY = -120f,  message = "Gear down, flaps set for landing - lower the gear with G" },
            };

            SceneKit.Save(scene, FlightLayout.LandingScene);
        }

        /// <summary>Ground, runway, a small arrival terminal, the control tower, and the same cloud layer scene 3 uses - all built under "Ground" so they line up with the exterior model's landing gear, see FlightLayout.Flight.GroundClearance.</summary>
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
            Prim.Box(ground, "Apron", new Vector3(500f, 0.01f, 40f), new Vector3(160f, 0.02f, 70f), SharedParts.Concrete);
            SharedParts.Runway(ground, new Vector3(500f, 0f, 0f), F.RunwayLength, F.RunwayWidth);

            Prim.Box(ground, "Arrival Terminal", new Vector3(500f, 5f, 80f), new Vector3(90f, 10f, 24f), SharedParts.Facade);
            Prim.Box(ground, "Arrival Terminal Roof", new Vector3(500f, 10.3f, 79.5f), new Vector3(92f, 0.6f, 26f), SharedParts.Roof);
            SharedParts.ATCTower(ground, new Vector3(560f, 0f, -100f));

            // Same idea as the take-off scene: hills and distant townships so the descent - and
            // any turning to line up with the runway - has more to see than flat grass and sky.
            // Spread matches the grass, for the same reason: scattered scenery should stay fogged
            // out at the wrap boundary too, rather than popping between two positions right in
            // front of the player. The same scenery reappears once the player flies far enough to
            // hit the world-loop barrier - see FlightSequence.WrapWorldLoop.
            SharedParts.DistantScenery(ground, new Vector2(500f, 0f), F.WorldSize, 90, 613);

            // Same height as scene 3's layer - the crossover from above the clouds to below them
            // happens on the way down, the mirror image of climbing through it on the way up.
            // Stays under world directly (not ground) - GroundClearance is only a few metres,
            // lost in the noise against a cloud layer thousands of units up.
            SharedParts.CloudLayer(world, 550f, 6000f, 26, 407);

            return world;
        }
    }
}
