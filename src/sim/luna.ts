import { momentAt, skyWords } from "./sky";
import { formatKg, formatNumber } from "@/lib/format";
import { clockNow } from "@/lib/clock";
import { crewLoad, lateTasks, openTasks, ops, type Crew, type Task } from "@/studio/ops";
import { SOPS, SOP_AREAS } from "@/studio/data/sops";
import { buildChain, buildChecks, fmtDay, fmtTime, sharedWith, STEP_LABEL, stopsOf, useHolds } from "@/studio/data/safety";
import { dayModel, EXAMPLE_TARIFF, USE_LABEL, USES } from "@/studio/data/energy";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { compartmentForecast, FRUIT_KG, stageIndex, summarise } from "./cv";
import { PEOPLE } from "./comments";
import { inBand } from "./metrics";
import type { Role } from "./store";
import type { Alert, Asset, Batch, Metric, MetricKey, Order, PestKind, SimState } from "./types";
import { STAGES, type ZoneId } from "./types";
import { ZONES } from "./layout";
import { paceShare, rowPestAnswer, rowPickAnswer } from "./insight";
import { stockDeliveryFor } from "./timetravel";

/**
 * Luna's language layer. There is no model behind it in the demo; every
 * sentence is composed from the live simulation state and the operations
 * store, so answers change as the facility changes. `[[ID]]` tokens become
 * clickable chips that fly the camera to that asset, batch or zone. An answer
 * may also point at a workspace page (`page`), which the chat opens in the
 * Studio modal.
 */

const open = (s: SimState) => s.alerts.filter((a) => a.status === "OPEN");
const sevRank = (a: Alert) => (a.severity === "CRITICAL" ? 0 : a.severity === "WARNING" ? 1 : 2);

/**
 * Whose desk an alert lands on. Growers own the crop, climate and
 * fertigation; the facility manager owns the fleet, QA and dispatch. The same
 * alert is "needs you" for its owner and a one-line heads-up for everyone else.
 */
const DESK: Record<Role, RegExp> = { GROWER: /Grower|Fertigation/, MANAGER: /Facility|QA/ };
export const onDesk = (a: Alert, role: Role) => DESK[role].test(a.recommendation.owner);
/** A fix verified in the last 40 s stays on screen, so the green check lands where people are looking. */
export const recentlyVerified = (a: Alert, now: number) => a.status === "RESOLVED" && a.resolvedAt !== undefined && now - a.resolvedAt < 40_000;

/** "With the team: [[AMR-08]] battery 19 % while transporting. Dev Okafor has it." */
function teamLine(team: Alert[]) {
  const t = team[0];
  const title = t.title.split(" — ")[0].replace(t.assetId, `[[${t.assetId}]]`);
  const more = team.length > 1 ? `, plus ${team.length - 1} more with the team` : "";
  return `With the team: ${title}. ${t.recommendation.owner.split(" · ")[0]} has it${more}.`;
}

/** Short names for the tank farm, shared by the brief, the tank row and the alert bell. */
export const TANK_SHORT: Record<string, string> = { "RAIN-01": "Rain", "TANK-A": "Stock A", "TANK-B": "Stock B", "TANK-ACID": "Acid", "MIX-01": "Mix", "DRAIN-01": "Drain", "CO2-01": "CO₂", "BUF-01": "Heat" };

/** When the ordered Stock B delivery lands, in words on the demo clock: "tomorrow 07:30" (the order's own delivery time, from the sim). */
function stockBDue(s: SimState, now = clockNow()): string | undefined {
  const ordered = s.actions?.["reorder-stock-b"];
  if (ordered === undefined) return undefined;
  const at = stockDeliveryFor(ordered);
  const startOf = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((startOf(at) - startOf(now)) / 86_400_000);
  if (days === 0) return `today ${fmtTime(at)}`;
  if (days === 1) return `tomorrow ${fmtTime(at)}`;
  return `${fmtDay(at)} ${fmtTime(at)}`;
}
/** Below this battery a robot is short of charge for a shift. */
const LOW_BATTERY = 30;
/** Days of stock below which a tank needs ordering. */
const TANK_DAYS_FLOOR = 3;

export interface WatchItem {
  assetId: string;
  /** What to watch, after the asset id: "humidity", "reorder", "battery". */
  what: string;
  /** Plain-text label for lists: "V2 humidity", "Stock B reorder". */
  label: string;
  /** One line of why. */
  detail: string;
}

const CLIMATE_WORD: Record<string, string> = { vpd: "VPD", rh: "humidity", temp: "temperature", co2: "CO₂" };
const GROWER_KINDS = new Set(["ROOM", "COMPARTMENT", "COLD_ROOM", "TANK", "HVAC", "DOSING", "GERMINATION"]);

/**
 * Things drifting but not yet an alert: rooms with a climate reading out of
 * band, tanks running low, equipment on Watch. The brief's headline, the
 * alert bell and the tables all read from this one list, so the screen never
 * says "nothing needs you" while something on it is amber.
 */
export function watchList(s: SimState, role: Role): WatchItem[] {
  const alerted = new Set(s.alerts.filter((a) => a.status !== "RESOLVED").map((a) => a.assetId));
  const rooms: WatchItem[] = [];
  const rest: WatchItem[] = [];
  for (const a of Object.values(s.assets)) {
    if (alerted.has(a.id)) continue;
    const mine = role === "GROWER" ? GROWER_KINDS.has(a.kind) : a.kind !== "TANK" && a.kind !== "ROOM" && a.kind !== "COMPARTMENT";
    if (!mine) continue;
    if (a.kind === "ROOM" || a.kind === "COMPARTMENT" || a.kind === "COLD_ROOM") {
      const ms = (["vpd", "rh", "temp", "co2"] as const).map((k) => a.metrics[k]).filter((m): m is NonNullable<typeof m> => !!m);
      const bad = ms.filter((m) => !inBand(m));
      if (!bad.length && a.status !== "WATCH") continue;
      // Name the reading furthest out of (or closest to the edge of) its band.
      const edge = (m: (typeof ms)[number]) => Math.abs(m.value - (m.low + m.high) / 2) / Math.max(1e-6, (m.high - m.low) / 2);
      const m = [...(bad.length ? bad : ms)].sort((x, y) => edge(y) - edge(x))[0];
      const what = m ? CLIMATE_WORD[m.key] ?? m.label.toLowerCase() : "climate";
      const fmt = (v: number) => v.toFixed(m?.precision ?? 1);
      // Show a decimal more when rounding would put an out-of-band value on the band's edge.
      const fmtV = (v: number) => (m && !inBand(m) && (fmt(v) === fmt(m.low) || fmt(v) === fmt(m.high)) ? v.toFixed((m.precision ?? 1) + 1) : fmt(v));
      const detail = !m ? "Climate drifting toward the edge of its band" : `${m.label} ${fmtV(m.value)} ${m.unit} ${inBand(m) ? `near the ${m.value > (m.low + m.high) / 2 ? "top" : "bottom"} of` : "outside"} its ${fmt(m.low)}–${fmt(m.high)} band`;
      rooms.push({ assetId: a.id, what, label: `${a.id} ${what}`, detail });
      continue;
    }
    if (a.kind === "TANK") {
      if (a.id === "TANK-B" && s.actions?.["reorder-stock-b"]) continue;
      const days = a.detail?.daysLeft as number | undefined;
      if (a.status !== "WATCH" && !(days !== undefined && days < TANK_DAYS_FLOOR)) continue;
      const name = TANK_SHORT[a.id] ?? a.id;
      rest.push({ assetId: a.id, what: days !== undefined ? "reorder" : "level", label: `${name} ${days !== undefined ? "reorder" : "level"}`, detail: days !== undefined ? `${formatNumber(a.metrics.level?.value ?? 0)} % full, about ${days} days left` : `${formatNumber(a.metrics.level?.value ?? 0)} % full` });
      continue;
    }
    if (a.status === "WATCH" || a.status === "ALERT" || a.status === "OFFLINE") {
      const what = a.kind === "AMR" ? "battery" : a.status === "OFFLINE" ? "offline" : "on watch";
      rest.push({ assetId: a.id, what, label: `${a.id} ${what}`, detail: a.activity });
    }
  }
  // Equipment in a zone whose room is already listed is the cause, not a second item.
  const roomZones = new Set(rooms.map((r) => s.assets[r.assetId].zoneId));
  return [...rooms, ...rest.filter((r) => s.assets[r.assetId].kind === "TANK" || !roomZones.has(s.assets[r.assetId].zoneId))];
}

const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export function greeting(now = new Date(clockNow())) {
  const h = now.getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** The harvest plan for this time of day, not the whole day: the figure every yield pace is read against. */
export const pacedPlanKg = (s: SimState, t = clockNow()) => s.kpis.yieldPlanKg * paceShare(t);

export function shiftBrief(s: SimState, role: Role) {
  const all = open(s).sort((a, b) => sevRank(a) - sevRank(b));
  const alerts = all.filter((a) => onDesk(a, role));
  const team = all.filter((a) => !onDesk(a, role));
  const k = s.kpis;
  const pace = k.yieldTodayKg / pacedPlanKg(s);
  const g1 = summarise(Object.values(s.cv.G1.plants), "TOMATO", s.cv.G1.imagesToday);
  const g2 = summarise(Object.values(s.cv.G2.plants), "TOMATO", s.cv.G2.imagesToday);
  const tomatoReady = g1.readyKg7d + g2.readyKg7d;
  const let1124 = s.batches["LET-1124"];
  const stage = STAGES.find((st) => st.key === let1124.stage)?.label ?? "";
  const healthWord = let1124.health === "HEALTHY" ? "on pace" : let1124.health === "WATCH" ? "on watch" : "at risk";

  let headline: string;
  const verifying = s.alerts.filter((a) => a.status === "RESOLVING");
  const watch = watchList(s, role);
  const watchText = watch.length ? `${watch.length === 1 ? "One thing" : `${watch.length} things`} to watch: ${listJoin(watch.slice(0, 3).map((w) => `[[${w.assetId}]] ${w.what}`))}${watch.length > 3 ? ` and ${watch.length - 3} more` : ""}.` : "";
  if (alerts.length === 0 && verifying.length) headline = `Nothing urgent. Luna is verifying the fix on [[${verifying[0].assetId}]].${watchText ? ` ${watchText}` : ""}`;
  else if (alerts.length === 0 && watch.length) headline = `Nothing urgent. ${watchText}`;
  else if (alerts.length === 0) headline = "The facility is steady. Nothing needs you right now.";
  else if (alerts.length === 1) headline = `One thing needs you: ${lower(alerts[0].recommendation.title)}.${watch.length ? ` Plus ${watch.length} to watch.` : ""}`;
  else headline = `${alerts.length} things need you. Start with ${alerts[0].zoneId === "V2" ? "Grow Room V2's climate" : `[[${alerts[0].assetId}]]`}.${watch.length ? ` Plus ${watch.length} to watch.` : ""}`;

  const lines: string[] = [];
  if (role === "GROWER") {
    lines.push(`Cameras have scanned **${formatNumber(g1.plants + g2.plants)} tomato plants** today. **${formatKg(tomatoReady)}** is colouring up for picking in the next 7 days across [[G1]] and [[G2]].`);
    const v2Flag = watch.some((w) => w.assetId === "V2") || (s.assets.V2.metrics.vpd?.value ?? 0) > (s.assets.V2.metrics.vpd?.high ?? 1.2);
    lines.push(`[[LET-1124]] is in ${stage.toLowerCase()} for the 14:00 Cascade Fresh order, ${healthWord}. ${v2Flag ? "Grow Room V2 climate is the main risk to its leaf quality." : "Grow Room V2 climate is in band."}`);
  } else {
    lines.push(`Harvest is at **${Math.round(pace * 100)} %** of the plan for this time of day (${formatKg(k.yieldTodayKg)} of ${formatKg(pacedPlanKg(s))}). Line throughput ${formatNumber(k.traysPerHour)} trays/h; fleet utilisation ${formatNumber(k.robotUtilisation)} %.`);
    const depart = (id: string) => {
      const d = String(s.assets[id]?.detail?.departs ?? "");
      return d.startsWith("in ") ? `departs ${d}` : `departs at ${d}`;
    };
    lines.push(`Three trucks today: ${["TRK-1", "TRK-2", "TRK-3"].map((id) => `[[${id}]] ${depart(id)}`).join(", ")}. On-time dispatch ${formatNumber(k.onTimeDispatch, 1)} % this month.`);
  }
  const tankB = s.assets["TANK-B"];
  const due = stockBDue(s);
  if (due) lines.push(`Stock tank B is at ${formatNumber(tankB.metrics.level!.value)} %; the reorder is placed for delivery ${due}.`);
  else lines.push(`Stock tank B is at ${formatNumber(tankB.metrics.level!.value)} %, about **${tankB.detail?.daysLeft} days** left. Order today to keep a 2-day buffer.`);
  if (team.length) lines.push(teamLine(team));
  return { headline, lines, alerts, team, watch };
}

const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);

/** One sentence that explains an asset's state: the first line of every inspector. */
export function assetSummary(a: Asset, s: SimState): string {
  const al = s.alerts.find((x) => x.assetId === a.id && x.status !== "RESOLVED");
  if (al?.status === "RESOLVING") return `Recovering: ${lower(al.recommendation.expected)}`;
  if (al) return al.detail;
  const outOfBand = Object.values(a.metrics).filter((m) => m && !inBand(m) && m.key !== "level");
  switch (a.kind) {
    case "TOWER": {
      const b = a.batchId ? s.batches[a.batchId] : undefined;
      if (!b) return "Empty, being sanitised and re-racked for the next transplant.";
      return `${b.cropName} ${b.variety}, day ${b.cycleDay} of ${b.cycleDays}. Root zone and light are ${outOfBand.length ? "drifting on " + outOfBand.map((m) => m!.label).join(", ") : "on recipe"}.`;
    }
    case "ROW": {
      const comp = s.cv[a.roomId ?? "G1"];
      const row = comp.rows.find((r) => r.id === a.id)!;
      const sum = summarise(row.plantIds.map((id) => comp.plants[id]), comp.crop);
      const pest = sum.pests[0];
      return `${formatNumber(sum.fruits)} fruit on ${formatNumber(sum.plants)} plants; ${formatKg(sum.readyKg7d)} ready to pick in 7 days.${pest ? ` ${pest.kind} flagged on ${pest.plants} plants.` : " No pests detected."}`;
    }
    case "AMR": {
      const r = s.amrs[a.id];
      if (r.state === "CHARGING") return `Charging at the hub: ${formatNumber(a.metrics.battery!.value)} %, back in service at 92 %.`;
      if (r.mission) return `${r.mission.label}. ${formatNumber((r.travelled / r.mission.length) * 100)} % of the route done, battery ${formatNumber(a.metrics.battery!.value)} %.`;
      return "Idle at the hub, waiting for the next mission.";
    }
    case "ROOM":
    case "COMPARTMENT": {
      const vpd = a.metrics.vpd!;
      const h = vpd.history;
      const trend = h[h.length - 1] - h[Math.max(0, h.length - 30)];
      const dir = trend > 0.025 ? "rising" : trend < -0.025 ? "easing" : "steady";
      const band = `${formatNumber(vpd.low, 2)}–${formatNumber(vpd.high, 2)} kPa`;
      const near = vpd.value > vpd.high - (vpd.high - vpd.low) * 0.3;
      const where = !inBand(vpd) ? `outside the ${band} band` : dir === "rising" && near ? `still inside ${band} but heading for the top of the band` : `inside the ${band} band`;
      const vent = a.metrics.vent;
      const extra = a.kind === "COMPARTMENT" ? ` ${String(a.detail?.crop ?? "")}${vent ? `, vents at ${formatNumber(vent.value)} ${vent.unit}` : ""}.` : ` ${String(a.detail?.photoperiod ?? "")} photoperiod.`;
      return `VPD ${formatNumber(vpd.value, 2)} kPa and ${dir}, ${where}. Air ${formatNumber(a.metrics.temp!.value, 1)} °C at ${formatNumber(a.metrics.rh!.value)} % RH.${extra}`;
    }
    case "COLD_ROOM":
      return `Holding ${formatNumber(a.metrics.temp!.value, 1)} °C at ${formatNumber(a.metrics.rh!.value)} % RH, ${a.detail?.pallets} of ${a.detail?.capacity} pallet positions in use. Door ${a.metrics.doorOpen && a.metrics.doorOpen.value > 0.5 ? "open" : "closed"}.`;
    case "CAMERA":
      return `Driving the aisles of ${a.roomId} between the high-wire rows, cameras and lights stacked up the mast. Every plant is re-imaged roughly every 2.5 h; inference runs on [[EDGE-01]], so only plant state leaves the glasshouse.`;
    case "EDGE":
      return "Runs truss, ripeness and pest models on-site. Photos stay local; the twin receives a few hundred bytes per plant.";
    case "TANK":
      return a.detail?.daysLeft ? `${formatNumber(a.metrics.level!.value)} % full, about ${a.detail.daysLeft} days at the current draw.` : `${formatNumber(a.metrics.level!.value)} % full. ${a.activity}.`;
    case "TRUCK": {
      // Pallets are the one load figure (the activity line carries the same load as a percentage, so it is left out here).
      const pallets = String(a.detail?.pallets ?? "").replace(" / ", " of ");
      return `${a.activity.split(" · ")[0]} for ${String(a.detail?.destination ?? "")}${pallets ? `, ${pallets} pallets` : ""}. Reefer holding ${formatNumber(a.metrics.temp!.value, 1)} °C.`;
    }
    default:
      // A machine that is idle has no cycle to be in or out of band; its readings are zero by design.
      if (a.status === "IDLE") return `${a.activity}.`;
      if (outOfBand.length) return `${outOfBand.map((m) => m!.label).join(", ")} outside band.`;
      return Object.keys(a.metrics).length ? `${a.activity}. All readings in band.` : `${a.activity}.`;
  }
}

/* ------------------------------------------------------------------ */
/* Ask Luna                                                           */
/* ------------------------------------------------------------------ */

export const PRESETS = [
  { title: "What needs me?", prompt: "What needs my attention right now?" },
  { title: "Why is V2 warm?", prompt: "Why is Grow Room V2 running warm?" },
  { title: "Tomato yield", prompt: "What will the tomato compartments yield this week?" },
  { title: "Pick plan", prompt: "Where should the picking crews go tomorrow?" },
  { title: "14-day forecast", prompt: "What's the harvest forecast for the next two weeks?" },
  { title: "Pest pressure", prompt: "Where are the cameras seeing pest pressure?" },
  { title: "Bandwidth", prompt: "How much data are the cameras sending off-site?" },
  { title: "Where's LET-1124?", prompt: "Where is LET-1124 and will it make the 14:00 truck?" },
  { title: "Tank levels", prompt: "How are the fertigation tanks?" },
  { title: "Stand-up summary", prompt: "Give me a one-paragraph summary for stand-up." },
];

/** The workspace page an answer can open (the chat shows it as the answer's one action). */
export interface PageLink {
  id: PageId;
  param?: string;
  label: string;
}

/** One answer: its words, the alert to approve when there is one, and the page it points to. */
export interface LunaAnswer {
  text: string;
  alertId?: string;
  page?: PageLink;
}

const go = (id: PageId, param?: string): PageLink => ({ id, label: PAGE_BY_ID[id].label, ...(param ? { param } : {}) });

/** Longest known asset or batch ID mentioned in the prompt (e.g. "TANK-B", "G2-R04", "LET-1124"). */
export function findId(prompt: string, s: SimState): [string, string] | null {
  const upper = ` ${prompt.toUpperCase()} `;
  let best = "";
  for (const id of [...Object.keys(s.batches), ...Object.keys(s.assets)]) {
    if (id.length <= best.length) continue;
    const i = upper.indexOf(id);
    if (i < 0) continue;
    const before = upper[i - 1];
    const after = upper[i + id.length];
    if (/[A-Z0-9-]/.test(before) || /[A-Z0-9-]/.test(after)) continue;
    best = id;
  }
  return best ? [best, best] : null;
}

/** Every asset or batch id the prompt names, in the order they are said. */
export function namedIds(prompt: string, s: SimState): string[] {
  const upper = ` ${prompt.toUpperCase()} `;
  const hits: { id: string; at: number }[] = [];
  for (const id of [...Object.keys(s.batches), ...Object.keys(s.assets)]) {
    for (let i = upper.indexOf(id); i >= 0; i = upper.indexOf(id, i + 1)) {
      if (!/[A-Z0-9-]/.test(upper[i - 1]) && !/[A-Z0-9-]/.test(upper[i + id.length])) {
        hits.push({ id, at: i });
        break;
      }
    }
  }
  return [...new Set(hits.sort((a, b) => a.at - b.at).map((h) => h.id))];
}

const isRoomId = (s: SimState, id: string) => {
  const k = s.assets[id]?.kind;
  return k === "ROOM" || k === "COMPARTMENT";
};

/**
 * What an answer is about, so the twin can show Luna reading it: the object(s)
 * the prompt names (a batch reads the kit it sits in), else the place its
 * topic lives in, else the zone you're in. Site-wide questions (what needs me,
 * stand-up) have no one subject and return nothing.
 */
export function answerTarget(prompt: string, s: SimState, focus: ZoneId | "SITE"): { kind: "asset" | "zone"; ids: string[] } | undefined {
  const p = prompt.toLowerCase();
  const id = findId(prompt, s)?.[1];
  if (id && s.assets[id]) return { kind: "asset", ids: [id] };
  if (id && s.batches[id]) {
    const visit = s.batches[id].route.find((v) => v.status === "ACTIVE");
    const ids = (visit?.assetIds ?? []).filter((a) => s.assets[a]).slice(0, 8);
    if (ids.length) return { kind: "asset", ids };
  }
  // A named room is read where it is, whatever the question is about.
  const room = namedIds(prompt, s).find((x) => isRoomId(s, x));
  if (room) return { kind: "asset", ids: [room] };
  if (/attention|needs me|need me|risk|alert|stand|summar/.test(p)) return undefined;
  if (/bandwidth|data|photo|image/.test(p)) return { kind: "asset", ids: ["EDGE-01"].filter((a) => s.assets[a]) };
  if (/tomato|yield|ripe|pick|crew|harvest plan|forecast|two weeks|pest|whitefly|botrytis|scout/.test(p)) return { kind: "zone", ids: ["GH"] };
  if (/tank|fertig|nutrient|stock/.test(p)) return { kind: "zone", ids: ["UTIL"] };
  const zone = ZONES.find((z) => p.includes(z.short.toLowerCase()) || p.includes(z.name.toLowerCase()));
  if (zone) return { kind: "zone", ids: [zone.id] };
  return focus !== "SITE" ? { kind: "zone", ids: [focus] } : undefined;
}

/* ---- small helpers ------------------------------------------------ */

const clock = (t: number) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** "today 14:00", or "Fri 10:00" further out. */
const when = (t: number) => (new Date(t).toDateString() === new Date(clockNow()).toDateString() ? `today ${clock(t)}` : `${new Date(t).toLocaleDateString("en-GB", { weekday: "short" })} ${clock(t)}`);
const plural = (n: number, w: string) => `${formatNumber(n)} ${w}${n === 1 ? "" : "s"}`;
const hourNow = () => {
  const d = new Date(clockNow());
  return d.getHours() + d.getMinutes() / 60;
};
const personName = (key?: string) => (key && PEOPLE[key] ? PEOPLE[key].name : "Unassigned");
const firstName = (key?: string) => (key && PEOPLE[key] ? PEOPLE[key].name.split(" ")[0] : "");
const openWorkOrders = (assetId: string) =>
  ops()
    .workOrders.filter((w) => w.assetId === assetId && w.status !== "done")
    .sort((a, b) => a.dueAt - b.dueAt);
const plain = (x: string) => x.replace(/\[\[|\]\]/g, "").replace(/\*\*/g, "");

/** Words that carry no meaning for finding a procedure or a page. */
const STOP = new Set(["how", "do", "does", "should", "can", "would", "i", "we", "you", "to", "the", "and", "for", "our", "my", "your", "with", "this", "that", "its", "are", "is", "it", "on", "in", "of", "at", "a", "an", "me", "please", "what", "steps", "step", "procedure", "sop", "get", "up"]);
/** Verbs that name the action, not the thing: they count only next to a noun that matches. */
const VERB = new Set(["calibrate", "clean", "check", "make", "take", "swap", "start", "respond", "release", "sanitise", "sanitize", "scout"]);
/** Other words a grower would say for a thing in a procedure. */
const SYN: Record<string, string[]> = {
  encarsia: ["beneficial", "biocontrol", "wasp"],
  biocontrol: ["beneficial"],
  wasps: ["beneficial"],
  predators: ["beneficial"],
  whitefly: ["scout"],
  leaves: ["deleaf"],
  truck: ["reefer", "load"],
  sanitize: ["sanitise"],
};

/* ------------------------------------------------------------------ */
/* Answers by subject                                                  */
/* ------------------------------------------------------------------ */

/** Room metric words. `key` is the sim metric; the first matching pattern wins. */
const METRIC_ASK: [MetricKey, RegExp][] = [
  ["co2", /co2|co₂|carbon/],
  ["vpd", /vpd|vapou?r|deficit/],
  ["rh", /humid|\brh\b|relative/],
  ["dli", /\bdli\b|daily light/],
  ["ppfd", /ppfd|\blight\b|intensity|\bpar\b/],
  ["temp", /temp|warm|hot|degree|°c|heat/],
  ["ph", /\bph\b/],
  ["ec", /\bec\b|conductivity/],
];
const METRIC_NAME: Partial<Record<MetricKey, string>> = { co2: "CO₂", vpd: "VPD", rh: "Humidity", dli: "DLI", ppfd: "Light", temp: "Air temperature", ph: "pH", ec: "EC", level: "Level", vent: "Vent opening" };
const metricAsked = (p: string) => METRIC_ASK.find(([, re]) => re.test(p))?.[0];

/** Up, down or steady over the last 30 readings, scaled to the band. */
function trendWord(m: Metric) {
  const h = m.history;
  if (h.length < 2) return "steady";
  const old = h[Math.max(0, h.length - 30)];
  const d = (h[h.length - 1] - old) / Math.max(1e-6, m.high - m.low);
  return d > 0.04 ? "rising" : d < -0.04 ? "falling" : "steady";
}

const bandText = (m: Metric) => `${formatNumber(m.low, m.precision)}–${formatNumber(m.high, m.precision)} ${m.unit}`;

function metricLine(id: string, m: Metric): string {
  const name = METRIC_NAME[m.key] ?? m.label;
  const v = `${formatNumber(m.value, m.precision)} ${m.unit}`;
  return inBand(m) ? `[[${id}]] ${name} is ${v}, inside its ${bandText(m)} band, and ${trendWord(m)}.` : `[[${id}]] ${name} is ${v}, outside its ${bandText(m)} band, and ${trendWord(m)}.`;
}

function metricAnswer(s: SimState, id: string, key: MetricKey): LunaAnswer {
  const m = s.assets[id].metrics[key];
  const page = go("recipes", id);
  if (!m) return { text: `The twin has no ${METRIC_NAME[key] ?? key} reading for [[${id}]].`, page };
  return { text: metricLine(id, m), page };
}

/** A room's climate: the alert, the recovery, or "in band", with its HVAC unit. */
function roomClimate(s: SimState, id: string, p: string): LunaAnswer {
  const a = s.assets[id];
  const alert = s.alerts.find((x) => x.assetId === id && x.status === "OPEN");
  const fixing = s.alerts.find((x) => x.assetId === id && x.status === "RESOLVING");
  const hv = s.assets[`HVAC-${id}`];
  const vpd = a.metrics.vpd;
  const temp = a.metrics.temp;
  if (alert) return { text: `[[${id}]] needs you: ${alert.title.split(" — ")[0]}. ${alert.detail}`, alertId: alert.id };
  const bits = [vpd && `${formatNumber(vpd.value, 2)} kPa VPD`, temp && `${formatNumber(temp.value, 1)} °C`, a.metrics.co2 && `${formatNumber(a.metrics.co2.value)} ppm CO₂`, a.metrics.rh && `${formatNumber(a.metrics.rh.value)} % RH`].filter(Boolean);
  const outs = (["vpd", "temp", "rh", "co2"] as MetricKey[]).map((k) => a.metrics[k]).filter((m): m is Metric => !!m && !inBand(m));
  const hvLine = hv ? ` [[${hv.id}]]: ${hv.activity}.` : "";
  const page = go("recipes", id);
  if (fixing) return { text: `[[${id}]] is recovering: ${formatNumber(vpd?.value ?? 0, 2)} kPa VPD and coming back. The fix is applied and I'm checking it holds.${hvLine}`, page };
  if (/warm|hot/.test(p) && temp) {
    if (temp.value > temp.high) return { text: `Yes, [[${id}]] is running warm: ${formatNumber(temp.value, 1)} °C, above its ${formatNumber(temp.high, 1)} °C top.${hvLine} Now: ${bits.join(", ")}.`, page };
    return { text: `Not by its own band: [[${id}]] air is ${formatNumber(temp.value, 1)} °C, inside ${formatNumber(temp.low, 1)}–${formatNumber(temp.high, 1)} °C.${hvLine} Now: ${bits.join(", ")}.`, page };
  }
  if (outs.length) return { text: `[[${id}]] is outside its band: ${outs.map((m) => `${METRIC_NAME[m.key] ?? m.label} ${formatNumber(m.value, m.precision)} ${m.unit} (band ${bandText(m)})`).join("; ")}.${hvLine}`, page };
  return { text: `[[${id}]] is in band: ${bits.join(", ")}.${hvLine} Nothing to do.`, page };
}

/** Two rooms side by side: what is out of band, else the widest gap. */
function compareAnswer(s: SimState, [x, y]: string[]): LunaAnswer {
  const ax = s.assets[x];
  const ay = s.assets[y];
  const keys = (["vpd", "temp", "rh", "co2", "dli", "ppfd"] as MetricKey[]).filter((k) => ax.metrics[k] && ay.metrics[k]);
  const rows = keys.map((k) => {
    const mx = ax.metrics[k]!;
    const my = ay.metrics[k]!;
    return { k, name: METRIC_NAME[k] ?? mx.label, unit: mx.unit, p: mx.precision, vx: mx.value, vy: my.value, gap: Math.abs(mx.value - my.value) / Math.max(1e-6, mx.high - mx.low), mx, my };
  });
  const outList = rows.flatMap((r) => [!inBand(r.mx) ? `${r.name} in [[${x}]]` : "", !inBand(r.my) ? `${r.name} in [[${y}]]` : ""]).filter(Boolean);
  const kgLine: string[] = [];
  if (s.cv[x] && s.cv[y]) {
    const kx = summarise(Object.values(s.cv[x].plants), s.cv[x].crop).readyKg7d;
    const ky = summarise(Object.values(s.cv[y].plants), s.cv[y].crop).readyKg7d;
    kgLine.push(`• Ripe in 7 days: ${formatKg(kx)} in [[${x}]], ${formatKg(ky)} in [[${y}]]`);
  }
  const table = [...rows.map((r) => `• ${r.name}: ${formatNumber(r.vx, r.p)} ${r.unit} in [[${x}]], ${formatNumber(r.vy, r.p)} in [[${y}]]`), ...kgLine].join("\n");
  let first: string;
  if (outList.length) first = `${listJoin(outList)} ${outList.length === 1 ? "is" : "are"} outside the band.`;
  else {
    const top = [...rows].sort((a, b) => b.gap - a.gap)[0];
    first = top ? `Both are inside their bands. The widest gap is ${top.name}: ${formatNumber(top.vx, top.p)} ${top.unit} in [[${x}]] against ${formatNumber(top.vy, top.p)} in [[${y}]].` : `[[${x}]] and [[${y}]] have no readings in common.`;
  }
  return { text: `${first}\n\n${table}` };
}

/** One room's yield per plant over the next 7 days. */
function yieldPerPlant(s: SimState, id: string): LunaAnswer {
  const c = s.cv[id];
  const sum = summarise(Object.values(c.plants), c.crop);
  const per = sum.readyKg7d / Math.max(1, sum.plants);
  return { text: `[[${id}]] gives about **${formatNumber(per, 2)} kg per plant** ripe in 7 days: ${formatKg(sum.readyKg7d)} across ${formatNumber(sum.plants)} plants.`, page: go("yield") };
}

/** The tank farm, or one tank. Reorder placed is part of the answer. */
function tankAnswer(s: SimState, one: string | undefined, p: string): LunaAnswer {
  const reordered = !!s.actions?.["reorder-stock-b"];
  if (one) {
    const a = s.assets[one];
    const lvl = formatNumber(a.metrics.level?.value ?? 0);
    const d = a.detail?.daysLeft;
    if (one === "TANK-B") {
      const due = stockBDue(s);
      const tail = due ? `The reorder is placed for delivery ${due}, so it lasts until then.` : "No reorder is placed yet.";
      return { text: `[[TANK-B]] is at ${lvl} %${d !== undefined ? `, about ${d} days at today's draw` : ""}. ${tail}`, page: go("irrigation", one) };
    }
    return { text: `[[${one}]] is at ${lvl} %${d !== undefined ? `, about ${d} days left` : ""}.`, page: go("irrigation", one) };
  }
  if (/\bph\b|\bec\b|conductivity|acid/.test(p)) {
    const mix = s.assets["MIX-01"];
    const ph = mix.metrics.ph;
    const ec = mix.metrics.ec;
    const rain = s.assets["RAIN-01"]?.metrics.ph;
    const parts = [ph && `pH ${formatNumber(ph.value, ph.precision)}`, ec && `EC ${formatNumber(ec.value, ec.precision)} mS/cm`].filter(Boolean);
    return { text: `The mix tank reads ${parts.join(" and ")}${ph && inBand(ph) ? ", inside band" : ""}. The stock tanks have no pH probe; the rain basin reads pH ${rain ? formatNumber(rain.value, rain.precision) : "n/a"}.`, page: go("irrigation", "MIX-01") };
  }
  const ids = ["TANK-A", "TANK-B", "TANK-ACID", "MIX-01", "DRAIN-01", "RAIN-01", "CO2-01"];
  const short = ids.filter((id) => s.assets[id]?.detail?.daysLeft !== undefined && Number(s.assets[id].detail!.daysLeft) < TANK_DAYS_FLOOR && !(id === "TANK-B" && reordered));
  let first: string;
  const dueB = stockBDue(s);
  if (dueB) first = `Stock B is covered: the reorder is placed for delivery ${dueB}.`;
  else if (short.length) first = `[[${short[0]}]] runs out in about ${s.assets[short[0]].detail!.daysLeft} days at today's draw. Order it today.`;
  else first = "No tank is short. The lowest stock tank has more than three days at today's draw.";
  const lines = ids.map((id) => {
    const a = s.assets[id];
    const d = a.detail?.daysLeft;
    return `• [[${id}]] ${TANK_SHORT[id] ?? id}: **${formatNumber(a.metrics.level?.value ?? 0)} %**${d !== undefined ? ` · ${d} days left` : ""}`;
  });
  return { text: `${first}\n\n${lines.join("\n")}`, page: go("irrigation") };
}

/** Stock B and its order: answers about Tank B first, and says yes or no to the order. */
function stockBAnswer(s: SimState): LunaAnswer {
  const b = s.assets["TANK-B"];
  const lvl = formatNumber(b.metrics.level?.value ?? 0);
  const d = b.detail?.daysLeft;
  const left = d !== undefined ? `, about ${d} days at today's draw` : "";
  const due = stockBDue(s);
  if (due) return { text: `Yes. Stock B is ordered for delivery ${due}. [[TANK-B]] is at ${lvl} %${left}, so it lasts until then.`, page: go("irrigation", "TANK-B") };
  return { text: `No. Stock B is not ordered yet. [[TANK-B]] is at ${lvl} %${left}. Order 12 m³ of concentrate today.`, page: go("irrigation", "TANK-B") };
}

/** Irrigation for a room: it is fed from the shared tank yard. */
function irrigationAnswer(s: SimState, room: string | undefined, p: string): LunaAnswer {
  const a = tankAnswer(s, undefined, p);
  if (!room) return a;
  const mix = s.assets["MIX-01"];
  return { text: `[[${room}]] is fed from the shared tank yard. [[MIX-01]] status: ${mix.activity}.\n\n${a.text}`, page: go("irrigation") };
}

function pestAnswer(s: SimState, p: string): LunaAnswer {
  const words: [PestKind, string][] = [
    ["Whitefly", "whitefly"],
    ["Botrytis", "botrytis"],
    ["Aphids", "aphid"],
    ["Powdery mildew", "mildew"],
  ];
  const only = words.find(([, w]) => p.includes(w))?.[0];
  const rows: { comp: string; kind: PestKind; plants: number; worst: string }[] = [];
  for (const id of ["G1", "G2", "G3"]) {
    const c = s.cv[id];
    const sum = summarise(Object.values(c.plants), c.crop);
    for (const pe of sum.pests) if (!only || pe.kind === only) rows.push({ comp: id, kind: pe.kind, plants: pe.plants, worst: pe.worstRow });
  }
  if (!rows.length) return { text: only ? `The cameras see no ${only.toLowerCase()} above the flag level on the last pass.` : "No pest pressure above the flag level on the last full pass." };
  rows.sort((a, b) => b.plants - a.plants);
  const list = listJoin(rows.map((r) => `**${r.kind.toLowerCase()}** in [[${r.comp}]] on ${formatNumber(r.plants)} plants`));
  const worst = rows[0].worst;
  return { text: `The cameras flag ${list}. Scout [[${worst}]] first to confirm before releasing biocontrol.`, page: go("ipm", worst) };
}

/* ---- harvest ------------------------------------------------------- */

/** Picker-hours a crew member covers in high-wire tomatoes (kg per hour). */
const PICK_RATE = 140;

/**
 * Tomorrow's pick, straight from the last camera pass: rows ranked by fruit
 * already at light-red or red, and rows held back where the cameras see pest
 * pressure.
 */
function pickRows(s: SimState) {
  const rows: { id: string; kg: number; pest?: string; peak: number }[] = [];
  for (const id of ["G1", "G2"]) {
    const c = s.cv[id];
    for (const r of c.rows) {
      let fruit = 0;
      let pest: string | undefined;
      let peak = 0;
      for (const pid of r.plantIds) {
        const pl = c.plants[pid];
        for (const t of pl.seen.trusses) if (stageIndex(t.ripeness) >= 4) fruit += t.fruits;
        if (pl.seen.pest && pl.seen.pestLevel > 0.08) pest = pl.seen.pest;
        peak = Math.max(peak, pl.seen.pestLevel);
      }
      rows.push({ id: r.id, kg: fruit * 9.2 * FRUIT_KG.TOMATO, pest, peak });
    }
  }
  // Hotspots are held for scouting; lighter pressure is picked last.
  const held = rows.filter((r) => r.pest && r.peak >= 0.45);
  const top = rows.filter((r) => !held.includes(r)).sort((a, b) => b.kg - a.kg).slice(0, 5);
  const kg = top.reduce((n, r) => n + r.kg, 0);
  const hours = kg / PICK_RATE;
  const crew = Math.max(2, Math.ceil(hours / 3));
  return { top, held, kg, hours, crew };
}

function pickPlanAnswer(s: SimState): LunaAnswer {
  const { top, held, kg, hours, crew } = pickRows(s);
  const list = top.map((r, i) => `${i + 1}. [[${r.id}]] · **${formatKg(r.kg)}** at light-red or red${r.pest ? ` · ${r.pest.toLowerCase()} nearby, pick last` : ""}`).join("\n");
  const first = `Tomorrow's pick is the top ${top.length} rows: **${formatKg(kg)}**, about ${formatNumber(hours, 1)} picker-hours, so a crew of ${crew} clears it in about ${formatNumber(hours / crew, 1)} h.`;
  const byPest = new Map<string, string[]>();
  for (const r of [...held].sort((a, b) => a.id.localeCompare(b.id))) byPest.set(r.pest!, [...(byPest.get(r.pest!) ?? []), r.id]);
  const groups = [...byPest.entries()].map(([pest, ids]) => `${pest.toLowerCase()} in ${ids.map((id) => `[[${id}]]`).join(", ")}`);
  const hold = groups.length ? `\n\nHeld back for pests: ${groups.join("; ")}.` : "";
  const ahead = tomatoAhead(s);
  return {
    text: `${first}\n\n${list}${hold}\n\nAfter these, the same scans show **${formatKg(ahead.week1)}** turning red over the next 7 days, about ${formatNumber(ahead.week1 / 7 / PICK_RATE, 1)} picker-hours a day.`,
    page: go("harvest"),
  };
}

function pickTotalAnswer(s: SimState): LunaAnswer {
  const { top, kg, hours, crew } = pickRows(s);
  return {
    text: `Tomorrow's pick is **${formatKg(kg)}** from the top ${top.length} rows: about ${formatNumber(hours, 1)} picker-hours at ${PICK_RATE} kg/h, so a crew of ${crew} clears it in about ${formatNumber(hours / crew, 1)} h.`,
    page: go("harvest"),
  };
}

function pickWeekAnswer(s: SimState): LunaAnswer {
  const t = tomatoAhead(s);
  const now = ["G1", "G2"].reduce((n, id) => n + compartmentForecast(s.cv[id]).readyNowKg, 0);
  const week = now + t.week1;
  const hours = week / PICK_RATE;
  return {
    text: `This week about **${formatKg(week)}** of tomatoes is red or turning, which is **${formatNumber(hours, 1)} picker-hours** at ${PICK_RATE} kg/h, or about ${formatNumber(hours / 7, 1)} h a day.`,
    page: go("harvest"),
  };
}

/** Tomato kilos coming ready by day for the next two weeks, from the cameras' last pass. */
function tomatoAhead(s: SimState) {
  const days = new Array<number>(14).fill(0);
  for (const id of ["G1", "G2"]) compartmentForecast(s.cv[id]).days.forEach((v, i) => (days[i] += v));
  let peak = 0;
  days.forEach((v, i) => {
    if (v > days[peak]) peak = i;
  });
  return { days, week1: days.slice(0, 7).reduce((a, b) => a + b, 0), week2: days.slice(7).reduce((a, b) => a + b, 0), peakDay: dayName(peak), peakKg: days[peak] };
}

const dayName = (i: number) => {
  const d = new Date(clockNow() + (i + 1) * 86_400_000);
  return `${d.toLocaleDateString("en-GB", { weekday: "long" })} ${d.getDate()} ${d.toLocaleDateString("en-GB", { month: "short" })}`;
};

/** The 14-day forecast: the total first, then each compartment and the week-two trend. */
function forecastAnswer(s: SimState): LunaAnswer {
  const rows = ["G1", "G2", "G3"].map((id) => {
    const c = s.cv[id];
    const f = compartmentForecast(c);
    const w1 = f.days.slice(0, 7).reduce((a, b) => a + b, 0);
    const w2 = f.days.slice(7).reduce((a, b) => a + b, 0);
    return `• [[${id}]] ${c.crop === "TOMATO" ? "tomatoes" : "cucumbers"}: ${formatKg(f.readyNowKg)} ready now · **${formatKg(w1)}** this week · ${formatKg(w2)} next week`;
  });
  const t = tomatoAhead(s);
  const nowKg = ["G1", "G2"].reduce((n, id) => n + compartmentForecast(s.cv[id]).readyNowKg, 0);
  const total14 = nowKg + t.week1 + t.week2;
  const heavier = t.week2 >= t.week1;
  return {
    text: `Over the next 14 days the cameras project **${formatKg(total14)}** of tomatoes, peaking ${t.peakDay}.\n\n${rows.join("\n")}\n\nWeek two is ${formatNumber((Math.abs(t.week2 - t.week1) / Math.max(1, t.week1)) * 100)} % ${heavier ? "heavier" : "lighter"} than week one: about **${formatNumber(t.week2 / 7 / PICK_RATE, 1)} picker-hours a day** next week at ${PICK_RATE} kg/h.`,
    page: go("yield"),
  };
}

/** Yield now and this week, from the cameras' last pass. */
function yieldAnswer(s: SimState): LunaAnswer {
  const out = ["G1", "G2"].map((id) => {
    const c = s.cv[id];
    const sum = summarise(Object.values(c.plants), "TOMATO", c.imagesToday);
    const red = sum.stages[4] + sum.stages[5];
    return { id, sum, red, line: `• [[${id}]] · **${formatKg(sum.readyKg7d)}** ready in 7 days · ${formatNumber(red)} fruit at light-red or red · ${formatNumber(sum.trusses / Math.max(1, sum.plants), 1)} trusses per plant` };
  });
  const total = out.reduce((n, o) => n + o.sum.readyKg7d, 0);
  const g3 = summarise(Object.values(s.cv.G3.plants), "CUCUMBER");
  return {
    text: `About **${formatKg(total)}** of tomatoes is red or turning in the next 7 days: [[G1]] ${formatKg(out[0].sum.readyKg7d)}, [[G2]] ${formatKg(out[1].sum.readyKg7d)}.\n\n${out.map((o) => o.line).join("\n")}\n• [[G3]] cucumbers · **${formatKg(g3.readyKg7d)}** at pick size\n\n${forecastLine(s)}`,
    page: go("yield"),
  };
}

/** One paragraph of the 14-day forecast for the yield answer. */
function forecastLine(s: SimState) {
  const t = tomatoAhead(s);
  const now = ["G1", "G2"].reduce((n, id) => n + compartmentForecast(s.cv[id]).readyNowKg, 0);
  return `**Next 14 days**, from the same scans: ${formatKg(now)} of tomatoes are red now, then **${formatKg(t.week1)}** colours up this week and ${formatKg(t.week2)} next, peaking ${t.peakDay}. That's about ${formatNumber(t.week1 / 7 / PICK_RATE, 1)} picker-hours a day to keep up.`;
}

/* ---- robots, equipment, cold chain -------------------------------- */

function robotAnswer(s: SimState, id: string): LunaAnswer {
  const a = s.assets[id];
  const r = s.amrs[id];
  const bat = a.metrics.battery?.value ?? 0;
  const job = r?.mission ? `, carrying ${r.mission.label}` : "";
  const state = r?.state === "CHARGING" ? "charging" : (r?.state ?? "idle").toLowerCase();
  const low = bat < LOW_BATTERY && r?.state !== "CHARGING" ? `. That is below the ${LOW_BATTERY} % floor and it is not on a charger` : "";
  const wo = openWorkOrders(id)[0];
  const tail = wo ? ` Open: ${lower(wo.title)}, ${when(wo.dueAt)}${wo.assignee ? `, ${firstName(wo.assignee)}` : ""}.` : "";
  return { text: `[[${id}]] is ${state}${job}, with ${formatNumber(bat)} % battery${low}.${tail}`, page: go("equipment", id) };
}

function fleetAnswer(s: SimState, charge: boolean): LunaAnswer {
  const robots = Object.keys(s.amrs).map((id) => ({ id, state: s.amrs[id].state, mission: s.amrs[id].mission?.label, bat: s.assets[id]?.metrics.battery?.value ?? 0 }));
  const low = robots.filter((r) => r.bat < LOW_BATTERY).sort((a, b) => a.bat - b.bat);
  const lowest = [...robots].sort((a, b) => a.bat - b.bat)[0];
  const n = (st: string[]) => robots.filter((r) => st.includes(r.state)).length;
  const charging = n(["CHARGING"]);
  if (charge) {
    if (!low.length) return { text: `No robot is below ${LOW_BATTERY} %. The lowest is [[${lowest.id}]] at ${formatNumber(lowest.bat)} %, and ${plural(charging, "robot")} on the charger now.`, page: go("equipment") };
    return { text: `${plural(low.length, "robot")} below ${LOW_BATTERY} %: ${listJoin(low.map((r) => `[[${r.id}]] at ${formatNumber(r.bat)} %`))}. ${plural(charging, "robot")} on the charger now.`, page: go("equipment", low[0].id) };
  }
  return { text: `${plural(robots.length, "robot")}: ${n(["TRANSPORTING", "RETURNING", "LOADING"])} moving, ${charging} charging, ${n(["IDLE"])} idle. Lowest battery is [[${lowest.id}]] at ${formatNumber(lowest.bat)} %.`, page: go("equipment") };
}

function hvacAnswer(s: SimState, ids: string[]): LunaAnswer {
  const named = ids.filter((x) => s.assets[x]?.kind === "HVAC");
  const units = named.length ? named : Object.values(s.assets).filter((a) => a.kind === "HVAC").map((a) => a.id);
  const roomOk = (room: string) => ["vpd", "temp"].every((k) => {
    const m = s.assets[room]?.metrics[k as "vpd" | "temp"];
    return !m || inBand(m);
  });
  const lines = units.map((id) => {
    const a = s.assets[id];
    const room = id.replace("HVAC-", "");
    const wo = openWorkOrders(id)[0];
    return `• [[${id}]]: ${a.activity}. Room ${room} ${roomOk(room) ? "in band" : "outside its band"}.${wo ? ` Open: ${lower(wo.title)}, ${when(wo.dueAt)}${wo.assignee ? `, ${firstName(wo.assignee)}` : ""}.` : ""}`;
  });
  const okUnit = (id: string) => s.assets[id].status === "ACTIVE" || s.assets[id].status === "OK";
  const parts = units.map((id) => `[[${id}]] ${okUnit(id) ? "is running" : "needs a look"}`);
  const rooms = units.every((id) => roomOk(id.replace("HVAC-", "")));
  const first = `${listJoin(parts)}, and ${rooms ? "both rooms are inside their bands" : "at least one room is outside its band"}.`;
  const withWo = units.find((id) => openWorkOrders(id).length);
  return { text: `${first}\n\n${lines.join("\n")}`, page: go("equipment", withWo ?? units[0]) };
}

function coldAnswer(s: SimState): LunaAnswer {
  const rooms = ["CR-1", "CR-2"].map((id) => s.assets[id]).filter((a): a is Asset => !!a);
  const bad = rooms.filter((r) => r.metrics.temp && !inBand(r.metrics.temp));
  const reefers = Object.values(s.assets).filter((a) => a.kind === "TRUCK");
  const reeferBad = reefers.filter((t) => t.metrics.temp && !inBand(t.metrics.temp));
  const roomText = rooms.map((r) => `[[${r.id}]] ${formatNumber(r.metrics.temp!.value, 1)} °C`).join(" and ");
  const band = rooms[0]?.metrics.temp ? bandText(rooms[0].metrics.temp) : "";
  const reeferText = reefers.map((t) => `[[${t.id}]] ${formatNumber(t.metrics.temp?.value ?? 0, 1)} °C`).join(", ");
  if (bad.length || reeferBad.length) {
    const outs = [...bad.map((r) => `[[${r.id}]] at ${formatNumber(r.metrics.temp!.value, 1)} °C`), ...reeferBad.map((t) => `[[${t.id}]] at ${formatNumber(t.metrics.temp!.value, 1)} °C`)];
    return { text: `${listJoin(outs)} ${outs.length === 1 ? "is" : "are"} outside the ${band} band.\n\nCold rooms: ${roomText}. Reefers: ${reeferText}.`, page: go("equipment", bad[0]?.id ?? reeferBad[0]?.id) };
  }
  return { text: `Both cold rooms are in spec: ${roomText}, inside the ${band} band.\n\nReefers: ${reeferText}.` };
}

function truckAnswer(s: SimState, id: string): LunaAnswer {
  const t = s.assets[id];
  const b = Object.values(s.batches).find((x) => x.order?.truckId === id);
  const tail = b?.order ? ` It carries [[${b.id}]], ${formatNumber(b.order.cases)} cases on order ${b.order.id}.` : "";
  return { text: `[[${id}]] has ${String(t.detail?.pallets ?? "").replace(" / ", " of ")} pallets for ${String(t.detail?.destination ?? "")}, departing ${String(t.detail?.departs ?? "")}. Reefer holding ${formatNumber(t.metrics.temp?.value ?? 0, 1)} °C.${tail}`, page: go("dispatch", id) };
}

/* ---- orders, batches, food safety --------------------------------- */

function ordersOf(s: SimState) {
  const map = new Map<string, { order: Order; batches: Batch[] }>();
  for (const b of Object.values(s.batches)) {
    if (!b.order) continue;
    const e = map.get(b.order.id) ?? { order: b.order, batches: [] };
    e.batches.push(b);
    map.set(b.order.id, e);
  }
  return [...map.values()].sort((a, b) => Date.parse(a.order.dueAt) - Date.parse(b.order.dueAt));
}

/** Orders grouped by order id (LET-1124 and LET-1119 are one order). An order is at risk when any lot on it is off healthy. */
function ordersAnswer(s: SimState, now: number): LunaAnswer {
  const all = ordersOf(s);
  const risk = all.filter((o) => o.batches.some((b) => b.health !== "HEALTHY"));
  const short = (c: string) => c.split(" · ")[0];
  if (!risk.length) {
    const next = all.find((o) => Date.parse(o.order.dueAt) >= now) ?? all[0];
    return { text: `All ${plural(all.length, "open order")} are on track. Next is ${short(next.order.customer)}, ${clock(Date.parse(next.order.dueAt))}, from [[${next.order.truckId}]].`, page: go("dispatch") };
  }
  const first = risk[0];
  const bullets = risk.map((o) => {
    const bad = o.batches.filter((b) => b.health !== "HEALTHY");
    return `• ${o.order.id} · ${short(o.order.customer)} · ${bad.map((b) => `[[${b.id}]] ${b.health === "AT_RISK" ? "at risk" : "on watch"}, ${formatNumber(b.stageProgress * 100)} % through ${STAGES.find((x) => x.key === b.stage)?.short.toLowerCase() ?? ""}`).join("; ")}`;
  });
  return {
    text: `${plural(risk.length, "order")} at risk. ${first.order.id} for ${short(first.order.customer)} (${formatNumber(first.order.cases)} cases, due ${clock(Date.parse(first.order.dueAt))} on [[${first.order.truckId}]]) is the first.\n\n${bullets.join("\n")}`,
    page: go("dispatch", first.batches.find((b) => b.health !== "HEALTHY")?.id),
  };
}

/** One lot: where it is, its order and whether it makes its truck. */
function batchAnswer(s: SimState, b: Batch, p: string): LunaAnswer {
  const st = STAGES.find((x) => x.key === b.stage)!;
  const visit = b.route.find((v) => v.status === "ACTIVE");
  const where = visit?.assetIds.filter((a) => s.assets[a]).map((a) => `[[${a}]]`).join(", ");
  const pct = formatNumber(b.stageProgress * 100);
  const order = b.order;
  const truck = order ? s.assets[order.truckId] : undefined;
  const truckQ = !!order && /truck|make|catch|in time|on time|ship|go out|dispatch|load/.test(p);
  const lead = truckQ && order
    ? b.health === "HEALTHY"
      ? `Yes, on track for the ${clock(Date.parse(order.dueAt))} truck: [[${b.id}]] is ${pct} % through ${st.short.toLowerCase()}.`
      : b.health === "WATCH"
        ? `Not late, but on watch for the ${clock(Date.parse(order.dueAt))} truck: [[${b.id}]] is ${pct} % through ${st.short.toLowerCase()}.`
        : `No: [[${b.id}]] is at risk of missing the ${clock(Date.parse(order.dueAt))} truck, ${pct} % through ${st.short.toLowerCase()}.`
    : `[[${b.id}]] is in ${st.label} (${pct} %)${where ? ` at ${where}` : ""}.`;
  const orderLine = order ? `\n\n${b.cropName} ${b.variety}: ${formatNumber(order.cases)} cases for ${order.customer.split(" · ")[0]} (${order.id}) on [[${order.truckId}]]${truck?.metrics.load ? `, ${formatNumber(truck.metrics.load.value)} % loaded` : ""}.` : "";
  return { text: `${lead}${orderLine}`, page: go("crops", b.id) };
}

/** Food safety on one lot: its route, its shared kit and any hold. */
function traceAnswer(s: SimState, b: Batch): LunaAnswer {
  const chain = buildChain(b);
  const stops = stopsOf(b);
  const shared = sharedWith(b, s.batches).slice(0, 3);
  const hold = useHolds.getState().holds[b.id];
  const route = chain.map((c) => c.label).join(" → ");
  const sharedLine = shared.length ? `It shares kit with ${listJoin(shared.map((x) => `[[${x.batch.id}]] (${x.assets.length} assets)`))}.` : "It shares no kit with another lot.";
  const first = hold ? `[[${b.id}]] is on hold: ${lower(hold.reason)}, since ${clock(hold.since)}.` : `[[${b.id}]] is not on hold. It is in ${STAGES.find((x) => x.key === b.stage)?.label ?? STEP_LABEL[b.stage]}.`;
  return { text: `${first}\n\nRoute: ${route}. It passes ${plural(stops.length, "asset")}. ${sharedLine}`, page: go("safety", b.id) };
}

function safetyAnswer(s: SimState, now: number): LunaAnswer {
  const checks = buildChecks(s, now);
  const overdue = checks.filter((c) => c.state === "overdue");
  const due = checks.filter((c) => c.state === "due");
  const holds = Object.keys(useHolds.getState().holds);
  const holdText = holds.length ? ` ${plural(holds.length, "batch")} on hold.` : "";
  if (overdue.length) return { text: `${plural(overdue.length, "food safety check")} overdue: ${listJoin(overdue.slice(0, 3).map((c) => c.title))}.${holdText}`, page: go("safety") };
  return { text: `Nothing is overdue on food safety: ${plural(checks.length, "check")} are current${due.length ? `, ${due.length} due soon` : ""}.${holdText}`, page: go("safety") };
}

/* ---- procedures, people, tasks, shift ---------------------------- */

/** The procedure whose title, purpose or steps hold the words asked. */
function procedureAnswer(prompt: string): LunaAnswer {
  const words = prompt
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  let best: { sop: (typeof SOPS)[number]; score: number } | undefined;
  for (const sop of SOPS) {
    const hay = `${sop.title} ${sop.purpose ?? ""} ${sop.area ?? ""} ${sop.steps.join(" ")}`.toLowerCase();
    const terms = words.flatMap((w) => [w, ...(SYN[w] ?? [])]);
    const strong = terms.filter((t) => !VERB.has(t) && hay.includes(t)).length;
    if (strong && (!best || strong > best.score)) best = { sop, score: strong };
  }
  if (!best) return { text: `I don't have a procedure for that. Procedures cover ${listJoin(SOP_AREAS)}.`, page: go("sops") };
  const { sop } = best;
  const who = sop.who ? personName(sop.who) : "";
  const head = `${sop.title}${sop.minutes ? ` takes about ${sop.minutes} min` : ""}${who ? `, usually ${who}` : ""}.`;
  const steps = sop.steps.slice(0, 4).map((x, i) => `${i + 1}. ${x}`).join("\n");
  const more = sop.steps.length > 4 ? `\n…and ${sop.steps.length - 4} more on the page.` : "";
  return { text: `${head} ${sop.purpose ?? ""}\n\n${steps}${more}`, page: go("sops", sop.id) };
}

function personIn(p: string): string | undefined {
  for (const person of Object.values(PEOPLE)) {
    const parts = person.name.toLowerCase().split(" ");
    if (new RegExp(`\\b(${parts[0]}|${parts[parts.length - 1]})\\b`).test(p)) return person.key;
  }
  return undefined;
}

function personAnswer(key: string): LunaAnswer {
  const person = PEOPLE[key];
  const mine = openTasks().filter((t) => t.assignee === key).sort((a, b) => a.dueAt - b.dueAt);
  const first = mine[0];
  const tail = first ? ` Next: "${first.title}" at ${clock(first.dueAt)}.` : "";
  return { text: `The twin has no rota. ${person.name} (${person.title}) has ${plural(mine.length, "open task")} today.${tail}`, page: go("tasks") };
}

function shiftAnswer(): LunaAnswer {
  const h = hourNow();
  const crews = ops().crews;
  const on = crews.filter((c) => h >= c.shift[0] && h < c.shift[1]);
  const later = crews.filter((c) => h < c.shift[0]).sort((a, b) => a.shift[0] - b.shift[0]);
  const people = on.reduce((n, c) => n + c.size, 0);
  const who = (c: Crew) => `${c.name} (${PEOPLE[c.lead]?.name ?? c.lead}, ${c.size}, to ${c.shift[1]}:00)`;
  const nextLine = later[0] ? ` ${later[0].name} starts at ${later[0].shift[0]}:00.` : "";
  const head = people === 1 ? "1 person is" : `${formatNumber(people)} people are`;
  return { text: `${head} on shift now: ${listJoin(on.map(who))}.${nextLine}`, page: go("tasks") };
}

function labourAnswer(now: number): LunaAnswer {
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const rows = ops().crews.map((c) => ({ c, min: crewLoad(c.id, dayStart).planned }));
  const total = rows.reduce((n, r) => n + r.min, 0);
  const list = rows.filter((r) => r.min > 0).map((r) => `${r.c.name} ${formatNumber(r.min / 60, 1)} h`);
  return { text: `The twin has no wages or timesheets, so it can't give a labour cost. Crew time planned for today is ${formatNumber(total / 60, 1)} h${list.length ? `: ${listJoin(list)}` : ""}.`, page: go("tasks") };
}

function lateAnswer(now: number): LunaAnswer {
  const late = lateTasks(now).sort((a, b) => a.dueAt - b.dueAt);
  if (!late.length) return { text: `No task is late. ${plural(openTasks().length, "task")} still open.`, page: go("tasks") };
  const one = (t: Task) => `• ${t.title}, due ${clock(t.dueAt)}, ${personName(t.assignee)}`;
  return { text: `${plural(late.length, "task")} ${late.length === 1 ? "is" : "are"} late, starting with "${late[0].title}" (due ${clock(late[0].dueAt)}).\n\n${late.slice(0, 5).map(one).join("\n")}`, page: go("tasks", late[0].id) };
}

/** What to do first: the desk's alerts, then late tasks, then what the brief watches, then the next task. */
function priorityAnswer(s: SimState, role: Role, now: number): LunaAnswer {
  const mine = open(s).filter((a) => onDesk(a, role)).sort((a, b) => sevRank(a) - sevRank(b));
  if (mine.length) {
    const a = mine[0];
    return { text: `Start with [[${a.assetId}]]: ${lower(a.recommendation.title)}. ${a.detail}`, alertId: a.id };
  }
  const late = lateTasks(now).sort((a, b) => a.dueAt - b.dueAt)[0];
  if (late) return { text: `Start with the late task "${late.title}", due ${clock(late.dueAt)}, ${personName(late.assignee)}.`, page: go("tasks", late.id) };
  const w = watchList(s, role)[0];
  if (w) return { text: `Nothing is late. Look at [[${w.assetId}]]: ${w.detail}.` };
  const next = openTasks().filter((t) => t.status === "doing" || t.dueAt >= now).sort((a, b) => a.dueAt - b.dueAt)[0];
  if (next) return { text: `Nothing needs you. The next task is "${next.title}" at ${clock(next.dueAt)}.`, page: go("tasks", next.id) };
  return { text: "Nothing needs you right now. The facility is steady." };
}

/** Empty towers now, the lots that will free theirs, and the next move-in. */
function spaceAnswer(s: SimState, now: number): LunaAnswer {
  const towers = Object.values(s.assets).filter((a) => a.kind === "TOWER");
  const empty = towers.filter((t) => !t.batchId);
  const leaving = towers.filter((t) => t.batchId && ["HARVEST", "QUALITY", "COLD_CHAIN"].includes(s.batches[t.batchId]?.stage ?? ""));
  const next = openTasks().filter((t) => /into towers|transplant|move .* into/i.test(t.title) && t.dueAt >= now).sort((a, b) => a.dueAt - b.dueAt)[0];
  const first = empty.length ? `${plural(empty.length, "tower")} empty now: ${listJoin(empty.slice(0, 6).map((t) => `[[${t.id}]]`))}.` : `No tower is empty: ${towers.length - empty.length} of ${towers.length} hold a batch.`;
  const parts = [first];
  if (leaving.length) parts.push(`${plural(leaving.length, "tower")} hold lots in harvest or later and free up as those lots leave.`);
  if (next) parts.push(`Next move-in: "${next.title}" at ${clock(next.dueAt)}.`);
  parts.push("Bookings beyond today are not in the twin, so this is what is empty now.");
  return { text: parts.join(" "), page: go("planning") };
}

/** Verb agreement for the use labels: "Glasshouse lights are", "Cooling and dehumidification is". */
const USE_VERB: Record<string, string> = { glass: "are", lights: "are", cooling: "is", cold: "are", pumps: "is", line: "is" };

function energyAnswer(s: SimState, now: number, p: string): LunaAnswer {
  const m = dayModel(s, EXAMPLE_TARIFF, now);
  const top = m.shareByUse.indexOf(Math.max(...m.shareByUse));
  const vs = m.vsTypicalPct;
  const lead = `**${formatNumber(m.todayTotal)} kWh** used so far today, **$${formatNumber(m.costSoFar, 2)}** on the example tariff, ${formatNumber(Math.abs(vs))} % ${vs >= 0 ? "above" : "below"} a typical day by this hour.`;
  const tonight = /tonight|this evening/.test(p) ? " The twin has today so far, not a forecast for tonight." : "";
  const use = USES[top];
  return { text: `${lead} ${USE_LABEL[use]} ${USE_VERB[use]} the biggest load, ${formatNumber((m.shareByUse[top] ?? 0) * 100)} % of today.${tonight}`, page: go("energy") };
}

function waterAnswer(s: SimState): LunaAnswer {
  return { text: `The twin doesn't meter water use, so I can't total today's water. Tank levels show the draw: [[TANK-B]] at ${formatNumber(s.assets["TANK-B"].metrics.level?.value ?? 0)} %.`, page: go("irrigation") };
}

function weatherAnswer(s: SimState): LunaAnswer {
  const rooms = ["V1", "V2", "G1", "G2", "G3"].filter((id) => s.assets[id]);
  const ok = rooms.filter((id) => Object.values(s.assets[id].metrics).every((m) => !m || m.key === "level" || inBand(m))).length;
  const m = momentAt("kent", 0);
  if (m.source !== "none") return { text: `It is ${Math.round(m.weather.temp) || 0} °C in Kent now, ${skyWords(m.weather).toLowerCase()}, with wind at ${Math.round(m.weather.wind)} km/h. Inside, ${ok} of ${rooms.length} growing rooms are in band.` };
  return { text: `The weather service can't be reached, so I can't say what it is like outside. Inside, ${ok} of ${rooms.length} growing rooms are in band.` };
}

/** Where the cameras and the operations store say a crop or a robot stands. */
function standupAnswer(s: SimState, role: Role, now: number): LunaAnswer {
  const b = shiftBrief(s, role);
  const pct = Math.round((s.kpis.yieldTodayKg / pacedPlanKg(s, now)) * 100);
  return { text: `${plain(b.headline)} Harvest is ${formatKg(s.kpis.yieldTodayKg)}, ${pct} % of the plan for this time of day. Grade-A pack-out is ${formatNumber(s.kpis.gradeA, 1)} %.` };
}

function attentionAnswer(s: SimState, role: Role, heads: string): LunaAnswer {
  const alerts = open(s).sort((a, b) => sevRank(a) - sevRank(b));
  const mine = alerts.filter((a) => onDesk(a, role));
  // Nothing is out of band, but the brief is watching something: say what, and where.
  const watch = mine.length ? [] : watchList(s, role).slice(0, 4);
  if (watch.length) return { text: `Nothing urgent. ${watch.length === 1 ? "One thing" : `${watch.length} things`} to watch:\n\n${watch.map((w) => `• [[${w.assetId}]] · ${w.detail}`).join("\n")}${heads}` };
  if (!mine.length) return { text: `Nothing on your desk is out of band right now.${heads}` };
  const lines = mine.slice(0, 4).map((a) => `• **${a.severity === "CRITICAL" ? "Critical" : "Watch"}** · [[${a.assetId}]] · ${a.title.split(" — ")[0]}. Suggested: ${lower(a.recommendation.title)}.`);
  return { text: `${plural(mine.length, "open item")} for you, most urgent first:\n\n${lines.join("\n")}\n\nI've attached the top one. Approve it and I'll verify the recovery.${heads}`, alertId: mine[0].id };
}

function cropAnswer(s: SimState): LunaAnswer {
  const bs = Object.values(s.batches);
  const best = [...bs].sort((a, b) => b.gradeA - a.gradeA)[0];
  const watch = bs.filter((b) => b.health !== "HEALTHY");
  const watchText = watch.length ? ` On watch: ${listJoin(watch.map((b) => `[[${b.id}]]`))}.` : " None is on watch.";
  return { text: `By Grade-A share, [[${best.id}]] (${best.cropName}, ${best.variety}) is doing best at ${formatNumber(best.gradeA * 100, 1)} %.${watchText}`, page: go("crops") };
}

function bandwidthAnswer(s: SimState): LunaAnswer {
  const images = s.cv.G1.imagesToday + s.cv.G2.imagesToday + s.cv.G3.imagesToday;
  const raw = (images * 4.2) / 1024;
  const synced = (Object.keys(s.cv.G1.plants).length * 3 * 9.2 * 1.15) / 1024 + images * 0.00009;
  return { text: `Today the three scout bots have taken **${formatNumber(images)} images** (~${formatNumber(raw)} GB). None of them left the site. [[EDGE-01]] runs truss, ripeness and pest models locally and syncs **${formatNumber(synced, 1)} MB** of plant state, a **${formatNumber((1 - synced / 1024 / raw) * 100, 3)} %** reduction. That's why this twin stays live over a 12 Mbps LTE uplink, and why it loads instantly: you're looking at the crop's state, not its photos.` };
}

/** The on-time figure, read from the sim. */
const dispatchRate = (s: SimState): LunaAnswer => ({ text: `On-time dispatch is **${formatNumber(s.kpis.onTimeDispatch, 1)} %** this month.`, page: go("dispatch") });

/** One specific row: pest or pick, from the cameras. */
function rowAnswer(s: SimState, row: string, p: string): string | undefined {
  return p.includes("pest") ? rowPestAnswer(s, row) : p.includes("pick") || p.includes("ripe") ? rowPickAnswer(s, row) : undefined;
}

/** Procedure-style questions: "How do I …", "procedure", "steps". */
const PROCEDURE_Q = /^how (do|should|can|would) (i|we|you)|how to |procedure|\bsop\b|steps? (for|to)/;

export function reply(prompt: string, s: SimState, role: Role): LunaAnswer {
  const p = prompt.toLowerCase();
  const now = clockNow();
  const has = (re: RegExp) => re.test(p);
  const alerts = open(s).sort((a, b) => sevRank(a) - sevRank(b));
  const idMatch = findId(prompt, s);
  const ids = namedIds(prompt, s);
  const rooms = ids.filter((id) => isRoomId(s, id));

  // A row named with pests or picking: what the cameras say about that row.
  if (idMatch && s.assets[idMatch[1]]?.kind === "ROW") {
    const t = rowAnswer(s, idMatch[1], p);
    if (t) return { text: t };
  }
  if (idMatch && p.startsWith("status of")) {
    const id = idMatch[1];
    const a = s.assets[id];
    if (a) return { text: `[[${id}]] · ${a.name}: ${assetSummary(a, s)}` };
  }
  if (PROCEDURE_Q.test(p)) return procedureAnswer(prompt);
  // A truck named: its load, whatever else is in the question.
  const truck = ids.find((id) => id.startsWith("TRK-") && s.assets[id]);
  if (truck && !has(/why|explain/)) return truckAnswer(s, truck);
  // "Why …" about one thing with an open alert: explain the alert and attach the fix.
  if (idMatch && has(/^why|explain/) && !isRoomId(s, idMatch[1])) {
    const a = s.alerts.find((x) => x.assetId === idMatch[1] && x.status !== "RESOLVED");
    if (a) {
      const at = a.batchIds.length ? `\n\nAt risk: ${a.batchIds.map((b) => `[[${b}]]`).join(", ")}.` : "";
      return { text: `**${a.title}**\n\n${a.detail} ${a.recommendation.rationale}${at}\n\n${a.status === "RESOLVING" ? "The fix is already applied and I'm verifying the recovery." : "My recommendation is attached."}`, alertId: a.id };
    }
  }
  // A lot named: its trace for food-safety words, else where it is and whether it makes its truck.
  const lot = ids.find((id) => s.batches[id]);
  if (lot && has(/trace|lot|food|swab|recall|safe|hold/)) return traceAnswer(s, s.batches[lot]);
  if (lot) return batchAnswer(s, s.batches[lot], p);
  if (has(/food safe|food safety|haccp|swab|recall|on hold|checks? (due|overdue)/)) return safetyAnswer(s, now);
  if (has(/on.?time/)) return dispatchRate(s);
  if (has(/\borders?\b|at risk|make the/)) return ordersAnswer(s, now);

  // Climate and water: a room named, or the tank yard it is fed from.
  if (has(/irrigat|fertig|feed/)) return irrigationAnswer(s, rooms[0], p);
  if (has(/compare|\bvs\b|versus|better|than|difference/) || (rooms.length === 2 && has(/\bor\b|\band\b/))) {
    if (rooms.length >= 2) return compareAnswer(s, rooms);
  }
  if (rooms.length === 1 && !has(/why|explain/)) {
    const key = metricAsked(p);
    if (key) return metricAnswer(s, rooms[0], key);
    if (has(/per plant/)) return yieldPerPlant(s, rooms[0]);
  }
  if (rooms.length && has(/why|warm|hot|climate|okay|\bok\b|fine|status|doing|how is|how's|vpd|humid/)) return roomClimate(s, rooms[0], p);

  if (has(/pest|whitefly|botrytis|aphid|mildew|scout|spray|biocontrol|beneficial|encarsia|disease/)) return pestAnswer(s, p);

  if (ids.some((id) => s.assets[id]?.kind === "AMR")) return robotAnswer(s, ids.find((id) => s.assets[id]?.kind === "AMR")!);
  if (has(/robot|amr|charg|battery|fleet/)) return fleetAnswer(s, has(/charg|battery|need/));
  if (has(/hvac|cooling|dehumid|fan coil|heating|climate unit|air con/)) return hvacAnswer(s, ids);
  if (has(/cold|reefer|chill|fridge|freezer/)) return coldAnswer(s);

  if (has(/first|priorit|next step|what now|where do i start|should i do/)) return priorityAnswer(s, role, now);
  const heads = (() => {
    const team = alerts.filter((a) => !onDesk(a, role));
    return team.length ? `\n\n${teamLine(team)}` : "";
  })();
  if (has(/attention|needs me|need me|what needs|what's wrong|whats wrong|urgent|alert|risk/)) return attentionAnswer(s, role, heads);

  const person = personIn(p);
  if (person) return personAnswer(person);
  if (has(/labou?r|wage|payroll|overtime|staff cost|cost of staff/)) return labourAnswer(now);
  if (has(/shift|on now|who's on|who is on|how many people|staff|team/)) return shiftAnswer();
  if (has(/late|overdue|behind|task|to do|todo/)) return lateAnswer(now);
  if (has(/space|free|empty|slot|capacity|planning|bookings?/)) return spaceAnswer(s, now);
  if (has(/energy|electric|power|kwh|tariff|\bkw\b|cost tonight/)) return energyAnswer(s, now, p);
  if (has(/how much water|water (use|used)|litres|liters/)) return waterAnswer(s);
  if (has(/weather|outside|outdoor|forecast for the day/)) return weatherAnswer(s);

  if (has(/pick|picker|picking|crews? go|rows? (to|should)/)) {
    if (has(/week/) && has(/hour|how many|how much|kg|total/)) return pickWeekAnswer(s);
    if (has(/how much|how many|total|kg/)) return pickTotalAnswer(s);
    return pickPlanAnswer(s);
  }
  if (has(/forecast|two weeks|14.?day|fortnight|next week/)) return forecastAnswer(s);
  if (has(/tomato|yield|ripe|harvest|kg|compartment/)) return yieldAnswer(s);

  if (/\btank[ -]?b\b|\bstock b\b/.test(p) || ids.includes("TANK-B")) {
    if (has(/order|deliver|placed|covered/)) return stockBAnswer(s);
    return tankAnswer(s, "TANK-B", p);
  }
  if (ids.some((id) => s.assets[id]?.kind === "TANK")) return tankAnswer(s, ids.find((id) => s.assets[id]?.kind === "TANK"), p);
  if (has(/tank|nutrient|stock|reorder|drain|mix|\bph\b|\bec\b|reservoir/)) return tankAnswer(s, undefined, p);
  if (has(/bandwidth|data|photo|image|uplink|sending|bytes/)) return bandwidthAnswer(s);
  if (has(/stand|summary|summar|brief|overview|how is the (site|facility|day)|how's the (site|facility|day)/)) return standupAnswer(s, role, now);
  if (has(/which crop|best crop|crop is doing|best batch/)) return cropAnswer(s);

  if (idMatch) {
    const id = idMatch[1];
    const a = s.assets[id];
    if (a) return { text: `[[${id}]] · ${a.name}: ${assetSummary(a, s)}` };
  }
  return { text: "I can't answer that from the twin. I can show what needs you, tomato yield, the harvest forecast, pests, the tanks, a room's climate, a robot, a batch, late tasks, or who is on shift." };
}

