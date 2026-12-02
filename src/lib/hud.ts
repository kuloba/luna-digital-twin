import { useEffect, useState } from "react";
import { COMPACT_W, isCompact, isTablet, TABLET_MAX, twin, useTwin } from "@/sim/store";

/** HUD geometry the camera rig frames around (px): KPI strip on top, icon rail left, drawer bar below. */
export const HUD = {
  top: 140,
  bottom: 128,
  left: 78,
  right: 412,
};

/** Right panel width at a viewport width: 320 below 1440, 360 to 1535, 392 from 2xl. */
export function rightPanelWidth(width: number) {
  return width >= 1536 ? 392 : width >= 1440 ? 360 : 320;
}

/** Width the right panel takes on screen, folded or not (desktop). */
export function rightDockWidth(width: number, collapsed = twin().panelCollapsed) {
  return collapsed ? RAIL_W : rightPanelWidth(width);
}

/** The icon rail's (and the folded right panel's) width. */
export const RAIL_W = 46;
/** Height of the bottom drawer's tab bar when it is folded. */
export const DRAWER_BAR_H = 44;

/** Insets for a given viewport width: where the docks leave the twin room. */
export function hudInsets(width: number) {
  const st = twin();
  // Exec "Today" view: headline and KPIs top-left, action cards on the right, nothing below.
  if (st.exec) return { top: isCompact(width) ? 250 : 300, bottom: 64, left: 24, right: (width >= 1440 ? 400 : 380) + 24 };
  // Focus mode: only the top bar and time bar remain.
  if (st.focusMode) return { top: 80, bottom: 84, left: 24, right: 24 };
  const bottom = st.dock.table ? 290 : HUD.bottom;
  // Tablet: the panel is a bottom sheet on the right; docked low, it frees the whole width.
  if (isTablet(width)) return { top: 140, bottom, left: HUD.left, right: st.sheet === "peek" ? 24 : 428 };
  return { ...HUD, bottom, right: rightDockWidth(width) + 36 };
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

/**
 * Left and right edges (px) of the open canvas between the docks, following
 * resizes, the folded right panel and focus mode. Cards that float over the
 * twin (toasts, the tour, the welcome card) sit inside them.
 */
export function useCanvasEdges() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const collapsed = useTwin((s) => s.panelCollapsed);
  const focusMode = useTwin((s) => s.focusMode);
  const sheetPeek = useTwin((s) => s.sheet === "peek");
  if (focusMode) return { left: 16, right: 16 };
  const left = 16 + RAIL_W + 12;
  if (isTablet(w)) return { left, right: sheetPeek ? 16 : 424 };
  return { left, right: 16 + rightDockWidth(w, collapsed) + 12 };
}
