import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { nextCameraN, twin, useTwin } from "./sim/store";
import { tellParentOnUse } from "./lib/embed";

tellParentOnUse();

// Handy for scripted walkthroughs and screenshots: window.twin().select("V2", { fly: true })
(window as unknown as { twin: typeof twin }).twin = twin;
// Frame any box for scripted shots and benches: window.lunaFrame([x, y, z], [w, h, d]).
(window as unknown as { lunaFrame: (t: [number, number, number], e: [number, number, number]) => void }).lunaFrame = (target, extent) =>
  useTwin.setState({ camera: { target, extent, n: nextCameraN() } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
