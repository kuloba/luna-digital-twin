import { PEOPLE } from "@/sim/comments";
import { ROWS_PER_COMPARTMENT } from "@/sim/cv";
import { COLD_ROOMS, COMPARTMENTS, TANKS, ZONE_BY_ID, ZONES } from "@/sim/layout";
import type { SimState } from "@/sim/types";
import type { PersonKey, Task, TaskKind, TaskSource } from "@/studio/ops";

/**
 * Helpers for the Tasks page: labels, the place picker (real ids from the
 * simulation), and day and time formatting on the demo clock.
 */

export const KINDS: TaskKind[] = ["harvest", "crop work", "scouting", "irrigation", "maintenance", "cleaning", "quality", "dispatch"];

export const KIND_LABEL: Record<TaskKind, string> = {
  harvest: "Harvest",
  "crop work": "Crop work",
  scouting: "Scouting",
  irrigation: "Irrigation",
  maintenance: "Maintenance",
  cleaning: "Cleaning",
  quality: "Quality",
  dispatch: "Dispatch",
};

/** Where a task came from, as the detail pane names it. */
export const SOURCE_LABEL: Record<TaskSource, string> = {
  plan: "From the plan",
  luna: "From Luna",
  scout: "From scouting",
  alert: "From an alert",
  person: "Added by hand",
};

/** Kinds a grower does; the rest are the facility manager's. Drives the "Mine" filter by role. */
export const GROWER_KINDS: TaskKind[] = ["harvest", "crop work", "scouting", "irrigation", "quality"];

export const PERSON_KEYS = Object.keys(PEOPLE) as PersonKey[];

export function personName(key?: string): string {
  if (!key) return "Unassigned";
  return PEOPLE[key]?.name ?? key;
}

export function personFirst(key?: string): string {
  if (!key) return "Unassigned";
  return (PEOPLE[key]?.name ?? key).split(" ")[0];
}

/** Compartment (G1 to G3) that a row id or compartment id sits in, if any. */
export function compartmentOf(id: string): string | undefined {
  const m = /^(G[1-3])(?:-R\d{2})?$/.exec(id);
  return m ? m[1] : undefined;
}

const ROW_IDS = COMPARTMENTS.flatMap((c) => Array.from({ length: ROWS_PER_COMPARTMENT }, (_, i) => `${c.id}-R${String(i + 1).padStart(2, "0")}`));

export interface PlaceOption {
  id: string;
  label: string;
}

export interface PlaceGroup {
  label: string;
  options: PlaceOption[];
}

/** Every place a task can be pinned to, grouped for the picker. All ids are real ones from the simulation. */
export function placeGroups(sim: SimState): PlaceGroup[] {
  const assets = Object.values(sim.assets);
  const batches = Object.values(sim.batches).sort((a, b) => a.code.localeCompare(b.code));
  const areas = [
    ...ZONES.map((z) => ({ id: z.id, label: z.short })),
    ...COMPARTMENTS.map((c) => ({ id: c.id, label: c.name })),
  ];
  const tanks = TANKS.map((t) => ({ id: t.id, label: t.name }));
  const cold = COLD_ROOMS.map((r) => ({ id: r.id, label: r.name }));
  const towers = assets.filter((a) => a.kind === "TOWER" || /^[A-D]-\d{2}$/.test(a.id)).sort((a, b) => a.id.localeCompare(b.id));
  const towerIds = new Set(towers.map((a) => a.id));
  const equipment = assets
    .filter((a) => !towerIds.has(a.id) && !a.id.startsWith("CAM-") && !TANKS.some((t) => t.id === a.id) && !COLD_ROOMS.some((r) => r.id === a.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [
    { label: "Areas", options: areas },
    { label: "Compartment rows", options: ROW_IDS.map((id) => ({ id, label: id })) },
    { label: "Towers", options: towers.map((a) => ({ id: a.id, label: a.id })) },
    { label: "Tanks", options: tanks },
    { label: "Cold rooms", options: cold },
    { label: "Equipment", options: equipment.map((a) => ({ id: a.id, label: a.name })) },
    { label: "Batches", options: batches.map((b) => ({ id: b.code, label: `${b.code} · ${b.cropName}` })) },
  ];
}

/** Human name for a place id, or the id itself when it is unknown. */
export function placeName(sim: SimState, id?: string): string {
  if (!id) return "No place";
  if (id in ZONE_BY_ID) return ZONE_BY_ID[id as keyof typeof ZONE_BY_ID].short;
  const comp = COMPARTMENTS.find((c) => c.id === id);
  if (comp) return comp.name;
  if (ROW_IDS.includes(id)) return `Row ${id}`;
  if (sim.assets[id]) return sim.assets[id].name;
  const batch = sim.batches[id] ?? Object.values(sim.batches).find((b) => b.code === id);
  if (batch) return batch.code;
  return id;
}

/** Where a place name should take the viewer in the twin, or undefined when there is nowhere to go. */
export function placeTarget(sim: SimState, id?: string): { kind: "asset" | "zone" | "batch" | "camera"; id: string } | undefined {
  if (!id) return undefined;
  if (id in ZONE_BY_ID) return { kind: "zone", id };
  if (sim.assets[id]) return { kind: "asset", id };
  if (sim.batches[id] || Object.values(sim.batches).some((b) => b.code === id)) return { kind: "batch", id };
  const comp = compartmentOf(id);
  if (comp) return { kind: "camera", id: `CAM-${comp}` };
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Days and times on the demo clock                                    */
/* ------------------------------------------------------------------ */

const DAY = 24 * 60 * 60_000;

/** Local midnight of the day a time falls on. */
export function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Calendar days from today (0 today, 1 tomorrow, -1 yesterday). */
export function dayOffset(t: number, now: number): number {
  return Math.round((dayStart(t) - dayStart(now)) / DAY);
}

const hhmm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Time on the task row: "07:30" today, "Tomorrow 07:00", then "Fri 10:00". */
export function whenLabel(t: number, now: number): string {
  const off = dayOffset(t, now);
  if (off === 0) return hhmm(t);
  if (off === 1) return `Tomorrow ${hhmm(t)}`;
  return `${new Date(t).toLocaleDateString("en-GB", { weekday: "short" })} ${hhmm(t)}`;
}

/** Heading for a day: "Today", "Tomorrow", then "Friday 27 Dec". */
export function dayTitle(t: number, now: number): string {
  const off = dayOffset(t, now);
  if (off === 0) return "Today";
  if (off === 1) return "Tomorrow";
  return new Date(t).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}

/** Value for a datetime-local input, in local time. */
export function toLocalInput(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Reads a datetime-local value; undefined when it is empty or not a date. */
export function fromLocalInput(v: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, 0);
  return Number.isNaN(d.getTime()) ? undefined : d.getTime();
}

/** The next half hour after now, for a new task's default time. */
export function nextHalfHour(now: number): number {
  const d = new Date(now);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d.getTime();
}

/** A task is late when it is still to do and its time has passed. */
export const isLate = (t: Task, now: number) => t.status === "todo" && t.dueAt < now;

/** Sort order inside a group: late first, then doing, then to do, then by time. */
export function rank(t: Task, now: number): number {
  if (isLate(t, now)) return 0;
  if (t.status === "doing") return 1;
  return 2;
}

export const minutesLabel = (min: number) => (min >= 60 ? `${(min / 60).toFixed(1).replace(/\.0$/, "")} h` : `${min} min`);
