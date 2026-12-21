import { create } from "zustand";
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

/** The layers panel's width (px); the camera frames right of it (src/lib/hud.ts). */
export const ATLAS_W = 336;
/** The timeline's row under the top bar, gap included (matches --tl-h in looks.css); 0 when it is folded. */
export const ATLAS_TL = 68;

type Saved = { open: boolean; mode: AtlasMode; tab: Record<AtlasMode, TabKey> };
const DEFAULTS: Saved = { open: true, mode: "crop", tab: { crop: "rows", climate: "climate", ops: "robots" } };
const saved = ((): Saved => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v ? { ...DEFAULTS, ...v, tab: { ...DEFAULTS.tab, ...v.tab } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
})();

type AtlasUi = Saved & {
  setOpen: (v: boolean) => void;
  setMode: (m: AtlasMode) => void;
  setTab: (t: TabKey) => void;
};

const persist = (s: Saved) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ open: s.open, mode: s.mode, tab: s.tab }));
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
}));
