import { stockDeliveryAt } from "@/sim/timetravel";
import type { SimState } from "@/sim/types";

/*
 * Water and feed: the numbers the page needs that the sim does not carry.
 * Everything here is deterministic (no Math.random): the same day always gives the same shots.
 */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Stock tanks lose this many % a day at today's draw (same rule as the engine: daysLeft = level / 100 * 7.2). */
export const TANK_BURN_PER_DAY = 100 / 7.2;

/** Level Stock B is refilled to on delivery (timetravel.ts). */
export const STOCK_REFILL = 96;

/** The order the reorder card places (ExecView): 12 m³ at 100×. */
export const STOCK_B_ORDER = "12 m³ (100×)";

/** Shots a glasshouse compartment takes in a day, before the day's jitter. The sim has no shot count, so these are seed. */
const SHOT_TOTAL: Record<"G1" | "G2" | "G3", number> = { G1: 52, G2: 48, G3: 44 };

/** Drain figures for the two rooms. The sim has drain sensors on the glasshouse only, so these are seed, in band. */
export const ROOM_DRAIN: Record<"V1" | "V2", { pct: number; ec: number }> = {
  V1: { pct: 24, ec: 2.3 },
  V2: { pct: 26, ec: 2.4 },
};

/** Deterministic 0–1 value from a string (FNV-1a). */
export function hash01(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

/** Local calendar day as YYYY-MM-DD, for seeding a day's shots. */
export function dayKey(at: number) {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Shots per clock hour (24 values, index = hour of day) for one compartment on one day.
 * Irrigation runs in the light: 05:00 to 21:00, heaviest around 13:00. Counts sum to the day's total.
 */
export function shotsByHour(id: "G1" | "G2" | "G3", at: number): number[] {
  const key = dayKey(at);
  const total = SHOT_TOTAL[id] + Math.round((hash01(`${key}${id}`) - 0.5) * 6);
  const weights = Array.from({ length: 24 }, (_, h) => (h >= 5 && h < 21 ? Math.sin((Math.PI * (h + 0.5 - 5)) / 16) ** 2 : 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  const counts = weights.map((w) => Math.round((total * w) / sum));
  // Rounding can leave the day off by a shot or two: put the difference on the midday peak.
  const diff = total - counts.reduce((a, b) => a + b, 0);
  counts[13] += diff;
  return counts;
}

/** Split an hour's shots into done and planned for the clock time `now`. The current hour is pro-rated by minute. */
export function shotSplit(counts: number[], now: number) {
  const d = new Date(now);
  const nowH = d.getHours();
  const frac = d.getMinutes() / 60;
  return counts.map((n, h) => {
    if (h < nowH) return { n, done: n, planned: 0 };
    if (h === nowH) {
      const done = Math.round(n * frac);
      return { n, done, planned: n - done };
    }
    return { n, done: 0, planned: n };
  });
}

/** Shots done and planned today for a compartment. */
export function shotTotals(id: "G1" | "G2" | "G3", now: number) {
  const split = shotSplit(shotsByHour(id, now), now);
  return {
    total: split.reduce((a, s) => a + s.n, 0),
    done: split.reduce((a, s) => a + s.done, 0),
    planned: split.reduce((a, s) => a + s.planned, 0),
  };
}

/**
 * Level of a stock tank, hour by hour, from now for `hours` hours.
 * Falls at today's draw; if a delivery lands, the level is at the refill mark from that moment on.
 * Never below zero.
 */
export function levelCurve(level: number, now: number, hours: number, deliveryAt?: number): (number | null)[] {
  return Array.from({ length: hours + 1 }, (_, h) => {
    const at = now + h * HOUR;
    const v = deliveryAt != null && at >= deliveryAt ? STOCK_REFILL - TANK_BURN_PER_DAY * ((at - deliveryAt) / DAY) : level - TANK_BURN_PER_DAY * (h / 24);
    return Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
  });
}

/** The time a delivery lands if Stock B were ordered at `now`: the same rule the reorder card uses. */
export function deliveryIfOrderedNow(live: SimState, now: number) {
  return stockDeliveryAt({ ...live, actions: { ...live.actions, "reorder-stock-b": now } });
}

/** When a tank runs out at today's draw, from its level in %. */
export function emptyAt(level: number, now: number) {
  return now + (level / TANK_BURN_PER_DAY) * DAY;
}
