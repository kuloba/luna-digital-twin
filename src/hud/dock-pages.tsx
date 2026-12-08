import { ArrowRight, BatteryCharging, Bug, Zap } from "lucide-react";
import type { HeatMetric } from "@/sim/tools";
import { useMemo, type ReactNode } from "react";
import { cn, formatAgo, formatKg, formatNumber } from "@/lib/format";
import { cropColor, liquidColor } from "@/lib/theme";
import { CUCUMBER_STAGES, RIPENESS_STAGES, summarise, type CvSummary } from "@/sim/cv";
import { TANKS } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { Metric, SimState, ZoneId } from "@/sim/types";
import { useLook } from "@/lib/look";
import { BandGauge, BigNum, MiniChart, DockCard, Label, Meter, PinVal, StatusDot, StatusTag, assetState, metricTone, useAssetRow, type DockTone } from "./dock-kit";
import { FORECAST_COLORS, PICK_RATE_KG_H, dayLabel, forecastTotals, kgShort, useForecast } from "./Forecast";
import type { TabKey } from "./ZoneTable";
import { DockTable, TONE_RANK, type DockCol } from "./dock-table";
import { deviation } from "@/sim/metrics";

/**
 * The dock's pages in the whole-app looks. The dock is wide and short, so
 * instead of tables (a few narrow columns lost in a wide row) each page lays
 * its things out across the width: cards for a handful of machines, columns
 * for spaces, a field of cells with a readout for many towers or rows.
 * Every card and cell still flies to its asset, lights it on hover, and its
 * readings drag onto the twin as pins.
 */
export function DockPage({ tab, sim, focus }: { tab: TabKey; sim: SimState; focus: ZoneId | "SITE" }) {
  switch (tab) {
    case "forecast":
      return <HarvestPage />;
    case "rows":
      return <RowsPage sim={sim} />;
    case "towers":
      return <TowersPage sim={sim} focus={focus} />;
    case "climate":
      return <ClimatePage sim={sim} />;
    case "robots":
      return <RobotsPage sim={sim} />;
    case "quality":
      return <LinePage sim={sim} />;
    case "dispatch":
      return <DispatchPage sim={sim} />;
    case "tanks":
      return <TanksPage sim={sim} />;
  }
}

/** A row of cards that share the width; it scrolls sideways only when they run out of room. */
function Strip({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("scroll-thin flex h-full gap-2.5 overflow-x-auto overflow-y-hidden px-3.5 pt-3.5 pb-3.5", className)}>{children}</div>;
}

/** The fixed card on the left of a field page: what the cursor is on, else the selection, else the whole set. */
function Readout({ children }: { children: ReactNode }) {
  return <div data-dock-readout className="flex w-[252px] shrink-0 flex-col overflow-hidden px-4 pt-3.5 pb-3.5">{children}</div>;
}

const Head = ({ title, sub, right }: { title: ReactNode; sub?: ReactNode; right?: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-[13px] leading-tight font-medium text-ink">{title}</span>
      {right}
    </div>
    {sub ? <span className="truncate text-[11.5px] leading-tight text-muted">{sub}</span> : null}
  </div>
);

/* ------------------------------------------------------------------ */
/* Harvest                                                             */
/* ------------------------------------------------------------------ */

const sumDays = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function HarvestPage() {
  const series = useForecast(["G1", "G2", "G3"]);
  const t = forecastTotals(series);
  const max = Math.max(...t.days, 1);
  const stack = [...series].reverse();
  const weekend = (i: number) => {
    const wd = new Date(Date.now() + (i + 1) * 86_400_000).getDay();
    return wd === 0 || wd === 6;
  };
  return (
    <div className="flex h-full min-w-0 gap-2.5 p-3.5">
      <Readout>
        <div className="flex items-end justify-between gap-2">
          <div className="flex flex-col gap-1">
            <BigNum value={t.week1 >= 1000 ? t.week1 / 1000 : t.week1} digits={t.week1 >= 1000 ? 2 : 0} unit={t.week1 >= 1000 ? "t" : "kg"} className="text-[32px]" />
            <Label>ripening in the next 7 days</Label>
          </div>
        </div>
        <div className="mt-auto flex flex-col">
          <div className="grid grid-cols-[minmax(0,1fr)_52px_52px] gap-2 pb-0.5 text-[10.5px] text-faint">
            <span />
            <span className="text-right">now</span>
            <span className="text-right">7 days</span>
          </div>
          {series.map((s) => (
            <button key={s.id} type="button" onClick={() => twin().select(s.id, { fly: true })} onMouseEnter={() => twin().hover(s.id)} onMouseLeave={() => twin().hover(undefined)} className="-mx-1.5 grid grid-cols-[minmax(0,1fr)_52px_52px] items-center gap-2 rounded-[8px] px-1.5 py-[4px] text-left text-[12px] hover:bg-panel-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2 shrink-0 rounded-[3px]" style={{ background: FORECAST_COLORS[s.id] }} />
                <span className="font-medium text-ink">{s.id}</span>
                <span className="truncate text-muted">{s.crop === "TOMATO" ? "Tomato" : "Cucumber"}</span>
              </span>
              <span className="text-right text-ink-2 tabular">{kgShort(s.fc.readyNowKg)}</span>
              <span className="text-right text-ink tabular">{kgShort(sumDays(s.fc.days.slice(0, 7)))}</span>
            </button>
          ))}
        </div>
      </Readout>
      <div data-dock-chart className="flex min-w-0 flex-1 flex-col px-4 pt-3 pb-2.5">
        <div className="flex items-baseline justify-between gap-3 text-[11.5px] whitespace-nowrap text-muted">
          <span className="truncate">Kilos ripening to pick, per day <span className="text-faint">· from the cameras' last pass</span></span>
          <span className="shrink-0">
            Peak <span className="text-ink">{dayLabel(t.peak, "long")}</span> · {kgShort(t.peakKg)} · {formatNumber(t.peakKg / PICK_RATE_KG_H, 1)} picker-hours
          </span>
        </div>
        <div className="mt-2 flex min-h-0 flex-1 items-end gap-[6px]">
          {t.days.map((total, i) => (
            <div
              key={i}
              title={`${dayLabel(i, "long")} · ${formatKg(total)} · ${formatNumber(total / PICK_RATE_KG_H, 1)} picker-h\n${series.map((s) => `${s.id} ${formatKg(s.fc.days[i])}`).join(" · ")}`}
              data-weekend={weekend(i) || undefined}
              className="group relative flex h-full min-w-0 flex-1 flex-col justify-end rounded-[7px]"
            >
              <span className={cn("pb-1 text-center text-[10.5px] leading-none tabular transition-colors group-hover:text-ink", i === t.peak ? "font-medium text-ink" : "text-muted")}>{total >= 1000 ? formatNumber(total / 1000, 1) + " t" : formatNumber(total)}</span>
              <span className="flex flex-col gap-px overflow-hidden rounded-[5px] transition-[filter] group-hover:brightness-110" style={{ height: `${(total / max) * 82}%` }}>
                {stack
                  .slice()
                  .reverse()
                  .map((s) => (
                    <span key={s.id} className="block w-full shrink-0 transition-[flex-grow] duration-500" style={{ flexGrow: s.fc.days[i], flexBasis: 0, background: FORECAST_COLORS[s.id] }} />
                  ))}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-[6px] text-[10.5px] leading-none whitespace-nowrap">
          {t.days.map((_, i) => {
            const d = new Date(Date.now() + (i + 1) * 86_400_000);
            return (
              <span key={i} className={cn("min-w-0 flex-1 truncate text-center", i === 0 ? "text-ink" : "text-faint")}>
                {d.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2)} {d.getDate()}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Crop rows: a field of ripeness columns, one per row                 */
/* ------------------------------------------------------------------ */

interface RowInfo {
  id: string;
  comp: string;
  crop: "TOMATO" | "CUCUMBER";
  sum: CvSummary;
}

function RowsPage({ sim }: { sim: SimState }) {
  const groups = useMemo(() => {
    return Object.values(sim.cv).map((comp) => ({
      id: comp.id,
      crop: comp.crop,
      rows: comp.rows.map((r): RowInfo => ({ id: r.id, comp: comp.id, crop: comp.crop, sum: summarise(r.plantIds.map((p) => comp.plants[p]), comp.crop) })),
    }));
  }, [sim.cv]);
  const hoveredId = useTwin((s) => s.hoveredId);
  const selectedId = useTwin((s) => s.selectedId);
  const all = groups.flatMap((g) => g.rows);
  const focusRow = all.find((r) => r.id === hoveredId) ?? all.find((r) => r.id === selectedId);
  return (
    <div className="flex h-full min-w-0 gap-2.5 p-3.5">
      <Readout>{focusRow ? <RowReadout r={focusRow} /> : <RowsSummary rows={all} />}</Readout>
      <div className="scroll-thin flex min-w-0 flex-1 gap-2.5 overflow-x-auto">
        {groups.map((g) => {
          const ready = sumDays(g.rows.map((r) => r.sum.readyKg7d));
          return (
            <div key={g.id} data-dock-group className="flex min-w-[260px] flex-1 flex-col px-3 pt-2.5 pb-2">
              <div className="flex items-baseline justify-between gap-2 text-[11.5px] whitespace-nowrap">
                <span className="truncate">
                  <span className="font-medium text-ink">{g.id}</span> <span className="text-muted">{g.crop === "TOMATO" ? "Tomato" : "Cucumber"}</span>
                </span>
                <span className="text-muted">
                  <span className="text-ink-2 tabular">{kgShort(ready)}</span> in 7 d <span className="text-faint">· kg per row</span>
                </span>
              </div>
              <div className="mt-2 flex min-h-0 flex-1 gap-[5px]">
                {g.rows.map((r) => (
                  <RowColumn key={r.id} r={r} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RowColumn({ r }: { r: RowInfo }) {
  const { selected, hovered, props } = useAssetRow(r.id);
  const stages = r.crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
  const total = sumDays(r.sum.stages) || 1;
  const pest = r.sum.pests.length > 0;
  return (
    <button type="button" data-dock-cell data-on={selected || undefined} data-hot={hovered || undefined} {...props} title={`${r.id} · ${formatKg(r.sum.readyKg7d)} ready in 7 d${pest ? ` · ${r.sum.pests[0].kind}` : ""}`} className="group flex min-w-0 flex-1 flex-col items-stretch gap-1 rounded-[8px] p-[3px] pb-1">
      <span className={cn("text-center text-[10.5px] leading-none tabular", selected || hovered ? "text-ink" : "text-ink-2")}>{formatNumber(r.sum.readyKg7d)}</span>
      <span className="relative flex min-h-0 flex-1 flex-col-reverse overflow-hidden rounded-[6px]">
        {r.sum.stages.map((v, i) => (
          <span key={i} className="block w-full shrink-0 transition-[flex-grow] duration-700" style={{ flexGrow: v / total, flexBasis: 0, background: stages[i].color }} />
        ))}
        {pest ? (
          <span className="absolute top-1 left-1/2 grid size-[14px] -translate-x-1/2 place-items-center rounded-full bg-warn text-white shadow">
            <Bug className="size-[9px]" strokeWidth={2.4} />
          </span>
        ) : null}
      </span>
      <span className={cn("text-center text-[10.5px] leading-none tabular", selected || hovered ? "text-ink" : "text-faint")}>{r.id.split("-R")[1] ?? r.id}</span>
    </button>
  );
}

function RipenessLegend({ crop, stages: counts }: { crop: "TOMATO" | "CUCUMBER"; stages?: number[] }) {
  const stages = crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
  const total = counts ? sumDays(counts) || 1 : 1;
  return (
    <div className="flex flex-col gap-1.5">
      {counts ? (
        <span className="flex h-[6px] gap-px overflow-hidden rounded-full">
          {counts.map((v, i) => (
            <span key={i} style={{ flexGrow: v / total, flexBasis: 0, background: stages[i].color }} />
          ))}
        </span>
      ) : null}
      <span className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10.5px] leading-none text-muted">
        {stages.map((s, i) => (
          <span key={s.label} className="flex items-center gap-1 whitespace-nowrap">
            <span className="size-[7px] rounded-[2px]" style={{ background: s.color }} />
            {(s as { short?: string }).short ?? s.label}
            {counts ? <span className="text-faint tabular">{formatNumber((counts[i] / total) * 100)}%</span> : null}
          </span>
        ))}
      </span>
    </div>
  );
}

function RowReadout({ r }: { r: RowInfo }) {
  const pest = r.sum.pests[0];
  return (
    <>
      <Head title={`Row ${r.id}`} sub={`${r.crop === "TOMATO" ? "Tomato" : "Cucumber"} · scanned ${formatAgo(r.sum.lastScan)}`} />
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <BigNum value={r.sum.readyKg7d} unit="kg" className="text-[30px]" />
          <Label>ready to pick in 7 days</Label>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <span className="text-[15px] font-[350] text-ink tabular">{formatNumber(r.sum.fruits)}</span>
          <Label>fruit</Label>
        </div>
      </div>
      <div className={cn("mt-2 flex items-center gap-1.5 text-[11.5px]", pest ? "text-warn-ink" : "text-muted")}>
        <Bug className="size-3.5" />
        {pest ? `${pest.kind} · ${formatNumber(pest.plants)} plants` : "No pests seen"}
      </div>
      <div className="mt-auto">
        <RipenessLegend crop={r.crop} stages={r.sum.stages} />
      </div>
    </>
  );
}

function RowsSummary({ rows }: { rows: RowInfo[] }) {
  const ready = sumDays(rows.map((r) => r.sum.readyKg7d));
  const fruit = sumDays(rows.map((r) => r.sum.fruits));
  const pests = rows.filter((r) => r.sum.pests.length).length;
  return (
    <>
      <Head title="Crop rows" sub={`${rows.length} rows · ripeness from the cameras`} />
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <BigNum value={ready / 1000} digits={2} unit="t" className="text-[30px]" />
          <Label>ready to pick in 7 days</Label>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <span className="text-[15px] font-[350] text-ink tabular">{formatNumber(fruit / 1000, 1)}k</span>
          <Label>fruit</Label>
        </div>
      </div>
      <div className={cn("mt-2 flex items-center gap-1.5 text-[11.5px]", pests ? "text-warn-ink" : "text-muted")}>
        <Bug className="size-3.5" />
        {pests ? `Pests seen in ${pests} ${pests === 1 ? "row" : "rows"}` : "No pests seen"}
      </div>
      <div className="mt-auto">
        <RipenessLegend crop="TOMATO" />
        <span className="mt-1.5 block text-[10.5px] text-faint">Point at a row for its numbers</span>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Towers: a rack of cells per tower row                               */
/* ------------------------------------------------------------------ */

const TOWER_GROUPS: { row: string; room: "V1" | "V2" }[] = [
  { row: "A", room: "V1" },
  { row: "B", room: "V1" },
  { row: "C", room: "V2" },
  { row: "D", room: "V2" },
];

interface Bed {
  key: string;
  row: string;
  room: "V1" | "V2";
  ids: string[];
  batchId?: string;
}

/** Towers that sit side by side in a row and grow the same batch: they read as one line of the table. */
function towerBeds(sim: SimState, groups: typeof TOWER_GROUPS): Bed[] {
  const beds: Bed[] = [];
  for (const g of groups) {
    let cur: Bed | undefined;
    for (let i = 1; i <= 8; i++) {
      const id = `${g.row}-${String(i).padStart(2, "0")}`;
      const a = sim.assets[id];
      if (!a) continue;
      if (!cur || cur.batchId !== a.batchId) {
        cur = { key: id, row: g.row, room: g.room, ids: [], batchId: a.batchId };
        beds.push(cur);
      }
      cur.ids.push(id);
    }
  }
  return beds;
}

const towerTone = (id: string, sim: SimState): DockTone => {
  const a = sim.assets[id];
  const st = assetState(a, sim);
  if (st.tone === "crit" || st.tone === "warn") return st.tone;
  const worst = [metricTone(a.metrics.ec), metricTone(a.metrics.ph)];
  return worst.includes("crit") ? "crit" : worst.includes("warn") ? "warn" : st.tone;
};

/** The bed's reading: the tower furthest out of band if any is, else the bed's mean. */
function bedReading(sim: SimState, ids: string[], k: "ec" | "ph"): { id: string; m?: Metric } {
  const ms = ids.map((id) => ({ id, m: sim.assets[id].metrics[k] })).filter((x): x is { id: string; m: Metric } => !!x.m);
  if (!ms.length) return { id: ids[0] };
  const off = ms.filter((x) => metricTone(x.m) !== "ok").sort((a, b) => deviation(b.m) - deviation(a.m))[0];
  if (off) return off;
  return { id: ms[0].id, m: { ...ms[0].m, value: sumDays(ms.map((x) => x.m.value)) / ms.length } };
}

const Num = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn("text-[13px] leading-none font-[350] text-ink tabular", className)}>{children}</span>;

function TowersPage({ sim, focus }: { sim: SimState; focus: ZoneId | "SITE" }) {
  const groups = TOWER_GROUPS.filter((g) => (focus !== "V1" && focus !== "V2" ? true : g.room === focus));
  const hoveredId = useTwin((s) => s.hoveredId);
  const selectedId = useTwin((s) => s.selectedId);
  const towers = Object.values(sim.assets).filter((a) => a.kind === "TOWER");
  const pick = [hoveredId, selectedId].map((id) => (id ? sim.assets[id] : undefined)).find((a) => a?.kind === "TOWER");
  const beds = towerBeds(sim, groups);
  const bedTone = (b: Bed): DockTone => b.ids.map((id) => towerTone(id, sim)).sort((x, y) => TONE_RANK[x] - TONE_RANK[y])[0] ?? "idle";
  const batch = (b: Bed) => (b.batchId ? sim.batches[b.batchId] : undefined);
  const cols: DockCol<Bed>[] = [
    {
      key: "towers",
      label: "Towers",
      w: "minmax(172px,1.1fr)",
      sort: (b) => b.key,
      cell: (b) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="w-[62px] shrink-0 text-[12px] font-medium text-ink tabular">
            {b.ids[0]}
            <span className="text-faint">–{b.ids[b.ids.length - 1].slice(2)}</span>
          </span>
          <span className="flex items-center gap-[3px]">
            {b.ids.map((id) => (
              <MiniCell key={id} id={id} sim={sim} />
            ))}
          </span>
        </span>
      ),
    },
    {
      key: "batch",
      label: "Batch",
      w: "minmax(150px,1.3fr)",
      sort: (b) => b.batchId ?? "~",
      cell: (b) => {
        const x = batch(b);
        return x ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="size-[7px] shrink-0 rounded-full" style={{ background: cropColor[x.cropType].accent ?? cropColor[x.cropType].leaf }} />
            <span className="shrink-0 text-ink tabular">{x.id}</span>
            <span className="truncate text-muted">{x.cropName}</span>
          </span>
        ) : (
          <span className="text-faint">Idle</span>
        );
      },
    },
    {
      key: "day",
      label: "Day",
      w: "minmax(120px,1.2fr)",
      sort: (b) => {
        const x = batch(b);
        return x ? x.cycleDay / x.cycleDays : -1;
      },
      cell: (b) => {
        const x = batch(b);
        if (!x) return <span className="text-faint">—</span>;
        return (
          <span className="flex w-full items-center gap-2.5">
            <Meter value={x.cycleDay / x.cycleDays} color={cropColor[x.cropType].accent ?? cropColor[x.cropType].leaf} className="flex-1" />
            <span className="w-[38px] shrink-0 text-right">
              <Num>{x.cycleDay}</Num>
              <span className="text-[11px] text-faint">/{x.cycleDays}</span>
            </span>
          </span>
        );
      },
    },
    {
      key: "ec",
      label: "EC mS/cm",
      w: "70px",
      align: "right",
      sort: (b) => bedReading(sim, b.ids, "ec").m?.value ?? 0,
      cell: (b) => {
        const r = bedReading(sim, b.ids, "ec");
        return <Num><PinVal id={r.id} m={r.m} digits={2} /></Num>;
      },
    },
    {
      key: "ph",
      label: "pH",
      w: "44px",
      align: "right",
      sort: (b) => bedReading(sim, b.ids, "ph").m?.value ?? 0,
      cell: (b) => {
        const r = bedReading(sim, b.ids, "ph");
        return <Num><PinVal id={r.id} m={r.m} digits={1} /></Num>;
      },
    },
    {
      key: "flow",
      label: "Flow L/h",
      w: "62px",
      align: "right",
      sort: (b) => sumDays(b.ids.map((id) => Math.max(0, sim.assets[id].metrics.flow?.value ?? 0))),
      cell: (b) => <Num>{formatNumber(sumDays(b.ids.map((id) => Math.max(0, sim.assets[id].metrics.flow?.value ?? 0))))}</Num>,
      hint: "Total for the towers in this line",
    },
    {
      key: "status",
      label: "Status",
      w: "104px",
      sort: (b) => TONE_RANK[bedTone(b)],
      cell: (b) => {
        const tones = b.ids.map((id) => towerTone(id, sim));
        const bad = tones.filter((t) => t === "warn" || t === "crit").length;
        const t = bedTone(b);
        const x = batch(b);
        return <StatusTag tone={t} label={bad ? `${bad} need${bad === 1 ? "s" : ""} a look` : x ? "Growing" : "Idle"} />;
      },
    },
  ];
  return (
    <div className="flex h-full min-w-0 gap-2.5 p-3.5">
      <Readout>{pick ? <TowerReadout id={pick.id} sim={sim} /> : <TowersSummary sim={sim} ids={towers.filter((t) => groups.some((g) => g.room === t.roomId)).map((t) => t.id)} />}</Readout>
      <DockTable rows={beds} cols={cols} rowId={(b) => b.ids.find((id) => towerTone(id, sim) === "warn" || towerTone(id, sim) === "crit") ?? b.ids[0]} rowTone={bedTone} maxParts={1} />
    </div>
  );
}

/** One tower in its line: filled by days grown in the crop's colour, ringed when it needs a look. */
function MiniCell({ id, sim }: { id: string; sim: SimState }) {
  const a = sim.assets[id];
  const { selected, hovered, props } = useAssetRow(id);
  const b = a.batchId ? sim.batches[a.batchId] : undefined;
  const tone = towerTone(id, sim);
  const color = b ? cropColor[b.cropType].accent ?? cropColor[b.cropType].leaf : undefined;
  return (
    <button
      type="button"
      data-mini-cell
      data-on={selected || undefined}
      data-hot={hovered || undefined}
      data-tone={tone === "warn" || tone === "crit" ? tone : undefined}
      {...props}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
      title={`${id} · ${a.activity}${b ? ` · day ${b.cycleDay}/${b.cycleDays}` : ""}`}
      className="relative h-[16px] w-[9px] overflow-hidden rounded-[3px]"
    >
      {b ? <span aria-hidden className="absolute inset-x-0 bottom-0 transition-[height] duration-700" style={{ height: `${(b.cycleDay / b.cycleDays) * 100}%`, background: color }} /> : null}
    </button>
  );
}

function TowerReadout({ id, sim }: { id: string; sim: SimState }) {
  const a = sim.assets[id];
  const b = a.batchId ? sim.batches[a.batchId] : undefined;
  const st = assetState(a, sim);
  return (
    <>
      <Head title={`Tower ${id}`} sub={a.activity} right={<StatusTag {...st} />} />
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          {b ? <BigNum value={b.cycleDay} unit={`/ ${b.cycleDays} days`} className="text-[30px]" /> : <span className="text-[30px] leading-none font-[300] text-faint">—</span>}
          <Label>
            {b ? (
              <span className="flex items-center gap-1.5">
                <span className="size-[7px] rounded-full" style={{ background: cropColor[b.cropType].accent ?? cropColor[b.cropType].leaf }} />
                {b.id} · {b.cropName}
              </span>
            ) : (
              "No batch"
            )}
          </Label>
        </div>
      </div>
      <div className="mt-auto flex flex-col gap-2">
        <GaugeLine id={id} label="EC" unit="mS/cm" m={a.metrics.ec} digits={2} />
        <GaugeLine id={id} label="pH" m={a.metrics.ph} digits={1} />
        <div className="flex items-baseline justify-between text-[11.5px]">
          <span className="text-muted">Flow</span>
          <span className="text-ink tabular">
            {formatNumber(Math.max(0, a.metrics.flow?.value ?? 0))} <span className="text-faint">{a.metrics.flow?.unit ?? "L/h"}</span>
          </span>
        </div>
      </div>
    </>
  );
}

function GaugeLine({ id, label, unit, m, digits }: { id: string; label: string; unit?: string; m?: Metric; digits?: number }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between text-[11.5px]">
        <span className="text-muted">{label}</span>
        <span className="text-ink">
          <PinVal id={id} m={m} digits={digits} /> {unit ? <span className="text-faint">{unit}</span> : null}
        </span>
      </div>
      <BandGauge m={m} />
    </div>
  );
}

function TowersSummary({ sim, ids }: { sim: SimState; ids: string[] }) {
  const ts = ids.map((id) => sim.assets[id]);
  const growing = ts.filter((t) => t.batchId).length;
  const issues = ts.filter((t) => assetState(t, sim).tone === "warn" || assetState(t, sim).tone === "crit" || metricTone(t.metrics.ec) !== "ok" || metricTone(t.metrics.ph) !== "ok").length;
  const avg = (k: "ec" | "ph") => sumDays(ts.map((t) => t.metrics[k]?.value ?? 0)) / Math.max(1, ts.length);
  return (
    <>
      <Head title="Towers" sub="a line per batch · days grown" />
      <div className="mt-3 flex flex-col gap-1">
        <BigNum value={growing} unit={`/ ${ts.length} growing`} className="text-[30px]" />
        <Label className={issues ? "text-warn-ink" : undefined}>{issues ? `${issues} ${issues === 1 ? "needs" : "need"} a look` : "All in band"}</Label>
      </div>
      <div className="mt-auto flex flex-col gap-1.5 text-[11.5px]">
        <div className="flex items-baseline justify-between">
          <span className="text-muted">Average EC</span>
          <span className="text-ink tabular">
            {formatNumber(avg("ec"), 2)} <span className="text-faint">mS/cm</span>
          </span>
        </div>
        <div className="flex items-baseline justify-between">
          <span className="text-muted">Average pH</span>
          <span className="text-ink tabular">{formatNumber(avg("ph"), 1)}</span>
        </div>
        <span className="text-[10.5px] text-faint">Point at a tower for its readings</span>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Climate: spaces as columns, readings as rows                        */
/* ------------------------------------------------------------------ */

const CLIMATE_GROUPS = [
  { label: "Vertical farm", ids: ["V1", "V2"] },
  { label: "Glasshouse", ids: ["G1", "G2", "G3"] },
  { label: "Germination", ids: ["GERM-01", "GERM-02", "GERM-03"] },
  { label: "Cold rooms", ids: ["CR-1", "CR-2"] },
];
const CLIMATE_ROWS: { key: Metric["key"]; label: string; unit: string; digits: number }[] = [
  { key: "temp", label: "Temperature", unit: "°C", digits: 1 },
  { key: "rh", label: "Humidity", unit: "%", digits: 0 },
  { key: "vpd", label: "VPD", unit: "kPa", digits: 2 },
  { key: "co2", label: "CO₂", unit: "ppm", digits: 0 },
  { key: "ppfd", label: "Light", unit: "µmol", digits: 0 },
];

function ClimatePage({ sim }: { sim: SimState }) {
  // The metric the heat map paints is the row in bold; click a row to paint that one.
  const heat = useTwin((s) => s.layers.heat);
  const setTool = useTwin((s) => s.setToolSetting);
  return (
    <div className="scroll-thin flex h-full min-w-0 gap-2.5 overflow-x-auto p-3.5">
      {/* labels, built like a column so they line up with the readings */}
      <div className="flex w-[92px] shrink-0 flex-col pt-2">
        <span className="text-[10.5px] leading-none text-transparent">.</span>
        <div className="mt-1 flex min-h-0 flex-1 flex-col pt-1.5 pb-1">
          <span className="h-[26px] shrink-0" />
          {CLIMATE_ROWS.map((r) => (
            <button
              key={r.key}
              type="button"
              data-climate-row
              data-on={heat === r.key || undefined}
              onClick={() => setTool("climate", { heat: r.key as HeatMetric })}
              title={`Paint ${r.label.toLowerCase()} on the twin`}
              className="flex min-h-[26px] flex-1 items-baseline gap-1.5 pt-[3px] text-left text-[11.5px] leading-none whitespace-nowrap"
            >
              <span className="text-ink-2">{r.label}</span>
              <span className="text-[10.5px] text-faint">{r.unit}</span>
            </button>
          ))}
        </div>
      </div>
      {CLIMATE_GROUPS.map((g) => (
        <div key={g.label} data-dock-group className="flex min-w-0 flex-col px-1.5 pt-2" style={{ flex: `${g.ids.length} 1 0`, minWidth: g.ids.length * 92 }}>
          <span className="truncate px-1.5 text-[10.5px] leading-none text-faint">{g.label}</span>
          <div className="mt-1 flex min-h-0 flex-1 gap-1">
            {g.ids.map((id) => (
              <ClimateColumn key={id} id={id} sim={sim} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ClimateColumn({ id, sim }: { id: string; sim: SimState }) {
  const a = sim.assets[id];
  const { selected, hovered, props } = useAssetRow(id);
  // A click on a place in the twin lights up its rooms here; the dock stays on Climate.
  const inFocus = useTwin((s) => !!a && s.focus !== "SITE" && s.focus === a.zoneId);
  if (!a) return null;
  const st = assetState(a, sim);
  return (
    <button type="button" data-dock-cell data-on={selected || undefined} data-in={inFocus || undefined} data-hot={hovered || undefined} data-tone={st.tone === "warn" || st.tone === "crit" ? st.tone : undefined} {...props} title={`${a.name} · ${st.label}`} className="flex min-w-0 flex-1 flex-col rounded-[9px] px-1.5 pt-1.5 pb-1">
      <span className="flex h-[26px] shrink-0 items-center justify-between gap-1">
        <span className="truncate text-[12px] font-medium text-ink">{id}</span>
        <StatusDot tone={st.tone} />
      </span>
      {CLIMATE_ROWS.map((r) => {
        const m = a.metrics[r.key];
        return (
          <span key={r.key} className="flex min-h-[26px] flex-1 flex-col justify-center gap-[3px]">
            <span className="text-[14px] leading-none font-[350] text-ink">
              <PinVal id={id} m={m} digits={r.digits} />
            </span>
            {m ? <BandGauge m={m} className="w-full" /> : null}
          </span>
        );
      })}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Robots                                                              */
/* ------------------------------------------------------------------ */

function RobotsPage({ sim }: { sim: SimState }) {
  // One row per robot, like Classic, in two side-by-side parts so the whole fleet is on screen. Trouble sorts first.
  type R = (typeof sim.amrs)[string];
  const list = Object.values(sim.amrs);
  const bat = (r: R) => sim.assets[r.id].metrics.battery?.value ?? 0;
  // a robot running low on charge needs a look even when nothing has raised an alert yet
  const low = (r: R) => bat(r) < 25 && r.state !== "CHARGING";
  const tone = (r: R): DockTone => {
    const t = assetState(sim.assets[r.id], sim).tone;
    return low(r) && (t === "ok" || t === "idle") ? "warn" : t;
  };
  const done = (r: R) => (r.mission ? r.travelled / r.mission.length : -1);
  const cols: DockCol<R>[] = [
    { key: "id", label: "Robot", w: "54px", sort: (r) => r.id, cell: (r) => <span className="text-[12px] font-medium text-ink tabular">{r.id.replace("AMR-", "AMR ")}</span> },
    {
      key: "mission",
      label: "Mission",
      w: "minmax(100px,1.6fr)",
      sort: (r) => r.mission?.label ?? "~",
      cell: (r) => (
        <span className={cn("truncate", r.mission ? "text-ink-2" : "text-faint")} title={r.mission?.label}>
          {r.mission?.label ?? "No mission"}
        </span>
      ),
    },
    {
      key: "done",
      label: "Done",
      w: "minmax(72px,0.8fr)",
      sort: done,
      cell: (r) =>
        r.mission ? (
          <span className="flex w-full items-center gap-2">
            <Meter value={done(r)} color="var(--color-luna)" className="flex-1" />
            <Num className="w-[30px] shrink-0 text-right text-[12px]">{formatNumber(done(r) * 100)}%</Num>
          </span>
        ) : (
          <span className="text-faint">—</span>
        ),
    },
    {
      key: "battery",
      label: "Battery",
      w: "88px",
      align: "right",
      sort: bat,
      cell: (r) => {
        const v = bat(r);
        const charging = r.state === "CHARGING";
        const c = charging ? "#3f7fd6" : v < 25 ? "var(--color-crit)" : v < 40 ? "var(--color-warn)" : "var(--color-ok)";
        return (
          <span className="flex items-center gap-2" title={`Battery ${formatNumber(v)}%${charging ? " · charging" : ""}`}>
            {charging ? <BatteryCharging className="size-3.5 text-muted" /> : null}
            <span className="flex h-[6px] w-[34px] gap-[2px]">
              {Array.from({ length: 5 }, (_, i) => (
                <span key={i} className="flex-1 rounded-[2px] transition-colors duration-500" style={{ background: v >= (i + 0.5) * 20 ? c : "var(--color-panel-4)" }} />
              ))}
            </span>
            <Num className={cn("w-[34px] text-right", v < 25 && !charging && "text-crit")}>{formatNumber(v)}%</Num>
          </span>
        );
      },
    },
    {
      key: "status",
      label: "Status",
      w: "104px",
      sort: (r) => TONE_RANK[tone(r)],
      // what the robot is doing, unless something is wrong with it
      cell: (r) => {
        const st = assetState(sim.assets[r.id], sim);
        const t = tone(r);
        const label = st.tone === "warn" || st.tone === "crit" ? st.label : t === "warn" ? "Low battery" : r.state.charAt(0) + r.state.slice(1).toLowerCase();
        return <StatusTag tone={t} label={label} />;
      },
    },
  ];
  return (
    <div className="flex h-full min-w-0 p-3.5">
      <DockTable rows={list} cols={cols} rowId={(r) => r.id} rowTone={tone} defaultSort={{ key: "status", dir: 1 }} minPart={500} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Line & QA: the stations in line order                               */
/* ------------------------------------------------------------------ */

const LINE = ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"];
const PRIMARY: Metric["key"][] = ["passRate", "throughput"];
const SHORT: Partial<Record<Metric["key"], string>> = { passRate: "Pass", rejectRate: "Reject", throughput: "Rate", cycleTime: "Cycle", load: "Load", weightDev: "Weight ±", moisture: "Moisture" };

/** Only chart a history that moves: a flat or empty one draws as a row of dashes. */
const varies = (d: number[]) => {
  const xs = d.filter(Number.isFinite);
  return xs.length > 2 && Math.max(...xs) - Math.min(...xs) > 1e-6 * Math.max(1, Math.abs(xs[0]));
};

function LinePage({ sim }: { sim: SimState }) {
  const look = useLook();
  const ids = LINE.filter((id) => sim.assets[id]);
  return (
    <Strip>
      {ids.map((id, i) => {
        const a = sim.assets[id];
        const st = assetState(a, sim);
        const ms = Object.values(a.metrics).filter(Boolean) as Metric[];
        const hero = PRIMARY.map((k) => a.metrics[k]).find(Boolean) ?? ms[0];
        const rest = ms.filter((m) => m !== hero).slice(0, 2);
        return (
          <div key={id} className="relative flex min-w-[118px] flex-1 basis-0 items-stretch">
            {i ? (
              <span aria-hidden className="absolute top-1/2 -left-[10px] z-10 grid w-[10px] -translate-y-1/2 place-items-center text-faint">
                <ArrowRight className="size-[9px]" />
              </span>
            ) : null}
            <DockCard id={id} tone={st.tone} className="flex-1 px-3 pt-3 pb-2.5">
              <Head title={id} sub={<span title={a.activity}>{a.activity}</span>} right={<StatusDot tone={st.tone} />} />
              <div className="mt-2.5 flex flex-col gap-1">
                {hero ? (
                  <span className="flex items-baseline gap-1">
                    <span className="text-[26px] leading-none font-[300] tracking-[-0.035em] text-ink [font-family:var(--lk-num,inherit)]">
                      <PinVal id={id} m={hero} digits={hero.key === "passRate" ? 1 : 0} />
                    </span>
                    <span className="truncate text-[11px] text-muted">{hero.unit}</span>
                  </span>
                ) : (
                  <span className="text-[26px] leading-none font-[300] text-faint">—</span>
                )}
                <Label>{hero ? hero.label : "No readings"}</Label>
              </div>
              {hero && varies(hero.history.slice(-40)) ? (
                <span className="mt-2 block h-[22px] min-h-0 overflow-hidden">
                  <MiniChart look={look} data={hero.history.slice(-40)} />
                </span>
              ) : null}
              <div className="mt-auto flex flex-col gap-1 pt-2 text-[11.5px]">
                {rest.map((m) => (
                  <span key={m.key} className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-muted">{SHORT[m.key] ?? m.label}</span>
                    <span className="text-ink-2">
                      <PinVal id={id} m={m} /> <span className="text-faint">{m.unit === "%" ? "%" : ""}</span>
                    </span>
                  </span>
                ))}
                {a.batchId ? (
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-muted">Batch</span>
                    <span className="truncate text-ink-2">{a.batchId}</span>
                  </span>
                ) : null}
              </div>
            </DockCard>
          </div>
        );
      })}
    </Strip>
  );
}

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

function DispatchPage({ sim }: { sim: SimState }) {
  const trucks = ["TRK-1", "TRK-2", "TRK-3"].filter((id) => sim.assets[id]);
  const rooms = ["CR-1", "CR-2"].filter((id) => sim.assets[id]);
  return (
    <Strip>
      {trucks.map((id) => {
        const a = sim.assets[id];
        const st = assetState(a, sim);
        const load = a.metrics.load?.value ?? 0;
        const [dest, ...more] = String(a.detail?.destination ?? "").split(" · ");
        return (
          <DockCard key={id} id={id} tone={st.tone} className="min-w-[200px] flex-[1.25] basis-0 px-3.5 pt-3 pb-3">
            <Head title={id.replace("TRK-", "Truck ")} sub={<span title={[dest, ...more].join(" · ")}>{dest || "—"}</span>} right={<StatusTag {...st} />} />
            <div className="mt-2.5 flex items-end justify-between gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[26px] leading-none font-[300] tracking-[-0.03em] text-ink tabular [font-family:var(--lk-num,inherit)]">{String(a.detail?.departs ?? "—")}</span>
                <Label>departs</Label>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-[15px] leading-none font-[350] text-ink">
                  <PinVal id={id} m={a.metrics.temp} digits={1} />
                  <span className="text-[11px] text-muted"> °C</span>
                </span>
                <Label>in the box</Label>
              </div>
            </div>
            <div className="mt-auto flex flex-col gap-1.5 pt-2">
              <span className="flex items-baseline justify-between text-[11.5px]">
                <span className="text-muted">Loaded</span>
                <span className="text-ink tabular">{formatNumber(load)}%</span>
              </span>
              <Meter value={load / 100} color="#3f7fd6" />
            </div>
          </DockCard>
        );
      })}
      {rooms.length ? <span className="mx-0.5 w-px shrink-0 self-stretch bg-line" /> : null}
      {rooms.map((id) => {
        const a = sim.assets[id];
        const st = assetState(a, sim);
        const load = a.metrics.load?.value ?? 0;
        return (
          <DockCard key={id} id={id} tone={st.tone} className="min-w-[180px] flex-1 basis-0 px-3.5 pt-3 pb-3">
            <Head title={id.replace("CR-", "Cold room ")} sub="holding for dispatch" right={<StatusTag {...st} />} />
            <div className="mt-2.5 flex items-end justify-between gap-2">
              <div className="flex flex-col gap-1">
                <BigNum value={Number(a.detail?.pallets ?? 0)} unit="pallets" className="text-[26px]" />
                <Label>held</Label>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-[15px] leading-none font-[350] text-ink">
                  <PinVal id={id} m={a.metrics.temp} digits={1} />
                  <span className="text-[11px] text-muted"> °C</span>
                </span>
                <Label>air</Label>
              </div>
            </div>
            <div className="mt-auto flex flex-col gap-1.5 pt-2">
              <span className="flex items-baseline justify-between text-[11.5px]">
                <span className="text-muted">Full</span>
                <span className="text-ink tabular">{formatNumber(load)}%</span>
              </span>
              <Meter value={load / 100} />
            </div>
          </DockCard>
        );
      })}
    </Strip>
  );
}

/* ------------------------------------------------------------------ */
/* Tanks: each one a vessel at its level                               */
/* ------------------------------------------------------------------ */

function TanksPage({ sim }: { sim: SimState }) {
  // One row per tank, like Classic, in two side-by-side parts; each still reads as a vessel at its level.
  type T = (typeof TANKS)[number];
  const tanks = TANKS.filter((t) => sim.assets[t.id]);
  const lvl = (t: T) => sim.assets[t.id].metrics.level?.value ?? 0;
  const days = (t: T) => sim.assets[t.id].detail?.daysLeft as number | undefined;
  const cols: DockCol<T>[] = [
    {
      key: "tank",
      label: "Tank",
      w: "minmax(112px,1fr)",
      sort: (t) => t.name,
      cell: (t) => (
        <span className="flex min-w-0 items-center gap-2" title={`${t.id} · ${t.name}`}>
          <span data-vessel className="relative h-[20px] w-[11px] shrink-0 overflow-hidden rounded-[3px]">
            <span className="absolute inset-x-0 bottom-0 transition-[height] duration-700" style={{ height: `${lvl(t)}%`, background: liquidColor[t.role] }} />
          </span>
          <span className="truncate text-[12px] font-medium text-ink">{t.name.split(" · ")[0]}</span>
        </span>
      ),
    },
    {
      key: "level",
      label: "Level",
      w: "minmax(90px,0.9fr)",
      sort: lvl,
      cell: (t) => (
        <span className="flex w-full items-center gap-2">
          <Meter value={lvl(t) / 100} color={liquidColor[t.role]} className="flex-1" />
          <Num className="w-[34px] shrink-0 text-right">
            <PinVal id={t.id} m={sim.assets[t.id].metrics.level} digits={0} />
            <span className="text-[11px] text-faint">%</span>
          </Num>
        </span>
      ),
    },
    {
      key: "left",
      label: "Days left",
      w: "52px",
      align: "right",
      sort: (t) => days(t) ?? 999,
      cell: (t) => {
        const d = days(t);
        return d === undefined ? <span className="text-faint">—</span> : <Num className={d < 3 ? "font-medium text-warn-ink" : undefined}>{formatNumber(d, 1)}</Num>;
      },
    },
    {
      key: "activity",
      label: "Doing",
      w: "minmax(110px,1.5fr)",
      sort: (t) => sim.assets[t.id].activity,
      cell: (t) => (
        <span className="truncate text-muted" title={sim.assets[t.id].activity}>
          {t.role === "heat" ? <Zap className="mr-1 inline size-3" /> : null}
          {sim.assets[t.id].activity}
        </span>
      ),
    },
    { key: "status", label: "Status", w: "84px", sort: (t) => TONE_RANK[assetState(sim.assets[t.id], sim).tone], cell: (t) => <StatusTag {...assetState(sim.assets[t.id], sim)} /> },
  ];
  return (
    <div className="flex h-full min-w-0 p-3.5">
      <DockTable rows={tanks} cols={cols} rowId={(t) => t.id} rowTone={(t) => assetState(sim.assets[t.id], sim).tone} minPart={520} />
    </div>
  );
}
