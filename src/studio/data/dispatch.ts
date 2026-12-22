import type { Asset, Batch, SimState, StageKey } from "@/sim/types";
import type { Task } from "@/studio/ops";
import type { Hold as LotHold } from "@/studio/data/safety";

/*
 * Dispatch model: will every order leave on time?
 * Orders are grouped from batches[].order by order.id (LET-1124 and LET-1119 are one order, SO-55812).
 * Truck load, reefer temperature and departure come from the sim. A batch's pallets can be packed once its QA
 * stage has cleared (the sim's route gives that time). Pace is pallets loaded so far over time since loading began.
 */

export const CAPACITY = 26;
export const HOLD_MIN = 15;
export const HOLD_NOTE = "hold";
/** The sim has no pack size per order. Used only to size a proposed move; the page says so. */
export const CASES_PER_PALLET = 40;
/** Tight means the truck is full less than this long before it leaves. */
const TIGHT_MS = 45 * 60_000;
const MIN = 60_000;
const HOUR = 60 * MIN;

export const TRUCKS = ["TRK-1", "TRK-2", "TRK-3"];

/** Seed: when each reefer began loading today (local clock). TRK-1 matches the feed's 09:00 entry. */
const LOAD_START: Record<string, string> = { "TRK-1": "09:00", "TRK-2": "10:20", "TRK-3": "10:30" };

/** Seed: later orders. The sim has none, so these are small deterministic seed rows on real batches. Each is due at its time of day on the first day after its lots are through QA. */
const LATER_SEED: { id: string; customer: string; cases: number; truckId: string; hhmm: string; batches: string[] }[] = [
  { id: "SO-55834", customer: "Cascade Fresh Markets · Tukwila DC", cases: 980, truckId: "TRK-2", hhmm: "14:00", batches: ["LET-1127"] },
  { id: "SO-55841", customer: "Puget Provisions Co-op", cases: 450, truckId: "TRK-1", hhmm: "11:30", batches: ["ARU-1129"] },
];

export type OrderState = "On hold" | "On time" | "Tight" | "Won't fill" | "Not ready";

export interface BatchPart {
  batch: Batch;
  /** When this batch's pallets can be packed (QA cleared). Now or earlier if already packed. */
  readyAt: number;
}

export interface Hold {
  id: string;
  start: number;
  end: number;
}

export interface Dispatch {
  id: string;
  customer: string;
  cases: number;
  truckId: string;
  /** Due time (the order's dueAt). */
  dueAt: number;
  later: boolean;
  parts: BatchPart[];
  /** Latest pack time across the batches. */
  readyAt: number;
  /** The batch that clears last, when it is not through QA yet. */
  blocker?: BatchPart;
  /** When loading can start: the later of now and the last batch clearing QA. */
  fillFrom: number;
  // Today only:
  loaded: number;
  /** Pallets per hour since loading began. */
  pace: number;
  /** When the truck is full at present pace (Infinity if it never is). */
  fullAt: number;
  /** Planned departure with holds added. */
  departAt: number;
  holds: Hold[];
  state: OrderState;
  /** Departure minus full time, in ms. Negative means it won't fill. */
  margin: number;
  /** The first lot in the order that is on hold in Food safety, and why. Set only when state is "On hold". */
  held?: { batch: Batch; reason: string };
}

const STAGE_RANK: Record<StageKey, number> = { SEEDING: 0, CULTIVATION: 1, HARVEST: 2, QUALITY: 3, COLD_CHAIN: 4 };
const STAGE_WORD: Record<StageKey, string> = { SEEDING: "seeding", CULTIVATION: "growing", HARVEST: "in harvest", QUALITY: "in QA", COLD_CHAIN: "in cold chain" };

/** Local time at HH:MM, on the demo day plus an offset. */
export function onDay(now: number, hhmm: string, dayOffset = 0): number {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export const hhmm = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0);

/**
 * A future time in words. Within two days it is the weekday and the time ("Wed 07:30"); further out it is
 * the day and the date, with no minutes ("Wed 24 Dec"). Shared by the Orders and Equipment pages.
 */
export function dueText(t: number, now: number): string {
  const days = Math.round((startOfDay(t) - startOfDay(now)) / (24 * HOUR));
  if (Math.abs(days) <= 2) return `${new Date(t).toLocaleDateString("en-GB", { weekday: "short" })} ${hhmm(t)}`;
  return new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** A lot on hold in Food safety that sits in this order, if any. */
function heldIn(parts: BatchPart[], holds: Record<string, LotHold>): { batch: Batch; reason: string } | undefined {
  for (const p of parts) {
    const h = holds[p.batch.id];
    if (h) return { batch: p.batch, reason: h.reason };
  }
  return undefined;
}

/** "4 h 25 min", "38 min". */
export function span(ms: number): string {
  const m = Math.round(Math.abs(ms) / MIN);
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}

export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

export const stageWord = (b: Batch) => STAGE_WORD[b.stage];

/** Where a part sits now, in words: its stage, how far through it, and when it clears QA if it has not yet. */
export function stageNote(p: BatchPart, now: number): string {
  const b = p.batch;
  if (b.stage === "COLD_CHAIN") return "in cold chain";
  const at = sameDay(p.readyAt, now) ? hhmm(p.readyAt) : dueText(p.readyAt, now);
  if (b.stage === "QUALITY") return p.readyAt > now ? `in QA until ${at}` : "in QA";
  const base = `${STAGE_WORD[b.stage]}, ${Math.round(b.stageProgress * 100)} % done`;
  return p.readyAt > now ? `${base}, through QA ${at}` : base;
}

/** When a batch's pallets can be packed. Batches already in cold chain are packed now. */
export function readyAt(b: Batch, now: number): number {
  if (STAGE_RANK[b.stage] >= STAGE_RANK.COLD_CHAIN) return now;
  const qa = b.route.find((v) => v.stage === "QUALITY");
  const t = qa ? Date.parse(qa.exitedAt) : now;
  return Number.isFinite(t) ? Math.max(now, t) : now;
}

/** Pallets on a truck now, from the sim's load (share of 26). */
export function loadedPallets(a: Asset | undefined): number {
  if (!a) return 0;
  const share = a.metrics.load ? a.metrics.load.value / 100 : (a.progress ?? 0);
  return Math.round(Math.min(1, Math.max(0, share)) * CAPACITY);
}

export function holdsFor(tasks: Task[], truckId: string): Hold[] {
  return tasks
    .filter((t) => t.kind === "dispatch" && t.target === truckId && t.note === HOLD_NOTE && t.status !== "done")
    .map((t) => ({ id: t.id, start: t.dueAt - HOLD_MIN * MIN, end: t.dueAt }))
    .sort((a, b) => a.start - b.start);
}

/** Shared by the order list and the move proposal: pallets, pace, full time and state for one truck. */
function truckPlan(sim: SimState, truckId: string, parts: BatchPart[], plannedAt: number, now: number, tasks: Task[]) {
  const a = sim.assets[truckId];
  const loaded = loadedPallets(a);
  const start = onDay(now, LOAD_START[truckId] ?? "09:00");
  const pace = loaded > 0 ? loaded / Math.max(0.25, (now - start) / HOUR) : 0;
  const holds = holdsFor(tasks, truckId);
  const departAt = plannedAt + holds.length * HOLD_MIN * MIN;
  const remaining = Math.max(0, CAPACITY - loaded);
  const readyAll = parts.reduce((m, p) => Math.max(m, p.readyAt), now);
  const fillFrom = Math.max(now, readyAll);
  const fullAt = remaining === 0 ? now : pace > 0 ? fillFrom + (remaining / pace) * HOUR : Infinity;
  const margin = Number.isFinite(fullAt) ? departAt - fullAt : -Infinity;
  const blocker = readyAll > now ? parts.find((p) => p.readyAt === readyAll) : undefined;
  // Tight only while something still to load is not yet packed; a full-soon truck with nothing waiting is on time.
  const state: OrderState = margin < 0 ? "Won't fill" : margin < TIGHT_MS && blocker ? "Tight" : "On time";
  return { loaded, pace, holds, departAt, fullAt, margin, state, readyAll, blocker, fillFrom };
}

/** Pallets on the truck at a given time at present pace. */
export function palletsAt(d: Pick<Dispatch, "loaded" | "pace">, fillFrom: number, t: number) {
  return Math.min(CAPACITY, d.loaded + (t > fillFrom ? d.pace * ((t - fillFrom) / HOUR) : 0));
}

/** Today's orders and tomorrow's seed orders, grouped from batches. `lotHolds` are the lots on hold in Food safety, by batch id. */
export function buildOrders(sim: SimState, tasks: Task[], now: number, lotHolds: Record<string, LotHold> = {}): { today: Dispatch[]; later: Dispatch[] } {
  const groups = new Map<string, Batch[]>();
  for (const b of Object.values(sim.batches)) {
    if (!b.order) continue;
    groups.set(b.order.id, [...(groups.get(b.order.id) ?? []), b]);
  }
  const today: Dispatch[] = [];
  for (const [id, batches] of groups) {
    const o = batches[0].order!;
    const dueAt = Date.parse(o.dueAt);
    if (!Number.isFinite(dueAt) || !sameDay(dueAt, now)) continue;
    const parts = batches.map((b) => ({ batch: b, readyAt: readyAt(b, now) }));
    const plan = truckPlan(sim, o.truckId, parts, dueAt, now, tasks);
    const held = heldIn(parts, lotHolds);
    today.push({ id, customer: o.customer, cases: o.cases, truckId: o.truckId, dueAt, later: false, parts, readyAt: plan.readyAll, blocker: plan.blocker, fillFrom: plan.fillFrom, loaded: plan.loaded, pace: plan.pace, fullAt: plan.fullAt, departAt: plan.departAt, holds: plan.holds, state: held ? "On hold" : plan.state, margin: plan.margin, held });
  }
  today.sort((a, b) => a.dueAt - b.dueAt);

  const later: Dispatch[] = LATER_SEED.map((s) => {
    const parts = s.batches.flatMap((code) => {
      const b = Object.values(sim.batches).find((x) => x.code === code);
      return b ? [{ batch: b, readyAt: readyAt(b, now) }] : [];
    });
    const readyAll = parts.reduce((m, p) => Math.max(m, p.readyAt), now);
    let dueAt = onDay(readyAll, s.hhmm);
    if (dueAt < readyAll + HOUR) dueAt = onDay(readyAll, s.hhmm, 1);
    if (sameDay(dueAt, now)) dueAt = onDay(now, s.hhmm, 1);
    const blocker = parts.find((p) => p.readyAt === readyAll);
    const held = heldIn(parts, lotHolds);
    return { id: s.id, customer: s.customer, cases: s.cases, truckId: s.truckId, dueAt, later: true, parts, readyAt: readyAll, blocker, fillFrom: readyAll, loaded: 0, pace: 0, fullAt: Infinity, departAt: dueAt, holds: [], state: held ? "On hold" : readyAll <= dueAt - HOUR ? "On time" : "Not ready", margin: 0, held };
  });
  return { today, later };
}

/** Why a truck is tight or late, when a batch is the cause. Empty when it is only pace. */
export function causeOf(d: Dispatch): string {
  return d.blocker ? reasonFor(d) : "";
}

/** Plain-words reason for a truck or order. */
export function reasonFor(d: Dispatch): string {
  if (d.blocker) return `${d.blocker.batch.code} is ${stageWord(d.blocker.batch)} until ${hhmm(d.blocker.readyAt)}`;
  if (d.later) return "its batches are not through QA in time";
  return d.pace > 0 ? `it loads ${Math.round(d.pace)} pallets an hour` : "nothing is loaded yet";
}

/** One line for the top of the page: every flagged truck (held lots first), then the rest. */
export function verdictFor(today: Dispatch[]): { text: string; tone: "ok" | "warn" | "crit" } {
  if (!today.length) return { text: "No orders leave today.", tone: "ok" };
  const order = (x: Dispatch) => (x.state === "On hold" ? -1 : x.state === "Won't fill" ? 0 : 1);
  const flagged = today.filter((d) => d.state === "On hold" || d.state === "Won't fill" || d.state === "Tight").sort((a, b) => order(a) - order(b) || a.dueAt - b.dueAt);
  const rest = today.filter((d) => !flagged.includes(d));
  const restText = rest.length ? `${listWords(rest.map((d) => d.truckId))} ${rest.length === 1 ? "leaves" : "leave"} on time.` : "";
  if (!flagged.length) {
    const first = [...today].sort((a, b) => a.fullAt - b.fullAt)[0];
    const n = today.length === 3 ? "All three" : `All ${today.length}`;
    return { text: `${n} trucks leave on time. ${first.truckId} is the first to fill, at ${hhmm(first.fullAt)}.`, tone: "ok" };
  }
  const clauses = flagged.map((d) => {
    if (d.state === "On hold" && d.held) return `${d.truckId} can't take ${d.held.batch.code}: on hold, ${d.held.reason.toLowerCase()}.`;
    if (d.state === "Won't fill") {
      const at = palletsAt(d, d.fillFrom, d.departAt);
      return `${d.truckId} won't fill by ${hhmm(d.departAt)}: ${Math.floor(at)} of ${CAPACITY} pallets, because ${reasonFor(d)}.`;
    }
    return `${d.truckId} is tight: full at ${hhmm(d.fullAt)} for a ${hhmm(d.departAt)} departure, because ${reasonFor(d)}.`;
  });
  const tone = flagged.some((d) => d.state === "On hold" || d.state === "Won't fill") ? "crit" : "ok";
  return { text: [...clauses, restText].filter(Boolean).join(" "), tone };
}

const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Effect of moving an order to another truck, computed from the same model. Nothing is changed. */
export function moveEffect(sim: SimState, tasks: Task[], d: Dispatch, to: string, now: number) {
  const target = buildOrders(sim, tasks, now).today.find((x) => x.truckId === to);
  const toLoaded = loadedPallets(sim.assets[to]);
  const toDepart = target ? target.departAt : d.departAt;
  const pallets = Math.ceil(d.cases / CASES_PER_PALLET);
  const fromAfter = Math.max(0, d.loaded - pallets);
  const toAfter = toLoaded + pallets;
  const over = Math.max(0, toAfter - CAPACITY);
  const lateBy = toDepart - d.dueAt;
  return { pallets, fromAfter, toLoaded, toAfter, over, toDepart, lateBy };
}

/** A customer note with only what the sim says. */
export function customerNote(d: Dispatch, sim: SimState, now: number): string {
  const a = sim.assets[d.truckId];
  const temp = a?.metrics.temp?.value;
  const lines = [
    `Order ${d.id} for ${d.customer}: ${d.cases.toLocaleString("en-US")} cases on ${d.truckId}, due ${hhmm(d.dueAt)}.`,
    ...d.parts.map((p) => {
      const b = p.batch;
      return `${b.code} (${b.cropName}, ${b.variety}): ${stageNote(p, now)}, ${b.forecastKg.toLocaleString("en-US")} kg forecast.`;
    }),
  ];
  if (!d.later) {
    lines.push(`Loaded ${d.loaded} of ${CAPACITY} pallets at ${hhmm(now)}. Planned departure ${hhmm(d.departAt)}.`);
    if (temp != null) lines.push(`Reefer ${temp.toFixed(1)} °C.`);
  }
  return lines.join("\n");
}

/** Cold rooms and doors for the summary strip. */
export function coldStore(sim: SimState) {
  return ["CR-1", "CR-2"].map((id) => {
    const a = sim.assets[id];
    return {
      id,
      name: a?.name ?? id,
      occupancy: a?.metrics.load?.value ?? 0,
      pallets: Number(a?.detail?.pallets ?? 0),
      capacity: Number(a?.detail?.capacity ?? 0),
      temp: a?.metrics.temp?.value ?? 0,
      alert: sim.alerts.find((x) => x.assetId === id && x.status !== "RESOLVED"),
    };
  });
}

export function doorSlots(sim: SimState) {
  return ["DOCK-1", "DOCK-2", "DOCK-3"].map((id) => ({ id, slot: String(sim.assets[id]?.detail?.nextSlot ?? "") }));
}

/** Resolve a page param (an order id, a truck id or a batch code) to an order id. */
export function resolveParam(param: string | undefined, today: Dispatch[], later: Dispatch[]): string | undefined {
  if (!param) return undefined;
  const all = [...today, ...later];
  if (all.some((d) => d.id === param)) return param;
  const truck = today.find((d) => d.truckId === param) ?? later.find((d) => d.truckId === param);
  if (truck) return truck.id;
  return all.find((d) => d.parts.some((p) => p.batch.code === param || p.batch.id === param))?.id;
}
