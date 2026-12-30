import type { Asset, Batch, CompartmentCv, MetricKey, SimState, StageKey, StageVisit } from "@/sim/types";
import { STAGES } from "@/sim/types";
import { summarise } from "@/sim/cv";
import { travel } from "@/sim/timetravel";
import { clockNow } from "@/lib/clock";
import { formatClock } from "@/lib/format";

/*
 * Batch helpers for the Crops page. Everything the simulation has is read from
 * `sim`; the few things it lacks (season plan, crop-vision target bands) are
 * small seed values keyed by real batch codes.
 */

/** Season plan in kg per batch code. The sim has a forecast only; the plan is seed data kept close to it. */
export const PLAN_KG: Record<string, number> = {
  "LET-1124": 760,
  "LET-1127": 700,
  "STR-1102": 1_290,
  "BAS-1131": 400,
  "ARU-1129": 350,
  "KAL-1135": 450,
  "MIC-1140": 210,
  "LET-1138": 760,
  "TOM-1088": 9_800,
  "TOM-1092": 10_400,
  "CUC-1118": 7_100,
  "LET-1119": 730,
  "BAS-1115": 400,
  "ARU-1121": 350,
};

/** Target bands for crop-vision readings (seed targets; the sim carries no band for these). */
export const CV_BANDS = {
  height: [2.8, 3.3] as [number, number],
  stem: [9, 12] as [number, number],
};

/** Tower and compartment readings shown on Growth, with the metric they come from. */
export const TOWER_READINGS: { key: MetricKey; label: string }[] = [
  { key: "ec", label: "EC" },
  { key: "ph", label: "pH" },
  { key: "ppfd", label: "PPFD" },
  { key: "waterTemp", label: "Root zone" },
  { key: "do", label: "Dissolved O₂" },
];

/** Climate charts for a room. */
export const CLIMATE_KEYS: { key: MetricKey; label: string }[] = [
  { key: "temp", label: "Air temperature" },
  { key: "rh", label: "Relative humidity" },
  { key: "vpd", label: "VPD" },
  { key: "co2", label: "CO₂" },
];

/** Stage names as the floor says them. Cultivation covers the glasshouse and the vertical rooms alike. */
const STAGE_NAME: Partial<Record<StageKey, string>> = { CULTIVATION: "Cultivation" };
export const stageLabel = (key: Batch["stage"]) => STAGE_NAME[key] ?? STAGES.find((s) => s.key === key)?.label ?? key;
export const stageShort = (key: Batch["stage"]) => STAGE_NAME[key] ?? STAGES.find((s) => s.key === key)?.short ?? key;
export const stageIndex = (key: Batch["stage"]) => Math.max(0, STAGES.findIndex((s) => s.key === key));

export const planKg = (b: Batch) => PLAN_KG[b.code] ?? b.forecastKg;

/** Share of the cycle used, 0 to 1. */
export const cycleShare = (b: Batch) => Math.min(1, b.cycleDay / Math.max(1, b.cycleDays));

/** The route visit the batch is in now; falls back to the stage it is registered in. */
export function activeVisit(b: Batch): StageVisit | undefined {
  return b.route.find((v) => v.status === "ACTIVE") ?? b.route.find((v) => v.stage === b.stage) ?? b.route[0];
}

/** Where the batch is now, as ids (used in lists). */
export function placeIds(visit: StageVisit | undefined): string[] {
  return visit?.assetIds ?? [];
}

/** The first sentence of the sim's headline: the one-line status. */
export function firstSentence(text: string) {
  return text.split(/(?<=[.!?])\s+/)[0] ?? text;
}

/** The last sentence: the reason a batch is not healthy, as the sim words it. */
export function lastSentence(text: string) {
  const parts = text.split(/(?<=[.!?])\s+/);
  return parts[parts.length - 1] ?? text;
}

/** Reason shown on a list row, only when the batch is not healthy. */
export function reasonFor(b: Batch): string | undefined {
  if (b.health === "HEALTHY") return undefined;
  const r = lastSentence(b.headline);
  return r === firstSentence(b.headline) ? b.headline : r;
}

/** When the batch leaves: the order's due time, or the planned cold-chain exit. */
export function dispatchMs(b: Batch): number {
  if (b.order) return Date.parse(b.order.dueAt);
  const cold = b.route.find((v) => v.stage === "COLD_CHAIN");
  return cold ? Date.parse(cold.exitedAt) : clockNow();
}

const DAY = 86_400_000;

/** "Today 14:00", "Tomorrow 09:00", "Wed 23 Dec 14:00" within two days; beyond that the day only: "Thu 24 Dec". */
/** When a stage runs, start to end: dates for the stages that take days, clock times for the ones that take hours (today unless it says another day). */
export function rangeLabel(from: number, to: number) {
  const a = new Date(from);
  const z = new Date(to);
  const date = (x: Date) => x.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  if (to - from < DAY) {
    const today = date(new Date(clockNow()));
    const start = `${date(a) === today ? "" : `${date(a)} `}${formatClock(from)}`;
    return `${start}–${date(z) === date(a) ? "" : `${date(z)} `}${formatClock(to)}`;
  }
  return a.getMonth() === z.getMonth() && a.getFullYear() === z.getFullYear() ? `${a.getDate()} – ${date(z)}` : `${date(a)} – ${date(z)}`;
}

export function dayLabel(ms: number) {
  const d = new Date(ms);
  const now = new Date(clockNow());
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((midnight(d) - midnight(now)) / DAY);
  const day = diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return Math.abs(diff) <= 2 ? `${day} ${formatClock(ms)}` : day;
}

/** Due or event time for a list: the clock alone today, "tomorrow 06:30", or the day and clock ("Wed 23 Dec 06:30"). */
export function dueLabel(ms: number) {
  const d = new Date(ms);
  const now = new Date(clockNow());
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((midnight(d) - midnight(now)) / DAY);
  if (diff === 0) return formatClock(ms);
  if (diff === 1) return `tomorrow ${formatClock(ms)}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${formatClock(ms)}`;
}

/** Crop-vision rows that carry this batch, in compartment order. */
export function batchRowIds(b: Batch, sim: SimState): string[] {
  const out: string[] = [];
  for (const comp of Object.values(sim.cv)) {
    for (const r of comp.rows) if (sim.assets[r.id]?.batchId === b.id) out.push(r.id);
  }
  return out;
}

/** The next move for a batch, with its date: the next stage, or the load when it is in cold chain. */
export function nextStep(b: Batch): { text: string; at: number } | undefined {
  const cur = activeVisit(b);
  const i = cur ? b.route.indexOf(cur) : -1;
  const nxt = i >= 0 ? b.route[i + 1] : undefined;
  if (cur && nxt) return { text: `Move to ${stageLabel(nxt.stage)}`, at: Date.parse(cur.exitedAt) };
  if (b.order) return { text: `Load on ${b.order.truckId}`, at: Date.parse(b.order.dueAt) };
  return undefined;
}

/** One sentence on how the batch is doing: health first, then pace against the season plan and Grade A against target. */
export function verdictFor(b: Batch, gradeTarget: number): string {
  if (b.health !== "HEALTHY") return `${b.health === "AT_RISK" ? "At risk" : "Needs a look"}. ${reasonFor(b) ?? ""}`.trim();
  const behind = b.forecastKg < planKg(b) * 0.98;
  const gradeLow = b.gradeA * 100 < gradeTarget;
  if (behind && gradeLow) return "Healthy, but behind the season plan and Grade A is under target.";
  if (behind) return "Healthy, but the forecast is behind the season plan.";
  if (gradeLow) return "Healthy and on plan, but Grade A is under target.";
  return "On track for the season plan, with Grade A on target.";
}

/** Rooms and compartments that the batch grows in, from its cultivation visit. */
export function growRooms(b: Batch, sim: SimState): Asset[] {
  const visit = b.route.find((v) => v.stage === "CULTIVATION");
  const seen = new Set<string>();
  const out: Asset[] = [];
  for (const id of visit?.assetIds ?? []) {
    const a = sim.assets[id];
    const room = a?.roomId ?? (sim.assets[id]?.kind === "COMPARTMENT" ? id : undefined);
    if (!room || seen.has(room)) continue;
    const r = sim.assets[room];
    if (r && Object.keys(r.metrics).length) {
      seen.add(room);
      out.push(r);
    }
  }
  return out;
}

/** Tower assets the batch sits in (for the lettuce-style readings). */
export function towersOf(b: Batch, sim: SimState): Asset[] {
  const visit = b.route.find((v) => v.stage === "CULTIVATION");
  return (visit?.assetIds ?? []).map((id) => sim.assets[id]).filter((a): a is Asset => !!a && a.kind === "TOWER");
}

/** The crop-vision compartment for a tomato or cucumber batch. */
export function visionCompartment(b: Batch, sim: SimState): CompartmentCv | undefined {
  const visit = b.route.find((v) => v.stage === "CULTIVATION");
  for (const id of visit?.assetIds ?? []) {
    if (sim.cv[id]) return sim.cv[id];
  }
  return undefined;
}

/** Crop-vision summary of a compartment, scaled as the twin scales it (see cv.ts). */
export const visionSummary = (comp: CompartmentCv) => summarise(Object.values(comp.plants), comp.crop, comp.imagesToday);

/** Rank of a batch in stage order, then by code: the default order of the list. */
export const defaultOrder = (a: Batch, b: Batch) => stageIndex(a.stage) - stageIndex(b.stage) || a.code.localeCompare(b.code);

/** The room (or compartment) a batch grows in, and the climate readings of it that sit outside their band now. */
export function climateNow(b: Batch, sim: SimState): { rooms: Asset[]; out: string[] } {
  const rooms = growRooms(b, sim);
  const out: string[] = [];
  for (const r of rooms) {
    for (const { key, label } of CLIMATE_KEYS) {
      const m = r.metrics[key];
      if (m && !inBand(m.value, m.low, m.high)) out.push(`${label}, ${r.name}`);
    }
  }
  return { rooms, out };
}

/**
 * Hourly room readings over the last `hours` for the given metrics, oldest first. Each hour is rebuilt the way the
 * time bar rebuilds history (`travel`) and averaged over its window of sensor samples. `live` is the untravelled state.
 */
export function climateHistory(live: SimState, roomId: string, keys: MetricKey[], now: number, hours: number): Partial<Record<MetricKey, { at: number; v: number }[]>> {
  const out: Partial<Record<MetricKey, { at: number; v: number }[]>> = {};
  // Only this room is rebuilt: the time bar's `travel` works asset by asset, so a one-room state gives the same readings in a fraction of the time.
  const one = { ...live, assets: { [roomId]: live.assets[roomId] } } as SimState;
  for (let k = hours - 1; k >= 0; k--) {
    const end = now - k * 3_600_000 - 60_000;
    const room = travel(one, (end - now) / DAY, now).assets[roomId];
    for (const key of keys) {
      const hist = room?.metrics[key]?.history ?? [];
      if (!hist.length) continue;
      (out[key] ??= []).push({ at: end, v: hist.reduce((a, x) => a + x, 0) / hist.length });
    }
  }
  return out;
}

/** Reading in a band: 'in' when value is inside [low, high], else 'out'. */
export const inBand = (v: number, low?: number, high?: number) => (low == null || high == null ? true : v >= low && v <= high);
