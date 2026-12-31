import { PEOPLE, type TeamComment } from "@/sim/comments";
import { ZONE_BY_ID } from "@/sim/layout";
import type { LunaThread } from "@/sim/luna-threads";
import type { Asset, Batch, FeedEvent, SimState, ZoneId } from "@/sim/types";
import { SOP_BY_ID } from "./data/seed-ops";
import type { OpsState, PersonKey, Task, WorkOrder } from "./ops";

/**
 * One record of work and events for any place: the campus, a zone, a compartment, a row, a machine or a
 * single plant. Everything is pinned to an id, every id has a path up to the campus, and a place's activity
 * is whatever has that place on its path. Rows and plants also get what was done to the place around them
 * (a spray on the whole compartment, a job on the whole row).
 */

type World = Pick<SimState, "assets" | "batches">;

const PLANT = /^(G\d-R\d{2})-P(\d{2})$/;
const ROW = /^(G\d)-R(\d{2})$/;
export const isPlant = (id: string) => PLANT.test(id);

const assetPath = (a: Asset) => ["SITE", a.zoneId, ...(a.roomId && a.roomId !== a.zoneId && a.roomId !== a.id ? [a.roomId] : []), ...(a.id === a.zoneId ? [] : [a.id])];
const batchZone = (b: Batch, w: World) => b.route.find((v) => v.status === "ACTIVE")?.assetIds.map((id) => w.assets[id]).find(Boolean)?.zoneId;

/** The way down to an id, campus first: ["SITE", "GH", "G2", "G2-R04", "G2-R04-P13"]. */
export function pathOf(id: string | undefined, w: World): string[] {
  if (!id || id === "SITE") return ["SITE"];
  if (ZONE_BY_ID[id as ZoneId]) return ["SITE", id];
  const plant = PLANT.exec(id);
  if (plant) return [...pathOf(plant[1], w), id];
  if (w.assets[id]) return assetPath(w.assets[id]);
  const zone = w.batches[id] ? batchZone(w.batches[id], w) : undefined;
  return ["SITE", ...(zone ? [zone] : []), id];
}

/** What the panel is about: the picked plant, else the picked thing, else the place in view. */
export function scopeOf(s: { focus: string; selectedId?: string; plantId?: string }): string {
  if (s.selectedId && s.plantId?.startsWith(`${s.selectedId}-`)) return s.plantId;
  return s.selectedId ?? s.focus;
}

/** Does text that names a run ("rows 3 to 5", "P11 to P14") take in number n? Undefined when it names none. */
function names(text: string, n: number, what: "rows" | "plants"): boolean | undefined {
  const m = (what === "rows" ? /\brows? (\d+)(?:\s*(?:to|–|-)\s*(\d+))?/i : /\bP(\d+)(?:\s*(?:to|–|-)\s*P?(\d+))?/).exec(text);
  if (!m) return undefined;
  return n >= Number(m[1]) && n <= Number(m[2] ?? m[1]);
}

/**
 * Is this item part of the scope's activity? Anything at or below the scope is. Above it, a row takes what
 * names it, and a plant what is on its whole row; `spreads` is work that reaches every row (a treatment).
 */
function reaches(scope: string, at: string, text: string, w: World, spreads = false): boolean {
  const path = pathOf(at, w);
  if (path.includes(scope)) return true;
  const plant = PLANT.exec(scope);
  const rowId = plant ? plant[1] : scope;
  const row = ROW.exec(rowId);
  if (!row) return false;
  if (plant && at === rowId) return names(text, Number(plant[2]), "plants") ?? true;
  // Pinned to another row or plant: not about this one.
  if (ROW.test(at) || isPlant(at) || !path.includes(row[1])) return false;
  return names(text, Number(row[2]), "rows") ?? (spreads && at === row[1]);
}

/* ------------------------------------------------------------------ */
/* Work                                                               */
/* ------------------------------------------------------------------ */

export type Work = { type: "task"; id: string; at: string; dueAt: number; task: Task } | { type: "order"; id: string; at: string; dueAt: number; order: WorkOrder };

/** Where a task is: its plant, its place, or else the batch it is for. */
const taskAt = (t: Task) => t.spot ?? t.target ?? t.batchId ?? "SITE";

/** Tasks and work orders still open here: late first, then what is under way, then by time. */
export function openWork(scope: string, o: Pick<OpsState, "tasks" | "workOrders">, w: World, now: number): Work[] {
  const tasks = o.tasks.filter((t) => t.status !== "done" && reaches(scope, taskAt(t), t.title, w));
  // A work order and the task that carries it out are one job.
  const covered = (x: WorkOrder) => o.tasks.some((t) => t.target === x.assetId && t.dueAt === x.dueAt && t.assignee === x.assignee);
  const orders = o.workOrders.filter((x) => x.status !== "done" && !covered(x) && reaches(scope, x.assetId, x.title, w));
  const rank = (x: Work) => (isLateWork(x, now) ? 0 : x.type === "task" && x.task.status === "doing" ? 1 : 2);
  return [...tasks.map((t): Work => ({ type: "task", id: t.id, at: taskAt(t), dueAt: t.dueAt, task: t })), ...orders.map((x): Work => ({ type: "order", id: x.id, at: x.assetId, dueAt: x.dueAt, order: x }))].sort((a, b) => rank(a) - rank(b) || a.dueAt - b.dueAt);
}

export const isLateWork = (x: Work, now: number) => x.dueAt < now && (x.type === "order" || x.task.status === "todo");

/** The next step down from here, with the open work under each: zones on the campus, rows in a compartment. */
export function below(scope: string, work: Work[], events: Happening[], w: World) {
  const n = new Map<string, number>();
  const add = (at: string, by: number) => {
    const path = pathOf(at, w);
    const i = path.indexOf(scope);
    const next = i < 0 ? undefined : path[i + 1];
    if (next && !w.batches[next]) n.set(next, (n.get(next) ?? 0) + by);
  };
  for (const x of work) add(x.at, 1);
  for (const e of events) add(e.at, 0);
  return [...n].map(([id, open]) => ({ id, open })).sort((a, b) => b.open - a.open || a.id.localeCompare(b.id));
}

/* ------------------------------------------------------------------ */
/* What happened                                                       */
/* ------------------------------------------------------------------ */

interface Base {
  id: string;
  /** Id it is pinned to: a plant, a thing, a place, or "SITE". */
  at: string;
  time: number;
}
export type Happening =
  | (Base & { type: "log"; text: string; by?: PersonKey; tone: FeedEvent["tone"] })
  | (Base & { type: "note"; note: TeamComment })
  | (Base & { type: "thread"; thread: LunaThread });
type Log = Extract<Happening, { type: "log" }>;

const SAME = 2 * 60_000;
/** The demo day's own decisions, as opposed to lines the app wrote. */
const seeded = (id: string) => /^dec-\d\d$/.test(id);
const lower = (s: string) => s.toLowerCase();

/** Everything on record here up to `until`, newest first. The same event kept in two records shows once. */
export function happenings(
  scope: string,
  src: { ops: OpsState; feed: FeedEvent[]; notes: TeamComment[]; threads: LunaThread[] },
  w: World,
  until: number,
): Happening[] {
  const { ops } = src;
  const log = (id: string, at: string | undefined, time: number, text: string, by?: PersonKey, tone: FeedEvent["tone"] = "info"): Log => ({ type: "log", id, at: at ?? "SITE", time, text, by, tone });

  // A decision is dropped when its author's own note says it, or when the record it logs says more.
  const decisions = ops.decisions.filter((d) => !(seeded(d.id) && src.notes.some((c) => c.author === d.by && c.target === d.target && Math.abs(c.at - d.at) < SAME)) && !/^(Scouted|Logged) /.test(d.text)).map((d) => log(d.id, d.target, d.at, d.text, d.by));

  const records: Log[] = [];
  for (const t of ops.treatments) {
    records.push(log(t.id, t.target, t.at, `Treated for ${lower(t.pest)}: ${t.product}`, t.by, "positive"));
    const logged = ops.decisions.some((d) => d.text.startsWith(`Recheck of ${t.pest} on ${t.target}`));
    if (t.result && !logged) records.push(log(`${t.id}-r`, t.target, t.recheckAt, `Rechecked for ${lower(t.pest)}: ${t.result === "same" ? "no change" : t.result}`, t.by, t.result === "better" ? "positive" : "warning"));
  }
  for (const s of ops.scouting) records.push(log(s.id, s.target, s.at, `${[s.pest, s.count !== undefined ? `${s.count} ${s.count === 1 ? (s.unit ?? "").replace(/s$/, "") : (s.unit ?? "")}`.trim() : ""].filter(Boolean).join(": ") || "Checked"}. ${s.note}`, s.by));
  for (const x of ops.workOrders) {
    records.push(log(`${x.id}-o`, x.assetId, x.openedAt, `Opened work order "${x.title}"`));
    if (x.doneAt) records.push(log(`${x.id}-d`, x.assetId, x.doneAt, `Closed work order "${x.title}"`, x.assignee, "positive"));
  }
  for (const r of ops.sopRuns) {
    const title = SOP_BY_ID[r.sopId]?.title;
    if (title) records.push(log(r.id, r.target, r.finishedAt ?? r.startedAt, `${r.finishedAt ? "Finished" : "Started"} "${title}"`, r.by, r.finishedAt ? "positive" : "info"));
  }
  for (const t of ops.tasks) if (t.doneAt) records.push(log(t.id, taskAt(t), t.doneAt, `Finished "${t.title}"`, t.assignee, "positive"));

  const told: Log[] = [...decisions];
  // Notes stand for the decision they carried, so a record of that same moment is still a repeat.
  const moments = [...ops.decisions.map((d) => ({ at: d.target ?? "SITE", time: d.at }))];
  for (const r of records) {
    const place = isPlant(r.at) ? r.at.slice(0, 6) : r.at;
    const own = /^(trt|scn)-/.test(r.id) && !ops.decisions.some((d) => seeded(d.id) && d.target === place && Math.abs(d.at - r.time) < SAME);
    if (!own && moments.some((m) => m.at === place && Math.abs(m.time - r.time) < SAME)) continue;
    moments.push({ at: place, time: r.time });
    told.push(r);
  }
  for (const e of src.feed) {
    // The shift's opening feed repeats what the team logged themselves.
    if (e.id.startsWith("ev-seed-") && ops.decisions.some((d) => seeded(d.id) && d.target === e.assetId)) continue;
    // A robot's every drop-off belongs on that robot, not on the places it passes through.
    if (e.tone === "info" && e.assetId?.startsWith("AMR-") && scope !== e.assetId) continue;
    told.push(log(e.id, e.assetId, e.at, e.text, undefined, e.tone));
  }

  const out: Happening[] = told.filter((e) => reaches(scope, e.at, e.text, w, e.id.startsWith("trt-")));
  for (const c of src.notes) if (reaches(scope, c.spot ?? c.target, c.text, w)) out.push({ type: "note", id: c.id, at: c.spot ?? c.target, time: c.at, note: c });
  for (const t of src.threads) if (reaches(scope, t.spot ?? t.target, "", w)) out.push({ type: "thread", id: t.id, at: t.spot ?? t.target, time: t.resolved?.at ?? t.updatedAt, thread: t });
  return out.filter((e) => e.time <= until).sort((a, b) => b.time - a.time);
}

export const personOf = (k?: PersonKey) => (k ? PEOPLE[k] : undefined);
