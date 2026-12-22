import type { AssetStatus, BatchHealth, CropType, Severity } from "@/sim/types";
import { BUILT_IN, CLASSIC, isDockLook, LOOK_VARS, LOOKS, loadCustomSkins, lookPalette, lookVars, mix, SKIN_VARS, type LookId, type SkinSpec } from "./skins";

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
  /** Luna reading the twin: her amber, a step deeper than her pins so it holds on the pale floor. */
  lunaScan: "#f29a1e",
  slateBlue: "#4f6d8f",
  /** Selection: a saturated blue that holds up against crops, LEDs and the pale floor. */
  select: "#2563eb",
  /** Places (zones, campus) outline in grey: faint on hover, a medium grey for the zone you're in. Objects use `select` blue. */
  placeHover: "#939fad",
  placeSelect: "#5f6b7b",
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
  lunaScan: "#fcb858",
  glassEdge: "#5d87a3",
  placeHover: "#66768a",
  placeSelect: "#a6b3c4",
};

export type Theme = "light" | "dark";

let dark = false;
export const isDark = () => dark;
/** The skin on screen (Classic sets nothing). */
let skin: SkinSpec = CLASSIC;
export const currentSkin = () => skin;
/** The whole-app look on screen ("none" for colour-only skins). */
export const currentLook = (): LookId => skin.look ?? "none";
/** Where `shade` pulls light neutrals in the dark: the classic blueprint navy, or the skin's own near-black. */
let shadeTo = "#18222e";
const mixCache = new Map<string, string>();
/**
 * Pulls a light facility colour down into the dark blueprint (k = how far).
 * Light theme returns the colour untouched; state colours never go through this.
 */
export function shade(hex: string, k = 0.86, toward = shadeTo) {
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

/** Every skin the user can pick: the built-ins, then the ones LUNA drafted for them. */
export function allSkins(): SkinSpec[] {
  return [...BUILT_IN, ...LOOKS, ...loadCustomSkins()];
}
export function skinById(id: string): SkinSpec | undefined {
  return allSkins().find((s) => s.id === id);
}

/** What a first-time visitor sees: the original Graphite look (not Granite). ?skin= and a saved pick still win. */
export const DEFAULT_SKIN = "graphite";

export function initialSkin(): string {
  if (typeof window === "undefined") return DEFAULT_SKIN;
  const q = new URLSearchParams(window.location.search).get("skin");
  let id = q && skinById(q) ? q : DEFAULT_SKIN;
  if (!q) {
    try {
      const saved = localStorage.getItem("luna-twin:skin");
      if (saved && skinById(saved)) id = saved;
    } catch {
      /* private mode */
    }
  }
  return id;
}

export function initialTheme(): Theme {
  if (typeof window === "undefined") return "light";
  const q = new URLSearchParams(window.location.search).get("theme");
  const sk = skinById(initialSkin()) ?? CLASSIC;
  // With no ?theme and nothing saved, a look opens in its own mode (Graphite is dark).
  let t: Theme = q === "dark" || q === "light" ? q : sk.look && sk.mode ? sk.mode : "light";
  if (!q) {
    try {
      const saved = localStorage.getItem("luna-twin:theme");
      if (saved === "dark" || saved === "light") t = saved;
    } catch {
      /* private mode */
    }
  }
  applyTheme(t, sk);
  return t;
}

/**
 * Swaps the scene palette in place (scene components read C as they mount) and flips the HUD tokens.
 * A skin other than Classic re-tints both from its few numbers (see skins.ts).
 */
export function applyTheme(t: Theme, s: SkinSpec = skin) {
  dark = t === "dark";
  skin = s;
  const base = dark ? DARK : LIGHT;
  const tinted = s.id === "classic" ? undefined : lookPalette(s, t);
  shadeTo = tinted?.shadeTo ?? "#18222e";
  mixCache.clear();
  if (tinted) {
    const { shadeTo: _, ...pal } = tinted;
    Object.assign(C, base, pal);
  } else Object.assign(C, base);
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = t;
  root.dataset.skin = s.id === "classic" ? "classic" : "custom";
  root.dataset.slab = s.id !== "classic" && s.slab ? "on" : "off";
  root.dataset.look = s.look ?? "none";
  // The exact skin, for skins with their own CSS (Studio).
  root.dataset.skinId = s.id;
  // A look can come in more than one palette (Ember and Eleven): looks.css keys the palette on this.
  if (s.look) root.dataset.lookSkin = s.id;
  else delete root.dataset.lookSkin;
  // Ember, Halo and Pulse share one structure (top timeline, context card, one bottom dock); looks.css keys it on data-dock.
  if (isDockLook(s.look ?? "none")) root.dataset.dock = "on";
  else delete root.dataset.dock;
  for (const k of SKIN_VARS) root.style.removeProperty(k);
  for (const k of LOOK_VARS) root.style.removeProperty(k);
  if (s.id !== "classic") for (const [k, v] of Object.entries(lookVars(s, t))) root.style.setProperty(k, v);
}

/** Status dots and marks. Every caller uses these as CSS (style or SVG fill, and an HTML overlay in the scene), never in three.js, so the theme tokens are used and the dark look follows. */
export const statusColor: Record<AssetStatus, string> = {
  OK: "var(--color-ok)",
  ACTIVE: "var(--color-ok)",
  IDLE: "#8d9aa9",
  WATCH: "var(--color-warn)",
  ALERT: "var(--color-crit)",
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

/** The OpenStreetMap context in a skin: the same map, pulled toward the skin's ground so it reads as one palette. */
export function tintContext<T extends Record<string, string>>(pal: T): T {
  if (skin.id === "classic") return pal;
  // The low-poly trees and blocks keep most of their own colour, so the model still reads on the darkest skins.
  const pull: Record<string, number> = { water: 0.4, green: 0.4, tree: 0.25, building: 0.3 };
  return Object.fromEntries(Object.entries(pal).map(([k, v]) => [k, mix(v, C.ground, pull[k] ?? 0.6)])) as T;
}
