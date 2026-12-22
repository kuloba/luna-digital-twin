import { Columns2, Map as MapIcon } from "lucide-react";
import { useMemo } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { useTwin } from "@/sim/store";
import { dayYieldKg } from "@/sim/timetravel";
import type { Batch, MetricKey, SimState } from "@/sim/types";
import { BatchLink, Btn, EmptyState, Header, ObjectTitle, Select, Tabs } from "@/studio/kit";
import { usePageState } from "@/studio/page-state";
import type { Go } from "@/studio/data/reports";
import { pastWeek } from "@/studio/data/yield";
import { runGo } from "@/hud/studio-reports";

/**
 * Compare: two or three rooms, compartments or batches, or the last seven days
 * against the seven before, read row by row. The verdict comes first; every
 * note is worked out from the readings, so a row only says "differs" when it does.
 */

type Kind = "rooms" | "compartments" | "batches" | "weeks";
type Tone = "neutral" | "ok" | "warn" | "crit";

interface Col {
  name: string;
  sub: string;
  go?: Go;
  goLabel?: string;
}
interface Cell {
  v: number | string | null;
  low?: number;
  high?: number;
  out?: boolean;
  tone?: Tone;
}
interface Row {
  label: string;
  unit: string;
  digits: number;
  kind: "num" | "text";
  /** Band rows: a gap matters when it is a tenth of the band or a reading is out. */
  band?: boolean;
  /** Plain numbers: the gap that matters, as a share of the larger reading. Default 5 %. */
  tol?: number;
  cells: Cell[];
}
interface Model {
  cols: Col[];
  rows: Row[];
  verdict: string;
  next: { label: string; go: Go };
}

const KIND_LABEL: Record<Kind, string> = { rooms: "Grow rooms", compartments: "Compartments", batches: "Batches", weeks: "Last 7 days" };
const CLIMATE: MetricKey[] = ["temp", "rh", "vpd", "co2", "ppfd", "dli", "ec", "ph"];
const HEALTH: Record<Batch["health"], string> = { HEALTHY: "Healthy", WATCH: "Watch", AT_RISK: "At risk" };
const STAGE: Record<Batch["stage"], string> = { SEEDING: "Seeding", CULTIVATION: "Cultivation", HARVEST: "Harvest", QUALITY: "Quality", COLD_CHAIN: "Cold chain" };

const num = (v: number, digits = 0) => v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const names = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/* ------------------------------------------------------------------ */
/* Model                                                               */
/* ------------------------------------------------------------------ */

function assetModel(sim: SimState, ids: string[]): Model | null {
  const assets = ids.map((id) => sim.assets[id]).filter((a) => !!a);
  if (assets.length < 2) return null;
  const keys = CLIMATE.filter((k) => assets.every((a) => a.metrics[k]));
  const rows: Row[] = keys.map((k) => {
    const m0 = assets[0].metrics[k]!;
    return {
      label: m0.label,
      unit: m0.unit,
      digits: m0.precision,
      kind: "num",
      band: true,
      cells: assets.map((a) => {
        const m = a.metrics[k]!;
        return { v: m.value, low: m.low, high: m.high, out: m.value < m.low || m.value > m.high };
      }),
    };
  });
  const outs = rows.flatMap((r) => r.cells.map((c, i) => (c.out ? { name: assets[i].name, label: r.label } : null)).filter((x): x is { name: string; label: string } => !!x));
  const cols: Col[] = assets.map((a, i) => ({
    name: a.name,
    sub: outs.some((o) => o.name === a.name) ? `${plural(rows.filter((r) => r.cells[i].out).length, "reading")} out of band` : "All readings in band",
    go: { asset: a.id },
  }));
  let verdict: string;
  if (outs.length) {
    verdict = `${plural(outs.length, "reading")} out of band, in ${names([...new Set(outs.map((o) => o.name))])}.`;
  } else {
    const biggest = rows
      .map((r) => {
        const vals = r.cells.map((c) => c.v as number);
        const span = (r.cells[0].high ?? 0) - (r.cells[0].low ?? 0);
        return { r, gap: Math.max(...vals) - Math.min(...vals), norm: span > 0 ? (Math.max(...vals) - Math.min(...vals)) / span : 0 };
      })
      .sort((a, b) => b.norm - a.norm)[0];
    verdict = biggest && biggest.norm >= 0.1
      ? `All in band. The biggest gap is ${biggest.r.label}: ${num(biggest.gap, biggest.r.digits)} ${biggest.r.unit}.`
      : "All in band and level. No reading differs enough to matter.";
  }
  const first = outs[0];
  return {
    cols,
    rows,
    verdict,
    next: first ? { label: `Show ${first.name} in the twin`, go: { asset: assets.find((a) => a.name === first.name)!.id } } : { label: "Open climate recipes", go: { page: "recipes" } },
  };
}

function batchModel(sim: SimState, ids: string[]): Model | null {
  const bs = ids.map((id) => sim.batches[id]).filter((b): b is Batch => !!b);
  if (bs.length < 2) return null;
  const cols: Col[] = bs.map((b) => ({ name: b.code, sub: `${b.cropName} · ${b.variety}`, go: { batch: b.id } }));
  const perPlant = bs.map((b) => (b.plants > 0 ? (b.forecastKg / b.plants) * 1000 : 0));
  const perPlantGap = Math.max(...perPlant) - Math.min(...perPlant);
  const perPlantRel = Math.max(...perPlant) > 0 ? perPlantGap / Math.max(...perPlant) : 0;
  const rows: Row[] = [
    { label: "Stage", unit: "", digits: 0, kind: "text", cells: bs.map((b) => ({ v: STAGE[b.stage] })) },
    { label: "Cycle progress", unit: "%", digits: 0, kind: "num", cells: bs.map((b) => ({ v: (b.cycleDay / b.cycleDays) * 100 })) },
    { label: "Plants", unit: "", digits: 0, kind: "num", cells: bs.map((b) => ({ v: b.plants })) },
    { label: "Forecast", unit: "kg", digits: 0, kind: "num", cells: bs.map((b) => ({ v: b.forecastKg })) },
    { label: "Forecast per plant", unit: "g", digits: 0, kind: "num", cells: perPlant.map((v) => ({ v })) },
    { label: "Grade A", unit: "%", digits: 1, kind: "num", cells: bs.map((b) => ({ v: b.gradeA * 100 })) },
    { label: "Health", unit: "", digits: 0, kind: "text", cells: bs.map((b) => ({ v: HEALTH[b.health], tone: b.health === "HEALTHY" ? undefined : "crit", out: b.health !== "HEALTHY" })) },
  ];
  const unwell = bs.filter((b) => b.health !== "HEALTHY");
  let verdict: string;
  if (unwell.length) {
    verdict = `${names(unwell.map((b) => b.code))} ${unwell.length === 1 ? "is" : "are"} ${unwell.map((b) => HEALTH[b.health].toLowerCase()).join(" and ")}, so start there.`;
  } else if (perPlantRel >= 0.05) {
    const hi = bs[perPlant.indexOf(Math.max(...perPlant))], lo = bs[perPlant.indexOf(Math.min(...perPlant))];
    verdict = `${hi.code} forecasts ${num(perPlantGap)} g more per plant than ${lo.code}.`;
  } else {
    verdict = `${names(bs.map((b) => b.code))} forecast about the same per plant. ${bs.length === 2 ? "Both" : "All"} are healthy.`;
  }
  const first = unwell[0];
  return {
    cols,
    rows,
    verdict,
    next: first ? { label: `Show ${first.code} in the twin`, go: { batch: first.id } } : { label: "Open crops", go: { page: "crops" } },
  };
}

function weekModel(sim: SimState, now: number): Model {
  const plan = sim.kpis.yieldPlanKg;
  const last = pastWeek(sim, now).map((d) => ({ kg: d.kg, plan: d.plan }));
  const before = Array.from({ length: 7 }, (_, i) => ({ kg: dayYieldKg(sim, -14 + i), plan }));
  const stat = (xs: { kg: number; plan: number }[]) => {
    const kg = xs.reduce((s, d) => s + d.kg, 0);
    const pl = xs.reduce((s, d) => s + d.plan, 0);
    return { kg, pl, share: pl > 0 ? (kg / pl) * 100 : 0, best: Math.max(...xs.map((d) => d.kg)), worst: Math.min(...xs.map((d) => d.kg)), over: xs.filter((d) => d.kg > d.plan).length };
  };
  const a = stat(last), b = stat(before);
  const rel = b.kg > 0 ? (a.kg - b.kg) / b.kg : 0;
  const cols: Col[] = [
    { name: "Last 7 days", sub: "Yesterday and the six days before" },
    { name: "The 7 days before", sub: "Eight to fourteen days ago" },
  ];
  const rows: Row[] = [
    { label: "Harvested", unit: "kg", digits: 0, kind: "num", cells: [{ v: a.kg }, { v: b.kg }] },
    { label: "Plan", unit: "kg", digits: 0, kind: "num", cells: [{ v: a.pl }, { v: b.pl }] },
    { label: "Share of plan", unit: "%", digits: 1, kind: "num", cells: [{ v: a.share }, { v: b.share }] },
    { label: "Best day", unit: "kg", digits: 0, kind: "num", cells: [{ v: a.best }, { v: b.best }] },
    { label: "Lowest day", unit: "kg", digits: 0, kind: "num", cells: [{ v: a.worst }, { v: b.worst }] },
    { label: "Days above plan", unit: "", digits: 0, kind: "num", tol: 0.5, cells: [{ v: a.over }, { v: b.over }] },
  ];
  const verdict = Math.abs(rel) < 0.05
    ? `Harvest was about the same as the week before (${num(Math.abs(rel) * 100, 1)} % apart).`
    : `Last 7 days harvested ${num(Math.abs(rel) * 100, 1)} % ${rel > 0 ? "more" : "less"} than the 7 days before, at ${num(a.share, 1)} % of plan.`;
  return { cols, rows, verdict, next: { label: "Open the yield page", go: { page: "yield" } } };
}

/** Whether a row's gap is worth a look: a reading out of band, a gap of a tenth of the band, or a 5 % gap on a plain number. */
function matters(r: Row) {
  if (r.kind === "text") return r.cells.some((c) => c.tone === "crit");
  const vals = r.cells.map((c) => c.v as number);
  const gap = Math.max(...vals) - Math.min(...vals);
  if (r.cells.some((c) => c.out)) return true;
  if (r.band) {
    const span = (r.cells[0].high ?? 0) - (r.cells[0].low ?? 0);
    return span > 0 && gap / span >= 0.1;
  }
  const top = Math.max(...vals.map(Math.abs));
  return top > 0 && gap / top >= (r.tol ?? 0.05);
}

/* ------------------------------------------------------------------ */
/* View                                                                */
/* ------------------------------------------------------------------ */

export function Compare() {
  const sim = useTwin((s) => s.live);
  const [kind, setKind] = usePageState<Kind>("compare.kind", "rooms");
  const [picks, setPicks] = usePageState<string[]>("compare.picks", ["V1", "V2", ""]);

  const options = useMemo(() => {
    if (kind === "batches") return Object.values(sim.batches).map((b) => ({ value: b.id, label: `${b.code} · ${b.cropName}` }));
    if (kind === "rooms") return Object.values(sim.assets).filter((a) => a.kind === "ROOM").map((a) => ({ value: a.id, label: a.name }));
    if (kind === "compartments") return Object.values(sim.assets).filter((a) => a.kind === "COMPARTMENT").map((a) => ({ value: a.id, label: a.name }));
    return [];
  }, [kind, sim]);

  const switchKind = (k: Kind) => {
    setKind(k);
    const opts = k === "batches" ? Object.values(sim.batches).map((b) => b.id) : k === "rooms" ? ["V1", "V2"] : k === "compartments" ? ["G1", "G2", "G3"] : [];
    setPicks(k === "rooms" ? ["V1", "V2", ""] : [opts[0] ?? "", opts[1] ?? "", ""]);
  };

  const ids = kind === "weeks" ? [] : picks.filter(Boolean);
  const model: Model | null = kind === "weeks" ? weekModel(sim, clockNow()) : kind === "batches" ? batchModel(sim, ids) : assetModel(sim, ids);

  const setSlot = (i: number, v: string) => setPicks((p) => p.map((x, j) => (j === i ? v : x)));
  const slots = kind === "rooms" ? 2 : 3;

  return (
    <>
      <Header icon={<Columns2 className="size-5" />} title="Compare" meta="Two or three side by side, reading by reading" />
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-6 py-3">
        <Tabs
          label="What to compare"
          value={kind}
          onChange={switchKind}
          options={(["rooms", "compartments", "batches", "weeks"] as Kind[]).map((k) => ({ id: k, label: KIND_LABEL[k] }))}
        />
        {kind !== "weeks" ? (
          <>
            <span className="h-5 w-px bg-line" />
            {Array.from({ length: slots }, (_, i) => (
              <Select
                key={`${kind}-${i}`}
                label={["First", "Second", "Third (optional)"][i]}
                value={picks[i] ?? ""}
                onChange={(v) => setSlot(i, v)}
                options={i === 2 ? [{ value: "", label: "Add a third" }, ...options] : options}
              />
            ))}
          </>
        ) : null}
      </div>

      {!model ? (
        <EmptyState title="Pick two to compare" body="Choose two items above. The table fills in as soon as there are two." />
      ) : (
        <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="border-b border-line bg-panel px-6 py-6">
            <div className="text-[12px] text-muted">Verdict</div>
            <ObjectTitle className="mt-1">{model.verdict}</ObjectTitle>
            <div className="mt-4">
              <Btn kind="primary" icon={<MapIcon />} onClick={() => runGo(model.next.go)}>
                {model.next.label}
              </Btn>
            </div>
          </div>

          <div className="px-6 py-6">
            <div className="grid items-end gap-x-6 pb-3" style={{ gridTemplateColumns: `200px repeat(${model.cols.length}, minmax(0,1fr)) 120px` }}>
              <span />
              {model.cols.map((c) => (
                <div key={c.name} className="min-w-0">
                  <h3 className="truncate text-right text-[15px] leading-[1.3] font-semibold tracking-[-0.01em] text-ink">
                    {c.go && "batch" in c.go ? <BatchLink id={c.go.batch} className="text-[15px]" /> : c.name}
                  </h3>
                  <div className="mt-0.5 truncate text-right text-[12px] text-muted">{c.sub}</div>
                  {c.go ? (
                    <Btn kind="ghost" icon={<MapIcon />} onClick={() => runGo(c.go!)} className="mt-2 -mr-3.5 ml-auto flex h-8 w-max">
                      {c.goLabel ?? "Show in the twin"}
                    </Btn>
                  ) : null}
                </div>
              ))}
              <span className="pb-1 text-right text-[11.5px] font-medium text-muted">Gap</span>
            </div>
            <div className="border-t border-line">
              {model.rows.map((r) => {
                const m = matters(r);
                const vals = r.cells.map((c) => c.v as number);
                const gap = r.kind === "num" ? Math.max(...vals) - Math.min(...vals) : 0;
                const same = r.kind === "text" ? r.cells.every((c) => c.v === r.cells[0].v) : false;
                return (
                  <div key={r.label} className="grid items-center gap-x-6 border-b border-line py-3" style={{ gridTemplateColumns: `200px repeat(${model.cols.length}, minmax(0,1fr)) 120px` }}>
                    <span className="text-[13px] text-ink-2">{r.label}</span>
                    {r.cells.map((c, i) => (
                      <span key={i} className={cn("text-right font-mono text-[14px] tabular-nums", c.out ? "text-crit-ink" : "text-ink")}>
                        {r.kind === "num" ? `${num(c.v as number, r.digits)}${r.unit ? ` ${r.unit}` : ""}` : String(c.v)}
                      </span>
                    ))}
                    <span className={cn("text-right font-mono text-[12.5px] tabular-nums", m && r.cells.some((c) => c.out) ? "text-warn-ink" : "text-muted")}>
                      {r.kind === "num" ? (m ? `${num(gap, r.digits)}${r.unit ? ` ${r.unit}` : ""}` : "Level") : same ? "Same" : "Differs"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
