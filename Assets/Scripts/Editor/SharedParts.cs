using UnityEngine;

namespace FlightSim.Build
{
    /// <summary>
    /// Pieces that appear in more than one scene: the plane's wings and engines, the runway, the
    /// jet bridge, a scattered cloud layer, and their materials. Scene 1 sees the runway from the
    /// terminal window, scene 2 sees it from the cabin windows, and scenes 3 and 4 fly over it,
    /// so it's built by the same code everywhere and looks the same in all four.
    /// </summary>
    public static class SharedParts
    {
        // ------------------------------------------------------------------ materials

        public static Material PlaneWhite   { get { return Prim.Mat("Plane White", new Color(0.94f, 0.95f, 0.96f), 0.1f, 0.6f); } }
        public static Material PlaneBlue    { get { return Prim.Mat("Plane Blue", new Color(0.1f, 0.25f, 0.6f), 0.1f, 0.6f); } }
        public static Material PlaneWindows { get { return Prim.Mat("Plane Windows", new Color(0.08f, 0.1f, 0.14f), 0.2f, 0.85f); } }
        public static Material EngineCowl   { get { return Prim.Mat("Engine Cowl", new Color(0.8f, 0.82f, 0.85f), 0.5f, 0.6f); } }
        public static Material Intake       { get { return Prim.Mat("Engine Intake", new Color(0.05f, 0.05f, 0.06f)); } }
        public static Material GearMetal    { get { return Prim.Mat("Gear Metal", new Color(0.5f, 0.5f, 0.52f), 0.6f, 0.4f); } }
        public static Material Tyre         { get { return Prim.Mat("Tyre", new Color(0.07f, 0.07f, 0.07f), 0f, 0.1f); } }
        public static Material BeaconRed    { get { return Prim.Emissive("Beacon Red", new Color(1f, 0.15f, 0.1f), new Color(4f, 0.3f, 0.2f)); } }

        public static Material Grass      { get { return Prim.Mat("Grass", new Color(0.36f, 0.5f, 0.26f), 0f, 0.05f); } }
        public static Material Concrete   { get { return Prim.Mat("Apron Concrete", new Color(0.64f, 0.64f, 0.62f), 0f, 0.15f); } }
        public static Material Tarmac     { get { return Prim.Mat("Runway Tarmac", new Color(0.2f, 0.2f, 0.21f), 0f, 0.1f); } }
        public static Material LineWhite  { get { return Prim.Mat("Line White", new Color(0.95f, 0.95f, 0.95f)); } }
        public static Material LineYellow { get { return Prim.Mat("Line Yellow", new Color(0.95f, 0.78f, 0.15f)); } }
        public static Material EdgeLight  { get { return Prim.Emissive("Runway Edge Light", Color.white, new Color(1.4f, 1.25f, 0.9f)); } }
        public static Material Bridge     { get { return Prim.Mat("Jet Bridge", new Color(0.72f, 0.74f, 0.77f), 0.3f, 0.4f); } }
        public static Material Facade     { get { return Prim.Mat("Terminal Facade", new Color(0.62f, 0.64f, 0.66f), 0.1f, 0.3f); } }
        public static Material Roof       { get { return Prim.Mat("Terminal Roof", new Color(0.42f, 0.44f, 0.47f), 0.2f, 0.3f); } }
        public static Material CloudWhite { get { return Prim.Mat("Cloud White", new Color(0.97f, 0.97f, 0.98f), 0f, 0.05f); } }

        public static Material TowerBody   { get { return Prim.Mat("ATC Tower Body", new Color(0.85f, 0.85f, 0.83f), 0.1f, 0.4f); } }
        public static Material TowerGlass  { get { return Prim.Glass("ATC Tower Glass", new Color(0.5f, 0.75f, 0.9f, 0.3f)); } }
        public static Material TowerStripe { get { return Prim.Mat("ATC Tower Stripe", new Color(0.85f, 0.2f, 0.15f), 0f, 0.3f); } }
        public static Material BuildingWall{ get { return Prim.Mat("Airport Building Wall", new Color(0.72f, 0.72f, 0.7f), 0.1f, 0.3f); } }
        public static Material HillGreen   { get { return Prim.Mat("Distant Hill", new Color(0.32f, 0.42f, 0.24f), 0f, 0.05f); } }
        public static Material TownWall    { get { return Prim.Mat("Distant Town Block", new Color(0.68f, 0.66f, 0.64f), 0f, 0.2f); } }

        // ------------------------------------------------------------------ the plane

        /// <summary>
        /// One swept wing (or tailplane). "side" is +1 for the wing on the +Z side, -1 for the
        /// other. The wing is a flat box turned by the sweep angle so its tip sits further back
        /// than its root, which is what makes it read as a jet rather than a propeller plane.
        /// </summary>
        public static void Wing(Transform parent, string name, Vector3 root, int side,
                                float inner, float span, float chord, float sweep, bool winglet)
        {
            float angle = -sweep * side;
            var turn = Quaternion.Euler(0f, angle, 0f);

            // The centre of the box is half a span out from the root, along the swept direction.
            Vector3 centre = root + turn * new Vector3(0f, 0f, side * (inner + span * 0.5f));
            Prim.Box(parent, name, centre, new Vector3(chord, 0.35f, span), new Vector3(0f, angle, 0f), PlaneWhite);

            if (winglet)
            {
                Vector3 tip = root + turn * new Vector3(0f, 0f, side * (inner + span));
                Prim.Box(parent, name + " Winglet", tip + new Vector3(-1.2f, 0.75f, 0f),
                         new Vector3(1.6f, 1.5f, 0.15f), new Vector3(0f, 0f, 25f), PlaneBlue);
            }
        }

        /// <summary>A jet engine lying along X, with its intake facing forward (+X).</summary>
        public static void Engine(Transform parent, string name, Vector3 centre, float radius, float length)
        {
            var e = Prim.Empty(parent, name, centre).transform;
            Prim.Cyl(e, "Cowl", Vector3.zero, radius, length, Prim.AxisX, EngineCowl);
            Prim.Cyl(e, "Intake", new Vector3(length * 0.5f + 0.01f, 0f, 0f), radius * 0.85f, 0.04f, Prim.AxisX, Intake);
            Prim.Cyl(e, "Exhaust", new Vector3(-length * 0.5f - 0.4f, 0f, 0f), radius * 0.55f, 0.8f, Prim.AxisX, GearMetal);
            Prim.Box(e, "Pylon", new Vector3(-0.3f, radius + 0.3f, 0f), new Vector3(length * 0.7f, 0.7f, 0.22f), PlaneWhite);
        }

        // ------------------------------------------------------------------ the airport

        /// <summary>A runway lying along X, centred on the given point, with markings and edge lights.</summary>
        public static void Runway(Transform parent, Vector3 centre, float length, float width)
        {
            var r = Prim.Empty(parent, "Runway", centre).transform;

            Prim.Box(r, "Tarmac", new Vector3(0f, 0.02f, 0f), new Vector3(length, 0.02f, width), Tarmac);

            // Dashed centre line.
            for (float x = -length * 0.5f + 60f; x < length * 0.5f - 20f; x += 40f)
                Prim.Box(r, "Centre Line", new Vector3(x, 0.035f, 0f), new Vector3(20f, 0.01f, 0.9f), LineWhite);

            // "Piano keys" at the west end.
            for (int i = 0; i < 8; i++)
            {
                float z = -width * 0.5f + 4f + i * (width - 8f) / 7f;
                Prim.Box(r, "Threshold Stripe", new Vector3(-length * 0.5f + 18f, 0.035f, z),
                         new Vector3(28f, 0.01f, 1.8f), LineWhite);
            }

            foreach (int side in new[] { -1, 1 })
            {
                Prim.Box(r, "Edge Line", new Vector3(0f, 0.035f, side * (width * 0.5f - 1.5f)),
                         new Vector3(length, 0.01f, 0.7f), LineWhite);

                for (float x = -length * 0.5f + 10f; x < length * 0.5f; x += 30f)
                    Prim.NoShadow(Prim.Sphere(r, "Edge Light", new Vector3(x, 0.25f, side * (width * 0.5f + 1f)),
                                              Vector3.one * 0.35f, EdgeLight));
            }
        }

        /// <summary>
        /// The covered walkway from the terminal to the plane door, running along Z at the given
        /// X. Its floor is level with the building's floor, and it stands on legs down to the apron.
        /// </summary>
        public static void JetBridge(Transform parent, float x, float zFrom, float zTo, float floorY, float groundY)
        {
            float length = Mathf.Abs(zTo - zFrom);
            var b = Prim.Empty(parent, "Jet Bridge", new Vector3(x, floorY, (zFrom + zTo) * 0.5f)).transform;

            Prim.Box(b, "Tunnel", new Vector3(0f, 1.35f, 0f), new Vector3(2.6f, 2.7f, length), Bridge);
            Prim.Box(b, "Roof Rib", new Vector3(0f, 2.75f, 0f), new Vector3(2.8f, 0.1f, length), GearMetal);

            foreach (int side in new[] { -1, 1 })
                Prim.Box(b, "Window Strip", new Vector3(side * 1.31f, 1.7f, 0f),
                         new Vector3(0.02f, 0.45f, length - 1.5f), PlaneWindows);

            // Legs a fifth of the way from the plane end, where a real bridge's wheels are.
            float legZ = Mathf.Sign(zTo - zFrom) * length * 0.3f;
            float legHeight = floorY - groundY;

            foreach (int side in new[] { -1, 1 })
                Prim.Cyl(b, "Support Leg", new Vector3(side * 0.8f, -legHeight * 0.5f, legZ), 0.15f, legHeight, Prim.AxisY, GearMetal);

            Prim.Box(b, "Wheel Bogie", new Vector3(0f, -legHeight + 0.35f, legZ), new Vector3(2.2f, 0.7f, 0.8f), Tyre);
        }

        /// <summary>
        /// A scattered layer of clouds - flattened spheres in a few lumps per puff - centred at
        /// local y = centreY under parent, spread over a square of the given side length. Used
        /// below the plane in the take-off and landing scenes. Seeded, so the same layer comes
        /// back on every rebuild.
        /// </summary>
        public static void CloudLayer(Transform parent, float centreY, float spread, int count, int seed)
        {
            var random = new System.Random(seed);
            var root = Prim.Empty(parent, "Clouds", Vector3.zero).transform;

            for (int i = 0; i < count; i++)
            {
                float x = (float)(random.NextDouble() - 0.5) * spread;
                float z = (float)(random.NextDouble() - 0.5) * spread;
                float y = centreY + (float)(random.NextDouble() - 0.5) * spread * 0.05f;
                float size = 40f + (float)random.NextDouble() * 90f;

                var puff = Prim.Empty(root, "Cloud", new Vector3(x, y, z)).transform;
                int lumps = 3 + random.Next(3);

                for (int l = 0; l < lumps; l++)
                {
                    Vector3 offset = new Vector3(
                        (float)(random.NextDouble() - 0.5) * size * 0.6f,
                        (float)(random.NextDouble() - 0.5) * size * 0.15f,
                        (float)(random.NextDouble() - 0.5) * size * 0.6f);
                    float lumpSize = size * (0.5f + (float)random.NextDouble() * 0.5f);

                    Prim.NoShadow(Prim.Sphere(puff, "Lump", offset, new Vector3(lumpSize, lumpSize * 0.55f, lumpSize), CloudWhite));
                }
            }
        }

        /// <summary>
        /// Low hills and loose clusters of distant buildings, scattered across the ground so
        /// flying - especially turning away from the runway - doesn't just show flat grass to the
        /// horizon in every direction. Kept out of an oval around the airport itself, centred on
        /// airportCentre, so nothing spawns inside the runway/apron/tower cluster those scenes
        /// already build there. Seeded, like CloudLayer, so the same scatter comes back on every
        /// rebuild.
        /// </summary>
        public static void DistantScenery(Transform parent, Vector2 airportCentre, float spread, int count, int seed)
        {
            var random = new System.Random(seed);
            var root = Prim.Empty(parent, "Distant Scenery", Vector3.zero).transform;
            const float clearRadius = 420f;

            for (int i = 0; i < count; i++)
            {
                float x, z;
                Vector2 fromAirport;
                int attempts = 0;
                do
                {
                    x = (float)(random.NextDouble() - 0.5) * spread;
                    z = (float)(random.NextDouble() - 0.5) * spread;
                    fromAirport = new Vector2(x - airportCentre.x, z - airportCentre.y);
                    attempts++;
                }
                while (fromAirport.magnitude < clearRadius && attempts < 8);

                if (fromAirport.magnitude < clearRadius) continue;   // gave up rather than crowd the airport

                if (random.NextDouble() < 0.55)
                {
                    // A low, rounded hill - a flattened sphere is enough to break up the skyline.
                    float size = 120f + (float)random.NextDouble() * 260f;
                    float height = size * (0.14f + (float)random.NextDouble() * 0.1f);
                    Prim.NoShadow(Prim.Sphere(root, "Hill", new Vector3(x, -height * 0.3f, z),
                                              new Vector3(size, height, size), HillGreen));
                }
                else
                {
                    // A loose cluster of blocks standing in for a distant town.
                    var town = Prim.Empty(root, "Distant Town", new Vector3(x, 0f, z)).transform;
                    int blocks = 3 + random.Next(5);

                    for (int b = 0; b < blocks; b++)
                    {
                        float bx = (float)(random.NextDouble() - 0.5) * 90f;
                        float bz = (float)(random.NextDouble() - 0.5) * 90f;
                        float bh = 8f + (float)random.NextDouble() * 28f;
                        float bw = 12f + (float)random.NextDouble() * 12f;
                        Prim.Box(town, "Block", new Vector3(bx, bh * 0.5f, bz), new Vector3(bw, bh, bw), TownWall);
                    }
                }
            }
        }

        // ------------------------------------------------------------------ the exterior plane

        /// <summary>
        /// A simplified exterior of the plane, used only for the third-person view in scenes 3
        /// and 4 (see FlightSequence). Scene 1's parked plane (TerminalBuilder.Airliner) is a
        /// separate, untouched copy - this one is built fresh here so nothing about the
        /// already-approved terminal scene has to change. Built so the nose sits roughly under
        /// noseX, lining it up with the cockpit sitting inside it. All the gear lives under one
        /// child, "Landing Gear", so FlightSequence can show or hide it as a group when it
        /// retracts or lowers.
        /// </summary>
        public static Transform ExteriorAirliner(Transform parent, float noseX)
        {
            float L = FlightLayout.Terminal.FuselageLength, R = FlightLayout.Terminal.FuselageRadius, half = L * 0.5f;
            var p = Prim.Empty(parent, "Exterior Airliner", new Vector3(noseX - half - 1.5f, 0f, 0f)).transform;

            Prim.Cyl(p, "Fuselage", Vector3.zero, R, L, Prim.AxisX, PlaneWhite);
            Prim.Sphere(p, "Nose", new Vector3(half, 0f, 0f), new Vector3(6f, R * 2f, R * 2f), PlaneWhite);
            Prim.Sphere(p, "Tail Cone", new Vector3(-half, 0.15f, 0f), new Vector3(9f, R * 1.9f, R * 1.9f), PlaneWhite);

            Prim.Box(p, "Cheatline", new Vector3(0f, -0.35f, 0f), new Vector3(L * 0.96f, 0.26f, R * 2f - 0.02f), PlaneBlue);
            for (float x = -13f; x <= 12.5f; x += 0.95f)
                Prim.Box(p, "Window", new Vector3(x, 0.45f, 0f), new Vector3(0.3f, 0.36f, 3.94f), PlaneWindows);

            Prim.Box(p, "Cockpit Windows", new Vector3(half + 1.5f, 0.7f, 0f), new Vector3(1.1f, 0.42f, 3.3f), new Vector3(0f, 0f, -25f), PlaneWindows);
            Prim.Text3D(p, "Airline Name", new Vector3(-2f, 1.1f, -1.72f), Vector3.zero, "FLIGHT SIM AIR", 0.09f, new Color(0.1f, 0.25f, 0.6f));
            Prim.Box(p, "Fin", new Vector3(-half - 2.4f, R + 2.2f, 0f), new Vector3(3.6f, 5.4f, 0.35f), new Vector3(0f, 0f, 18f), PlaneBlue);

            var gear = Prim.Empty(p, "Landing Gear", Vector3.zero).transform;

            foreach (int side in new[] { -1, 1 })
            {
                Wing(p, "Wing", new Vector3(1.5f, -1.3f, 0f), side, 1.2f, 17f, 5.5f, 22f, true);
                Wing(p, "Tailplane", new Vector3(-half - 1.5f, 0.5f, 0f), side, 0.6f, 6f, 2.8f, 30f, false);
                Engine(p, "Engine", new Vector3(2.8f, -2.45f, side * 6f), 0.95f, 4f);

                Prim.Cyl(gear, "Main Gear Strut", new Vector3(-1f, -2.6f, side * 2.8f), 0.16f, 1.8f, Prim.AxisY, GearMetal);
                Prim.Cyl(gear, "Main Gear Wheel", new Vector3(-1f, -3.4f, side * 2.8f), 0.45f, 0.7f, Prim.AxisZ, Tyre);
            }

            Prim.Cyl(gear, "Nose Gear Strut", new Vector3(half - 2f, -2.7f, 0f), 0.12f, 1.6f, Prim.AxisY, GearMetal);
            Prim.Cyl(gear, "Nose Gear Wheel", new Vector3(half - 2f, -3.4f, 0f), 0.35f, 0.5f, Prim.AxisZ, Tyre);

            SceneKit.Blinker(p, "Beacon (top)", new Vector3(1f, R + 0.15f, 0f), 0.3f, BeaconRed, new Color(1f, 0.1f, 0.1f), 8f, 0.12f, 1.1f, 0f);

            return p;
        }

        // ------------------------------------------------------------------ the control tower

        /// <summary>
        /// A control tower - a tapered shaft, a glazed cab, a radar dome - with a couple of low
        /// operations buildings clustered at its base. A landmark, not interactive: used by the
        /// terminal and both flight scenes, so the same tower is recognisable from the ground and
        /// from the air, the way a real airport's tower is visible from everywhere on the field.
        /// </summary>
        public static void ATCTower(Transform parent, Vector3 baseCentre)
        {
            var t = Prim.Empty(parent, "ATC Tower", baseCentre).transform;

            const float shaftHeight = 40f;
            const float cabHeight = 6.5f;

            Prim.Cyl(t, "Shaft", new Vector3(0f, shaftHeight * 0.5f, 0f), 3.2f, shaftHeight, Prim.AxisY, TowerBody);
            Prim.Cyl(t, "Shaft Stripe", new Vector3(0f, shaftHeight * 0.72f, 0f), 3.24f, 2.4f, Prim.AxisY, TowerStripe);

            // The cab overhangs the shaft slightly, the way a real tower cab does.
            Prim.Cyl(t, "Cab Floor", new Vector3(0f, shaftHeight + 0.25f, 0f), 5.6f, 0.5f, Prim.AxisY, TowerBody);
            Prim.NoShadow(Prim.Cyl(t, "Cab Glass", new Vector3(0f, shaftHeight + cabHeight * 0.5f + 0.5f, 0f), 5.4f, cabHeight, Prim.AxisY, TowerGlass));
            Prim.Cyl(t, "Cab Roof", new Vector3(0f, shaftHeight + cabHeight + 0.8f, 0f), 5.7f, 0.6f, Prim.AxisY, TowerBody);

            Prim.Cyl(t, "Radar Mast", new Vector3(0f, shaftHeight + cabHeight + 2.9f, 0f), 0.15f, 3.6f, Prim.AxisY, GearMetal);
            Prim.Sphere(t, "Radar Dome", new Vector3(0f, shaftHeight + cabHeight + 5f, 0f), Vector3.one * 1.8f, TowerBody);

            // A couple of low buildings near the base, the way a real airport clusters its
            // operations buildings around the foot of the tower.
            Prim.Box(t, "Ops Building", new Vector3(9f, 3f, -3f), new Vector3(14f, 6f, 10f), BuildingWall);
            Prim.Box(t, "Ops Building Roof", new Vector3(9f, 6.3f, -3f), new Vector3(14.6f, 0.6f, 10.6f), Roof);
            Prim.Box(t, "Fire Station", new Vector3(-11f, 2.5f, 4f), new Vector3(11f, 5f, 9f), BuildingWall);
            Prim.Box(t, "Fire Station Roof", new Vector3(-11f, 5.3f, 4f), new Vector3(11.6f, 0.6f, 9.6f), Roof);

            SceneKit.Blinker(t, "Tower Beacon", new Vector3(0f, shaftHeight + cabHeight + 5.4f, 0f), 0.5f,
                             BeaconRed, new Color(1f, 0.15f, 0.1f), 45f, 0.2f, 1.4f, 0f);
        }
    }
}
