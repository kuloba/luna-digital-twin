import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import type { NewTask } from "@/studio/ops";
import { TOWER_ROWS, ZONE_BY_ID } from "@/sim/layout";
import type { Asset, Batch, SimState, StageKey } from "@/sim/types";

/*
 * Food safety data: the lot trace (built from each batch's real route), the
 * shared-asset check, the checks list, and the holds on lots.
 * Everything reads the sim; the few things the sim does not hold are named
 * below as assumptions.
 */

const DAY = 24 * 60 * 60_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Assets the checks read. Ids are the sim's. */
export const SWAB_ASSET = "QA-03";
export const WASH_ASSET = "WASH-01";
export const CHECKWEIGHER_ASSET = "QA-01";
export const COLD_ROOM_IDS = ["CR-1", "CR-2"] as const;
export const REEFER_IDS = ["TRK-1", "TRK-2", "TRK-3"] as const;

/** Assumed, not in the sim: how often the checkweigher is calibrated. */
export const CALIBRATION_DAYS = 7;
/** Assumed, not in the sim: peracetic acid band for the wash, in ppm. Confirm against the sanitiser procedure. */
export const PAA_BAND: [number, number] = [50, 80];
/** Procedure opened for an out-of-range reefer (the sim's "Load a reefer" steps). */
export const SOP_REEFER = "sop-truck-load";

export const HOLD_REASONS = ["Swab result pending", "Temperature out of range", "Customer complaint", "Quality check failed"] as const;

/* ------------------------------------------------------------------ */
/* Time                                                                */
/* ------------------------------------------------------------------ */

const pad = (n: number) => String(n).padStart(2, "0");

/** Local clock time, HH:MM. */
export function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Day and month, e.g. "28 Dec". */
export function fmtDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function sameDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** A step window: start and end, with the end's day shown when it is not the demo day ("26 Nov 14:02 to today 08:19"). */
export function windowLabel(start: number, end: number, now: number): string {
  if (sameDay(start, end)) return sameDay(start, now) ? `${fmtTime(start)}–${fmtTime(end)}` : `${fmtDay(start)} ${fmtTime(start)}–${fmtTime(end)}`;
  const from = sameDay(start, now) ? fmtTime(start) : `${fmtDay(start)} ${fmtTime(start)}`;
  const to = sameDay(end, now) ? `today ${fmtTime(end)}` : `${fmtDay(end)} ${fmtTime(end)}`;
  return `${from} to ${to}`;
}

/** Time only on the demo day, otherwise day and time. */
export function fmtWhen(ms: number, now: number): string {
  return sameDay(ms, now) ? fmtTime(ms) : `${fmtDay(ms)} ${fmtTime(ms)}`;
}

/** Today's HH:MM (offset in days), on the demo clock. */
export function hhmmOn(now: number, hhmm: string, dayOffset = 0): number {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

/* ------------------------------------------------------------------ */
/* Lot trace                                                           */
/* ------------------------------------------------------------------ */

export const STEP_LABEL: Record<StageKey, string> = {
  SEEDING: "Seed line and chambers",
  CULTIVATION: "Grow towers",
  HARVEST: "Harvester",
  QUALITY: "QA stations",
  COLD_CHAIN: "Wash, pack and cold room",
};

const TOWER_ROOM: Record<string, string> = Object.fromEntries(TOWER_ROWS.map((r) => [r.row, r.room]));

/** Step name from the stops the lot actually passed: the grow room of its towers, or the glasshouse compartment. */
function stepName(stage: StageKey, stops: string[]): string {
  const first = stops[0] ?? "";
  if (stage === "CULTIVATION") {
    const row = /^([A-D])-\d/.exec(first)?.[1];
    if (row && TOWER_ROOM[row]) return `Towers in ${ZONE_BY_ID[TOWER_ROOM[row] as keyof typeof ZONE_BY_ID].short}`;
    if (/^G\d/.test(first)) return `Glasshouse ${first}`;
    return STEP_LABEL.CULTIVATION;
  }
  if (stage === "HARVEST") {
    const harvester = stops.some((id) => id.startsWith("HRV"));
    const line = stops.some((id) => id.startsWith("CUT"));
    if (harvester) return line ? "Harvester and cutting line" : "Harvester";
    return line ? "Cutting line" : STEP_LABEL.HARVEST;
  }
  return STEP_LABEL[stage];
}

export interface ChainStep {
  key: string;
  label: string;
  /** Null for the customer step. */
  stage: StageKey | null;
  /** Asset ids, in the order the lot passes them. */
  stops: string[];
  /** Window of the step, ms. For the customer step: the due time. */
  start: number;
  end: number;
  status: "DONE" | "ACTIVE" | "PLANNED";
}

const unique = <T,>(xs: T[]) => [...new Set(xs)];

/**
 * The lot's real route from the sim, one step per stage, then the customer.
 * The sim does not log wash runs, so WASH-01 is put at the start of the pack step (assumption, see the page footnote).
 */
export function buildChain(b: Batch): ChainStep[] {
  // A lot leaves on its order's truck: no step runs past that departure, so each one ends at the due time.
  const due = b.order ? Date.parse(b.order.dueAt) : undefined;
  const cut = (t: number) => (due === undefined ? t : Math.min(t, due));
  const steps: ChainStep[] = b.route.map((v) => {
    const stops = unique(v.stage === "COLD_CHAIN" ? [WASH_ASSET, ...v.assetIds] : v.assetIds);
    return {
      key: v.stage,
      label: stepName(v.stage, v.assetIds),
      stage: v.stage,
      stops,
      start: cut(Date.parse(v.enteredAt)),
      end: cut(Date.parse(v.exitedAt)),
      status: v.status,
    };
  });
  if (due !== undefined && b.order) {
    steps.push({ key: "customer", label: b.order.customer, stage: null, stops: [], start: due, end: due, status: "PLANNED" });
  }
  return steps;
}

/** Index of the step the lot is in now (the active visit, else the step for its stage). */
export function currentIndex(b: Batch, steps: ChainStep[]): number {
  const active = steps.findIndex((s) => s.status === "ACTIVE");
  return active >= 0 ? active : steps.findIndex((s) => s.stage === b.stage);
}

/** Every asset a lot passes, once each. */
export const stopsOf = (b: Batch): string[] => unique(buildChain(b).flatMap((s) => s.stops));

export interface SharedLot {
  batch: Batch;
  /** Assets both lots pass, in the order of this lot's route. The wash line is left out: every lot passes it. */
  assets: string[];
}

/** Other lots that share an asset with this one, most shared first. Computed from the routes. */
export function sharedWith(b: Batch, batches: Record<string, Batch>): SharedLot[] {
  const mine = stopsOf(b).filter((a) => a !== WASH_ASSET);
  const mineSet = new Set(mine);
  return Object.values(batches)
    .filter((o) => o.id !== b.id)
    .map((o) => ({ batch: o, assets: stopsOf(o).filter((a) => a !== WASH_ASSET && mineSet.has(a)) }))
    .filter((x) => x.assets.length > 0)
    .sort((x, y) => y.assets.length - x.assets.length || x.batch.code.localeCompare(y.batch.code));
}

/** The trace as rows for a CSV: header facts, every step and stop with its window, then the shared lots. */
export function traceRows(b: Batch, chain: ChainStep[], shared: SharedLot[], now: number, drillMs: number, hold?: Hold): (string | number)[][] {
  const rows: (string | number)[][] = [
    ["Trace record", b.code],
    ["Crop", `${b.cropName} (${b.variety})`],
    ["Stage now", STEP_LABEL[b.stage]],
    ["Order", b.order?.id ?? "None"],
    ["Customer", b.order?.customer ?? "None"],
    ["Forecast kg", b.forecastKg],
    ["On hold", hold ? `Yes, since ${new Date(hold.since).toISOString()}: ${hold.reason}` : "No"],
    ["Generated", new Date(now).toISOString()],
    ["Trace time ms", drillMs.toFixed(3)],
    [],
    ["Step", "Stage", "Asset", "Window start", "Window end", "Status"],
  ];
  for (const s of chain) {
    const stops = s.stops.length ? s.stops : [s.label];
    for (const stop of stops) {
      rows.push([s.label, s.stage ?? "CUSTOMER", stop, new Date(s.start).toISOString(), new Date(s.end).toISOString(), s.status]);
    }
  }
  rows.push([]);
  rows.push(["Shares an asset with", "Crop", "Shared assets"]);
  if (!shared.length) rows.push(["None"]);
  for (const x of shared) rows.push([x.batch.code, x.batch.cropName, x.assets.join(" ")]);
  return rows;
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

export type CheckState = "overdue" | "due" | "ok";

export interface Check {
  id: string;
  /** One line: what and where. */
  title: string;
  /** Asset the check is about; "Show in the twin" opens it. */
  asset: string;
  value: string;
  state: CheckState;
  /** Second line, only when something is wrong. */
  note?: string;
  /** The task "Create task" adds, when the check needs one. */
  task?: NewTask;
  /** Procedure to open instead of a task. */
  sop?: string;
}

export const STATE_RANK: Record<CheckState, number> = { overdue: 0, due: 1, ok: 2 };

function tempCheck(
  id: string,
  title: string,
  a: Asset | undefined,
  key: "temp" | "waterTemp",
  task: NewTask,
  sop?: string,
): Check | null {
  const m = a?.metrics[key];
  if (!a || !m) return null;
  const out = m.value < m.low || m.value > m.high;
  return {
    id,
    title,
    asset: a.id,
    value: `${m.value.toFixed(1)} °C`,
    state: out ? "overdue" : "ok",
    note: out ? `Out of range: limit ${m.low}–${m.high} °C` : undefined,
    task,
    sop,
  };
}

/** Every check the page shows, from the sim, in sim units. The caller sorts by STATE_RANK. */
export function buildChecks(sim: SimState, now: number): Check[] {
  const A = sim.assets;
  const out: Check[] = [];

  // Micro swabs: pending panel results and the time the next one is due.
  const sw = A[SWAB_ASSET];
  if (sw) {
    const pending = Number(sw.detail?.pending ?? 0);
    const next = hhmmOn(now, String(sw.detail?.nextResult ?? "12:00"));
    const state: CheckState = pending === 0 ? "ok" : now > next ? "overdue" : "due";
    out.push({
      id: "swabs",
      title: `Micro swabs · ${SWAB_ASSET}`,
      asset: SWAB_ASSET,
      value: `${pending} pending · ${fmtTime(next)}`,
      state,
      note: state === "overdue" ? `Next result was due at ${fmtTime(next)}` : undefined,
      task: { title: `Read micro swab results, ${SWAB_ASSET}`, kind: "quality", target: SWAB_ASSET, dueAt: next, estMin: 10, priority: state === "overdue" },
    });
  }

  // Wash water: sanitiser level from the asset's detail line, against the assumed band.
  const wash = A[WASH_ASSET];
  const ppm = Number(/([\d.]+)\s*ppm/.exec(String(wash?.detail?.sanitiser ?? ""))?.[1]);
  if (wash && Number.isFinite(ppm)) {
    const inBand = ppm >= PAA_BAND[0] && ppm <= PAA_BAND[1];
    out.push({
      id: "paa",
      title: `Wash sanitiser (PAA) · ${WASH_ASSET}`,
      asset: WASH_ASSET,
      value: `${ppm} ppm`,
      state: inBand ? "ok" : "overdue",
      note: inBand ? undefined : `Out of band: ${PAA_BAND[0]}–${PAA_BAND[1]} ppm`,
      task: { title: `Check PAA dose on ${WASH_ASSET}`, kind: "cleaning", target: WASH_ASSET, dueAt: now, estMin: 15, priority: !inBand },
    });
  }

  // Wash flume temperature: the sim's own band.
  const flume = tempCheck("flume", `Wash flume · ${WASH_ASSET}`, wash, "waterTemp", {
    title: `Check the flume chiller on ${WASH_ASSET}`,
    kind: "maintenance",
    target: WASH_ASSET,
    dueAt: now,
    estMin: 20,
    priority: true,
  });
  if (flume) out.push(flume);

  // Cold rooms: room temperature against the sim's band.
  for (const id of COLD_ROOM_IDS) {
    const c = tempCheck(id, `Cold Room ${id.slice(-1)} · ${id}`, A[id], "temp", {
      title: `Check ${id} temperature and door seal`,
      kind: "maintenance",
      target: id,
      dueAt: now,
      estMin: 20,
      priority: true,
    });
    if (c) out.push(c);
  }

  // Reefers at the dock: reefer temperature against the sim's band; the procedure is "Load a reefer".
  for (const id of REEFER_IDS) {
    const r = tempCheck(id, `Reefer · ${id}`, A[id], "temp", {
      title: `Check reefer ${id} before loading`,
      kind: "dispatch",
      target: id,
      dueAt: now,
      estMin: 15,
    }, SOP_REEFER);
    if (r) out.push(r);
  }

  // Checkweigher calibration: last calibration from the asset, plus the assumed interval.
  const cw = A[CHECKWEIGHER_ASSET];
  const calLine = String(cw?.detail?.lastCal ?? "");
  const calMatch = /(\d{1,2}):(\d{2})/.exec(calLine);
  if (cw && calMatch) {
    const last = hhmmOn(now, `${calMatch[1]}:${calMatch[2]}`);
    const dueAt = last + CALIBRATION_DAYS * DAY;
    const state: CheckState = now > dueAt ? "overdue" : dueAt - now < 2 * DAY ? "due" : "ok";
    out.push({
      id: "checkweigher",
      title: `Checkweigher calibration · ${CHECKWEIGHER_ASSET}`,
      asset: CHECKWEIGHER_ASSET,
      value: `Next ${fmtDay(dueAt)}`,
      state,
      note: state === "overdue" ? `Last calibrated ${fmtDay(last)} ${fmtTime(last)}` : undefined,
      task: { title: `Calibrate ${CHECKWEIGHER_ASSET} to reference weights`, kind: "maintenance", target: CHECKWEIGHER_ASSET, dueAt: now, estMin: 30, priority: state === "overdue" },
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Holds                                                               */
/* ------------------------------------------------------------------ */

export interface Hold {
  batchId: string;
  code: string;
  since: number;
  reason: string;
  /** The quality task the hold created in ops. */
  taskId: string;
}

const HOLD_KEY = "luna.safety.holds.v1";
const dayOf = (t: number) => new Date(t).toDateString();

function loadHolds(): Record<string, Hold> {
  try {
    const raw = globalThis.localStorage?.getItem(HOLD_KEY);
    if (!raw) return {};
    const o = JSON.parse(raw) as { day?: unknown; holds?: Record<string, Hold> };
    return o.day === dayOf(clockNow()) && o.holds ? o.holds : {};
  } catch {
    return {};
  }
}

function saveHolds(holds: Record<string, Hold>) {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    if (Object.keys(holds).length) ls.setItem(HOLD_KEY, JSON.stringify({ day: dayOf(clockNow()), holds }));
    else ls.removeItem(HOLD_KEY);
  } catch {
    /* private mode: holds last for the session */
  }
}

/** Holds on lots, kept for the demo day. A hold also writes a quality task and a log line in the ops store (see the page). */
export const useHolds = create<{ holds: Record<string, Hold>; hold(h: Hold): void; release(batchId: string): void; reset(): void }>()((set, get) => ({
  holds: loadHolds(),
  hold(h) {
    const holds = { ...get().holds, [h.batchId]: h };
    saveHolds(holds);
    set({ holds });
  },
  release(batchId) {
    const { [batchId]: _gone, ...holds } = get().holds;
    saveHolds(holds);
    set({ holds });
  },
  /** Lifts every hold (the start of a new day). The quality tasks they made are reset in the ops store. */
  reset() {
    saveHolds({});
    set({ holds: {} });
  },
}));
