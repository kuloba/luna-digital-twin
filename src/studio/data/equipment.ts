import type { Asset, AssetKind } from "@/sim/types";
import type { PersonKey } from "@/studio/ops";
import { SOP_BY_ID, at } from "./seed-ops";

/*
 * Equipment seed (src/studio/pages/Equipment.tsx).
 * The sim has no service schedule, parts stock or service history, so those are small deterministic
 * values keyed by real asset ids and kinds. Readings, status, alerts and open work orders never come
 * from here: they come from the sim and the ops store.
 */

export const DAY = 86_400_000;

export type EquipGroupId = "climate" | "fertigation" | "propagation" | "harvest" | "quality" | "packing" | "cold" | "robots" | "vision";

export interface EquipGroup {
  id: EquipGroupId;
  label: string;
  kinds: AssetKind[];
}

/** The equipment list: mechanical and electronic kit on site. Rooms, towers, rows, compartments and trucks are not here. */
export const EQUIP_GROUPS: EquipGroup[] = [
  { id: "climate", label: "Climate", kinds: ["HVAC"] },
  { id: "fertigation", label: "Fertigation and tanks", kinds: ["DOSING", "TANK"] },
  { id: "propagation", label: "Propagation", kinds: ["SEEDER", "GERMINATION"] },
  { id: "harvest", label: "Harvest line", kinds: ["HARVESTER", "CONVEYOR"] },
  { id: "quality", label: "Quality", kinds: ["QA"] },
  { id: "packing", label: "Packing", kinds: ["WASHER", "SEALER"] },
  { id: "cold", label: "Cold chain", kinds: ["COLD_ROOM", "DOCK"] },
  { id: "robots", label: "Robots", kinds: ["AMR"] },
  { id: "vision", label: "Cameras and edge", kinds: ["CAMERA", "EDGE"] },
];

const KIND_GROUP = new Map<AssetKind, EquipGroup>(EQUIP_GROUPS.flatMap((g) => g.kinds.map((k) => [k, g] as const)));

export const equipGroup = (a: Asset): EquipGroup | undefined => KIND_GROUP.get(a.kind);
export const isEquipment = (a: Asset): boolean => KIND_GROUP.has(a.kind);

/** Routine service per kind: how often, who usually does it, what it covers, parts kept on the shelf, and the linked procedure. */
interface KindPlan {
  everyDays: number;
  by: PersonKey;
  note: string;
  parts: [string, number][];
  procedureId?: string;
}

const PLAN: Partial<Record<AssetKind, KindPlan>> = {
  HVAC: { everyDays: 90, by: "dev", note: "Filters, coils and drain checked.", parts: [["MERV-13 filter", 2], ["Condensate pump", 1]] },
  DOSING: { everyDays: 7, by: "priya", note: "Pumps calibrated against the reference, tubing checked.", parts: [["Peristaltic pump tube", 4], ["pH probe", 1]] },
  SEEDER: { everyDays: 14, by: "dev", note: "Vacuum and hopper cleaned, singulation checked.", parts: [["Seed hopper belt", 1], ["Vacuum nozzle", 6]] },
  GERMINATION: { everyDays: 30, by: "dev", note: "Humidifier and sensors cleaned and calibrated.", parts: [["Humidifier pad", 3], ["Fan belt", 1]] },
  HARVESTER: { everyDays: 14, by: "dev", note: "Blades inspected, vision cleaned.", parts: [["Cutting blade", 12], ["Vision lens cover", 2]], procedureId: "sop-harvest-pre" },
  CONVEYOR: { everyDays: 30, by: "dev", note: "Belt tension and rollers checked.", parts: [["Belt tension roller", 2]], procedureId: "sop-harvest-pre" },
  QA: { everyDays: 14, by: "dev", note: "Checked against reference weights and lenses.", parts: [["Load cell", 1], ["Lens cleaning kit", 3]] },
  WASHER: { everyDays: 14, by: "dev", note: "Flume and spray nozzles descaled.", parts: [["PAA cartridge", 2], ["Flume spray nozzle", 8]] },
  SEALER: { everyDays: 30, by: "dev", note: "Heater and seal bars checked.", parts: [["Heater element", 1], ["Label roll", 14]] },
  COLD_ROOM: { everyDays: 60, by: "dev", note: "Door seal and evaporator checked.", parts: [["Door seal", 1], ["Evaporator fan", 1]] },
  DOCK: { everyDays: 90, by: "dev", note: "Leveller and seals checked.", parts: [["Leveller lip seal", 1]], procedureId: "sop-truck-load" },
  TANK: { everyDays: 180, by: "priya", note: "Level sensor and lines checked.", parts: [["Level sensor", 1]] },
  AMR: { everyDays: 60, by: "dev", note: "Wheels, brakes and charging contacts checked.", parts: [["Battery pack 24 V", 1], ["Caster wheel", 4]] },
  CAMERA: { everyDays: 45, by: "luis", note: "Lenses and ring lights cleaned, rail checked.", parts: [["Ring light lamp", 2], ["Lens cloth set", 3]], procedureId: "sop-scout" },
  EDGE: { everyDays: 90, by: "dev", note: "Fans and filters cleaned.", parts: [["Cooling fan", 1]] },
};

/** Days since the last routine service, where the default would not match what the sim says. */
const LAST_DAYS_AGO: Record<string, number> = {
  // The sim says pump 2 on DOS-V1 was last calibrated 9 days ago, against a 7-day SOP.
  "DOS-V1": 9,
  // DOS-V2 pump 2 was calibrated two days ago (work order wo-06).
  "DOS-V2": 2,
};

export interface HistoryEntry {
  at: number;
  title: string;
  by: PersonKey;
  note?: string;
}

export interface ServiceSeed {
  everyDays: number;
  by: PersonKey;
  /** Next routine service, not counting open work orders. */
  dueAt: number;
  parts: { name: string; onShelf: number }[];
  procedureId?: string;
  /** Routine services only; closed work orders are added on the page. */
  history: HistoryEntry[];
}

const hash = (s: string) => [...s].reduce((n, c) => n + c.charCodeAt(0), 0);

/** The routine service plan for a piece of equipment, or undefined for kinds not on the list. */
export function serviceSeed(a: Asset): ServiceSeed | undefined {
  const plan = PLAN[a.kind];
  if (!plan) return undefined;
  // Default: somewhere in the first part of the interval, so the next service is always in the future.
  const ago = LAST_DAYS_AGO[a.id] ?? 1 + (hash(a.id) % Math.max(1, plan.everyDays - 4));
  const lastAt = at(-ago, "09:00");
  return {
    everyDays: plan.everyDays,
    by: plan.by,
    dueAt: at(plan.everyDays - ago, "09:00"),
    parts: plan.parts.map(([name, onShelf]) => ({ name, onShelf })),
    procedureId: plan.procedureId,
    history: [
      { at: lastAt, title: "Routine service", by: plan.by, note: plan.note },
      { at: at(-ago - plan.everyDays, "09:00"), title: "Routine service", by: plan.by, note: plan.note },
    ],
  };
}

/** Title of the linked procedure, from the procedures seed. */
export const procedureTitle = (id: string): string | undefined => SOP_BY_ID[id]?.title;
