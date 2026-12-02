import { useEffect, useState } from "react";
import { hudInsets } from "@/lib/hud";
import { useTwin } from "@/sim/store";

/** `?vignette=off` turns it off (for comparisons and very slow GPUs). */
const enabled = typeof window === "undefined" || new URLSearchParams(window.location.search).get("vignette") !== "off";

/**
 * Depth-of-field style vignette over the 3D canvas: the edges soften (a light
 * blur) and wash toward the canvas colour, so the eye settles on the middle of
 * the free area between the HUD panels. It sits under the HUD and the spatial
 * tags, so nothing you read is blurred. Colours come from the theme tokens.
 */
export function Vignette() {
  // Re-centre when the HUD around the free area changes.
  useTwin((s) => [s.exec, s.focusMode, s.panelCollapsed, s.sheet, s.dock.batch, s.dock.table].join());
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  if (!enabled) return null;

  const hud = hudInsets(size.w);
  const cx = (hud.left + size.w - hud.right) / 2;
  const cy = (hud.top + size.h - hud.bottom) / 2;
  // The clear ellipse covers the free area with room to spare; the soft falloff runs out past the panels.
  const rx = Math.max(360, (size.w - hud.left - hud.right) * 0.62);
  const ry = Math.max(260, (size.h - hud.top - hud.bottom) * 0.72);
  const shape = `ellipse ${rx}px ${ry}px at ${cx}px ${cy}px`;
  const mask = `radial-gradient(${shape}, transparent 55%, rgba(0,0,0,0.55) 80%, #000 115%)`;
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <div className="absolute inset-0 vignette-blur" style={{ maskImage: mask, WebkitMaskImage: mask }} />
      <div className="absolute inset-0" style={{ background: `radial-gradient(${shape}, transparent 50%, var(--vignette-tint) 125%)` }} />
    </div>
  );
}
