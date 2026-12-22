import { create } from "zustand";
import type { PageId } from "@/studio/registry";
import type { TabKey } from "./ZoneTable";

/* Atlas's own UI state: whether the layers panel is open, which mode the pill at the foot of the canvas
   is on, and which list of that mode the panel shows. The panel's state is remembered. */
const KEY = "luna.atlas";

export type AtlasMode = "crop" | "climate" | "ops";
/** The dock's pages grouped into three modes, each a few lists in the layers panel. */
export const ATLAS_MODES: { id: AtlasMode; label: string; tabs: TabKey[] }[] = [
  { id: "crop", label: "Crop", tabs: ["rows", "towers", "forecast"] },
  { id: "climate", label: "Climate", tabs: ["climate", "tanks"] },
  { id: "ops", label: "Operations", tabs: ["robots", "quality", "dispatch"] },
];
export const modeOfTab = (t: TabKey): AtlasMode => ATLAS_MODES.find((m) => m.tabs.includes(t))?.id ?? "crop";

/** The layers panel's width (px; matches --atlas-lp in looks.css); the camera frames right of it (src/lib/hud.ts). */
export const ATLAS_W = 336;
/** Where everything under the docked top bar hangs from (matches --atlas-top in looks.css). */
export const ATLAS_TOP = 68;
/** The timeline's row under the top bar, gap included (matches --tl-h in looks.css); 0 when it is folded. */
export const ATLAS_TL = 76;

/**
 * The third level, after mode and list: what the list (and the twin) is looking at. Rows read through
 * crop vision's lenses, towers and climate through the heat map's metrics. Lists without one have none.
 */
export type AtlasFocus = "ripeness" | "yield" | "pests" | "growth" | "days" | "temp" | "rh" | "vpd" | "co2" | "ppfd";
export const ATLAS_FOCI: Partial<Record<TabKey, { id: AtlasFocus; label: string }[]>> = {
  rows: [
    { id: "ripeness", label: "Ripeness" },
    { id: "yield", label: "Yield" },
    { id: "pests", label: "Pests" },
    { id: "growth", label: "Height" },
  ],
  towers: [
    { id: "days", label: "Cycle" },
    { id: "temp", label: "Air" },
    { id: "rh", label: "Humidity" },
    { id: "ppfd", label: "Light" },
  ],
  climate: [
    { id: "temp", label: "Air" },
    { id: "rh", label: "Humidity" },
    { id: "vpd", label: "VPD" },
    { id: "co2", label: "CO₂" },
    { id: "ppfd", label: "Light" },
  ],
};
export const focusOf = (tab: TabKey, f: Partial<Record<TabKey, AtlasFocus>>): AtlasFocus | undefined => f[tab] ?? ATLAS_FOCI[tab]?.[0].id;

/** The full Studio page a list (and its focus) opens: the link in the panel's foot. */
export function pageFor(tab: TabKey, focus?: AtlasFocus): PageId {
  switch (tab) {
    case "rows":
      return focus === "yield" ? "yield" : focus === "pests" ? "ipm" : "crops";
    case "towers":
      return "crops";
    case "forecast":
      return "yield";
    case "climate":
      return "recipes";
    case "tanks":
      return "irrigation";
    case "robots":
      return "equipment";
    case "quality":
      return "tasks";
    case "dispatch":
      return "dispatch";
  }
}

type Saved = { open: boolean; mode: AtlasMode; tab: Record<AtlasMode, TabKey>; focus: Partial<Record<TabKey, AtlasFocus>> };
const DEFAULTS: Saved = { open: true, mode: "crop", tab: { crop: "rows", climate: "climate", ops: "robots" }, focus: {} };
const saved = ((): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v ? { ...DEFAULTS, ...v, tab: { ...DEFAULTS.tab, ...v.tab }, focus: { ...v.focus } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
})();

type AtlasUi = Saved & {
  setOpen: (v: boolean) => void;
  setMode: (m: AtlasMode) => void;
  setTab: (t: TabKey) => void;
  setFocus: (t: TabKey, f: AtlasFocus) => void;
};

const persist = (s: Saved) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ open: s.open, mode: s.mode, tab: s.tab, focus: s.focus }));
  } catch {
    /* private mode */
  }
};

export const useAtlasUi = create<AtlasUi>((set, get) => ({
  ...saved,
  setOpen: (open) => (set({ open }), persist(get())),
  // Picking a mode opens the panel on it.
  setMode: (mode) => (set({ mode, open: true }), persist(get())),
  setTab: (t) => {
    const mode = modeOfTab(t);
    set({ mode, open: true, tab: { ...get().tab, [mode]: t } });
    persist(get());
  },
  setFocus: (t, f) => (set({ focus: { ...get().focus, [t]: f } }), persist(get())),
}));
