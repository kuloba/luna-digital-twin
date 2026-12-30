import { batchLifeEvents, germinationAt, germinationPct } from "@/sim/forecast-focus";
import { STAGES, type Batch, type StageKey } from "@/sim/types";
import { formatKg, formatNumber } from "@/lib/format";
import { clockNow } from "@/lib/clock";
import { planKg } from "./crops";

/*
 * How a batch is doing against its baseline, stage by stage, on one scale:
 * the output the batch is heading for, in % above or below plan.
 *
 *   Seeding      share of seeds up, against the germination target
 *   Cultivation  forecast kg, against the season plan
 *   Harvest      the same forecast, projected until it is cut
 *   Quality      Grade A kg, against the plan at the Grade A target
 *   Cold chain   carries the Grade A result to the truck
 *
 * Forecast, plan, Grade A and germination are the figures the rest of the app
 * shows. The shape of the line between them is drawn from the batch's recorded
 * events, since the simulation keeps no daily forecast history.
 *
 * Position along the batch is `x`: stage index + share of that stage (0 to 5),
 * so a three-hour harvest is as readable as a 290-day cultivation.
 */

export const GERMINATION_BASE = 95;
const DAY = 86_400_000;
const CULT = 1;
const HARV = 2;
const QUAL = 3;

/** What the cameras or the crew measure in cultivation, where the batch's headline quotes it. */
const GROWTH: Record<string, string> = {
  "TOM-1092": "6.8 trusses a plant, baseline 7.1",
  "TOM-1088": "132 g a fruit, baseline 128 g",
  "BAS-1131": "Half a day ahead, canopy 88 %",
};

export type Tone = "ahead" | "level" | "behind";
/** Within 1 % reads as on baseline. The same 2 % that the batch page calls behind plan turns amber. */
export const AHEAD = 1;
export const BEHIND = -2;
export const toneOf = (d: number): Tone => (d >= AHEAD ? "ahead" : d <= BEHIND ? "behind" : "level");
export const deltaText = (d: number) => (Math.abs(d) < 1 ? "On baseline" : `${formatNumber(Math.abs(d), 1)} % ${d > 0 ? "above" : "below"} baseline`);
export const signed = (d: number) => `${d > 0.05 ? "+" : d < -0.05 ? "−" : ""}${formatNumber(Math.abs(d), 1)} %`;

/** Grade A against its target, in points. */
const gradeGap = (d: number, target: number) => (Math.abs(d) < 0.05 ? `On the ${target} % target` : `${formatNumber(Math.abs(d), 1)} points ${d > 0 ? "above" : "below"} the ${target} % target`);

export interface StageResult {
  stage: StageKey;
  status: "DONE" | "ACTIVE" | "PLANNED";
  /** The line that is read first. */
  main: string;
  /** What it is measured by, and its baseline. */
  detail: string;
  /** Where its dot sits. */
  x: number;
  delta: number;
  tone: Tone;
  /** The detail is a reading that is out of range now. */
  alarm?: "warn" | "crit";
  /** Nothing measured yet: the figure is a projection. */
  projected: boolean;
}

export interface BaselineView {
  now: number;
  /** % above or below baseline at x. */
  at: (x: number) => number;
  /** Half-width of the likely range at x, in points. Zero for what has been measured. */
  spread: (x: number) => number;
  stages: StageResult[];
  /** Recorded trouble that has already happened, on the line. */
  events: { id: string; x: number; title: string; note: string }[];
  /** The scale's ends in %: always either side of the baseline, no wider than the line and its range need. */
  top: number;
  bottom: number;
  dateAt: (x: number) => number;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * `b` is the batch at the moment shown; `live` is the same batch now. They
 * differ when the time bar is moved: the line keeps its shape and only the
 * split between measured and projected moves. `room` is the cold room the batch
 * is held in, or will be.
 */
export function baselineView(b: Batch, live: Batch, gradeTarget: number, room?: { name: string; temp: number; target: number; alarm?: "warn" | "crit" }): BaselineView {
  const idx = (x: Batch) => STAGES.findIndex((s) => s.key === x.stage);
  const plan = planKg(b);
  const planA = plan * (gradeTarget / 100);
  const kgA = b.forecastKg * b.gradeA;
  const germ = germinationPct(b.code);
  const seedD = (germ / GERMINATION_BASE - 1) * 100;
  const yieldD = (b.forecastKg / plan - 1) * 100;
  const gradeD = (kgA / planA - 1) * 100;

  const span = (i: number) => [Date.parse(b.route[i].enteredAt), Date.parse(b.route[i].exitedAt)] as const;
  const dateAt = (x: number) => {
    const i = Math.min(4, Math.floor(x));
    const [t0, t1] = span(i);
    return lerp(t0, t1, clamp(x - i));
  };

  // Trouble in cultivation dents the line where it happened, then the crop recovers most of it.
  const wall = clockNow();
  const [c0, c1] = span(CULT);
  const now = idx(b) + b.stageProgress;
  const germAt = germinationAt(b);
  const liveNow = idx(live) + live.stageProgress;
  const issues = batchLifeEvents(b, wall)
    .filter((e) => e.severity !== "INFO")
    .map((e) => ({ id: e.id, title: e.title, note: e.note, x: CULT + (wall + e.d * DAY - c0) / Math.max(1, c1 - c0) }))
    .filter((e) => e.x > CULT && e.x < Math.min(HARV, liveNow));

  /** Where the live forecast was made: the line reaches it there and holds it until harvest. */
  const known = clamp(liveNow - CULT, 0, 1);
  const at = (x: number) => {
    if (x <= CULT) return seedD * ease(clamp(x / germAt));
    if (x <= HARV) {
      const u = x - CULT;
      if (known <= 0) return lerp(seedD, yieldD, ease(u));
      if (u >= known) return yieldD;
      const back = ease(clamp((known - u) / Math.min(0.12, known)));
      const dent = issues.reduce((n, e) => {
        const d = x - e.x;
        return n + (d < -0.02 ? 0 : d < 0.03 ? ease((d + 0.02) / 0.05) : Math.exp(-(d - 0.03) / 0.06));
      }, 0);
      return lerp(seedD, yieldD, ease(u / known)) - Math.min(1.5, dent) * 1.1 * back;
    }
    if (x <= QUAL) return yieldD;
    return lerp(yieldD, gradeD, ease(clamp((x - QUAL) / 0.5)));
  };

  // The range opens from now and is widest at harvest; the less of the cycle is behind us, the wider.
  const growing = now < HARV;
  const left = growing ? 1 - clamp(b.cycleDay / Math.max(1, b.cycleDays)) : 0;
  const reach = growing ? 1.2 + left * 5 : now < QUAL + 0.5 ? 0.8 : 0;
  const end = growing ? HARV : now + 0.3;
  const spread = (x: number) => (x <= now ? 0 : reach * Math.sqrt(clamp((x - now) / Math.max(0.05, end - now))));

  const kgDiff = (d: number, of: string) => (Math.abs(d) < 0.5 ? `Matches ${of}` : `${formatKg(Math.abs(d))} ${d > 0 ? "above" : "below"} ${of}`);
  const low = b.forecastKg - (plan * reach) / 100;
  const high = b.forecastKg + (plan * reach) / 100;

  const stages = STAGES.map((s, i): StageResult => {
    const status = b.route[i].status;
    const base = { stage: s.key, status };
    const active = status === "ACTIVE";
    if (i === 0) {
      const counted = now >= germAt;
      const x = active && counted ? now : 0.5;
      return { ...base, x, delta: counted ? seedD : 0, tone: counted ? toneOf(seedD) : "level", projected: !counted, main: counted ? deltaText(seedD) : "Not counted yet", detail: counted ? `${formatNumber(germ, 1)} % germinated, baseline ${GERMINATION_BASE} %` : `Baseline ${GERMINATION_BASE} % germinated` };
    }
    if (i === CULT) {
      const x = active ? now : status === "DONE" ? 1.92 : 1.5;
      const d = at(x);
      // the headline's reading is today's, so it is only quoted when today is what is shown
      const reading = active && Math.abs(now - liveNow) < 0.005 ? GROWTH[b.code] : undefined;
      const per = (kg: number) => `${formatNumber((kg / b.plants) * 1000, b.plants > 20_000 ? 1 : 0)} g`;
      const heavy = plan / b.plants >= 1;
      const weight = heavy
        ? `${formatNumber(b.forecastKg / b.plants, 2)} kg a plant, baseline ${formatNumber(plan / b.plants, 2)} kg`
        : `${per(b.forecastKg)} a plant, baseline ${per(plan)}`;
      return { ...base, x, delta: d, tone: toneOf(d), projected: status === "PLANNED", main: status === "PLANNED" ? "Not started" : deltaText(d), detail: reading ?? weight };
    }
    if (i === HARV) {
      const cut = status === "DONE";
      return {
        ...base, x: active ? now : 2.5, delta: yieldD, tone: toneOf(yieldD), projected: !cut,
        main: `${formatNumber(b.forecastKg)} kg ${cut ? "cut" : "projected"}`,
        detail: growing ? plan < 2000 ? `Likely ${formatNumber(low)} to ${formatNumber(high)}, baseline ${formatNumber(plan)}` : `Likely ${formatNumber(low / 1000, 1)} to ${formatNumber(high / 1000, 1)} t, baseline ${formatNumber(plan / 1000, 1)}` : kgDiff(b.forecastKg - plan, "baseline"),
      };
    }
    if (i === QUAL) {
      const graded = status === "DONE";
      return { ...base, x: active ? now : 3.5, delta: active ? at(now) : gradeD, tone: toneOf(gradeD), projected: !graded, main: `${formatNumber(b.gradeA * 100, 1)} % Grade A`, detail: gradeGap(b.gradeA * 100 - gradeTarget, gradeTarget) };
    }
    // the customer and truck are in the batch's header, so this is about the cold itself
    const cold = !room ? "No cold room yet" : active ? `${room.name} at ${formatNumber(room.temp, 1)} °C, target ${formatNumber(room.target, 1)} °C` : `${room.name}, target ${formatNumber(room.target, 1)} °C`;
    return { ...base, x: active ? now : 4.5, delta: gradeD, tone: toneOf(gradeD), projected: status !== "DONE", main: `${formatNumber(kgA)} kg to ship`, detail: cold, alarm: active ? room?.alarm : undefined };
  });

  let top = 2;
  let bottom = -2;
  for (let x = 0; x <= 5; x += 0.05) {
    top = Math.max(top, at(x) + spread(x));
    bottom = Math.min(bottom, at(x) - spread(x));
  }
  return { now, at, spread, stages, events: issues.filter((e) => e.x < now), top: Math.ceil(top + 0.2), bottom: Math.floor(bottom - 0.2), dateAt };
}
