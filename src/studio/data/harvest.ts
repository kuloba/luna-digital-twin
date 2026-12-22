import { clockNow } from "@/lib/clock";
import { FRUIT_KG, RIPEN_PER_DAY } from "@/sim/cv";
import type { CompartmentCv, Plant, SimState } from "@/sim/types";
import type { Crew, CrewId, NewTask, Scouting, Task, Treatment } from "@/studio/ops";

/**
 * Harvest plan maths. Pure: takes the sim and the ops data, returns plain numbers.
 *
 * Ripe fruit comes from the last camera pass (`seen`), never the ground truth.
 * A truss is ripe at stage 4 (light red) or above, the same line Luna's pick
 * list uses. Each day lists what is ripe by that morning, so fruit left from
 * an earlier day stays on the list until it is picked.
 */

/** Picker kilos per hour. The same rate Luna's pick plan uses (`PICK_RATE` in src/sim/luna.ts). */
export const PICK_RATE_KG_H = 140;

/** Ripeness at which a truss counts as pickable (light red). */
export const RIPE = 4;

/** A plant with pest pressure above this is flagged, as in `summarise()` in src/sim/cv.ts. */
export const PEST_FLAG = 0.08;

/** Each modelled plant stands for this many real ones (src/sim/cv.ts). */
const SCALE = 9.2;

/** The crews that pick. Crop care and technical do not pick. */
export const PICK_CREWS: CrewId[] = ["harvest-a", "harvest-b"];

/** Assigned to a crew, or left out of the plan. */
export type Assign = CrewId | "out";

export interface PlanRow {
  /** Row asset id, e.g. G2-R04. */
  id: string;
  /** Compartment id: G1, G2 or G3. */
  comp: string;
  crop: CompartmentCv["crop"];
  /** Real kilos ripe by the morning of the day chosen. */
  kg: number;
  /** Batch the row carries (from the twin). */
  batchId?: string;
  /** Why the row waits, as one line. Only set when the row is held. */
  reason?: string;
  /** Facts about the row (latest treatment, hand count), shown when the row is not held. */
  note?: string;
  /** The held reasons as short labels. Rows with the same label are listed together. Empty when the row is not held. */
  holds: string[];
  /** The crew that already has this row on a pick task for the day. Such rows are not planned again. */
  booked?: CrewId;
  /** True when that pick task was sent from this plan: the row stays with its crew in the plan. */
  planned?: boolean;
  /** Most pest pressure on the row, if flagged. */
  pest?: { kind: string; plants: number };
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Start of a day, local time. 0 is today, 1 tomorrow. */
export function dayStart(k: number): number {
  const d = new Date(clockNow());
  d.setDate(d.getDate() + k);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** "Tue 22 Dec". */
export function dayName(k: number): string {
  const d = new Date(dayStart(k));
  return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`;
}

/** "Wed 23". */
export function dayShort(k: number): string {
  const d = new Date(dayStart(k));
  return `${WEEKDAY[d.getDay()]} ${d.getDate()}`;
}

/** "Tomorrow, Wed 23" for tomorrow, the full date for days further out. */
export function dayLabel(k: number): string {
  return k === 1 ? `Tomorrow, ${dayShort(k)}` : dayName(k);
}

const DAY = 86_400_000;

/** Start of the local day that holds a timestamp. */
const startOf = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Whole days from today: 0 today, 1 tomorrow, -1 yesterday. */
export function dayOffset(ms: number): number {
  return Math.round((startOf(ms) - dayStart(0)) / DAY);
}

/** "today", "tomorrow", "yesterday", a weekday within the week (Fri), or the date (Tue 29 Dec). */
export function dayWord(ms: number): string {
  const k = dayOffset(ms);
  if (k === 0) return "today";
  if (k === 1) return "tomorrow";
  if (k === -1) return "yesterday";
  if (Math.abs(k) <= 6) return WEEKDAY[new Date(ms).getDay()];
  return dayName(k);
}

/** Ripe kilos on a set of plants by the morning of day k, from the camera's last pass. */
export function ripeKgBy(plants: Plant[], crop: CompartmentCv["crop"], k: number): number {
  const rate = RIPEN_PER_DAY[crop];
  let fruit = 0;
  for (const p of plants) {
    for (const t of p.seen.trusses) {
      // Ripe already, or reaching stage 4 within k days at the sim's colouring rate.
      if (t.ripeness >= RIPE || (RIPE - t.ripeness) / rate <= k) fruit += t.fruits;
    }
  }
  return fruit * SCALE * FRUIT_KG[crop];
}

/** Parsed pick task title: "Pick G3 rows 1 to 3" or "Pick G3 rows 1, 2, 7, 8". Strict: anything else is not a pick task. */
const PICK_TITLE = /^Pick (G[123]) rows (\d{1,2}(?: to \d{1,2})?(?:, \d{1,2}(?: to \d{1,2})?)*)$/;

export function parsePickTitle(title: string): { comp: string; rows: number[] } | undefined {
  const m = PICK_TITLE.exec(title);
  if (!m) return undefined;
  const rows = new Set<number>();
  for (const part of m[2].split(", ")) {
    const [from, to] = part.split(" to ").map(Number);
    const hi = to ?? from;
    if (!(from >= 1 && hi >= from && hi <= 99)) return undefined;
    for (let n = from; n <= hi; n++) rows.add(n);
  }
  return { comp: m[1], rows: [...rows].sort((x, y) => x - y) };
}

/** Rows already on an open pick task for day k: the crew that has each one, and whether this plan sent it. */
export function bookedRows(tasks: Task[], k: number): Record<string, { crew: CrewId; plan: boolean }> {
  const start = dayStart(k);
  const end = dayStart(k + 1);
  const out: Record<string, { crew: CrewId; plan: boolean }> = {};
  for (const t of tasks) {
    if (t.kind !== "harvest" || t.status === "done" || !t.crew || t.dueAt < start || t.dueAt >= end) continue;
    const p = parsePickTitle(t.title);
    if (!p) continue;
    for (const n of p.rows) out[`${p.comp}-R${String(n).padStart(2, "0")}`] = { crew: t.crew, plan: !!t.note?.startsWith(PLAN_NOTE) };
  }
  return out;
}

/** "Counted 9 plants by hand today", from a scouting count on the row. */
function countFact(s: Scouting): string {
  const n = Math.round((s.count ?? 0) * 10) / 10;
  const unit = (s.unit ?? "").replace(/^plants$/, n === 1 ? "plant" : "plants");
  return `Counted ${[n, unit].filter(Boolean).join(" ")} by hand ${dayWord(s.at)}`;
}

/**
 * Every glasshouse row for day k: its ripe kilos, its latest facts (the open
 * treatment and the latest hand count from the last two days) and any reason it
 * should wait. Rows already on a pick task for the day come back marked `booked`.
 */
export function buildRows(sim: SimState, k: number, treatments: Treatment[], scouting: Scouting[], tasks: Task[]): PlanRow[] {
  const out: PlanRow[] = [];
  const booked = bookedRows(tasks, k);
  for (const comp of ["G1", "G2", "G3"]) {
    const c = sim.cv[comp];
    if (!c) continue;
    for (const row of c.rows) {
      const plants = row.plantIds.map((id) => c.plants[id]);
      const kg = ripeKgBy(plants, c.crop, k);
      const base = { id: row.id, comp, crop: c.crop, kg, batchId: sim.assets[row.id]?.batchId };

      if (booked[row.id]) {
        out.push({ ...base, holds: [], booked: booked[row.id].crew, planned: booked[row.id].plan });
        continue;
      }

      // The worst flagged pest on the row, and how many plants it reaches.
      const flagged = new Map<string, number>();
      let worst: { kind: string; level: number } | undefined;
      for (const p of plants) {
        const { pest, pestLevel } = p.seen;
        if (!pest || pestLevel <= PEST_FLAG) continue;
        flagged.set(pest, (flagged.get(pest) ?? 0) + 1);
        if (!worst || pestLevel > worst.level) worst = { kind: pest, level: pestLevel };
      }
      let pest: PlanRow["pest"];
      if (worst) pest = { kind: worst.kind, plants: Math.round((flagged.get(worst.kind) ?? 0) * SCALE) };

      const facts: string[] = [];
      const holds: string[] = [];

      // The latest treatment on the row whose recheck is still open (no result logged).
      const open = treatments.filter((t) => t.target === row.id && !t.result).sort((a, b) => b.at - a.at)[0];
      if (open) {
        const line = `${open.pest}: treated ${dayWord(open.at)}, recheck ${dayWord(open.recheckAt)}`;
        facts.push(line);
        holds.push(line);
      }

      // The latest hand count on the row from today or yesterday.
      const count = scouting
        .filter((s) => s.target === row.id && s.pest && s.count !== undefined && dayOffset(s.at) >= -1 && dayOffset(s.at) <= 0)
        .sort((a, b) => b.at - a.at)[0];
      if (count) facts.push(countFact(count));

      if (worst) {
        const counted = count?.pest === worst.kind;
        if (!counted) facts.push(`${worst.kind} on ${pest?.plants} plants, scout first`);
        holds.push(counted ? `${worst.kind}, counted by hand` : `${worst.kind}, scout first`);
      }
      if (!holds.length && kg < 1) holds.push("Nothing ripe by then");

      const held = holds.length > 0;
      const text = facts.join(" · ");
      out.push({
        ...base,
        reason: held ? text || "Nothing ripe by then" : undefined,
        note: !held && text ? text : undefined,
        holds,
        pest,
      });
    }
  }
  return out;
}

/** Row number inside its compartment: G2-R04 is 4. */
export const rowNo = (id: string) => Number(id.slice(-2));

/** "1, 2, 7, 8" for a set of rows, in row order. */
export function rowNumbers(rows: PlanRow[]): string {
  return [...rows].map((r) => rowNo(r.id)).sort((a, b) => a - b).join(", ");
}

/** The rows a crew picks in one compartment, in row order. */
export function compartmentRows(rows: PlanRow[], assign: Record<string, Assign>, crewId: Assign): { comp: string; rows: PlanRow[] }[] {
  return ["G1", "G2", "G3"]
    .map((comp) => ({ comp, rows: rows.filter((r) => r.comp === comp && assign[r.id] === crewId).sort((a, b) => rowNo(a.id) - rowNo(b.id)) }))
    .filter((g) => g.rows.length > 0);
}

/** Team hours to clear kg with a crew of this size (picker-hours divided by pickers). */
export function teamHours(kg: number, size: number): number {
  return kg / (PICK_RATE_KG_H * Math.max(1, size));
}

/**
 * Team hours already on a crew's list for day k (tasks not yet done). Includes
 * tasks this plan has sent, since those rows now count as booked, not planned.
 */
export function bookedHours(crewId: CrewId, k: number, tasks: Task[]): number {
  const start = dayStart(k);
  const end = dayStart(k + 1);
  const min = tasks
    .filter((t) => t.crew === crewId && t.status !== "done" && t.dueAt >= start && t.dueAt < end)
    .reduce((n, t) => n + t.estMin, 0);
  return min / 60;
}

/** Crew hours available: shift length. */
export function availableHours(crew: Crew): number {
  return crew.shift[1] - crew.shift[0];
}

/**
 * The crew each row is on in this plan. A row on a pick task this plan sent stays with that crew;
 * a row booked some other way is out (it is not this plan's to move).
 */
export function effectiveAssign(rows: PlanRow[], assign: Record<string, Assign>): Record<string, Assign> {
  return Object.fromEntries(rows.map((r) => [r.id, r.booked ? (r.planned ? r.booked : "out") : (assign[r.id] ?? "out")]));
}

/**
 * Default plan: held rows and booked rows are left out. The rest go, largest
 * first, to whichever crew has the fewest hours planned so far.
 */
export function defaultAssign(rows: PlanRow[], crews: Crew[], booked: Record<string, number>): Record<string, Assign> {
  const load: Record<string, number> = { ...booked };
  const out: Record<string, Assign> = {};
  const sized = PICK_CREWS.map((id) => crews.find((c) => c.id === id)).filter((c): c is Crew => !!c);
  for (const r of [...rows].sort((a, b) => b.kg - a.kg)) {
    if (r.holds.length || r.booked || !sized.length) {
      out[r.id] = "out";
      continue;
    }
    const crew = sized.reduce((best, c) => ((load[c.id] ?? 0) < (load[best.id] ?? 0) ? c : best));
    out[r.id] = crew.id;
    load[crew.id] = (load[crew.id] ?? 0) + teamHours(r.kg, crew.size);
  }
  return out;
}

/** Planned team hours for one crew from the rows assigned to it. Rows already booked are counted in the booked hours instead. */
export function plannedHours(crew: Crew, rows: PlanRow[], assign: Record<string, Assign>): number {
  return rows.filter((r) => assign[r.id] === crew.id && !r.booked).reduce((n, r) => n + teamHours(r.kg, crew.size), 0);
}

/** Marks a task made from the harvest plan, so the page can see the day is already sent. */
export const PLAN_NOTE = "Harvest plan";

/** Has the plan for day k already gone to ops? */
export function isSent(k: number, tasks: Task[]): boolean {
  const start = dayStart(k);
  const end = dayStart(k + 1);
  return tasks.some((t) => t.note?.startsWith(PLAN_NOTE) && t.dueAt >= start && t.dueAt < end);
}

/**
 * One harvest task per crew per compartment, naming the rows. Each crew's
 * tasks run in order from the start of its shift, after the time already
 * booked for it that day.
 */
export function planTasks(k: number, allRows: PlanRow[], assign: Record<string, Assign>, crews: Crew[], tasks: Task[]): NewTask[] {
  const out: NewTask[] = [];
  const rows = allRows.filter((r) => !r.booked);
  for (const crewId of PICK_CREWS) {
    const crew = crews.find((c) => c.id === crewId);
    if (!crew) continue;
    let cursor = dayStart(k) + crew.shift[0] * 3_600_000 + bookedHours(crewId, k, tasks) * 3_600_000;
    for (const g of compartmentRows(rows, assign, crewId)) {
      const kg = g.rows.reduce((n, r) => n + r.kg, 0);
      const estMin = Math.max(5, Math.round(teamHours(kg, crew.size) * 60));
      out.push({
        title: `Pick ${g.comp} rows ${rowNumbers(g.rows)}`,
        kind: "harvest",
        target: g.comp,
        crew: crewId,
        assignee: crew.lead,
        dueAt: cursor,
        estMin,
        source: "plan",
        note: `${PLAN_NOTE}, ${dayName(k)}: about ${Math.round(kg)} kg ripe, ${g.rows.length} ${g.rows.length === 1 ? "row" : "rows"}.`,
      });
      cursor += estMin * 60_000;
    }
  }
  return out;
}

/** The hour a crew's plan ends on day k: shift start, then time already booked, then this plan. */
export function finishMs(k: number, crew: Crew, rows: PlanRow[], assign: Record<string, Assign>, tasks: Task[]): number {
  const hours = crew.shift[0] + bookedHours(crew.id, k, tasks) + plannedHours(crew, rows, assign);
  return dayStart(k) + hours * 3_600_000;
}
