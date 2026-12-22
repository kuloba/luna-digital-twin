import { CLIMATE_SENSORS, type ClimateSensor } from "@/sim/climate-field";
import { COMPARTMENTS } from "@/sim/layout";
import { clockNow } from "@/lib/clock";

/*
 * Connected systems: what the twin reads, and when. The sensor list is the
 * real climate field (src/sim/climate-field.ts). Calibration dates, last-heard
 * times and the example connections are seed data, chosen so they agree with
 * the simulation and use real ids.
 */

const MIN = 60_000;

/** A sensor silent for longer than this is stale. */
export const STALE_AFTER_MS = 10 * MIN;
/** Two readings this far apart, against the average of their nearest neighbours, need a look (°C). */
export const NEIGHBOUR_LIMIT = 1;

/** Minutes since each sensor was last heard, for the ones that have gone quiet. */
const STALE_MIN: Record<string, number> = { "G2-S7": 134, "CR-2-S3": 47 };

/** Calibration days from today for the ones that are not on the usual cycle. Negative means overdue. */
const CAL_DAYS: Record<string, number> = { "V2-S6": -4, "G1-S9": -1 };

/** Stable 0–1 value from a string, so a sensor's seed data never changes between renders. */
export function seedHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** When a sensor was last heard, on the demo clock. */
export function lastHeardAt(id: string): number {
  const stale = STALE_MIN[id];
  if (stale != null) return clockNow() - stale * MIN;
  return clockNow() - (5 + seedHash(id + "heard") * 50) * 1000;
}

/** Days from today to the next calibration. Negative when it is overdue. */
export function calibrationDays(id: string): number {
  return CAL_DAYS[id] ?? 25 + Math.floor(seedHash(id + "cal") * 110);
}

/** Start of today on the demo clock, plus a number of days. */
export function dayFromToday(days: number, hour = 0, minute = 0): number {
  const d = new Date(clockNow());
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

/** Places in nav order. Each sensor belongs to one. */
export const PLACE_ORDER = ["G1", "G2", "G3", "V1", "V2", "PROP", "CR-1", "CR-2"] as const;
export const PLACE_LABEL: Record<string, string> = {
  G1: "Glasshouse G1",
  G2: "Glasshouse G2",
  G3: "Glasshouse G3",
  V1: "Vertical farm V1",
  V2: "Vertical farm V2",
  PROP: "Propagation",
  "CR-1": "Cold room 1",
  "CR-2": "Cold room 2",
};

export function placeOf(s: ClimateSensor): string {
  return s.region;
}

const MOUNT: Record<ClimateSensor["mount"], string> = { canopy: "Canopy", aisle: "Tower aisle", chamber: "Chamber", wall: "Wall" };
export const mountLabel = (s: ClimateSensor) => `${MOUNT[s.mount]}, ${s.y.toFixed(1)} m`;

/** The whole field, in place order then by id. */
export const SENSORS: ClimateSensor[] = [...CLIMATE_SENSORS].sort((a, b) => {
  const pa = PLACE_ORDER.indexOf(a.region as (typeof PLACE_ORDER)[number]);
  const pb = PLACE_ORDER.indexOf(b.region as (typeof PLACE_ORDER)[number]);
  return pa - pb || a.id.localeCompare(b.id, "en", { numeric: true });
});

export const SENSOR_TOTAL = SENSORS.length;

/* ------------------------------------------------------------------ */
/* Cameras                                                             */
/* ------------------------------------------------------------------ */

export interface CameraDef {
  id: string;
  compartment: string;
  name: string;
}

/** One LUNA scout bot per glasshouse compartment, on its rail. */
export const CAMERAS: CameraDef[] = COMPARTMENTS.map((c) => ({ id: `CAM-${c.id}`, compartment: c.id, name: `LUNA Scout Bot ${c.id}` }));

/* ------------------------------------------------------------------ */
/* Connections (example integrations)                                  */
/* ------------------------------------------------------------------ */

export interface Connection {
  id: string;
  name: string;
  /** What the system supplies to the twin, one line. */
  supplies: string;
  /** Minutes since its last sync, at the start of the demo. */
  lastSyncMin: number;
  /** What a test run reads, and how long it took. */
  testReads: string;
  testMs: number;
}

/** Example connections. None is wired to a live system in this demo. */
export const CONNECTIONS: Connection[] = [
  { id: "climate", name: "Climate computer", supplies: "Setpoints, and the feeds from the 76 climate sensors.", lastSyncMin: 0.5, testReads: "76 sensor feeds", testMs: 212 },
  { id: "irrigation", name: "Irrigation controller", supplies: "Tank levels, EC and pH, and dosing shots for DOS-V1 and DOS-V2.", lastSyncMin: 1, testReads: "14 tank and dosing values", testMs: 148 },
  { id: "erp", name: "ERP", supplies: "Orders, batches and purchase orders.", lastSyncMin: 38, testReads: "38 open orders", testMs: 264 },
  { id: "scales", name: "Scales", supplies: "Checkweigher weights from QA-01 and the reference checks.", lastSyncMin: 3, testReads: "6 weights", testMs: 96 },
  { id: "telematics", name: "Truck telematics", supplies: "Position and cargo temperature for reefers TRK-1 to TRK-3.", lastSyncMin: 6, testReads: "3 reefers", testMs: 183 },
];

/** A connection counts as late after this long without a sync. */
export const LATE_SYNC_MS = 30 * MIN;

/** Calibration task due date: the calibration day, or tomorrow morning when it is already overdue. */
export function calibrationDue(id: string): number {
  const days = calibrationDays(id);
  return days < 0 ? dayFromToday(1, 9, 0) : dayFromToday(Math.max(0, days), 9, 0);
}
