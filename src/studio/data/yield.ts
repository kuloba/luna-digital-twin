import { compartmentForecast, summarise, FORECAST_DAYS } from "@/sim/cv";
import { dayYieldKg } from "@/sim/timetravel";
import type { Batch, CompartmentCv, CropType, Order, SimState } from "@/sim/types";

/*
 * Yield page data. Every number comes from the live simulation; nothing here is
 * seeded. Pure functions of (state, now) so the page reads the same at any time.
 */

export const DAY = 86_400_000;
export const GLASSHOUSE = ["G1", "G2", "G3"] as const;
export type CompartmentId = (typeof GLASSHOUSE)[number];

/** Share of the full-day plan that should be in by a given time: 05:00 to 17:00 ramp. Same curve as `paceShare` in src/sim/insight.ts (not exported there). */
export function paceShare(now: number) {
  const d = new Date(now);
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}

/** Start of the local calendar day `offset` days from `now`, at noon (safe from DST edges). */
export function dayAt(now: number, offset: number) {
  const d = new Date(now);
  d.setDate(d.getDate() + offset);
  d.setHours(12, 0, 0, 0);
  return d.getTime();
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Short axis label: "Tue 22". Written out here, not localised, so every viewer sees the same line. */
export const shortDay = (at: number) => {
  const d = new Date(at);
  return `${DOW[d.getDay()]} ${d.getDate()}`;
};

/** Longer label for a day in a table: "Tue 22 Dec". */
export const longDay = (at: number) => {
  const d = new Date(at);
  return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
};

/** ISO date (local) used as the Harvest plan param, e.g. "2026-12-22". */
export function isoDay(at: number) {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ------------------------------------------------------------------ */
/* Today                                                               */
/* ------------------------------------------------------------------ */

export function todayPicture(live: SimState, now: number) {
  const plan = live.kpis.yieldPlanKg;
  const paced = plan * paceShare(now);
  const picked = live.kpis.yieldTodayKg;
  return { picked, paced, plan, vsPlan: paced > 0 ? picked / paced - 1 : 0 };
}

/* ------------------------------------------------------------------ */
/* Past 7 days: the same per-day figure the timeline shows (dayYieldKg)  */
/* ------------------------------------------------------------------ */

export interface PastDay {
  at: number;
  label: string;
  kg: number;
  plan: number;
}

export function pastWeek(live: SimState, now: number): PastDay[] {
  const out: PastDay[] = [];
  for (let d = -7; d <= -1; d++) {
    const at = dayAt(now, d);
    out.push({ at, label: shortDay(at), kg: dayYieldKg(live, d), plan: live.kpis.yieldPlanKg });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Next 14 days: glasshouse picks from the crop vision                 */
/* ------------------------------------------------------------------ */

export interface ForecastDay {
  at: number;
  label: string;
  date: string;
  byComp: Record<CompartmentId, number>;
  total: number;
}

export interface CompartmentForecast {
  id: CompartmentId;
  crop: CompartmentCv["crop"];
  /** Fruit already at pick colour: the backlog. */
  readyNowKg: number;
  /** kg reaching pick colour on each of the next 14 days. */
  days: number[];
  /** Ready now plus days 1 to 7 (matches summarise().readyKg7d). */
  readyKg7d: number;
  /** Ready now plus all 14 days. */
  total14: number;
}

export function compartmentForecasts(live: SimState): CompartmentForecast[] {
  return GLASSHOUSE.map((id) => {
    const comp = live.cv[id];
    const f = compartmentForecast(comp);
    const s = summarise(Object.values(comp.plants), comp.crop);
    return {
      id,
      crop: comp.crop,
      readyNowKg: f.readyNowKg,
      days: f.days,
      readyKg7d: s.readyKg7d,
      total14: f.readyNowKg + f.days.reduce((a, b) => a + b, 0),
    };
  });
}

export function nextFortnight(live: SimState, now: number): ForecastDay[] {
  const fc = compartmentForecasts(live);
  return Array.from({ length: FORECAST_DAYS }, (_, i) => {
    const at = dayAt(now, i + 1);
    const byComp = { G1: 0, G2: 0, G3: 0 } as Record<CompartmentId, number>;
    for (const c of fc) byComp[c.id] = c.days[i] ?? 0;
    const total = byComp.G1 + byComp.G2 + byComp.G3;
    return { at, label: shortDay(at), date: isoDay(at), byComp, total };
  });
}

/* ------------------------------------------------------------------ */
/* Grade A and crops                                                   */
/* ------------------------------------------------------------------ */

/** kpis.gradeA is a percentage (94.6); batch gradeA is a share (0.946). */
export const siteGradeA = (live: SimState) => live.kpis.gradeA;
export const gradeTarget = (live: SimState) => live.kpis.gradeATarget;

export interface CropRow {
  crop: CropType;
  name: string;
  comps: CompartmentId[];
  forecastKg: number;
  readyNowKg: number;
  share: number;
  /** Grade A in percent, weighted by batch forecast kg. */
  gradeA: number | null;
  batches: Batch[];
}

const CROP_NAME: Partial<Record<CropType, string>> = { TOMATO: "Tomato", CUCUMBER: "Mini cucumber" };

export function cropRows(live: SimState, fc: CompartmentForecast[]): CropRow[] {
  const byCrop = new Map<CropType, CropRow>();
  for (const c of fc) {
    const crop: CropType = c.crop === "CUCUMBER" ? "CUCUMBER" : "TOMATO";
    const row = byCrop.get(crop) ?? { crop, name: CROP_NAME[crop] ?? crop, comps: [], forecastKg: 0, readyNowKg: 0, share: 0, gradeA: null, batches: [] };
    row.comps.push(c.id);
    row.forecastKg += c.total14;
    row.readyNowKg += c.readyNowKg;
    byCrop.set(crop, row);
  }
  const total = [...byCrop.values()].reduce((a, r) => a + r.forecastKg, 0);
  const batches = Object.values(live.batches);
  for (const row of byCrop.values()) {
    row.share = total > 0 ? row.forecastKg / total : 0;
    row.batches = batches.filter((b) => b.cropType === row.crop);
    const w = row.batches.reduce((a, b) => a + b.forecastKg, 0);
    row.gradeA = w > 0 ? (row.batches.reduce((a, b) => a + b.gradeA * b.forecastKg, 0) / w) * 100 : null;
  }
  return [...byCrop.values()].sort((a, b) => b.forecastKg - a.forecastKg);
}

/* ------------------------------------------------------------------ */
/* Promised against ready: orders grouped by order.id, then by day      */
/* ------------------------------------------------------------------ */

export interface OrderRow {
  id: string;
  customer: string;
  truckId: string;
  cases: number;
  dueAt: number;
  dayKey: string;
  dayLabel: string;
  batches: Batch[];
  /** Forecast kg of the batches on this order (no case weight in the sim, so not compared to cases). */
  forecastKg: number;
}

export function ordersByDay(live: SimState, now: number): OrderRow[] {
  const map = new Map<string, OrderRow>();
  for (const b of Object.values(live.batches)) {
    const o: Order | undefined = b.order;
    if (!o) continue;
    const due = new Date(o.dueAt).getTime();
    const row = map.get(o.id) ?? {
      id: o.id,
      customer: o.customer.split(" · ")[0],
      truckId: o.truckId,
      cases: o.cases,
      dueAt: due,
      dayKey: "",
      dayLabel: "",
      batches: [],
      forecastKg: 0,
    };
    row.batches.push(b);
    row.forecastKg += b.forecastKg;
    row.dueAt = Math.min(row.dueAt, due);
    map.set(o.id, row);
  }
  const rows = [...map.values()].map((r) => {
    const key = isoDay(r.dueAt);
    const isToday = key === isoDay(now);
    return { ...r, batches: r.batches.sort((a, b) => a.code.localeCompare(b.code)), dayKey: key, dayLabel: isToday ? "Today" : longDay(r.dueAt) };
  });
  return rows.sort((a, b) => a.dueAt - b.dueAt);
}

/** Stage names as the floor says them, for the orders table. */
export const STAGE_SHORT: Record<string, string> = { SEEDING: "Seeding", CULTIVATION: "Cultivation", HARVEST: "Harvest", QUALITY: "Quality", COLD_CHAIN: "Cold chain" };

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/** Rows for the CSV export: the next 14 days by compartment, then the past 7 days against plan. Kilos, one decimal place. */
export function csvRows(live: SimState, now: number): (string | number)[][] {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const fwd = nextFortnight(live, now);
  const past = pastWeek(live, now);
  return [
    ["Glasshouse picks, next 14 days (kg)"],
    ["Day", "Date", "G1 kg", "G2 kg", "G3 kg", "Total kg"],
    ...fwd.map((d) => [d.label, d.date, r1(d.byComp.G1), r1(d.byComp.G2), r1(d.byComp.G3), r1(d.total)]),
    [],
    ["Site harvest, past 7 days (kg)"],
    ["Day", "Date", "Harvested kg", "Plan kg", "Share of plan"],
    ...past.map((d) => [d.label, isoDay(d.at), r1(d.kg), r1(d.plan), `${Math.round((d.kg / d.plan) * 1000) / 10}`]),
  ];
}

