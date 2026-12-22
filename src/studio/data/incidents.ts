import { formatClock } from "@/lib/format";
import { clockNow } from "@/lib/clock";
import { fmtTime, timelineEvents, travel } from "@/sim/timetravel";
import type { Alert, Metric, MetricKey, SimState, ZoneId } from "@/sim/types";

/**
 * Every alert the facility raised, as one list: alerts open now, alerts being
 * brought back in band, and the ones from the last seven days (today's closed
 * alerts plus the scripted past incidents the time bar can replay).
 */

export const DAY_MS = 86_400_000;
const ONE_HOUR_MS = 3_600_000;
const HISTORY_STEP_MS = 90_000;

export type IncidentStatus = "open" | "recovering" | "resolved";

export interface Incident {
  /** Alert id, or the event id for a past incident. The page's param names one of these. */
  key: string;
  past: boolean;
  status: IncidentStatus;
  severity: Alert["severity"];
  title: string;
  /** What happened, as one sentence. */
  summary: string;
  /** The rest of the alert text: why it happened. */
  cause: string;
  assetId: string;
  place: string;
  zoneId: ZoneId;
  batchIds: string[];
  metricKey?: MetricKey;
  noticedAt: number;
  /** When the reading was back in band. Only for resolved incidents. */
  backAt?: number;
  /** Who approved the fix, or who owns it while it waits. */
  actionBy: string;
  fix: string;
  steps: string[];
  /** Someone has approved the fix. */
  acted: boolean;
  /** What was checked once it was back in band. */
  check: string;
  /** Procedure from the Procedures page that matches this kind of alert. */
  sopId?: string;
  /** Days from now of the moment the time bar can show, if this moment can be replayed. */
  replayDays?: number;
  /** Days from now of the worst moment (past incidents only): where the chart is drawn. */
  peakDays?: number;
}

/** Procedure for each kind of alert, by incident id. Only where the procedure really covers the alert. */
const SOP_FOR: Record<string, string> = {
  "vpd-v2": "sop-vpd-high",
  "ec-b04": "sop-dosing-calibrate",
  "amr-08": "sop-amr-battery",
  "cr2-door": "sop-cold-door-alarm",
  "h-cr2-door": "sop-cold-door-alarm",
};

const firstSentenceEnd = (s: string) => {
  const i = s.search(/\. [A-Z]/);
  return i < 0 ? -1 : i + 1;
};
export const firstSentence = (s: string) => {
  const i = firstSentenceEnd(s);
  return i < 0 ? s : s.slice(0, i);
};
const restOf = (s: string) => {
  const i = firstSentenceEnd(s);
  return i < 0 ? "" : s.slice(i + 1).trim();
};

/** The alert texts use dashes between a reading and its meaning; the page uses a colon instead. */
const clean = (s: string) => s.replace(/ — /g, ": ");

const statusOf = (a: Alert): IncidentStatus => (a.status === "RESOLVED" ? "resolved" : a.status === "RESOLVING" ? "recovering" : "open");

/** Whole days from now to the calendar day of `at` (0 = today, -1 = yesterday). */
export function dayOffset(at: number, now: number) {
  const a = new Date(at);
  const n = new Date(now);
  a.setHours(0, 0, 0, 0);
  n.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - n.getTime()) / DAY_MS);
}

const fmtDay = (at: number) => new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/** "Today 13:12", "Yesterday 09:40", "Sat 19 Dec 13:12" inside two days, and the day alone further back. */
export function whenLabel(at: number, now: number) {
  const off = dayOffset(at, now);
  if (off === 0) return `Today ${fmtTime(at)}`;
  if (off === -1) return `Yesterday ${fmtTime(at)}`;
  if (off === -2) return `${fmtDay(at)} ${fmtTime(at)}`;
  return fmtDay(at);
}

/** Minutes as the page says them: "42 min", "2 h", "3 h 10 min". */
export function durationLabel(minutes: number) {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

function fromAlert(alert: Alert, sim: SimState): Incident {
  const status = statusOf(alert);
  const asset = sim.assets[alert.assetId];
  const replayDays = (alert.createdAt - clockNow()) / DAY_MS;
  return {
    key: alert.id,
    past: false,
    status,
    severity: alert.severity,
    title: clean(alert.title),
    summary: clean(firstSentence(alert.detail)),
    cause: clean(restOf(alert.detail)),
    assetId: alert.assetId,
    place: asset?.name ?? alert.assetId,
    zoneId: alert.zoneId,
    batchIds: alert.batchIds,
    metricKey: alert.metricKey,
    noticedAt: alert.createdAt,
    backAt: status === "resolved" ? alert.resolvedAt : undefined,
    actionBy: alert.approvedBy ?? alert.recommendation.owner,
    fix: clean(alert.recommendation.title),
    steps: alert.recommendation.steps,
    acted: status !== "open",
    check: clean(alert.verification ?? ""),
    sopId: SOP_FOR[alert.incidentId],
    replayDays: replayDays <= -0.02 && replayDays >= -14 ? replayDays : undefined,
  };
}

/** Past incidents from the time bar's scripts: each one's own alert, as the twin built it at the moment it ended. */
function past(sim: SimState, now: number): Incident[] {
  const out: Incident[] = [];
  for (const ev of timelineEvents(sim, now)) {
    if (ev.kind !== "history" || ev.end < -7) continue;
    const view = travel(sim, ev.end + 60_000 / DAY_MS, now);
    const alert = view.alerts.find((a) => a.id === ev.id);
    if (!alert) continue;
    const place = sim.assets[alert.assetId]?.name ?? alert.assetId;
    out.push({
      key: ev.id,
      past: true,
      status: "resolved",
      severity: alert.severity,
      title: clean(alert.title),
      summary: clean(firstSentence(alert.detail)),
      cause: clean(restOf(alert.detail)),
      assetId: alert.assetId,
      place,
      zoneId: alert.zoneId,
      batchIds: alert.batchIds,
      metricKey: alert.metricKey,
      noticedAt: alert.createdAt,
      backAt: alert.resolvedAt,
      actionBy: alert.approvedBy ?? alert.recommendation.owner,
      fix: clean(alert.recommendation.title),
      steps: alert.recommendation.steps,
      acted: true,
      check: clean(alert.verification ?? ""),
      sopId: SOP_FOR[ev.id],
      replayDays: ev.peak,
      peakDays: ev.peak,
    });
  }
  return out;
}

/** Every alert the list shows, newest first within each group. */
export function incidentsFor(sim: SimState, now: number): Incident[] {
  const current = sim.alerts.map((a) => fromAlert(a, sim));
  const all = [...current, ...past(sim, now)];
  return all.sort((a, b) => b.noticedAt - a.noticedAt);
}

/** Median minutes from noticed to back in band, over every resolved incident. Undefined when none has closed. */
export function typicalRecoveryMin(list: Incident[]): number | undefined {
  const mins = list.filter((i) => i.backAt != null).map((i) => (i.backAt! - i.noticedAt) / 60_000).sort((a, b) => a - b);
  if (!mins.length) return undefined;
  const mid = Math.floor(mins.length / 2);
  return mins.length % 2 ? mins[mid] : (mins[mid - 1] + mins[mid]) / 2;
}

/**
 * The metric over the time of an incident, with its band. Live readings are the last 90 seconds the twin keeps. Past ones run from an
 * hour before the alert was noticed to an hour after it was back in band, read from the time bar's own history (travel), with the
 * noticed and back-in-band times as `from`/`to` for the markers.
 */
export interface IncidentChart {
  labels: string[];
  values: number[];
  metric: Metric;
  live: boolean;
  /** Replayed charts only: the window's first and last moment, for placing the markers. */
  from?: number;
  to?: number;
}

/** Samples in one travel() history (40 at 90 s each). */
const SAMPLES_PER_VIEW = 40;

/** A past incident's metric, stitched from consecutive travel() histories so it is the same reading the time bar shows. */
function replayed(sim: SimState, inc: Incident, now: number, from: number, to: number): IncidentChart | undefined {
  const step = HISTORY_STEP_MS;
  const first = Math.floor(from / step) * step;
  const times: number[] = [];
  const values: number[] = [];
  let metric: Metric | undefined;
  for (let k = 0; ; k++) {
    // Each view's last sample is its own moment; its 40 samples run back 58.5 min from there.
    const at = first + (k * SAMPLES_PER_VIEW + SAMPLES_PER_VIEW - 1) * step;
    const m = travel(sim, (at - now) / DAY_MS, now).assets[inc.assetId]?.metrics[inc.metricKey!];
    if (!m) return undefined;
    metric = m;
    m.history.forEach((v, j) => {
      const t = first + (k * SAMPLES_PER_VIEW + j) * step;
      if (t >= from && t <= to) {
        times.push(t);
        values.push(v);
      }
    });
    if (at >= to) break;
  }
  if (!metric) return undefined;
  return { labels: times.map((t) => fmtTime(t)), values, metric, live: false, from, to };
}

export function chartFor(sim: SimState, inc: Incident, now: number): IncidentChart | undefined {
  if (!inc.metricKey) return undefined;
  if (inc.past) return replayed(sim, inc, now, inc.noticedAt - ONE_HOUR_MS, (inc.backAt ?? inc.noticedAt) + ONE_HOUR_MS);
  const m = sim.assets[inc.assetId]?.metrics[inc.metricKey];
  if (!m) return undefined;
  const n = m.history.length;
  const t = clockNow();
  return {
    labels: m.history.map((_, i) => formatClock(t - (n - 1 - i) * 1000, true)),
    values: m.history,
    metric: m,
    live: true,
  };
}

/** The text copied for one incident. */
export function incidentSummary(inc: Incident, now: number): string {
  const lines = [
    `${inc.title}`,
    `Place: ${inc.place}, ${whenLabel(inc.noticedAt, now)}`,
    `What happened: ${inc.summary}`,
    `Fix: ${inc.fix}${inc.actionBy ? ` (${inc.actionBy})` : ""}`,
    inc.backAt != null ? `Back in band: ${whenLabel(inc.backAt, now)}` : "Back in band: not yet",
  ];
  if (inc.check) lines.push(`Checked: ${inc.check}`);
  return lines.join("\n");
}
