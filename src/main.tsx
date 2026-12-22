import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
// The whole-app looks' type (only the files a look uses are fetched, when it is on screen).
import "@fontsource/fragment-mono/400.css";
import "@fontsource-variable/inter-tight";
import "@fontsource-variable/inter";
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource-variable/outfit";
import "@fontsource-variable/urbanist";
import "@fontsource-variable/doto";
import "@fontsource-variable/newsreader";
import "./looks.css";
import { App } from "./App";
import { nextCameraN, twin, useTwin } from "./sim/store";
import { tellParentOnUse } from "./lib/embed";
import { askLuna } from "./hud/luna-chat";
import * as climate from "./sim/climate-field";
import { useXray } from "./sim/xray";
import { lookFrom } from "./hud/ViewCube";

tellParentOnUse();

// Handy for scripted walkthroughs and screenshots: window.twin().select("V2", { fly: true })
(window as unknown as { twin: typeof twin }).twin = twin;
// Ask from a script, e.g. window.askLuna("Status of TANK-B"): the twin scans what the answer is about.
(window as unknown as { askLuna: typeof askLuna }).askLuna = askLuna;
// Frame any box for scripted shots and benches: window.lunaFrame([x, y, z], [w, h, d], { azimuth, polar }?) in radians.
(window as unknown as { lunaFrame: (t: [number, number, number], e: [number, number, number], a?: { azimuth: number; polar: number }) => void }).lunaFrame = (target, extent, angle) =>
  useTwin.setState({ camera: { target, extent, angle, n: nextCameraN() } });

// Read the climate field from a script: window.lunaClimate.spread(twin().sim, "G2", "rh").
(window as unknown as { lunaClimate: typeof climate }).lunaClimate = climate;

// Ghost / isolate / hide and the view cube's faces from a script: window.lunaXray.getState().set("ghost"), window.lunaLookFrom("n").
(window as unknown as { lunaXray: typeof useXray }).lunaXray = useXray;
(window as unknown as { lunaLookFrom: typeof lookFrom }).lunaLookFrom = lookFrom;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
