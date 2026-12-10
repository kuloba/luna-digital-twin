import { ArrowRight, BatteryCharging, Bug, Zap } from "lucide-react";
import type { HeatMetric } from "@/sim/tools";
import { HEAT_INFO } from "@/scene/Overlays";
import { bandT, CLIMATE_SENSORS, metricBand, sensorReadings } from "@/sim/climate-field";
import { useMemo, useState, type ReactNode } from "react";
import { cn, formatAgo, formatKg, formatNumber } from "@/lib/format";
import { cropColor, liquidColor } from "@/lib/theme";
import { CUCUMBER_STAGES, RIPENESS_STAGES, rowYield, summarise, type CvSummary } from "@/sim/cv";
import { TANKS } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { Metric, Plant, SimState, ZoneId } from "@/sim/types";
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
/* Crop rows: one line per compartment, a cell per row, lens-led       */
/* ------------------------------------------------------------------ */

type RowLens = "ripeness" | "pests" | "growth" | "yield";

/** Head height the growers steer to; the growth lens colours plants against it. */
const HEAD_TARGET = 3.15;
const GROWTH_COLOR = { behind: "#5b8fd6", on: "#3f9a56", stretched: "#d9a43c" } as const;
const GROWTH_LABEL = { behind: "Behind", on: "On target", stretched: "Stretched" } as const;
type GrowthKey = keyof typeof GROWTH_COLOR;
const GROWTH_KEYS: GrowthKey[] = ["behind", "on", "stretched"];
const growthOf = (p: Plant): GrowthKey => {
  const d = p.seen.height - HEAD_TARGET;
  return d < -0.08 ? "behind" : d > 0.1 ? "stretched" : "on";
};
const YIELD_LO = 0.5;
const YIELD_HI = 1.7;
const yieldColor = (y: number) => {
  const t = Math.max(0, Math.min(1, (y - YIELD_LO) / (YIELD_HI - YIELD_LO)));
  return `color-mix(in srgb, #1f8a4c ${Math.round(12 + t * 88)}%, #e8eef4)`;
};
const pestColor = (kind?: string) => (kind === "Botrytis" ? "#dc4a3d" : "#e59b1a");
const cropWord = (c: "TOMATO" | "CUCUMBER") => (c === "TOMATO" ? "Tomato" : "Cucumber");

interface RowInfo {
  id: string;
  comp: string;
  crop: "TOMATO" | "CUCUMBER";
  sum: CvSummary;
  /** kg/m² ready in the next 7 days. */
  yield: number;
  growth: Record<GrowthKey, number>;
  /** Mean head height, m. */
  head: number;
  plants: number;
}

interface CompInfo {
  id: string;
  crop: "TOMATO" | "CUCUMBER";
  rows: RowInfo[];
  stages: number[];
  ready: number;
  fruit: number;
  growth: Record<GrowthKey, number>;
  head: number;
  pestRows: RowInfo[];
  pestPlants: number;
  yield: number;
}

function useCropRows(sim: SimState): CompInfo[] {
  return useMemo(
    () =>
      Object.values(sim.cv).map((comp) => {
        const rows = comp.rows.map((r): RowInfo => {
          const plants = r.plantIds.map((p) => comp.plants[p]);
          const growth = { behind: 0, on: 0, stretched: 0 };
          for (const p of plants) growth[growthOf(p)]++;
          return {
            id: r.id,
            comp: comp.id,
            crop: comp.crop,
            sum: summarise(plants, comp.crop),
            yield: rowYield(comp, r),
            growth,
            head: sumDays(plants.map((p) => p.seen.height)) / Math.max(1, plants.length),
            plants: plants.length,
          };
        });
        const growth = { behind: 0, on: 0, stretched: 0 };
        for (const r of rows) for (const k of GROWTH_KEYS) growth[k] += r.growth[k];
        const pestRows = rows.filter((r) => r.sum.pests.length);
        return {
          id: comp.id,
          crop: comp.crop,
          rows,
          stages: rows.reduce((acc, r) => acc.map((v, i) => v + r.sum.stages[i]), [0, 0, 0, 0, 0, 0]),
          ready: sumDays(rows.map((r) => r.sum.readyKg7d)),
          fruit: sumDays(rows.map((r) => r.sum.fruits)),
          growth,
          head: sumDays(rows.map((r) => r.head)) / Math.max(1, rows.length),
          pestRows,
          pestPlants: sumDays(rows.map((r) => r.sum.pestPlants)),
          yield: sumDays(rows.map((r) => r.yield)) / Math.max(1, rows.length),
        };
      }),
    [sim.cv],
  );
}

/** A horizontal share bar: segments in order, each its colour. */
function ShareBar({ parts, className }: { parts: { v: number; c: string }[]; className?: string }) {
  const total = sumDays(parts.map((p) => p.v)) || 1;
  return (
    <span className={cn("flex h-[6px] gap-px overflow-hidden rounded-full", className)}>
      {parts.map((p, i) => (
        <span key={i} className="transition-[flex-grow] duration-700" style={{ flexGrow: p.v / total, flexBasis: 0, background: p.c }} />
      ))}
    </span>
  );
}

const ripenessParts = (crop: "TOMATO" | "CUCUMBER", stages: number[]) => (crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES).map((s, i) => ({ v: stages[i], c: s.color }));
const growthParts = (g: Record<GrowthKey, number>) => GROWTH_KEYS.map((k) => ({ v: g[k], c: GROWTH_COLOR[k] }));
const pct = (n: number, d: number) => `${formatNumber((n / Math.max(1, d)) * 100)}%`;

/** Behind or stretched when either is more than a third of the plants. */
const growthOff = (g: Record<GrowthKey, number>): GrowthKey | undefined => {
  const all = sumDays(GROWTH_KEYS.map((k) => g[k])) || 1;
  const k = g.behind >= g.stretched ? "behind" : "stretched";
  return g[k] / all > 0.33 ? k : undefined;
};
/** Rows ripening well under their own compartment's average (crops differ, so each is judged against its house). */
const weakRows = (c: CompInfo) => c.rows.filter((r) => r.yield < c.yield * 0.8);

function compTone(c: CompInfo, lens: RowLens): DockTone {
  if (lens === "pests") return c.pestRows.some((r) => r.sum.pests.some((p) => p.kind === "Botrytis")) ? "crit" : c.pestRows.length ? "warn" : "ok";
  if (lens === "growth") return growthOff(c.growth) ? "warn" : "ok";
  if (lens === "yield") return weakRows(c).length ? "warn" : "ok";
  return "ok";
}

function compStatus(c: CompInfo, lens: RowLens): string {
  const n = c.pestRows.length;
  if (lens === "growth") {
    const off = growthOff(c.growth);
    return off ? `${pct(c.growth[off], sumDays(GROWTH_KEYS.map((k) => c.growth[k])))} ${GROWTH_LABEL[off].toLowerCase()}` : "On target";
  }
  if (lens === "yield") {
    const weak = weakRows(c).length;
    return weak ? `${weak} ${weak === 1 ? "row" : "rows"} lagging` : "Even";
  }
  if (lens === "ripeness") return `${pct(c.stages[4] + c.stages[5], c.fruit)} ripe`;
  return n ? `Pests in ${n} ${n === 1 ? "row" : "rows"}` : "Clear";
}

function RowsPage({ sim }: { sim: SimState }) {
  const comps = useCropRows(sim);
  const lens = useTwin((s) => (s.cropVision ? s.cvLens : null)) ?? "ripeness";
  const hoveredId = useTwin((s) => s.hoveredId);
  const selectedId = useTwin((s) => s.selectedId);
  const all = comps.flatMap((c) => c.rows);
  const focusRow = all.find((r) => r.id === hoveredId) ?? all.find((r) => r.id === selectedId);
  const first = (c: CompInfo) => (lens === "pests" ? c.pestRows[0] : lens === "yield" ? [...c.rows].sort((a, b) => a.yield - b.yield)[0] : undefined) ?? c.rows[0];

  const lead: DockCol<CompInfo> = {
    key: "comp",
    label: "Compartment · a cell per row",
    w: "minmax(260px,1.5fr)",
    sort: (c) => c.id,
    cell: (c) => (
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex w-[74px] shrink-0 flex-col leading-tight">
          <span className="text-[12px] font-medium text-ink">{c.id}</span>
          <span className="text-[11px] text-muted">{cropWord(c.crop)}</span>
        </span>
        <span className="flex h-[30px] items-stretch gap-[3px]">
          {c.rows.map((r) => (
            <RowCell key={r.id} r={r} lens={lens} />
          ))}
        </span>
      </span>
    ),
  };
  const status: DockCol<CompInfo> = { key: "status", label: "Status", w: "minmax(108px,0.8fr)", sort: (c) => TONE_RANK[compTone(c, lens)], cell: (c) => <StatusTag tone={compTone(c, lens)} label={compStatus(c, lens)} /> };

  const byLens: Record<RowLens, DockCol<CompInfo>[]> = {
    ripeness: [
      { key: "ripe", label: "Ripeness", w: "minmax(120px,1.3fr)", sort: (c) => c.stages[5] / Math.max(1, c.fruit), cell: (c) => <ShareBar parts={ripenessParts(c.crop, c.stages)} className="w-full" /> },
      { key: "ready", label: "Ready 7 d", w: "72px", align: "right", sort: (c) => c.ready, cell: (c) => <Num>{kgShort(c.ready)}</Num> },
      { key: "fruit", label: "Fruit", w: "64px", align: "right", sort: (c) => c.fruit, cell: (c) => <Num>{formatNumber(c.fruit / 1000, 1)}k</Num> },
      { key: "best", label: "Most ready", w: "78px", align: "right", sort: (c) => Math.max(...c.rows.map((r) => r.sum.readyKg7d)), cell: (c) => <span className="tabular">{[...c.rows].sort((a, b) => b.sum.readyKg7d - a.sum.readyKg7d)[0]?.id ?? "—"}</span> },
    ],
    pests: [
      { key: "rows", label: "Rows hit", w: "70px", align: "right", sort: (c) => c.pestRows.length, cell: (c) => <Num className={c.pestRows.length ? "text-warn-ink" : undefined}>{c.pestRows.length}<span className="text-[11px] text-faint">/{c.rows.length}</span></Num> },
      { key: "plants", label: "Plants flagged", w: "96px", align: "right", sort: (c) => c.pestPlants, cell: (c) => <Num>{formatNumber(c.pestPlants)}</Num> },
      {
        key: "kind",
        label: "Seen",
        w: "minmax(120px,1.2fr)",
        sort: (c) => c.pestRows[0]?.sum.pests[0]?.kind ?? "~",
        cell: (c) => {
          const kinds = [...new Set(c.pestRows.flatMap((r) => r.sum.pests.map((p) => p.kind)))];
          return kinds.length ? (
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {kinds.map((k) => (
                <span key={k} className="flex items-center gap-1 whitespace-nowrap">
                  <span className="size-[7px] rounded-full" style={{ background: pestColor(k) }} />
                  {k}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-faint">Nothing seen</span>
          );
        },
      },
      { key: "worst", label: "Worst row", w: "74px", align: "right", sort: (c) => Math.max(0, ...c.rows.map((r) => r.sum.pestPlants)), cell: (c) => <span className="tabular">{c.pestRows.length ? [...c.pestRows].sort((a, b) => b.sum.pestPlants - a.sum.pestPlants)[0].id : "—"}</span> },
    ],
    growth: [
      { key: "split", label: "Behind · on target · stretched", w: "minmax(140px,1.3fr)", sort: (c) => c.growth.on / Math.max(1, sumDays(GROWTH_KEYS.map((k) => c.growth[k]))), cell: (c) => <ShareBar parts={growthParts(c.growth)} className="w-full" /> },
      { key: "on", label: "On target", w: "70px", align: "right", sort: (c) => c.growth.on / Math.max(1, sumDays(GROWTH_KEYS.map((k) => c.growth[k]))), cell: (c) => <Num>{pct(c.growth.on, sumDays(GROWTH_KEYS.map((k) => c.growth[k])))}</Num> },
      { key: "head", label: "Head m", w: "60px", align: "right", sort: (c) => c.head, hint: `Mean head height; target ${HEAD_TARGET} m`, cell: (c) => <Num>{formatNumber(c.head, 2)}</Num> },
      { key: "offRow", label: "Most off", w: "78px", align: "right", hint: "Row with the fewest plants on target", sort: (c) => Math.min(...c.rows.map((r) => r.growth.on / Math.max(1, r.plants))), cell: (c) => {
        const r = [...c.rows].sort((a, b) => a.growth.on / Math.max(1, a.plants) - b.growth.on / Math.max(1, b.plants))[0];
        return <span className="tabular">{r && r.growth.on < r.plants ? r.id : "—"}</span>;
      } },
    ],
    yield: [
      {
        key: "yield",
        label: "Yield kg/m² · 7 d",
        w: "minmax(130px,1.3fr)",
        sort: (c) => c.yield,
        cell: (c) => (
          <span className="flex w-full items-center gap-2.5">
            <Meter value={(c.yield - YIELD_LO) / (YIELD_HI - YIELD_LO)} color="#1f8a4c" className="flex-1" />
            <Num className="w-[34px] shrink-0 text-right">{formatNumber(c.yield, 2)}</Num>
          </span>
        ),
      },
      { key: "range", label: "Row range", w: "88px", align: "right", sort: (c) => Math.max(...c.rows.map((r) => r.yield)) - Math.min(...c.rows.map((r) => r.yield)), cell: (c) => <Num>{formatNumber(Math.min(...c.rows.map((r) => r.yield)), 2)}–{formatNumber(Math.max(...c.rows.map((r) => r.yield)), 2)}</Num> },
      { key: "ready", label: "Ready 7 d", w: "72px", align: "right", sort: (c) => c.ready, cell: (c) => <Num>{kgShort(c.ready)}</Num> },
      { key: "weak", label: "Weakest", w: "70px", align: "right", sort: (c) => Math.min(...c.rows.map((r) => r.yield)), cell: (c) => <span className="tabular">{[...c.rows].sort((a, b) => a.yield - b.yield)[0]?.id ?? "—"}</span> },
    ],
  };

  return (
    <div className="flex h-full min-w-0 gap-2.5 p-3.5">
      <Readout>{focusRow ? <RowReadout r={focusRow} lens={lens} /> : <RowsSummary comps={comps} lens={lens} />}</Readout>
      <DockTable key={lens} rows={comps} cols={[lead, ...byLens[lens], status]} rowId={(c) => first(c).id} rowTone={(c) => compTone(c, lens)} maxParts={1} rowMax={52} />
    </div>
  );
}

/** One crop row inside its compartment's line, drawn the way the open lens paints it on the twin. */
function RowCell({ r, lens }: { r: RowInfo; lens: RowLens }) {
  const { selected, hovered, props } = useAssetRow(r.id);
  const pest = r.sum.pests[0];
  const parts = lens === "growth" ? growthParts(r.growth) : lens === "ripeness" ? ripenessParts(r.crop, r.sum.stages) : undefined;
  const total = parts ? sumDays(parts.map((p) => p.v)) || 1 : 1;
  const tip =
    lens === "pests"
      ? pest
        ? `${r.id} · ${pest.kind} · ${formatNumber(r.sum.pestPlants)} plants`
        : `${r.id} · no pests seen`
      : lens === "growth"
        ? `${r.id} · ${pct(r.growth.on, r.plants)} on target · head ${formatNumber(r.head, 2)} m`
        : lens === "yield"
          ? `${r.id} · ${formatNumber(r.yield, 2)} kg/m² in 7 d`
          : `${r.id} · ${formatKg(r.sum.readyKg7d)} ready in 7 d`;
  return (
    <button
      type="button"
      data-mini-cell
      data-on={selected || undefined}
      data-hot={hovered || undefined}
      data-tone={lens === "pests" && pest ? (pest.kind === "Botrytis" ? "crit" : "warn") : undefined}
      {...props}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
      title={tip}
      className="relative flex w-[14px] flex-col-reverse overflow-hidden rounded-[3px]"
    >
      {parts
        ? parts.map((p, i) => <span key={i} className="block w-full shrink-0 transition-[flex-grow] duration-700" style={{ flexGrow: p.v / total, flexBasis: 0, background: p.c }} />)
        : lens === "yield"
          ? <span className="absolute inset-0 transition-colors duration-700" style={{ background: yieldColor(r.yield) }} />
          : pest
            ? <span className="absolute inset-x-0 bottom-0 transition-[height] duration-700" style={{ height: `${Math.max(25, Math.min(100, (r.sum.pestPlants / Math.max(1, r.sum.plants)) * 400))}%`, background: pestColor(pest.kind) }} />
            : null}
    </button>
  );
}

function RipenessLegend({ crop, stages: counts }: { crop: "TOMATO" | "CUCUMBER"; stages?: number[] }) {
  const stages = crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
  const total = counts ? sumDays(counts) || 1 : 1;
  return (
    <div className="flex flex-col gap-1.5">
      {counts ? <ShareBar parts={ripenessParts(crop, counts)} /> : null}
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

function GrowthLegend({ g }: { g: Record<GrowthKey, number> }) {
  const total = sumDays(GROWTH_KEYS.map((k) => g[k])) || 1;
  return (
    <div className="flex flex-col gap-1.5">
      <ShareBar parts={growthParts(g)} />
      <span className="flex flex-wrap gap-x-2.5 gap-y-1 text-[10.5px] leading-none text-muted">
        {GROWTH_KEYS.map((k) => (
          <span key={k} className="flex items-center gap-1 whitespace-nowrap">
            <span className="size-[7px] rounded-full" style={{ background: GROWTH_COLOR[k] }} />
            {GROWTH_LABEL[k]} <span className="text-faint tabular">{formatNumber((g[k] / total) * 100)}%</span>
          </span>
        ))}
      </span>
    </div>
  );
}

/** The big number and its line for one lens. */
function LensHero({ lens, ready, fruit, pestPlants, head, onTarget, yld, t }: { lens: RowLens; ready: number; fruit: number; pestPlants: number; head: number; onTarget: string; yld: number; t?: boolean }) {
  const big = "text-[30px]";
  if (lens === "pests")
    return (
      <div className="flex flex-col gap-1">
        <BigNum value={pestPlants} unit="plants" className={big} />
        <Label className={pestPlants ? "text-warn-ink" : undefined}>{pestPlants ? "flagged by the cameras" : "nothing flagged"}</Label>
      </div>
    );
  if (lens === "growth")
    return (
      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <BigNum value={head} digits={2} unit="m" className={big} />
          <Label>head height · target {HEAD_TARGET}</Label>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <span className="text-[15px] font-[350] text-ink tabular">{onTarget}</span>
          <Label>on target</Label>
        </div>
      </div>
    );
  if (lens === "yield")
    return (
      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <BigNum value={yld} digits={2} unit="kg/m²" className={big} />
          <Label>ready in 7 days</Label>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <span className="text-[15px] font-[350] text-ink tabular">{kgShort(ready)}</span>
          <Label>total</Label>
        </div>
      </div>
    );
  return (
    <div className="flex items-end justify-between gap-2">
      <div className="flex flex-col gap-1">
        {t ? <BigNum value={ready / 1000} digits={2} unit="t" className={big} /> : <BigNum value={ready} unit="kg" className={big} />}
        <Label>ready to pick in 7 days</Label>
      </div>
      <div className="flex flex-col items-end gap-1 text-right">
        <span className="text-[15px] font-[350] text-ink tabular">{fruit >= 10000 ? `${formatNumber(fruit / 1000, 1)}k` : formatNumber(fruit)}</span>
        <Label>fruit</Label>
      </div>
    </div>
  );
}

function RowReadout({ r, lens }: { r: RowInfo; lens: RowLens }) {
  const pest = r.sum.pests[0];
  return (
    <>
      <Head title={`Row ${r.id}`} sub={`${cropWord(r.crop)} · scanned ${formatAgo(r.sum.lastScan)}`} />
      <div className="mt-3">
        <LensHero lens={lens} ready={r.sum.readyKg7d} fruit={r.sum.fruits} pestPlants={r.sum.pestPlants} head={r.head} onTarget={pct(r.growth.on, r.plants)} yld={r.yield} />
      </div>
      {lens === "ripeness" ? (
        <div className={cn("mt-2 flex items-center gap-1.5 text-[11.5px]", pest ? "text-warn-ink" : "text-muted")}>
          <Bug className="size-3.5" />
          {pest ? `${pest.kind} · ${formatNumber(pest.plants)} plants` : "No pests seen"}
        </div>
      ) : lens === "pests" ? (
        <div className="mt-2 text-[11.5px] text-muted">{pest ? r.sum.pests.map((p) => `${p.kind} · ${formatNumber(p.plants)}`).join(" · ") : "Clear on the last pass"}</div>
      ) : null}
      <div className="mt-auto">{lens === "growth" ? <GrowthLegend g={r.growth} /> : <RipenessLegend crop={r.crop} stages={r.sum.stages} />}</div>
    </>
  );
}

function RowsSummary({ comps, lens }: { comps: CompInfo[]; lens: RowLens }) {
  const rows = comps.flatMap((c) => c.rows);
  const ready = sumDays(comps.map((c) => c.ready));
  const fruit = sumDays(comps.map((c) => c.fruit));
  const pestRows = comps.flatMap((c) => c.pestRows);
  const g = { behind: 0, on: 0, stretched: 0 };
  for (const c of comps) for (const k of GROWTH_KEYS) g[k] += c.growth[k];
  const plants = sumDays(GROWTH_KEYS.map((k) => g[k]));
  const sub: Record<RowLens, string> = { ripeness: "ripeness from the cameras", pests: "pests seen by the cameras", growth: "head height against target", yield: "kg per m² ripening in 7 days" };
  return (
    <>
      <Head title="Crop rows" sub={`${rows.length} rows · ${sub[lens]}`} />
      <div className="mt-3">
        <LensHero lens={lens} ready={ready} fruit={fruit} pestPlants={sumDays(comps.map((c) => c.pestPlants))} head={sumDays(rows.map((r) => r.head)) / Math.max(1, rows.length)} onTarget={pct(g.on, plants)} yld={sumDays(rows.map((r) => r.yield)) / Math.max(1, rows.length)} t />
      </div>
      {lens === "ripeness" ? (
        <div className={cn("mt-2 flex items-center gap-1.5 text-[11.5px]", pestRows.length ? "text-warn-ink" : "text-muted")}>
          <Bug className="size-3.5" />
          {pestRows.length ? `Pests seen in ${pestRows.length} ${pestRows.length === 1 ? "row" : "rows"}` : "No pests seen"}
        </div>
      ) : lens === "pests" ? (
        <div className="mt-2 text-[11.5px] text-muted">in {pestRows.length} of {rows.length} rows</div>
      ) : null}
      <div className="mt-auto">
        {lens === "growth" ? <GrowthLegend g={g} /> : lens === "ripeness" ? <RipenessLegend crop="TOMATO" /> : null}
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
function bedReading(sim: SimState, ids: string[], k: Metric["key"]): { id: string; m?: Metric } {
  const ms = ids.map((id) => ({ id, m: sim.assets[id].metrics[k] })).filter((x): x is { id: string; m: Metric } => !!x.m);
  if (!ms.length) return { id: ids[0] };
  const off = ms.filter((x) => metricTone(x.m) !== "ok").sort((a, b) => deviation(b.m) - deviation(a.m))[0];
  if (off) return off;
  return { id: ms[0].id, m: { ...ms[0].m, value: sumDays(ms.map((x) => x.m.value)) / ms.length } };
}

const Num = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn("text-[13px] leading-none font-[350] text-ink tabular", className)}>{children}</span>;

/**
 * The heat map's ramp, so a cell can wear the colour its reading paints on the
 * twin. Like the twin, each reading is painted against its own band: green on
 * target, blue at the low limit, red at the high limit.
 */
const HEAT_STOPS = ["#3b82c4", "#4fb3a9", "#5fbf6a", "#b7cf4a", "#e8b23a", "#e2683a", "#d43d33"];
function heatColor(heat: HeatMetric, m: Metric) {
  const t = Math.min(0.999, bandT(m.value, metricBand(m, heat))) * (HEAT_STOPS.length - 1);
  const i = Math.min(HEAT_STOPS.length - 2, Math.floor(t));
  return `color-mix(in srgb, ${HEAT_STOPS[i + 1]} ${Math.round((t - i) * 100)}%, ${HEAT_STOPS[i]})`;
}
const TOWER_HEAT: Partial<Record<HeatMetric, { label: string; unit: string; digits: number }>> = {
  ppfd: { label: "Light", unit: "µmol", digits: 0 },
  temp: { label: "Air", unit: "°C", digits: 1 },
  rh: { label: "Humidity", unit: "%", digits: 0 },
};
/** A tower's reading for the heat map: light is measured per tower, air temperature and humidity per room. */
const towerHeat = (sim: SimState, id: string, heat: HeatMetric): { id: string; m?: Metric } => {
  const a = sim.assets[id];
  return a.metrics[heat] ? { id, m: a.metrics[heat] } : { id: a.roomId ?? id, m: a.roomId ? sim.assets[a.roomId]?.metrics[heat] : undefined };
};

function TowersPage({ sim, focus }: { sim: SimState; focus: ZoneId | "SITE" }) {
  const groups = TOWER_GROUPS.filter((g) => (focus !== "V1" && focus !== "V2" ? true : g.room === focus));
  const hoveredId = useTwin((s) => s.hoveredId);
  const selectedId = useTwin((s) => s.selectedId);
  const towers = Object.values(sim.assets).filter((a) => a.kind === "TOWER");
  const pick = [hoveredId, selectedId].map((id) => (id ? sim.assets[id] : undefined)).find((a) => a?.kind === "TOWER");
  const beds = towerBeds(sim, groups);
  const bedTone = (b: Bed): DockTone => b.ids.map((id) => towerTone(id, sim)).sort((x, y) => TONE_RANK[x] - TONE_RANK[y])[0] ?? "idle";
  const batch = (b: Bed) => (b.batchId ? sim.batches[b.batchId] : undefined);
  // The heat map's metric becomes a column (and the cells' colour) while it is on.
  const rawHeat = useTwin((s) => s.layers.heat) as HeatMetric | null;
  const heat = rawHeat && TOWER_HEAT[rawHeat] ? rawHeat : null;
  const bedHeat = (b: Bed) => (heat ? (heat === "ppfd" ? bedReading(sim, b.ids, heat) : towerHeat(sim, b.ids[0], heat)) : { id: b.ids[0] });
  const heatCol: DockCol<Bed>[] = heat
    ? [
        {
          key: "heat",
          label: `${TOWER_HEAT[heat]!.label} ${TOWER_HEAT[heat]!.unit}`,
          w: "84px",
          align: "right",
          hot: true,
          hint: heat === "ppfd" ? "Measured at each tower" : "Measured per room",
          sort: (b) => bedHeat(b).m?.value ?? 0,
          cell: (b) => {
            const r = bedHeat(b);
            return (
              <span className="flex items-center gap-2">
                {r.m ? <span className="size-[8px] rounded-full" style={{ background: heatColor(heat, r.m) }} /> : null}
                <Num>
                  <PinVal id={r.id} m={r.m} digits={TOWER_HEAT[heat]!.digits} />
                </Num>
              </span>
            );
          },
        },
      ]
    : [];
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
              <MiniCell key={id} id={id} sim={sim} heat={heat} />
            ))}
          </span>
        </span>
      ),
    },
    {
      key: "batch",
      label: "Batch",
      w: "minmax(128px,1.7fr)",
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
      w: "minmax(90px,0.9fr)",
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
    ...heatCol,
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
      <Readout>{pick ? <TowerReadout id={pick.id} sim={sim} heat={heat} /> : <TowersSummary sim={sim} heat={heat} ids={towers.filter((t) => groups.some((g) => g.room === t.roomId)).map((t) => t.id)} />}</Readout>
      <DockTable rows={beds} cols={cols} rowId={(b) => b.ids.find((id) => towerTone(id, sim) === "warn" || towerTone(id, sim) === "crit") ?? b.ids[0]} rowTone={bedTone} maxParts={1} />
    </div>
  );
}

/** One tower in its line: filled by days grown in the crop's colour, ringed when it needs a look. */
function MiniCell({ id, sim, heat }: { id: string; sim: SimState; heat?: HeatMetric | null }) {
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
      {heat ? (
        (() => {
          const m = towerHeat(sim, id, heat).m;
          return m ? <span aria-hidden className="absolute inset-0 transition-colors duration-700" style={{ background: heatColor(heat, m) }} /> : null;
        })()
      ) : b ? (
        <span aria-hidden className="absolute inset-x-0 bottom-0 transition-[height] duration-700" style={{ height: `${(b.cycleDay / b.cycleDays) * 100}%`, background: color }} />
      ) : null}
    </button>
  );
}

function TowerReadout({ id, sim, heat }: { id: string; sim: SimState; heat?: HeatMetric | null }) {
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
        {heat ? <GaugeLine id={towerHeat(sim, id, heat).id} label={TOWER_HEAT[heat]!.label} unit={TOWER_HEAT[heat]!.unit} m={towerHeat(sim, id, heat).m} digits={TOWER_HEAT[heat]!.digits} /> : null}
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

function TowersSummary({ sim, ids, heat }: { sim: SimState; ids: string[]; heat: HeatMetric | null }) {
  const ts = ids.map((id) => sim.assets[id]);
  const growing = ts.filter((t) => t.batchId).length;
  const issues = ts.filter((t) => assetState(t, sim).tone === "warn" || assetState(t, sim).tone === "crit" || metricTone(t.metrics.ec) !== "ok" || metricTone(t.metrics.ph) !== "ok").length;
  const avg = (k: "ec" | "ph") => sumDays(ts.map((t) => t.metrics[k]?.value ?? 0)) / Math.max(1, ts.length);
  return (
    <>
      <Head title="Towers" sub={`a line per batch · cells show ${heat ? TOWER_HEAT[heat]!.label.toLowerCase() : "days grown"}`} />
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
        {!heat ? (
          <div className="flex items-baseline justify-between">
            <span className="text-muted">Average pH</span>
            <span className="text-ink tabular">{formatNumber(avg("ph"), 1)}</span>
          </div>
        ) : null}
        {heat ? (
          <div className="flex items-baseline justify-between">
            <span className="font-medium text-ink">Average {TOWER_HEAT[heat]!.label.toLowerCase()}</span>
            <span className="text-ink tabular">
              {formatNumber(sumDays(ts.map((t) => towerHeat(sim, t.id, heat).m?.value ?? 0)) / Math.max(1, ts.length), TOWER_HEAT[heat]!.digits)} <span className="text-faint">{TOWER_HEAT[heat]!.unit}</span>
            </span>
          </div>
        ) : null}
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
type ClimateRow = { key: Metric["key"]; label: string; unit: string; digits: number };
const CLIMATE_ROWS: ClimateRow[] = [
  { key: "temp", label: "Temperature", unit: "°C", digits: 1 },
  { key: "rh", label: "Humidity", unit: "%", digits: 0 },
  { key: "vpd", label: "VPD", unit: "kPa", digits: 2 },
  { key: "co2", label: "CO₂", unit: "ppm", digits: 0 },
  { key: "ppfd", label: "Light", unit: "µmol", digits: 0 },
];
/** What else the climate and fertigation computer tracks: plant, root zone, water, actuators. */
const SYSTEM_ROWS: ClimateRow[] = [
  { key: "leafTemp", label: "Leaf temp", unit: "°C", digits: 1 },
  { key: "irrTemp", label: "Irrigation line", unit: "°C", digits: 1 },
  { key: "waterTemp", label: "Root zone", unit: "°C", digits: 1 },
  { key: "ec", label: "Supply EC", unit: "mS", digits: 2 },
  { key: "ph", label: "Supply pH", unit: "", digits: 2 },
  { key: "drain", label: "Drain", unit: "%", digits: 0 },
  { key: "pipeTemp", label: "Heating pipe", unit: "°C", digits: 0 },
  { key: "vent", label: "Vents", unit: "%", digits: 0 },
  { key: "screen", label: "Screen", unit: "%", digits: 0 },
];
const HEAT_KEYS = new Set<string>(["temp", "rh", "vpd", "co2", "ppfd"]);

function ClimatePage({ sim }: { sim: SimState }) {
  // The metric the heat map paints is the row in bold; click a row to paint that one.
  const heat = useTwin((s) => s.layers.heat);
  const setTool = useTwin((s) => s.setToolSetting);
  // Air (what the heat map paints) or the systems behind it: root zone, water, pipes, vents, screens.
  const [view, setView] = useState<"air" | "systems">("air");
  const rows = view === "air" ? CLIMATE_ROWS : SYSTEM_ROWS;
  const tight = view === "systems";
  return (
    <div className="scroll-thin flex h-full min-w-0 gap-2.5 overflow-x-auto p-3.5">
      {/* labels, built like a column so they line up with the readings */}
      <div className="flex w-[100px] shrink-0 flex-col pt-2">
        <span className="text-[10.5px] leading-none text-transparent">.</span>
        <div className="mt-1 flex min-h-0 flex-1 flex-col pt-1.5 pb-1">
          <span data-tool-seg role="radiogroup" className="flex h-[22px] w-fit shrink-0 items-center gap-0.5 rounded-full p-0.5">
            {(["air", "systems"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={view === k} data-on={view === k || undefined} onClick={() => setView(k)} className="h-[18px] rounded-full px-2 text-[10.5px] leading-none whitespace-nowrap" title={k === "air" ? "Air: what the heat map paints" : "Leaf and root zone, irrigation water, heating pipes, vents and screens"}>
                {k === "air" ? "Air" : "Systems"}
              </button>
            ))}
          </span>
          {rows.map((r) =>
            HEAT_KEYS.has(r.key) ? (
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
            ) : (
              <span key={r.key} className="flex min-h-[15px] flex-1 items-center gap-1.5 text-left text-[11px] leading-none whitespace-nowrap">
                <span className="text-ink-2">{r.label}</span>
                <span className="text-[10px] text-faint">{r.unit}</span>
              </span>
            ),
          )}
        </div>
      </div>
      {CLIMATE_GROUPS.filter((g) => !tight || g.ids.some((id) => rows.some((r) => sim.assets[id]?.metrics[r.key]))).map((g) => (
        <div key={g.label} data-dock-group className="flex min-w-0 flex-col px-1.5 pt-2" style={{ flex: `${g.ids.length} 1 0`, minWidth: g.ids.length * 92 }}>
          <span className="truncate px-1.5 text-[10.5px] leading-none text-faint">{g.label}</span>
          <div className="mt-1 flex min-h-0 flex-1 gap-1">
            {g.ids.map((id) => (
              <ClimateColumn key={id} id={id} sim={sim} rows={rows} tight={tight} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ClimateColumn({ id, sim, rows, tight }: { id: string; sim: SimState; rows: ClimateRow[]; tight: boolean }) {
  const a = sim.assets[id];
  const { selected, hovered, props } = useAssetRow(id);
  // A click on a place in the twin lights up its rooms here; the dock stays on Climate.
  const inFocus = useTwin((s) => !!a && s.focus !== "SITE" && s.focus === a.zoneId);
  // The metric the heat map paints leads; the others step back.
  const heat = useTwin((s) => s.layers.heat) as HeatMetric | null;
  if (!a) return null;
  const st = assetState(a, sim);
  // Under the painted reading: the spread across this space's own sensors, lowest to highest.
  const spread = heat && !tight ? sourceSpread(sim, id, heat) : null;
  return (
    <button type="button" data-dock-cell data-on={selected || undefined} data-in={inFocus || undefined} data-hot={hovered || undefined} data-tone={st.tone === "warn" || st.tone === "crit" ? st.tone : undefined} {...props} title={`${a.name} · ${st.label}`} className="flex min-w-0 flex-1 flex-col rounded-[9px] px-1.5 pt-1.5 pb-1">
      <span className="flex h-[22px] shrink-0 items-center justify-between gap-1">
        <span className="truncate text-[12px] font-medium text-ink">{id}</span>
        {spread ? (
          <span className="truncate text-[9.5px] text-faint tabular" title={`${spread.n} sensors: ${formatNumber(spread.lo, HEAT_DIGITS[heat!])} to ${formatNumber(spread.hi, HEAT_DIGITS[heat!])} ${HEAT_INFO[heat!].unit}`}>
            ±{formatNumber((spread.hi - spread.lo) / 2, HEAT_DIGITS[heat!])}
          </span>
        ) : null}
        <StatusDot tone={st.tone} />
      </span>
      {rows.map((r) => {
        const m = a.metrics[r.key];
        if (tight)
          return (
            <span key={r.key} className="flex min-h-[15px] flex-1 items-center justify-center text-[12.5px] leading-none font-[350] text-ink">
              <PinVal id={id} m={m} digits={r.digits} />
            </span>
          );
        return (
          <span key={r.key} className={cn("flex min-h-[26px] flex-1 flex-col justify-center gap-[3px] transition-opacity duration-300", heat && heat !== r.key && "opacity-60")}>
            <span className={cn("flex items-center justify-center gap-1.5 text-[14px] leading-none text-ink", heat === r.key ? "font-medium" : "font-[350]")}>
              {heat === r.key && m ? <span className="size-[7px] shrink-0 rounded-full" style={{ background: heatColor(heat, m) }} /> : null}
              <PinVal id={id} m={m} digits={r.digits} />
            </span>
            {m ? <BandGauge m={m} className="w-full" /> : null}
          </span>
        );
      })}
    </button>
  );
}

const HEAT_DIGITS: Record<HeatMetric, number> = { temp: 1, rh: 0, vpd: 2, co2: 0, ppfd: 0 };

/** Lowest and highest of the sensors that report into one asset (a room, compartment or chamber). */
function sourceSpread(sim: SimState, id: string, heat: HeatMetric) {
  const sn = CLIMATE_SENSORS.find((x) => x.source === id);
  if (!sn) return null;
  const list = sensorReadings(sim, sn.region, heat)?.filter((x) => x.sensor.source === id);
  if (!list?.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const r of list) {
    lo = Math.min(lo, r.value);
    hi = Math.max(hi, r.value);
  }
  return { lo, hi, n: list.length };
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
  // Eight tanks: two rows of four fit the dock without scrolling sideways.
  return (
    <div className="scroll-thin grid h-full auto-rows-fr grid-cols-[repeat(auto-fill,minmax(212px,1fr))] gap-2.5 overflow-y-auto p-3.5">
      {TANKS.map((t) => {
        const a = sim.assets[t.id];
        if (!a) return null;
        const st = assetState(a, sim);
        const lvl = a.metrics.level?.value ?? 0;
        const days = a.detail?.daysLeft as number | undefined;
        const low = days !== undefined && days < 3;
        return (
          <DockCard key={t.id} id={t.id} tone={st.tone} className="min-h-[76px] flex-row gap-3 py-2.5 pr-3 pl-2.5">
            <span data-vessel className="relative w-[22px] shrink-0 overflow-hidden rounded-[7px]">
              <span className="absolute inset-x-0 bottom-0 transition-[height] duration-700" style={{ height: `${lvl}%`, background: `linear-gradient(180deg, ${liquidColor[t.role]}, color-mix(in srgb, ${liquidColor[t.role]} 72%, #000))` }}>
                <span className="absolute inset-x-0 top-0 h-px bg-white/60" />
              </span>
              {[25, 50, 75].map((q) => (
                <span key={q} className="absolute right-0 h-px w-[6px] bg-current opacity-25" style={{ bottom: `${q}%` }} />
              ))}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[12.5px] leading-tight font-medium text-ink" title={t.name}>
                  {t.id}
                </span>
                <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{t.name.split(" · ")[0]}</span>
                {st.tone === "ok" ? <StatusDot tone="ok" /> : <StatusTag {...st} />}
              </span>
              <span className="mt-auto flex items-baseline gap-2">
                <span className="flex items-baseline gap-0.5">
                  <span className="text-[24px] leading-none font-[300] tracking-[-0.035em] text-ink [font-family:var(--lk-num,inherit)]">
                    <PinVal id={t.id} m={a.metrics.level} digits={0} />
                  </span>
                  <span className="text-[11px] text-muted">%</span>
                </span>
                {days !== undefined ? <span className={cn("text-[11.5px] whitespace-nowrap", low ? "font-medium text-warn-ink" : "text-muted")}>{formatNumber(days, 1)} days left</span> : null}
              </span>
              <span className="mt-1 truncate text-[11px] leading-tight text-muted" title={a.activity}>
                {t.role === "heat" ? <Zap className="mr-1 inline size-3" /> : null}
                {a.activity}
              </span>
            </span>
          </DockCard>
        );
      })}
    </div>
  );
}
