import { ZONE_BY_ID } from "./layout";
import { stockDeliveryAt, stockOutAt, type TimelineEvent } from "./timetravel";
import { STAGES, type Asset, type Batch, type SimState, type StageKey, type StageVisit, type ZoneId } from "./types";

/**
 * What the forecast half of the time bar shows for whatever the user is
 * looking at: the selected object, else the place in focus, else the campus.
 *
 * Each focus carries its own confidence curve (how sure the models are, by
 * how far ahead), the horizon where that confidence is still high enough to
 * act on, what drives it, and the activities planned for it.
 */

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Confidence at which a forecast is good enough to act on. */
export const ACT_AT = 0.8;
/** Confidence right at "now": even the next hour is a model, not a reading. */
const C0 = 0.97;

export interface PlanItem {
  id: string;
  /** Start and end in days from now. */
  d: number;
  end: number;
  title: string;
}

export interface FocusForecast {
  /** Stable key for memoising. */
  key: string;
  scope: "object" | "place" | "site";
  /** "Stock B tank", "Glasshouse", "Campus". */
  label: string;
  /** Days ahead where confidence falls to ACT_AT. */
  actDays: number;
  /** What the confidence depends on, in a few words. */
  driver: string;
  items: PlanItem[];
  /** Set when the selected object has no forecast of its own (the campus forecast stands in). */
  noForecast?: string;
  /** Is an asset part of this focus (for emphasising its events)? */
  covers: (assetId: string) => boolean;
}

/** Confidence (0–1) `d` days ahead for a focus whose act-on horizon is `actDays`. */
export function confidence(d: number, actDays: number) {
  if (d <= 0) return 1;
  // Stretched exponential: flat at first, then falling away. Solved so conf(actDays) = ACT_AT.
  const tau = actDays / Math.pow(Math.log(C0 / ACT_AT), 1 / 1.5);
  return C0 * Math.exp(-Math.pow(d / tau, 1.5));
}

const hashStr = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
};

/** Counted in the germination chamber for the batches in one now; the rest come from the propagation camera. */
const GERMINATION_PCT: Record<string, number> = { "MIC-1140": 97.4, "LET-1138": 95.8 };
/** When the germination count happens, 72 h after sowing, as a share of the seeding stage. */
export function germinationAt(b: Batch) {
  const v = b.route.find((x) => x.stage === "SEEDING");
  return v ? Math.min(0.6, (3 * DAY) / Math.max(DAY, Date.parse(v.exitedAt) - Date.parse(v.enteredAt))) : 0.3;
}
/** Share of the batch's seeds that came up, in %. The one source for it: the timeline and the batch page both read this. */
export const germinationPct = (code: string) => GERMINATION_PCT[code] ?? Math.round((94 + hashStr(`${code}g`) * 5) * 10) / 10;

/** Builders for a horizon of `days`, given "now". */
function clock(now: number) {
  const mid = new Date(now);
  mid.setHours(0, 0, 0, 0);
  const off = (day: number, h: number) => (mid.getTime() + day * DAY + h * HOUR - now) / DAY;
  const weekday = (day: number) => new Date(mid.getTime() + day * DAY + 12 * HOUR).getDay();
  /** One item per day (skipping days `skip` rejects), dropping any already over. */
  const daily = (id: string, h0: number, h1: number, title: (day: number) => string, skip?: (day: number) => boolean, days = 30) => {
    const out: PlanItem[] = [];
    for (let day = 0; day <= days; day++) {
      if (skip?.(day)) continue;
      const d = off(day, h0);
      const end = off(day, h1);
      if (end <= 0) continue;
      out.push({ id: `${id}${day}`, d: Math.max(d, 0), end, title: title(day) });
    }
    return out;
  };
  const once = (id: string, day: number, h0: number, h1: number, title: string): PlanItem[] => {
    const d = off(day, h0);
    const end = off(day, h1);
    return end <= 0 ? [] : [{ id, d: Math.max(0, d), end, title }];
  };
  return { off, weekday, daily, once };
}

const SUNDAY = 0;

/** The focus forecast for the current selection / place. */
export function focusForecast(live: SimState, now: number, selectedId: string | undefined, zone: ZoneId | "SITE"): FocusForecast {
  const a = selectedId ? live.assets[selectedId] : undefined;
  if (a) {
    const f = objectForecast(live, now, a);
    if (f) return f;
    return { ...siteForecast(), noForecast: `${a.name} has no forecast of its own` };
  }
  if (zone !== "SITE") return placeForecast(live, now, zone);
  return siteForecast();
}

function siteForecast(): FocusForecast {
  return {
    key: "SITE",
    scope: "site",
    label: "Campus",
    actDays: 2.5,
    driver: "Weather, crop and order models together",
    // Nothing selected: keep the bar quiet. Plans appear when you pick a place or an object.
    items: [],
    covers: () => true,
  };
}

/** Per-place plans and confidence. */
function placeForecast(live: SimState, now: number, zone: ZoneId): FocusForecast {
  const c = clock(now);
  const inZone = (id: string) => live.assets[id]?.zoneId === zone;
  const base = { key: zone, scope: "place" as const, label: ZONE_BY_ID[zone].short, covers: inZone };
  switch (zone) {
    case "GH":
      return { ...base, actDays: 3.4, driver: "Weather service and the crop model", items: glasshouseItems(c, "G1–G3") };
    case "V1":
    case "V2":
      return { ...base, actDays: 6, driver: "Sealed rooms on a fixed light recipe", items: roomItems(c, zone) };
    case "PROP":
      return { ...base, actDays: 9, driver: "Sowing plan and germination rates", items: propItems(c) };
    case "HARV":
      return { ...base, actDays: 2, driver: "Ripeness model from the scout cameras", items: harvestItems(c, "G1–G3") };
    case "QA":
    case "PACK":
      return { ...base, actDays: 1.5, driver: "Confirmed orders; open orders after that", items: c.daily(`${zone}-shift`, 6, 20, () => (zone === "QA" ? "QA shift · lot release" : "Pack run"), (d) => c.weekday(d) === SUNDAY) };
    case "COLD":
      return { ...base, actDays: 2, driver: "Dispatch schedule and confirmed orders", items: dispatchItems(c) };
    case "UTIL":
      return { ...base, actDays: 5, driver: "Steady feed rates", items: tankItems(live, now, c) };
  }
}

function objectForecast(live: SimState, now: number, a: Asset): FocusForecast | undefined {
  const c = clock(now);
  const base = { key: a.id, scope: "object" as const, label: a.name, covers: (id: string) => id === a.id || id === a.roomId || live.assets[id]?.roomId === a.id };
  switch (a.kind) {
    case "COMPARTMENT":
      return { ...base, actDays: 3.4, driver: "Weather service and the crop model", items: glasshouseItems(c, a.id) };
    case "ROW": {
      const row = a.name.split(" · ")[0];
      const picks = c.daily(`${a.id}-pick`, 7 + hashStr(a.id) * 4, 9 + hashStr(a.id) * 4, () => `Pick ${row} · ${a.roomId}`, (d) => (d + Math.floor(hashStr(a.id) * 3)) % 3 !== 0);
      return { ...base, actDays: 3, driver: "Ripeness model for this row", items: [...picks, ...c.once(`${a.id}-shade`, 3, 11, 15.5, "Shade screen 30 % (clear sky)")] };
    }
    case "CAMERA":
      return { ...base, actDays: 6, driver: "Fixed scan schedule", items: c.daily(`${a.id}-scan`, 22, 26, () => `Night scan · ${a.roomId}`) };
    case "ROOM":
    case "TOWER":
    case "HVAC":
    case "DOSING":
      return { ...base, actDays: 6, driver: "Sealed room on a fixed light recipe", items: a.kind === "HVAC" ? [...c.once(`${a.id}-svc`, 6, 10, 12, "Filter service")] : a.kind === "DOSING" ? c.once(`${a.id}-recipe`, 5, 6, 7, "Feed recipe change · week 23") : roomItems(c, a.roomId ?? a.zoneId) };
    case "SEEDER":
    case "GERMINATION":
      return { ...base, actDays: 9, driver: "Sowing plan and germination rates", items: propItems(c) };
    case "HARVESTER":
    case "CONVEYOR":
    case "AMR":
      return { ...base, actDays: 2, driver: "Ripeness model from the scout cameras", items: harvestItems(c, a.kind === "HARVESTER" ? (a.id === "HRV-01" ? "G1–G2" : "G3") : "G1–G3") };
    case "QA":
    case "WASHER":
    case "SEALER":
      return { ...base, actDays: 1.5, driver: "Confirmed orders; open orders after that", items: c.daily(`${a.id}-shift`, 6, 20, () => "Shift · lots from harvest", (d) => c.weekday(d) === SUNDAY) };
    case "COLD_ROOM":
      return { ...base, actDays: 2, driver: "Dispatch schedule and confirmed orders", items: c.daily(`${a.id}-defrost`, 2, 2.7, () => "Defrost cycle") };
    case "DOCK":
    case "TRUCK":
      return { ...base, actDays: 2, driver: "Dispatch schedule and confirmed orders", items: dispatchItems(c, a.kind === "TRUCK" ? a.id : undefined) };
    case "TANK":
      return tankForecast(live, now, a, base);
    case "EDGE":
      return undefined;
  }
}

type Clock = ReturnType<typeof clock>;

const glasshouseItems = (c: Clock, where: string) => [...harvestItems(c, where), ...c.once(`shade-${where}`, 3, 11, 15.5, `Shade screen 30 % · ${where} (clear sky)`)];
const harvestItems = (c: Clock, where: string) => c.daily(`hv-${where}`, 6, 14, () => `Harvest pass · ${where}`, (d) => c.weekday(d) === SUNDAY);
const roomItems = (c: Clock, room: string) => [
  ...c.daily(`${room}-cut`, 7, 10, () => `Harvest towers · ${room}`, (d) => d % 2 === 1),
  ...c.once(`${room}-transplant`, 4, 12, 15, `Transplant from propagation · ${room}`),
];
const propItems = (c: Clock) => [...c.once("sow-tom", 1, 8, 11, "Sow tomato TOM-1140"), ...c.once("sow-bas", 4, 8, 10, "Sow basil BAS-1141"), ...c.once("move-v2", 6, 9, 12, "Seedlings to Grow Room V2")];
const dispatchItems = (c: Clock, truck?: string) =>
  ["TRK-1", "TRK-2", "TRK-3"]
    .filter((t) => !truck || t === truck)
    .flatMap((t, i) => c.daily(`${t}-load`, 9 + i * 2.5, 11 + i * 2.5, () => `${t} load and depart`, (d) => c.weekday(d) === SUNDAY));

function tankItems(live: SimState, now: number, c: Clock): PlanItem[] {
  const out: PlanItem[] = [];
  const delivery = stockDeliveryAt(live);
  if (delivery) {
    const d = (delivery - now) / DAY;
    if (d > 0) out.push({ id: "stock-b-in", d, end: d + 1 / 24, title: "Stock B delivery" });
  }
  const aOut = (live.assets["TANK-A"]?.metrics.level?.value ?? 50) / (100 / 7.2);
  out.push({ id: "stock-a-fill", d: Math.max(0.05, aOut - 0.7), end: Math.max(0.05, aOut - 0.7) + 1.5 / 24, title: "Stock A refill" });
  out.push(...c.once("co2-in", 2, 9, 10, "CO₂ delivery"));
  return out;
}

function tankForecast(live: SimState, now: number, a: Asset, base: Omit<FocusForecast, "actDays" | "driver" | "items">): FocusForecast {
  const c = clock(now);
  switch (a.id) {
    case "TANK-A":
    case "TANK-B": {
      const items: PlanItem[] = [];
      if (a.id === "TANK-B") {
        const delivery = stockDeliveryAt(live);
        const empty = (stockOutAt(live, now) - now) / DAY;
        if (delivery && delivery - now < empty * DAY) items.push({ id: "b-in", d: (delivery - now) / DAY, end: (delivery - now) / DAY + 1 / 24, title: "Delivery · filled to 96 %" });
      } else items.push(...tankItems(live, now, c).filter((i) => i.id === "stock-a-fill"));
      return { ...base, actDays: 7, driver: "Steady feed rate, so the draw-down is predictable", items };
    }
    case "CO2-01":
      return { ...base, actDays: 5, driver: "Dosing follows the vents, so the weather", items: c.once("co2-in", 2, 9, 10, "CO₂ delivery") };
    case "BUF-01":
      return { ...base, actDays: 1.5, driver: "Night heat demand depends on the weather", items: c.daily("buf-draw", 21, 29, () => "Night heat draw") };
    case "MIX-01":
      return { ...base, actDays: 5, driver: "Irrigation recipe and the weather", items: c.once("mix-recipe", 5, 6, 7, "Recipe change · week 23") };
    case "RAIN-01":
      return { ...base, actDays: 2, driver: "Rain forecast", items: [] };
    default:
      return { ...base, actDays: 6, driver: "Steady use", items: [] };
  }
}

/* ------------------------------------------------------------------ */
/* Growth phases for the focus                                         */
/* ------------------------------------------------------------------ */

export interface Phase {
  stage: StageKey;
  label: string;
  /** Start and end in days from now. */
  d: number;
  end: number;
  status: StageVisit["status"];
}

export interface FocusPhases {
  batchId: string;
  /** "TOM-1088 · Tomato". */
  label: string;
  phases: Phase[];
  /** Every asset the batch passes through (for emphasising its events). */
  assetIds: Set<string>;
}

/**
 * The batch growing in (or passing through) whatever is in focus, with its
 * route as phases on the time axis: seeding, cultivation, harvest, quality,
 * cold chain. Undefined when the focus carries no crop (a tank, the campus).
 */
export function focusPhases(live: SimState, now: number, selectedId: string | undefined, zone: ZoneId | "SITE", preferred?: string): FocusPhases | undefined {
  const batchFor = (): Batch | undefined => {
    const a = selectedId ? live.assets[selectedId] : undefined;
    if (a) {
      if (a.batchId && live.batches[a.batchId]) return live.batches[a.batchId];
      // A room or compartment: what grows inside it.
      const inside = Object.values(live.assets).find((x) => x.roomId === a.id && x.batchId && live.batches[x.batchId]);
      if (inside) return live.batches[inside.batchId!];
      // A machine the batch is passing through right now.
      return Object.values(live.batches).find((b) => b.route.some((v) => v.status === "ACTIVE" && v.assetIds.includes(a.id)));
    }
    if (zone === "SITE") return undefined;
    const inZone = (b: Batch) => b.route.some((v) => v.status === "ACTIVE" && v.assetIds.some((id) => live.assets[id]?.zoneId === zone));
    const p = preferred ? live.batches[preferred] : undefined;
    if (p && inZone(p)) return p;
    return Object.values(live.batches).find(inZone);
  };
  const b = batchFor();
  if (!b) return undefined;
  const phases = b.route.map((v) => ({
    stage: v.stage,
    label: STAGES.find((s) => s.key === v.stage)?.short ?? v.stage,
    d: (Date.parse(v.enteredAt) - now) / DAY,
    end: (Date.parse(v.exitedAt) - now) / DAY,
    status: v.status,
  }));
  return { batchId: b.id, label: `${b.code} · ${b.cropName}`, phases, assetIds: new Set(b.route.flatMap((v) => v.assetIds)) };
}

/**
 * A batch's life story between sowing and dispatch: the steps, activities and
 * issues that shaped it, recorded where they have happened and planned where
 * they haven't. Deterministic per batch, so the story never shuffles.
 */
export function batchLifeEvents(b: Batch, now: number): TimelineEvent[] {
  const at = (s: StageKey) => b.route.find((v) => v.stage === s);
  const t = (iso?: string) => (iso ? (Date.parse(iso) - now) / DAY : NaN);
  const seed = at("SEEDING");
  const cult = at("CULTIVATION");
  const harv = at("HARVEST");
  const qa = at("QUALITY");
  const cold = at("COLD_CHAIN");
  const s0 = t(seed?.enteredAt);
  const c0 = t(cult?.enteredAt);
  const c1 = t(cult?.exitedAt);
  const L = c1 - c0;
  const where = (v?: StageVisit) => v?.assetIds[0] ?? "";
  const h = (k: string) => hashStr(`${b.id}${k}`);
  const out: TimelineEvent[] = [];
  const add = (k: string, d: number, title: string, note: string, assetId: string, issue = false, dur = 0) => {
    if (!Number.isFinite(d)) return;
    const end = d + dur;
    out.push({ id: `bm-${b.id}-${k}`, d, end, peak: d + dur * 0.4, severity: issue ? "WARNING" : "INFO", kind: end < 0 ? "history" : issue ? "forecast" : "planned", title, note, assetId });
  };
  const fruit = b.cropType === "TOMATO" || b.cropType === "CUCUMBER" || b.cropType === "STRAWBERRY";
  add("sow", s0, `Sown · ${b.plants.toLocaleString("en-US")} plants in ${b.trays} trays`, `${b.cropName} ${b.variety}, ${b.code}.`, where(seed));
  add("germ", s0 + (c0 - s0) * germinationAt(b), `Germination check · ${germinationPct(b.code).toFixed(1)} %`, "Counted by the propagation camera.", where(seed));
  add("transplant", c0, `Transplanted to ${where(cult) || "cultivation"}`, "Moved out of propagation on plan.", where(cult));
  if (fruit) {
    const set = b.cropType === "TOMATO" ? "First truss set" : b.cropType === "CUCUMBER" ? "First fruit set" : "First flowers open";
    add("set", c0 + L * 0.14, set, "Spotted by the scout bot on its night scan.", where(cult));
    add("pick1", c0 + L * 0.24, "First pick", "Picking runs alongside growing from here on.", where(cult));
    add("pest", c0 + L * (0.3 + h("p") * 0.08), b.cropType === "STRAWBERRY" ? "Thrips found on 4 % of flowers" : "Whitefly hotspot found by the scout bot", "Treated with beneficials; cleared in 9 days.", where(cult), true, 9);
    add("deleaf1", c0 + L * 0.45, "Lowering and deleafing pass", "Crew pass, about 2 days a compartment.", where(cult), false, 2);
    add("climate", c0 + L * (0.55 + h("c") * 0.06), "Night temperature 2.1 °C under setpoint for 3 h", "Pipe heating caught up by morning; growth model shows no loss.", where(cult), true);
    add("deleaf2", c0 + L * 0.72, "Lowering and deleafing pass", "Crew pass, about 2 days a compartment.", where(cult), false, 2);
    add("peak", c0 + L * 0.84, "Yield peak", "Most fruit ripe per week across the cycle.", where(cult));
  } else {
    add("space", c0 + L * 0.3, "Spaced to final density", "Towers re-racked for the finishing weeks.", where(cult));
    add("tipburn", c0 + L * (0.55 + h("t") * 0.1), "Tipburn risk: warm afternoon, VPD 1.3 kPa", "Dehumidification raised a stage; leaf edges watched for 3 days.", where(cult), true, 3);
    add("cvscan", c0 + L * 0.85, `Pre-harvest scan · ${Math.round(b.gradeA * 100)} % grade-A`, "Computer vision forecast from the last scan.", where(cult));
  }
  // Weekly scout scans through cultivation: detail that only earns a place when zoomed in.
  for (let w = 1, d = c0 + 7; d < c1 - 3; w++, d += 7) add(`wk${w}-scan`, d + 0.9, `Scout scan · week ${w}`, fruit ? `Stem ${(18 + h(`s${w}`) * 6).toFixed(1)} cm/wk, ${(0.8 + h(`t${w}`) * 0.5).toFixed(1)} trusses set.` : `Canopy ${(40 + w * 9 + h(`c${w}`) * 5).toFixed(0)} % closed.`, where(cult));
  // Daily propagation checks, and the hour-by-hour of harvest, QA and packing: fine detail for a close zoom.
  for (let d = s0 + 1, n = 1; d < c0 - 0.5; d += 1, n++) add(`day${n}-scan`, d + 0.3, `Propagation check · day ${n}`, `Emergence ${Math.min(99, Math.round(40 + n * 9 + h(`e${n}`) * 6))} %, roots through ${Math.min(100, Math.round(n * 11))} % of plugs.`, where(seed));
  const hv0 = t(harv?.enteredAt), hv1 = t(harv?.exitedAt);
  [0.25, 0.5, 0.75].forEach((f, i) => add(`hv${i}-scan`, hv0 + (hv1 - hv0) * f, `Harvest ${Math.round(f * 100)} % cut`, `${Math.round(b.forecastKg * f).toLocaleString("en-US")} kg in crates.`, where(harv)));
  const q0 = t(qa?.enteredAt), q1 = t(qa?.exitedAt);
  add("qw-scan", q0 + (q1 - q0) * 0.2, "Checkweigher pass", "Underweights 0.4 %.", where(qa));
  add("qo-scan", q0 + (q1 - q0) * 0.55, "Optical grading", `${Math.round(b.gradeA * 100)} % grade-A, ${(100 - b.gradeA * 100 - 1).toFixed(1)} % B.`, where(qa));
  const k0 = t(cold?.enteredAt), k1 = t(cold?.exitedAt);
  add("ck-scan", k0 + (k1 - k0) * 0.3, "Core temperature 2.4 °C", "Pulled down in 70 min.", where(cold));
  add("ld-scan", k0 + (k1 - k0) * 0.85, "Loading starts", b.order ? `${b.order.truckId} at the dock.` : "At the dock.", where(cold));
  add("harvest", t(harv?.enteredAt), `Harvest · ${b.forecastKg.toLocaleString("en-US")} kg forecast`, `On ${where(harv) || "the harvest line"}.`, where(harv));
  add("qa", t(qa?.enteredAt), `QA release · ${Math.round(b.gradeA * 100)} % grade-A`, "Checkweigher, optical grader and micro swabs.", where(qa));
  add("pack", t(cold?.enteredAt), "Packed and into the cold room", "Held at 2–4 °C until loading.", where(cold));
  add("ship", t(cold?.exitedAt), b.order ? `Dispatched on ${b.order.truckId} · ${b.order.customer}` : "Dispatched", b.order ? `${b.order.cases.toLocaleString("en-US")} cases, order ${b.order.id}.` : "Leaves the dock.", where(cold));
  return out.sort((x, y) => x.d - y.d);
}
