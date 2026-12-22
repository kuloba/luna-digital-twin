import { useEffect, useState } from "react";
import { COMPACT_W, isCompact, isTablet, TABLET_MAX, twin } from "@/sim/store";
import { currentLook } from "./theme";
import { ATLAS_TL, ATLAS_TOP, ATLAS_W, useAtlasUi } from "@/hud/atlas-ui";
import { lunaPlace, stage } from "@/hud/luna-stage";
import { useTimelineUi } from "@/hud/timeline-ui";

/** HUD geometry the camera rig frames around (px). */
export const HUD = {
  top: 176,
  bottom: 220,
  left: 64,
  right: 412,
};

/** Right panel width at a viewport width: 320 below 1440, 360 to 1535, 392 from 2xl. */
export function rightPanelWidth(width: number) {
  // The panel's width follows the window (CSS media queries), not the canvas, which the nav panel narrows.
  width = vw(width);
  return width >= 1536 ? 392 : width >= 1440 ? 360 : 320;
}

/** Granite runs the twin edge to edge: the canvas fills the window, under the floating top bar and the full-width timeline. */
export const isGraphite2 = () => typeof document !== "undefined" && document.documentElement.dataset.lookSkin === "graphite2";
/** Granite: the top bar's offset and height, the timeline's height (matches --tb in looks.css) and the side margin of the floating panels. */
export const G2 = { top: 12, bar: 64, tb: 78, side: 12 };

/** The left nav panel's width when it pushes the app over (matches --nav-w in index.css). */
export const NAV_W = 248;

/** How far the open nav panel pushes the app (px): 0 when it's shut. */
export const navOffset = () => (typeof document !== "undefined" && document.documentElement.dataset.nav !== undefined ? NAV_W : 0);

/**
 * The canvas runs on under the nav panel (the twin shows round its card), so it is wider than the
 * pushed app by navOffset(). Scene code frames with the HUD insets plus the nav on the left, so the
 * framed content still lands in the app's free area, clear of the panel.
 */
export function withNav<T extends { left: number }>(ins: T): T {
  const n = navOffset();
  return n ? { ...ins, left: ins.left + n } : ins;
}

/** True while the nav panel is open (watches :root[data-nav]). */
export function useNavOpen() {
  const [open, setOpen] = useState(() => navOffset() > 0);
  useEffect(() => {
    const m = new MutationObserver(() => setOpen(navOffset() > 0));
    m.observe(document.documentElement, { attributes: true, attributeFilter: ["data-nav"] });
    return () => m.disconnect();
  }, []);
  return open;
}

/** The app's box (px, viewport coords): the left nav panel pushes it right and narrows it. */
export function appBox() {
  const el = typeof document === "undefined" ? null : document.querySelector<HTMLElement>("[data-app]");
  if (!el) return { left: 0, width: typeof window === "undefined" ? 1600 : window.innerWidth };
  const r = el.getBoundingClientRect();
  return { left: r.left, width: r.width };
}

/** The window's width for breakpoints (the CSS media queries read the window, not the narrowed app). */
const vw = (fallback: number) => (typeof window === "undefined" ? fallback : window.innerWidth);

/** The time bar's height (px); matches --tb in index.css. */
export const TIMEBAR_H = 80;

/** The icon rail's (and the folded right panel's) width. */
export const RAIL_W = 46;

/** Width the right panel takes on screen, folded or not (desktop). */
export function rightDockWidth(width: number, collapsed = twin().panelCollapsed) {
  return collapsed ? RAIL_W : rightPanelWidth(width);
}

/** Today's insets: the decisions stack on the right; the campus gets everything else. */
export function todayInsets(width: number) {
  width = vw(width);
  return { top: 96, bottom: 72, left: 40, right: (width >= 1440 ? 400 : 380) + 32 };
}

/** Bottom of the ask line and its suggestions in Ember and Halo (src/hud/dock.tsx LookHero): the campus is framed below it. */
export const HERO_BOTTOM = 304;

/** Insets for a given viewport width: the compact laptop HUD leaves the 3D far more room. */
export function hudInsets(width: number) {
  const st = twin();
  // Breakpoints follow the window, as the CSS does; the left nav panel only narrows the app.
  width = vw(width);
  // Today: the brief and decisions stack on the right; the campus gets everything else.
  if (st.exec) return todayInsets(width);
  // Full screen (focus mode): only the top bar and time bar remain.
  // Granite's canvas runs on under the timeline, so its bottom inset carries the timeline's height.
  if (st.focusMode) return { top: 80, bottom: 84 + (isGraphite2() ? G2.tb : 0), left: 24, right: 24 };
  // Tablet: the panel is a bottom sheet on the right; docked low, it frees the whole width.
  // (Granite has no sheet: its panel stays full height, so it frames as on a desktop.)
  if (isTablet(width) && !isGraphite2()) return { top: 140, bottom: 84, left: 72, right: st.sheet === "peek" ? 24 : 428 };
  const right = rightDockWidth(width) + 20;
  // The whole-app looks move the panels around (src/looks.css); the camera frames the space they leave.
  const look = currentLook();
  const docks = st.dock.batch || st.dock.table;
  if (look === "scan") return { top: 84, bottom: 64 + (docks ? 230 : 40), left: 72, right: rightDockWidth(width) + 28 };
  // Ember, Halo, Pulse: timeline and ask line over the top, the dock along the bottom (folded, only its pill row).
  // The panel can collapse upward to its card (top right, under its tabs) or its tabs alone; only then is the right edge free.
  // Granite: the canvas fills the window (edge to edge, on under the timeline); the ask line sits higher, the panel is wider.
  if (look === "ember" && isGraphite2())
    return {
      top: HERO_BOTTOM - 72 + G2.top,
      bottom: (st.dock.table ? 240 : 84) + G2.tb,
      left: 96 + G2.side,
      // the panel folds to a slim rail on the right, as in Classic
      right: (st.panelCollapsed ? RAIL_W + 26 : rightPanelWidth(width) + 40) + G2.side,
    };
  if (look === "ember" || look === "halo" || look === "pulse") return { top: look === "pulse" ? 262 : HERO_BOTTOM, bottom: st.dock.table ? 290 : 100, left: 104, right: st.rpMode !== "bar" ? rightPanelWidth(width) + 48 : 84 };
  if (look === "field") return { top: 56 + 84 + 28, bottom: 72 + (docks ? 230 : 28), left: (width >= 1440 ? 208 : 184) + 28, right: rightDockWidth(width) + 28 };
  // Atlas: the layers panel on the left, the canvas controls beside the info panel on the right, the mode pill below.
  // Luna over the canvas: her card takes the foot of it, and a conversation folds the panels. In the side panel, the foot is free.
  if (st.skin === "atlas") {
    const l = stage();
    return {
      top: ATLAS_TOP + 20 + (useTimelineUi.getState().open ? ATLAS_TL : 0),
      bottom: lunaPlace() === "canvas" ? Math.max(l.sheetH, 60) + 44 : 40,
      left: useAtlasUi.getState().open && !l.foldL ? ATLAS_W + 44 : 88,
      right: rightDockWidth(width, st.panelCollapsed || l.foldR) + 92,
    };
  }
  // Classic has no KPI cards over the twin: only the top bar and its 16 px gap sit above it.
  if (classicHud()) return { top: 96, bottom: isCompact(width) ? (docks ? 220 : 128) : HUD.bottom, left: 64, right };
  if (!isCompact(width)) return { ...HUD, right };
  return { top: 140, bottom: st.dock.batch || st.dock.table ? 220 : 128, left: 64, right };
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


/** Classic: the colour-only default skin, which drops the KPI cards (src/hud/KpiStrip.tsx), so the rail and framing move up. */
export function classicHud() {
  // Studio keeps Classic's layout without the KPI cards.
  return (twin().skin === "classic" || twin().skin === "studio" || twin().skin === "atlas") && currentLook() === "none";
}
