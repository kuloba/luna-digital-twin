import { create } from "zustand";
import { persist } from "zustand/middleware";
import { clockNow } from "@/lib/clock";
import { vpdOf } from "@/sim/metrics";
import type { SimState } from "@/sim/types";

/*
 * Climate recipes: the day's target curve for each space.
 *
 * A recipe has four metrics (air temperature, humidity, CO2, light) and four periods (night, sunrise, day, sunset).
 * Each period holds one value. Climate values blend over 30 minutes either side of a period edge; light steps.
 *
 * The applied recipe is built from the sim: the day value is the sim's setpoint for that metric, and its band is
 * the sim's low/high. Night, sunrise and sunset values are seed data (the sim holds one setpoint per metric).
 * Drafts are the only thing this page stores. A draft never changes the room: approval happens outside the page.
 */

export type RoomId = "V1" | "V2" | "G1" | "G2" | "G3";
export type RecipeMetric = "temp" | "rh" | "co2" | "light";
export type Period = "night" | "sunrise" | "day" | "sunset";
export type Recipe = Record<RecipeMetric, Record<Period, number>>;

export const ROOM_IDS: RoomId[] = ["V1", "V2", "G1", "G2", "G3"];

/** Periods in clock order from midnight: night, sunrise, day, sunset. */
export const PERIOD_ORDER: Period[] = ["night", "sunrise", "day", "sunset"];
export const PERIOD_LABEL: Record<Period, string> = { night: "Night", sunrise: "Sunrise", day: "Day", sunset: "Sunset" };

interface Window {
  start: number;
  end: number;
}

export interface RoomDef {
  id: RoomId;
  name: string;
  /** The room's crop, for safe bands and plain words. */
  crop: "Lettuce" | "Tomato" | "Cucumber";
  /** Light is on, in hours. Vertical rooms run 05:00 to 21:00 (sim detail: photoperiod 16/8). */
  lightsNote: string;
  windows: Record<Period, Window>;
}

const VERTICAL_WINDOWS: Record<Period, Window> = {
  sunrise: { start: 5, end: 7 },
  day: { start: 7, end: 19 },
  sunset: { start: 19, end: 21 },
  night: { start: 21, end: 5 },
};

// Glasshouse light: 410 µmol/m²/s from 07:00 to 17:10 gives a DLI of 15.0 mol/m²/d, the sim's DLI setpoint.
const GLASS_WINDOWS: Record<Period, Window> = {
  sunrise: { start: 6, end: 7 },
  day: { start: 7, end: 17 + 10 / 60 },
  sunset: { start: 17 + 10 / 60, end: 19 },
  night: { start: 19, end: 6 },
};

export const ROOMS: Record<RoomId, RoomDef> = {
  V1: { id: "V1", name: "Grow room V1", crop: "Lettuce", lightsNote: "Lights 05:00 to 21:00", windows: VERTICAL_WINDOWS },
  V2: { id: "V2", name: "Grow room V2", crop: "Lettuce", lightsNote: "Lights 05:00 to 21:00", windows: VERTICAL_WINDOWS },
  G1: { id: "G1", name: "Glasshouse G1", crop: "Tomato", lightsNote: "Light 07:00 to 17:10", windows: GLASS_WINDOWS },
  G2: { id: "G2", name: "Glasshouse G2", crop: "Tomato", lightsNote: "Light 07:00 to 17:10", windows: GLASS_WINDOWS },
  G3: { id: "G3", name: "Glasshouse G3", crop: "Cucumber", lightsNote: "Light 07:00 to 17:10", windows: GLASS_WINDOWS },
};

/** Map from recipe metric to the sim's metric key. */
export const SIM_KEY: Record<RecipeMetric, "temp" | "rh" | "co2" | "ppfd"> = { temp: "temp", rh: "rh", co2: "co2", light: "ppfd" };

export const METRIC_INFO: Record<RecipeMetric, { label: string; short: string; unit: string; digits: number; step: number }> = {
  temp: { label: "Air temperature", short: "Air temp", unit: "°C", digits: 1, step: 0.1 },
  rh: { label: "Humidity", short: "Humidity", unit: "%", digits: 0, step: 1 },
  co2: { label: "CO₂", short: "CO₂", unit: "ppm", digits: 0, step: 10 },
  light: { label: "Light", short: "Light", unit: "µmol/m²/s", digits: 0, step: 5 },
};

/**
 * Safe band per crop for the day and night values. Seed guidance for the demo: Adam confirms the real limits.
 * A light value of 0 means lights off and is not checked against the band.
 */
export const SAFE_BAND: Record<RoomDef["crop"], Record<RecipeMetric, [number, number]>> = {
  Lettuce: { temp: [15, 24], rh: [50, 80], co2: [400, 1500], light: [150, 350] },
  Tomato: { temp: [16, 28], rh: [55, 85], co2: [400, 1200], light: [150, 600] },
  Cucumber: { temp: [17, 28], rh: [60, 90], co2: [400, 1200], light: [150, 600] },
};

/** Seed values for periods the sim does not hold. The day value always comes from the sim. */
const SEED: Record<RoomId, Record<RecipeMetric, Record<Exclude<Period, "day">, number>>> = {
  V1: {
    temp: { night: 19.8, sunrise: 20.4, sunset: 20.6 },
    rh: { night: 70, sunrise: 68, sunset: 67 },
    co2: { night: 900, sunrise: 1000, sunset: 950 },
    light: { night: 0, sunrise: 285, sunset: 285 },
  },
  V2: {
    temp: { night: 19.8, sunrise: 20.4, sunset: 20.6 },
    rh: { night: 70, sunrise: 68, sunset: 67 },
    co2: { night: 900, sunrise: 1000, sunset: 950 },
    light: { night: 0, sunrise: 285, sunset: 285 },
  },
  G1: {
    temp: { night: 18.6, sunrise: 19.4, sunset: 19.6 },
    rh: { night: 80, sunrise: 78, sunset: 77 },
    co2: { night: 680, sunrise: 740, sunset: 760 },
    light: { night: 0, sunrise: 0, sunset: 0 },
  },
  G2: {
    temp: { night: 18.6, sunrise: 19.4, sunset: 19.6 },
    rh: { night: 80, sunrise: 78, sunset: 77 },
    co2: { night: 680, sunrise: 740, sunset: 760 },
    light: { night: 0, sunrise: 0, sunset: 0 },
  },
  G3: {
    temp: { night: 18.6, sunrise: 19.4, sunset: 19.6 },
    rh: { night: 80, sunrise: 78, sunset: 77 },
    co2: { night: 680, sunrise: 740, sunset: 760 },
    light: { night: 0, sunrise: 0, sunset: 0 },
  },
};

/** The sim's setpoint and band for a room metric, or null when the room lacks it. */
export function simMetric(sim: SimState, room: RoomId, key: RecipeMetric) {
  const m = sim.assets[room]?.metrics[SIM_KEY[key]];
  return m ? { setpoint: m.setpoint, low: m.low, high: m.high, value: m.value } : null;
}

/** The recipe the room is following: sim setpoints for the day, seed values for the rest. */
export function appliedRecipe(sim: SimState, room: RoomId): Recipe {
  const out = {} as Recipe;
  for (const key of Object.keys(METRIC_INFO) as RecipeMetric[]) {
    const sm = simMetric(sim, room, key);
    const seed = SEED[room][key];
    out[key] = {
      night: seed.night,
      sunrise: seed.sunrise,
      day: sm?.setpoint ?? seed.sunrise,
      sunset: seed.sunset,
    };
  }
  return out;
}

/** Hours a period lasts. */
export function periodHours(room: RoomId, p: Period) {
  const w = ROOMS[room].windows[p];
  return (w.end - w.start + 24) % 24;
}

/** Demo clock as decimal hours (local time), e.g. 10:40 is 10.667. */
export function hourOf(ms: number) {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

const mod24 = (h: number) => ((h % 24) + 24) % 24;
const lerp = (a: number, b: number, w: number) => a + (b - a) * w;

/**
 * Target for one metric at a clock hour. Climate values blend 30 minutes either side of each period edge;
 * light steps at the edge. Between edges the value is the period's value, so 10:40 gives the day value exactly.
 */
export function targetAt(room: RoomId, values: Record<Period, number>, metric: RecipeMetric, hour: number): number {
  const h = mod24(hour);
  const order = [...PERIOD_ORDER].sort((a, b) => ROOMS[room].windows[a].start - ROOMS[room].windows[b].start);
  // Find the period that holds h, cyclically.
  let idx = 0;
  for (let i = 0; i < order.length; i++) {
    const w = ROOMS[room].windows[order[i]];
    const len = (w.end - w.start + 24) % 24;
    if (mod24(h - w.start) < len) {
      idx = i;
      break;
    }
  }
  const n = order.length;
  const cur = order[idx];
  const prev = order[(idx - 1 + n) % n];
  const next = order[(idx + 1) % n];
  const w = ROOMS[room].windows[cur];
  const len = (w.end - w.start + 24) % 24;
  const dStart = mod24(h - w.start);
  const dEnd = mod24(w.start + len - h);
  let v = values[cur];
  if (metric === "light") return v;
  if (dStart < 0.5) v = lerp(values[prev], values[cur], dStart + 0.5);
  else if (dEnd < 0.5) v = lerp(values[cur], values[next], 0.5 - dEnd);
  return v;
}

/** Whole-day curve for one metric, one point per minute (0 to 1439). */
export function curveFor(room: RoomId, values: Record<Period, number>, metric: RecipeMetric): number[] {
  return Array.from({ length: 1440 }, (_, m) => targetAt(room, values, metric, (m + 0.5) / 60));
}

/** Daily light integral, mol/m²/d: PPFD × seconds in each period, summed over the day, divided by 1e6. */
export function dliOf(room: RoomId, light: Record<Period, number>) {
  return PERIOD_ORDER.reduce((acc, p) => acc + (light[p] * 3600 * periodHours(room, p)) / 1e6, 0);
}

/** VPD (kPa) for one period from a recipe's temperature and humidity. */
export function vpdFor(recipe: Recipe, p: Period) {
  return vpdOf(recipe.temp[p], recipe.rh[p]);
}

/* ------------------------------------------------------------------ */
/* Drafts                                                              */
/* ------------------------------------------------------------------ */

export interface Draft {
  values: Recipe;
  /** draft: saved on this device. waiting: Adam or Dev have been asked. */
  status: "draft" | "waiting";
  /** Room the values were copied from. */
  from?: RoomId;
  taskId?: string;
  savedAt: number;
}

interface RecipeStore {
  /** Saved drafts. Persisted in localStorage. */
  drafts: Partial<Record<RoomId, Draft>>;
  /** Edits not yet saved. Memory only. */
  working: Partial<Record<RoomId, Recipe>>;
  edit(room: RoomId, base: Recipe, metric: RecipeMetric, period: Period, value: number): void;
  save(room: RoomId): void;
  ask(room: RoomId, taskId: string): void;
  discard(room: RoomId): void;
  copyAsDraft(to: RoomId, values: Recipe, from: RoomId): void;
}

const clone = (r: Recipe): Recipe => ({
  temp: { ...r.temp },
  rh: { ...r.rh },
  co2: { ...r.co2 },
  light: { ...r.light },
});

/** The current recipe for a room while it is being edited: unsaved edits, then the saved draft, then the applied recipe. */
export function currentFor(room: RoomId, base: Recipe, s: Pick<RecipeStore, "drafts" | "working">): Recipe {
  return s.working[room] ?? s.drafts[room]?.values ?? base;
}

export const useRecipes = create<RecipeStore>()(
  persist(
    (set, get) => ({
      drafts: {},
      working: {},
      edit(room, base, metric, period, value) {
        const cur = clone(currentFor(room, base, get()));
        cur[metric][period] = value;
        set((s) => ({ working: { ...s.working, [room]: cur } }));
      },
      save(room) {
        const w = get().working[room];
        if (!w) return;
        set((s) => {
          const { [room]: _drop, ...rest } = s.working;
          const prev = s.drafts[room];
          return { working: rest, drafts: { ...s.drafts, [room]: { values: w, status: "draft", from: prev?.from, savedAt: clockNow() } } };
        });
      },
      ask(room, taskId) {
        const s = get();
        const values = s.working[room] ?? s.drafts[room]?.values;
        if (!values) return;
        set((st) => {
          const { [room]: _drop, ...rest } = st.working;
          const prev = st.drafts[room];
          return { working: rest, drafts: { ...st.drafts, [room]: { values, status: "waiting", from: prev?.from, taskId, savedAt: clockNow() } } };
        });
      },
      discard(room) {
        set((s) => {
          const { [room]: _w, ...working } = s.working;
          const { [room]: _d, ...drafts } = s.drafts;
          return { working, drafts };
        });
      },
      copyAsDraft(to, values, from) {
        set((s) => {
          const { [to]: _w, ...working } = s.working;
          return { working, drafts: { ...s.drafts, [to]: { values: clone(values), status: "draft", from, savedAt: clockNow() } } };
        });
      },
    }),
    {
      name: "luna.recipes.v1",
      partialize: (s) => ({ drafts: s.drafts }),
    },
  ),
);
