import { COLD_ROOMS, COMPARTMENTS, TOWER_ROWS, towerZ } from "./layout";
import { vpdOf } from "./metrics";
import type { Asset, SimState } from "./types";

/**
 * The climate field: many sensors per space instead of one number per room.
 *
 * Every grow space carries a grid of simulated sensors. In the glasshouse they
 * hang between the rows at canopy height, the way aspirated measuring boxes are
 * hung in real compartments; in the vertical farm they sit on the tower aisles
 * at a low and a high tier; germination chambers and cold rooms have a few
 * each. A sensor reads its space's value plus a local offset with a physical
 * reason (cold gable wall, warm south side, humid pocket where the Botrytis is,
 * cool supply air under the HVAC, warm air pooling under the top LEDs, the cold
 * room door) and a slow drift of its own.
 *
 * The twin then asks the field for a value anywhere (a plant, a tower tier, a
 * pixel on the floor) and gets an inverse-distance blend of the sensors around
 * it. That is what paints the plants, the same way the pest lens does.
 */

export type ClimateMetric = "vpd" | "temp" | "rh" | "co2" | "ppfd";

export interface ClimateSensor {
  id: string;
  /** Climate space the sensor reports into: G1–G3, V1/V2, GERM-0x, CR-x. */
  region: string;
  /** Asset whose reading the sensor offsets (the room, or a germination chamber). */
  source: string;
  x: number;
  y: number;
  z: number;
  /** How the sensor is mounted, for its label. */
  mount: "canopy" | "aisle" | "chamber" | "wall";
}

export interface ClimateRegion {
  id: string;
  bounds: [number, number, number, number];
  sensors: ClimateSensor[];
}

/** Height of the canopy sensors in the glasshouse: hung at the top third of a high-wire crop. */
export const CANOPY_SENSOR_Y = 2.75;

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};

function buildRegions(): ClimateRegion[] {
  const out: ClimateRegion[] = [];
  // Glasshouse: 3 across × 4 along, between rows 1|2, 4|5 and 7|8, hung at the canopy.
  for (const c of COMPARTMENTS) {
    const [x0, z0, x1, z1] = c.bounds;
    const sensors: ClimateSensor[] = [];
    [1.5, 4.5, 7.5].forEach((gap, i) =>
      [10.2, 15.6, 21, 26.4].forEach((z, j) =>
        sensors.push({ id: `${c.id}-S${i * 4 + j + 1}`, region: c.id, source: c.id, x: x0 + 1.8 + gap * 1.62, y: CANOPY_SENSOR_Y, z, mount: "canopy" }),
      ),
    );
    out.push({ id: c.id, bounds: [x0, z0, x1, z1], sensors });
  }
  // Vertical farm: on each tower row's aisle, at three points along it, low and high.
  for (const room of ["V1", "V2"] as const) {
    const rows = TOWER_ROWS.filter((r) => r.room === room);
    const sensors: ClimateSensor[] = [];
    let n = 0;
    for (const r of rows)
      for (const i of [0, 3.5, 7])
        for (const y of [0.9, 3.7]) sensors.push({ id: `${room}-S${++n}`, region: room, source: room, x: r.x + 1.15, y, z: towerZ(i), mount: "aisle" });
    out.push({ id: room, bounds: room === "V1" ? [-38, -30, -21, -4] : [-19, -30, -2, -4], sensors });
  }
  // Propagation: two probes in each germination chamber, each reporting its own chamber's air.
  const germ: ClimateSensor[] = [];
  ["GERM-01", "GERM-02", "GERM-03"].forEach((id, i) => {
    const z = -25 + i * 7.4;
    germ.push({ id: `${id}-S1`, region: "PROP", source: id, x: -47, y: 1.2, z: z - 1.2, mount: "chamber" });
    germ.push({ id: `${id}-S2`, region: "PROP", source: id, x: -44, y: 2.2, z: z + 1.2, mount: "chamber" });
  });
  out.push({ id: "PROP", bounds: [-58, -30, -40, -4], sensors: germ });
  // Cold rooms: four wall probes and one over the door.
  for (const r of COLD_ROOMS) {
    const [x0, z0, x1, z1] = r.bounds;
    const sensors: ClimateSensor[] = [
      [x0 + 2, z0 + 3],
      [x1 - 2, z0 + 3],
      [x0 + 2, z1 - 2],
      [x1 - 2, z1 - 2],
      [(x0 + x1) / 2, z0 + 0.8],
    ].map(([x, z], i) => ({ id: `${r.id}-S${i + 1}`, region: r.id, source: r.id, x, y: 2.4, z, mount: "wall" as const }));
    out.push({ id: r.id, bounds: r.bounds, sensors });
  }
  return out;
}

export const CLIMATE_REGIONS = buildRegions();
export const CLIMATE_REGION_BY_ID: Record<string, ClimateRegion> = Object.fromEntries(CLIMATE_REGIONS.map((r) => [r.id, r]));
export const CLIMATE_SENSORS = CLIMATE_REGIONS.flatMap((r) => r.sensors);
export const SENSOR_COUNT = CLIMATE_SENSORS.length;

/* ------------------------------------------------------------------ */
/* Local offsets                                                      */
/* ------------------------------------------------------------------ */

/** How far one sensor can sit from its room's average, per metric. */
const SPREAD: Record<Exclude<ClimateMetric, "vpd">, number> = { temp: 0.55, rh: 2.6, co2: 38, ppfd: 0.06 };

const near = (x: number, z: number, cx: number, cz: number, r: number) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));

/** The physical reason a spot runs warm, humid, bright or rich in CO₂. */
function physics(region: string, metric: Exclude<ClimateMetric, "vpd">, x: number, y: number, z: number): number {
  const c = COMPARTMENTS.find((k) => k.id === region);
  if (c) {
    const [x0, z0, x1, z1] = c.bounds;
    // The outer gables (G1 west, G3 east) lose heat through the glass.
    const gable = region === "G1" ? near(x, 0, x0, 0, 4.5) : region === "G3" ? near(x, 0, x1, 0, 4.5) : 0;
    // South (high z) takes the sun: warmer, drier, brighter. North end by the corridor sits in the building's shade.
    const south = (z - (z0 + z1) / 2) / (z1 - z0);
    // A humid pocket in G2 where Botrytis was flagged (row 7, plant 5).
    const pocket = region === "G2" ? near(x, z, -25.9, 12.7, 3.4) : 0;
    // A warm, dry patch in G3 under a screen that is stuck half open.
    const screen = region === "G3" ? near(x, z, -9, 24, 3.8) : 0;
    // CO₂ is dosed down the middle of each house through lay-flat tubes.
    const mid = near(x, 0, (x0 + x1) / 2, 0, 5);
    switch (metric) {
      case "temp": return -1.3 * gable + 0.9 * south - 0.2 * pocket + 1.1 * screen;
      case "rh": return 5.5 * gable - 3.2 * south + 9 * pocket - 4.5 * screen;
      case "co2": return 55 * mid - 40 * gable - 25 * screen;
      case "ppfd": return 0.12 * south - 0.06 * gable + 0.05 * screen;
    }
  }
  if (region === "V1" || region === "V2") {
    const hx = region === "V1" ? -36 : -17;
    const hvac = near(x, z, hx, -27, 6.5);
    // Warm air pools under the top tiers' LEDs.
    const top = Math.max(0, (y - 1.5) / 2.5);
    switch (metric) {
      case "temp": return -1.4 * hvac + 0.9 * top;
      case "rh": return 3.5 * hvac - 2.8 * top;
      case "co2": return -30 * hvac + 20 * top;
      case "ppfd": return 0;
    }
  }
  if (region === "CR-1" || region === "CR-2") {
    const r = COLD_ROOMS.find((k) => k.id === region)!;
    const door = near(x, z, (r.bounds[0] + r.bounds[2]) / 2, r.bounds[1], 5);
    switch (metric) {
      case "temp": return 1.6 * door;
      case "rh": return -4 * door;
      default: return 0;
    }
  }
  return 0;
}

function baseOf(a: Asset | undefined, metric: Exclude<ClimateMetric, "vpd">): number | null {
  const m = a?.metrics[metric];
  return m ? m.value : null;
}

/** One sensor's reading now: its room's value, the spot's physics, a bias of its own and a slow drift. */
function sensorRaw(s: SimState, sn: ClimateSensor, metric: Exclude<ClimateMetric, "vpd">): number | null {
  const base = baseOf(s.assets[sn.source], metric);
  if (base === null) return null;
  const h = hash(sn.id + metric);
  const drift = Math.sin(s.tick * (0.021 + h * 0.03) + h * 40) * 0.35 + (h - 0.5) * 0.5;
  const local = physics(sn.region, metric, sn.x, sn.y, sn.z);
  const v = metric === "ppfd" ? base * (1 + local + drift * SPREAD.ppfd) : base + local + drift * SPREAD[metric];
  if (metric === "rh") return Math.max(20, Math.min(99, v));
  return Math.max(0, v);
}

/* ------------------------------------------------------------------ */
/* Readings + interpolation                                           */
/* ------------------------------------------------------------------ */

export interface SensorReading {
  sensor: ClimateSensor;
  value: number;
}

// One set of readings per sim state, region and metric: the field is asked for hundreds of plants per paint.
const cache = new WeakMap<object, Map<string, SensorReading[] | null>>();

export function sensorReadings(s: SimState, region: string, metric: ClimateMetric): SensorReading[] | null {
  let per = cache.get(s.assets);
  if (!per) cache.set(s.assets, (per = new Map()));
  const key = `${region}:${metric}:${s.tick}`;
  if (per.has(key)) return per.get(key)!;
  const r = CLIMATE_REGION_BY_ID[region];
  let out: SensorReading[] | null = null;
  if (r) {
    if (metric === "vpd") {
      const t = sensorReadings(s, region, "temp");
      const h = sensorReadings(s, region, "rh");
      out = t && h ? t.map((x, i) => ({ sensor: x.sensor, value: vpdOf(x.value, h[i].value) })) : null;
    } else {
      const list: SensorReading[] = [];
      for (const sn of r.sensors) {
        const v = sensorRaw(s, sn, metric);
        if (v !== null) list.push({ sensor: sn, value: v });
      }
      out = list.length ? list : null;
    }
  }
  per.set(key, out);
  return out;
}

/** Vertical distance counts double: air layers more than it spreads. */
function idw(list: SensorReading[], x: number, y: number, z: number) {
  let num = 0;
  let den = 0;
  for (const { sensor: s, value } of list) {
    const d2 = (s.x - x) ** 2 + ((s.y - y) * 2) ** 2 + (s.z - z) ** 2;
    if (d2 < 0.04) return value;
    const w = 1 / (d2 * Math.sqrt(d2)); // power 3: each sensor owns its neighbourhood, the field stays readable
    num += w * value;
    den += w;
  }
  return num / den;
}

/**
 * The field at a point in a climate space. VPD is worked out from the blended
 * temperature and humidity at the point, so it stays physically consistent.
 */
export function climateAt(s: SimState, region: string, metric: ClimateMetric, x: number, y: number, z: number): number | null {
  if (metric === "vpd") {
    const t = climateAt(s, region, "temp", x, y, z);
    const h = climateAt(s, region, "rh", x, y, z);
    return t === null || h === null ? null : vpdOf(t, h);
  }
  const list = sensorReadings(s, region, metric);
  return list ? idw(list, x, y, z) : null;
}

/** Spread across a space's sensors: lowest, highest and the sensors that read them. */
export function regionSpread(s: SimState, region: string, metric: ClimateMetric) {
  const list = sensorReadings(s, region, metric);
  if (!list) return null;
  let lo = list[0];
  let hi = list[0];
  for (const r of list) {
    if (r.value < lo.value) lo = r;
    if (r.value > hi.value) hi = r;
  }
  return { lo, hi, n: list.length };
}

/* ------------------------------------------------------------------ */
/* Colour ramp (shared by the plants, the floor and the dock)          */
/* ------------------------------------------------------------------ */

/** Saturated and dark enough to read at a glance on a lit canopy: deep blue (low) → green (on target) → deep red (high). */
export const HEAT_STOPS = ["#1d3fb8", "#0b7fa8", "#138a3c", "#8fa30c", "#d08700", "#d9480f", "#b3141b"];
export const HEAT_RAMP_CSS = `linear-gradient(90deg,${HEAT_STOPS.join(",")})`;
const STOPS_RGB = HEAT_STOPS.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);

/** sRGB 0–255 on the heat ramp for t in 0–1. */
export function rampRGB(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(0.999, t)) * (STOPS_RGB.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = STOPS_RGB[i];
  const b = STOPS_RGB[i + 1];
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f)];
}

/**
 * Value ranges per metric. Wide enough to hold every space on the site, but a
 * room-level map uses the space's own band (see `heatRange`) so a 1 °C spread
 * across a glasshouse still shows.
 */
export const HEAT_INFO: Record<ClimateMetric, { label: string; unit: string; range: [number, number] }> = {
  vpd: { label: "VPD", unit: "kPa", range: [0.4, 1.6] },
  temp: { label: "Air temp", unit: "°C", range: [0, 26] },
  rh: { label: "Humidity", unit: "%", range: [45, 98] },
  co2: { label: "CO₂", unit: "ppm", range: [400, 1300] },
  ppfd: { label: "PPFD", unit: "µmol/m²/s", range: [0, 500] },
};

/**
 * The band a space is painted against: [low limit, target, high limit] of the
 * room's own metric, widened a little. Green = on target, blue = at the low
 * limit, red = at the high limit. A site-wide scale would paint a whole
 * glasshouse one colour; this shows a 1 °C spread across it.
 */
export type HeatBand = [number, number, number];

export function metricBand(m: { setpoint: number; low: number; high: number }, metric: ClimateMetric): HeatBand {
  if (metric === "ppfd") return [m.setpoint * 0.85, m.setpoint, m.setpoint * 1.15];
  // Full blue / red well before the alarm limits (60 % of the way there), so drift shows while there's still time to act.
  const mid = Math.min(m.high, Math.max(m.low, m.setpoint));
  return [mid - (mid - m.low) * 0.6, mid, mid + (m.high - mid) * 0.6];
}

/** Fallback bands for spaces whose asset doesn't carry the metric (VPD in a germination chamber). */
const FALLBACK: Record<ClimateMetric, HeatBand> = { vpd: [0.1, 0.35, 0.7], temp: [0, 13, 26], rh: [45, 72, 98], co2: [400, 850, 1300], ppfd: [0, 250, 500] };

export function heatRange(s: SimState, region: string, metric: ClimateMetric): HeatBand {
  const r = CLIMATE_REGION_BY_ID[region];
  const a = r ? s.assets[r.sensors[0]?.source] : undefined;
  const m = a?.metrics[metric];
  if (m) return metricBand(m, metric);
  // No VPD on the asset (germination chambers, cold rooms): take it from its temperature target and humidity band.
  const t = a?.metrics.temp;
  const h = a?.metrics.rh;
  if (metric === "vpd" && t && h) {
    const mid = vpdOf(t.setpoint, h.setpoint);
    return [mid - (mid - vpdOf(t.setpoint, h.high)) * 0.6, mid, mid + (vpdOf(t.setpoint, h.low) - mid) * 0.6];
  }
  return FALLBACK[metric];
}

/** 0–1 position on the ramp: the band's target sits at the middle (green). */
export function bandT(v: number, [lo, mid, hi]: HeatBand): number {
  return v <= mid ? 0.5 * Math.max(0, (v - lo) / Math.max(1e-9, mid - lo)) : 0.5 + 0.5 * Math.min(1, (v - mid) / Math.max(1e-9, hi - mid));
}

/** Which climate space a tower or plant belongs to. */
export function regionOfPoint(x: number, z: number): string | undefined {
  return CLIMATE_REGIONS.find(({ bounds: [x0, z0, x1, z1] }) => x >= x0 && x <= x1 && z >= z0 && z <= z1)?.id;
}
