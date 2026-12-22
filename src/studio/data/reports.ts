import { paceShare } from "@/sim/insight";
import { summarise } from "@/sim/cv";
import { twin } from "@/sim/store";
import { dayYieldKg, stockDeliveryAt, stockOutAt } from "@/sim/timetravel";
import type { Asset, Plant, SimState, ZoneId } from "@/sim/types";
import type { PageId } from "@/studio/registry";
import { buildChecks, useHolds } from "@/studio/data/safety";
import { compartmentForecasts, longDay, ordersByDay, pastWeek } from "@/studio/data/yield";
import { personFirst } from "@/studio/data/tasks";
import { openTaskLike, ops } from "@/studio/ops";

/*
 * Reports desk data. Every report is a pure function of the live sim at one
 * moment (`now` is the demo clock), so the page, the CSV and the print view
 * all say the same thing. Things the sim does not hold (schedules, recipients)
 * are small and saved in this browser.
 */

export const DAY = 86_400_000;

export type ReportKey = "brief" | "weekly" | "commercial" | "climate" | "food" | "pick" | "tanks";
export type Tone = "neutral" | "ok" | "warn" | "crit";

export const REPORT_KEYS: ReportKey[] = ["brief", "weekly", "commercial", "climate", "food"];
export const PLAN_KEYS: ReportKey[] = ["pick", "tanks"];
export const TITLE: Record<ReportKey, string> = {
  brief: "Shift report",
  weekly: "Weekly yield",
  commercial: "Monthly commercial",
  climate: "Climate",
  food: "Food safety summary",
  pick: "Pick plan",
  tanks: "Tank plan",
};

/** Where a clickable thing goes: the twin (asset, zone, batch) or a workspace page. */
export type Go = { asset: string } | { zone: ZoneId | "SITE" } | { batch: string } | { page: PageId; param?: string };

export type Cell = string | { text: string; tone?: Tone; go?: Go };
export interface RowAction {
  label: string;
  /** Returns the id of the task it made, when it made one. */
  run: () => string | void;
  done?: boolean;
  doneLabel?: string;
  /** The task already covering this row: the button opens it instead of adding a second. */
  taskId?: string;
}
export interface Kpi {
  label: string;
  value: string;
  unit?: string;
  tone?: Tone;
  hint?: string;
}
export type Section =
  | { kind: "table"; title: string; columns: { label: string; right?: boolean }[]; rows: { cells: Cell[]; action?: RowAction }[]; empty: string }
  | { kind: "bars"; title: string; unit: string; bars: { label: string; value: number; compare?: number }[] }
  | { kind: "note"; title: string; body: string };
export interface Next {
  text: string;
  label: string;
  go?: Go;
  run?: () => void;
  select?: ReportKey;
}
export interface ReportDoc {
  id: ReportKey;
  title: string;
  lede: string;
  asOf: string;
  /** The one figure shown beside the title in the list. Defaults to the first KPI. */
  figure?: string;
  kpis: Kpi[];
  sections: Section[];
  next: Next;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const p2 = (n: number) => String(n).padStart(2, "0");
export const clock = (t: number) => {
  const d = new Date(t);
  return `${p2(d.getHours())}:${p2(d.getMinutes())}`;
};
export const num = (v: number, digits = 0) => v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
/** A percentage already in percent units (94.6 means 94.6 %). */
export const pct = (v: number, digits = 1) => `${v.toFixed(digits)} %`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const startOfDay = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** "Today, 14:00", "Tomorrow, 07:30", then the weekday up to two days out, then the day alone. */
export function whenLabel(t: number, now: number) {
  const diff = Math.round((startOfDay(t) - startOfDay(now)) / DAY);
  if (diff === 0) return `Today ${clock(t)}`;
  if (diff === 1) return `Tomorrow ${clock(t)}`;
  if (diff === -1) return `Yesterday ${clock(t)}`;
  if (diff > 1 && diff <= 2) return `${DOW[new Date(t).getDay()]} ${clock(t)}`;
  return longDay(t);
}

export const asOfLabel = (now: number) => `${longDay(now)} ${clock(now)}`;

const sevLabel = (s: string) => (s === "CRITICAL" ? "Critical" : s === "WARNING" ? "Watch" : "Info");
const SEV_RANK: Record<string, number> = { CRITICAL: 0, WARNING: 1, INFO: 2 };
const cleanTitle = (s: string) => s.replace(/\.$/, "");

/* ------------------------------------------------------------------ */
/* Reports                                                             */
/* ------------------------------------------------------------------ */

const WORDS = ["Nothing", "One thing", "Two things", "Three things", "Four things", "Five things"];

/**
 * What the app opens on: a one-minute read for whoever is coming on or checking in. What needs a decision
 * (with the button that takes it), what has happened since midnight, the harvest, the trucks and the work left.
 */
export function buildShiftReport(sim: SimState, now: number): ReportDoc {
  const k = sim.kpis;
  const paced = k.yieldPlanKg * paceShare(now);
  const vs = paced > 0 ? k.yieldTodayKg / paced - 1 : 0;
  const ahead = vs >= 0;
  const off = Math.round(Math.abs(vs) * 100);
  const today = startOfDay(now);

  // Only OPEN alerts need a person; RESOLVING ones are being checked by the twin.
  const open = sim.alerts.filter((a) => a.status === "OPEN").sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity]);
  const resolving = sim.alerts.filter((a) => a.status === "RESOLVING").length;
  const decide: { cells: Cell[]; action: RowAction }[] = open.slice(0, 6).map((a) => ({
    cells: [{ text: cleanTitle(a.title), go: { asset: a.assetId } }, { text: `${sevLabel(a.severity)}. ${a.recommendation.title}.`, tone: a.severity === "CRITICAL" ? "crit" : undefined }],
    action: { label: "Approve the fix", doneLabel: "Approved", run: () => twin().approveAlert(a.id) },
  }));
  const tankB = sim.assets["TANK-B"];
  if (tankB && (tankB.metrics.level?.value ?? 100) < LOW_TANK && !stockDeliveryAt(sim)) {
    const days = (stockOutAt(sim, now) - now) / DAY;
    decide.push({
      cells: [{ text: "Stock B is running low", go: { asset: "TANK-B" } }, `${days.toFixed(1)} days left. Order 12 m³ today.`],
      action: { label: "Place the order", doneLabel: "Ordered", run: () => twin().takeAction("reorder-stock-b", "Stock B ordered: 12 m³ of concentrate, delivery tomorrow 07:30.", "TANK-B") },
    });
  }
  const g2 = sim.cv.G2 ? summarise(Object.values(sim.cv.G2.plants), sim.cv.G2.crop) : undefined;
  const fly = g2?.pests.find((p) => p.kind === "Whitefly");
  if (g2 && fly && fly.plants / Math.max(1, g2.plants) > 0.05 && !sim.actions?.["release-encarsia-g2"]) {
    decide.push({
      cells: [{ text: "Whitefly is building in G2", go: { asset: "G2" } }, `On ${num(fly.plants)} plants. Release Encarsia in rows 2 to 6.`],
      action: { label: "Approve the release", doneLabel: "Approved", run: () => twin().takeAction("release-encarsia-g2", "Biological release approved: Encarsia formosa in G2 rows 2–6.", "G2") },
    });
  }

  const orders = ordersByDay(sim, now).filter((r) => r.dayLabel === "Today");
  const nextTruck = orders.find((r) => r.dueAt > now);
  const log = ops().decisions.filter((d) => d.at >= today && d.at <= now).sort((a, b) => a.at - b.at).slice(-8);
  const left = ops().tasks.filter((t) => t.status !== "done" && t.dueAt < today + DAY).sort((a, b) => a.dueAt - b.dueAt);
  const need = WORDS[decide.length] ?? `${decide.length} things`;
  const target = (id?: string): Go | undefined => (id && sim.assets[id] ? { asset: id } : undefined);

  return {
    id: "brief",
    title: TITLE.brief,
    asOf: asOfLabel(now),
    figure: decide.length ? `${decide.length} to decide` : "All clear",
    lede: `Harvest is ${off ? `${off} % ${ahead ? "ahead of" : "behind"} plan` : "on plan"}. ${need} ${decide.length > 1 ? "need" : "needs"} a decision${nextTruck ? `, and the next truck is due out at ${clock(nextTruck.dueAt)}` : ""}.`,
    kpis: [
      { label: "Harvest today", value: num(k.yieldTodayKg), unit: "kg", tone: ahead ? "neutral" : "warn", hint: `${num(paced)} kg planned by now` },
      { label: "Grade A", value: pct(k.gradeA), tone: k.gradeA < k.gradeATarget ? "warn" : "neutral", hint: `Target ${pct(k.gradeATarget)}` },
      { label: "On-time dispatch", value: pct(k.onTimeDispatch) },
      { label: "Trays per hour", value: num(k.traysPerHour) },
    ],
    sections: [
      {
        kind: "table",
        title: "Needs a decision",
        columns: [{ label: "What" }, { label: "Why, and what to do" }],
        rows: decide,
        empty: "Nothing needs a decision.",
      },
      ...(resolving ? [{ kind: "note" as const, title: "Being checked", body: `${plural(resolving, "fix", "fixes")} applied; the twin is checking the next readings.` }] : []),
      {
        kind: "table",
        title: "Since midnight",
        columns: [{ label: "Time" }, { label: "What happened" }, { label: "Who" }],
        rows: log.map((d) => {
          const go = target(d.target);
          return { cells: [clock(d.at), go ? { text: d.text, go } : d.text, personFirst(d.by)] };
        }),
        empty: "Nothing has been logged since midnight.",
      },
      { kind: "bars", title: "Harvest, last seven days (kg)", unit: "kg", bars: pastWeek(sim, now).map((d) => ({ label: d.label, value: Math.round(d.kg), compare: Math.round(d.plan) })) },
      {
        kind: "table",
        title: "Trucks today",
        columns: [{ label: "Customer" }, { label: "Truck" }, { label: "Cases", right: true }, { label: "Due", right: true }],
        rows: orders.map((r) => ({
          cells: [{ text: r.customer, go: { page: "dispatch", param: r.id } }, sim.assets[r.truckId] ? { text: r.truckId, go: { asset: r.truckId } } : r.truckId, num(r.cases), clock(r.dueAt)],
        })),
        empty: "No orders are due today.",
      },
      {
        kind: "table",
        title: "Still to do today",
        columns: [{ label: "Due" }, { label: "Task" }, { label: "Who" }, { label: "Status" }],
        rows: left.map((t) => {
          const late = t.status === "todo" && t.dueAt < now;
          return {
            cells: [t.dueAt < today ? whenLabel(t.dueAt, now) : clock(t.dueAt), { text: t.title, go: { page: "tasks", param: t.id } }, personFirst(t.assignee), { text: late ? "Late" : t.status === "doing" ? "Under way" : "To do", tone: late ? "warn" : undefined }],
          };
        }),
        empty: "Every task for today is done.",
      },
    ],
    next: { text: "See where all of this is on the campus.", label: "Open the twin", go: { zone: "SITE" } },
  };
}

function weekly(sim: SimState, now: number): ReportDoc {
  const k = sim.kpis;
  const past = pastWeek(sim, now);
  const kg = past.reduce((s, d) => s + d.kg, 0);
  const plan = past.reduce((s, d) => s + d.plan, 0);
  const share = plan > 0 ? (kg / plan) * 100 : 0;
  const fc = compartmentForecasts(sim);
  const ready = fc.reduce((s, c) => s + c.readyKg7d, 0);
  return {
    id: "weekly",
    title: TITLE.weekly,
    asOf: asOfLabel(now),
    lede: `The last seven days ran ${num(Math.abs(share - 100), 0)} % ${share >= 100 ? "above" : "below"} plan.`,
    kpis: [
      { label: "Harvested, last 7 days", value: num(kg), unit: "kg" },
      { label: "Plan, last 7 days", value: num(plan), unit: "kg" },
      { label: "Ready in 7 days", value: num(ready), unit: "kg" },
      { label: "Grade A", value: pct(k.gradeA), hint: `Target ${pct(k.gradeATarget)}` },
    ],
    sections: [
      {
        kind: "bars",
        title: "Harvest by day against plan (kg)",
        unit: "kg",
        bars: past.map((d) => ({ label: d.label, value: Math.round(d.kg), compare: Math.round(d.plan) })),
      },
      {
        kind: "table",
        title: "Ready to pick, by compartment",
        columns: [{ label: "Compartment" }, { label: "Crop" }, { label: "Ready in 7 days (kg)", right: true }, { label: "Fruit on the plants", right: true }],
        rows: fc.map((c) => {
          const comp = sim.cv[c.id];
          const s = summarise(Object.values(comp.plants), comp.crop);
          return { cells: [{ text: c.id, go: { asset: c.id } }, comp.crop === "CUCUMBER" ? "Mini cucumber" : "Tomato", num(c.readyKg7d), num(s.fruits)] };
        }),
        empty: "No compartments reported.",
      },
    ],
    next: { text: "Pick the rows with the most ready fruit first.", label: "Open the pick plan", select: "pick" },
  };
}

function commercial(sim: SimState, now: number): ReportDoc {
  const k = sim.kpis;
  const dom = new Date(now).getDate();
  const paced = k.yieldPlanKg * paceShare(now);
  // Month to date: each past day as the timeline shows it, today as picked so far against today's pace.
  const bars = Array.from({ length: dom }, (_, i) => {
    const off = i + 1 - dom;
    const isToday = off === 0;
    return { label: String(i + 1), value: Math.round(isToday ? k.yieldTodayKg : dayYieldKg(sim, off)), compare: Math.round(isToday ? paced : k.yieldPlanKg) };
  });
  const mtd = bars.reduce((s, b) => s + b.value, 0);
  const planToDate = k.yieldPlanKg * (dom - 1) + paced;
  const share = planToDate > 0 ? (mtd / planToDate) * 100 : 0;
  const orders = ordersByDay(sim, now);
  const cases = orders.reduce((s, r) => s + r.cases, 0);
  return {
    id: "commercial",
    title: TITLE.commercial,
    asOf: asOfLabel(now),
    lede: `Harvest this month is ${num(Math.abs(share - 100), 0)} % ${share >= 100 ? "ahead of" : "behind"} plan so far.`,
    kpis: [
      { label: "Harvested this month", value: num(mtd), unit: "kg" },
      { label: "Plan to date", value: num(planToDate), unit: "kg" },
      { label: "Orders on the books", value: num(orders.length), hint: `${num(cases)} cases` },
      { label: "On-time dispatch", value: pct(k.onTimeDispatch) },
    ],
    sections: [
      { kind: "bars", title: "Harvest by day this month (kg)", unit: "kg", bars },
      {
        kind: "table",
        title: "Orders",
        columns: [{ label: "Customer" }, { label: "Truck" }, { label: "Cases", right: true }, { label: "Forecast (kg)", right: true }, { label: "Due" }],
        rows: orders.map((r) => ({
          cells: [{ text: r.customer, go: { page: "dispatch", param: r.id } }, sim.assets[r.truckId] ? { text: r.truckId, go: { asset: r.truckId } } : r.truckId, num(r.cases), num(r.forecastKg), `${r.dayLabel} ${clock(r.dueAt)}`],
        })),
        empty: "No orders are booked.",
      },
    ],
    next: { text: "Check each truck's load against its due time.", label: "Open orders and trucks", go: { page: "dispatch" } },
  };
}

const CLIMATE_SPACES = ["V1", "V2", "G1", "G2", "G3"];
const CLIMATE_COLS: { key: "temp" | "rh" | "vpd" | "co2"; label: string }[] = [
  { key: "temp", label: "Air temp (°C)" },
  { key: "rh", label: "Humidity (%)" },
  { key: "vpd", label: "VPD (kPa)" },
  { key: "co2", label: "CO₂ (ppm)" },
];

function climate(sim: SimState, now: number): ReportDoc {
  const spaces = CLIMATE_SPACES.map((id) => sim.assets[id]).filter((a): a is Asset => !!a);
  const outs: { id: string; name: string; label: string }[] = [];
  let inBand = 0;
  const rows = spaces.map((a) => {
    let bad = false;
    const cells: Cell[] = [{ text: a.name, go: { asset: a.id } }];
    for (const c of CLIMATE_COLS) {
      const m = a.metrics[c.key];
      if (!m) {
        cells.push("");
        continue;
      }
      const out = m.value < m.low || m.value > m.high;
      if (out) {
        bad = true;
        outs.push({ id: a.id, name: a.name, label: `${c.label.split(" (")[0]} ${m.value.toFixed(m.precision)}` });
      }
      cells.push({ text: m.value.toFixed(m.precision), tone: out ? "crit" : undefined });
    }
    if (!bad) inBand++;
    return { cells };
  });
  const first = outs[0];
  return {
    id: "climate",
    title: TITLE.climate,
    asOf: asOfLabel(now),
    lede: first ? `${plural(outs.length, "reading")} outside the band, in ${[...new Set(outs.map((o) => o.name))].join(" and ")}.` : "Nothing has drifted out of its band.",
    kpis: [
      { label: "Spaces in band", value: `${inBand} of ${spaces.length}`, tone: inBand < spaces.length ? "warn" : "neutral" },
      { label: "Readings out of band", value: num(outs.length), tone: outs.length ? "crit" : "neutral" },
    ],
    sections: [
      {
        kind: "table",
        title: "Readings now",
        columns: [{ label: "Space" }, ...CLIMATE_COLS.map((c) => ({ label: c.label, right: true }))],
        rows,
        empty: "No climate readings.",
      },
    ],
    next: first
      ? { text: `${first.label} is outside its band in ${first.name}.`, label: `Show ${first.id} in the twin`, go: { asset: first.id } }
      : { text: "Nothing to do. Check the recipes if the day's setpoints change.", label: "Open climate recipes", go: { page: "recipes" } },
  };
}

function food(sim: SimState, now: number): ReportDoc {
  const checks = buildChecks(sim, now);
  const overdue = checks.filter((c) => c.state === "overdue").length;
  const due = checks.filter((c) => c.state === "due").length;
  const ok = checks.filter((c) => c.state === "ok").length;
  const holds = Object.values(useHolds.getState().holds);
  const flagged = checks.filter((c) => c.state !== "ok").sort((a, b) => (a.state === b.state ? 0 : a.state === "overdue" ? -1 : 1));
  // An open task first; failing that a finished one, so a check already dealt with is not offered again.
  const taskFor = (want: { title: string; target?: string }) => openTaskLike(want) ?? ops().tasks.find((t) => t.title === want.title && t.target === want.target);
  const anyNote = flagged.some((c) => !!c.note);
  return {
    id: "food",
    title: TITLE.food,
    asOf: asOfLabel(now),
    figure: `${overdue} overdue`,
    lede: overdue ? "Start with the overdue checks. Each one can become a task." : due ? "Some checks fall due today." : "Every check is in order.",
    kpis: [
      { label: "Overdue", value: num(overdue), tone: overdue ? "crit" : "neutral" },
      { label: "Due today", value: num(due), tone: due ? "warn" : "neutral" },
      { label: "Checks in order", value: `${ok} of ${checks.length}` },
      { label: "Batches on hold", value: num(holds.length), tone: holds.length ? "warn" : "neutral" },
    ],
    sections: [
      {
        kind: "table",
        title: "Checks to look at",
        columns: anyNote ? [{ label: "Check" }, { label: "Reading" }, { label: "Note" }] : [{ label: "Check" }, { label: "Reading" }],
        rows: flagged.map((c) => ({
          cells: anyNote ? [{ text: c.title, go: { asset: c.asset } }, c.value, c.note ?? ""] : [{ text: c.title, go: { asset: c.asset } }, c.value],
          action: c.task ? { label: "Add task", taskId: taskFor(c.task)?.id, run: () => ops().addTask(c.task!) } : undefined,
        })),
        empty: "No checks need a look.",
      },
      {
        kind: "table",
        title: "Batches on hold",
        columns: [{ label: "Batch" }, { label: "Reason" }, { label: "Since" }],
        rows: holds.map((h) => ({ cells: [{ text: h.code, go: { page: "crops", param: h.batchId } }, h.reason, whenLabel(h.since, now)] })),
        empty: "No batches are on hold.",
      },
    ],
    next: { text: overdue ? `Clear the ${plural(overdue, "overdue check", "overdue checks")} before the next dispatch.` : "Nothing overdue. Check the next swab result.", label: "Open food safety", go: { page: "safety" } },
  };
}

/** Rows and compartments: the pick plan works from what the camera rails saw on their last passes. */
function pick(sim: SimState, now: number): ReportDoc {
  const rows: { row: string; target: string; ready: number; fruit: number; pests: string; pestPlants: number }[] = [];
  let ready = 0, fruit = 0, pestPlants = 0;
  const pestByKind = new Map<string, { comp: string; plants: number; worst: string; kind: string }>();
  for (const id of ["G1", "G2", "G3"]) {
    const comp = sim.cv[id];
    if (!comp) continue;
    const all = summarise(Object.values(comp.plants), comp.crop);
    ready += all.readyKg7d;
    fruit += all.fruits;
    pestPlants += all.pestPlants;
    for (const p of all.pests) {
      const key = `${id}:${p.kind}`;
      pestByKind.set(key, { comp: id, plants: p.plants, worst: p.worstRow, kind: p.kind });
    }
    for (const row of comp.rows) {
      const plants = row.plantIds.map((pid) => comp.plants[pid]).filter((p): p is Plant => !!p);
      const s = summarise(plants, comp.crop);
      rows.push({
        row: row.id,
        target: sim.assets[row.id] ? row.id : id,
        ready: s.readyKg7d,
        fruit: s.fruits,
        pests: s.pests.map((p) => p.kind.toLowerCase()).join(", "),
        pestPlants: s.pestPlants,
      });
    }
  }
  const top = rows.filter((r) => r.ready > 0).sort((a, b) => b.ready - a.ready).slice(0, 6);
  const first = top[0];
  const hasPests = top.some((r) => !!r.pests);
  return {
    id: "pick",
    title: TITLE.pick,
    asOf: asOfLabel(now),
    lede: first ? `Start with ${first.row}${first.pestPlants ? ", then scout before picking the next rows" : ""}.` : "No fruit is at pick size yet.",
    kpis: [
      { label: "Ready in 7 days", value: num(ready), unit: "kg" },
      { label: "Fruit on the plants", value: num(fruit) },
      { label: "Plants with pests", value: num(pestPlants), tone: pestPlants ? "warn" : "neutral", hint: pestPlants ? "Scout before picking" : undefined },
    ],
    sections: [
      {
        kind: "table",
        title: "Rows to pick first",
        columns: hasPests
          ? [{ label: "Row" }, { label: "Ready in 7 days (kg)", right: true }, { label: "Fruit", right: true }, { label: "Pests" }]
          : [{ label: "Row" }, { label: "Ready in 7 days (kg)", right: true }, { label: "Fruit", right: true }],
        rows: top.map((r) => ({ cells: hasPests ? [{ text: r.row, go: { asset: r.target } }, num(r.ready), num(r.fruit), r.pests] : [{ text: r.row, go: { asset: r.target } }, num(r.ready), num(r.fruit)] })),
        empty: "No rows have fruit at pick size.",
      },
      {
        kind: "table",
        title: "Scout before picking",
        columns: [{ label: "Pest" }, { label: "Compartment" }, { label: "Plants", right: true }, { label: "Worst row" }],
        rows: [...pestByKind.values()].map((p) => ({ cells: [p.kind.toLowerCase(), { text: p.comp, go: { asset: p.comp } }, num(p.plants), { text: p.worst, go: { asset: sim.assets[p.worst] ? p.worst : p.comp } }] })),
        empty: "No pest pressure in the glasshouse.",
      },
    ],
    next: first
      ? { text: `${num(first.ready)} kg is ready in 7 days on that row.`, label: "Show the row in the twin", go: { asset: first.target } }
      : { text: "Check the next camera pass.", label: "Open pests and scouting", go: { page: "ipm" } },
  };
}

const LOW_TANK = 40;

/** The tanks the Water page lists. The report counts the same ones. */
const WATER_TANKS = ["RAIN-01", "TANK-A", "TANK-B", "TANK-ACID", "MIX-01", "DRAIN-01"];

function tanks(sim: SimState, now: number): ReportDoc {
  const all = WATER_TANKS.map((id) => sim.assets[id]).filter((a): a is Asset => !!a?.metrics.level);
  const low = all.filter((t) => t.metrics.level!.value < LOW_TANK).sort((a, b) => a.metrics.level!.value - b.metrics.level!.value);
  const delivery = stockDeliveryAt(sim);
  // The twin's draw model exists for Stock B only: days left and the run-out time are stated for it alone.
  const b = sim.assets["TANK-B"];
  const days = b ? (stockOutAt(sim, now) - now) / DAY : 0;
  const bLevel = b?.metrics.level?.value ?? 0;
  const lede = !low.length
    ? `Every tank is above ${LOW_TANK} %.`
    : delivery
      ? stockOutAt(sim, now) > delivery
        ? "Stock B is on order and lands before it runs dry."
        : "Stock B is on order, but lands after it runs dry."
      : "Stock B is the one tank under 40 %, and it has no order yet.";
  return {
    id: "tanks",
    title: TITLE.tanks,
    asOf: asOfLabel(now),
    lede,
    kpis: [
      { label: "Stock B level", value: b ? bLevel.toFixed(b.metrics.level!.precision) : "", unit: "%", tone: bLevel < LOW_TANK ? "warn" : "neutral" },
      { label: "Days left at today's draw", value: b ? days.toFixed(1) : "", unit: b ? "days" : undefined, tone: b && !delivery && days < 4 ? "crit" : "neutral" },
      { label: "Delivery", value: delivery ? whenLabel(delivery, now) : "Not ordered", tone: delivery ? "neutral" : "warn" },
    ],
    sections: [
      {
        kind: "table",
        title: `Tanks under ${LOW_TANK} %`,
        columns: [{ label: "Tank" }, { label: "Level (%)", right: true }, { label: "Days left", right: true }],
        rows: low.map((t) => {
          const isB = t.id === "TANK-B";
          return {
            cells: [{ text: t.name, go: { asset: t.id } }, num(t.metrics.level!.value, t.metrics.level!.precision), isB ? num(days, 1) : ""],
          };
        }),
        empty: `No tank is under ${LOW_TANK} %.`,
      },
      ...(all.length - low.length > 0 ? [{ kind: "note" as const, title: "Other tanks", body: `The other ${plural(all.length - low.length, "tank")} ${all.length - low.length === 1 ? "is" : "are"} above ${LOW_TANK} %.` }] : []),
    ],
    next: b && !delivery && bLevel < LOW_TANK
      ? { text: "Order 12 m³ today to keep the dosers running.", label: "Place the order", run: () => twin().takeAction("reorder-stock-b", "Stock B ordered: 12 m³ of concentrate, delivery tomorrow 07:30.", "TANK-B") }
      : b && delivery
        ? { text: "The forecast on the time bar shows Stock B refilled.", label: "Show Stock B in the twin", go: { asset: "TANK-B" } }
        : { text: "No tank needs an order.", label: "Open water and feed", go: { page: "irrigation" } },
  };
}

export function buildReports(sim: SimState, now: number): Record<ReportKey, ReportDoc> {
  return {
    brief: buildShiftReport(sim, now),
    weekly: weekly(sim, now),
    commercial: commercial(sim, now),
    climate: climate(sim, now),
    food: food(sim, now),
    pick: pick(sim, now),
    tanks: tanks(sim, now),
  };
}

/* ------------------------------------------------------------------ */
/* CSV and print                                                       */
/* ------------------------------------------------------------------ */

const cellText = (c: Cell) => (typeof c === "string" ? c : c.text);

/** Rows for the CSV download: the figures, then each table and bar series, as they appear on the page. */
export function reportCsv(doc: ReportDoc): (string | number)[][] {
  const out: (string | number)[][] = [[doc.title], ["As of", doc.asOf], [], ["Measure", "Value", "Unit"], ...doc.kpis.map((k) => [k.label, k.value, k.unit ?? ""]), []];
  for (const s of doc.sections) {
    if (s.kind === "table") {
      out.push([s.title], s.columns.map((c) => c.label));
      if (!s.rows.length) out.push([s.empty]);
      for (const r of s.rows) out.push(r.cells.map(cellText));
      out.push([]);
    } else if (s.kind === "bars") {
      out.push([s.title], ["Day", `Harvested (${s.unit})`, `Plan (${s.unit})`]);
      for (const b of s.bars) out.push([b.label, b.value, b.compare ?? ""]);
      out.push([]);
    } else {
      out.push([s.title, s.body], []);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Schedules                                                           */
/* ------------------------------------------------------------------ */

export type RoleKey = "grower" | "manager";
export const ROLE_LABEL: Record<RoleKey, string> = { grower: "Head grower", manager: "Facility manager" };

export interface Schedule {
  id: "brief" | "weekly" | "commercial";
  name: string;
  /** "Every day", "Weekly" or "Monthly". */
  cadence: "daily" | "weekly" | "monthly";
  on: boolean;
  /** HH:MM, local time. */
  time: string;
  /** Weekly: 0 (Sunday) to 6. Monthly: day of month, 1 to 28. */
  day: number;
  roles: RoleKey[];
}

export const DEFAULT_SCHEDULES: Schedule[] = [
  { id: "brief", name: "Shift report", cadence: "daily", on: true, time: "06:00", day: 1, roles: ["grower", "manager"] },
  { id: "weekly", name: "Weekly yield", cadence: "weekly", on: true, time: "07:00", day: 1, roles: ["grower"] },
  { id: "commercial", name: "Monthly commercial", cadence: "monthly", on: false, time: "08:00", day: 1, roles: ["manager"] },
];

const SCHEDULE_KEY = "luna.studio.reportSchedules.v1";

export function loadSchedules(): Schedule[] {
  try {
    const raw = globalThis.localStorage?.getItem(SCHEDULE_KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<Schedule>[]) : [];
    return DEFAULT_SCHEDULES.map((d) => {
      const s = Array.isArray(saved) ? saved.find((x) => x?.id === d.id) : undefined;
      if (!s) return d;
      return {
        ...d,
        on: typeof s.on === "boolean" ? s.on : d.on,
        time: typeof s.time === "string" && /^\d{2}:\d{2}$/.test(s.time) ? s.time : d.time,
        day: typeof s.day === "number" ? s.day : d.day,
        roles: Array.isArray(s.roles) ? (s.roles.filter((r): r is RoleKey => r === "grower" || r === "manager")) : d.roles,
      };
    });
  } catch {
    return DEFAULT_SCHEDULES;
  }
}

export function saveSchedules(list: Schedule[]) {
  try {
    globalThis.localStorage?.setItem(SCHEDULE_KEY, JSON.stringify(list));
  } catch {
    /* private mode: the schedule lasts for this page only */
  }
}

/** The next time a schedule goes out after `now`, or NaN if it is off or never falls in the next two months. */
export function nextRun(s: Schedule, now: number): number {
  if (!s.on) return NaN;
  const [hh, mm] = s.time.split(":").map(Number);
  const base = new Date(now);
  for (let i = 0; i <= 62; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, hh, mm, 0, 0);
    if (d.getTime() <= now) continue;
    if (s.cadence === "weekly" && d.getDay() !== s.day) continue;
    if (s.cadence === "monthly" && d.getDate() !== s.day) continue;
    return d.getTime();
  }
  return NaN;
}
