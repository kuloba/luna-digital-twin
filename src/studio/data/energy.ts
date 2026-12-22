import { COLD_ROOMS, TANKS, TOWER_SIZE, TOWER_TIERS } from "@/sim/layout";
import type { Asset, MetricKey, SimState } from "@/sim/types";

/*
 * Energy model for the Energy page. Every live figure comes from the sim
 * (kpis.energyKwh, metered power, flows, the heat buffer's detail strings).
 * The few constants below are assumptions, named here so they can be changed in one place.
 */

/* ------------------------------------------------------------------ */
/* Assumptions (each is stated in one line on the page)                */
/* ------------------------------------------------------------------ */

/** LED fixture efficacy, µmol per joule (assumed, a current red and blue fixture). */
export const LED_EFFICACY = 2.7;
/** Canopy area one tower presents to the lights: footprint × tiers (from layout.ts). */
export const CANOPY_PER_TOWER_M2 = TOWER_SIZE[0] * TOWER_SIZE[2] * TOWER_TIERS;
/** Glasshouse supplementary lighting: three compartments, each 4,940 m² of crop (scale note in cv.ts). */
export const GLASS_COMPARTMENTS = 3;
export const GLASS_AREA_M2 = 4_940;
/** December light level at the crop, µmol/m²/s (assumed). With 18 h of light this gives a daily light sum of 15.0 mol/m², the recipe's target. */
export const GLASS_PPFD = 232;
/** Lit window in December, 00:00 to 18:00: 18 h, leaving tomatoes 6 h of dark (assumed: a dark December day, lamps carry the light sum). */
export const GLASS_WINDOW: [number, number] = [0, 18];
/** Glasshouse lights when on, kW: area × light level ÷ fixture efficacy. */
export const GLASS_KW = (GLASS_COMPARTMENTS * GLASS_AREA_M2 * GLASS_PPFD) / LED_EFFICACY / 1000;
/** Refrigeration load per m² of cold room floor (assumed). */
export const COLD_KW_PER_M2 = 0.03;
/** Circulation fans per glasshouse compartment (assumed). */
export const GLASSHOUSE_FAN_KW = 3.5;
/** Mix pump: head and wire-to-water efficiency (assumed). */
export const MIX_PUMP = { headM: 35, eff: 0.5 };
/** Dosing pumps: head and efficiency (assumed). */
export const DOSING_PUMP = { headM: 6, eff: 0.4 };
/** Drain UV and recirculation pump (assumed). */
export const DRAIN_KW = 1.2;
/** Average draw per tray mover, charging included (assumed). */
export const AMR_KW = 0.4;
/** Share of a line machine's draw while idle (assumed). */
export const IDLE_SHARE = 0.15;
/** Typical full day electric use, kWh (assumed): the day's loads from this model, shaped by hour, add up to it. */
export const TYPICAL_DAY_KWH = 28_000;
/** Heat drawn by the glasshouse and grow rooms in the daytime, MWth (assumed). */
export const DAY_HEAT_DEMAND_MWTH = 0.4;
/** Usable top of the heat buffer, % of full (the sim caps the level at 96). */
export const BUFFER_MAX_PCT = 96;
/** Line machines and their draw when running, kW (assumed seed values for real asset ids). */
export const LINE_KW: Record<string, number> = {
  "HRV-01": 12,
  "HRV-02": 12,
  "CUT-01": 2.2,
  "QA-01": 2.5,
  "QA-02": 6,
  "QA-03": 1.5,
  "WASH-01": 9,
  "SEAL-01": 4.5,
  "SEED-01": 6,
  "GERM-01": 2.4,
  "GERM-02": 2.4,
  "GERM-03": 2.4,
};
/** The glasshouse compartments that have fans. */
const FAN_ROOMS = ["G1", "G2", "G3"];

/* ------------------------------------------------------------------ */
/* Tariff: an example, editable on the page, not a real rate           */
/* ------------------------------------------------------------------ */

export interface Tariff {
  peak: number;
  mid: number;
  off: number;
}
export type Band = keyof Tariff;

export const EXAMPLE_TARIFF: Tariff = { peak: 0.32, mid: 0.17, off: 0.09 };
export const BAND_HOURS: Record<Band, string> = { peak: "16:00 to 20:00", mid: "07:00 to 16:00 and 20:00 to 23:00", off: "23:00 to 07:00" };
export const BAND_LABEL: Record<Band, string> = { peak: "Peak", mid: "Mid", off: "Off-peak" };

export const bandOf = (h: number): Band => (h >= 16 && h < 20 ? "peak" : (h >= 7 && h < 16) || (h >= 20 && h < 23) ? "mid" : "off");
export const priceAt = (t: Tariff, h: number) => t[bandOf(h)];

/* ------------------------------------------------------------------ */
/* Uses                                                                */
/* ------------------------------------------------------------------ */

export const USES = ["glass", "lights", "cooling", "cold", "pumps", "line"] as const;
export type Use = (typeof USES)[number];
export const USE_LABEL: Record<Use, string> = {
  glass: "Glasshouse lights",
  lights: "LEDs in V1 and V2",
  cooling: "Cooling and dehumidification",
  cold: "Cold rooms",
  pumps: "Pumps and dosing",
  line: "Line: seeding to pack",
};
export type UseKw = Record<Use, number>;

const val = (a: Asset | undefined, k: MetricKey): number => a?.metrics[k]?.value ?? 0;
const hm = (s: string | number | boolean | undefined, fallback: number) => {
  const m = typeof s === "string" ? /^(\d{1,2}):(\d{2})/.exec(s) : null;
  return m ? Number(m[1]) + Number(m[2]) / 60 : fallback;
};
const mwh = (s: string | number | boolean | undefined) => {
  const m = typeof s === "string" ? /([\d.]+)\s*MWh/.exec(s) : null;
  return m ? Number(m[1]) : 0;
};

/** Hour h is inside a window [on, off); a window that crosses midnight wraps, e.g. [20, 16]. */
export const inWindow = (h: number, [on, off]: [number, number]) => (on < off ? h >= on && h < off : h >= on || h < off);

/** Lit window of the grow rooms, from the sim's own detail (lightsOn / lightsOff). */
export function litWindow(sim: SimState): [number, number] {
  const room = sim.assets.V1;
  return [Math.floor(hm(room?.detail?.lightsOn, 5)), Math.floor(hm(room?.detail?.lightsOff, 21))];
}

/** Light draw of one grow room now: live PPFD on each tower that holds a batch, over its canopy, through the fixture efficacy. */
export function ledKw(sim: SimState, zone: "V1" | "V2"): number {
  return Object.values(sim.assets)
    .filter((a) => a.kind === "TOWER" && a.zoneId === zone && a.batchId)
    .reduce((kw, a) => kw + (val(a, "ppfd") * CANOPY_PER_TOWER_M2) / LED_EFFICACY / 1000, 0);
}

/** Loads running now, kW. */
export function loadsNow(sim: SimState): UseKw {
  const glass = GLASS_KW;
  const lights = ledKw(sim, "V1") + ledKw(sim, "V2");
  const cooling = val(sim.assets["HVAC-V1"], "power") + val(sim.assets["HVAC-V2"], "power") + FAN_ROOMS.length * GLASSHOUSE_FAN_KW;
  const cold = COLD_ROOMS.reduce((kw, r) => kw + (r.bounds[2] - r.bounds[0]) * (r.bounds[3] - r.bounds[1]) * COLD_KW_PER_M2, 0);
  // Hydraulic power: P = ρ g Q H / η, with Q in m³/s, H in m (ρ g = 9.81 kN/m³ for water).
  const hydraulic = (lpm: number, headM: number, eff: number) => (9.81 * (lpm / 60_000) * headM) / eff;
  const pumps = hydraulic(val(sim.assets["MIX-01"], "flow"), MIX_PUMP.headM, MIX_PUMP.eff) + hydraulic(val(sim.assets["DOS-V1"], "flow"), DOSING_PUMP.headM, DOSING_PUMP.eff) + hydraulic(val(sim.assets["DOS-V2"], "flow"), DOSING_PUMP.headM, DOSING_PUMP.eff) + DRAIN_KW;
  const machines = Object.entries(LINE_KW).reduce((kw, [id, run]) => {
    const a = sim.assets[id];
    if (!a || a.status === "OFFLINE") return kw;
    return kw + (a.status === "IDLE" ? run * IDLE_SHARE : run);
  }, 0);
  const line = machines + Object.keys(sim.amrs).length * AMR_KW + val(sim.assets["EDGE-01"], "power") / 1000;
  return { glass, lights, cooling, cold, pumps, line };
}

/** Load of each use in one hour of the day, scaled from the loads now: glasshouse lights in their window, grow-room lights in the lit window, fans and pumps lower at night, line in the shift. */
export function hourKw(l: UseKw, h: number, lit: [number, number]): UseKw {
  const on = inWindow(h, lit);
  const shift = h >= 6 && h < 20;
  return {
    glass: inWindow(h, GLASS_WINDOW) ? l.glass : 0,
    lights: on ? l.lights : 0,
    cooling: l.cooling * (on ? 1 : 0.7),
    cold: l.cold,
    pumps: l.pumps * (on ? 1 : 0.5),
    line: l.line * (shift ? 1 : 0.25),
  };
}
export const sumKw = (k: UseKw) => USES.reduce((s, u) => s + k[u], 0);

/** Largest-remainder rounding, so the rounded parts add up exactly to the rounded total. */
export function roundTo(total: number, parts: number[]): number[] {
  const target = Math.round(total);
  const raw = parts.map((p) => (total > 0 ? (p / parts.reduce((a, b) => a + b, 0)) * target : 0));
  const out = raw.map(Math.floor);
  let left = target - out.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => ({ i, f: r - Math.floor(r) }))
    .sort((a, b) => b.f - a.f)
    .slice(0, left)
    .forEach(({ i }) => out[i]++);
  return out;
}

/* ------------------------------------------------------------------ */
/* Today, and a typical day                                            */
/* ------------------------------------------------------------------ */

export interface HourRow {
  h: number;
  /** kWh in this hour; partial for the hour we are in. */
  today: number | null;
  typical: number;
  /** Cost of the hour on the tariff, for today (null for hours not yet reached). */
  todayCost: number | null;
}

export interface DayModel {
  /** Hour index this clock is in, and how much of it has passed. */
  hourNow: number;
  frac: number;
  /** Kilowatts per hour, per use, for a typical day shape. */
  hours: UseKw[];
  /** kWh so far today, by use, summing to the rounded total. */
  todayByUse: number[];
  todayTotal: number;
  /** Shares of the day so far, 0 to 1, by use. */
  shareByUse: number[];
  /** Typical full-day kWh by use. */
  typicalByUse: number[];
  rows: HourRow[];
  /** Cumulative kWh at the start of each hour 0 to 24, for the chart. */
  todayCum: (number | null)[];
  typicalCum: number[];
  /** Today over a typical day, at this hour, as a percentage (can be negative). */
  vsTypicalPct: number;
  typicalAtNow: number;
  costSoFar: number;
  costTypicalDay: number;
  peakWindowCostTypical: number;
  costliestHour: number;
}

export function dayModel(sim: SimState, tariff: Tariff, now: number): DayModel {
  const d = new Date(now);
  const nowH = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  const hourNow = Math.floor(nowH);
  const frac = nowH - hourNow;
  const lit = litWindow(sim);
  const l = loadsNow(sim);
  const hours = Array.from({ length: 24 }, (_, h) => hourKw(l, h, lit));
  const T = hours.map(sumKw);
  const dayT = T.reduce((a, b) => a + b, 0);
  const elapsed = (h: number) => (h < hourNow ? 1 : h === hourNow ? frac : 0);

  const energy = sim.kpis.energyKwh;
  const weightSoFar = hours.reduce((s, k, h) => s + sumKw(k) * elapsed(h), 0) || 1;
  const usesSoFar = USES.map((u) => hours.reduce((s, k, h) => s + k[u] * elapsed(h), 0));
  const todayByUse = roundTo(energy, usesSoFar);
  const todayTotal = todayByUse.reduce((a, b) => a + b, 0);
  const shareByUse = usesSoFar.map((x) => x / weightSoFar);

  const typicalHour = T.map((t) => (TYPICAL_DAY_KWH * t) / dayT);
  const typicalByUse = USES.map((u) => hours.reduce((s, k) => s + k[u], 0)).map((x) => (TYPICAL_DAY_KWH * x) / dayT);
  const todayHour = T.map((t, h) => (energy * t * elapsed(h)) / weightSoFar);

  const rows: HourRow[] = Array.from({ length: 24 }, (_, h) => {
    const reached = elapsed(h) > 0;
    return {
      h,
      today: reached ? todayHour[h] : null,
      typical: typicalHour[h],
      todayCost: reached ? todayHour[h] * priceAt(tariff, h) : null,
    };
  });

  const todayCum: (number | null)[] = Array.from({ length: 25 }, (_, i) => (i <= hourNow ? todayHour.slice(0, i).reduce((a, b) => a + b, 0) : null));
  // Show the live total at this hour, not the start of it.
  todayCum[hourNow] = energy;
  const typicalCum: number[] = [0];
  typicalHour.forEach((x) => typicalCum.push(typicalCum[typicalCum.length - 1] + x));
  const typicalAtNow = typicalHour.slice(0, hourNow).reduce((a, b) => a + b, 0) + (typicalHour[hourNow] ?? 0) * frac;

  const costSoFar = rows.reduce((s, r) => s + (r.todayCost ?? 0), 0);
  const costTypicalDay = typicalHour.reduce((s, x, h) => s + x * priceAt(tariff, h), 0);
  const peakWindowCostTypical = typicalHour.reduce((s, x, h) => (bandOf(h) === "peak" ? s + x * priceAt(tariff, h) : s), 0);
  let costliestHour = 0;
  typicalHour.forEach((x, h) => {
    if (x * priceAt(tariff, h) > typicalHour[costliestHour] * priceAt(tariff, costliestHour)) costliestHour = h;
  });

  return {
    hourNow,
    frac,
    hours,
    todayByUse,
    todayTotal,
    shareByUse,
    typicalByUse,
    rows,
    todayCum,
    typicalCum,
    vsTypicalPct: typicalAtNow > 0 ? (energy / typicalAtNow - 1) * 100 : 0,
    typicalAtNow,
    costSoFar,
    costTypicalDay,
    peakWindowCostTypical,
    costliestHour,
  };
}

/* ------------------------------------------------------------------ */
/* Glasshouse light shift suggestion                                   */
/* ------------------------------------------------------------------ */

export interface GlassShift {
  /** Today's window and the cheapest window with the same number of lit hours. */
  from: [number, number];
  to: [number, number];
  label: string;
  /** Dollars a day saved on the tariff (glasshouse lights only). */
  saving: number;
  /** kWh a day that leaves the peak window. */
  peakKwhMoved: number;
  /** Lit hours a day, unchanged by the shift. */
  litHours: number;
}

const fmtHour = (x: number) => `${String(x).padStart(2, "0")}:00`;

/**
 * Moves the glasshouse lit window, keeping its hours, to the cheapest placement on the tariff.
 * Starts are tried every hour of the day; the first cheapest wins.
 */
export function glassShift(tariff: Tariff): GlassShift {
  const [on, off] = GLASS_WINDOW;
  const litHours = (off - on + 24) % 24;
  const costOf = (w: [number, number]) => {
    let c = 0;
    for (let h = 0; h < 24; h++) if (inWindow(h, w)) c += GLASS_KW * priceAt(tariff, h);
    return c;
  };
  const peakOf = (w: [number, number]) => {
    let kwh = 0;
    for (let h = 0; h < 24; h++) if (inWindow(h, w) && bandOf(h) === "peak") kwh += GLASS_KW;
    return kwh;
  };
  let best: [number, number] = [on, off];
  for (let start = 0; start < 24; start++) {
    const w: [number, number] = [start, (start + litHours) % 24];
    if (costOf(w) < costOf(best)) best = w;
  }
  return {
    from: [on, off],
    to: best,
    label: `${fmtHour(best[0])} to ${fmtHour(best[1])}`,
    saving: costOf([on, off]) - costOf(best),
    peakKwhMoved: peakOf([on, off]) - peakOf(best),
    litHours,
  };
}

/* ------------------------------------------------------------------ */
/* Heat buffer, next 24 h                                              */
/* ------------------------------------------------------------------ */

export interface HeatSeries {
  labels: string[];
  mwh: number[];
  /** Stored heat now, MWh, and the usable top. */
  nowMwh: number;
  capMwh: number;
  /** MWh at 100 % full. */
  fullMwh: number;
  /** Clock time the buffer first reaches the top, or null. */
  fullAt: string | null;
  low: { mwh: number; at: string };
  chpMw: number;
  nightDrawMwh: number;
  nightHours: number;
  chpFrom: number;
  chpTo: number;
}

const clockLabel = (hFrac: number) => {
  const mins = Math.round((((hFrac % 24) + 24) % 24) * 60) % (24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
};

export function heatSeries(sim: SimState, now: number, lit: [number, number]): HeatSeries {
  const buf = sim.assets["BUF-01"];
  const seedLevel = TANKS.find((t) => t.id === "BUF-01")?.level ?? 88;
  const storedAtSeed = mwh(buf?.detail?.storedEnergy) || 41;
  const nightDrawMwh = mwh(buf?.detail?.nightDraw) || 26;
  const level = buf?.metrics.level?.value ?? seedLevel;
  const nowMwh = (storedAtSeed * level) / seedLevel;
  const capMwh = (storedAtSeed * BUFFER_MAX_PCT) / seedLevel;
  const chpMw = val(buf, "power");
  const chpFrom = lit[0];
  const chpTo = lit[1];
  const nightHours = 24 - (chpTo - chpFrom);
  const nightDemand = nightDrawMwh / nightHours;

  const d = new Date(now);
  const nowH = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  const dt = 1 / 12; // five-minute steps
  let s = Math.min(capMwh, nowMwh);
  const labels: string[] = [];
  const mwhOut: number[] = [];
  let fullAt: string | null = null;
  let low = { mwh: s, at: clockLabel(nowH) };
  for (let k = 0; k <= 24 * 12; k++) {
    const t = nowH + k * dt;
    const hod = ((t % 24) + 24) % 24;
    if (k % 12 === 0) {
      labels.push(clockLabel(t));
      mwhOut.push(s);
    }
    if (k === 24 * 12) break;
    const charging = hod >= chpFrom && hod < chpTo;
    const net = charging ? chpMw - DAY_HEAT_DEMAND_MWTH : -nightDemand;
    const next = s + net * dt;
    if (next >= capMwh) {
      if (fullAt == null && s < capMwh) fullAt = clockLabel(t + dt * ((capMwh - s) / (next - s)));
      s = capMwh;
    } else {
      s = Math.max(0, next);
    }
    if (s < low.mwh) low = { mwh: s, at: clockLabel(t + dt) };
  }
  return { labels, mwh: mwhOut, nowMwh, capMwh, fullMwh: (storedAtSeed / seedLevel) * 100, fullAt, low, chpMw, nightDrawMwh, nightHours, chpFrom, chpTo };
}

/* ------------------------------------------------------------------ */
/* Helpers for labels                                                  */
/* ------------------------------------------------------------------ */

export const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
