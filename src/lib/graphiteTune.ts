/**
 * Graphite's canvas frame, as numbers (per user, 2026-12-10): the side and edge fade, the side blur, the
 * top colour wash and the top blur, each with a zoomed-out and a zoomed-in value. The live value blends
 * between the two on the focus field's zoom curve (focusState.clear(): 0 at the site view, 1 at zone scale).
 *
 * The screen pass (src/scene/Vignette.tsx) reads the blend every frame and writes the top values to CSS
 * vars on <html> (--g1t-*), which src/looks.css uses for Graphite's top scrim.
 *
 * The tuner (src/hud/GraphiteTuner.tsx, open with ?tune or Shift+Option+T) edits these live. Its edits
 * are kept in localStorage on that browser until "Reset to shipped".
 */
export type TuneKey = "edge" | "sideFade" | "sideBlur" | "topColor" | "topHeight" | "topBlur" | "topReach" | "glassBlur" | "glassReach";

export type TuneSet = Record<TuneKey, number>;

/** Shipped values. Zoomed out matches the look the user approved; zoomed in is the first correction pass. */
export const SHIPPED: { out: TuneSet; in: TuneSet } = {
  out: { edge: 1, sideFade: 0.5, sideBlur: 1, topColor: 1, topHeight: 200, topBlur: 1, topReach: 0, glassBlur: 2.5, glassReach: 150 },
  // per user: sides about 20% too strong, top colour too weak, top blur reaches too far down
  in: { edge: 0.8, sideFade: 0.4, sideBlur: 0.8, topColor: 1.35, topHeight: 200, topBlur: 0.7, topReach: -70, glassBlur: 2.5, glassReach: 110 },
};

export const TUNE_META: { key: TuneKey; group: string; label: string; min: number; max: number; step: number; unit?: string }[] = [
  { key: "edge", group: "Sides", label: "Canvas edge dissolve", min: 0, max: 1.5, step: 0.05 },
  { key: "sideFade", group: "Sides", label: "Gradient toward panels", min: 0, max: 1, step: 0.02 },
  { key: "sideBlur", group: "Sides", label: "Side blur", min: 0, max: 2, step: 0.05 },
  { key: "topColor", group: "Top colour", label: "Strength", min: 0, max: 1.6, step: 0.05 },
  { key: "topHeight", group: "Top colour", label: "Height", min: 60, max: 400, step: 5, unit: "px" },
  { key: "topBlur", group: "Top blur", label: "Canvas blur strength", min: 0, max: 2, step: 0.05 },
  { key: "topReach", group: "Top blur", label: "Canvas blur reach", min: -250, max: 150, step: 5, unit: "px" },
  { key: "glassBlur", group: "Top blur", label: "Glass blur", min: 0, max: 12, step: 0.5, unit: "px" },
  { key: "glassReach", group: "Top blur", label: "Glass blur reach", min: 40, max: 400, step: 5, unit: "px" },
];

const STORE = "luna.graphiteTune";

function load(): { out: TuneSet; in: TuneSet } {
  const base = { out: { ...SHIPPED.out }, in: { ...SHIPPED.in } };
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORE) : null;
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<{ out: Partial<TuneSet>; in: Partial<TuneSet> }>;
    return { out: { ...base.out, ...saved.out }, in: { ...base.in, ...saved.in } };
  } catch {
    return base;
  }
}

export const tune = {
  ...load(),
  /** Current zoom on the field's curve, 0 out to 1 in (written by the screen pass, read by the tuner). */
  zoom: 0,
  /** The blended values in use right now. */
  live: { ...SHIPPED.out } as TuneSet,
};

const subs = new Set<() => void>();
export const onTune = (f: () => void) => (subs.add(f), () => void subs.delete(f));
const emit = () => subs.forEach((f) => f());

export function setTune(which: "out" | "in", key: TuneKey, v: number) {
  tune[which][key] = v;
  save();
  emit();
}

export function resetTune() {
  tune.out = { ...SHIPPED.out };
  tune.in = { ...SHIPPED.in };
  try {
    localStorage.removeItem(STORE);
  } catch {
    /* private mode */
  }
  emit();
}

export const tuneEdited = () => {
  try {
    return !!localStorage.getItem(STORE);
  } catch {
    return false;
  }
};

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ out: tune.out, in: tune.in }));
  } catch {
    /* private mode */
  }
}

/** Blend out → in at zoom z (0..1) into tune.live. */
export function blendTune(z: number) {
  tune.zoom = z;
  for (const m of TUNE_META) tune.live[m.key] = tune.out[m.key] + (tune.in[m.key] - tune.out[m.key]) * z;
  return tune.live;
}

let written = "";
/** Write the top scrim's vars to <html> (Graphite only); clear them otherwise. Cheap: only on change. */
export function writeTuneVars(on: boolean) {
  const el = document.documentElement;
  const l = tune.live;
  const key = on ? `${l.topColor.toFixed(3)}|${l.topHeight.toFixed(1)}|${l.glassBlur.toFixed(2)}|${l.glassReach.toFixed(1)}` : "";
  if (key === written) return;
  written = key;
  const vars: [string, string][] = [
    ["--g1t-top", l.topColor.toFixed(3)],
    ["--g1t-top-h", `${l.topHeight.toFixed(1)}px`],
    ["--g1t-glass", `${l.glassBlur.toFixed(2)}px`],
    ["--g1t-glass-reach", `${l.glassReach.toFixed(1)}px`],
  ];
  for (const [k, v] of vars) on ? el.style.setProperty(k, v) : el.style.removeProperty(k);
}
