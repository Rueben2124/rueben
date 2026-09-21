using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace FlightSim.Build
{
    /// <summary>
    /// Plays the whole game by itself, start to finish, and fails loudly if anything goes wrong.
    ///
    /// It presses Play on scene 1 and walks the player (with PlayerController's autopilot) to
    /// the gate, which also proves the walls and seats leave a way through. Then it boards. In
    /// the cabin it walks down the aisle and into the cockpit and presses take-off. From there
    /// scenes 3 and 4 are flown entirely by the player (FlightSequence takes no automatic control
    /// of its own any more), so the playtest can't just leave the plane alone the way it used to -
    /// instead, the moment each flight scene loads, it sets FlightSequence.autoFlyForTesting on
    /// the scene's sequence, a testing-only autopilot (the flight equivalent of PlayerController's
    /// WalkTo - a player never triggers either one) that climbs or descends the plane on its own
    /// until the scene's finish condition is met. The playtest then just waits for each zone to
    /// switch on - proof the sequence reached its finish condition - and presses it. Landing's
    /// zone leads back into the cabin rather than ending the game, so the last thing the playtest
    /// checks is that the cabin reloads.
    ///
    /// It FAILS if there is any runtime error, if the player gets stuck, if a zone can't be
    /// reached, if a flight sequence never finishes, or if a scene never loads. Screenshots land
    /// in Playtest/.
    ///
    /// Domain reload is switched off for the run, otherwise entering play mode would wipe the
    /// static variables that remember how far the test has got.
    /// </summary>
    public static class Playtest
    {
        const string OutputDir = "Playtest";
        const float GiveUpSeconds = 320f;             // game time - long enough for both flight sequences plus their manual legs
        const float RealTimeLimitSeconds = 1500f;     // wall-clock safety net
        const float StuckSeconds = 25f;

        enum Phase
        {
            WaitForTerminal, WalkTerminal,
            WaitForCabin, WalkCabin,
            WaitForTakeoff, WaitForTakeoffZone,
            WaitForLanding, WaitForLandingZone,
            WaitForReturnToCabin
        }

        static Phase phase;
        static int waypoint;
        static bool walking;
        static float startTime, stepStart, phaseStart;
        static bool started, finished, batch;
        static readonly List<string> errors = new List<string>();
        static readonly HashSet<string> scenesSeen = new HashSet<string>();

        [MenuItem("Tools/Flight Sim/Playtest", priority = 61)]
        public static void Run() { Begin(false); }

        /// <summary>Command-line entry point. Quits Unity with exit code 0 (pass) or 1 (fail).</summary>
        public static void BatchPlaytest() { Begin(true); }

        static void Begin(bool isBatch)
        {
            batch = isBatch;
            Directory.CreateDirectory(OutputDir);

            phase = Phase.WaitForTerminal;
            waypoint = 0;
            walking = false;
            started = false;
            finished = false;
            errors.Clear();
            scenesSeen.Clear();

            string scene1 = SceneKit.ScenePath(FlightLayout.TerminalScene);
            if (!File.Exists(scene1))
            {
                Debug.LogError("[Playtest] Missing " + scene1 + ". Run Build Scenes first.");
                if (batch) EditorApplication.Exit(1);
                return;
            }

            BuildAll.AddScenesToBuildSettings();
            EditorSceneManager.OpenScene(scene1);

            EditorSettings.enterPlayModeOptionsEnabled = true;
            EditorSettings.enterPlayModeOptions = EnterPlayModeOptions.DisableDomainReload;

            Application.logMessageReceived += OnLog;
            EditorApplication.update += Tick;
            EditorApplication.EnterPlaymode();
        }

        static void OnLog(string message, string stack, LogType type)
        {
            if (type == LogType.Error || type == LogType.Exception || type == LogType.Assert)
                errors.Add(type + ": " + message);
        }

        static void Tick()
        {
            if (finished || !EditorApplication.isPlaying) return;

            // GAME time, not wall-clock time. A headless editor can run only a few frames per real
            // second, so a player walking at normal speed looks "stuck" on a wall-clock timer.
            // The real-time limit below only exists to stop a genuinely frozen run going forever.
            float now = Time.time;
            if (!started)
            {
                started = true;
                startTime = Time.realtimeSinceStartup;
                phaseStart = now;
                Debug.Log("[Playtest] Play mode entered");
            }

            string active = SceneManager.GetActiveScene().name;
            scenesSeen.Add(active);

            if (now > GiveUpSeconds || Time.realtimeSinceStartup - startTime > RealTimeLimitSeconds)
            {
                Fail("Timed out in phase " + phase + " (game time " + now.ToString("0.0") + "s)");
                return;
            }

            switch (phase)
            {
                case Phase.WaitForTerminal:
                    // Wait for the fade-in to finish so the first screenshot isn't black.
                    if (active == FlightLayout.TerminalScene && Player() != null && now - phaseStart > 1.5f)
                    {
                        Capture("1_start");
                        Next(Phase.WalkTerminal, now);
                    }
                    break;

                case Phase.WalkTerminal:
                    if (Walk(FlightLayout.Terminal.PlaytestRoute, "1", now))
                    {
                        Capture("1_at_gate");
                        if (UseZone("boarding")) Next(Phase.WaitForCabin, now);
                    }
                    break;

                case Phase.WaitForCabin:
                    if (active == FlightLayout.CabinScene && Player() != null && now - phaseStart > 2.5f)
                    {
                        Capture("2_start");
                        Next(Phase.WalkCabin, now);
                    }
                    else if (now - phaseStart > 15f)
                    {
                        Fail("Pressed board, but the cabin scene never loaded");
                    }
                    break;

                case Phase.WalkCabin:
                    if (Walk(FlightLayout.Cabin.PlaytestRoute, "2", now))
                    {
                        Capture("2_in_cockpit");
                        if (UseZone("take-off")) Next(Phase.WaitForTakeoff, now);
                    }
                    break;

                case Phase.WaitForTakeoff:
                    if (active == FlightLayout.TakeoffScene && Player() != null && now - phaseStart > 2f)
                    {
                        Capture("3_start");
                        StartAutoFly();
                        Next(Phase.WaitForTakeoffZone, now);
                    }
                    else if (now - phaseStart > 15f)
                    {
                        Fail("Pressed take-off, but the take-off scene never loaded");
                    }
                    break;

                // The flight is fully manual now, so StartAutoFly() (called above) has already
                // switched the scene's FlightSequence into its testing-only autopilot; the
                // playtest just waits for its zone to switch on (the sign the sequence reached its
                // finish condition) and presses it.
                case Phase.WaitForTakeoffZone:
                    if (PromptReady())
                    {
                        Capture("3_cruise");
                        if (UseZone("descent")) Next(Phase.WaitForLanding, now);
                    }
                    else if (now - phaseStart > 45f)
                    {
                        Fail("FlightSequence in the take-off scene never finished and switched its zone on");
                    }
                    break;

                case Phase.WaitForLanding:
                    if (active == FlightLayout.LandingScene && Player() != null && now - phaseStart > 2f)
                    {
                        Capture("4_start");
                        StartAutoFly();
                        Next(Phase.WaitForLandingZone, now);
                    }
                    else if (now - phaseStart > 15f)
                    {
                        Fail("Pressed 'begin descent', but the landing scene never loaded");
                    }
                    break;

                // See the comment on WaitForTakeoffZone - StartAutoFly() above already has this
                // scene's FlightSequence flying itself down towards its finish condition.
                case Phase.WaitForLandingZone:
                    if (PromptReady())
                    {
                        Capture("4_parked");
                        if (UseZone("end of flight")) Next(Phase.WaitForReturnToCabin, now);
                    }
                    else if (now - phaseStart > 65f)
                    {
                        Fail("FlightSequence in the landing scene never finished and switched its zone on");
                    }
                    break;

                // Landing's end zone loads the cabin again rather than ending the game - the same
                // check as WaitForCabin, just reached from the other direction.
                case Phase.WaitForReturnToCabin:
                    if (active == FlightLayout.CabinScene && Player() != null && now - phaseStart > 2.5f)
                    {
                        Capture("5_back_in_cabin");
                        Debug.Log("[Playtest] Landed and back in the cabin");
                        Finish();
                    }
                    else if (now - phaseStart > 15f)
                    {
                        Fail("Pressed the end-of-flight zone, but the cabin scene never reloaded");
                    }
                    break;
            }
        }

        /// <summary>True once a zone's Interactable has switched on and the player - already standing in it - is showing its prompt.</summary>
        static bool PromptReady()
        {
            var hud = PromptHUD.Instance;
            return hud != null && hud.CurrentPrompt != null;
        }

        static void Next(Phase p, float now)
        {
            phase = p;
            phaseStart = now;
            waypoint = 0;
            walking = false;
        }

        static PlayerController Player()
        {
            return Object.FindFirstObjectByType<PlayerController>();
        }

        /// <summary>
        /// Switches on the current scene's testing-only flight autopilot (see
        /// FlightSequence.autoFlyForTesting) so a fully-manual flight scene still reaches its
        /// finish condition without a keyboard. Called once, right when scene 3 or 4 loads.
        /// </summary>
        static void StartAutoFly()
        {
            var seq = Object.FindFirstObjectByType<FlightSequence>();
            if (seq == null)
            {
                Fail("Reached the flight scene but it has no FlightSequence to fly it");
                return;
            }

            seq.autoFlyForTesting = true;
        }

        /// <summary>Walks the route one point at a time. Returns true once the last point is reached.</summary>
        static bool Walk(Vector3[] route, string label, float now)
        {
            if (waypoint >= route.Length) return true;

            var player = Player();
            if (player == null) return false;

            if (!walking)
            {
                player.WalkTo(route[waypoint]);
                walking = true;
                stepStart = now;
            }
            else if (!player.IsWalkingToTarget)
            {
                Capture(label + "_waypoint" + waypoint);
                waypoint++;
                walking = false;
            }
            else if (now - stepStart > StuckSeconds)
            {
                Fail("Player got stuck walking to " + route[waypoint] + " - it is at " + player.transform.position +
                     ". Something solid is in the way.");
            }

            return false;
        }

        static bool UseZone(string what)
        {
            foreach (var zone in Object.FindObjectsByType<Interactable>(FindObjectsSortMode.None))
            {
                if (!zone.PlayerInside) continue;

                zone.Use();
                return true;
            }

            Fail("Reached the end of the route but the player is not inside the " + what + " zone");
            return false;
        }

        static void Capture(string label)
        {
            var cam = Camera.main;
            if (cam == null) return;

            var rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32) { antiAliasing = 4 };
            var prevTarget = cam.targetTexture;
            cam.targetTexture = rt;
            cam.Render();

            var prevActive = RenderTexture.active;
            RenderTexture.active = rt;
            var shot = new Texture2D(1280, 720, TextureFormat.RGB24, false);
            shot.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0);
            shot.Apply();
            RenderTexture.active = prevActive;
            cam.targetTexture = prevTarget;

            File.WriteAllBytes(Path.Combine(OutputDir, label + ".png"), shot.EncodeToPNG());
            Object.DestroyImmediate(shot);
            rt.Release();
            Object.DestroyImmediate(rt);

            Debug.Log("[Playtest] Captured " + label + " in '" + SceneManager.GetActiveScene().name + "'");
        }

        static void Fail(string reason)
        {
            errors.Add(reason);
            Finish();
        }

        static void Finish()
        {
            if (finished) return;
            finished = true;

            foreach (string scene in BuildAll.Scenes)
                if (!scenesSeen.Contains(scene))
                    errors.Add("Scene never became active: '" + scene + "'");

            EditorApplication.update -= Tick;
            Application.logMessageReceived -= OnLog;

            if (errors.Count > 0)
            {
                Debug.Log("[Playtest] FAILED with " + errors.Count + " problem(s):");
                foreach (string e in errors) Debug.Log("[Playtest]   " + e);
            }
            else
            {
                Debug.Log("[Playtest] PASSED - boarded, flew, landed, and reached the end of the flight, no errors.");
            }

            EditorApplication.ExitPlaymode();
            if (batch) EditorApplication.Exit(errors.Count > 0 ? 1 : 0);
        }
    }
}
