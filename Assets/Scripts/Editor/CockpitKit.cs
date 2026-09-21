using UnityEngine;
using F = FlightSim.FlightLayout.Flight;

namespace FlightSim.Build
{
    /// <summary>
    /// The cockpit shell shared by scenes 3 and 4: the same floor, side windows, windscreen,
    /// instrument panel, thrust levers, pilot seats and overhead panel as scene 2's cockpit -
    /// but standing on its own, with the door shut, rather than opening onto a cabin.
    ///
    /// Built at a local frame with the sealed bulkhead at x = 0 and the windscreen at
    /// x = FlightLayout.Flight.NoseX. Both TakeoffBuilder and LandingBuilder call Build() on a
    /// fresh "Cockpit" object, so it's the same flight deck you were just standing in at the end
    /// of scene 2, and the same one throughout scenes 3 and 4.
    ///
    /// It reuses the exact material names scene 2's cockpit uses (Prim updates a material in
    /// place rather than recreating it - see CLAUDE.md), so every scene the cockpit appears in
    /// draws from one shared palette.
    /// </summary>
    public static class CockpitKit
    {
        static Material cockpitGrey, cockpitFloor, glass, doorMat, panelBlack, glareshield,
                        screenSky, screenGround, screenSkyBand, screenGroundBand, screenNav, screenEngine,
                        screenLine, magenta, amber, buttonGreen, fcuGlow, pedestalMat, leverKnob,
                        pilotSeatMat, stickMat;

        static void CreateMaterials()
        {
            cockpitGrey  = Prim.Mat("Cockpit Grey", new Color(0.32f, 0.34f, 0.37f), 0.1f, 0.3f);
            cockpitFloor = Prim.Mat("Cockpit Floor", new Color(0.15f, 0.15f, 0.16f));
            glass        = Prim.Glass("Cabin Window Glass", new Color(0.8f, 0.9f, 1f, 0.12f));
            doorMat      = Prim.Mat("Cabin Door", new Color(0.78f, 0.79f, 0.8f), 0.3f, 0.4f);
            panelBlack   = Prim.Mat("Panel Black", new Color(0.06f, 0.06f, 0.07f), 0.2f, 0.4f);
            glareshield  = Prim.Mat("Glareshield", new Color(0.1f, 0.1f, 0.11f));
            screenSky    = Prim.Emissive("Screen Sky", new Color(0.15f, 0.4f, 0.9f), new Color(0.2f, 0.55f, 1.3f));
            screenGround = Prim.Emissive("Screen Ground", new Color(0.5f, 0.3f, 0.12f), new Color(0.6f, 0.35f, 0.12f));
            // Brighter bands right at the horizon - real PFDs shade the sky/ground graphic so it
            // reads lightest near the horizon and darker away from it; these two strips fake that.
            screenSkyBand    = Prim.Emissive("Screen Sky Band", new Color(0.35f, 0.55f, 0.95f), new Color(0.45f, 0.75f, 1.7f));
            screenGroundBand = Prim.Emissive("Screen Ground Band", new Color(0.65f, 0.45f, 0.22f), new Color(0.8f, 0.55f, 0.24f));
            screenNav    = Prim.Emissive("Screen Nav", new Color(0.02f, 0.05f, 0.04f), new Color(0.02f, 0.12f, 0.06f));
            screenEngine = Prim.Emissive("Screen Engine", new Color(0.03f, 0.04f, 0.08f), new Color(0.05f, 0.1f, 0.25f));
            screenLine   = Prim.Emissive("Screen Line", Color.white, new Color(1.2f, 1.2f, 1.2f));
            magenta      = Prim.Emissive("Screen Magenta", new Color(1f, 0.2f, 0.9f), new Color(1.2f, 0.2f, 1f));
            amber        = Prim.Emissive("Caution Amber", new Color(1f, 0.6f, 0.1f), new Color(2f, 1.1f, 0.1f));
            buttonGreen  = Prim.Emissive("Button Green", new Color(0.2f, 1f, 0.4f), new Color(0.2f, 1f, 0.35f));
            // A distinct, punchier glow for the FCU's two selector windows so they read as their
            // own lit display rather than blending into the generic white Screen Line accents.
            fcuGlow      = Prim.Emissive("FCU Glow", new Color(0.3f, 0.85f, 1f), new Color(0.5f, 2.4f, 2.8f));
            pedestalMat  = Prim.Mat("Pedestal", new Color(0.22f, 0.23f, 0.25f), 0.2f, 0.35f);
            leverKnob    = Prim.Mat("Thrust Lever Knob", new Color(0.85f, 0.85f, 0.85f), 0.3f, 0.6f);
            pilotSeatMat = Prim.Mat("Pilot Seat", new Color(0.12f, 0.12f, 0.13f), 0f, 0.2f);
            stickMat     = Prim.Mat("Sidestick", new Color(0.1f, 0.1f, 0.1f), 0.2f, 0.5f);
        }

        /// <summary>
        /// Builds the whole cockpit under k: floor and ceiling, side walls with a window each,
        /// the windscreen, a sealed rear bulkhead with a closed cockpit door, the instrument
        /// panel, the thrust levers, both pilot seats, and the overhead switch panel.
        /// </summary>
        public static void Build(Transform k)
        {
            CreateMaterials();

            float hw = F.CockpitHalfWidth, ceil = F.CockpitCeilingY, x1 = F.NoseX;
            float mid = x1 * 0.5f;

            Prim.Box(k, "Floor", new Vector3(mid, -0.05f, 0f), new Vector3(x1, 0.1f, hw * 2f), cockpitFloor, true);
            Prim.Box(k, "Ceiling", new Vector3(mid, ceil + 0.05f, 0f), new Vector3(x1, 0.1f, hw * 2f), cockpitGrey, true);

            foreach (int side in new[] { -1, 1 })
            {
                float z = side * (hw + 0.05f);
                Prim.Box(k, "Side Wall Lower", new Vector3(mid, 0.55f, z), new Vector3(x1, 1.1f, 0.1f), cockpitGrey, true);
                Prim.Box(k, "Side Wall Upper", new Vector3(mid, (1.8f + ceil) * 0.5f, z), new Vector3(x1, ceil - 1.8f, 0.1f), cockpitGrey, true);
                Prim.Box(k, "Side Wall Middle", new Vector3(F.SideWindowFromX * 0.5f, 1.45f, z), new Vector3(F.SideWindowFromX, 0.7f, 0.1f), cockpitGrey, true);
                Prim.NoShadow(Prim.Box(k, "Side Window", new Vector3((F.SideWindowFromX + x1) * 0.5f, 1.45f, z), new Vector3(x1 - F.SideWindowFromX, 0.7f, 0.02f), glass));
            }

            // The nose: solid below and above the windscreen.
            Prim.Box(k, "Nose Below Windscreen", new Vector3(x1 + 0.05f, 0.525f, 0f), new Vector3(0.1f, 1.05f, hw * 2f), cockpitGrey, true);
            Prim.Box(k, "Nose Above Windscreen", new Vector3(x1 + 0.05f, (1.85f + ceil) * 0.5f, 0f), new Vector3(0.1f, ceil - 1.85f, hw * 2f), cockpitGrey, true);
            Prim.NoShadow(Prim.Box(k, "Windscreen", new Vector3(x1 + 0.05f, 1.45f, 0f), new Vector3(0.02f, 0.8f, hw * 2f), glass));
            Prim.Box(k, "Windscreen Centre Post", new Vector3(x1 + 0.03f, 1.45f, 0f), new Vector3(0.08f, 0.8f, 0.08f), cockpitGrey);

            RearBulkhead(k, hw, ceil);

            InstrumentPanel(k);
            ThrustLevers(k);

            foreach (int side in new[] { -1, 1 })
            {
                PilotSeat(k, new Vector3(F.PilotSeatX, 0f, side * F.PilotSeatZ));

                // A320s have a sidestick on the outer console instead of a yoke in front of the pilot.
                Prim.Box(k, "Side Console", new Vector3(1.6f, 0.35f, side * 1.35f), new Vector3(1.2f, 0.7f, 0.4f), pedestalMat);
                Prim.Cyl(k, "Sidestick", new Vector3(1.8f, 0.8f, side * 1.35f), 0.025f, 0.2f, new Vector3(0f, 0f, -10f), stickMat);

                // A warm little reading-light glow over each pilot's shoulder, the way a real
                // flight deck mixes its cool instrument light with warm utility lighting.
                SceneKit.PointLight(k, "Warm Seat Light", new Vector3(F.PilotSeatX - 0.35f, 1.75f, side * F.PilotSeatZ),
                                    new Color(1f, 0.8f, 0.52f), 0.5f, 2.2f);
            }

            // A warm downlight over the pedestal and thrust levers - otherwise the only light down
            // there is whatever spills from the cold instrument glow above.
            SceneKit.PointLight(k, "Pedestal Warm Light", F.ThrottleCentre + new Vector3(0f, 1.3f, 0f),
                                new Color(1f, 0.76f, 0.48f), 0.5f, 2f);

            // Overhead switch panel: two dense rows of small green switches with the odd amber
            // warning light worked in, closer to how a real overhead panel reads - a wall of
            // switches rather than a handful.
            Prim.Box(k, "Overhead Panel", new Vector3(2.3f, ceil - 0.05f, 0f), new Vector3(1.9f, 0.08f, 1.4f), panelBlack);
            for (int row = 0; row < 2; row++)
            {
                float rowZ = row == 0 ? -0.35f : 0.35f;
                for (int i = 0; i < 8; i++)
                {
                    bool warn = (i + row) % 5 == 4;
                    Prim.NoShadow(Prim.Box(k, "Overhead Switch", new Vector3(1.55f + i * 0.2f, ceil - 0.1f, rowZ),
                                           new Vector3(0.05f, 0.02f, 0.05f), warn ? amber : buttonGreen));
                }
            }

            SceneKit.PointLight(k, "Cockpit Light", new Vector3(1.6f, 1.9f, 0f), new Color(1f, 0.93f, 0.82f), 0.6f, 3f);
        }

        /// <summary>
        /// The wall behind the pilots, closed off rather than opening onto a cabin: two wall
        /// sections, a lintel, and a shut cockpit door filling the doorway gap between them.
        /// </summary>
        static void RearBulkhead(Transform k, float hw, float ceil)
        {
            float dh = F.CockpitDoorHalfWidth, sideWidth = hw - dh;

            Prim.Box(k, "Bulkhead Left", new Vector3(0f, ceil * 0.5f, -(dh + sideWidth * 0.5f)), new Vector3(0.1f, ceil, sideWidth), cockpitGrey, true);
            Prim.Box(k, "Bulkhead Right", new Vector3(0f, ceil * 0.5f, dh + sideWidth * 0.5f), new Vector3(0.1f, ceil, sideWidth), cockpitGrey, true);
            Prim.Box(k, "Bulkhead Lintel", new Vector3(0f, (2f + ceil) * 0.5f, 0f), new Vector3(0.1f, ceil - 2f, dh * 2f), cockpitGrey, true);
            Prim.Box(k, "Cockpit Door (closed)", new Vector3(0.06f, 1f, 0f), new Vector3(0.08f, 2f, dh * 2f - 0.03f), doorMat, true);
            Prim.Text3D(k, "Flight Deck Sign", new Vector3(0.1f, 2.05f, 0f), new Vector3(0f, 90f, 0f), "FLIGHT DECK", 0.008f, new Color(0.85f, 0.85f, 0.85f));
        }

        /// <summary>
        /// The main panel, tilted back towards the pilots. The screens are children of a tilted
        /// pivot, so they sit flat on the panel without each needing its own rotation. Screen
        /// faces point along local -X, towards the seats. Identical to scene 2's, at F.PanelX.
        /// </summary>
        static void InstrumentPanel(Transform k)
        {
            Prim.Box(k, "Glareshield", new Vector3(F.PanelX + 0.15f, 1.33f, 0f), new Vector3(0.5f, 0.08f, 2.8f), glareshield);

            // The FCU - the amber-lit autopilot strip real airliners carry along the glareshield,
            // a row of mode buttons either side of two small selector windows.
            for (int i = 0; i < 5; i++)
            {
                float z = -1.1f + i * 0.14f;
                Prim.NoShadow(Prim.Box(k, "FCU Button", new Vector3(F.PanelX - 0.11f, 1.35f, z), new Vector3(0.02f, 0.02f, 0.08f), amber));
                Prim.NoShadow(Prim.Box(k, "FCU Button", new Vector3(F.PanelX - 0.11f, 1.35f, -z), new Vector3(0.02f, 0.02f, 0.08f), amber));
            }
            foreach (float z in new[] { -0.28f, 0.28f })
                Prim.NoShadow(Prim.Box(k, "FCU Window", new Vector3(F.PanelX - 0.11f, 1.31f, z), new Vector3(0.015f, 0.05f, 0.16f), fcuGlow));

            var panel = Prim.Empty(k, "Instrument Panel", new Vector3(F.PanelX, 0.98f, 0f), new Vector3(0f, 0f, 18f)).transform;
            Prim.Box(panel, "Panel Face", Vector3.zero, new Vector3(0.12f, 0.62f, 2.9f), panelBlack);

            foreach (int side in new[] { -1, 1 })
            {
                // Primary flight display: the artificial horizon, blue sky over brown ground,
                // with a speed tape on the left edge and an altitude tape on the right, the way a
                // real PFD frames the horizon with its two scrolling scales.
                float pfd = side * 1.05f;
                Prim.NoShadow(Prim.Box(panel, "PFD Sky", new Vector3(-0.07f, 0.08f, pfd), new Vector3(0.01f, 0.16f, 0.42f), screenSky));
                Prim.NoShadow(Prim.Box(panel, "PFD Ground", new Vector3(-0.07f, -0.08f, pfd), new Vector3(0.01f, 0.16f, 0.42f), screenGround));
                Prim.NoShadow(Prim.Box(panel, "PFD Horizon", new Vector3(-0.076f, 0f, pfd), new Vector3(0.005f, 0.012f, 0.3f), screenLine));
                Prim.NoShadow(Prim.Box(panel, "PFD FMA", new Vector3(-0.076f, 0.145f, pfd), new Vector3(0.005f, 0.02f, 0.1f), buttonGreen));

                // Brighter banding right at the horizon, plus a couple of short pitch-ladder
                // rungs either side of it - the shading and degree marks a real PFD draws around
                // the horizon line, instead of two flat colour blocks.
                Prim.NoShadow(Prim.Box(panel, "PFD Sky Band", new Vector3(-0.071f, 0.04f, pfd), new Vector3(0.005f, 0.08f, 0.4f), screenSkyBand));
                Prim.NoShadow(Prim.Box(panel, "PFD Ground Band", new Vector3(-0.071f, -0.04f, pfd), new Vector3(0.005f, 0.08f, 0.4f), screenGroundBand));
                foreach (float ladderY in new[] { 0.1f, -0.1f })
                    Prim.NoShadow(Prim.Box(panel, "Pitch Ladder", new Vector3(-0.077f, ladderY, pfd), new Vector3(0.004f, 0.01f, 0.14f), screenLine));

                // Flight path vector: the small winged hub a real PFD overlays on the horizon to
                // show the aircraft's actual flight path - magenta here so it stays legible
                // against the sky/ground graphic.
                Prim.NoShadow(Prim.Box(panel, "Flight Path Vector", new Vector3(-0.079f, 0.02f, pfd), new Vector3(0.004f, 0.016f, 0.016f), magenta));
                foreach (float wingZ in new[] { -0.05f, 0.05f })
                    Prim.NoShadow(Prim.Box(panel, "FPV Wing", new Vector3(-0.079f, 0.02f, pfd + wingZ), new Vector3(0.004f, 0.008f, 0.03f), magenta));

                foreach (float edge in new[] { -0.19f, 0.19f })
                {
                    Prim.NoShadow(Prim.Box(panel, "PFD Tape", new Vector3(-0.075f, 0f, pfd + edge), new Vector3(0.005f, 0.3f, 0.035f), screenLine));
                    foreach (float ty in new[] { -0.08f, 0f, 0.08f })
                        Prim.NoShadow(Prim.Box(panel, "PFD Tape Tick", new Vector3(-0.078f, ty, pfd + edge), new Vector3(0.004f, 0.01f, 0.05f), panelBlack));
                }
                Prim.NoShadow(Prim.Box(panel, "PFD Heading Strip", new Vector3(-0.076f, -0.15f, pfd), new Vector3(0.005f, 0.01f, 0.38f), screenLine));
                Prim.NoShadow(Prim.Box(panel, "PFD Heading Bug", new Vector3(-0.078f, -0.15f, pfd), new Vector3(0.004f, 0.025f, 0.014f), amber));

                // Navigation display: dark screen with the planned route in magenta, a couple of
                // waypoint dots along it, and a heading tick standing in for the compass rose.
                float nd = side * 0.42f;
                Prim.NoShadow(Prim.Box(panel, "Nav Display", new Vector3(-0.07f, 0f, nd), new Vector3(0.01f, 0.32f, 0.42f), screenNav));
                Prim.NoShadow(Prim.Box(panel, "Nav Route", new Vector3(-0.076f, 0.03f, nd), new Vector3(0.005f, 0.2f, 0.012f), magenta));
                foreach (float wy in new[] { -0.08f, 0.11f })
                    Prim.NoShadow(Prim.Box(panel, "Nav Waypoint", new Vector3(-0.078f, wy, nd), new Vector3(0.004f, 0.018f, 0.018f), magenta));
                Prim.NoShadow(Prim.Box(panel, "Nav Aircraft", new Vector3(-0.076f, -0.1f, nd), new Vector3(0.005f, 0.02f, 0.06f), amber));
                Prim.NoShadow(Prim.Box(panel, "Nav Heading Tick", new Vector3(-0.078f, 0.15f, nd), new Vector3(0.004f, 0.02f, 0.012f), screenLine));
            }

            // Engine display in the middle - a small grid of gauge blocks rather than a single
            // readout, the way a real EICAS/ECAM stacks several engine parameters at once.
            Prim.NoShadow(Prim.Box(panel, "Engine Display", new Vector3(-0.07f, 0f, 0f), new Vector3(0.01f, 0.32f, 0.3f), screenEngine));
            Prim.NoShadow(Prim.Box(panel, "Engine Gauge", new Vector3(-0.076f, 0.09f, -0.07f), new Vector3(0.005f, 0.07f, 0.08f), buttonGreen));
            Prim.NoShadow(Prim.Box(panel, "Engine Gauge", new Vector3(-0.076f, 0.09f, 0.07f), new Vector3(0.005f, 0.07f, 0.08f), buttonGreen));
            Prim.NoShadow(Prim.Box(panel, "Engine Gauge", new Vector3(-0.076f, -0.03f, -0.07f), new Vector3(0.005f, 0.05f, 0.08f), amber));
            Prim.NoShadow(Prim.Box(panel, "Engine Gauge", new Vector3(-0.076f, -0.03f, 0.07f), new Vector3(0.005f, 0.05f, 0.08f), screenLine));
            Prim.NoShadow(Prim.Box(panel, "Engine Gauge", new Vector3(-0.076f, -0.13f, 0f), new Vector3(0.005f, 0.04f, 0.2f), buttonGreen));

            // Master caution light, flashing.
            SceneKit.Blinker(panel, "Master Caution", new Vector3(-0.08f, 0.26f, -0.75f), 0.035f, amber, Color.black, 0f, 0.5f, 0.5f, 0f);
        }

        static void ThrustLevers(Transform k)
        {
            Vector3 c = F.ThrottleCentre;

            Prim.Box(k, "Pedestal", c + new Vector3(0f, 0.4f, 0f), new Vector3(0.8f, 0.8f, 0.36f), pedestalMat, true);
            Prim.Box(k, "Pedestal Top", c + new Vector3(0f, 0.82f, 0f), new Vector3(0.8f, 0.05f, 0.36f), new Vector3(0f, 0f, -8f), panelBlack);

            foreach (float z in new[] { -0.07f, 0.07f })
            {
                // Tilting around -Z leans the lever forward, towards the nose.
                Prim.Box(k, "Thrust Lever", c + new Vector3(-0.05f, 0.97f, z), new Vector3(0.04f, 0.26f, 0.035f), new Vector3(0f, 0f, -20f), pedestalMat);
                Prim.Box(k, "Thrust Lever Knob", c + new Vector3(0f, 1.09f, z), new Vector3(0.07f, 0.05f, 0.06f), leverKnob);
            }

            Prim.Text3D(k, "Thrust Label", c + new Vector3(-0.41f, 0.62f, 0f), new Vector3(0f, 90f, 0f), "THRUST", 0.008f, Color.white);
        }

        static void PilotSeat(Transform k, Vector3 pos)
        {
            var s = Prim.Empty(k, "Pilot Seat", pos).transform;
            Prim.Cyl(s, "Column", new Vector3(0f, 0.22f, 0f), 0.12f, 0.44f, Prim.AxisY, pedestalMat);
            Prim.Box(s, "Cushion", new Vector3(0.05f, 0.48f, 0f), new Vector3(0.5f, 0.1f, 0.5f), pilotSeatMat);
            Prim.Box(s, "Backrest", new Vector3(-0.24f, 0.9f, 0f), new Vector3(0.1f, 0.8f, 0.5f), new Vector3(0f, 0f, 10f), pilotSeatMat);
            Prim.Box(s, "Headrest", new Vector3(-0.31f, 1.37f, 0f), new Vector3(0.1f, 0.22f, 0.36f), new Vector3(0f, 0f, 10f), pilotSeatMat);
            foreach (int side in new[] { -1, 1 })
                Prim.Box(s, "Armrest", new Vector3(-0.05f, 0.7f, side * 0.27f), new Vector3(0.32f, 0.04f, 0.06f), pedestalMat);
        }
    }
}
