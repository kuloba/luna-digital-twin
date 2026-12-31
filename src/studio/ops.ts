import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import { ME_BY_ROLE } from "@/sim/comments";
import { twin } from "@/sim/store";
import type { PestKind } from "@/sim/types";
import { SOP_BY_ID, seedOps, type OpsSeed } from "./data/seed-ops";

/**
 * Shared operations store. Tasks, work orders, treatments, scouting, crews,
 * SOP runs and the decision log live here, so a task made on the pest page
 * shows on the tasks page, and a work order closed on the equipment page is
 * closed everywhere. Only what the viewer changed is saved (an overlay on the
 * seed) in localStorage, for the same demo day.
 */

export type TaskKind = "harvest" | "crop work" | "scouting" | "irrigation" | "maintenance" | "cleaning" | "quality" | "dispatch";
export type TaskStatus = "todo" | "doing" | "done";
export type TaskSource = "plan" | "luna" | "scout" | "alert" | "person";
export type CrewId = "harvest-a" | "harvest-b" | "crop-care" | "technical";
export type PersonKey = "maya" | "dev" | "luis" | "priya" | "sam" | "ana";
export type WorkOrderType = "service" | "repair" | "calibration";
export type WorkOrderStatus = "open" | "scheduled" | "done";
export type TreatmentKind = "biocontrol" | "spray" | "cultural";
export type TreatmentResult = "better" | "same" | "worse";

export interface Task {
  id: string;
  title: string;
  kind: TaskKind;
  /** Asset, row or zone id. */
  target?: string;
  /** The one plant it is for, when it is for one (its row is the target). */
  spot?: string;
  batchId?: string;
  assignee?: PersonKey;
  crew?: CrewId;
  dueAt: number;
  estMin: number;
  status: TaskStatus;
  doneAt?: number;
  source: TaskSource;
  sopId?: string;
  note?: string;
  priority?: boolean;
}

export interface WorkOrder {
  id: string;
  assetId: string;
  title: string;
  type: WorkOrderType;
  status: WorkOrderStatus;
  dueAt: number;
  openedAt: number;
  doneAt?: number;
  assignee?: PersonKey;
  note?: string;
  parts?: string[];
}

export interface Treatment {
  id: string;
  target: string;
  pest: PestKind;
  kind: TreatmentKind;
  product: string;
  at: number;
  by: PersonKey;
  recheckAt: number;
  result?: TreatmentResult;
}

export interface Scouting {
  id: string;
  target: string;
  pest?: PestKind;
  count?: number;
  unit?: string;
  at: number;
  by: PersonKey;
  note: string;
}

export interface Crew {
  id: CrewId;
  name: string;
  lead: PersonKey;
  size: number;
  /** [startHour, endHour] on the local clock. */
  shift: [number, number];
}

export interface SopRun {
  id: string;
  sopId: string;
  startedAt: number;
  by: PersonKey;
  /** Indices of the steps ticked. */
  done: number[];
  target?: string;
  finishedAt?: number;
}

export interface Decision {
  id: string;
  at: number;
  by: PersonKey;
  text: string;
  target?: string;
}

export type SopArea = "Grow" | "Climate and water" | "Harvest and cold chain" | "Quality and food safety" | "Robots and facilities";

/** A standard procedure. The first four fields are the original shape; the rest are optional detail for the Procedures page. */
export interface Sop {
  id: string;
  title: string;
  steps: string[];
  area?: SopArea;
  /** One line: what the procedure achieves. */
  purpose?: string;
  /** The person who normally does it, and the default assignee for a task made from it. */
  who?: PersonKey;
  /** Typical time for one run, in minutes. */
  minutes?: number;
  needs?: string[];
  /** Only where a mistake would hurt someone or the crop. */
  safety?: string;
  reviewed?: { daysAgo: number; by: PersonKey };
  /** Asset, zone or compartment ids the procedure is done on. The first one is the default place. */
  places?: string[];
  /** Task kind used when a task is made from the procedure. */
  taskKind?: TaskKind;
}

export interface OpsState {
  tasks: Task[];
  workOrders: WorkOrder[];
  treatments: Treatment[];
  scouting: Scouting[];
  crews: Crew[];
  sopRuns: SopRun[];
  decisions: Decision[];
}

export type NewTask = Partial<Task> & Pick<Task, "title" | "kind" | "dueAt">;
export type NewWorkOrder = Partial<WorkOrder> & Pick<WorkOrder, "assetId" | "title" | "type" | "dueAt">;
export type NewTreatment = Pick<Treatment, "target" | "pest" | "kind" | "product" | "recheckAt"> & Partial<Pick<Treatment, "at" | "by" | "result">>;
export type NewScouting = Pick<Scouting, "target" | "note"> & Partial<Pick<Scouting, "pest" | "count" | "unit" | "at" | "by">>;

export interface OpsActions {
  addTask(partial: NewTask): string;
  updateTask(id: string, patch: Partial<Omit<Task, "id">>): void;
  setTaskStatus(id: string, status: TaskStatus): void;
  /** Takes a task off the list, to undo adding it. */
  removeTask(id: string): void;
  addWorkOrder(partial: NewWorkOrder): string;
  /** Setting status to done closes the order and stamps doneAt. */
  updateWorkOrder(id: string, patch: Partial<Omit<WorkOrder, "id">>): void;
  addTreatment(partial: NewTreatment): string;
  setTreatmentResult(id: string, result: TreatmentResult): void;
  addScouting(partial: NewScouting): string;
  startSop(sopId: string, target?: string): string;
  toggleSopStep(runId: string, i: number): void;
  finishSop(runId: string): void;
  log(text: string, target?: string): void;
  /** Clears the saved overlay and returns every collection to the seed. */
  reset(): void;
}

export type Ops = OpsState & OpsActions;

/* ------------------------------------------------------------------ */
/* Identity and ids                                                    */
/* ------------------------------------------------------------------ */

/** The person acting in the twin: the operator for the current role. */
const me = (): PersonKey => (ME_BY_ROLE[twin().role] ?? "maya") as PersonKey;

let seq = 0;
const newId = (prefix: string) => `${prefix}-${clockNow().toString(36)}${(seq++).toString(36)}`;

const line = (text: string, target?: string): Decision => ({ id: newId("dec"), at: clockNow(), by: me(), text, ...(target ? { target } : {}) });

/* ------------------------------------------------------------------ */
/* Persistence: overlay on the seed, one demo day                      */
/* ------------------------------------------------------------------ */

const KEY = "luna.ops.v1";
type Coll = keyof OpsState;
const COLLECTIONS: Coll[] = ["tasks", "workOrders", "treatments", "scouting", "crews", "sopRuns", "decisions"];

type Item = { id: string };
type Overlay = { v: 1; day: string } & Record<Coll, { set: Item[]; del: string[] }>;

const str = (x: unknown) => typeof x === "string";
const num = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const obj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;

const VALID: Record<Coll, (x: unknown) => boolean> = {
  tasks: (x) => obj(x) && str(x.id) && str(x.title) && str(x.kind) && num(x.dueAt) && num(x.estMin) && ["todo", "doing", "done"].includes(x.status as string),
  workOrders: (x) => obj(x) && str(x.id) && str(x.assetId) && str(x.title) && num(x.dueAt) && num(x.openedAt),
  treatments: (x) => obj(x) && str(x.id) && str(x.target) && str(x.pest) && num(x.at) && num(x.recheckAt),
  scouting: (x) => obj(x) && str(x.id) && str(x.target) && num(x.at) && str(x.note),
  crews: (x) => obj(x) && str(x.id) && str(x.name) && Array.isArray(x.shift),
  sopRuns: (x) => obj(x) && str(x.id) && str(x.sopId) && num(x.startedAt) && Array.isArray(x.done),
  decisions: (x) => obj(x) && str(x.id) && num(x.at) && str(x.text),
};

const dayKey = (t = clockNow()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

const storage = (): Storage | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** Items that differ from the seed, and seed items that are gone. */
function diff(items: Item[], base: Item[]): { set: Item[]; del: string[] } {
  const baseById = new Map(base.map((b) => [b.id, b]));
  const ids = new Set(items.map((i) => i.id));
  return {
    set: items.filter((i) => {
      const b = baseById.get(i.id);
      return !b || JSON.stringify(b) !== JSON.stringify(i);
    }),
    del: base.filter((b) => !ids.has(b.id)).map((b) => b.id),
  };
}

let base: OpsSeed = seedOps();

function persist(state: OpsState) {
  const ls = storage();
  if (!ls) return;
  try {
    const o = { v: 1, day: dayKey() } as Overlay;
    for (const c of COLLECTIONS) o[c] = diff(state[c] as Item[], base[c] as Item[]);
    const changed = COLLECTIONS.some((c) => o[c].set.length || o[c].del.length);
    if (changed) ls.setItem(KEY, JSON.stringify(o));
    else ls.removeItem(KEY);
  } catch {
    /* private mode: changes last for the session */
  }
}

/** Overlay the saved changes on the seed. Anything malformed or from another day is dropped. */
function applyOverlay(seed: OpsSeed): OpsSeed {
  let raw: string | null = null;
  try {
    raw = storage()?.getItem(KEY) ?? null;
  } catch {
    return seed;
  }
  if (!raw) return seed;
  try {
    const o = JSON.parse(raw) as Partial<Overlay>;
    if (!obj(o) || o.v !== 1 || o.day !== dayKey()) return seed;
    const out = { ...seed } as Record<Coll, Item[]>;
    for (const c of COLLECTIONS) {
      const part = o[c];
      if (!obj(part) || !Array.isArray(part.set) || !Array.isArray(part.del)) continue;
      const del = new Set(part.del.filter(str));
      const set = (part.set as unknown[]).filter((x): x is Item => VALID[c](x));
      const setById = new Map(set.map((i) => [i.id, i]));
      const seedItems = seed[c] as Item[];
      const seedIds = new Set(seedItems.map((i) => i.id));
      out[c] = [...seedItems.filter((i) => !del.has(i.id)).map((i) => setById.get(i.id) ?? i), ...set.filter((i) => !seedIds.has(i.id))];
    }
    return out as unknown as OpsSeed;
  } catch {
    return seed;
  }
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

base = seedOps();
const initial = applyOverlay(base);

export const useOps = create<Ops>()((set, get) => ({
  ...initial,

  addTask(partial) {
    const title = partial.title.trim();
    if (!title) return "";
    const task: Task = { estMin: 30, status: "todo", source: "person", ...partial, id: newId("task"), title };
    set((s) => ({ tasks: [...s.tasks, task], decisions: [...s.decisions, line(`Added task "${title}"`, task.target)] }));
    return task.id;
  },

  updateTask(id, patch) {
    const cur = get().tasks.find((t) => t.id === id);
    if (!cur) return;
    const next: Task = { ...cur, ...patch, id };
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? next : t)), decisions: [...s.decisions, line(`Edited "${next.title}"`, next.target)] }));
  },

  setTaskStatus(id, status) {
    const cur = get().tasks.find((t) => t.id === id);
    if (!cur || cur.status === status) return;
    const { doneAt: _drop, ...rest } = cur;
    const next: Task = status === "done" ? { ...rest, status, doneAt: clockNow() } : { ...rest, status };
    const text = status === "done" ? `Finished "${cur.title}"` : status === "doing" ? `Started "${cur.title}"` : `Reopened "${cur.title}"`;
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? next : t)), decisions: [...s.decisions, line(text, cur.target)] }));
  },

  removeTask(id) {
    const cur = get().tasks.find((t) => t.id === id);
    if (!cur) return;
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id), decisions: [...s.decisions, line(`Removed task "${cur.title}"`, cur.target)] }));
  },

  addWorkOrder(partial) {
    const title = partial.title.trim();
    if (!title) return "";
    const wo: WorkOrder = { status: "open", openedAt: clockNow(), ...partial, id: newId("wo"), title };
    set((s) => ({ workOrders: [...s.workOrders, wo], decisions: [...s.decisions, line(`Opened work order "${title}" on ${wo.assetId}`, wo.assetId)] }));
    return wo.id;
  },

  updateWorkOrder(id, patch) {
    const cur = get().workOrders.find((w) => w.id === id);
    if (!cur) return;
    const { doneAt: _drop, ...rest } = cur;
    const next: WorkOrder = { ...rest, ...patch, id };
    if (next.status === "done") next.doneAt = cur.doneAt ?? clockNow();
    const closing = next.status === "done" && cur.status !== "done";
    const text = closing ? `Closed work order "${next.title}"` : `Updated work order "${next.title}"`;
    set((s) => ({ workOrders: s.workOrders.map((w) => (w.id === id ? next : w)), decisions: [...s.decisions, line(text, next.assetId)] }));
  },

  addTreatment(partial) {
    const t: Treatment = { at: clockNow(), by: me(), ...partial, id: newId("trt") };
    set((s) => ({ treatments: [...s.treatments, t], decisions: [...s.decisions, line(`Logged ${t.kind} for ${t.pest} on ${t.target}`, t.target)] }));
    return t.id;
  },

  setTreatmentResult(id, result) {
    const cur = get().treatments.find((t) => t.id === id);
    if (!cur) return;
    const next: Treatment = { ...cur, result };
    set((s) => ({ treatments: s.treatments.map((t) => (t.id === id ? next : t)), decisions: [...s.decisions, line(`Recheck of ${cur.pest} on ${cur.target}: ${result}`, cur.target)] }));
  },

  addScouting(partial) {
    const s: Scouting = { at: clockNow(), by: me(), ...partial, id: newId("scn") };
    set((st) => ({ scouting: [...st.scouting, s], decisions: [...st.decisions, line(`Scouted ${s.target}${s.pest ? ` for ${s.pest}` : ""}`, s.target)] }));
    return s.id;
  },

  startSop(sopId, target) {
    const sop = SOP_BY_ID[sopId];
    if (!sop) return "";
    const run: SopRun = { id: newId("run"), sopId, startedAt: clockNow(), by: me(), done: [], ...(target ? { target } : {}) };
    set((s) => ({ sopRuns: [...s.sopRuns, run], decisions: [...s.decisions, line(`Started "${sop.title}"`, target)] }));
    return run.id;
  },

  toggleSopStep(runId, i) {
    const cur = get().sopRuns.find((r) => r.id === runId);
    const sop = cur && SOP_BY_ID[cur.sopId];
    if (!cur || !sop || i < 0 || i >= sop.steps.length) return;
    const checked = !cur.done.includes(i);
    const done = checked ? [...cur.done, i].sort((a, b) => a - b) : cur.done.filter((x) => x !== i);
    const next: SopRun = { ...cur, done };
    set((s) => ({ sopRuns: s.sopRuns.map((r) => (r.id === runId ? next : r)), decisions: [...s.decisions, line(`${checked ? "Ticked" : "Unticked"} step ${i + 1} of "${sop.title}"`, cur.target)] }));
  },

  finishSop(runId) {
    const cur = get().sopRuns.find((r) => r.id === runId);
    const sop = cur && SOP_BY_ID[cur.sopId];
    if (!cur || !sop || cur.finishedAt) return;
    const now = clockNow();
    const next: SopRun = { ...cur, finishedAt: now };
    // An open task made from this procedure on this place is closed by finishing it, with one log line.
    const open = cur.target ? get().tasks.filter((t) => t.status !== "done" && t.sopId === cur.sopId && t.target === cur.target).sort((a, b) => a.dueAt - b.dueAt)[0] : undefined;
    const closed: Task | undefined = open ? { ...open, status: "done", doneAt: now } : undefined;
    set((s) => ({
      sopRuns: s.sopRuns.map((r) => (r.id === runId ? next : r)),
      tasks: closed ? s.tasks.map((t) => (t.id === closed.id ? closed : t)) : s.tasks,
      decisions: [...s.decisions, line(`Finished "${sop.title}"`, cur.target), ...(closed ? [line(`Closed "${closed.title}" with the procedure`, closed.target)] : [])],
    }));
  },

  log(text, target) {
    const t = text.trim();
    if (!t) return;
    set((s) => ({ decisions: [...s.decisions, line(t, target)] }));
  },

  reset() {
    base = seedOps();
    set({ ...base });
  },
}));

// Every change is saved as an overlay on the seed (reset clears it, since the overlay is then empty).
useOps.subscribe((s) => persist(s));

/** Read the latest operations state without subscribing (for loops and handlers). */
export const ops = () => useOps.getState();

/* ------------------------------------------------------------------ */
/* Selectors (pure: pass a list, or they read the current store)       */
/* ------------------------------------------------------------------ */

/** Tasks pinned to a target, or to a batch. */
export const tasksFor = (target: string, tasks: Task[] = ops().tasks) => tasks.filter((t) => t.target === target || t.batchId === target);

/** The open task already covering this, so a button can say "Open task" instead of adding it twice. */
export const openTaskLike = (want: { title: string; target?: string } | { sopId: string; target?: string }, tasks: Task[] = ops().tasks) =>
  tasks.find((t) => t.status !== "done" && t.target === want.target && ("sopId" in want ? t.sopId === want.sopId : t.title === want.title));

/** Tasks not yet done. */
export const openTasks = (tasks: Task[] = ops().tasks) => tasks.filter((t) => t.status !== "done");

/** Tasks still to do whose time has passed. */
export const lateTasks = (now: number, tasks: Task[] = ops().tasks) => tasks.filter((t) => t.status === "todo" && t.dueAt < now);

/** Minutes planned for a crew on the day starting at dayStart, against its shift. */
export function crewLoad(crewId: CrewId, dayStart: number, state: OpsState = ops()) {
  const crew = state.crews.find((c) => c.id === crewId);
  const dayEnd = dayStart + 24 * 60 * 60_000;
  const planned = state.tasks.filter((t) => t.crew === crewId && t.dueAt >= dayStart && t.dueAt < dayEnd).reduce((sum, t) => sum + t.estMin, 0);
  const available = crew ? (crew.shift[1] - crew.shift[0]) * 60 : 0;
  return { planned, available };
}
