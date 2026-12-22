import { compartmentForecast } from "./cv";
import { CHARGE_PADS, STATIONS } from "./layout";
import { vpdOf } from "./metrics";
import type { Alert, AmrRuntime, Asset, Batch, FeedEvent, Kpis, Metric, MetricKey, SimState } from "./types";

/**
 * The time bar's engine. Given the live twin and a point on the time bar,
 * `travel` returns the whole facility as it was (history) or is expected to
 * be (forecast) at that moment: climate with its day/night cycle, tank
 * levels, alerts that were open or are projected, where the robots were,
 * each batch's stage, the KPIs for that day and the feed.
 *
 * Everything is a deterministic function of (live state, moment), so
 * scrubbing back and forth always shows the same day. In production the
 * history half is a query against the telemetry store and the forecast half
 * comes from the planning model; the shape of the result is the same.
 */

const DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Stable 0–1 hash of a string. */
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100_000) / 100_000;
}
const wobble = (key: string, amp: number) => (hash(key) * 2 - 1) * amp;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Calendar day offset of `at` from today (0 = today, -1 = yesterday). */
function dayOffset(at: number, now: number) {
  const a = new Date(at);
  const n = new Date(now);
  a.setHours(0, 0, 0, 0);
  n.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - n.getTime()) / DAY);
}
const hourOf = (at: number) => {
  const d = new Date(at);
  return d.getHours() + d.getMinutes() / 60;
};
/** Timestamp for hour `h` on the calendar day `day` days from today. */
function atHour(now: number, day: number, h: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + day * DAY + h * 3_600_000;
}
export const fmtDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" });
export const fmtTime = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

/** Lights on 05:00–21:00 in the vertical rooms (16/8 photoperiod). */
const lightsOn = (h: number) => h >= 5 && h < 21;
/** Daylight in the glasshouse, Seattle in December: 0 before 07:50, peak ~12:00, 0 after 16:20. */
const sun = (h: number) => (h < 7.8 || h > 16.3 ? 0 : Math.sin((Math.PI * (h - 7.8)) / 8.5));
/** Production shifts: harvest, QA and pack run 06:00–20:00. */
const shiftOn = (h: number) => h >= 6 && h < 20;

/* ------------------------------------------------------------------ */
/* Scripted days                                                      */
/* ------------------------------------------------------------------ */

interface DayEvent {
  id: string;
  /** Calendar day offset from today. */
  day: number;
  from: number;
  to: number;
  assetId: string;
  zoneId: Alert["zoneId"];
  metric?: MetricKey;
  /** Value the metric reaches at the event's peak. */
  peak?: Partial<Record<MetricKey, number>>;
  severity: Alert["severity"];
  title: string;
  detail: string;
  fix: string;
  rationale: string;
  steps: string[];
  owner: string;
  verification: string;
  batchIds: string[];
}

/** What happened on the recent days the time bar can rewind to. */
const HISTORY_EVENTS: DayEvent[] = [
  {
    id: "h-g2-condensation",
    day: -2,
    from: 13.2,
    to: 16.7,
    assetId: "G2",
    zoneId: "GH",
    metric: "rh",
    peak: { rh: 89, temp: 18.2 },
    severity: "WARNING",
    title: "G2 humidity 89 % — condensation risk on the fruit",
    detail: "Cloud rolled in after a sunny morning and the glass cooled faster than the crop. Dew point came within 0.6 °C of fruit temperature in rows 6–9.",
    fix: "Open vents to 12 % and lift the heating pipe 4 °C",
    rationale: "Moving air and a warmer pipe drop RH under 80 % in about 40 minutes without chilling the heads.",
    steps: ["Vents G2 to 12 % leeward", "Heating pipe 38 → 42 °C for 2 h", "Re-check dew point margin at 15:30"],
    owner: "Adam Greenberg · Head Grower",
    verification: "Recovered {back}: RH back under 85 %. Cameras flagged early botrytis on G2 row 8 the next morning.",
    batchIds: ["TOM-1092"],
  },
  {
    id: "h-cr2-door",
    day: -5,
    from: 3.3,
    to: 4.1,
    assetId: "CR-2",
    zoneId: "COLD",
    metric: "temp",
    peak: { temp: 5.8 },
    severity: "CRITICAL",
    title: "CR-2 at 5.8 °C — door held open 26 min",
    detail: "A pallet jack blocked the door sensor during the night load. Product in the room stayed under 4 °C core temperature.",
    fix: "Close the door and run pull-down at full fan",
    rationale: "Pull-down brings air back to 2 °C in about 20 minutes; core temperature never left spec.",
    steps: ["Clear the doorway, close CR-2", "Fans to 100 % until 2.5 °C", "Log the excursion against ARU-1121"],
    owner: "Dev Okafor · Facility Manager",
    verification: "Recovered {back}: air back under 4 °C. Core probe max 3.6 °C, batch released.",
    batchIds: ["ARU-1121"],
  },
  {
    id: "h-v1-dehum",
    day: -9,
    from: 9,
    to: 11.5,
    assetId: "V1",
    zoneId: "V1",
    metric: "rh",
    peak: { rh: 83 },
    severity: "WARNING",
    title: "V1 humidity 83 % — dehumidifier fault on HVAC-V1",
    detail: "Condensate pump tripped and the dehumidifier shut down. Transpiration from 16 towers pushed RH over band within an hour.",
    fix: "Reset the condensate pump and raise HVAC one stage",
    rationale: "The pump fault clears on reset; the extra stage recovers RH while the dehumidifier restarts.",
    steps: ["Reset condensate pump on HVAC-V1", "HVAC stage 2 → 3 for 90 min", "Schedule pump inspection"],
    owner: "Adam Greenberg · Head Grower",
    verification: "Recovered {back}: RH back under 76 %. Pump replaced the next day.",
    batchIds: ["BAS-1131", "KAL-1135"],
  },
];

/** What the forecast expects on the days ahead (beyond the live trend of each tank). */
const FORECAST_EVENTS: DayEvent[] = [
  {
    id: "f-gh-heat",
    day: 3,
    from: 11.5,
    to: 15.5,
    assetId: "G1",
    zoneId: "GH",
    metric: "vpd",
    peak: { temp: 27.5, rh: 52 },
    severity: "WARNING",
    title: "Clear sky forecast: glasshouse VPD above band",
    detail: "Weather service expects full sun and 14 °C outside. Without shading, G1–G3 reach about 27 °C and VPD 1.7 kPa at 13:00, enough to stress the trusses setting this week.",
    fix: "Pre-set the shade screen to 30 % at 11:00 and start misting at 1.2 kPa",
    rationale: "Shading cuts the peak by ~3 °C and misting holds VPD in band; light stays above the crop's 450 µmol target.",
    steps: ["Schedule screen 30 % from 11:00 to 15:30", "Misting on at VPD > 1.2 kPa", "Raise CO₂ setpoint to 1,000 ppm while vents are closed"],
    owner: "Adam Greenberg · Head Grower",
    verification: "",
    batchIds: ["TOM-1088", "TOM-1092", "CUC-1118"],
  },
];

/* ------------------------------------------------------------------ */
/* Climate                                                            */
/* ------------------------------------------------------------------ */

/** Weather for a calendar day: cloudiness 0–1 and an outside-temperature nudge. */
function weather(day: number) {
  if (day === 3) return { cloud: 0.05, warm: 1 };
  if (day === -2) return { cloud: 0.55, warm: 0 };
  return { cloud: 0.35 + hash(`cloud${day}`) * 0.6, warm: wobble(`warm${day}`, 0.4) };
}

/** Event influence 0–1 at an instant: ramps in over 25 min, holds, ramps out over 25 min. */
function eventWeight(ev: DayEvent, day: number, h: number) {
  if (ev.day !== day || h < ev.from - 0.05 || h > ev.to + 0.4) return 0;
  const ramp = 0.42;
  return clamp(Math.min((h - ev.from) / ramp, (ev.to + 0.4 - h) / ramp, 1), 0, 1);
}

/** A metric's value for an asset at an instant, before events. */
function baseValue(a: Asset, m: Metric, at: number, now: number): number {
  const day = dayOffset(at, now);
  const h = hourOf(at);
  const n = wobble(`${a.id}${m.key}${Math.floor(at / 600_000)}`, m.noise * 3 + (m.high - m.low) * 0.03);
  const sp = m.setpoint;
  if (a.kind === "ROOM") {
    const on = lightsOn(h);
    switch (m.key) {
      case "temp": return sp + (on ? 0 : -0.9) + n;
      case "rh": return sp + (on ? 0 : 1.5) + n;
      case "ppfd": return on ? sp + n : 0;
      case "co2": return on ? sp + n : m.low + 40 + n;
      case "dli": return sp * clamp((h - 5) / 16, 0, 1);
    }
  }
  if (a.kind === "COMPARTMENT") {
    const w = weather(day);
    const s = sun(h) * (1 - w.cloud * 0.75);
    switch (m.key) {
      case "temp": return 18.6 + 4.2 * s + w.warm * 3 * sun(h) + n;
      case "rh": return 80 - 12 * s - w.warm * 8 * sun(h) + n;
      case "ppfd": return 30 + 520 * s + n;
      case "co2": return sun(h) > 0 ? sp + n : m.low + 30 + n;
      case "dli": return sp * clamp((h - 7.8) / 8.5, 0, 1) * (1 - w.cloud * 0.5);
      // The climate computer's actuators follow the sun: pipes hot at night, vents open by day, energy screen shut at night.
      case "pipeTemp": return sp + 14 * (1 - s) - w.warm * 6 + n;
      case "vent": return clamp(4 + 46 * s + w.warm * 20 * sun(h) + n, 0, 100);
      case "screen": return sun(h) > 0.05 ? sp : 100;
      case "leafTemp": return 18.4 + 4.6 * s + w.warm * 3 * sun(h) + n;
      case "waterTemp": return sp - 0.8 + 1.6 * s + n;
    }
  }
  if (a.kind === "HARVESTER" || a.kind === "CONVEYOR" || a.kind === "QA" || a.kind === "SEALER" || a.kind === "WASHER") {
    if (!shiftOn(h) && (m.key === "throughput" || m.key === "load" || m.key === "flow")) return 0;
  }
  return sp + n;
}

function valueAt(a: Asset, m: Metric, at: number, now: number, events: DayEvent[]) {
  let v = baseValue(a, m, at, now);
  const day = dayOffset(at, now);
  const h = hourOf(at);
  for (const ev of events) {
    const target = ev.peak?.[m.key];
    if (target === undefined) continue;
    const hit = ev.assetId === a.id || (ev.id === "f-gh-heat" && (a.id === "G2" || a.id === "G3"));
    if (!hit) continue;
    const w = eventWeight(ev, day, h);
    if (w > 0) v = v + (target - v) * w * (0.9 + hash(`${a.id}${ev.id}`) * 0.1);
  }
  return v;
}

/* ------------------------------------------------------------------ */
/* Tanks                                                              */
/* ------------------------------------------------------------------ */

/** Days between refills for the two stock tanks, and when each was last filled (days before now). */
const STOCK = { "TANK-A": { lastFill: 3 }, "TANK-B": { lastFill: 6 } } as const;

/** Level of a stock tank: drawn down at the live rate, refilled to 96 % on its last fill day, empty when it runs out. */
function stockLevel(live: number, id: "TANK-A" | "TANK-B", dDays: number) {
  // daysLeft = level / 100 * 7.2 in the sim → burn ≈ 100 / 7.2 % per day.
  const burn = 100 / 7.2;
  if (dDays >= 0) return Math.max(0, live - burn * dDays);
  const back = live - burn * dDays;
  const since = -dDays;
  if (since <= STOCK[id].lastFill) return Math.min(96, back);
  // Before the last fill: the previous cycle, also ending near 12 %.
  const before = since - STOCK[id].lastFill;
  return clamp(12 + burn * (6.4 - (before % 6.4)), 8, 96);
}

/** When a Stock B order placed at `orderedAt` lands: 07:30 the day after the order. */
export function stockDeliveryFor(orderedAt: number) {
  const d = new Date(orderedAt);
  d.setHours(0, 0, 0, 0);
  return d.getTime() + DAY + 7.5 * 3_600_000;
}

/** When an ordered Stock B delivery lands (07:30 the day after the order), if one was ordered. */
export function stockDeliveryAt(live: SimState) {
  const ordered = live.actions?.["reorder-stock-b"];
  if (!ordered) return undefined;
  return stockDeliveryFor(ordered);
}

/** When Stock B runs dry at the live rate, as a timestamp. */
export function stockOutAt(live: SimState, now: number) {
  const lvl = live.assets["TANK-B"].metrics.level!.value;
  return now + (lvl / (100 / 7.2)) * DAY;
}

/* ------------------------------------------------------------------ */
/* KPIs                                                               */
/* ------------------------------------------------------------------ */

/** Share of the day's harvest done by hour h (05:00–17:00 ramp). */
const pace = (h: number) => clamp((h - 5) / 12, 0, 1);

/** Kilos harvested on a calendar day (whole day): leafy greens from the rooms plus glasshouse picks. */
export function dayYieldKg(live: SimState, day: number) {
  if (day > 0) {
    const fc = ["G1", "G2", "G3"].reduce((n, id) => n + (compartmentForecast(live.cv[id]).days[day - 1] ?? 0), 0);
    return live.kpis.yieldPlanKg * (0.93 + hash(`yield${day}`) * 0.1) + (fc - 700) * 0.4;
  }
  return live.kpis.yieldPlanKg * (0.9 + hash(`yield${day}`) * 0.18);
}

function kpisAt(live: SimState, at: number, now: number): Kpis {
  const day = dayOffset(at, now);
  const h = hourOf(at);
  const k = live.kpis;
  const yieldAt = (t: number) => dayYieldKg(live, dayOffset(t, now)) * (day > 0 ? 1 : pace(hourOf(t)));
  const series = (fn: (t: number) => number) => Array.from({ length: 30 }, (_, i) => fn(at - (29 - i) * 20 * 60_000));
  const grade = (t: number) => 93.2 + hash(`grade${dayOffset(t, now)}`) * 2.6 + wobble(`g${Math.floor(t / 3_600_000)}`, 0.2);
  const trays = (t: number) => (shiftOn(hourOf(t)) ? 228 + hash(`trays${Math.floor(t / 3_600_000)}`) * 30 : 0);
  const util = (t: number) => (shiftOn(hourOf(t)) ? 48 + hash(`util${Math.floor(t / 3_600_000)}`) * 22 : 6);
  const ontime = (t: number) => 97 + hash(`ot${dayOffset(t, now)}`) * 2.2;
  return {
    ...k,
    yieldTodayKg: yieldAt(at),
    gradeA: grade(at),
    traysPerHour: trays(at),
    robotUtilisation: util(at),
    onTimeDispatch: ontime(at),
    activeTowers: k.activeTowers,
    history: {
      yieldTodayKg: series(yieldAt),
      gradeA: series(grade),
      activeTowers: series(() => k.activeTowers),
      traysPerHour: series(trays),
      onTimeDispatch: series(ontime),
      robotUtilisation: series(util),
    },
  };
  void h;
}

/** Picker-hours a day's glasshouse harvest needs (140 kg per picker-hour). */
export const PICK_RATE_KG_H = 140;

/* ------------------------------------------------------------------ */
/* Robots, equipment, batches                                         */
/* ------------------------------------------------------------------ */

const STATION_IDS = Object.keys(STATIONS);

function amrAt(r: AmrRuntime, a: Asset, at: number, i: number): { r: AmrRuntime; a: Partial<Asset> } {
  const h = hourOf(at);
  const slot = Math.floor(at / (15 * 60_000));
  const night = !shiftOn(h);
  if (night || hash(`${r.id}park${slot}`) < 0.25) {
    const pad = CHARGE_PADS[i % CHARGE_PADS.length] ?? r.home;
    return { r: { ...r, state: "CHARGING", mission: undefined, at: pad, travelled: 0 }, a: { status: "CHARGING", activity: night ? "Charging · night" : "Charging", metrics: { ...a.metrics, payload: a.metrics.payload && { ...a.metrics.payload, value: 0 }, battery: a.metrics.battery && { ...a.metrics.battery, value: 55 + hash(`${r.id}b${slot}`) * 40 } } } };
  }
  const st = STATIONS[STATION_IDS[Math.floor(hash(`${r.id}st${slot}`) * STATION_IDS.length)]];
  const loaded = hash(`${r.id}ld${slot}`) > 0.5;
  return {
    r: { ...r, state: "IDLE", mission: undefined, at: st.at, travelled: 0 },
    a: { status: "ACTIVE", activity: `${loaded ? "Loading" : "Dropping off"} · ${st.name}`, metrics: { ...a.metrics, payload: a.metrics.payload && { ...a.metrics.payload, value: loaded ? 120 : 0 }, battery: a.metrics.battery && { ...a.metrics.battery, value: 35 + hash(`${r.id}b${slot}`) * 60 } } },
  };
}

/** Activity words when nothing unusual is happening. */
function routineActivity(a: Asset, at: number, now: number): { status: Asset["status"]; activity: string } | undefined {
  const h = hourOf(at);
  const day = dayOffset(at, now);
  switch (a.kind) {
    case "ROOM":
      return { status: "OK", activity: lightsOn(h) ? "Photoperiod 16/8 · lights on" : "Lights off · night cycle" };
    case "HVAC":
      return { status: "ACTIVE", activity: lightsOn(h) ? "Cooling · stage 2" : "Cooling · stage 1" };
    case "COMPARTMENT":
      return { status: "ACTIVE", activity: sun(h) > 0 ? `Day · vents ${Math.round(8 + sun(h) * 18 * (1 - weather(day).cloud * 0.6))} %` : "Night · screen closed" };
    case "HARVESTER":
    case "CONVEYOR":
    case "QA":
    case "SEALER":
    case "WASHER":
      return shiftOn(h) ? { status: "ACTIVE", activity: a.kind === "HARVESTER" ? "Cutting" : a.kind === "CONVEYOR" ? "Running · 0.42 m/s" : a.activity.replace(/ · [A-Z]{3}-\d{4}$/, "") } : { status: "IDLE", activity: "Idle · between shifts" };
    case "TRUCK":
      return h < 9 || h > 17 ? { status: "IDLE", activity: "Bay empty" } : { status: "ACTIVE", activity: `Loading · ${Math.round(clamp((h - 9) / 5, 0.05, 0.98) * 100)} %` };
    case "DOCK":
      return h < 9 || h > 17 ? { status: "IDLE", activity: "Door closed" } : undefined;
  }
  return undefined;
}

/** A batch's stage at an instant, read from its route's entered/exited times. */
function batchAt(b: Batch, at: number, now: number): Batch {
  const route = b.route.map((v) => {
    const t0 = new Date(v.enteredAt).getTime();
    const t1 = new Date(v.exitedAt).getTime();
    const status: typeof v.status = at >= t1 ? "DONE" : at >= t0 ? "ACTIVE" : "PLANNED";
    return { ...v, status };
  });
  const cur = route.find((v) => v.status === "ACTIVE") ?? (route.every((v) => v.status === "DONE") ? route[route.length - 1] : route[0]);
  const t0 = new Date(cur.enteredAt).getTime();
  const t1 = new Date(cur.exitedAt).getTime();
  const first = new Date(route[0].enteredAt).getTime();
  const cycleDay = Math.max(0, Math.round(b.cycleDay + (at - now) / DAY));
  return { ...b, route, stage: cur.stage, stageProgress: clamp((at - t0) / Math.max(1, t1 - t0), 0, 1), cycleDay: at < first ? 0 : cycleDay };
}

/* ------------------------------------------------------------------ */
/* Alerts and feed                                                    */
/* ------------------------------------------------------------------ */

/**
 * When a history event's reading leaves its band (start) and is back in it (end). Read from the same reading the time bar plots,
 * so the alert, its recovery time and the chart always agree. Falls back to the scripted hours if the reading never leaves the band.
 */
const windowCache = new Map<string, { start: number; end: number }>();
function eventWindow(live: SimState, ev: DayEvent, now: number): { start: number; end: number } {
  const from = atHour(now, ev.day, ev.from);
  const to = atHour(now, ev.day, ev.to);
  const a = live.assets[ev.assetId];
  const m = ev.metric ? a?.metrics[ev.metric] : undefined;
  if (!a || !m) return { start: from, end: to };
  const key = `${ev.id}|${atHour(now, 0, 0)}`;
  const hit = windowCache.get(key);
  if (hit) return hit;
  let first: number | undefined;
  let last: number | undefined;
  const scanTo = atHour(now, ev.day, ev.to + 0.5);
  for (let t = atHour(now, ev.day, ev.from - 0.5); t <= scanTo; t += 60_000) {
    const v = valueAt(a, m, t, now, HISTORY_EVENTS);
    if (v < m.low || v > m.high) {
      first ??= t;
      last = t;
    }
  }
  const win = first === undefined || last === undefined ? { start: from, end: to } : { start: first, end: last + 60_000 };
  if (windowCache.size > 40) windowCache.clear();
  windowCache.set(key, win);
  return win;
}

/** A history event's verification line, with the recovery time filled in from its window. */
const verificationAt = (ev: DayEvent, end: number) => ev.verification.replace("{back}", fmtTime(end));

function eventAlert(ev: DayEvent, win: { start: number; end: number }, at: number, view: "history" | "forecast"): Alert {
  const { start, end } = win;
  const status: Alert["status"] = view === "forecast" ? "OPEN" : at < end ? "OPEN" : "RESOLVED";
  const verification = ev.verification ? verificationAt(ev, end) : "";
  return {
    id: ev.id,
    incidentId: ev.id,
    severity: ev.severity,
    title: ev.title,
    detail: ev.detail,
    assetId: ev.assetId,
    zoneId: ev.zoneId,
    metricKey: ev.metric,
    batchIds: ev.batchIds,
    createdAt: start,
    status,
    resolvedAt: status === "RESOLVED" ? end : undefined,
    verification,
    approvedBy: ev.owner,
    view,
    recommendation: { title: ev.fix, rationale: ev.rationale, steps: ev.steps, owner: ev.owner, expected: verification || ev.rationale, confidence: 0.86 },
  };
}

function stockAlert(live: SimState, now: number, at: number): Alert | undefined {
  const delivery = stockDeliveryAt(live);
  const out = stockOutAt(live, now);
  if (delivery && delivery < out) return undefined;
  const warnFrom = out - 1.2 * DAY;
  if (at < warnFrom) return undefined;
  const empty = at >= out;
  const slot = stockDeliveryFor(now);
  return {
    id: "f-stock-b",
    incidentId: "f-stock-b",
    severity: empty ? "CRITICAL" : "WARNING",
    title: empty ? `Stock B empty since ${fmtDay(out)} ${fmtTime(out)}. A/B dosing stops` : `Stock B runs out ${fmtDay(out)} around ${fmtTime(out)}`,
    detail: `At today's draw (${(100 / 7.2).toFixed(1)} % a day) TANK-B reaches empty ${fmtDay(out)}. Without B, the dosers can't hold EC in the rooms or the glasshouse and the crop goes on plain water.`,
    assetId: "TANK-B",
    zoneId: "UTIL",
    metricKey: "level",
    batchIds: ["TOM-1088", "TOM-1092", "KAL-1135", "STR-1102"],
    createdAt: warnFrom,
    status: "OPEN",
    view: "forecast",
    recommendation: {
      title: `Order Stock B today for ${fmtDay(slot)} delivery`,
      rationale: "Supplier lead time is 2 days. Ordering today refills B before it drops under the 2-day buffer.",
      steps: ["Order 12 m³ Stock B (100×) from Northwest Nutrients", `Book a 07:00 delivery slot on ${fmtDay(slot)}`, "Fill at 07:30 before morning irrigation"],
      owner: "Adam Greenberg · Head Grower",
      expected: `B refilled ${fmtDay(slot)} morning; no change to dosing.`,
      confidence: 0.94,
    },
  };
}

function feedFor(live: SimState, at: number, now: number, events: DayEvent[], view: "history" | "forecast"): FeedEvent[] {
  const day = dayOffset(at, now);
  const items: FeedEvent[] = [];
  const pushAt = (t: number, id: string, tone: FeedEvent["tone"], text: string, assetId?: string) => {
    if (view === "history" ? t <= at : true) items.push({ id: `tt-${day}-${id}`, at: t, tone, text, assetId });
  };
  const push = (h: number, tone: FeedEvent["tone"], text: string, assetId?: string) => pushAt(atHour(now, day, h), `${h}-${assetId ?? text.length}`, tone, text, assetId);
  push(5, "info", "Lights on in V1 and V2. Photoperiod 05:00–21:00.", "V1");
  push(6.1, "info", "QA-01 scale calibrated against the 150 g reference.", "QA-01");
  push(6.5, "info", "Harvest shift started: HRV-01 and HRV-02 cutting.", "HRV-01");
  push(8.2, "info", "Camera pass complete in G1–G3; plant states synced from EDGE-01.", "EDGE-01");
  push(11.4, "positive", "MIX-01 refilled to 92 %. Irrigation to G1 resumed.", "MIX-01");
  push(14.05, "positive", `TRK-2 departed for Cascade Fresh Markets, ${20 + Math.floor(hash(`p${day}`) * 6)} pallets, ${(2.4 + hash(`c${day}`) * 1.1).toFixed(1)} °C.`, "TRK-2");
  push(16.1, "positive", "TRK-3 departed for Salish Kitchen Group.", "TRK-3");
  push(20, "info", "Harvest shift ended. Robots returning to charge.", "AMR-01");
  push(21, "info", "Lights off in V1 and V2.", "V2");
  for (const ev of events.filter((e) => e.day === day)) {
    const win = view === "history" ? eventWindow(live, ev, now) : { start: atHour(now, day, ev.from), end: atHour(now, day, ev.to) };
    pushAt(win.start, `${ev.id}-start`, ev.severity === "CRITICAL" ? "critical" : "warning", ev.title, ev.assetId);
    if (view === "history") pushAt(win.end, `${ev.id}-end`, "positive", verificationAt(ev, win.end), ev.assetId);
  }
  if (view === "forecast") {
    const out = stockOutAt(live, now);
    const delivery = stockDeliveryAt(live);
    if (delivery && dayOffset(delivery, now) === day) items.push({ id: "tt-stock-in", at: delivery, tone: "positive", text: "Planned: Stock B delivery, TANK-B filled to 96 %.", assetId: "TANK-B" });
    if (!(delivery && delivery < out) && dayOffset(out, now) === day) items.push({ id: "tt-stock-out", at: out, tone: "critical", text: "Projected: TANK-B empty at today's draw.", assetId: "TANK-B" });
    const tomatoes = ["G1", "G2"].reduce((n, id) => n + (compartmentForecast(live.cv[id]).days[day - 1] ?? 0), 0);
    if (day > 0) items.push({ id: `tt-pick-${day}`, at: atHour(now, day, 7), tone: "info", text: `Planned: ${Math.round(tomatoes).toLocaleString("en-US")} kg of tomatoes ready in G1–G2, ${Math.ceil(tomatoes / PICK_RATE_KG_H)} picker-hours.`, assetId: "G1" });
  }
  return items.sort((a, b) => b.at - a.at).slice(0, 14);
}

/* ------------------------------------------------------------------ */
/* Public                                                             */
/* ------------------------------------------------------------------ */

export function travel(live: SimState, viewDays: number, now: number): SimState {
  const at = now + viewDays * DAY;
  const view: "history" | "forecast" = viewDays < 0 ? "history" : "forecast";
  const events = view === "history" ? HISTORY_EVENTS : FORECAST_EVENTS;
  const day = dayOffset(at, now);

  const assets: Record<string, Asset> = {};
  const amrs: Record<string, AmrRuntime> = {};
  let amrI = 0;
  for (const a of Object.values(live.assets)) {
    let next: Asset = { ...a };
    const metrics: Asset["metrics"] = {};
    for (const [k, m] of Object.entries(a.metrics) as [MetricKey, Metric][]) {
      if (!m) continue;
      if (k === "battery" || k === "payload" || k === "doorOpen" || k === "coverage") {
        metrics[k] = m;
        continue;
      }
      if (k === "level") {
        let v = m.value;
        const hist: number[] = [];
        const delivery = a.id === "TANK-B" ? stockDeliveryAt(live) : undefined;
        const lvl = (t: number) =>
          delivery && t >= delivery
            ? Math.max(0, 96 - (100 / 7.2) * ((t - delivery) / DAY))
            : a.id === "TANK-A" || a.id === "TANK-B"
              ? stockLevel(m.value, a.id, (t - now) / DAY)
              : clamp(m.value + wobble(`${a.id}lv${Math.floor(t / (4 * 3_600_000))}`, 14), 6, 95);
        for (let i = 47; i >= 0; i--) hist.push(lvl(at - i * 30 * 60_000));
        v = hist[hist.length - 1];
        metrics[k] = { ...m, value: v, history: hist };
        continue;
      }
      const hist: number[] = [];
      for (let i = 39; i >= 0; i--) hist.push(valueAt(a, m, at - i * 90_000, now, events));
      metrics[k] = { ...m, value: hist[hist.length - 1], bias: 0, history: hist };
    }
    const t = metrics.temp;
    const rh = metrics.rh;
    if (t && rh && metrics.vpd) {
      const hist = t.history.map((tv, i) => vpdOf(tv, clamp(rh.history[i], 5, 99)));
      metrics.vpd = { ...metrics.vpd, value: hist[hist.length - 1], history: hist };
    }
    next.metrics = metrics;

    const routine = routineActivity(a, at, now);
    if (routine) next = { ...next, ...routine };
    else if (a.status === "WATCH" || a.status === "ALERT") next = { ...next, status: "ACTIVE" };
    if (a.id === "TANK-A" || a.id === "TANK-B") {
      const level = metrics.level!.value;
      const daysLeft = +((level / 100) * 7.2).toFixed(1);
      next.detail = { ...next.detail, daysLeft };
      next.status = level <= 1 ? "ALERT" : daysLeft < 2.5 ? "WATCH" : "ACTIVE";
      next.activity = level <= 1 ? "Empty · dosers on A only" : "Feeding DOS-V1 · DOS-V2 · GH";
    }
    const r = live.amrs[a.id];
    if (r) {
      const moved = amrAt(r, a, at, amrI++);
      amrs[a.id] = moved.r;
      next = { ...next, ...moved.a };
    }
    assets[a.id] = next;
  }

  // Event windows set the status of the asset they hit.
  const alerts: Alert[] = [];
  for (const ev of events) {
    const win = view === "history" ? eventWindow(live, ev, now) : { start: atHour(now, ev.day, ev.from), end: atHour(now, ev.day, ev.to) };
    const { start, end } = win;
    if (view === "history") {
      if (ev.day !== day || at < start) continue;
      alerts.push(eventAlert(ev, win, at, view));
      if (at < end) assets[ev.assetId] = { ...assets[ev.assetId], status: "WATCH", activity: ev.title.split(" — ")[0] };
    } else {
      // A forecast alert is on the desk from the day before until it passes.
      if (at < start - DAY || at > end) continue;
      alerts.push(eventAlert(ev, win, at, view));
      if (at >= start) assets[ev.assetId] = { ...assets[ev.assetId], status: "WATCH", activity: "Forecast · VPD above band" };
    }
  }
  if (view === "forecast") {
    const sb = stockAlert(live, now, at);
    if (sb) alerts.unshift(sb);
  }

  const batches: Record<string, Batch> = {};
  for (const b of Object.values(live.batches)) batches[b.id] = batchAt(b, at, now);

  return {
    ...live,
    lastTickAt: at,
    assets,
    amrs,
    batches,
    alerts,
    feed: feedFor(live, at, now, events, view),
    kpis: kpisAt(live, at, now),
    incidents: {},
  };
}

/** Plain-language summary of the moment on the time bar, for the brief and the top bar. */
export interface MomentSummary {
  view: "history" | "forecast";
  at: number;
  day: string;
  time: string;
  /** Whole-day harvest (history: by that hour; forecast: projected for the day). */
  harvestKg: number;
  tomatoKg: number;
  pickerHours: number;
}

export function moment(live: SimState, viewDays: number, now: number): MomentSummary {
  const at = now + viewDays * DAY;
  const day = dayOffset(at, now);
  const tomatoKg = day > 0 ? ["G1", "G2"].reduce((n, id) => n + (compartmentForecast(live.cv[id]).days[day - 1] ?? 0), 0) : 0;
  return {
    view: viewDays < 0 ? "history" : "forecast",
    at,
    day: fmtDay(at),
    time: fmtTime(at),
    harvestKg: dayYieldKg(live, day) * (day > 0 ? 1 : pace(hourOf(at))),
    tomatoKg,
    pickerHours: Math.ceil(tomatoKg / PICK_RATE_KG_H),
  };
}

/** The brief's headline and lines for a moment off live, composed from the travelled state. */
export function momentBrief(view: SimState, live: SimState, viewDays: number, now: number) {
  const m = moment(live, viewDays, now);
  const kg = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} t` : `${Math.round(v).toLocaleString("en-US")} kg`);
  const open = view.alerts.filter((a) => a.status === "OPEN");
  const lines: string[] = [];
  let headline: string;
  if (m.view === "history") {
    headline = open.length
      ? `At ${m.time}, ${open.length === 1 ? "one alert was" : `${open.length} alerts were`} open: [[${open[0].assetId}]] ${open[0].title.split(" — ")[0].replace(open[0].assetId, "").trim()}.`
      : `At ${m.time} the facility was steady. Nothing was open.`;
    const handled = view.alerts.filter((a) => a.status === "RESOLVED");
    if (handled.length) lines.push(`Earlier that day: ${handled.map((a) => `[[${a.assetId}]] ${a.title.split(" — ")[0].replace(a.assetId, "").trim()}`).join("; ")}. ${handled[0].verification ?? ""}`);
    lines.push(`Harvest had reached **${kg(m.harvestKg)}** of the day's ${kg(live.kpis.yieldPlanKg)} plan.`);
    const b = view.batches["LET-1124"];
    if (b) lines.push(`[[LET-1124]] was in ${b.stage === "COLD_CHAIN" ? "cold chain" : b.stage.toLowerCase()}, ${Math.round(b.stageProgress * 100)} % through the stage.`);
  } else {
    const sb = view.alerts.find((a) => a.id === "f-stock-b");
    const heat = view.alerts.find((a) => a.id === "f-gh-heat");
    headline = m.tomatoKg > 0 ? `**${kg(m.tomatoKg)}** of tomatoes ready in [[G1]] and [[G2]], about **${m.pickerHours} picker-hours**.` : `Later today: harvest on track for **${kg(m.harvestKg)}**.`;
    const delivered = stockDeliveryAt(live);
    if (delivered && !sb) lines.push(`[[TANK-B]] Stock B ${m.at >= delivered ? `refilled ${fmtDay(delivered)} ${fmtTime(delivered)}` : `delivery due ${fmtDay(delivered)} ${fmtTime(delivered)}`}.`);
    if (sb) lines.push(sb.severity === "CRITICAL" ? `[[TANK-B]] has run dry by then unless Stock B is ordered today.` : `${sb.title.replace("Stock B", "[[TANK-B]] Stock B")} at today's draw. Order today to keep the buffer.`);
    if (heat) lines.push(`${heat.title}: ${heat.recommendation.title.toLowerCase()}.`);
    lines.push(`Total harvest projected at **${kg(m.harvestKg)}** across the rooms and glasshouse.`);
  }
  return { ...m, headline, lines };
}

/** Something worth marking on the time bar: a recorded incident, a projected one, or a planned delivery. */
export interface TimelineEvent {
  id: string;
  /** Start, in days from now (negative = past). */
  d: number;
  /** End, in days from now; equal to `d` for an instant. */
  end: number;
  /** Where the scrubber lands when the marker is picked: the moment the event is at its worst. */
  peak: number;
  severity: Alert["severity"];
  kind: "history" | "forecast" | "planned";
  title: string;
  /** One line on how it ended (history) or what to do about it (forecast). */
  note: string;
  assetId: string;
}

/** Every event the time bar can mark, oldest first. Deterministic for a given live state. */
export function timelineEvents(live: SimState, now: number): TimelineEvent[] {
  const off = (t: number) => (t - now) / DAY;
  const out: TimelineEvent[] = [];
  for (const ev of HISTORY_EVENTS) {
    const w = eventWindow(live, ev, now);
    const a = off(w.start);
    const b = off(w.end);
    out.push({ id: ev.id, d: a, end: b, peak: a + (b - a) * 0.35, severity: ev.severity, kind: "history", title: ev.title, note: verificationAt(ev, w.end), assetId: ev.assetId });
  }
  for (const ev of FORECAST_EVENTS) {
    const a = off(atHour(now, ev.day, ev.from));
    const b = off(atHour(now, ev.day, ev.to));
    out.push({ id: ev.id, d: a, end: b, peak: a + (b - a) * 0.4, severity: ev.severity, kind: "forecast", title: ev.title, note: ev.fix, assetId: ev.assetId });
  }
  const empty = stockOutAt(live, now);
  const delivery = stockDeliveryAt(live);
  if (delivery && delivery < empty) {
    const d = off(delivery);
    out.push({ id: "tl-stock-in", d, end: d, peak: d + 0.02, severity: "INFO", kind: "planned", title: "Stock B delivery, TANK-B filled to 96 %", note: "Ordered from Northwest Nutrients.", assetId: "TANK-B" });
  } else {
    const d = off(empty);
    out.push({ id: "tl-stock-out", d, end: d, peak: d + 0.02, severity: "CRITICAL", kind: "forecast", title: `Stock B runs dry ${fmtDay(empty)} around ${fmtTime(empty)}`, note: `Order today for ${fmtDay(stockDeliveryFor(now))} delivery.`, assetId: "TANK-B" });
  }
  return out.sort((x, y) => x.d - y.d);
}
