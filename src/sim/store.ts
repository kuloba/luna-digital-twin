import { create } from "zustand";
import { amrPose, approve, step, trigger } from "./engine";
import { ZONE_BY_ID } from "./layout";
import { createInitialState } from "./seed";
import { stockDeliveryFor, travel } from "./timetravel";
import type { PageLink } from "./luna";
import type { FeedEvent, MetricKey, SimState, Vec3, ZoneId } from "./types";

export type Sheet = "peek" | "half" | "full";

/** iPad-landscape widths (900–1279 px): bottom-sheet panel, bigger touch targets. */
export const TABLET_MAX = 1280;
export function isTablet(width = typeof window === "undefined" ? 1600 : window.innerWidth) {
  return width >= 900 && width < TABLET_MAX;
}

export interface Pin {
  assetId: string;
  key: MetricKey;
}
const MAX_PINS = 6;
function loadPins(): Pin[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem("luna-twin:pins") : null;
    const v = raw ? (JSON.parse(raw) as Pin[]) : [];
    return Array.isArray(v) ? v.filter((p) => p && typeof p.assetId === "string" && typeof p.key === "string").slice(-MAX_PINS) : [];
  } catch {
    return [];
  }
}
function savePins(pins: Pin[]) {
  try {
    localStorage.setItem("luna-twin:pins", JSON.stringify(pins));
  } catch {
    /* private mode */
  }
}
import { clockNow } from "@/lib/clock";
import { useOps } from "@/studio/ops";
import { PREVIEW } from "@/lib/embed";
import { applyTheme, currentSkin, initialTheme, skinById, type Theme } from "@/lib/theme";
import { CLASSIC, loadCustomSkins, saveCustomSkins, type SkinSpec } from "@/lib/skins";
import { dockLeads, loadTool, loadToolSettings, saveTool, saveToolSettings, settingsOf, toolRegion, TOOLS, type ToolKey, type ToolSettings, type ToolSettingsMap } from "./tools";

export type Role = "GROWER" | "MANAGER";
export type HeatLayer = "vpd" | "temp" | "rh" | "co2" | "ppfd" | null;
export type RightPanel = "brief" | "inspector" | "luna";
export type CvLens = "ripeness" | "yield" | "pests" | "growth";
/** The crop vision lenses, shared by the canvas's Crop vision card and the row panel. */
export const CV_LENSES: { key: CvLens; label: string; hint: string }[] = [
  { key: "ripeness", label: "Ripeness", hint: "Every fruit coloured by what the camera saw" },
  { key: "yield", label: "Yield", hint: "kg/m² ready to pick in the next 7 days" },
  { key: "pests", label: "Pests", hint: "Hotspots flagged by PestScout" },
  { key: "growth", label: "Growth", hint: "Head height vs. the 3.15 m target" },
];

export interface CameraRequest {
  /** Centre of the framed region. */
  target: Vec3;
  /** Width × depth × height of the region to frame. */
  extent: Vec3;
  /** Monotonic id so repeated requests for the same target still fire. */
  n: number;
  /**
   * How to get there. "crane": the slow, settling move from Today down into the cockpit.
   */
  style?: "crane";
  /**
   * Go back to the view's standard angle. Without it, a flight keeps whatever
   * rotation and tilt the user has given the camera and only re-frames.
   */
  resetAngle?: boolean;
  /** An exact camera to return to (a saved view), instead of framing the region. */
  pose?: CameraPose;
  /** Look from this exact heading and tilt (radians): the view cube's faces and the Views menu. */
  angle?: { azimuth: number; polar: number };
}

/** Where the camera is, exactly: enough to put it back. */
export interface CameraPose {
  position: Vec3;
  target: Vec3;
  zoom: number;
  /** Focal offset (the framed region shifted into the free area between panels). */
  offset: Vec3;
}

export interface ChatEntity {
  kind: "asset" | "batch" | "zone" | "alert";
  id: string;
}

/** What Luna is reading while she answers: one or more objects (blue) or a place (grey). The twin plays a scan over it. */
export interface LunaTarget {
  kind: "asset" | "zone";
  ids: string[];
  /** Ask counter: a later ask replaces the target, and only its own finish clears it. */
  n: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "luna";
  text: string;
  /** Characters revealed so far (typing effect). */
  shown?: number;
  /** Optional action card attached to a Luna reply. */
  alertId?: string;
  /** Optional link to the page Luna's answer is about. */
  page?: PageLink;
  /** Luna's own note when she closes or reopens a thread. */
  system?: boolean;
  at: number;
}

interface UiState {
  /** What the twin shows: the live state, or the moment the time bar points at. Every view reads this. */
  sim: SimState;
  /** The live simulation, whatever the time bar shows. Actions write here. */
  live: SimState;
  running: boolean;
  role: Role;
  selectedId?: string;
  hoveredId?: string;
  batchId: string;
  /** The batch was the last thing picked (tracker, ⌘K, a chip): the Ask Luna bar talks about it. */
  batchPicked: boolean;
  focus: ZoneId | "SITE";
  camera: CameraRequest;
  layers: { labels: boolean; heat: HeatLayer; flows: boolean; trace: boolean };
  cvLens: CvLens;
  /** Time scrubber: days from now being viewed (negative = history, positive = forecast). */
  viewDays: number;
  /** Calendar range the scrubber spans, in days from now. */
  viewRange: [number, number];
  plantId?: string;
  rightPanel: RightPanel;
  searchOpen: boolean;
  chat: ChatMessage[];
  /** Luna is composing an answer about this: the twin shows a scan on it until the answer finishes. */
  lunaTarget?: LunaTarget;
  tour: { active: boolean; step: number };
  operator: string;
  /** The 3D scene has drawn its first full frame. */
  sceneReady: boolean;
  /** The first-visit card is showing. */
  welcomeOpen: boolean;
  /** Exec "Today" view: the campus from above with the brief and today's decisions. */
  exec: boolean;
  /** Light for the office, dark for a control-room wall. */
  theme: Theme;
  /** The look on top of light/dark: Classic, Dune, or one LUNA drafted (see skins.ts). */
  skin: string;
  /** Looks LUNA drafted from the user's words. */
  customSkins: SkinSpec[];
  /** Tablet layout: the right panel is a bottom sheet at one of three heights. */
  sheet: Sheet;
  /** Metrics pinned onto the 3D as floating cards. */
  pins: Pin[];
  /** A metric being dragged toward the twin (drives the drop hint). */
  dragPin?: Pin & { label: string };
  /** Bottom panels: open, or folded to their tab bars (laptop widths start folded). */
  dock: { batch: boolean; table: boolean };
  /** Focus mode: every dock hides so the twin runs full-bleed above the time bar. */
  focusMode: boolean;
  /** 3D: the low isometric default. 2D: flat plan view straight down. */
  camView: "3d" | "2d";
  /** Today's own 3D/2D view: it opens flat, top-down, independent of the cockpit's. */
  todayView: "3d" | "2d";
  /** Crop vision card open: the glasshouse lens and its legend. Opens with the glasshouse, closes when you leave it. */
  cropVision: boolean;
  /** Desktop right panel folded to a slim icon strip. */
  panelCollapsed: boolean;
  /** Dock looks (Ember, Halo, Pulse): the panel full height, folded down to its context card at the dock's height, or to a bar. */
  rpMode: "full" | "card" | "bar";
  /** Dock looks: the tool open in the dock. The dock leads; the twin follows it. */
  dockTool: ToolKey;
  /** Each tool's settings as the person left them (its overlays, whether it flies). */
  toolSettings: ToolSettingsMap;

  tick(): void;
  /** Pick a dock tool: its page, its overlays, and (if its settings say so) a flight to its place. */
  openTool(k: ToolKey, opts?: { fly?: boolean }): void;
  /** Change one of a tool's settings; the open tool's overlays follow at once. */
  setToolSetting(k: ToolKey, patch: Partial<ToolSettings>): void;
  select(id?: string, opts?: { fly?: boolean }): void;
  /** A click on something in the 3D: from the whole site it steps into that thing's zone, inside a zone it selects. */
  pick(id: string): void;
  hover(id?: string): void;
  selectBatch(id: string, opts?: { trace?: boolean; fly?: boolean }): void;
  flyToZone(zone: ZoneId | "SITE"): void;
  /** Change which zone the HUD is about without moving the camera (the camera followed the user there). */
  setFocus(zone: ZoneId | "SITE"): void;
  flyToAsset(id: string): void;
  /** Frame one glasshouse plant close up. */
  flyToPlant(plantId: string): void;
  setRole(role: Role): void;
  setLayer<K extends keyof UiState["layers"]>(k: K, v: UiState["layers"][K]): void;
  setRightPanel(p: RightPanel): void;
  setCvLens(l: CvLens): void;
  setViewDays(d: number): void;
  setViewRange(r: [number, number]): void;
  selectPlant(plantId: string, rowId: string): void;
  setSearchOpen(v: boolean): void;
  approveAlert(alertId: string): void;
  triggerIncident(id: string, headStart?: number): void;
  recallAmr(id: string): void;
  pushChat(m: Omit<ChatMessage, "id" | "at">): string;
  updateChat(id: string, patch: Partial<ChatMessage>): void;
  clearChat(): void;
  /** Show a saved conversation (a Luna thread) in the Ask Luna panel. */
  setChat(chat: ChatMessage[]): void;
  setTour(t: Partial<UiState["tour"]>): void;
  setRunning(v: boolean): void;
  setDock(d: Partial<UiState["dock"]>): void;
  setFocusMode(v: boolean): void;
  setCamView(v: "3d" | "2d"): void;
  setTodayView(v: "3d" | "2d"): void;
  setPanelCollapsed(v: boolean): void;
  setRpMode(v: "full" | "card" | "bar"): void;
  /** Open crop vision (flies to the glasshouse) or close it (back to the whole campus if you were there for it). */
  setCropVision(v: boolean): void;
  setExec(v: boolean): void;
  /** From Today, crane down into the cockpit over a zone (or the whole campus). */
  land(zone: ZoneId | "SITE"): void;
  setTheme(t: Theme): void;
  setSkin(id: string): void;
  addCustomSkin(s: SkinSpec): void;
  removeCustomSkin(id: string): void;
  setSheet(s: Sheet): void;
  pin(p: Pin): void;
  unpin(p: Pin): void;
  setDragPin(p?: Pin & { label: string }): void;
  /** Record an operator decision that isn't an alert approval (e.g. "reorder-stock-b"), with a feed line. */
  takeAction(key: string, feedText: string, assetId?: string): void;
  reset(): void;
}

/** Laptop widths (below 1440 px) get the compact HUD: slim KPI strip, folded bottom panels, narrower right panel. */
export const COMPACT_W = 1440;
export function isCompact(width = typeof window === "undefined" ? 1600 : window.innerWidth) {
  return width < COMPACT_W;
}

let cameraN = 1;
/** A fresh id for a camera request made outside the store (saved views). */
export const nextCameraN = () => cameraN++;
/** Re-asks for the camera request in hand (Barrie keeps its own framing). */
const set_barrie_camera = () => useTwin.setState((st) => ({ camera: { ...st.camera, angle: undefined, n: cameraN++ } }));
let chatN = 1;

export const SITE_VIEW: CameraRequest = { target: [0, 0, -6], extent: [112, 4, 78], n: 0 };

const OPERATORS: Record<Role, string> = {
  GROWER: "Adam Greenberg · Head Grower",
  MANAGER: "Dev Okafor · Facility Manager",
};

/** The state to show for a point on the time bar. */
const viewOf = (live: SimState, viewDays: number) => (viewModeOf(viewDays) === "live" ? live : travel(live, viewDays, clockNow()));

/** Who is viewing, kept across visits in this browser. */
const ROLE_KEY = "luna-twin:role";
function loadRole(): Role {
  try {
    return globalThis.localStorage?.getItem(ROLE_KEY) === "MANAGER" ? "MANAGER" : "GROWER";
  } catch {
    return "GROWER";
  }
}

/**
 * Operator decisions (the Stock B order and the like) are kept for the demo day, the same way the
 * operations store keeps its changes. Only the decisions and their feed lines are saved.
 */
const ACTIONS_KEY = "luna.actions.v1";
const dayKeyOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

function withSavedActions(base: SimState): SimState {
  try {
    const raw = globalThis.localStorage?.getItem(ACTIONS_KEY);
    if (!raw) return base;
    const o = JSON.parse(raw) as { v?: unknown; day?: unknown; actions?: unknown; feed?: unknown };
    if (o.v !== 1 || o.day !== dayKeyOf(clockNow())) return base;
    const saved = (o.actions && typeof o.actions === "object" ? o.actions : {}) as Record<string, unknown>;
    const actions: Record<string, number> = {};
    for (const [k, v] of Object.entries(saved)) if (typeof v === "number" && Number.isFinite(v)) actions[k] = v;
    if (!Object.keys(actions).length) return base;
    const feed = (Array.isArray(o.feed) ? o.feed : []).filter((f: unknown): f is FeedEvent => {
      const e = f as FeedEvent;
      return !!e && typeof e.id === "string" && e.id.startsWith("act-") && typeof e.at === "number" && typeof e.text === "string" && typeof e.tone === "string";
    });
    return { ...base, actions: { ...base.actions, ...actions }, feed: [...feed, ...base.feed].slice(0, 40) };
  } catch {
    return base;
  }
}

function saveActions(live: SimState) {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    const actions = live.actions ?? {};
    if (!Object.keys(actions).length) {
      ls.removeItem(ACTIONS_KEY);
      return;
    }
    ls.setItem(ACTIONS_KEY, JSON.stringify({ v: 1, day: dayKeyOf(clockNow()), actions, feed: live.feed.filter((f) => f.id.startsWith("act-")) }));
  } catch {
    /* private mode: the order lasts for this visit */
  }
}

const startRole = loadRole();
const initial = withSavedActions(createInitialState());

export const useTwin = create<UiState>((set, get) => ({
  sim: initial,
  live: initial,
  running: true,
  role: startRole,
  selectedId: undefined,
  hoveredId: undefined,
  batchId: "LET-1124",
  batchPicked: false,
  focus: "SITE",
  camera: SITE_VIEW,
  layers: { labels: true, heat: null, flows: false, trace: false },
  cvLens: "ripeness",
  viewDays: 0,
  viewRange: [-14, 14],
  plantId: undefined,
  rightPanel: "brief",
  searchOpen: false,
  chat: [],
  lunaTarget: undefined,
  tour: { active: false, step: 0 },
  operator: OPERATORS[startRole],
  sceneReady: false,
  welcomeOpen: false,
  // ?sites was the retired Sites view: old links land on Today, the view it used to descend into.
  exec: typeof window !== "undefined" && /[?&](today|sites)(=|&|$)/.test(window.location.search),
  theme: initialTheme(),
  skin: currentSkin().id,
  customSkins: loadCustomSkins(),
  sheet: "half",
  pins: loadPins(),
  dragPin: undefined,
  dock: { batch: !isCompact(), table: !isCompact() },
  dockTool: typeof window !== "undefined" ? loadTool() : "batch",
  toolSettings: typeof window !== "undefined" ? loadToolSettings() : {},
  focusMode: PREVIEW,
  camView: "3d",
  todayView: "2d",
  cropVision: false,
  panelCollapsed: false,
  rpMode: "full",

  tick() {
    if (!get().running) return;
    set((st) => {
      const live = step(st.live);
      // Off live the moment on screen barely moves; refresh it every 10 s rather than every tick.
      if (viewModeOf(st.viewDays) !== "live" && live.tick % 10 !== 0) return { live, sim: { ...st.sim, tick: live.tick } };
      return { live, sim: viewOf(live, st.viewDays) };
    });
  },

  select(id, opts) {
    if (get().batchPicked) set({ batchPicked: false });
    if (id !== get().selectedId && !id?.startsWith(get().plantId?.slice(0, 6) ?? "~")) set({ plantId: undefined });
    if (!id) {
      set({ selectedId: undefined, rightPanel: get().rightPanel === "inspector" ? "brief" : get().rightPanel });
      return;
    }
    const asset = get().sim.assets[id];
    if (!asset) return;
    set({ selectedId: id, rightPanel: "inspector" });
    if (isTablet() && get().sheet === "peek") set({ sheet: "half" });
    if (asset.batchId && get().sim.batches[asset.batchId]) set({ batchId: asset.batchId });
    if (opts?.fly) get().flyToAsset(id);
  },

  pick(id) {
    const a = get().sim.assets[id];
    if (a && get().exec && ZONE_BY_ID[a.zoneId]) return get().land(a.zoneId);
    if (a && get().focus === "SITE" && ZONE_BY_ID[a.zoneId]) return get().flyToZone(a.zoneId);
    get().select(id);
  },

  hover(id) {
    if (get().hoveredId !== id) set({ hoveredId: id });
  },

  selectBatch(id, opts) {
    if (!get().sim.batches[id]) return;
    set((st) => ({ batchId: id, layers: { ...st.layers, trace: opts?.trace ?? st.layers.trace } }));
    if (opts?.fly) {
      const b = get().sim.batches[id];
      const visit = b.route.find((v) => v.status === "ACTIVE") ?? b.route[b.route.length - 1];
      const assetId = visit.assetIds.find((a) => get().sim.assets[a]);
      if (assetId) get().select(assetId, { fly: true });
    }
    set({ batchPicked: true });
  },

  flyToZone(zone) {
    if (get().batchPicked) set({ batchPicked: false });
    // Going somewhere on purpose shows that place's brief, unless an asset is still open in the inspector.
    const panel = get().rightPanel === "inspector" && !get().selectedId ? "brief" : get().rightPanel;
    if (zone === "SITE") {
      set({ focus: "SITE", rightPanel: panel, cropVision: keepVision(get().cropVision, "SITE"), camera: { ...SITE_VIEW, n: cameraN++ } });
      return;
    }
    const [x0, z0, x1, z1] = ZONE_BY_ID[zone].bounds;
    set({ focus: zone, rightPanel: panel, cropVision: keepVision(get().cropVision, zone), camera: { target: [(x0 + x1) / 2, 0, (z0 + z1) / 2], extent: [x1 - x0, ZONE_BY_ID[zone].wallHeight, z1 - z0], n: cameraN++ } });
  },

  setFocus(zone) {
    if (get().focus !== zone) set({ focus: zone, cropVision: keepVision(get().cropVision, zone) });
  },

  setCropVision(v) {
    // In the dock looks crop vision belongs to the open tool: V or the lens strip just change that tool's lens.
    if (dockLeads()) {
      const t = get().dockTool;
      if (!TOOLS[t].lenses) return v ? get().openTool("rows") : undefined;
      return get().setToolSetting(t, { lens: v ? get().cvLens : null });
    }
    // Crop vision opens only when asked for (its button, V, or a lens); stepping into the glasshouse leaves it as it was.
    if (v) {
      if (get().focus !== "GH") get().flyToZone("GH");
      return set({ cropVision: true });
    }
    // Closing the lens only hides the crop overlay: the glasshouse stays in focus.
    set({ cropVision: false });
  },

  flyToAsset(id) {
    const sim = get().sim;
    const a = sim.assets[id];
    if (!a) return;
    const [w, h, d] = a.size;
    const r = sim.amrs[id];
    if (r) {
      // Robots move: frame where the robot is now, not its charge pad.
      const p = amrPose(r, sim.lastTickAt, clockNow());
      set({ focus: a.zoneId, cropVision: keepVision(get().cropVision, a.zoneId), camera: { target: [p.x, 0.5, p.z], extent: [30, 2, 22], n: cameraN++ } });
      return;
    }
    // Frame the asset with its surroundings, never tighter than ~26 m.
    const span = Math.max(26, Math.max(w, d) * 1.5);
    set({ focus: a.zoneId, cropVision: keepVision(get().cropVision, a.zoneId), camera: { target: [a.position[0], a.position[1] + h / 2, a.position[2]], extent: [span, Math.min(h, 6), span * 0.75], n: cameraN++ } });
  },

  flyToPlant(plantId) {
    const comp = get().sim.cv[plantId.slice(0, 2)];
    const p = comp?.plants[plantId];
    if (!p) return;
    set({ focus: "GH", cropVision: true, camera: { target: [p.x, 1.6, p.z], extent: [17, 3.6, 13], n: cameraN++ } });
  },

  setRole(role) {
    try {
      globalThis.localStorage?.setItem(ROLE_KEY, role);
    } catch {
      /* private mode: kept for this visit only */
    }
    set({ role, operator: OPERATORS[role] });
  },

  setLayer(k, v) {
    // In the dock looks the heat map, flows and trace are the open tool's: changing one changes that tool's settings.
    if (dockLeads() && (k === "heat" || k === "flows" || k === "trace")) {
      const t = get().dockTool;
      if (k === "heat" && v && !TOOLS[t].heats?.includes(v as never)) {
        get().setToolSetting("climate", { heat: v as ToolSettings["heat"] });
        return get().openTool("climate");
      }
      return get().setToolSetting(t, { [k]: v } as Partial<ToolSettings>);
    }
    set((st) => ({ layers: { ...st.layers, [k]: v } }));
  },

  setRightPanel(p) {
    set({ rightPanel: p });
  },

  setCvLens(l) {
    if (dockLeads()) {
      const t = get().dockTool;
      if (!TOOLS[t].lenses) get().openTool(TOOLS.rows.lenses!.includes(l) && l !== "yield" ? "rows" : "forecast", { fly: true });
      return get().setToolSetting(get().dockTool, { lens: l });
    }
    // Picking a lens is asking to see it.
    set({ cvLens: l, cropVision: true });
  },

  setViewDays(d) {
    const [a, b] = get().viewRange;
    const viewDays = Math.max(a, Math.min(b, d));
    if (viewDays === get().viewDays) return;
    set({ viewDays, sim: viewOf(get().live, viewDays) });
  },

  setViewRange(r) {
    const viewDays = Math.max(r[0], Math.min(r[1], get().viewDays));
    // Zooming the bar changes only the range: skip rebuilding the view when the moment stays put.
    if (viewDays === get().viewDays) return set({ viewRange: r });
    set({ viewRange: r, viewDays, sim: viewOf(get().live, viewDays) });
  },

  selectPlant(plantId, rowId) {
    set({ plantId });
    get().select(rowId);
  },

  setSearchOpen(v) {
    set({ searchOpen: v });
  },

  approveAlert(alertId) {
    set((st) => {
      const live = approve(st.live, alertId, st.operator);
      return { live, sim: viewOf(live, st.viewDays) };
    });
  },

  triggerIncident(id, headStart = 0) {
    set((st) => {
      const live = trigger(st.live, id, headStart);
      return { live, sim: viewOf(live, st.viewDays) };
    });
  },

  recallAmr(id) {
    set((st) => {
      const r = st.live.amrs[id];
      if (!r || r.recall) return {};
      const live = { ...st.live, amrs: { ...st.live.amrs, [id]: { ...r, recall: true } } };
      return { live, sim: viewOf(live, st.viewDays) };
    });
  },

  pushChat(m) {
    const id = `c${chatN++}`;
    set((st) => ({ chat: [...st.chat, { ...m, id, at: clockNow() }] }));
    return id;
  },

  updateChat(id, patch) {
    set((st) => ({ chat: st.chat.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  },

  clearChat() {
    set({ chat: [] });
  },

  setChat(chat) {
    set({ chat });
  },

  setTour(t) {
    set((st) => ({ tour: { ...st.tour, ...t } }));
  },

  setRunning(v) {
    set({ running: v });
  },

  setSheet(sheet) {
    const was = get().sheet;
    set({ sheet });
    // The camera frames around the sheet: re-frame when it docks or undocks.
    if ((was === "peek") === (sheet === "peek")) return;
    reframe();
  },

  pin(p) {
    const pins = [...get().pins.filter((x) => !(x.assetId === p.assetId && x.key === p.key)), p].slice(-MAX_PINS);
    savePins(pins);
    set({ pins, dragPin: undefined });
  },

  unpin(p) {
    const pins = get().pins.filter((x) => !(x.assetId === p.assetId && x.key === p.key));
    savePins(pins);
    set({ pins });
  },

  setDragPin(p) {
    set({ dragPin: p });
  },

  setSkin(id) {
    const s = skinById(id) ?? CLASSIC;
    if (s.id === get().skin) return;
    applyTheme(get().theme, s);
    try {
      localStorage.setItem("luna-twin:skin", s.id);
    } catch {
      /* private mode */
    }
    set({ skin: s.id });
  },

  addCustomSkin(s) {
    const customSkins = [...get().customSkins.filter((x) => x.id !== s.id), s].slice(-8);
    saveCustomSkins(customSkins);
    set({ customSkins });
  },

  removeCustomSkin(id) {
    const customSkins = get().customSkins.filter((x) => x.id !== id);
    saveCustomSkins(customSkins);
    set({ customSkins });
    if (get().skin === id) get().setSkin("dune");
  },

  setTheme(t) {
    if (t === get().theme) return;
    applyTheme(t);
    try {
      localStorage.setItem("luna-twin:theme", t);
    } catch {
      /* private mode */
    }
    set({ theme: t });
  },

  land(zone) {
    set({ exec: false });
    get().flyToZone(zone);
    set((st) => ({ camera: { ...st.camera, angle: undefined, style: "crane" } }));
  },

  setExec(v) {
    set({ exec: v });
    if (v) {
      get().select(undefined);
      get().setLayer("heat", null);
      get().setViewDays(0);
      get().flyToZone("SITE");
    }
  },

  takeAction(key, feedText, assetId) {
    if (get().live.actions?.[key]) return;
    const at = clockNow();
    set((st) => {
      const live: SimState = {
        ...st.live,
        actions: { ...st.live.actions, [key]: at },
        feed: [{ id: `act-${key}`, at, tone: "positive" as const, text: feedText, assetId }, ...st.live.feed].slice(0, 40),
      };
      return { live, sim: viewOf(live, st.viewDays) };
    });
    saveActions(get().live);
    // The Stock B delivery is a task only once it is ordered, at the time the order brings it in.
    if (key === "reorder-stock-b") {
      useOps.getState().addTask({ title: "Receive stock B delivery at TANK-B", kind: "maintenance", target: "TANK-B", crew: "technical", assignee: "dev", dueAt: stockDeliveryFor(at), estMin: 30, source: "plan" });
    }
  },

  openTool(k, opts) {
    const st = get();
    saveTool(k);
    const s = settingsOf(k, st.toolSettings);
    const spec = TOOLS[k];
    set((x) => ({
      dockTool: k,
      dock: { ...x.dock, table: true },
      layers: { ...x.layers, heat: s.heat ?? null, flows: !!s.flows, trace: !!s.trace },
      cvLens: s.lens ?? x.cvLens,
      cropVision: !!s.lens,
    }));
    if (!(opts?.fly ?? s.fly)) return;
    // A selection in another place lets go, so the panel speaks for the tool's place.
    const sel = st.selectedId ? st.sim.assets[st.selectedId] : undefined;
    const region = toolRegion(k);
    const keep = sel && (spec.frame === "SITE" || spec.frame.includes(sel.zoneId));
    set({
      focus: spec.focus,
      ...(keep ? {} : { selectedId: undefined, plantId: undefined, rightPanel: st.rightPanel === "inspector" ? "brief" : st.rightPanel }),
      camera: region ? { ...region, n: cameraN++ } : { ...SITE_VIEW, n: cameraN++ },
    });
  },

  setToolSetting(k, patch) {
    const toolSettings = { ...get().toolSettings, [k]: { ...(get().toolSettings[k] ?? {}), ...patch } };
    saveToolSettings(toolSettings);
    set({ toolSettings });
    if (get().dockTool !== k) return;
    const s = settingsOf(k, toolSettings);
    set((x) => ({ layers: { ...x.layers, heat: s.heat ?? null, flows: !!s.flows, trace: !!s.trace }, cvLens: s.lens ?? x.cvLens, cropVision: !!s.lens }));
  },

  setDock(d) {
    const was = get().dock;
    set((st) => ({ dock: { ...st.dock, ...d } }));
    // Opening or folding the dock changes the space the camera frames into: re-frame what's in view.
    if ((d.table !== undefined && d.table !== was.table) || (d.batch !== undefined && d.batch !== was.batch)) reframe();
  },

  setCamView(v) {
    // Asking for the view you're already in squares the camera back up to its standard angle.
    if (get().camView === v) return set((st) => ({ camera: { ...st.camera, style: undefined, angle: undefined, resetAngle: true, n: cameraN++ } }));
    // A view cube face is a one-off: switching views goes back to the view's own angle.
    set((st) => ({ camView: v, camera: st.camera.angle ? { ...st.camera, angle: undefined, n: cameraN++ } : st.camera }));
  },

  setTodayView(v) {
    if (get().todayView === v) return set((st) => ({ camera: { ...st.camera, style: undefined, angle: undefined, resetAngle: true, n: cameraN++ } }));
    set({ todayView: v });
  },

  setFocusMode(v) {
    if (get().focusMode === v) return;
    set({ focusMode: v });
    reframe();
  },

  setPanelCollapsed(v) {
    if (get().panelCollapsed === v) return;
    set({ panelCollapsed: v });
    reframe();
  },

  setRpMode(v) {
    if (get().rpMode === v) return;
    set({ rpMode: v });
    reframe();
  },

  reset() {
    const live = createInitialState();
    savePins([]);
    saveActions(live);
    set({ live, sim: live, viewDays: 0, selectedId: undefined, batchId: "LET-1124", chat: [], pins: [], camera: { ...SITE_VIEW, n: cameraN++ }, focus: "SITE" });
    useOps.getState().reset();
  },
}));

/** Where the time bar is: live, replaying history, or showing the forecast. */
export type ViewMode = "live" | "history" | "forecast";
export const viewModeOf = (viewDays: number): ViewMode => (Math.abs(viewDays) < 0.02 ? "live" : viewDays < 0 ? "history" : "forecast");
export const useViewMode = () => useTwin((s) => viewModeOf(s.viewDays));

/** Read the latest state without subscribing (for useFrame loops). */
export const twin = () => useTwin.getState();

/** The HUD around the twin changed shape: frame the same thing again inside the new space. */
/** Crop vision outside the glasshouse: in the dock looks it stays with the tool that turned it on; otherwise leaving the glasshouse closes it. */
function keepVision(v: boolean, zone: ZoneId | "SITE") {
  return dockLeads() ? v : zone === "GH" && v;
}

export function reframe() {
  const st = useTwin.getState();
  // Barrie frames itself (src/barrie/store.ts); Kent's panels opening or folding don't move it.
  if (typeof document !== "undefined" && document.documentElement.dataset.site === "barrie") return set_barrie_camera();
  if (st.selectedId) st.flyToAsset(st.selectedId);
  else st.flyToZone(st.focus);
}
