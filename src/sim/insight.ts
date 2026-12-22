import { formatNumber } from "@/lib/format";
import { summarise } from "./cv";
import { ZONE_BY_ID } from "./layout";
import { watchList } from "./luna";
import { inBand } from "./metrics";
import type { Role } from "./store";
import { STAGES, type Asset, type SimState, type ZoneId } from "./types";

/**
 * The one-line read the Ask Luna bar shows about whatever the user has
 * picked, plus a few questions worth asking about it. These are composed
 * from the twin's (simulated) state by rules, not written by a model: the
 * bar says what the data says, and the prompts route into Ask Luna.
 */

export type Subject =
  | { kind: "site" }
  | { kind: "zone"; id: ZoneId }
  | { kind: "asset"; id: string }
  | { kind: "batch"; id: string }
  | { kind: "plant"; id: string; row: string };

export type InsightTone = "ok" | "warn" | "crit";

export interface Prompt {
  label: string;
  prompt: string;
}

export interface Insight {
  /** Short name of the subject (shown as a tag). */
  tag: string;
  /** The subject in words that don't repeat its name ("this row"), when one thing is picked rather than a place. */
  noun?: string;
  /** The read, in plain words. */
  text: string;
  tone: InsightTone;
  prompts: Prompt[];
}

const kg = (v: number) => (v >= 10_000 ? `${formatNumber(v / 1000, 1)} t` : `${formatNumber(v)} kg`);
const plural = (n: number, w: string) => `${formatNumber(n)} ${w}${n === 1 ? "" : "s"}`;
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Share of the day's harvest plan that should be in by now (05:00–17:00). */
export function paceShare(now: number) {
  const d = new Date(now);
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}

const P = {
  needs: { label: "What needs me?", prompt: "What needs my attention right now?" },
  yield: { label: "Tomato yield", prompt: "What will the tomato compartments yield this week?" },
  standup: { label: "Stand-up summary", prompt: "Give me a one-paragraph summary for stand-up." },
  pests: { label: "Pest pressure", prompt: "Where are the cameras seeing pest pressure?" },
  pick: { label: "Pick plan", prompt: "Where should the picking crews go tomorrow?" },
  forecast: { label: "14-day forecast", prompt: "What's the harvest forecast for the next two weeks?" },
  tanks: { label: "Tank levels", prompt: "How are the fertigation tanks?" },
  v2: { label: "Why is V2 warm?", prompt: "Why is Grow Room V2 running warm?" },
  bandwidth: { label: "Camera data", prompt: "How much data are the cameras sending off-site?" },
  let: { label: "Where's LET-1124?", prompt: "Where is LET-1124 and will it make the 14:00 truck?" },
} satisfies Record<string, Prompt>;

function openAlerts(s: SimState) {
  return s.alerts.filter((a) => a.status === "OPEN");
}

function toneFrom(sev?: string): InsightTone {
  return sev === "CRITICAL" ? "crit" : sev === "WARNING" ? "warn" : "ok";
}

function site(s: SimState, role: Role, now: number): Insight {
  const k = s.kpis;
  const pace = (k.yieldTodayKg / Math.max(1, k.yieldPlanKg * paceShare(now)) - 1) * 100;
  const open = openAlerts(s);
  const w = watchList(s, role);
  const worst = open.find((a) => a.severity === "CRITICAL") ?? open[0];
  const tail = worst ? `${worst.assetId} ${lc(worst.title.split(" — ")[0])}` : w.length ? `watch ${w.map((x) => x.label).slice(0, 2).join(", ")}` : "every room in band";
  return {
    tag: "Campus",
    text: `${kg(k.yieldTodayKg)} harvested, ${formatNumber(Math.abs(pace), 0)} % ${pace >= 0 ? "ahead of" : "behind"} plan · ${tail}`,
    tone: worst ? toneFrom(worst.severity) : w.length ? "warn" : "ok",
    prompts: [P.needs, P.yield, P.standup],
  };
}

function zone(s: SimState, id: ZoneId): Insight {
  const z = ZONE_BY_ID[id];
  const open = openAlerts(s).filter((a) => a.zoneId === id);
  const worst = open.find((a) => a.severity === "CRITICAL") ?? open[0];
  const alertBit = worst ? ` · ${worst.assetId} ${lc(worst.title.split(" — ")[0])}` : "";
  const a = (x: string) => s.assets[x] as Asset | undefined;
  let text = "";
  let prompts: Prompt[] = [P.needs, P.forecast];
  switch (id) {
    case "GH": {
      const g1 = summarise(Object.values(s.cv.G1.plants), "TOMATO");
      const g2 = summarise(Object.values(s.cv.G2.plants), "TOMATO");
      const g3 = summarise(Object.values(s.cv.G3.plants), "CUCUMBER");
      const pests = g1.pestPlants + g2.pestPlants + g3.pestPlants;
      text = `${kg(g1.readyKg7d + g2.readyKg7d)} of tomatoes ripe in 7 days, ${kg(g3.readyKg7d)} cucumbers · ${pests ? `${plural(pests, "plant")} with pests` : "no pests"}`;
      prompts = [P.yield, P.pick, P.pests];
      break;
    }
    case "V1":
    case "V2": {
      const room = a(id)!;
      const towers = Object.values(s.assets).filter((t) => t.kind === "TOWER" && t.zoneId === id);
      const growing = towers.filter((t) => t.status === "ACTIVE").length;
      const vpd = room.metrics.vpd!;
      text = `${growing} of ${towers.length} towers growing · VPD ${formatNumber(vpd.value, 2)} kPa, ${inBand(vpd) ? "in band" : "outside its band"}`;
      prompts = id === "V2" ? [P.v2, P.let, P.needs] : [{ label: "Status of V1", prompt: "Status of V1" }, P.needs, P.forecast];
      break;
    }
    case "UTIL": {
      const tanks = Object.values(s.assets).filter((t) => t.zoneId === "UTIL" && t.detail?.daysLeft !== undefined).sort((x, y) => Number(x.detail!.daysLeft) - Number(y.detail!.daysLeft));
      const low = tanks[0];
      text = low ? `${low.id} runs out first, in about ${formatNumber(Number(low.detail!.daysLeft), 1)} days (${formatNumber(low.metrics.level?.value ?? 0)} % full)` : "Tanks and plant running";
      prompts = [P.tanks, { label: `Why ${low?.id ?? "TANK-B"}?`, prompt: `Status of ${low?.id ?? "TANK-B"}` }, P.needs];
      break;
    }
    case "HARV":
      text = `Line running ${formatNumber(s.kpis.traysPerHour)} trays an hour, ${formatNumber(((s.kpis.traysPerHour - 240) / 240) * 100, 0)} % vs plan`;
      prompts = [P.let, P.needs, P.forecast];
      break;
    case "QA": {
      const m = a("QA-02")?.metrics.passRate;
      text = m ? `Grade-A pass ${formatNumber(m.value, 1)} % on the line now · ${formatNumber(s.kpis.gradeA, 1)} % over 30 days` : `Grade-A ${formatNumber(s.kpis.gradeA, 1)} % over 30 days`;
      prompts = [P.let, P.needs, P.standup];
      break;
    }
    case "COLD": {
      const rooms = ["CR-1", "CR-2"].map(a).filter(Boolean) as Asset[];
      const p = rooms.reduce((n, r) => n + Number(r.detail?.pallets ?? 0), 0);
      const cap = rooms.reduce((n, r) => n + Number(r.detail?.capacity ?? 0), 0);
      text = `${p} of ${cap} pallet positions used · ${formatNumber(s.kpis.onTimeDispatch, 1)} % dispatched on time`;
      prompts = [P.let, { label: "Status of TRK-2", prompt: "Status of TRK-2" }, P.needs];
      break;
    }
    case "PROP": {
      const germ = ["GERM-01", "GERM-02", "GERM-03"].map((x) => a(x)?.metrics.germination?.value ?? 0);
      text = `Germination ${formatNumber(germ.reduce((x, y) => x + y, 0) / 3, 1)} % across three chambers · ${formatNumber(Number(a("SEED-01")?.detail?.sownToday ?? 0))} cells sown today`;
      prompts = [P.forecast, P.needs, P.standup];
      break;
    }
    case "PACK": {
      const seal = a("SEAL-01");
      text = `${formatNumber(Number(seal?.detail?.packedToday ?? 0))} packed today · ${lc(seal?.activity ?? "running")}`;
      prompts = [P.let, P.needs, P.standup];
      break;
    }
    default:
      text = "Running";
  }
  return { tag: z.short, text: text + alertBit, tone: worst ? toneFrom(worst.severity) : "ok", prompts };
}

function rowRead(s: SimState, a: Asset) {
  const comp = s.cv[a.roomId ?? ""];
  const row = comp?.rows.find((r) => r.id === a.id);
  if (!comp || !row) return undefined;
  return { comp, sum: summarise(row.plantIds.map((id) => comp.plants[id]), comp.crop) };
}

function asset(s: SimState, id: string): Insight | undefined {
  const a = s.assets[id];
  if (!a) return undefined;
  const alert = s.alerts.find((x) => x.assetId === id && x.status === "OPEN");
  const tone: InsightTone = alert ? toneFrom(alert.severity) : a.status === "ALERT" ? "crit" : a.status === "WATCH" ? "warn" : "ok";
  const why: Prompt[] = alert ? [{ label: "Why is it flagged?", prompt: `Why is ${id} flagged?` }] : [];
  const status: Prompt = { label: "How is it doing?", prompt: `Status of ${id}` };
  const tag = a.kind === "ROW" ? a.name : id;
  const lead = alert ? `${lc(alert.title.split(" — ")[0])}` : "";
  const join = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" · ");
  switch (a.kind) {
    case "ROW": {
      const r = rowRead(s, a);
      if (!r) break;
      const { sum } = r;
      const pest = sum.pests[0];
      return {
        tag,
        text: join(`${kg(sum.readyKg7d)} ready in 7 days`, pest ? `${pest.kind.toLowerCase()} on ${plural(pest.plants, "plant")}` : "no pests", `${sum.plants} plants seen`),
        tone: pest ? "warn" : tone,
        prompts: [{ label: "When to pick it?", prompt: `When should we pick ${id}?` }, { label: pest ? "Pests here?" : "Any pests?", prompt: `Pests on ${id}?` }, P.pick],
      };
    }
    case "TOWER": {
      const b = a.batchId ? s.batches[a.batchId] : undefined;
      const out = Object.values(a.metrics).filter((m) => m && !inBand(m));
      return {
        tag,
        text: b ? join(lead, `${b.cropName} ${b.variety}, day ${b.cycleDay} of ${b.cycleDays}`, out.length ? `${out.map((m) => m!.label).join(", ")} off recipe` : "on recipe") : "Empty, being sanitised for the next transplant",
        tone,
        prompts: [...why, ...(b ? [{ label: `Where's ${b.id}?`, prompt: `Where is ${b.id}?` }] : []), status, ...(a.zoneId === "V2" ? [P.v2] : [])].slice(0, 3),
      };
    }
    case "TANK": {
      const lvl = a.metrics.level?.value ?? 0;
      const d = a.detail?.daysLeft;
      return { tag, text: join(lead, `${formatNumber(lvl)} % full`, d ? `about ${d} days left at today's draw` : lc(a.activity)), tone: d && Number(d) < 3 ? "warn" : tone, prompts: [...why, status, P.tanks].slice(0, 3) };
    }
    case "ROOM":
    case "COMPARTMENT": {
      const vpd = a.metrics.vpd;
      const t = a.metrics.temp;
      const comp = a.kind === "COMPARTMENT" ? s.cv[id] : undefined;
      const ripe = comp ? summarise(Object.values(comp.plants), comp.crop).readyKg7d : 0;
      return {
        tag,
        text: join(lead, vpd && `VPD ${formatNumber(vpd.value, 2)} kPa ${inBand(vpd) ? "in band" : "out of band"}`, t && `${formatNumber(t.value, 1)} °C`, comp && `${kg(ripe)} ripe in 7 days`),
        tone,
        prompts: [...why, ...(id === "V2" ? [P.v2] : []), status, comp ? (comp.crop === "TOMATO" ? P.yield : P.forecast) : P.needs].slice(0, 3),
      };
    }
    case "AMR": {
      const bat = a.metrics.battery?.value;
      return { tag, text: join(lead, a.activity, bat !== undefined && `battery ${formatNumber(bat)} %`), tone, prompts: [...why, status, P.needs].slice(0, 3) };
    }
    case "TRUCK":
      return { tag, text: join(lead, a.activity, a.metrics.temp && `reefer ${formatNumber(a.metrics.temp.value, 1)} °C`), tone, prompts: [...why, status, P.let].slice(0, 3) };
    case "CAMERA":
    case "EDGE":
      return { tag, text: join(lead, a.activity, "photos stay on site, only plant state syncs"), tone, prompts: [P.bandwidth, P.pests, status] };
  }
  // Anything else: the alert, or its activity and the first reading.
  const m = Object.values(a.metrics).find(Boolean);
  const out = Object.values(a.metrics).filter((x) => x && !inBand(x));
  return {
    tag,
    text: join(lead || a.activity, m && `${m.label} ${formatNumber(m.value, m.precision)} ${m.unit}`.trim(), out.length ? `${out.map((x) => x!.label).join(", ")} out of band` : Object.keys(a.metrics).length ? "readings in band" : undefined),
    tone,
    prompts: [...why, status, ...(a.batchId ? [{ label: `Where's ${a.batchId}?`, prompt: `Where is ${a.batchId}?` }] : []), P.needs].slice(0, 3),
  };
}

function batch(s: SimState, id: string): Insight | undefined {
  const b = s.batches[id];
  if (!b) return undefined;
  const st = STAGES.find((x) => x.key === b.stage)!;
  const due = b.order ? new Date(b.order.dueAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  const tone: InsightTone = b.health === "AT_RISK" ? "crit" : b.health === "WATCH" ? "warn" : "ok";
  return {
    tag: id,
    text: [`${b.cropName} ${b.variety} in ${st.label.toLowerCase()}, ${formatNumber(b.stageProgress * 100)} %`, `${kg(b.forecastKg)} forecast`, b.order && `for ${b.order.customer.split(" · ")[0]} at ${due}`].filter(Boolean).join(" · "),
    tone,
    prompts: [{ label: `Where's ${id}?`, prompt: `Where is ${id}?` }, ...(b.order ? [{ label: "Will it make the truck?", prompt: `Will ${id} make the ${due} truck?` }] : []), P.needs].slice(0, 3),
  };
}

function plant(s: SimState, id: string, rowId: string): Insight | undefined {
  const comp = s.cv[rowId.slice(0, 2)];
  const p = comp?.plants[id];
  if (!p) return undefined;
  const sum = summarise([p], comp.crop);
  const ready = p.seen.trusses.filter((t) => t.ripeness >= (comp.crop === "TOMATO" ? 3.4 : 3.6)).reduce((n, t) => n + t.fruits, 0);
  const pest = p.seen.pest && p.seen.pestLevel > 0.08 ? p.seen.pest : undefined;
  return {
    tag: id,
    text: [`${plural(sum.fruits, "fruit")} on ${plural(sum.trusses, "truss")}${ready ? `, ${ready} ready to pick` : ""}`, `head at ${formatNumber(p.seen.height, 2)} m`, pest ? `${pest.toLowerCase()} seen` : "no pests"].join(" · "),
    tone: pest ? "warn" : "ok",
    prompts: [{ label: `Status of ${rowId}`, prompt: `Status of ${rowId}` }, { label: "When to pick the row?", prompt: `When should we pick ${rowId}?` }, P.pests],
  };
}

/** What to call each kind of thing when its name is already on screen. */
const NOUN: Record<Asset["kind"], string> = {
  TOWER: "this tower",
  ROOM: "this room",
  COMPARTMENT: "this compartment",
  DOSING: "this dosing station",
  HVAC: "this HVAC unit",
  SEEDER: "this seeding line",
  GERMINATION: "this chamber",
  AMR: "this robot",
  HARVESTER: "this harvester",
  CONVEYOR: "this line",
  QA: "this QA station",
  WASHER: "this wash line",
  SEALER: "this sealer",
  COLD_ROOM: "this cold room",
  DOCK: "this dock door",
  TRUCK: "this truck",
  CAMERA: "this scout bot",
  ROW: "this row",
  TANK: "this tank",
  EDGE: "this edge node",
};

function nounFor(s: SimState, subject: Subject): string | undefined {
  if (subject.kind === "plant") return "this plant";
  if (subject.kind === "batch") return s.batches[subject.id] ? "this batch" : undefined;
  const a = subject.kind === "asset" ? s.assets[subject.id] : undefined;
  return a && NOUN[a.kind];
}

export function insightFor(s: SimState, subject: Subject, role: Role, now: number): Insight {
  return { ...read(s, subject, role, now), noun: nounFor(s, subject) };
}

function read(s: SimState, subject: Subject, role: Role, now: number): Insight {
  switch (subject.kind) {
    case "zone":
      return zone(s, subject.id);
    case "asset":
      return asset(s, subject.id) ?? site(s, role, now);
    case "batch":
      return batch(s, subject.id) ?? site(s, role, now);
    case "plant":
      return plant(s, subject.id, subject.row) ?? asset(s, subject.row) ?? site(s, role, now);
    default:
      return site(s, role, now);
  }
}

/** Short words for the row answer: what the cameras say about picking one row. */
export function rowPickAnswer(s: SimState, id: string): string | undefined {
  const a = s.assets[id];
  if (!a || a.kind !== "ROW") return undefined;
  const r = rowRead(s, a);
  if (!r) return undefined;
  const { sum, comp } = r;
  const red = sum.stages[4] + sum.stages[5];
  const turning = sum.stages[2] + sum.stages[3];
  const crop = comp.crop === "TOMATO" ? "tomatoes" : "cucumbers";
  const pest = sum.pests[0];
  const when = red > turning ? "I'd put it on tomorrow's first pass" : turning > red * 2 ? "I'd pick it in about 3 days, once the turning trusses colour" : "I'd pick it the day after tomorrow";
  return `From the last camera pass, [[${id}]] has **${formatNumber(red)} ${crop}** at light-red or red and ${formatNumber(turning)} turning; **${kg(sum.readyKg7d)}** is ready within 7 days. ${when}.${pest ? ` Cameras flag ${pest.kind.toLowerCase()} on ${plural(pest.plants, "plant")}, so pick it last and send a scout first.` : " No pest pressure, so it can be picked in any order."}`;
}

export function rowPestAnswer(s: SimState, id: string): string | undefined {
  const a = s.assets[id];
  if (!a || a.kind !== "ROW") return undefined;
  const r = rowRead(s, a);
  if (!r) return undefined;
  const { sum } = r;
  if (!sum.pests.length) return `No pest pressure on [[${id}]] on the last pass: ${formatNumber(sum.plants)} plants imaged, none above the flag threshold.`;
  return `On [[${id}]] the cameras flag ${sum.pests.map((p) => `**${p.kind.toLowerCase()}** on ${plural(p.plants, "plant")}`).join(" and ")}. Switch on the **Pests** lens to see which plants, and send a scout to confirm before releasing biocontrol.`;
}
