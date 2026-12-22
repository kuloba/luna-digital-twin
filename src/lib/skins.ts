/**
 * Skins: the look of the console, on top of light/dark mode.
 *
 * "Classic" is the original blueprint look and sets nothing. Every other skin
 * is described by a handful of numbers (an accent, the hue and chroma of its
 * neutrals, how see-through its glass is, how round its corners are) and the
 * HUD tokens and the 3D palette are derived from them, so a skin LUNA drafts
 * from a sentence runs through exactly the same code as the built-in Dune.
 */
export type Mode = "light" | "dark";

/**
 * A look goes further than a skin: it changes the app's layout, type, time
 * bar, cursor and the way the 3D twin is drawn (see src/looks.css and
 * src/lib/look.ts). "none" is every skin that only re-tints.
 */
export type LookId = "none" | "scan" | "ember" | "field" | "halo" | "pulse";

/** Looks built around the top timeline, the context card and one bottom dock (Ember and its two siblings). */
export const isDockLook = (l: LookId) => l === "ember" || l === "halo" || l === "pulse";

export interface SkinSpec {
  id: string;
  name: string;
  /** The one colour for what is selected, now, and primary. */
  accent: string;
  /** Hue (deg) the neutrals lean toward. */
  hue: number;
  /** How much colour the neutrals carry (0 grey … 0.35 strongly tinted). */
  chroma: number;
  /** Frosted-glass opacity (0.35 airy … 0.8 nearly solid). */
  glass: number;
  /** Panel corner radius in px. */
  radius: number;
  /** The right panel is a deep black slab beside the glass, as in the reference. */
  slab: boolean;
  /** Stronger ink and hairlines. */
  contrast?: "normal" | "high";
  /** Drafted from the user's words. */
  prompt?: string;
  keywords?: string[];
  custom?: boolean;
  /** Mode the request asked for, applied when it is created. */
  mode?: Mode;
  /** A whole-app look (layout, type, time bar, 3D rendering), not just colour. */
  look?: LookId;
  /** One line on what the look is for, shown in the theme menu. */
  blurb?: string;
}

export const CLASSIC: SkinSpec = { id: "classic", name: "Classic", accent: "#2563eb", hue: 214, chroma: 0.12, glass: 0.6, radius: 10, slab: false };

/** Warm translucent glass beside a deep black panel, light type, one orange-red accent. */
export const DUNE: SkinSpec = { id: "dune", name: "Dune", accent: "#f2542d", hue: 32, chroma: 0.22, glass: 0.5, radius: 18, slab: true };

/** A point-cloud scan on black: mono labels, hairline data column, a ruler for a time bar. */
export const SCAN: SkinSpec = { id: "scan", name: "Scan", accent: "#f2f2ec", hue: 80, chroma: 0.03, glass: 0.95, radius: 0, slab: false, look: "scan", mode: "dark", blurb: "Point-cloud twin, mono data column" };
/** Cinematic warm glass: big rounded cards along the bottom, the timeline up top, one orange. */
export const EMBER: SkinSpec = { id: "ember", name: "Ember", accent: "#ff6b1a", hue: 26, chroma: 0.32, glass: 0.42, radius: 26, slab: false, look: "ember", mode: "dark", blurb: "Warm cinematic glass, cards below" };
/** The daily tool: solid surfaces, labelled navigation, a shift timeline, nothing decorative. */
/** Ember's exact layout in clear late-morning light: high white sun, sky-blue accent, airy frosted glass. */
export const ELEVEN: SkinSpec = { id: "eleven", name: "Eleven", accent: "#1689f5", hue: 204, chroma: 0.22, glass: 0.42, radius: 26, slab: false, look: "ember", mode: "light", blurb: "Ember at 11 am: clear, bright, blue sky" };
/** Ember's exact layout in graphite: near-neutral greys, tight type and corners, colour kept for status alone. */
export const GRAPHITE: SkinSpec = { id: "graphite", name: "Graphite", accent: "#d4d4d8", hue: 240, chroma: 0.01, glass: 0.6, radius: 14, slab: false, look: "ember", mode: "dark", blurb: "Ember in greys: tight, focused, colour only for status" };
/** Graphite re-framed as a device: a black bezel holds the twin, a tall white panel with big corners, the timeline full width along the bottom. */
export const GRAPHITE2: SkinSpec = { id: "graphite2", name: "Granite", accent: "#18181b", hue: 240, chroma: 0.01, glass: 0.95, radius: 15, slab: false, look: "ember", mode: "light", blurb: "Graphite's greys with white panels, timeline below" };
export const FIELD: SkinSpec = { id: "field", name: "Field", accent: "#5b3fd9", hue: 214, chroma: 0.08, glass: 1, radius: 4, slab: false, look: "field", blurb: "Solid, labelled, built for the shift" };

/** Black and monotone: graphite controls, one living blue gradient that carries the state of what you look at. */
export const HALO: SkinSpec = { id: "halo", name: "Halo", accent: "#4d7cff", hue: 228, chroma: 0.02, glass: 0.86, radius: 24, slab: false, look: "halo", mode: "dark", blurb: "Black, monotone, one living gradient" };
/** Night-blue with a dot grid: dot-matrix numerals, a violet glow sheet, a lime line for now. */
export const PULSE: SkinSpec = { id: "pulse", name: "Pulse", accent: "#d4f25a", hue: 248, chroma: 0.16, glass: 0.6, radius: 28, slab: false, look: "pulse", mode: "dark", blurb: "Dot-matrix readings, violet glow" };

/**
 * Studio: a quiet reading room for the twin, after Anatomy Studio. Warm paper,
 * white cards with soft shadows, a serif for names and headlines, ink-black
 * primary buttons and one deep teal for what is selected. No KPI cards; the
 * top bar's centre switches between the twin, Reports and Compare.
 */
export const STUDIO: SkinSpec = { id: "studio", name: "Studio", accent: "#0f6b60", hue: 60, chroma: 0.04, glass: 0.86, radius: 18, slab: false, blurb: "Paper, serif names, one teal" };

/**
 * Atlas: Studio's paper, cards and serif taken all the way to the reference's layout. The twin
 * stands alone on the paper (no trees, buildings or map around the campus), a layers panel on the
 * left lists what the dock showed as simple rows with eyes, three modes sit in one pill at the
 * foot of the canvas, and the canvas controls stand beside the info panel on the right.
 */
export const ATLAS: SkinSpec = { id: "atlas", name: "Atlas", accent: "#0f6b60", hue: 60, chroma: 0.04, glass: 0.86, radius: 18, slab: false, blurb: "Layers on the left, modes below, the twin alone" };
/** Skins that share Studio's tokens, serif and 3D palette. */
export const isStudioLike = (id: string) => id === STUDIO.id || id === ATLAS.id;

export const BUILT_IN: SkinSpec[] = [DUNE, STUDIO, ATLAS, CLASSIC];
/** The whole-app looks, listed apart from the colour skins. */
export const LOOKS: SkinSpec[] = [EMBER, ELEVEN, GRAPHITE, GRAPHITE2, HALO, PULSE, SCAN, FIELD];

/* ------------------------------------------------------------------ */
/* Colour helpers                                                      */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

function hslRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
const hex = ([r, g, b]: [number, number, number]) => `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
/** A neutral at lightness l, tinted toward the skin's hue. */
export const hsl = (h: number, s: number, l: number) => hex(hslRgb(h, clamp(s), clamp(l)));
const hsla = (h: number, s: number, l: number, a: number) => {
  const [r, g, b] = hslRgb(h, clamp(s), clamp(l));
  return `rgb(${r} ${g} ${b} / ${a})`;
};
export function rgbOf(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function hueOf(h: string): { h: number; s: number; l: number } {
  const [r, g, b] = rgbOf(h).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (hh * 60 + 360) % 360, s, l };
}
export function mix(a: string, b: string, k: number) {
  const x = rgbOf(a), y = rgbOf(b);
  return hex([0, 1, 2].map((i) => Math.round(x[i] * (1 - k) + y[i] * k)) as [number, number, number]);
}
const withA = (h: string, a: number) => {
  const [r, g, b] = rgbOf(h);
  return `rgb(${r} ${g} ${b} / ${a})`;
};

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

/** Every CSS custom property a skin may set, so switching back to Classic can clear them. */
export const SKIN_VARS = [
  "--color-canvas", "--color-ink", "--color-ink-2", "--color-muted", "--color-faint", "--color-line", "--color-line-2",
  "--color-panel", "--color-panel-2", "--color-panel-3", "--color-panel-4",
  "--color-select", "--color-select-ink", "--color-select-soft", "--color-select-line",
  "--color-solid", "--color-solid-hover", "--color-on-solid", "--color-place",
  "--radius-panel", "--radius-control", "--radius-xl", "--radius-md",
  "--shadow-panel", "--shadow-control",
  "--sk-glass-a", "--sk-glass-b", "--sk-control", "--sk-tag",
  "--slab-bg", "--slab-ink", "--slab-ink-2", "--slab-muted", "--slab-faint", "--slab-line", "--slab-line-2",
  "--slab-panel", "--slab-panel-2", "--slab-panel-3", "--slab-panel-4", "--slab-select-soft", "--slab-select-line", "--slab-select-ink",
  "--tb-night", "--tb-past", "--tb-past-edge",
  "--color-hist", "--color-hist-ink", "--color-hist-soft", "--color-hist-line", "--color-frame-forecast",
] as const;

/** Replay's colour: well away from the accent on the wheel. */
const histHue = (accentHue: number) => (accentHue > 150 && accentHue < 280 ? 28 : 212);

export function skinVars(s: SkinSpec, mode: Mode): Record<string, string> {
  const h = s.hue;
  const c = s.chroma;
  const hi = s.contrast === "high";
  const acc = s.accent;
  const a = hueOf(acc);
  const accInk = mode === "light" ? hsl(a.h, Math.min(0.85, a.s), Math.min(0.42, a.l * 0.82)) : hsl(a.h, Math.min(0.9, a.s), Math.max(0.7, a.l + 0.12));
  const g = s.glass;
  const r = s.radius;
  const v: Record<string, string> = {
    "--radius-panel": `${r}px`,
    "--radius-control": `${Math.round(r * 0.6)}px`,
    "--radius-xl": `${Math.round(r * 0.75)}px`,
    "--radius-md": `${Math.round(r * 0.4)}px`,
    "--color-select": acc,
    "--color-select-ink": accInk,
    "--color-frame-forecast": acc,
    // Replay steps out of the accent's way: a cool, recorded-looking slate (the accent now carries forecast and selection).
    "--color-hist": hsl(histHue(a.h), 0.42, mode === "light" ? 0.5 : 0.62),
    "--color-hist-ink": hsl(histHue(a.h), 0.5, mode === "light" ? 0.36 : 0.74),
    "--color-hist-soft": mode === "light" ? hsl(histHue(a.h), 0.5, 0.94) : hsla(histHue(a.h), 0.5, 0.6, 0.14),
    "--color-hist-line": mode === "light" ? hsl(histHue(a.h), 0.45, 0.82) : hsla(histHue(a.h), 0.5, 0.6, 0.34),
    "--color-place": mode === "light" ? hsl(h, c * 0.4, 0.42) : hsl(h, c * 0.4, 0.72),
    // The black slab is the same in both modes: deep, faintly warm, light type.
    "--slab-bg": mode === "light" ? hsla(h, c * 0.35, 0.045, 0.93) : hsla(h, c * 0.3, 0.03, 0.9),
    "--slab-ink": hsl(h, c * 0.8, 0.96),
    "--slab-ink-2": hsl(h, c * 0.4, 0.82),
    "--slab-muted": hsl(h, c * 0.25, 0.6),
    "--slab-faint": hsl(h, c * 0.2, 0.42),
    "--slab-line": "rgb(255 255 255 / 0.08)",
    "--slab-line-2": "rgb(255 255 255 / 0.14)",
    "--slab-panel": hsl(h, c * 0.3, 0.085),
    "--slab-panel-2": "rgb(255 255 255 / 0.045)",
    "--slab-panel-3": "rgb(255 255 255 / 0.07)",
    "--slab-panel-4": "rgb(255 255 255 / 0.11)",
    "--slab-select-soft": withA(acc, 0.16),
    "--slab-select-line": withA(acc, 0.45),
    "--slab-select-ink": hsl(a.h, Math.min(0.9, a.s), Math.max(0.7, a.l + 0.12)),
  };
  if (mode === "light") {
    Object.assign(v, {
      "--color-canvas": hsl(h, c * 1.1, 0.875),
      "--color-ink": hsl(h, c * 0.9, hi ? 0.05 : 0.09),
      "--color-ink-2": hsl(h, c * 0.5, hi ? 0.17 : 0.25),
      "--color-muted": hsl(h, c * 0.35, hi ? 0.36 : 0.45),
      "--color-faint": hsl(h, c * 0.3, 0.63),
      "--color-line": hsla(h, 0.4, 0.15, hi ? 0.14 : 0.09),
      "--color-line-2": hsla(h, 0.4, 0.15, hi ? 0.22 : 0.15),
      "--color-panel": hsl(h, c * 1.4, 0.985),
      "--color-panel-2": hsla(h, c * 1.6, 0.99, 0.5),
      "--color-panel-3": hsla(h, c * 1.2, 0.9, 0.55),
      "--color-panel-4": hsla(h, c * 1.2, 0.84, 0.7),
      "--color-select-soft": mix(acc, "#ffffff", 0.88),
      "--color-select-line": mix(acc, "#ffffff", 0.62),
      "--color-solid": hsl(h, c * 0.5, 0.07),
      "--color-solid-hover": hsl(h, c * 0.4, 0.15),
      "--color-on-solid": hsl(h, c * 1.5, 0.965),
      "--sk-glass-a": hsla(h, c * 1.7, 0.975, g + 0.06),
      "--sk-glass-b": hsla(h, c * 1.9, 0.9, g - 0.08),
      "--sk-control": hsla(h, c * 1.6, 0.975, Math.min(0.88, g + 0.2)),
      "--sk-tag": hsla(h, c * 1.4, 0.985, 0.95),
      "--shadow-panel": `inset 0 0 0 1px ${hsla(h, 0.6, 0.99, 0.6)}, inset 0 1px 0 0 rgb(255 255 255 / 0.7), 0 0 0 1px ${hsla(h, 0.4, 0.2, 0.06)}, 0 24px 48px -20px ${hsla(h, 0.4, 0.18, 0.3)}`,
      "--shadow-control": `inset 0 1px 0 0 rgb(255 255 255 / 0.85), 0 0 0 1px ${hsla(h, 0.4, 0.2, 0.09)}, 0 2px 6px -2px ${hsla(h, 0.4, 0.2, 0.12)}`,
      "--tb-night": hsla(h, 0.4, 0.2, 0.06),
      "--tb-past": acc,
      "--tb-past-edge": hsla(h, 0.3, 0.12, 0.34),
    });
  } else {
    Object.assign(v, {
      "--color-canvas": hsl(h, c * 0.5, 0.035),
      "--color-ink": hsl(h, c * 0.9, hi ? 0.98 : 0.94),
      "--color-ink-2": hsl(h, c * 0.45, hi ? 0.86 : 0.78),
      "--color-muted": hsl(h, c * 0.25, hi ? 0.66 : 0.58),
      "--color-faint": hsl(h, c * 0.2, 0.42),
      "--color-line": `rgb(255 255 255 / ${hi ? 0.13 : 0.085})`,
      "--color-line-2": `rgb(255 255 255 / ${hi ? 0.2 : 0.14})`,
      "--color-panel": hsl(h, c * 0.45, 0.075),
      "--color-panel-2": hsla(h, c * 0.6, 0.6, 0.06),
      "--color-panel-3": hsla(h, c * 0.6, 0.6, 0.09),
      "--color-panel-4": hsla(h, c * 0.6, 0.6, 0.14),
      "--color-select-soft": withA(acc, 0.16),
      "--color-select-line": withA(acc, 0.45),
      "--color-solid": hsl(h, c * 0.8, 0.95),
      "--color-solid-hover": "#ffffff",
      "--color-on-solid": hsl(h, c * 0.5, 0.06),
      // Smoky glass: the warm stone shows through, darkened.
      "--sk-glass-a": hsla(h, c * 1.0, 0.23, g + 0.04),
      "--sk-glass-b": hsla(h, c * 0.9, 0.14, g + 0.1),
      "--sk-control": hsla(h, c * 0.7, 0.16, Math.min(0.9, g + 0.25)),
      "--sk-tag": hsla(h, c * 0.5, 0.08, 0.94),
      "--shadow-panel": `inset 0 0 0 1px ${hsla(h, 0.5, 0.85, 0.09)}, inset 0 1px 0 0 rgb(255 255 255 / 0.07), 0 0 0 1px rgb(0 0 0 / 0.4), 0 24px 48px -18px rgb(0 0 0 / 0.7)`,
      "--shadow-control": `inset 0 1px 0 0 rgb(255 255 255 / 0.06), 0 0 0 1px ${hsla(h, 0.4, 0.8, 0.13)}, 0 2px 6px -2px rgb(0 0 0 / 0.5)`,
      "--tb-night": "rgb(0 0 0 / 0.3)",
      "--tb-past": acc,
      "--tb-past-edge": hsla(h, 0.3, 0.9, 0.4),
    });
  }
  return v;
}

/** The 3D palette for a skin: the facility in the skin's neutrals, selection in its accent. */
export function scenePalette(s: SkinSpec, mode: Mode) {
  const h = s.hue;
  const c = s.chroma;
  if (mode === "light") {
    return {
      bg: hsl(h, c * 1.1, 0.875),
      ground: hsl(h, c * 1.0, 0.85),
      slab: hsl(h, c * 0.9, 0.93),
      campus: hsl(h, c * 1.2, 0.975),
      slabEdge: hsl(h, c * 0.6, 0.76),
      wall: hsl(h, c * 1.4, 0.985),
      wallEdge: hsl(h, c * 0.4, 0.6),
      line: hsl(h, c * 0.3, 0.44),
      ink: hsl(h, c * 0.9, 0.1),
      white: hsl(h, c * 1.4, 0.985),
      panel: hsl(h, c * 0.9, 0.95),
      select: s.accent,
      placeHover: hsl(h, c * 0.3, 0.63),
      placeSelect: hsl(h, c * 0.35, 0.42),
      shadeTo: hsl(h, c * 0.3, 0.1),
    };
  }
  return {
    bg: hsl(h, c * 0.5, 0.035),
    ground: hsl(h, c * 0.5, 0.06),
    slab: hsl(h, c * 0.45, 0.1),
    campus: hsl(h, c * 0.45, 0.13),
    slabEdge: hsl(h, c * 0.4, 0.21),
    wall: hsl(h, c * 0.4, 0.16),
    wallEdge: hsl(h, c * 0.35, 0.38),
    line: hsl(h, c * 0.3, 0.55),
    ink: hsl(h, c * 0.9, 0.94),
    white: hsl(h, c * 0.5, 0.78),
    panel: hsl(h, c * 0.4, 0.18),
    select: s.accent,
    placeHover: hsl(h, c * 0.3, 0.42),
    placeSelect: hsl(h, c * 0.35, 0.7),
    shadeTo: hsl(h, c * 0.4, 0.085),
  };
}


/* ------------------------------------------------------------------ */
/* Looks: token and 3D palette overrides on top of the derived skin    */
/* ------------------------------------------------------------------ */

/** Extra properties a look may set (cleared with the skin's on every switch). */
export const LOOK_VARS = [
  "--font-sans", "--font-mono", "--font-display", "--color-ok", "--color-warn", "--color-crit", "--color-info",
  "--lk-bar", "--lk-glow", "--lk-grain", "--lk-hair", "--lk-num", "--font-serif",
] as const;

export function lookVars(s: SkinSpec, mode: Mode): Record<string, string> {
  const v = skinVars(s, mode);
  const dark = mode === "dark";
  if (s.look === "scan") {
    Object.assign(v, {
      "--font-sans": `"Inter Tight Variable", "Geist Variable", ui-sans-serif, system-ui, sans-serif`,
      "--font-mono": `"Fragment Mono", "Geist Mono", ui-monospace, monospace`,
      "--font-display": `"Inter Tight Variable", ui-sans-serif, sans-serif`,
      "--radius-panel": "0px", "--radius-control": "0px", "--radius-xl": "0px", "--radius-md": "0px",
      "--shadow-panel": "none",
      "--shadow-control": dark ? "inset 0 0 0 1px rgb(255 255 255 / 0.16)" : "inset 0 0 0 1px rgb(0 0 0 / 0.18)",
      "--tb-past": dark ? "#f2f2ec" : "#141414",
    });
    if (dark) {
      Object.assign(v, {
        "--color-canvas": "#000000", "--color-panel": "#050505",
        "--color-panel-2": "rgb(255 255 255 / 0.035)", "--color-panel-3": "rgb(255 255 255 / 0.06)", "--color-panel-4": "rgb(255 255 255 / 0.1)",
        "--color-ink": "#ecece6", "--color-ink-2": "#bdbdb6", "--color-muted": "#86867f", "--color-faint": "#56564f",
        "--color-line": "rgb(255 255 255 / 0.11)", "--color-line-2": "rgb(255 255 255 / 0.2)",
        "--color-select": "#f2f2ec", "--color-select-ink": "#ffffff", "--color-select-soft": "rgb(255 255 255 / 0.1)", "--color-select-line": "rgb(255 255 255 / 0.45)",
        "--color-frame-forecast": "#cfe9b8",
        "--color-solid": "#f2f2ec", "--color-solid-hover": "#ffffff", "--color-on-solid": "#000000",
        "--color-place": "#a9a9a2",
        "--color-ok": "#9fe08a", "--color-warn": "#f3c55a", "--color-crit": "#ff6a55", "--color-info": "#9cc3ff",
        "--sk-glass-a": "rgb(0 0 0 / 0.92)", "--sk-glass-b": "rgb(0 0 0 / 0.92)", "--sk-control": "rgb(0 0 0 / 0.6)", "--sk-tag": "#f2f2ec",
        "--lk-hair": "rgb(255 255 255 / 0.11)",
      });
    } else {
      Object.assign(v, {
        "--color-canvas": "#f1f0eb", "--color-panel": "#f7f6f2",
        "--color-panel-2": "rgb(0 0 0 / 0.025)", "--color-panel-3": "rgb(0 0 0 / 0.045)", "--color-panel-4": "rgb(0 0 0 / 0.08)",
        "--color-ink": "#121210", "--color-ink-2": "#3a3a36", "--color-muted": "#6d6d66", "--color-faint": "#a3a39b",
        "--color-line": "rgb(0 0 0 / 0.11)", "--color-line-2": "rgb(0 0 0 / 0.2)",
        "--color-select": "#141414", "--color-select-ink": "#000000", "--color-select-soft": "rgb(0 0 0 / 0.06)", "--color-select-line": "rgb(0 0 0 / 0.4)",
        "--color-frame-forecast": "#3c6b2a",
        "--color-solid": "#141414", "--color-solid-hover": "#000000", "--color-on-solid": "#f7f6f2",
        "--color-place": "#55554f",
        "--sk-glass-a": "rgb(247 246 242 / 0.94)", "--sk-glass-b": "rgb(247 246 242 / 0.94)", "--sk-control": "rgb(247 246 242 / 0.7)", "--sk-tag": "#141414",
        "--lk-hair": "rgb(0 0 0 / 0.11)",
      });
    }
  } else if (s.look === "ember") {
    Object.assign(v, {
      "--font-sans": `"Inter Variable", "Geist Variable", ui-sans-serif, system-ui, sans-serif`,
      "--font-mono": `"Inter Variable", ui-sans-serif, sans-serif`,
      "--font-display": `"Inter Variable", ui-sans-serif, sans-serif`,
      "--radius-panel": "26px", "--radius-control": "999px", "--radius-xl": "18px", "--radius-md": "10px",
    });
    if (dark) {
      Object.assign(v, {
        "--color-canvas": "#0a0604", "--color-panel": "#1d140e",
        "--color-panel-2": "rgb(255 236 220 / 0.05)", "--color-panel-3": "rgb(255 236 220 / 0.08)", "--color-panel-4": "rgb(255 236 220 / 0.13)",
        "--color-ink": "#fbf3ea", "--color-ink-2": "#e6d6c6", "--color-muted": "#b39f8c", "--color-faint": "#7d6a59",
        "--color-line": "rgb(255 230 205 / 0.1)", "--color-line-2": "rgb(255 230 205 / 0.17)",
        "--color-select-ink": "#ff9a5c",
        "--color-solid": "#fbf3ea", "--color-solid-hover": "#ffffff", "--color-on-solid": "#1a0f08",
        "--color-ok": "#7fd88f", "--color-warn": "#ffc14d", "--color-crit": "#ff5a4a",
        "--sk-glass-a": "rgb(70 48 34 / 0.5)", "--sk-glass-b": "rgb(28 18 12 / 0.62)", "--sk-control": "rgb(60 42 30 / 0.55)", "--sk-tag": "rgb(32 22 15 / 0.88)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 240 225 / 0.14), inset 0 0 0 1px rgb(255 230 205 / 0.08), 0 30px 60px -24px rgb(0 0 0 / 0.75)",
        "--shadow-control": "inset 0 1px 0 0 rgb(255 240 225 / 0.16), inset 0 0 0 1px rgb(255 230 205 / 0.12), 0 6px 18px -6px rgb(0 0 0 / 0.6)",
        "--lk-glow": "rgb(255 120 40 / 0.22)",
      });
    } else {
      Object.assign(v, {
        "--color-canvas": "#e8d9c8", "--color-ink": "#24160d", "--color-ink-2": "#4a3526", "--color-muted": "#7f6552",
        "--sk-glass-a": "rgb(255 249 242 / 0.62)", "--sk-glass-b": "rgb(250 236 220 / 0.48)", "--sk-control": "rgb(255 248 240 / 0.7)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 255 255 / 0.9), inset 0 0 0 1px rgb(255 255 255 / 0.45), 0 30px 60px -26px rgb(90 45 10 / 0.45)",
        "--lk-glow": "rgb(255 140 60 / 0.25)",
      });
    }
    // Eleven: the same look, re-lit for late morning. Only colour changes.
    if (s.id === ELEVEN.id) Object.assign(v, elevenVars(dark));
    // Graphite: the same look in greys, with tighter type and corners. Colour is left to status.
    if (s.id === GRAPHITE.id) Object.assign(v, graphiteVars(dark));
    // Granite: Graphite's greys with solid white (or deep grey) panels and big corners, set in a black bezel.
    if (s.id === GRAPHITE2.id) Object.assign(v, graphiteVars(dark), graphite2Vars(dark));
  } else if (s.look === "field") {
    Object.assign(v, {
      "--font-sans": `"IBM Plex Sans Variable", ui-sans-serif, system-ui, sans-serif`,
      "--font-mono": `"IBM Plex Mono", ui-monospace, monospace`,
      "--font-display": `"IBM Plex Sans Variable", ui-sans-serif, sans-serif`,
      "--radius-panel": "6px", "--radius-control": "5px", "--radius-xl": "6px", "--radius-md": "4px",
      "--lk-bar": dark ? "#0d1117" : "#0f2a1d",
    });
    if (dark) {
      Object.assign(v, {
        "--color-canvas": "#0b0f14", "--color-panel": "#121821",
        "--color-panel-2": "#161d27", "--color-panel-3": "#1b2330", "--color-panel-4": "#243042",
        "--color-ink": "#f2f4f7", "--color-ink-2": "#d0d5dd", "--color-muted": "#98a2b3", "--color-faint": "#667085",
        "--color-line": "#253041", "--color-line-2": "#344154",
        "--color-select": "#8b74ff", "--color-select-ink": "#b9abff", "--color-select-soft": "#211b45", "--color-select-line": "#47399a",
        "--color-frame-forecast": "#8b74ff",
        "--color-solid": "#f2f4f7", "--color-solid-hover": "#ffffff", "--color-on-solid": "#0b0f14",
        "--sk-glass-a": "#121821", "--sk-glass-b": "#121821", "--sk-control": "#161d27", "--sk-tag": "#121821",
        "--shadow-panel": "0 0 0 1px #253041", "--shadow-control": "inset 0 0 0 1px #344154",
        "--lk-hair": "#253041",
      });
    } else {
      Object.assign(v, {
        "--color-canvas": "#e7eaee", "--color-panel": "#ffffff",
        "--color-panel-2": "#f8f9fb", "--color-panel-3": "#f1f3f6", "--color-panel-4": "#e4e8ed",
        "--color-ink": "#101828", "--color-ink-2": "#344054", "--color-muted": "#526072", "--color-faint": "#8a95a5",
        "--color-line": "#e1e5ea", "--color-line-2": "#cfd5dd",
        "--color-select-soft": "#efebff", "--color-select-line": "#c8bcff", "--color-select-ink": "#4527b8",
        "--color-solid": "#101828", "--color-solid-hover": "#1d2939", "--color-on-solid": "#ffffff",
        "--sk-glass-a": "#ffffff", "--sk-glass-b": "#ffffff", "--sk-control": "#ffffff", "--sk-tag": "#ffffff",
        "--shadow-panel": "0 0 0 1px #d6dbe2, 0 1px 2px 0 rgb(16 24 40 / 0.05)", "--shadow-control": "inset 0 0 0 1px #cfd5dd, 0 1px 1px 0 rgb(16 24 40 / 0.04)",
        "--lk-hair": "#e1e5ea",
      });
    }
  } else if (s.look === "halo") {
    Object.assign(v, {
      "--font-sans": `"Outfit Variable", "Geist Variable", ui-sans-serif, system-ui, sans-serif`,
      "--font-mono": `"Geist Mono", ui-monospace, monospace`,
      "--font-display": `"Outfit Variable", ui-sans-serif, sans-serif`,
      "--lk-num": `"Outfit Variable", ui-sans-serif, sans-serif`,
      "--radius-panel": "24px", "--radius-control": "999px", "--radius-xl": "18px", "--radius-md": "12px",
    });
    if (dark) {
      Object.assign(v, {
        "--color-canvas": "#000000", "--color-panel": "#0c0c0e",
        "--color-panel-2": "rgb(255 255 255 / 0.04)", "--color-panel-3": "rgb(255 255 255 / 0.075)", "--color-panel-4": "rgb(255 255 255 / 0.12)",
        "--color-ink": "#f5f5f7", "--color-ink-2": "#c9c9ce", "--color-muted": "#8e8e94", "--color-faint": "#5c5c62",
        "--color-line": "rgb(255 255 255 / 0.075)", "--color-line-2": "rgb(255 255 255 / 0.13)",
        "--color-select": "#4d7cff", "--color-select-ink": "#9ab5ff", "--color-select-soft": "rgb(77 124 255 / 0.16)", "--color-select-line": "rgb(77 124 255 / 0.5)",
        "--color-frame-forecast": "#4d7cff",
        "--color-solid": "#f5f5f7", "--color-solid-hover": "#ffffff", "--color-on-solid": "#000000",
        "--color-ok": "#5be0a0", "--color-warn": "#ffc247", "--color-crit": "#ff5d5d", "--color-info": "#8fb0ff",
        "--sk-glass-a": "rgb(24 24 27 / 0.78)", "--sk-glass-b": "rgb(10 10 12 / 0.86)", "--sk-control": "rgb(30 30 34 / 0.82)", "--sk-tag": "rgb(14 14 16 / 0.9)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 255 255 / 0.06), inset 0 0 0 1px rgb(255 255 255 / 0.06), 0 30px 60px -24px rgb(0 0 0 / 0.9)",
        "--shadow-control": "inset 0 1px 0 0 rgb(255 255 255 / 0.07), inset 0 0 0 1px rgb(255 255 255 / 0.09), 0 6px 18px -6px rgb(0 0 0 / 0.7)",
        "--tb-past": "#f5f5f7",
        "--lk-glow": "rgb(77 124 255 / 0.2)",
      });
    } else {
      Object.assign(v, {
        "--color-canvas": "#eceef1", "--color-panel": "#ffffff",
        "--color-panel-2": "rgb(0 0 0 / 0.025)", "--color-panel-3": "rgb(0 0 0 / 0.05)", "--color-panel-4": "rgb(0 0 0 / 0.09)",
        "--color-ink": "#0a0a0c", "--color-ink-2": "#3a3a40", "--color-muted": "#6e6e76", "--color-faint": "#a2a2aa",
        "--color-line": "rgb(0 0 0 / 0.07)", "--color-line-2": "rgb(0 0 0 / 0.12)",
        "--color-select": "#2f5bff", "--color-select-ink": "#1d43d8", "--color-select-soft": "rgb(47 91 255 / 0.1)", "--color-select-line": "rgb(47 91 255 / 0.4)",
        "--color-frame-forecast": "#2f5bff",
        "--color-solid": "#0a0a0c", "--color-solid-hover": "#26262b", "--color-on-solid": "#ffffff",
        "--sk-glass-a": "rgb(255 255 255 / 0.86)", "--sk-glass-b": "rgb(250 250 252 / 0.9)", "--sk-control": "rgb(255 255 255 / 0.9)", "--sk-tag": "rgb(255 255 255 / 0.95)",
        "--shadow-panel": "inset 0 0 0 1px rgb(0 0 0 / 0.05), 0 30px 60px -28px rgb(10 20 50 / 0.3)",
        "--shadow-control": "inset 0 0 0 1px rgb(0 0 0 / 0.08), 0 4px 12px -6px rgb(10 20 50 / 0.2)",
        "--tb-past": "#0a0a0c",
        "--lk-glow": "rgb(47 91 255 / 0.18)",
      });
    }
  } else if (s.look === "pulse") {
    Object.assign(v, {
      "--font-sans": `"Urbanist Variable", "Geist Variable", ui-sans-serif, system-ui, sans-serif`,
      "--font-mono": `"Geist Mono", ui-monospace, monospace`,
      "--font-display": `"Urbanist Variable", ui-sans-serif, sans-serif`,
      "--lk-num": `"Doto Variable", "Geist Mono", ui-monospace, monospace`,
      "--radius-panel": "28px", "--radius-control": "999px", "--radius-xl": "20px", "--radius-md": "12px",
    });
    if (dark) {
      Object.assign(v, {
        "--color-canvas": "#06070d", "--color-panel": "#0e0f1c",
        "--color-panel-2": "rgb(200 196 255 / 0.045)", "--color-panel-3": "rgb(200 196 255 / 0.08)", "--color-panel-4": "rgb(200 196 255 / 0.13)",
        "--color-ink": "#f3f2ff", "--color-ink-2": "#cfccef", "--color-muted": "#9592b8", "--color-faint": "#5f5c82",
        "--color-line": "rgb(200 196 255 / 0.085)", "--color-line-2": "rgb(200 196 255 / 0.15)",
        "--color-select": "#d4f25a", "--color-select-ink": "#e2fb86", "--color-select-soft": "rgb(212 242 90 / 0.13)", "--color-select-line": "rgb(212 242 90 / 0.45)",
        "--color-frame-forecast": "#8f7bff",
        "--color-solid": "#f3f2ff", "--color-solid-hover": "#ffffff", "--color-on-solid": "#0b0b18",
        "--color-ok": "#8ee6a8", "--color-warn": "#ffcf5c", "--color-crit": "#ff6b7d", "--color-info": "#a99cff",
        "--sk-glass-a": "rgb(38 34 86 / 0.5)", "--sk-glass-b": "rgb(12 12 28 / 0.7)", "--sk-control": "rgb(26 24 56 / 0.7)", "--sk-tag": "rgb(14 13 32 / 0.9)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(220 215 255 / 0.1), inset 0 0 0 1px rgb(200 196 255 / 0.08), 0 30px 60px -24px rgb(0 0 0 / 0.85)",
        "--shadow-control": "inset 0 1px 0 0 rgb(220 215 255 / 0.1), inset 0 0 0 1px rgb(200 196 255 / 0.12), 0 6px 18px -6px rgb(0 0 0 / 0.6)",
        "--tb-past": "#d4f25a",
        "--lk-glow": "rgb(110 90 255 / 0.3)",
      });
    } else {
      Object.assign(v, {
        "--color-canvas": "#e8e7f1", "--color-panel": "#fbfbff",
        "--color-panel-2": "rgb(40 30 120 / 0.03)", "--color-panel-3": "rgb(40 30 120 / 0.06)", "--color-panel-4": "rgb(40 30 120 / 0.1)",
        "--color-ink": "#14132a", "--color-ink-2": "#3b3960", "--color-muted": "#6c6992", "--color-faint": "#a3a1c2",
        "--color-line": "rgb(40 30 120 / 0.08)", "--color-line-2": "rgb(40 30 120 / 0.14)",
        "--color-select": "#5b3dff", "--color-select-ink": "#4326e0", "--color-select-soft": "rgb(91 61 255 / 0.1)", "--color-select-line": "rgb(91 61 255 / 0.4)",
        "--color-frame-forecast": "#5b3dff",
        "--color-solid": "#14132a", "--color-solid-hover": "#26244a", "--color-on-solid": "#ffffff",
        "--sk-glass-a": "rgb(255 255 255 / 0.72)", "--sk-glass-b": "rgb(244 242 255 / 0.66)", "--sk-control": "rgb(255 255 255 / 0.8)", "--sk-tag": "rgb(255 255 255 / 0.95)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 255 255 / 0.9), inset 0 0 0 1px rgb(255 255 255 / 0.5), 0 30px 60px -28px rgb(40 30 120 / 0.35)",
        "--shadow-control": "inset 0 0 0 1px rgb(40 30 120 / 0.1), 0 4px 12px -6px rgb(40 30 120 / 0.2)",
        "--tb-past": "#5b3dff",
        "--lk-glow": "rgb(110 90 255 / 0.22)",
      });
    }
  }
  if (isStudioLike(s.id)) Object.assign(v, studioVars(dark));
  return v;
}

/** The 3D palette for a look (falls back to the derived skin palette). */
export function lookPalette(s: SkinSpec, mode: Mode): ReturnType<typeof scenePalette> {
  const p = scenePalette(s, mode);
  const dark = mode === "dark";
  if (s.look === "scan") {
    return dark
      ? { bg: "#000000", ground: "#000000", slab: "#2a2621", campus: "#3d3730", slabEdge: "#4a463f", wall: "#c9c6bb", wallEdge: "#8a877e", line: "#77746c", ink: "#eeeeea", white: "#d9d6cb", panel: "#a19e94", select: "#ffffff", placeHover: "#8a8a83", placeSelect: "#e6e6e0", shadeTo: "#24211d" }
      : { bg: "#f1f0eb", ground: "#f1f0eb", slab: "#c9c7bf", campus: "#b4b2a9", slabEdge: "#bdbbb2", wall: "#5d5c55", wallEdge: "#9a9890", line: "#8a8880", ink: "#121210", white: "#6c6b64", panel: "#7d7c74", select: "#111111", placeHover: "#7a7972", placeSelect: "#222220", shadeTo: "#f1f0eb" };
  }
  if (s.id === ELEVEN.id) {
    return dark
      ? { bg: "#050b11", ground: "#08111a", slab: "#0f1b26", campus: "#162533", slabEdge: "#284057", wall: "#182a3a", wallEdge: "#527896", line: "#7fa3c0", ink: "#eef6fc", white: "#c3d8e8", panel: "#1f3446", select: "#3ea0ff", placeHover: "#5b7a93", placeSelect: "#bcd8ee", shadeTo: "#0a141d" }
      : { ...p, bg: "#e3ecf2", ground: "#dae5ec", slab: "#f2f6f9", campus: "#fbfdfe", slabEdge: "#b7c8d4", wallEdge: "#6f8a9e", line: "#4f6a7e", select: "#1689f5", placeHover: "#8aa2b3", placeSelect: "#2f4b60" };
  }
  if (isStudioLike(s.id)) {
    return dark
      ? { bg: "#141616", ground: "#181b1b", slab: "#212525", campus: "#272b2b", slabEdge: "#3a3f3e", wall: "#2a2e2e", wallEdge: "#6f7673", line: "#939a96", ink: "#f3f4f2", white: "#cfd3d0", panel: "#323635", select: "#89d8cc", placeHover: "#6c716e", placeSelect: "#e8eae6", shadeTo: "#161818" }
      : { bg: "#f2f0ea", ground: "#ecebe6", slab: "#f8f7f3", campus: "#fdfcfa", slabEdge: "#cfccc3", wall: "#ffffff", wallEdge: "#8a8780", line: "#5d615e", ink: "#171918", white: "#fbfaf7", panel: "#f0efec", select: "#0f6b60", placeHover: "#9a978f", placeSelect: "#3c403e", shadeTo: "#1b1f1d" };
  }
  if (s.id === GRAPHITE.id || s.id === GRAPHITE2.id) {
    return dark
      ? { bg: "#0b0b0c", ground: "#0e0e10", slab: "#18181b", campus: "#202024", slabEdge: "#34343a", wall: "#232327", wallEdge: "#6b6b73", line: "#8b8b93", ink: "#f4f4f5", white: "#c8c8cd", panel: "#2c2c31", select: "#f4f4f5", placeHover: "#71717a", placeSelect: "#e4e4e7", shadeTo: "#121214" }
      : { bg: "#e9e9eb", ground: "#e4e4e7", slab: "#f4f4f5", campus: "#fbfbfb", slabEdge: "#c4c4c9", wall: "#ffffff", wallEdge: "#6b6b73", line: "#52525b", ink: "#09090b", white: "#fafafa", panel: "#ededef", select: "#18181b", placeHover: "#8b8b93", placeSelect: "#27272a", shadeTo: "#1c1c1f" };
  }
  if (s.look === "ember") {
    return dark
      ? { bg: "#0a0604", ground: "#100a06", slab: "#1d140d", campus: "#2a1c12", slabEdge: "#3e2a1b", wall: "#3a2819", wallEdge: "#7a5536", line: "#9a7454", ink: "#f6e8da", white: "#d8bfa4", panel: "#4a3423", select: "#ff6b1a", placeHover: "#7c5c44", placeSelect: "#f0c49a", shadeTo: "#160e08" }
      : { ...p, bg: "#e8d9c8", ground: "#e2d1bd", slab: "#efe3d5", campus: "#f8efe4", select: "#e85a10" };
  }
  if (s.look === "field") {
    return dark
      ? { bg: "#0b0f14", ground: "#0f141b", slab: "#161d27", campus: "#1c2531", slabEdge: "#2d3846", wall: "#243041", wallEdge: "#64748b", line: "#8796a8", ink: "#f2f4f7", white: "#cfd6df", panel: "#2a3442", select: "#8b74ff", placeHover: "#5a6a7d", placeSelect: "#c3cad4", shadeTo: "#141b24" }
      : { bg: "#e7eaee", ground: "#e2e6ea", slab: "#f3f5f7", campus: "#ffffff", slabEdge: "#b3bdc8", wall: "#ffffff", wallEdge: "#5d6b7c", line: "#475467", ink: "#101828", white: "#fbfcfd", panel: "#eef1f4", select: "#5b3fd9", placeHover: "#8a95a5", placeSelect: "#344054", shadeTo: "#18222e" };
  }
  if (s.look === "halo") {
    return dark
      ? { bg: "#000000", ground: "#020203", slab: "#0d0d0f", campus: "#151518", slabEdge: "#2a2a2f", wall: "#1b1b1f", wallEdge: "#5b5b63", line: "#8e8e94", ink: "#f5f5f7", white: "#c9c9cf", panel: "#26262b", select: "#4d7cff", placeHover: "#6b6b73", placeSelect: "#e5e5ea", shadeTo: "#0a0a0c" }
      : { bg: "#eceef1", ground: "#e6e8eb", slab: "#f6f7f9", campus: "#ffffff", slabEdge: "#c3c6cc", wall: "#ffffff", wallEdge: "#6b6f78", line: "#50545c", ink: "#0a0a0c", white: "#fafafa", panel: "#eef0f3", select: "#2f5bff", placeHover: "#8a8e96", placeSelect: "#2a2d33", shadeTo: "#1a1c20" };
  }
  if (s.look === "pulse") {
    return dark
      ? { bg: "#06070d", ground: "#080914", slab: "#111229", campus: "#191a38", slabEdge: "#2e2f5c", wall: "#1c1d3e", wallEdge: "#6c68b8", line: "#9a96d8", ink: "#f3f2ff", white: "#c8c4ff", panel: "#2a2a55", select: "#d4f25a", placeHover: "#6a66a8", placeSelect: "#e8e6ff", shadeTo: "#0b0c1c" }
      : { bg: "#e8e7f1", ground: "#e2e1ed", slab: "#f3f2fa", campus: "#fbfbff", slabEdge: "#c4c1dc", wall: "#ffffff", wallEdge: "#6c68a0", line: "#4e4a80", ink: "#14132a", white: "#fbfbff", panel: "#eeedf7", select: "#5b3dff", placeHover: "#8a87b0", placeSelect: "#2a2850", shadeTo: "#1b1a33" };
  }
  return p;
}

/* ------------------------------------------------------------------ */
/* Drafting a skin from words                                          */
/* ------------------------------------------------------------------ */

/**
 * What LUNA understands in a request. This is a stand-in for a real design
 * model: colour and mood words (and any #hex) are mapped to the same handful
 * of numbers a built-in skin is made of. It runs on the device, instantly.
 */
const COLOURS: Record<string, { hue: number; sat?: number; light?: number; neutral?: number }> = {
  red: { hue: 2 }, crimson: { hue: 350 }, scarlet: { hue: 6 }, coral: { hue: 12 }, terracotta: { hue: 16, sat: 0.62, neutral: 24 },
  rust: { hue: 18, sat: 0.7, neutral: 24 }, copper: { hue: 22, sat: 0.66, neutral: 28 }, orange: { hue: 22 }, tangerine: { hue: 26 },
  amber: { hue: 38 }, honey: { hue: 40, neutral: 40 }, gold: { hue: 44, sat: 0.8 }, mustard: { hue: 46, sat: 0.7 }, yellow: { hue: 50 },
  lemon: { hue: 54 }, olive: { hue: 70, sat: 0.45, neutral: 70 }, lime: { hue: 88 }, moss: { hue: 95, sat: 0.4, neutral: 90 },
  sage: { hue: 110, sat: 0.3, neutral: 105 }, leaf: { hue: 120 }, green: { hue: 140 }, emerald: { hue: 150 }, forest: { hue: 145, sat: 0.55, light: 0.38, neutral: 130 },
  jungle: { hue: 150, neutral: 140 }, mint: { hue: 160, light: 0.55 }, jade: { hue: 162 }, teal: { hue: 178 }, aqua: { hue: 182 }, turquoise: { hue: 175 },
  cyan: { hue: 190 }, ice: { hue: 195, light: 0.6, neutral: 205 }, arctic: { hue: 196, neutral: 208 }, sky: { hue: 204, light: 0.55 }, ocean: { hue: 205, neutral: 210 },
  sea: { hue: 198, neutral: 205 }, blue: { hue: 220 }, cobalt: { hue: 222 }, navy: { hue: 224, light: 0.42, neutral: 222 }, denim: { hue: 214, sat: 0.5 },
  indigo: { hue: 245 }, violet: { hue: 262 }, lavender: { hue: 265, light: 0.66, neutral: 262 }, purple: { hue: 275 }, plum: { hue: 290, neutral: 300 },
  magenta: { hue: 312 }, fuchsia: { hue: 318 }, pink: { hue: 334 }, rose: { hue: 345 }, berry: { hue: 330, light: 0.45 },
  tomato: { hue: 8, neutral: 18 }, strawberry: { hue: 354 }, basil: { hue: 128, neutral: 115 }, lettuce: { hue: 96, neutral: 95 }, cucumber: { hue: 110 },
  sand: { hue: 28, neutral: 34 }, desert: { hue: 24, neutral: 32 }, dune: { hue: 14, neutral: 32 }, stone: { hue: 30, sat: 0.3, neutral: 35 },
  clay: { hue: 18, sat: 0.55, neutral: 22 }, earth: { hue: 26, sat: 0.5, neutral: 28 }, soil: { hue: 24, sat: 0.45, neutral: 26 },
  sunset: { hue: 14, neutral: 22 }, sunrise: { hue: 30, neutral: 30 }, dawn: { hue: 330, light: 0.6, neutral: 25 }, dusk: { hue: 265, neutral: 250 },
  midnight: { hue: 228, light: 0.6, neutral: 230 }, slate: { hue: 214, sat: 0.35, neutral: 214 }, graphite: { hue: 210, sat: 0.1, neutral: 215 },
  steel: { hue: 205, sat: 0.25, neutral: 210 }, charcoal: { hue: 30, sat: 0.08, neutral: 30 },
};
const NEUTRAL_HINTS: Record<string, number> = { warm: 30, cool: 212, cold: 212, icy: 205, earthy: 28, organic: 40 };
const DARK_WORDS = ["dark", "night", "midnight", "control room", "control-room", "dim", "noir", "black", "moody", "late"];
const LIGHT_WORDS = ["light", "bright", "day", "daylight", "office", "airy", "white", "morning", "sunny"];
const MOODS: Record<string, Partial<{ chroma: number; glass: number; radius: number; contrast: "high"; accentSat: number; slab: boolean }>> = {
  calm: { chroma: 0.12, accentSat: 0.55 }, soft: { chroma: 0.14, accentSat: 0.55, radius: 20 }, muted: { chroma: 0.08, accentSat: 0.45 }, quiet: { chroma: 0.08, accentSat: 0.5 },
  minimal: { chroma: 0.05, slab: false }, clean: { chroma: 0.06, slab: false }, neutral: { chroma: 0.04 }, mono: { chroma: 0, accentSat: 0.08 }, monochrome: { chroma: 0, accentSat: 0.08 },
  grey: { chroma: 0.02 }, gray: { chroma: 0.02 }, vivid: { accentSat: 0.92, chroma: 0.26 }, bold: { accentSat: 0.92, contrast: "high" }, punchy: { accentSat: 0.95 },
  playful: { radius: 24, accentSat: 0.85 }, friendly: { radius: 22 }, round: { radius: 24 }, rounded: { radius: 24 }, sharp: { radius: 6 }, square: { radius: 4 }, technical: { radius: 6, chroma: 0.06 },
  industrial: { radius: 6, chroma: 0.05 }, glass: { glass: 0.38 }, glassy: { glass: 0.38 }, frosted: { glass: 0.45 }, solid: { glass: 0.78 }, opaque: { glass: 0.8 },
  contrast: { contrast: "high" }, "high contrast": { contrast: "high", glass: 0.72 }, accessible: { contrast: "high", glass: 0.72 }, readable: { contrast: "high" },
  split: { slab: true }, slab: { slab: true }, "black panel": { slab: true }, luxe: { slab: true, radius: 20 }, premium: { slab: true, radius: 20 }, cinematic: { slab: true },
};

export interface Draft {
  spec: SkinSpec;
  /** The words LUNA used, shown back to the user. */
  understood: string[];
  /** Nothing recognisable: LUNA picked a colour itself. */
  guessed: boolean;
}

export function draftSkin(prompt: string): Draft {
  const text = ` ${prompt.toLowerCase().replace(/[^a-z0-9#\s-]/g, " ")} `;
  const understood: string[] = [];
  const has = (w: string) => new RegExp(`[\\s-]${w.replace(/\s/g, "\\s+")}(s|y)?[\\s-]`).test(text);
  let accent: string | undefined;
  let neutralHue: number | undefined;
  let mode: Mode | undefined;
  let chroma = 0.16;
  let glass = 0.52;
  let radius = 16;
  let slab = true;
  let contrast: "high" | undefined;
  let accentSat = 0.8;
  let accentLight = 0.55;

  const hexes = prompt.match(/#[0-9a-f]{6}\b/gi) ?? [];
  if (hexes[0]) {
    accent = hexes[0].toLowerCase();
    understood.push(accent);
  }
  if (hexes[1]) {
    neutralHue = hueOf(hexes[1]).h;
    understood.push(hexes[1].toLowerCase());
  }
  // Colours in the order they were written: the first is the accent, a second sets the neutrals.
  const found = Object.keys(COLOURS)
    .map((w) => ({ w, at: text.search(new RegExp(`[\\s-]${w}(s|y)?[\\s-]`)) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at);
  if (found[0]) {
    const c = COLOURS[found[0].w];
    if (!accent) {
      accentSat = c.sat ?? accentSat;
      accentLight = c.light ?? accentLight;
      accent = hsl(c.hue, accentSat, accentLight);
    }
    if (neutralHue === undefined) neutralHue = c.neutral ?? c.hue;
    understood.push(found[0].w);
  }
  if (found[1]) {
    const c = COLOURS[found[1].w];
    neutralHue = c.neutral ?? c.hue;
    understood.push(found[1].w);
  }
  for (const [w, hue] of Object.entries(NEUTRAL_HINTS)) {
    if (has(w)) {
      neutralHue = neutralHue === undefined ? hue : (neutralHue * 2 + hue) / 3;
      chroma += w === "warm" || w === "earthy" ? 0.05 : 0;
      understood.push(w);
    }
  }
  for (const [w, m] of Object.entries(MOODS)) {
    if (!has(w)) continue;
    understood.push(w);
    if (m.chroma !== undefined) chroma = m.chroma;
    if (m.glass !== undefined) glass = m.glass;
    if (m.radius !== undefined) radius = m.radius;
    if (m.contrast) contrast = m.contrast;
    if (m.accentSat !== undefined) accentSat = m.accentSat;
    if (m.slab !== undefined) slab = m.slab;
  }
  if (DARK_WORDS.some(has)) {
    mode = "dark";
    understood.push(DARK_WORDS.find(has)!);
  } else if (LIGHT_WORDS.some(has)) {
    mode = "light";
    understood.push(LIGHT_WORDS.find(has)!);
  }
  // Mood words reshape a named colour's saturation too.
  if (accent && !hexes[0] && found[0]) accent = hsl(COLOURS[found[0].w].hue, accentSat, accentLight);

  let guessed = false;
  if (!accent) {
    // Nothing to go on: a stable colour from the words themselves.
    guessed = true;
    let n = 0;
    for (const ch of prompt) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
    const hue = n % 360;
    accent = hsl(hue, accentSat, accentLight);
    neutralHue ??= (hue + 20) % 360;
  }
  const name = nameFor(understood, prompt);
  return {
    spec: {
      id: `custom-${Date.now().toString(36)}`,
      name,
      accent,
      hue: Math.round(neutralHue ?? hueOf(accent).h),
      chroma,
      glass,
      radius,
      slab,
      contrast,
      prompt: prompt.trim(),
      keywords: [...new Set(understood)].slice(0, 6),
      custom: true,
      mode,
    },
    understood: [...new Set(understood)],
    guessed,
  };
}

function nameFor(words: string[], prompt: string) {
  const colour = words.find((w) => COLOURS[w]);
  const mood = words.find((w) => MOODS[w] || NEUTRAL_HINTS[w]);
  const cap = (w: string) => w[0].toUpperCase() + w.slice(1);
  if (colour && mood) return `${cap(mood)} ${cap(colour)}`;
  if (colour) return cap(colour);
  if (mood) return cap(mood);
  const first = prompt.trim().split(/\s+/).slice(0, 2).join(" ");
  return first ? cap(first).slice(0, 18) : "My look";
}

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

const CUSTOM_KEY = "luna-twin:skins";
export function loadCustomSkins(): SkinSpec[] {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(CUSTOM_KEY) : null;
    const v = raw ? (JSON.parse(raw) as SkinSpec[]) : [];
    return Array.isArray(v) ? v.filter((s) => s && typeof s.id === "string" && /^#[0-9a-f]{6}$/i.test(s.accent)) : [];
  } catch {
    return [];
  }
}
export function saveCustomSkins(list: SkinSpec[]) {
  try {
    localStorage.setItem(CUSTOM_KEY, JSON.stringify(list.slice(-8)));
  } catch {
    /* private mode */
  }
}

/** Graphite's tokens over Ember's: warm glass turned to neutral grey, tighter corners and type. */
function graphiteVars(dark: boolean): Record<string, string> {
  const shared = {
    "--font-sans": `"Inter Tight Variable", "Inter Variable", ui-sans-serif, system-ui, sans-serif`,
    "--font-display": `"Inter Tight Variable", ui-sans-serif, sans-serif`,
    "--font-mono": `"Inter Tight Variable", ui-sans-serif, sans-serif`,
    "--lk-num": `"Inter Tight Variable", ui-sans-serif, sans-serif`,
    "--radius-panel": "14px", "--radius-control": "8px", "--radius-xl": "10px", "--radius-md": "6px",
  };
  return dark
    ? {
        ...shared,
        "--color-canvas": "#0b0b0c", "--color-panel": "#141416",
        "--color-panel-2": "rgb(255 255 255 / 0.035)", "--color-panel-3": "rgb(255 255 255 / 0.06)", "--color-panel-4": "rgb(255 255 255 / 0.1)",
        "--color-ink": "#f4f4f5", "--color-ink-2": "#d4d4d8", "--color-muted": "#9a9aa2", "--color-faint": "#63636b",
        "--color-line": "rgb(255 255 255 / 0.08)", "--color-line-2": "rgb(255 255 255 / 0.14)",
        "--color-select": "#e4e4e7", "--color-select-ink": "#ffffff", "--color-select-soft": "rgb(255 255 255 / 0.1)", "--color-select-line": "rgb(255 255 255 / 0.36)",
        "--color-frame-forecast": "#a1a1aa",
        "--color-hist": "#8f9aab", "--color-hist-ink": "#c3cad6", "--color-hist-soft": "rgb(143 154 171 / 0.14)", "--color-hist-line": "rgb(143 154 171 / 0.36)",
        "--color-place": "#a1a1aa",
        "--color-solid": "#f4f4f5", "--color-solid-hover": "#ffffff", "--color-on-solid": "#09090b",
        "--color-ok": "#4ade80", "--color-warn": "#fbbf24", "--color-crit": "#f87171",
        "--sk-glass-a": "rgb(30 30 33 / 0.78)", "--sk-glass-b": "rgb(16 16 18 / 0.84)", "--sk-control": "rgb(32 32 36 / 0.8)", "--sk-tag": "rgb(18 18 20 / 0.92)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 255 255 / 0.06), inset 0 0 0 1px rgb(255 255 255 / 0.08), 0 24px 48px -24px rgb(0 0 0 / 0.8)",
        "--shadow-control": "inset 0 1px 0 0 rgb(255 255 255 / 0.05), inset 0 0 0 1px rgb(255 255 255 / 0.1), 0 4px 12px -6px rgb(0 0 0 / 0.6)",
        "--tb-past": "#a1a1aa",
        "--tb-past-edge": "rgb(255 255 255 / 0.4)",
        "--lk-glow": "rgb(255 255 255 / 0.06)",
      }
    : {
        ...shared,
        "--color-canvas": "#e9e9eb", "--color-panel": "#fafafa",
        "--color-panel-2": "rgb(0 0 0 / 0.025)", "--color-panel-3": "rgb(0 0 0 / 0.045)", "--color-panel-4": "rgb(0 0 0 / 0.08)",
        "--color-ink": "#09090b", "--color-ink-2": "#27272a", "--color-muted": "#5f5f68", "--color-faint": "#9a9aa2",
        "--color-line": "rgb(0 0 0 / 0.08)", "--color-line-2": "rgb(0 0 0 / 0.14)",
        "--color-select": "#18181b", "--color-select-ink": "#09090b", "--color-select-soft": "rgb(0 0 0 / 0.06)", "--color-select-line": "rgb(0 0 0 / 0.32)",
        "--color-frame-forecast": "#52525b",
        "--color-hist": "#64748b", "--color-hist-ink": "#3f4a5a", "--color-hist-soft": "rgb(100 116 139 / 0.12)", "--color-hist-line": "rgb(100 116 139 / 0.36)",
        "--color-place": "#52525b",
        "--color-solid": "#09090b", "--color-solid-hover": "#27272a", "--color-on-solid": "#ffffff",
        "--color-ok": "#16a34a", "--color-warn": "#d97706", "--color-crit": "#dc2626",
        "--sk-glass-a": "rgb(255 255 255 / 0.8)", "--sk-glass-b": "rgb(248 248 249 / 0.74)", "--sk-control": "rgb(255 255 255 / 0.86)", "--sk-tag": "rgb(255 255 255 / 0.95)",
        "--shadow-panel": "inset 0 0 0 1px rgb(0 0 0 / 0.07), 0 1px 2px 0 rgb(0 0 0 / 0.04), 0 24px 48px -28px rgb(0 0 0 / 0.28)",
        "--shadow-control": "inset 0 0 0 1px rgb(0 0 0 / 0.1), 0 1px 2px 0 rgb(0 0 0 / 0.05)",
        "--tb-past": "#3f3f46",
        "--tb-past-edge": "rgb(0 0 0 / 0.3)",
        "--lk-glow": "rgb(0 0 0 / 0.05)",
      };
}

/** Granite over Graphite: panels near solid (white in light, deep grey in dark), corners matched to the dock tab strip. */
function graphite2Vars(dark: boolean): Record<string, string> {
  // corners match the dock tab strip (--dk-tab-r 14 + 1 = 15 px); inner pieces step down so they nest
  const shared = { "--radius-panel": "15px", "--radius-xl": "10px", "--radius-md": "6px", "--radius-control": "10px" };
  return dark
    ? {
        ...shared,
        "--color-canvas": "#0e0e10", "--color-panel": "#1a1a1d",
        // text greys lifted so small labels clear WCAG AA (4.5:1) on the panel and its cards
        "--color-muted": "#a8a8b0", "--color-faint": "#8b8b94",
        "--sk-glass-a": "rgb(28 28 31 / 0.97)", "--sk-glass-b": "rgb(24 24 27 / 0.97)", "--sk-control": "rgb(36 36 40 / 0.96)", "--sk-tag": "rgb(24 24 27 / 0.96)",
        "--shadow-panel": "inset 0 0 0 1px rgb(255 255 255 / 0.06), 0 24px 48px -24px rgb(0 0 0 / 0.8)",
        "--shadow-control": "inset 0 0 0 1px rgb(255 255 255 / 0.08), 0 8px 20px -10px rgb(0 0 0 / 0.7)",
      }
    : {
        ...shared,
        "--color-canvas": "#e6e6e8", "--color-panel": "#ffffff",
        // text greys deepened so small labels clear WCAG AA (4.5:1) on the panel and its grey cards
        "--color-muted": "#52525b", "--color-faint": "#616169",
        "--color-ok-ink": "#166534", "--color-warn-ink": "#a16207", "--color-crit-ink": "#b91c1c",
        "--color-panel-2": "#f6f6f7", "--color-panel-3": "#efeff1", "--color-panel-4": "#e6e6e9",
        "--sk-glass-a": "rgb(248 248 249 / 0.98)", "--sk-glass-b": "rgb(246 246 247 / 0.98)", "--sk-control": "rgb(255 255 255 / 0.97)", "--sk-tag": "rgb(255 255 255 / 0.97)",
        "--shadow-panel": "0 1px 2px 0 rgb(0 0 0 / 0.05), 0 24px 48px -28px rgb(0 0 0 / 0.3)",
        "--shadow-control": "0 1px 2px 0 rgb(0 0 0 / 0.06), 0 8px 20px -10px rgb(0 0 0 / 0.25)",
      };
}

/** Eleven's tokens over Ember's: the warm amber glass turned to clear, cool daylight. */
function elevenVars(dark: boolean): Record<string, string> {
  return dark
    ? {
        "--color-canvas": "#04090e", "--color-panel": "#0d1821",
        "--color-panel-2": "rgb(215 235 255 / 0.05)", "--color-panel-3": "rgb(215 235 255 / 0.08)", "--color-panel-4": "rgb(215 235 255 / 0.13)",
        "--color-ink": "#f2f8fc", "--color-ink-2": "#d3e2ec", "--color-muted": "#94abbb", "--color-faint": "#5d7383",
        "--color-line": "rgb(210 232 255 / 0.1)", "--color-line-2": "rgb(210 232 255 / 0.17)",
        "--color-select": "#3ea0ff", "--color-select-ink": "#7cc0ff", "--color-select-soft": "rgb(62 160 255 / 0.16)", "--color-select-line": "rgb(62 160 255 / 0.5)",
        "--color-frame-forecast": "#3ea0ff",
        "--color-solid": "#f2f8fc", "--color-solid-hover": "#ffffff", "--color-on-solid": "#06121c",
        "--color-ok": "#6fdc9a", "--color-warn": "#ffc94d", "--color-crit": "#ff5f57",
        "--sk-glass-a": "rgb(40 66 88 / 0.5)", "--sk-glass-b": "rgb(12 22 32 / 0.62)", "--sk-control": "rgb(34 56 76 / 0.55)", "--sk-tag": "rgb(14 26 38 / 0.88)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(230 244 255 / 0.14), inset 0 0 0 1px rgb(210 232 255 / 0.08), 0 30px 60px -24px rgb(0 0 0 / 0.75)",
        "--shadow-control": "inset 0 1px 0 0 rgb(230 244 255 / 0.16), inset 0 0 0 1px rgb(210 232 255 / 0.12), 0 6px 18px -6px rgb(0 0 0 / 0.6)",
        "--tb-past": "#3ea0ff",
        "--lk-glow": "rgb(62 160 255 / 0.22)",
      }
    : {
        "--color-canvas": "#e3ecf2", "--color-panel": "#f8fbfd",
        "--color-panel-2": "rgb(10 50 80 / 0.03)", "--color-panel-3": "rgb(10 50 80 / 0.055)", "--color-panel-4": "rgb(10 50 80 / 0.09)",
        "--color-ink": "#0c1a24", "--color-ink-2": "#2c4252", "--color-muted": "#5a7283", "--color-faint": "#93a8b6",
        "--color-line": "rgb(10 50 80 / 0.09)", "--color-line-2": "rgb(10 50 80 / 0.15)",
        "--color-select": "#1689f5", "--color-select-ink": "#0a6ccc", "--color-select-soft": "rgb(22 137 245 / 0.12)", "--color-select-line": "rgb(22 137 245 / 0.42)",
        "--color-frame-forecast": "#1689f5",
        "--color-solid": "#0c1a24", "--color-solid-hover": "#1d3242", "--color-on-solid": "#ffffff",
        "--color-ok": "#1fa35c", "--color-warn": "#e09a00", "--color-crit": "#e5483d",
        "--sk-glass-a": "rgb(255 255 255 / 0.66)", "--sk-glass-b": "rgb(238 246 252 / 0.52)", "--sk-control": "rgb(255 255 255 / 0.74)", "--sk-tag": "rgb(255 255 255 / 0.92)",
        "--shadow-panel": "inset 0 1px 0 0 rgb(255 255 255 / 0.95), inset 0 0 0 1px rgb(255 255 255 / 0.5), 0 30px 60px -26px rgb(20 70 110 / 0.32)",
        "--shadow-control": "inset 0 1px 0 0 rgb(255 255 255 / 0.9), inset 0 0 0 1px rgb(10 50 80 / 0.08), 0 6px 16px -8px rgb(20 70 110 / 0.3)",
        "--tb-past": "#1689f5",
        "--lk-glow": "rgb(60 160 255 / 0.22)",
      };
}

/** Studio's tokens: Anatomy Studio's paper, cards and ink, with LUNA's status colours kept. */
function studioVars(dark: boolean): Record<string, string> {
  const serif = `"Newsreader Variable", "Iowan Old Style", Georgia, serif`;
  const common = {
    "--font-serif": serif,
    "--radius-panel": "18px",
    "--radius-control": "10px",
    "--radius-xl": "14px",
    "--radius-md": "8px",
  };
  if (dark) {
    return {
      ...common,
      "--color-canvas": "#161818", "--color-panel": "#1d2020",
      "--color-panel-2": "rgb(240 244 242 / 0.04)", "--color-panel-3": "rgb(240 244 242 / 0.07)", "--color-panel-4": "rgb(240 244 242 / 0.11)",
      "--color-ink": "#f3f4f2", "--color-ink-2": "#cfd3d0", "--color-muted": "#a1a8a4", "--color-faint": "#949a97",
      "--color-line": "rgb(240 244 242 / 0.09)", "--color-line-2": "rgb(240 244 242 / 0.17)",
      "--color-select": "#89d8cc", "--color-select-ink": "#89d8cc", "--color-select-soft": "#233f39", "--color-select-line": "rgb(137 216 204 / 0.4)",
      "--color-solid": "#eceee9", "--color-solid-hover": "#ffffff", "--color-on-solid": "#141716",
      "--color-place": "#b9bdb9", "--color-frame-forecast": "#89d8cc",
      // Critical red lifted to 4.5:1 on the selected-row tint (the same hue; it was 3.6:1 there).
      "--color-crit": "#ff8178",
      "--sk-glass-a": "rgb(26 29 29 / 0.86)", "--sk-glass-b": "rgb(26 29 29 / 0.9)", "--sk-control": "rgb(29 32 32 / 0.9)", "--sk-tag": "rgb(29 32 32 / 0.96)",
      "--shadow-panel": "0 12px 32px rgb(0 0 0 / 0.34), 0 1px 2px rgb(0 0 0 / 0.24), inset 0 1px 0 rgb(255 255 255 / 0.06), 0 0 0 1px rgb(240 244 242 / 0.07)",
      "--shadow-control": "0 4px 16px rgb(0 0 0 / 0.3), 0 1px 2px rgb(0 0 0 / 0.2), inset 0 1px 0 rgb(255 255 255 / 0.06)",
      "--tb-past": "#89d8cc",
    };
  }
  return {
    ...common,
    "--color-canvas": "#f7f6f2", "--color-panel": "#ffffff",
    "--color-panel-2": "#f5f5f2", "--color-panel-3": "#f0efec", "--color-panel-4": "#eaeae6",
    "--color-ink": "#171918", "--color-ink-2": "#3c403e", "--color-muted": "#646a67", "--color-faint": "#666d6a",
    // Status inks and icons, darkened to 4.5:1 (text) and 3:1 (icons) on the paper cards.
    "--color-ok": "#207a44", "--color-warn": "#a86400", "--color-crit": "#c23b30", "--color-warn-ink": "#935b00",
    "--color-line": "rgb(17 20 18 / 0.085)", "--color-line-2": "rgb(17 20 18 / 0.16)",
    "--color-select": "#0f6b60", "--color-select-ink": "#0f6b60", "--color-select-soft": "#e8f4ef", "--color-select-line": "rgb(15 107 96 / 0.32)",
    "--color-solid": "#1b1f1d", "--color-solid-hover": "#2a2f2c", "--color-on-solid": "#ffffff",
    "--color-place": "#6c716e", "--color-frame-forecast": "#0f6b60",
    "--sk-glass-a": "rgb(255 255 255 / 0.86)", "--sk-glass-b": "rgb(255 255 255 / 0.9)", "--sk-control": "rgb(255 255 255 / 0.92)", "--sk-tag": "rgb(255 255 255 / 0.97)",
    "--shadow-panel": "0 12px 32px rgb(15 18 16 / 0.06), 0 1px 2px rgb(15 18 16 / 0.04), inset 0 1px 0 rgb(255 255 255 / 0.78), 0 0 0 1px rgb(17 20 18 / 0.06)",
    "--shadow-control": "0 4px 16px rgb(15 18 16 / 0.06), 0 1px 2px rgb(15 18 16 / 0.04), inset 0 1px 0 rgb(255 255 255 / 0.72), 0 0 0 1px rgb(17 20 18 / 0.07)",
    "--tb-past": "#0f6b60",
  };
}
