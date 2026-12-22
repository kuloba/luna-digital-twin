import { summarise } from "@/sim/cv";
import type { CompartmentCv, PestKind } from "@/sim/types";
import type { Scouting, Treatment, TreatmentKind } from "@/studio/ops";

/**
 * Pest and scouting data for the Pests page. The camera side is derived from
 * sim.cv with summarise(), so every count here matches the rest of the twin.
 * The hand counts and treatments come from the shared ops store.
 */

/** Same threshold summarise() uses to call a plant flagged. */
export const FLAG_LEVEL = 0.08;

export const COMPARTMENTS = ["G1", "G2", "G3"] as const;

/** Unit for a hand count, per pest (what the scout counts). */
export const SCOUT_UNIT: Record<PestKind, string> = {
  Whitefly: "adults per card",
  Aphids: "colonies",
  Botrytis: "plants",
  "Powdery mildew": "lesions per 10 leaves",
};

export const KIND_LABEL: Record<TreatmentKind, string> = { biocontrol: "Biocontrol", spray: "Spray", cultural: "Cultural" };

/** Products a grower can start for each pest, with the kind of treatment each one is. */
export const PRODUCTS: Record<PestKind, { kind: TreatmentKind; product: string }[]> = {
  Whitefly: [
    { kind: "biocontrol", product: "Encarsia formosa wasps" },
    { kind: "spray", product: "Insecticidal soap, 1 %" },
    { kind: "cultural", product: "Deleaf and bag the lower canopy" },
  ],
  Aphids: [
    { kind: "biocontrol", product: "Aphidius colemani wasps" },
    { kind: "spray", product: "Insecticidal soap, 1 %" },
    { kind: "cultural", product: "Cut out colonised shoots" },
  ],
  Botrytis: [
    { kind: "spray", product: "Bacillus biofungicide" },
    { kind: "cultural", product: "Leaf removal and extra venting" },
  ],
  "Powdery mildew": [
    { kind: "spray", product: "Potassium bicarbonate spray" },
    { kind: "cultural", product: "Leaf removal and extra venting" },
  ],
};

/** Recheck choices, in days from today, always at 08:00 unless the list says otherwise. */
export const RECHECK_OPTIONS = [
  { days: 2, label: "In 2 days" },
  { days: 3, label: "In 3 days" },
  { days: 7, label: "In 7 days" },
];

/** Pests in the order they are listed in the group picker. */
export const PESTS: PestKind[] = ["Whitefly", "Botrytis", "Powdery mildew", "Aphids"];

const DAY = 86_400_000;

/** Time on a demo day from now: dayAt(0, 16) is 16:00 today. */
export function dayAt(now: number, days: number, hour: number, minute = 0) {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

const hm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** "today 15:00", "tomorrow 09:00" or "Thu 08:00", relative to now. */
export function whenLabel(t: number, now: number) {
  const d = new Date(t);
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return `today ${hm(t)}`;
  if (t - now < 2 * DAY && new Date(now + DAY).toDateString() === d.toDateString()) return `tomorrow ${hm(t)}`;
  return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${hm(t)}`;
}

/** "94.6 %"-style pressure, unit once, thin gap. */
export const pct = (v: number) => `${Math.round(v * 100)}\u2009%`;

export const rowNo = (rowId: string) => Number(rowId.slice(-2));
export const compOf = (rowId: string) => rowId.slice(0, 2);

export interface PlantFlag {
  plant: string;
  /** 1-based position along the row, P01 to P20. */
  idx: number;
  pest: PestKind;
  level: number;
}

/** A row finding: camera flags for one pest on one row, or a hand count the camera does not flag. */
export interface Finding {
  key: string;
  pest: PestKind;
  comp: string;
  rowId: string;
  /** Camera count, scaled to real plants (summarise). 0 when the camera sees none. */
  plants: number;
  /** Worst plant on the row, 0 to 1. */
  pressure: number;
  flags: PlantFlag[];
  /** Last time a camera pass saw this row. */
  scannedAt: number;
}

export const findingKey = (pest: PestKind, rowId: string) => `${pest}|${rowId}`;

/** Runs of consecutive plant positions: [11, 12, 13, 14, 17] reads "P11 to P14, P17". */
export function plantRanges(idx: number[]) {
  const s = [...idx].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const i of s) {
    const last = runs[runs.length - 1];
    if (last && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  const p = (n: number) => `P${String(n).padStart(2, "0")}`;
  return runs.map(([a, b]) => (a === b ? p(a) : `${p(a)} to ${p(b)}`)).join(", ");
}

/** Every row's camera read, built with summarise() on the rows' plants (the seen state). */
export function rowReads(cv: Record<string, CompartmentCv>) {
  const out: { comp: string; rowId: string; plants: number; flags: PlantFlag[]; pests: Partial<Record<PestKind, number>>; scannedAt: number }[] = [];
  for (const c of COMPARTMENTS) {
    const comp = cv[c];
    if (!comp) continue;
    for (const row of comp.rows) {
      const plants = row.plantIds.map((id) => comp.plants[id]).filter(Boolean);
      const sum = summarise(plants, comp.crop);
      const flags: PlantFlag[] = [];
      plants.forEach((p, i) => {
        if (p.seen.pest && p.seen.pestLevel > FLAG_LEVEL) flags.push({ plant: p.id, idx: i + 1, pest: p.seen.pest, level: p.seen.pestLevel });
      });
      const pests: Partial<Record<PestKind, number>> = {};
      for (const k of sum.pests) pests[k.kind] = k.plants;
      out.push({ comp: c, rowId: row.id, plants: sum.pestPlants, flags, pests, scannedAt: sum.lastScan });
    }
  }
  return out;
}

/** Findings for every camera-flagged row, plus rows where only a scout has counted the pest. */
export function buildFindings(cv: Record<string, CompartmentCv>, scouting: Scouting[]): Finding[] {
  const reads = rowReads(cv);
  const scanned = new Map(reads.map((r) => [r.rowId, r.scannedAt]));
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const r of reads) {
    const byPest = new Map<PestKind, PlantFlag[]>();
    for (const f of r.flags) byPest.set(f.pest, [...(byPest.get(f.pest) ?? []), f]);
    for (const [pest, flags] of byPest) {
      const key = findingKey(pest, r.rowId);
      seen.add(key);
      out.push({ key, pest, comp: r.comp, rowId: r.rowId, plants: r.pests[pest] ?? 0, pressure: Math.max(...flags.map((f) => f.level)), flags, scannedAt: r.scannedAt });
    }
  }
  // Hand counts on a single row for a pest the cameras do not flag there.
  for (const s of scouting) {
    if (!s.pest || !/^G[123]-R\d\d$/.test(s.target)) continue;
    const key = findingKey(s.pest, s.target);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, pest: s.pest, comp: compOf(s.target), rowId: s.target, plants: 0, pressure: 0, flags: [], scannedAt: scanned.get(s.target) ?? 0 });
  }
  return out;
}

/** Treatments that apply to a finding: on its row, or on its compartment, for the same pest. Newest first. */
export function treatmentsFor(f: Pick<Finding, "pest" | "rowId" | "comp">, treatments: Treatment[]) {
  return treatments.filter((t) => t.pest === f.pest && (t.target === f.rowId || t.target === f.comp)).sort((a, b) => b.at - a.at);
}

/** Hand counts that apply to a finding, newest first. */
export function countsFor(f: Pick<Finding, "pest" | "rowId" | "comp">, scouting: Scouting[]) {
  return scouting.filter((s) => s.pest === f.pest && (s.target === f.rowId || s.target === f.comp)).sort((a, b) => b.at - a.at);
}

export const isRecheckDue = (t: Treatment, now: number) => !t.result && t.recheckAt <= now;

/** A row a scout has counted at zero and the camera does not flag: checked and clear, which is good news. */
export const isClear = (f: Finding, scouting: Scouting[]) => f.plants === 0 && countsFor(f, scouting)[0]?.count === 0;

/** "1 plant", "64 plants". */
export const plantsLabel = (n: number) => `${n} ${n === 1 ? "plant" : "plants"}`;

/** The one line a finding shows when something needs doing; undefined when it is on track. */
export function findingNote(f: Finding, treatments: Treatment[], now: number, scouting: Scouting[]): { text: string; tone: "neutral" | "warn" | "crit" } | undefined {
  if (isClear(f, scouting)) return { text: "Checked, clear", tone: "neutral" };
  const latest = treatmentsFor(f, treatments)[0];
  if (!latest) return { text: "Not treated yet", tone: f.pressure >= 0.5 ? "crit" : "warn" };
  if (isRecheckDue(latest, now)) return { text: `Recheck due, ${whenLabel(latest.recheckAt, now)}`, tone: "warn" };
  return undefined;
}

/**
 * The first thing to do: the worst untreated finding, else the worst treatment whose recheck is due.
 * Clear rows are never the answer.
 */
export function firstAction(flat: Finding[], treatments: Treatment[], scouting: Scouting[], now: number): { f: Finding; kind: "treat" | "recheck" } | undefined {
  const open = flat.filter((f) => !isClear(f, scouting));
  const byPressure = (a: Finding, b: Finding) => b.pressure - a.pressure || b.plants - a.plants;
  const untreated = open.filter((f) => treatmentsFor(f, treatments).length === 0).sort(byPressure);
  if (untreated[0]) return { f: untreated[0], kind: "treat" };
  const due = open.filter((f) => {
    const latest = treatmentsFor(f, treatments)[0];
    return !!latest && isRecheckDue(latest, now);
  }).sort(byPressure);
  return due[0] ? { f: due[0], kind: "recheck" } : undefined;
}
