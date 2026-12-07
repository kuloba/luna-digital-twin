import { ZONE_BY_ID } from "./layout";
import type { ZoneId } from "./types";

/**
 * The dock's toolbelt. Each dock page is a tool: a package of where the camera
 * goes, which overlays it turns on, the page of data, and a few settings. The
 * dock leads and the twin follows: picking a tool frames its place and sets
 * its overlays; moving the camera or clicking in the twin never swaps it.
 *
 * Settings are kept per tool (this device) and travel with saved views, so a
 * tool can later be tuned per person or per site. `source` names what powers
 * it: the seam where a robot, a sensor partner or a climate computer plugs a
 * new tool into the belt.
 */

export type ToolKey = "batch" | "forecast" | "rows" | "towers" | "climate" | "robots" | "quality" | "dispatch" | "tanks";
export type HeatMetric = "vpd" | "temp" | "rh" | "co2" | "ppfd";
export type Lens = "ripeness" | "yield" | "pests" | "growth";

export interface ToolSettings {
  /** Picking the tool flies the camera to its place. */
  fly: boolean;
  /** Climate heat map metric, for tools that show one. */
  heat?: HeatMetric | null;
  /** Crop vision lens, for tools that show it (null: off). */
  lens?: Lens | null;
  flows?: boolean;
  trace?: boolean;
}

export interface ToolSpec {
  key: ToolKey;
  /** The places it frames. "SITE" is the whole campus. */
  frame: ZoneId[] | "SITE";
  /** What the HUD is about while the tool is open. Several places frame as the campus. */
  focus: ZoneId | "SITE";
  defaults: ToolSettings;
  /** Which settings the tool offers in its strip. */
  heats?: HeatMetric[];
  lenses?: Lens[];
  /** What powers it: data source, robot or partner. */
  source: string;
  /** A partner credited by name and logo mark in place of the source line. */
  partner?: "priva";
}

export const TOOLS: Record<ToolKey, ToolSpec> = {
  batch: { key: "batch", frame: "SITE", focus: "SITE", defaults: { fly: true, trace: true }, source: "Batch ledger · MES" },
  forecast: { key: "forecast", frame: ["GH"], focus: "GH", defaults: { fly: true, lens: "yield" }, lenses: ["yield", "ripeness"], source: "LUNA cameras · yield model" },
  rows: { key: "rows", frame: ["GH"], focus: "GH", defaults: { fly: true, lens: "ripeness" }, lenses: ["ripeness", "pests", "growth", "yield"], source: "LUNA cameras · PestScout" },
  towers: { key: "towers", frame: ["V1", "V2"], focus: "SITE", defaults: { fly: true, heat: null }, heats: ["ppfd", "temp", "rh"], source: "Rack sensors · grow lights" },
  climate: { key: "climate", frame: "SITE", focus: "SITE", defaults: { fly: true, heat: "vpd" }, heats: ["vpd", "temp", "rh", "co2", "ppfd"], source: "Priva climate computer · 1,284 sensors", partner: "priva" },
  robots: { key: "robots", frame: "SITE", focus: "SITE", defaults: { fly: true, flows: false }, source: "AMR fleet · harvest robots" },
  quality: { key: "quality", frame: ["HARV", "QA", "PACK"], focus: "SITE", defaults: { fly: true, flows: true }, source: "Line PLC · QA vision" },
  dispatch: { key: "dispatch", frame: ["COLD"], focus: "COLD", defaults: { fly: true, flows: true }, source: "Cold chain loggers · TMS" },
  tanks: { key: "tanks", frame: ["UTIL"], focus: "UTIL", defaults: { fly: true }, source: "Fertigation controller" },
};

export const HEAT_LABEL: Record<HeatMetric, string> = { vpd: "VPD", temp: "Temp", rh: "Humidity", co2: "CO₂", ppfd: "Light" };
export const LENS_LABEL: Record<Lens, string> = { ripeness: "Ripeness", yield: "Yield", pests: "Pests", growth: "Growth" };

const SETTINGS_KEY = "luna-twin:tools";
const TOOL_KEY = "luna.dock.tab";

export type ToolSettingsMap = Partial<Record<ToolKey, Partial<ToolSettings>>>;

export function loadToolSettings(): ToolSettingsMap {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") as ToolSettingsMap;
  } catch {
    return {};
  }
}

export function saveToolSettings(m: ToolSettingsMap) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(m));
  } catch {
    /* private mode */
  }
}

export function loadTool(): ToolKey {
  try {
    const k = localStorage.getItem(TOOL_KEY) as ToolKey | null;
    if (k && TOOLS[k]) return k;
  } catch {
    /* private mode */
  }
  return "batch";
}

export function saveTool(k: ToolKey) {
  try {
    localStorage.setItem(TOOL_KEY, k);
  } catch {
    /* private mode */
  }
}

/** A tool's settings: its defaults with what the person changed on top. */
export function settingsOf(k: ToolKey, m: ToolSettingsMap): ToolSettings {
  return { ...TOOLS[k].defaults, ...(m[k] ?? {}) };
}

/** The region a tool frames: the box around its places. */
export function toolRegion(k: ToolKey): { target: [number, number, number]; extent: [number, number, number] } | null {
  const f = TOOLS[k].frame;
  if (f === "SITE") return null;
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity,
    h = 0;
  for (const id of f) {
    const z = ZONE_BY_ID[id];
    if (!z) continue;
    x0 = Math.min(x0, z.bounds[0]);
    z0 = Math.min(z0, z.bounds[1]);
    x1 = Math.max(x1, z.bounds[2]);
    z1 = Math.max(z1, z.bounds[3]);
    h = Math.max(h, z.wallHeight);
  }
  return { target: [(x0 + x1) / 2, 0, (z0 + z1) / 2], extent: [x1 - x0, h, z1 - z0] };
}

/** Whether the dock leads (the dock looks), so tools own the overlays and the camera no longer picks a place. */
export function dockLeads(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.dock === "on";
}
