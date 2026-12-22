import { clockNow } from "@/lib/clock";
import { FRUIT_KG, RIPEN_PER_DAY } from "@/sim/cv";
import type { CompartmentCv, Plant, SimState } from "@/sim/types";
import type { Crew, CrewId, NewTask, Task, Treatment } from "@/studio/ops";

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
  /** Why the row should wait, as one line. Rows with a reason are left out by default. */
  reason?: string;
  /** The reasons as keys (see holdLabel), so rows with the same reason can be listed together. */
  holds: string[];
  /** Most pest pressure on the row, if flagged. */
  pest?: { kind: string; plants: number };
  /** Spray applied and no recheck logged yet. */
  sprayHold?: boolean;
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

/** "Tomorrow", or the date for days further out. */
export function dayLabel(k: number): string {
  return k === 1 ? "Tomorrow" : dayName(k);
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

/** Every glasshouse row, with its ripe kilos for day k and any reason it should wait. */
export function buildRows(sim: SimState, k: number, treatments: Treatment[]): PlanRow[] {
  const out: PlanRow[] = [];
  for (const comp of ["G1", "G2", "G3"]) {
    const c = sim.cv[comp];
    if (!c) continue;
    for (const row of c.rows) {
      const plants = row.plantIds.map((id) => c.plants[id]);
      const kg = ripeKgBy(plants, c.crop, k);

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
      if (worst) {
        const n = flagged.get(worst.kind) ?? 0;
        pest = { kind: worst.kind, plants: Math.round(n * SCALE) };
      }

      const sprayHold = treatments.some((t) => t.target === row.id && t.kind === "spray" && !t.result);
      const why: string[] = [];
      const holds: string[] = [];
      if (pest) {
        why.push(`${pest.kind} on ${pest.plants} plants, scout first`);
        holds.push(`pest:${pest.kind}`);
      }
      if (sprayHold) {
        why.push("spray recheck not logged");
        holds.push("spray");
      }
      if (!why.length && kg < 1) {
        why.push("nothing ripe by then");
        holds.push("nothing");
      }

      out.push({
        id: row.id,
        comp,
        crop: c.crop,
        kg,
        batchId: sim.assets[row.id]?.batchId,
        reason: why.length ? why.join(" · ") : undefined,
        holds,
        pest,
        sprayHold,
      });
    }
  }
  return out;
}

/** The short name for a hold reason, as the plan lists it: "Botrytis, scout first". */
export function holdLabel(key: string): string {
  if (key.startsWith("pest:")) return `${key.slice(5)}, scout first`;
  if (key === "spray") return "Spray recheck not logged";
  return "Nothing ripe by then";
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
 * Team hours already booked in ops for a crew on day k (tasks not yet done),
 * leaving out tasks this plan made, which the plan counts itself.
 */
export function bookedHours(crewId: CrewId, k: number, tasks: Task[]): number {
  const start = dayStart(k);
  const end = dayStart(k + 1);
  const min = tasks
    .filter((t) => t.crew === crewId && t.status !== "done" && t.dueAt >= start && t.dueAt < end && !t.note?.startsWith(PLAN_NOTE))
    .reduce((n, t) => n + t.estMin, 0);
  return min / 60;
}

/** Crew hours available: shift length. */
export function availableHours(crew: Crew): number {
  return crew.shift[1] - crew.shift[0];
}

/**
 * Default plan: rows with a reason are left out. The rest go, largest first,
 * to whichever crew has the fewest hours planned so far.
 */
export function defaultAssign(rows: PlanRow[], crews: Crew[], booked: Record<string, number>): Record<string, Assign> {
  const load: Record<string, number> = { ...booked };
  const out: Record<string, Assign> = {};
  const sized = PICK_CREWS.map((id) => crews.find((c) => c.id === id)).filter((c): c is Crew => !!c);
  for (const r of [...rows].sort((a, b) => b.kg - a.kg)) {
    if (r.reason || !sized.length) {
      out[r.id] = "out";
      continue;
    }
    const crew = sized.reduce((best, c) => ((load[c.id] ?? 0) < (load[best.id] ?? 0) ? c : best));
    out[r.id] = crew.id;
    load[crew.id] = (load[crew.id] ?? 0) + teamHours(r.kg, crew.size);
  }
  return out;
}

/** Planned team hours for one crew from the rows assigned to it. */
export function plannedHours(crew: Crew, rows: PlanRow[], assign: Record<string, Assign>): number {
  return rows.filter((r) => assign[r.id] === crew.id).reduce((n, r) => n + teamHours(r.kg, crew.size), 0);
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
export function planTasks(k: number, rows: PlanRow[], assign: Record<string, Assign>, crews: Crew[], tasks: Task[]): NewTask[] {
  const out: NewTask[] = [];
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
