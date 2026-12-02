import { useEffect, useState } from "react";
import { COMPACT_W, isCompact, isTablet, TABLET_MAX, twin } from "@/sim/store";

/** HUD geometry the camera rig frames around (px). */
export const HUD = {
  top: 208,
  bottom: 220,
  left: 64,
  right: 412,
};

/** Right panel width at a viewport width: 320 below 1440, 360 to 1535, 392 from 2xl. */
export function rightPanelWidth(width: number) {
  return width >= 1536 ? 392 : width >= 1440 ? 360 : 320;
}

/** Insets for a given viewport width: the compact laptop HUD leaves the 3D far more room. */
export function hudInsets(width: number) {
  // Exec "Today" view: headline and KPIs top-left, action cards on the right, nothing below.
  if (twin().exec) return { top: isCompact(width) ? 250 : 300, bottom: 64, left: 24, right: (width >= 1440 ? 400 : 380) + 24 };
  // Tablet: the panel is a bottom sheet on the right; docked low, it frees the whole width.
  if (isTablet(width)) return { top: 140, bottom: 84, left: 72, right: twin().sheet === "peek" ? 24 : 428 };
  const right = rightPanelWidth(width) + 20;
  if (!isCompact(width)) return { ...HUD, right };
  const dock = twin().dock;
  return { top: 140, bottom: dock.batch || dock.table ? 220 : 128, left: 64, right };
}

/** True below 1440 px wide; follows window resizes. */
export function useCompact() {
  const query = `(max-width: ${COMPACT_W - 1}px)`;
  const [compact, setCompact] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setCompact(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return compact;
}

/** iPad-landscape widths (900–1279 px); follows window resizes. */
export function useTablet() {
  const query = `(min-width: 900px) and (max-width: ${TABLET_MAX - 1}px)`;
  const [tablet, setTablet] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setTablet(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return tablet;
}
