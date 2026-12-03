import type { AssetStatus, BatchHealth, CropType, Severity } from "@/sim/types";

/**
 * One palette for the 3D scene and the HUD. Blueprint neutrals carry the
 * facility; colour is reserved for state.
 */
export const C = {
  bg: "#eef1f4",
  ground: "#e6eaee",
  slab: "#f8f9fb",
  /** The campus slab: lighter than the page so the site reads as the subject. */
  campus: "#ffffff",
  slabEdge: "#c3ccd5",
  wall: "#ffffff",
  wallEdge: "#9aa8b6",
  line: "#64748b",
  ink: "#1e293b",
  steel: "#56657a",
  steelLight: "#94a3b8",
  white: "#fbfcfd",
  panel: "#f1f4f7",
  belt: "#3b4656",
  glass: "#d9ecf5",
  glassEdge: "#8fb3c7",
  led: "#ffd9f3",
  water: "#5aa9e6",
  green: "#2f9e5b",
  greenSoft: "#7cc28b",
  amber: "#e59b1a",
  red: "#dc4a3d",
  blue: "#3f7fd6",
  luna: "#fcb858",
  slateBlue: "#4f6d8f",
  /** Selection: a saturated blue that holds up against crops, LEDs and the pale floor. */
  select: "#2563eb",
  /** Places (zones, campus) outline in grey: faint on hover, a medium grey for the zone you're in. Objects use `select` blue. */
  placeHover: "#aeb8c4",
  placeSelect: "#8592a3",
};

/** Outline weights (px): places stay thin and grey; an object's hover box is thin, its selection box the full 2 px. */
export const LINE = { place: 1.5, hover: 1.25, select: 2 };

/** Control-room palette: the facility drops to a dark blueprint so state colour carries further across a room. */
const LIGHT = { ...C };
const DARK: typeof C = {
  ...LIGHT,
  bg: "#0b121b",
  ground: "#111a25",
  slab: "#1a2532",
  campus: "#222d3a",
  slabEdge: "#33445a",
  wall: "#273546",
  wallEdge: "#56697f",
  line: "#7d8ea3",
  ink: "#e6edf5",
  white: "#c9d3de",
  panel: "#2a3747",
  glass: "#2a4558",
  glassEdge: "#5d87a3",
  placeHover: "#4f5d6f",
  placeSelect: "#7e8da0",
};

export type Theme = "light" | "dark";

let dark = false;
export const isDark = () => dark;
const mixCache = new Map<string, string>();
/**
 * Pulls a light facility colour down into the dark blueprint (k = how far).
 * Light theme returns the colour untouched; state colours never go through this.
 */
export function shade(hex: string, k = 0.86, toward = "#18222e") {
  if (!dark || hex[0] !== "#" || hex.length !== 7) return hex;
  const key = `${hex}|${k}|${toward}`;
  let out = mixCache.get(key);
  if (!out) {
    const a = parseInt(hex.slice(1), 16);
    const b = parseInt(toward.slice(1), 16);
    const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k);
    out = `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, "0")}`;
    mixCache.set(key, out);
  }
  return out;
}

export function initialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  const q = new URLSearchParams(window.location.search).get("theme");
  let t: Theme = q === "dark" || q === "light" ? q : "light";
  if (!q) {
    try {
      const saved = localStorage.getItem("luna-twin:theme");
      if (saved === "dark" || saved === "light") t = saved;
    } catch {
      /* private mode */
    }
  }
  applyTheme(t);
  return t;
}

/** Swaps the scene palette in place (scene components read C as they mount) and flips the HUD tokens. */
export function applyTheme(t: Theme) {
  dark = t === "dark";
  Object.assign(C, dark ? DARK : LIGHT);
  if (typeof document !== "undefined") document.documentElement.dataset.theme = t;
}

export const statusColor: Record<AssetStatus, string> = {
  OK: C.green,
  ACTIVE: C.green,
  IDLE: "#8d9aa9",
  WATCH: C.amber,
  ALERT: C.red,
  OFFLINE: "#475569",
  CHARGING: C.blue,
};

export const statusLabel: Record<AssetStatus, string> = {
  OK: "Nominal",
  ACTIVE: "Running",
  IDLE: "Idle",
  WATCH: "Watch",
  ALERT: "Alert",
  OFFLINE: "Offline",
  CHARGING: "Charging",
};

export const severityColor: Record<Severity, string> = { INFO: C.blue, WARNING: C.amber, CRITICAL: C.red };

export const healthColor: Record<BatchHealth, string> = { HEALTHY: C.green, WATCH: C.amber, AT_RISK: C.red };
export const healthLabel: Record<BatchHealth, string> = { HEALTHY: "Healthy", WATCH: "Watch", AT_RISK: "At risk" };

export const cropColor: Record<CropType, { leaf: string; accent?: string }> = {
  LETTUCE: { leaf: "#86c35a" },
  BASIL: { leaf: "#3f9147" },
  ARUGULA: { leaf: "#5f9f3c" },
  KALE: { leaf: "#5c7f55", accent: "#7d5f8f" },
  MICROGREENS: { leaf: "#a5d46a" },
  STRAWBERRY: { leaf: "#4e9450", accent: "#e0483f" },
  TOMATO: { leaf: "#4c8f45", accent: "#e4572e" },
  CUCUMBER: { leaf: "#4a8c3f", accent: "#9cc65a" },
};

/** Tank contents, shared by the 3D tank farm and the HUD gauges. */
export const liquidColor: Record<string, string> = {
  water: "#6fb6e9",
  stockA: "#7aa7d8",
  stockB: "#8fbf7a",
  acid: "#d9b24a",
  mix: "#5fb8a6",
  drain: "#8da7b8",
  co2: "#c7d4e0",
  heat: "#e8875a",
};

/** Shade only the pale neutrals (walls, housings, floors): coloured parts keep their colour in the dark. */
export function shadeLight(hex: string, k = 0.5, toward = "#3a4757") {
  if (!dark || hex[0] !== "#" || hex.length !== 7) return hex;
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  return lum > 0.72 && sat < 0.12 ? shade(hex, k, toward) : hex;
}
