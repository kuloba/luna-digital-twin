import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { skinById } from "@/lib/theme";
import { cameraNav } from "@/scene/navigation";
import { ZONE_BY_ID, ZONES } from "./layout";
import { nextCameraN, SITE_VIEW, twin, useTwin, type CameraPose, type CameraRequest, type CvLens, type RightPanel } from "./store";
import { useStructures, type Hidden } from "./structures";
import type { Severity, ZoneId } from "./types";
import { dockLeads, saveTool, saveToolSettings, TOOLS, type ToolKey, type ToolSettingsMap } from "./tools";

/**
 * Saved views: the console exactly as the user set it up (camera, 2D/3D,
 * layers, selection, crop vision lens, time bar, panels, theme), kept on this
 * device and brought back in one click, a shortcut, or automatically by a
 * trigger the user defines.
 */

/** "sites" is the retired Sites view: views saved there now open Today. */
export type Where = "today" | "cockpit" | "sites";

export interface ViewState {
  where: Where;
  camView: "3d" | "2d";
  todayView: "3d" | "2d";
  /** Exact camera. Missing on the starter views, which frame their place instead. */
  pose?: CameraPose;
  focus: ZoneId | "SITE";
  selectedId?: string;
  plantId?: string;
  batchId?: string;
  layers: { labels: boolean; heat: "vpd" | "temp" | "rh" | "co2" | "ppfd" | null; flows: boolean; trace: boolean };
  /** Structures taken out to see the plants. Missing on older views: all shown. */
  hidden?: Hidden;
  cvLens: CvLens;
  cropVision: boolean;
  /** Days from now on the time bar, kept relative: "two days ago" stays two days ago tomorrow. */
  viewDays: number;
  viewRange: [number, number];
  rightPanel: RightPanel;
  dock: { batch: boolean; table: boolean };
  focusMode: boolean;
  panelCollapsed: boolean;
  /** The look it brings with it. Left out, the view keeps whatever look is on. */
  theme?: "light" | "dark";
  skin?: string;
  /** Dock looks: the tool open in the dock, and every tool's settings as they were. */
  tool?: ToolKey;
  tools?: ToolSettingsMap;
}

export type ViewTrigger =
  | { kind: "alert"; severity: Severity | "ANY"; zone: ZoneId | "ANY" }
  | { kind: "time"; at: string }
  | { kind: "place"; zone: ZoneId }
  | { kind: "open" };

export interface SavedView {
  id: string;
  name: string;
  createdAt: number;
  thumb?: string;
  state: ViewState;
  trigger?: ViewTrigger;
}

/** What happened when a view was brought back, for the toast. */
export interface Applied {
  view: SavedView;
  /** A trigger switched it on (its description), rather than the user. */
  by?: string;
  /** Things the view asked for that are no longer there. */
  missing: string[];
  /** The console as it was, for Undo. */
  before: ViewState;
  at: number;
}

const KEY = "luna-twin:views";
const MAX = 12;

const BASE = {
  camView: "3d" as const,
  todayView: "2d" as const,
  layers: { labels: true, heat: null, flows: false, trace: false },
  cvLens: "ripeness" as const,
  cropVision: false,
  viewDays: 0,
  viewRange: [-14, 14] as [number, number],
  rightPanel: "brief" as const,
  dock: { batch: true, table: true },
  focusMode: false,
  panelCollapsed: false,
};

/** Three to start from, so the menu shows what views are for. Thumbnails ship in /public/views. */
const STARTERS: SavedView[] = [
  {
    id: "v-morning",
    name: "Morning walk",
    createdAt: 0,
    thumb: "/views/morning.jpg",
    state: { ...BASE, where: "today", focus: "SITE", theme: "light", skin: "dune" },
    trigger: { kind: "time", at: "06:30" },
  },
  {
    id: "v-ripeness",
    name: "Glasshouse ripeness",
    createdAt: 1,
    thumb: "/views/ripeness.jpg",
    state: { ...BASE, where: "cockpit", focus: "GH", cropVision: true, cvLens: "ripeness" },
  },
  {
    id: "v-night",
    name: "Night watch",
    createdAt: 2,
    thumb: "/views/night.jpg",
    state: { ...BASE, where: "cockpit", focus: "SITE", layers: { ...BASE.layers, heat: "vpd" }, viewDays: -1, theme: "dark", skin: "dune" },
    trigger: { kind: "alert", severity: "CRITICAL", zone: "ANY" },
  },
];

function load(): SavedView[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw === null) return STARTERS;
    const v = JSON.parse(raw) as SavedView[];
    return Array.isArray(v) ? v.filter((x) => x && typeof x.id === "string" && x.state).slice(0, MAX) : STARTERS;
  } catch {
    return STARTERS;
  }
}
function persist(views: SavedView[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(views));
  } catch {
    // Out of room: keep the views, drop the pictures.
    try {
      localStorage.setItem(KEY, JSON.stringify(views.map((v) => (v.thumb?.startsWith("data:") ? { ...v, thumb: undefined } : v))));
    } catch {
      /* private mode */
    }
  }
}

interface ViewsState {
  views: SavedView[];
  /** The view on screen, until the user changes something it set. */
  activeId?: string;
  last?: Applied;
  /** The menu is open. */
  open: boolean;
  setOpen(v: boolean): void;
  save(name?: string): SavedView | undefined;
  apply(id: string, by?: string): Applied | undefined;
  undo(): void;
  rename(id: string, name: string): void;
  remove(id: string): void;
  setTrigger(id: string, t?: ViewTrigger): void;
  /** Replace a view's contents with the console as it is now. */
  update(id: string): void;
  dismiss(): void;
}

export const useViews = create<ViewsState>((set, get) => ({
  views: load(),
  activeId: undefined,
  last: undefined,
  open: false,

  setOpen(v) {
    set({ open: v });
  },

  save(name) {
    const state = capture();
    const view: SavedView = { id: `v-${Date.now().toString(36)}`, name: name?.trim() || autoName(state), createdAt: Date.now(), thumb: cameraNav.thumbnail?.(), state };
    const views = [view, ...get().views].slice(0, MAX);
    persist(views);
    set({ views, activeId: view.id });
    return view;
  },

  apply(id, by) {
    const view = get().views.find((v) => v.id === id);
    if (!view) return;
    const before = capture();
    const missing = restore(view.state);
    const applied: Applied = { view, by, missing, before, at: Date.now() };
    set({ activeId: id, last: applied });
    // A starter view without a picture gets one once the camera has arrived.
    if (!view.thumb && view.state.where !== "sites") window.setTimeout(() => fillThumb(id), 2200);
    return applied;
  },

  undo() {
    const last = get().last;
    if (!last) return;
    restore(last.before);
    set({ last: undefined, activeId: undefined });
  },

  rename(id, name) {
    const views = get().views.map((v) => (v.id === id ? { ...v, name: name.trim() || v.name } : v));
    persist(views);
    set({ views });
  },

  remove(id) {
    const views = get().views.filter((v) => v.id !== id);
    persist(views);
    set({ views, activeId: get().activeId === id ? undefined : get().activeId });
  },

  setTrigger(id, t) {
    const views = get().views.map((v) => (v.id === id ? { ...v, trigger: t } : v));
    persist(views);
    set({ views });
  },

  update(id) {
    const state = capture();
    const views = get().views.map((v) => (v.id === id ? { ...v, state, thumb: cameraNav.thumbnail?.() ?? v.thumb } : v));
    persist(views);
    set({ views, activeId: id });
  },

  dismiss() {
    set({ last: undefined });
  },
}));

function fillThumb(id: string) {
  const thumb = cameraNav.thumbnail?.();
  if (!thumb) return;
  const st = useViews.getState();
  const views = st.views.map((v) => (v.id === id && !v.thumb ? { ...v, thumb } : v));
  persist(views);
  useViews.setState({ views });
}

/** The console as it is now. */
export function capture(): ViewState {
  const s = twin();
  return {
    where: s.exec ? "today" : "cockpit",
    camView: s.camView,
    todayView: s.todayView,
    pose: cameraNav.pose?.(),
    focus: s.focus,
    selectedId: s.selectedId,
    plantId: s.plantId,
    batchId: s.batchId,
    layers: { ...s.layers },
    hidden: { ...useStructures.getState().hidden },
    cvLens: s.cvLens,
    cropVision: s.cropVision,
    viewDays: Math.round(s.viewDays * 100) / 100,
    viewRange: [...s.viewRange],
    rightPanel: s.rightPanel === "luna" ? "brief" : s.rightPanel,
    dock: { ...s.dock },
    focusMode: s.focusMode,
    panelCollapsed: s.panelCollapsed,
    theme: s.theme,
    skin: s.skin,
    tool: s.dockTool,
    tools: JSON.parse(JSON.stringify(s.toolSettings)) as ToolSettingsMap,
  };
}

function regionOf(zone: ZoneId | "SITE"): Pick<CameraRequest, "target" | "extent"> {
  if (zone === "SITE" || !ZONE_BY_ID[zone]) return { target: SITE_VIEW.target, extent: SITE_VIEW.extent };
  const z = ZONE_BY_ID[zone];
  const [x0, z0, x1, z1] = z.bounds;
  return { target: [(x0 + x1) / 2, 0, (z0 + z1) / 2], extent: [x1 - x0, z.wallHeight, z1 - z0] };
}

/** Put the console back as a view describes it. Returns what it asked for that is no longer there. */
export function restore(v: ViewState): string[] {
  const s = twin();
  const missing: string[] = [];
  // Theme first: the scene remounts in the new palette while the camera flies.
  if (v.skin) {
    if (skinById(v.skin)) s.setSkin(v.skin);
    else missing.push("its theme (deleted)");
  }
  if (v.theme) s.setTheme(v.theme);
  // The Sites view is gone; a view saved up there opens Today, the view it led down to.
  if (v.where === "sites") {
    s.setExec(true);
    missing.push("the Sites view (opened Today)");
    return missing;
  }
  if (s.tour.active) s.setTour({ active: false });
  const sim = s.sim;
  let selectedId = v.selectedId;
  if (selectedId && !sim.assets[selectedId]) {
    missing.push(selectedId);
    selectedId = undefined;
  }
  let plantId = v.plantId;
  if (plantId && !sim.cv[plantId.slice(0, 2)]?.plants[plantId]) {
    if (!missing.includes(plantId)) missing.push(plantId);
    plantId = undefined;
  }
  const batchId = v.batchId && sim.batches[v.batchId] ? v.batchId : s.batchId;
  if (v.batchId && !sim.batches[v.batchId]) missing.push(`batch ${v.batchId}`);
  const focus = v.focus === "SITE" || ZONE_BY_ID[v.focus] ? v.focus : "SITE";
  const rightPanel = v.rightPanel === "inspector" && !selectedId ? "brief" : v.rightPanel;
  useTwin.setState({
    exec: v.where === "today",
    camView: v.camView,
    todayView: v.todayView,
    focus,
    selectedId,
    plantId,
    batchId,
    layers: { ...v.layers },
    cvLens: v.cvLens,
    cropVision: (dockLeads() || focus === "GH") && v.cropVision,
    rightPanel,
    dock: { ...v.dock },
    focusMode: v.focusMode,
    panelCollapsed: v.panelCollapsed,
    // Older views name no tool: the overlay they show picks one.
    dockTool: v.tool && TOOLS[v.tool] ? v.tool : v.layers.heat ? "climate" : v.cropVision ? (v.cvLens === "yield" ? "forecast" : "rows") : twin().dockTool,
    ...(v.tools ? { toolSettings: v.tools } : {}),
    // A selection that has gone falls back to its place; with no pose, frame the place.
    camera: { ...regionOf(focus), pose: v.pose, resetAngle: !v.pose, n: nextCameraN() },
  });
  useStructures.setState({ hidden: { house: !!v.hidden?.house, towers: !!v.hidden?.towers } });
  saveTool(twin().dockTool);
  if (v.tools) saveToolSettings(v.tools);
  // In the dock looks the view's overlays become its tool's settings, so the dock and the twin agree.
  if (dockLeads()) {
    const t = twin().dockTool;
    twin().setToolSetting(t, {
      ...(TOOLS[t].heats || t === "climate" ? { heat: v.layers.heat } : {}),
      ...(TOOLS[t].lenses ? { lens: v.cropVision ? v.cvLens : null } : {}),
      ...(TOOLS[t].defaults.flows !== undefined ? { flows: v.layers.flows } : {}),
      ...(TOOLS[t].defaults.trace !== undefined ? { trace: v.layers.trace } : {}),
    });
  }
  // The time bar: widen the range first if the saved moment sits outside it.
  const days = v.where === "today" ? 0 : v.viewDays;
  const range: [number, number] = [Math.min(v.viewRange[0], days), Math.max(v.viewRange[1], days)];
  twin().setViewRange(range);
  twin().setViewDays(days);
  return missing;
}

/** A name from what is on screen: "Glasshouse · Ripeness", "Cold Chain · Replay −2 d". */
export function autoName(v: ViewState): string {
  if (v.where === "sites") return "Today";
  const place = v.selectedId ?? (v.focus === "SITE" ? (v.where === "today" ? "Today" : "Campus") : ZONE_BY_ID[v.focus]?.short ?? v.focus);
  const bits = [place];
  if (v.cropVision) bits.push(v.cvLens[0].toUpperCase() + v.cvLens.slice(1));
  else if (v.layers.heat) bits.push(v.layers.heat.toUpperCase());
  if (v.viewDays < -0.02) bits.push(`Replay ${fmtDays(v.viewDays)}`);
  else if (v.viewDays > 0.02) bits.push(`Forecast ${fmtDays(v.viewDays)}`);
  return bits.slice(0, 2).join(" · ");
}

const fmtDays = (d: number) => {
  const a = Math.abs(d);
  const s = d < 0 ? "−" : "+";
  return a < 1 ? `${s}${Math.round(a * 24)} h` : `${s}${Math.round(a * 10) / 10} d`;
};

/** One line under a view's name: where, how it looks, when. */
export function describe(v: ViewState): string {
  if (v.where === "sites") return "Today (was Sites)";
  const parts = [v.where === "today" ? "Today" : v.focus === "SITE" ? "Campus" : ZONE_BY_ID[v.focus]?.short ?? v.focus];
  parts.push((v.where === "today" ? v.todayView : v.camView).toUpperCase());
  if (v.cropVision) parts.push(v.cvLens[0].toUpperCase() + v.cvLens.slice(1));
  if (v.layers.heat) parts.push(`${v.layers.heat.toUpperCase()} map`);
  if (v.viewDays < -0.02) parts.push(`Replay ${fmtDays(v.viewDays)}`);
  else if (v.viewDays > 0.02) parts.push(`Forecast ${fmtDays(v.viewDays)}`);
  if (v.focusMode) parts.push("Full screen");
  return parts.join(" · ");
}

export function triggerLabel(t: ViewTrigger): string {
  switch (t.kind) {
    case "alert": {
      const sev = t.severity === "ANY" ? "Any alert" : t.severity === "CRITICAL" ? "Critical alert" : t.severity === "WARNING" ? "Watch alert" : "Info alert";
      return t.zone === "ANY" ? sev : `${sev} in ${ZONE_BY_ID[t.zone]?.short ?? t.zone}`;
    }
    case "time":
      return `Daily at ${t.at}`;
    case "place":
      return `Entering ${ZONE_BY_ID[t.zone]?.short ?? t.zone}`;
    case "open":
      return "When Luna opens";
  }
}

export const TRIGGER_ZONES = ZONES.map((z) => ({ id: z.id, name: z.short }));

/** HH:MM on the twin's clock. */
export function clockHHMM(at = clockNow()) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
