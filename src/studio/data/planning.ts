import { COMPARTMENTS, TOWER_ROWS } from "@/sim/layout";
import type { Batch, CropType } from "@/sim/types";

/* Space planning: places (tower blocks and compartments), the batches that hold them, and planned sowings. */

export const DAY = 86_400_000;
/** Days a sowing spends in propagation before it takes a place. The same rule the sim uses to build batch routes. */
export const SEED_MS = 10 * DAY;
/** Planning horizon on the Gantt, from now. */
export const WINDOW_DAYS = 56;
const TOWER_ID = /^[A-D]-\d{2}$/;
const pad = (n: number) => String(n).padStart(2, "0");

/* ------------------------------------------------------------------ */
/* Places                                                             */
/* ------------------------------------------------------------------ */

/** One lane of the Gantt: a block of four towers, or a whole compartment. */
export interface Lane {
  id: string;
  label: string;
  room: "V1" | "V2" | "GH";
  kind: "block" | "compartment";
  towers: string[];
}

const block = (row: string, room: "V1" | "V2", from: number): Lane => {
  const towers = [0, 1, 2, 3].map((i) => `${row}-${pad(from + i)}`);
  return { id: towers[0], label: `${towers[0]} to ${towers[3]}`, room, kind: "block", towers };
};

export const LANES: Lane[] = [
  ...TOWER_ROWS.flatMap((r) => [block(r.row, r.room, 1), block(r.row, r.room, 5)]),
  ...COMPARTMENTS.map((c): Lane => ({ id: c.id, label: c.id, room: "GH", kind: "compartment", towers: [c.id] })),
];
export const LANE_BY_ID = Object.fromEntries(LANES.map((l) => [l.id, l])) as Record<string, Lane>;
/** Tower places in the grow rooms: 32. */
export const TOWER_PLACES = LANES.reduce((n, l) => n + (l.kind === "block" ? l.towers.length : 0), 0);

/** Lanes that hold the batches on these ids (route visit asset ids). */
export function placesOf(assetIds: string[]): string[] {
  return LANES.filter((l) => l.towers.some((t) => assetIds.includes(t))).map((l) => l.label);
}

/* ------------------------------------------------------------------ */
/* Spans: something holding a place for a time                         */
/* ------------------------------------------------------------------ */

export interface Span {
  lane: string;
  start: number;
  end: number;
  /** Tower ids this span holds (compartments hold their own id). */
  towers: string[];
  batchId?: string;
  plannedId?: string;
}

/**
 * Real batches in a place. A batch holds its towers through cultivation, and through harvest while it is in harvest (the twin shows them
 * that way). Batches past harvest have released their place.
 */
export function batchSpans(batches: Batch[], now: number): Span[] {
  const out: Span[] = [];
  for (const b of batches) {
    if (b.stage === "QUALITY" || b.stage === "COLD_CHAIN") continue;
    const cult = b.route.find((v) => v.stage === "CULTIVATION");
    const harv = b.route.find((v) => v.stage === "HARVEST");
    if (!cult) continue;
    const start = Date.parse(cult.enteredAt);
    const end = Date.parse(b.stage === "HARVEST" && harv ? harv.exitedAt : cult.exitedAt);
    if (!(end > now)) continue;
    for (const lane of LANES) {
      const towers = lane.towers.filter((t) => cult.assetIds.includes(t));
      if (towers.length) out.push({ lane: lane.id, start, end, towers, batchId: b.id });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Planned sowings (saved on this device)                              */
/* ------------------------------------------------------------------ */

export interface Planned {
  id: string;
  crop: CropType;
  lane: string;
  /** When the seed goes in. */
  sowAt: number;
  /** When it takes the place (sowAt + propagation). */
  start: number;
  end: number;
  kg: number;
  /** The task made for the sowing in Tasks. */
  taskId: string;
}

const PLAN_KEY = "luna.planning.v1";

const isPlanned = (x: unknown): x is Planned => {
  const p = x as Planned;
  return !!p && typeof p.id === "string" && typeof p.crop === "string" && typeof p.lane === "string" && typeof p.taskId === "string" && typeof p.sowAt === "number" && typeof p.start === "number" && typeof p.end === "number" && typeof p.kg === "number" && !!LANE_BY_ID[p.lane];
};

export function loadPlanned(): Planned[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PLAN_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter(isPlanned) : [];
  } catch {
    return [];
  }
}

export function savePlanned(list: Planned[]) {
  try {
    localStorage.setItem(PLAN_KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked: the plan still works for this view */
  }
}

export function plannedSpans(list: Planned[]): Span[] {
  return list.map((p) => ({ lane: p.lane, start: p.start, end: p.end, towers: LANE_BY_ID[p.lane].towers, plannedId: p.id }));
}

/* ------------------------------------------------------------------ */
/* Crops: cycle lengths and yield from the real batches                */
/* ------------------------------------------------------------------ */

export const CROP_LABEL: Partial<Record<CropType, string>> = {
  LETTUCE: "Lettuce",
  BASIL: "Basil",
  ARUGULA: "Arugula",
  KALE: "Baby kale",
  STRAWBERRY: "Strawberry",
  TOMATO: "Tomato",
  CUCUMBER: "Mini cucumber",
};

export interface CropPlan {
  type: CropType;
  label: string;
  kind: "block" | "compartment";
  /** Sowing to harvest-ready, days in ms (median of the real batches). */
  cycleMs: number;
  /** Time in the place: cycle minus propagation, as the sim's routes do it. */
  growMs: number;
  /** Expected kg for one place: a four-tower block or a compartment. */
  kg: number;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function cropPlans(batches: Batch[]): CropPlan[] {
  return (Object.keys(CROP_LABEL) as CropType[]).flatMap((type) => {
    const bs = batches.filter((b) => b.cropType === type);
    if (!bs.length) return [];
    const kind: CropPlan["kind"] = type === "TOMATO" || type === "CUCUMBER" ? "compartment" : "block";
    const cycleDays = median(bs.map((b) => b.cycleDays));
    const perPlace = bs.map((b) => {
      const cult = b.route.find((v) => v.stage === "CULTIVATION");
      if (kind === "compartment") return b.forecastKg;
      const towers = (cult?.assetIds ?? []).filter((t) => TOWER_ID.test(t)).length || 1;
      return (b.forecastKg / towers) * 4;
    });
    return [{ type, label: CROP_LABEL[type] ?? type, kind, cycleMs: cycleDays * DAY, growMs: Math.max(cycleDays - 10, 12) * DAY, kg: Math.round(median(perPlace)) }];
  });
}

/* ------------------------------------------------------------------ */
/* Gaps and fitting a sowing                                           */
/* ------------------------------------------------------------------ */

/** Free time in a place. `end` null means nothing is planned after `start`. */
export interface Gap {
  start: number;
  end: number | null;
}

/** The free gaps in one lane's spans, from `from` on. */
export function gapsIn(spans: Span[], from: number): Gap[] {
  const busy = spans.filter((s) => s.end > from).sort((a, b) => a.start - b.start);
  const gaps: Gap[] = [];
  let cursor = from;
  for (const s of busy) {
    if (s.start > cursor) gaps.push({ start: cursor, end: s.start });
    cursor = Math.max(cursor, s.end);
  }
  gaps.push({ start: cursor, end: null });
  return gaps;
}

export interface Fit {
  sowAt: number;
  start: number;
  end: number;
  /** When the place frees up (the gap start). */
  freeFrom: number;
}

/** Sowing that lands in this gap as early as possible: the seed goes in ten days before the place frees, never before today. */
export function fitInGap(gap: Gap, crop: CropPlan, now: number): Fit | null {
  const start = Math.max(gap.start, now + SEED_MS);
  const end = start + crop.growMs;
  if (gap.end !== null && end > gap.end) return null;
  return { sowAt: start - SEED_MS, start, end, freeFrom: gap.start };
}

export function fitLane(spans: Span[], crop: CropPlan, now: number): Fit | null {
  for (const g of gapsIn(spans, now)) {
    const f = fitInGap(g, crop, now);
    if (f) return f;
  }
  return null;
}

export function overlapping(spans: Span[], start: number, end: number): Span[] {
  return spans.filter((s) => s.start < end && s.end > start);
}

/** The first place that a crop of `minMs` could fill, earliest free first. */
export function nextFree(lanes: Lane[], spansOf: (lane: string) => Span[], now: number, minMs: number): { lane: Lane; from: number } | null {
  let best: { lane: Lane; from: number } | null = null;
  for (const lane of lanes) {
    for (const g of gapsIn(spansOf(lane.id), now)) {
      if (g.end !== null && g.end - g.start < minMs) continue;
      if (!best || g.start < best.from) best = { lane, from: g.start };
    }
  }
  return best;
}

/**
 * The largest free gap in the planning window, with the crop that yields most in it (the ones that fit).
 * Days are counted inside the window only.
 */
export function largestGapSuggestion(plans: CropPlan[], spansOf: (lane: string) => Span[], now: number) {
  const winEnd = now + WINDOW_DAYS * DAY;
  let best: { lane: Lane; gap: Gap; days: number } | null = null;
  for (const lane of LANES) {
    for (const gap of gapsIn(spansOf(lane.id), now)) {
      const end = gap.end === null ? winEnd : Math.min(gap.end, winEnd);
      const days = (end - gap.start) / DAY;
      if (days > 0 && (!best || days > best.days)) best = { lane, gap, days };
    }
  }
  if (!best) return null;
  let pick: { crop: CropPlan; fit: Fit } | null = null;
  for (const crop of plans) {
    if (crop.kind !== best.lane.kind) continue;
    const fit = fitInGap(best.gap, crop, now);
    if (fit && (!pick || crop.kg > pick.crop.kg)) pick = { crop, fit };
  }
  return pick ? { lane: best.lane, gap: best.gap, days: best.days, ...pick } : null;
}

/** Tower places held at time t, as a share of all tower places (0 to 100). */
export function towerShareAt(spans: Span[], t: number): number {
  const used = new Set<string>();
  for (const s of spans) if (s.start <= t && s.end > t) s.towers.forEach((x) => TOWER_ID.test(x) && used.add(x));
  return Math.round((used.size / TOWER_PLACES) * 100);
}

/* ------------------------------------------------------------------ */
/* Dates                                                              */
/* ------------------------------------------------------------------ */

const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" });
const shortFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
/** "Thu 24 Dec" */
export const fmtDay = (t: number) => dayFmt.format(t);
/** "24 Dec" */
export const fmtShort = (t: number) => shortFmt.format(t);

/** Monday of the week that holds t, at midnight. */
export function mondayOf(t: number): number {
  const d = new Date(t);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local yyyy-mm-dd for a date input. */
export function toDayInput(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A sowing day from a date input: seeds go in at 07:00. */
export const dayToSowAt = (v: string) => new Date(`${v}T07:00:00`).getTime();

