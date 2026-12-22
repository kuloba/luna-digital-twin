import { barrieNow } from "@/lib/clock";
import { CART, ROWS, TOWER, type RowSpec } from "./spec";

/**
 * Simulated telemetry for Barrie GY1, deterministic from the demo clock so
 * every viewer sees the same room: one climate zone, one reservoir feeding
 * every tower, and fourteen rows of leafy greens at different points in
 * a five-week tower cycle.
 */

export type Crop = "Butterhead" | "Green oakleaf" | "Red oakleaf" | "Romaine" | "Genovese basil" | "Lacinato kale" | "Arugula";

export const CROP: Record<Crop, { leaf: string; leaf2: string; cycle: number; gPerSite: number }> = {
  Butterhead: { leaf: "#7cc46a", leaf2: "#a7d98b", cycle: 35, gPerSite: 150 },
  "Green oakleaf": { leaf: "#5fb75a", leaf2: "#93d07a", cycle: 35, gPerSite: 130 },
  "Red oakleaf": { leaf: "#8c3f4f", leaf2: "#6f9d4c", cycle: 38, gPerSite: 125 },
  Romaine: { leaf: "#4f9f48", leaf2: "#7fbf62", cycle: 40, gPerSite: 170 },
  "Genovese basil": { leaf: "#3f8f3a", leaf2: "#5aa84f", cycle: 32, gPerSite: 90 },
  "Lacinato kale": { leaf: "#3c6b4a", leaf2: "#557f5c", cycle: 42, gPerSite: 140 },
  Arugula: { leaf: "#5c9e3e", leaf2: "#86bd5c", cycle: 28, gPerSite: 70 },
};

const DAY = 86_400_000;
/** The moment the demo opens; days count on from here. */
const T0 = barrieNow();

type Plan = { crop: Crop; day: number; note?: { mark: "warn" | "info"; text: string; cart?: number }; harvested?: number };

/** Each row's crop and day in cycle when the demo opens. */
const PLAN: Record<string, Plan> = {
  L1: { crop: "Butterhead", day: 28 },
  L2: { crop: "Green oakleaf", day: 12 },
  L3: { crop: "Romaine", day: 39, note: { mark: "info", text: "Ready to harvest tomorrow" } },
  L4: { crop: "Red oakleaf", day: 19 },
  L5: { crop: "Genovese basil", day: 24 },
  L6: { crop: "Lacinato kale", day: 8 },
  L7: { crop: "Arugula", day: 2, note: { mark: "info", text: "Transplanted Monday" } },
  R1: { crop: "Butterhead", day: 22 },
  R2: { crop: "Green oakleaf", day: 30 },
  R3: { crop: "Butterhead", day: 35, harvested: 9, note: { mark: "info", text: "Harvest under way · 9 of 24 towers cut" } },
  R4: { crop: "Genovese basil", day: 15 },
  R5: { crop: "Red oakleaf", day: 26, note: { mark: "warn", text: "Cart 2 drip flow 18% low · check emitters", cart: 1 } },
  R6: { crop: "Romaine", day: 6 },
  R7: { crop: "Lacinato kale", day: 17 },
};

export interface RowState {
  row: RowSpec;
  crop: Crop;
  day: number;
  cycle: number;
  /** 0 … 1 through the cycle. */
  growth: number;
  /** Towers still standing with crop (the rest were cut today). */
  towersPlanted: number;
  mark: "ok" | "warn" | "info";
  note?: string;
  /** Cart (0-based) the note is about. */
  cart?: number;
  /** Estimated fresh weight on the row now (kg). */
  kg: number;
  /** Days to harvest. */
  toHarvest: number;
}

export function rowState(id: string, now = barrieNow()): RowState {
  const row = ROWS.find((r) => r.id === id)!;
  const p = PLAN[id];
  const c = CROP[p.crop];
  const day = Math.min(c.cycle, p.day + (now - T0) / DAY);
  const growth = Math.min(1, Math.max(0.04, day / c.cycle));
  const towers = CART.perRow * CART.towers;
  const towersPlanted = towers - (p.harvested ?? 0);
  // Fresh weight follows a logistic curve through the cycle.
  const w = 1 / (1 + Math.exp(-9 * (growth - 0.62)));
  const kg = (towersPlanted * TOWER.sites * c.gPerSite * w) / 1000;
  return {
    row,
    crop: p.crop,
    day,
    cycle: c.cycle,
    growth,
    towersPlanted,
    mark: p.note?.mark ?? "ok",
    note: p.note?.text,
    cart: p.note?.cart,
    kg,
    toHarvest: Math.max(0, c.cycle - day),
  };
}

export const rowStates = (now = barrieNow()) => ROWS.map((r) => rowState(r.id, now));

/* ------------------------------------------------------------------ */
/* Room climate and fertigation                                       */
/* ------------------------------------------------------------------ */

/** Lights on 06:00 → 24:00 (18 h photoperiod). */
export function lightsOn(now = barrieNow()) {
  const h = new Date(now).getHours();
  return h >= 6;
}

const wave = (t: number, period: number, phase = 0) => Math.sin((t / period) * Math.PI * 2 + phase);
/** Cheap deterministic jitter so values breathe without a random source. */
const jitter = (t: number, k: number) => 0.5 * wave(t, 97_000 * k, k) + 0.3 * wave(t, 41_000 * k, 2 * k) + 0.2 * wave(t, 13_000 * k, 3 * k);

export interface Climate {
  temp: number;
  rh: number;
  vpd: number;
  co2: number;
  ppfd: number;
  airflow: number;
  lights: boolean;
}

export function climate(now = barrieNow()): Climate {
  const on = lightsOn(now);
  const hour = new Date(now).getHours() + new Date(now).getMinutes() / 60;
  const temp = (on ? 22.2 : 19.6) + 0.35 * wave(hour, 24, 1.2) + 0.18 * jitter(now, 1);
  const rh = (on ? 66 : 72) + 1.6 * jitter(now, 2);
  const svp = 0.6108 * Math.exp((17.27 * temp) / (temp + 237.3));
  const vpd = svp * (1 - rh / 100);
  const co2 = on ? 920 + 35 * jitter(now, 3) : 520 + 20 * jitter(now, 3);
  const ppfd = on ? 235 + 6 * jitter(now, 4) : 0;
  return { temp, rh, vpd, co2, ppfd, airflow: 0.42 + 0.04 * jitter(now, 5), lights: on };
}

export interface Fertigation {
  /** Reservoir fill, 0 … 1 of 400 US gal. */
  level: number;
  gallons: number;
  ec: number;
  ph: number;
  waterTemp: number;
  do: number;
  /** Supply pump: on for 15 min, rest 15 min while lights are on. */
  pump: boolean;
  /** Litres per minute through the header when the pump runs. */
  flow: number;
  nextTopUpMin: number;
}

export const RESERVOIR_GAL = 400;

export function fertigation(now = barrieNow()): Fertigation {
  const on = lightsOn(now);
  // Draw-down over the day, topped back up at 06:00 and 18:00.
  const h = new Date(now).getHours() + new Date(now).getMinutes() / 60;
  const since = (h - 6 + 24) % 12;
  const level = 0.92 - since * 0.026 + 0.004 * jitter(now, 6);
  const cycleMin = (now / 60_000) % 30;
  const pump = on && cycleMin < 15;
  return {
    level,
    gallons: level * RESERVOIR_GAL,
    ec: 1.62 + 0.03 * jitter(now, 7) + since * 0.004,
    ph: 5.92 + 0.05 * jitter(now, 8) + since * 0.008,
    waterTemp: 19.4 + 0.2 * jitter(now, 9),
    do: 7.6 + 0.2 * jitter(now, 10),
    pump,
    flow: pump ? 38.5 + 0.6 * jitter(now, 11) : 0,
    nextTopUpMin: Math.round((12 - since) * 60),
  };
}

/** The last 24 h at 30-minute steps, for sparklines. */
export function history<T>(fn: (t: number) => T, pick: (v: T) => number, now = barrieNow(), points = 48) {
  return Array.from({ length: points }, (_, i) => pick(fn(now - (points - 1 - i) * 30 * 60_000)));
}
