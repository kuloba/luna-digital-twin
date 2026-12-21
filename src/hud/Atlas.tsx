import { AnimatePresence, motion } from "motion/react";
import { BadgeCheck, Bot, ChevronDown, Columns3, Cylinder, Eye, EyeOff, Layers, Orbit, PanelLeftClose, Rows3, ArrowUp, Sparkles, Sprout, Thermometer, Truck, Wheat, Cog } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { CUCUMBER_STAGES, RIPENESS_STAGES, rowYield, summarise } from "@/sim/cv";
import { bandT, HEAT_RAMP_CSS, HEAT_STOPS, metricBand } from "@/sim/climate-field";
import type { HeatMetric } from "@/sim/tools";
import { cropColor, liquidColor } from "@/lib/theme";
import { TANKS, ZONES } from "@/sim/layout";
import { twin, useTwin, type CvLens } from "@/sim/store";
import type { Metric, SimState, ZoneId } from "@/sim/types";
import { useXray } from "@/sim/xray";
import { cameraNav } from "@/scene/navigation";
import { assetState, type DockTone } from "./dock-kit";
import { forecastTotals, kgShort, useForecast } from "./Forecast";
import type { TabKey } from "./ZoneTable";
import { useInsight } from "./AskBar";
import { askLuna } from "./luna-chat";
import { setPrimaryComposer } from "./PanelAsk";
import { ATLAS_FOCI, ATLAS_MODES, ATLAS_W, focusOf, useAtlasUi, type AtlasFocus, type AtlasMode } from "./atlas-ui";

/**
 * Atlas: the dock's pages as a layers panel on the left (one simple list per page, a row per thing,
 * an eye that isolates it in the twin) and the pages grouped into three modes in one pill at the
 * foot of the canvas, after the reference's Systems list and its Body · Separate · Orbit pill.
 */

const TAB: Record<TabKey, { label: string; icon: (c?: string) => ReactNode }> = {
  rows: { label: "Rows", icon: (c) => <Rows3 className={c} /> },
  towers: { label: "Towers", icon: (c) => <Columns3 className={c} /> },
  forecast: { label: "Harvest", icon: (c) => <Wheat className={c} /> },
  climate: { label: "Climate", icon: (c) => <Thermometer className={c} /> },
  tanks: { label: "Tanks", icon: (c) => <Cylinder className={c} /> },
  robots: { label: "Robots", icon: (c) => <Bot className={c} /> },
  quality: { label: "Line & QA", icon: (c) => <BadgeCheck className={c} /> },
  dispatch: { label: "Dispatch", icon: (c) => <Truck className={c} /> },
};

const MODE_ICON: Record<AtlasMode, ReactNode> = {
  crop: <Sprout className="size-4" />,
  climate: <Thermometer className="size-4" />,
  ops: <Cog className="size-4" />,
};

interface Item {
  id: string;
  name: string;
  /** The second line: the few facts the dock's table had in its columns. */
  sub?: string;
  value: string;
  tone: DockTone;
  group?: string;
  /** A thin share bar under the name (ripeness by stage). */
  bar?: { v: number; c: string }[];
  /** A 0–1 fill (tank level, battery, truck load, days grown) and its colour. */
  meter?: { v: number; c?: string };
  /** A colour chip before the name (crop, liquid). */
  swatch?: string;
}

const val = (m: Metric | undefined, digits = 0, unit = "") => (m ? `${formatNumber(m.value, digits)}${unit}` : "—");
const needsLook = (t: DockTone) => t === "warn" || t === "crit";
const crop = (c: "TOMATO" | "CUCUMBER") => (c === "TOMATO" ? "Tomato" : "Cucumber");
const sumN = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const AMR_STATE: Record<string, string> = { TRANSPORTING: "Moving trays", RETURNING: "Returning", IDLE: "Idle", CHARGING: "Charging", LOADING: "Loading" };

/** One list per dock page: the same things the page shows, as plain rows with their essentials. */
const HEAD_TARGET = 3.15;
const GROWTH_COLOR = { behind: "#5b8fd6", on: "#3f9a56", stretched: "#d9a43c" } as const;
const YIELD_LO = 0.5;
const YIELD_HI = 1.7;
const pestColor = (kind?: string) => (kind === "Botrytis" ? "#dc4a3d" : "#e59b1a");

/** The heat map's colour for a reading against its own band, as the twin paints it. */
function heatColor(heat: HeatMetric, m: Metric) {
  const t = Math.min(0.999, bandT(m.value, metricBand(m, heat))) * (HEAT_STOPS.length - 1);
  const k = Math.min(HEAT_STOPS.length - 2, Math.floor(t));
  return `color-mix(in srgb, ${HEAT_STOPS[k + 1]} ${Math.round((t - k) * 100)}%, ${HEAT_STOPS[k]})`;
}
const HEAT_FMT: Record<HeatMetric, { digits: number; unit: string; label: string }> = {
  temp: { digits: 1, unit: "°C", label: "Air" },
  rh: { digits: 0, unit: "%", label: "RH" },
  vpd: { digits: 2, unit: " kPa", label: "VPD" },
  co2: { digits: 0, unit: " ppm", label: "CO₂" },
  ppfd: { digits: 0, unit: " µmol", label: "Light" },
};
const isHeat = (f?: AtlasFocus): f is HeatMetric => f === "temp" || f === "rh" || f === "vpd" || f === "co2" || f === "ppfd";

/** One list per dock page: the same things the page shows, as plain rows with what the focus asks for. */
function useItems(tab: TabKey, sim: SimState, focus?: AtlasFocus): Item[] {
  const forecast = useForecast(["G1", "G2", "G3"]);
  const cv = sim.cv;
  const rowFacts = useMemo(
    () =>
      Object.values(cv).flatMap((comp) =>
        comp.rows.map((r) => {
          const plants = r.plantIds.map((p) => comp.plants[p]);
          const s = summarise(plants, comp.crop);
          const growth = { behind: 0, on: 0, stretched: 0 };
          for (const p of plants) {
            const d = p.seen.height - HEAD_TARGET;
            growth[d < -0.08 ? "behind" : d > 0.1 ? "stretched" : "on"]++;
          }
          return { r, comp, s, growth, head: sumN(plants.map((p) => p.seen.height)) / Math.max(1, plants.length), yld: rowYield(comp, r), n: plants.length };
        }),
      ),
    [cv],
  );
  const rows = rowFacts.map(({ r, comp, s, growth, head, yld, n }): Item => {
    const pest = s.pests[0];
    const pestTone: DockTone = pest ? (pest.kind === "Botrytis" ? "crit" : "warn") : "ok";
    const base = { id: r.id, name: `Row ${r.id.split("-R")[1]}`, group: `${comp.id} · ${crop(comp.crop)}` };
    if (focus === "yield") {
      const t = Math.max(0, Math.min(1, (yld - YIELD_LO) / (YIELD_HI - YIELD_LO)));
      return { ...base, value: `${formatNumber(yld, 2)} kg/m²`, sub: `${kgShort(s.readyKg7d)} ready in 7 days`, tone: yld < YIELD_LO ? "warn" : "ok", meter: { v: t, c: "#1f8a4c" } };
    }
    if (focus === "pests") return { ...base, value: pest ? pest.kind : "Clear", sub: pest ? `${formatNumber(s.pestPlants)} of ${n} plants flagged · ${formatAgo(s.lastScan)}` : `Scanned ${formatAgo(s.lastScan)}`, tone: pestTone, swatch: pest ? pestColor(pest.kind) : undefined };
    if (focus === "growth") {
      const off = growth.behind > growth.stretched ? "behind" : "stretched";
      return {
        ...base,
        value: `${formatNumber(head, 2)} m`,
        sub: `${Math.round((growth.on / Math.max(1, n)) * 100)}% on target${growth[off] ? ` · ${growth[off]} ${off}` : ""}`,
        tone: growth.on / Math.max(1, n) < 0.6 ? "warn" : "ok",
        bar: (["behind", "on", "stretched"] as const).map((k) => ({ v: growth[k], c: GROWTH_COLOR[k] })),
      };
    }
    const stages = comp.crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
    return { ...base, value: `${kgShort(s.readyKg7d)} ready`, sub: `${formatNumber(s.fruits)} fruit · ${pest ? `${pest.kind}` : "no pests"} · ${formatAgo(s.lastScan)}`, tone: pestTone, bar: stages.map((st, k) => ({ v: s.stages[k], c: st.color })) };
  });
  switch (tab) {
    case "rows":
      return rows;
    case "forecast": {
      const t = forecastTotals(forecast);
      const wk = (d: number[], a: number, b: number) => sumN(d.slice(a, b));
      return [
        ...forecast.map((s) => ({
          id: s.id,
          name: `${s.id} · ${crop(s.crop)}`,
          sub: `Now ${kgShort(s.fc.readyNowKg)} · week 2 ${kgShort(wk(s.fc.days, 7, 14))}`,
          value: kgShort(wk(s.fc.days, 0, 7)),
          tone: "ok" as DockTone,
          group: "Ripening this week",
          swatch: cropColor[s.crop].accent ?? cropColor[s.crop].leaf,
        })),
        { id: "GH", name: "Whole glasshouse", sub: `Now ${kgShort(t.now)} · week 2 ${kgShort(t.week2)}`, value: kgShort(t.week1), tone: "ok" as DockTone, group: "Ripening this week" },
      ];
    }
    case "towers":
      return Object.values(sim.assets)
        .filter((a) => a.kind === "TOWER")
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((a) => {
          const b = a.batchId ? sim.batches[a.batchId] : undefined;
          if (isHeat(focus)) {
            // light is measured per tower, air and humidity per room
            const m = a.metrics[focus] ?? (a.roomId ? sim.assets[a.roomId]?.metrics[focus] : undefined);
            const f = HEAT_FMT[focus];
            return { id: a.id, name: `Tower ${a.id}`, sub: b ? `${b.id} · day ${b.cycleDay}/${b.cycleDays}` : a.activity, value: val(m, f.digits, f.unit), tone: m && (m.value < m.low || m.value > m.high) ? ("warn" as DockTone) : assetState(a, sim).tone, group: a.roomId === "V2" || a.zoneId === "V2" ? "Grow room V2" : "Grow room V1", swatch: m ? heatColor(focus, m) : undefined };
          }
          return {
            id: a.id,
            name: `Tower ${a.id}`,
            sub: b ? `${b.id} · ${a.activity}` : a.activity,
            value: b ? `Day ${b.cycleDay}/${b.cycleDays}` : "Empty",
            tone: assetState(a, sim).tone,
            group: a.roomId === "V2" || a.zoneId === "V2" ? "Grow room V2" : "Grow room V1",
            meter: b ? { v: b.cycleDay / Math.max(1, b.cycleDays), c: cropColor[b.cropType].accent ?? cropColor[b.cropType].leaf } : undefined,
          };
        });
    case "climate": {
      const heat: HeatMetric = isHeat(focus) ? focus : "temp";
      const groups = [
        { label: "Vertical farm", ids: ["V1", "V2"] },
        { label: "Glasshouse", ids: ["G1", "G2", "G3"] },
        { label: "Germination", ids: ["GERM-01", "GERM-02", "GERM-03"] },
        { label: "Cold rooms", ids: ["CR-1", "CR-2"] },
      ];
      return groups.flatMap((g) =>
        g.ids
          .map((id) => sim.assets[id])
          .filter(Boolean)
          .map((a) => ({
            id: a.id,
            name: a.name.split(" · ").pop() ?? a.id,
            sub: (["temp", "rh", "vpd", "co2"] as HeatMetric[]).filter((k) => k !== heat && a.metrics[k]).map((k) => `${HEAT_FMT[k].label} ${val(a.metrics[k], HEAT_FMT[k].digits, k === "temp" ? "°" : k === "rh" ? "%" : "")}`).join(" · ") || a.activity,
            value: val(a.metrics[heat], HEAT_FMT[heat].digits, HEAT_FMT[heat].unit),
            tone: assetState(a, sim).tone,
            group: g.label,
            swatch: a.metrics[heat] ? heatColor(heat, a.metrics[heat]!) : undefined,
          })),
      );
    }
    case "tanks":
      return TANKS.map((t) => ({ t, a: sim.assets[t.id] }))
        .filter((x) => x.a)
        .map(({ t, a }) => {
          const days = a.detail?.daysLeft as number | undefined;
          return {
            id: a.id,
            name: a.name.split(" · ")[0],
            sub: [a.name.split(" · ")[1], days !== undefined && `${formatNumber(days, 1)} days left`].filter(Boolean).join(" · ") || a.activity,
            value: val(a.metrics.level, 0, "%"),
            tone: days !== undefined && days < 3 && !needsLook(assetState(a, sim).tone) ? ("warn" as DockTone) : assetState(a, sim).tone,
            meter: { v: (a.metrics.level?.value ?? 0) / 100, c: liquidColor[t.role] },
          };
        });
    case "robots":
      return Object.values(sim.amrs).map((r) => {
        const a = sim.assets[r.id];
        const bat = a.metrics.battery?.value ?? 0;
        const st = assetState(a, sim);
        const low = bat < 25 && r.state !== "CHARGING";
        const done = r.mission ? Math.round((r.travelled / r.mission.length) * 100) : undefined;
        return {
          id: r.id,
          name: a.name,
          sub: `${AMR_STATE[r.state] ?? a.activity}${done !== undefined ? ` · mission ${done}%` : ""}`,
          value: `${formatNumber(bat)}%`,
          tone: low && !needsLook(st.tone) ? "warn" : st.tone,
          meter: { v: bat / 100, c: low ? "var(--color-warn)" : "var(--color-ok)" },
        };
      });
    case "quality":
      return ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"]
        .map((id) => sim.assets[id])
        .filter(Boolean)
        .map((a) => ({
          id: a.id,
          name: a.name,
          sub: [a.activity, a.metrics.rejectRate && `reject ${val(a.metrics.rejectRate, 1, "%")}`, a.metrics.passRate && a.metrics.throughput && `${val(a.metrics.throughput)}/h`].filter(Boolean).join(" · "),
          value: a.metrics.passRate ? `${val(a.metrics.passRate, 1, "%")} pass` : a.metrics.throughput ? `${val(a.metrics.throughput)}/h` : val(a.metrics.load, 0, "%"),
          tone: assetState(a, sim).tone,
        }));
    case "dispatch":
      return [
        ...["TRK-1", "TRK-2", "TRK-3"]
          .map((id) => sim.assets[id])
          .filter(Boolean)
          .map((a) => ({
            id: a.id,
            name: a.id.replace("TRK-", "Truck "),
            sub: String(a.detail?.destination ?? a.activity).split(" · ").slice(0, 2).join(" · "),
            value: `${val(a.metrics.load, 0, "%")} full`,
            tone: assetState(a, sim).tone,
            group: "Trucks",
            meter: { v: (a.metrics.load?.value ?? 0) / 100 },
          })),
        ...["CR-1", "CR-2"]
          .map((id) => sim.assets[id])
          .filter(Boolean)
          .map((a) => ({ id: a.id, name: a.name.split(" · ").pop() ?? a.id, sub: `Humidity ${val(a.metrics.rh, 0, "%")} · ${a.activity}`, value: val(a.metrics.temp, 1, "°C"), tone: assetState(a, sim).tone, group: "Cold rooms" })),
      ];
  }
}

const TONE_ICON: Record<DockTone, string> = { ok: "text-muted", idle: "text-faint", info: "text-muted", warn: "text-warn", crit: "text-crit" };

/**
 * The twin follows the list and its focus, as the dock's tools do: rows open crop vision on the
 * focus's lens, harvest on yield; towers and climate paint the heat map with the focus's metric.
 */
function stageTwin(tab: TabKey, focus?: AtlasFocus) {
  const st = twin();
  const lens = tab === "rows" && focus && !isHeat(focus) && focus !== "days" ? (focus as CvLens) : tab === "forecast" ? "yield" : undefined;
  if (lens) {
    if (st.focus !== "GH") st.flyToZone("GH");
    st.setCvLens(lens);
  } else if (st.cropVision) st.setCropVision(false);
  const heat = (tab === "climate" || tab === "towers") && isHeat(focus) ? focus : null;
  if (st.layers.heat !== heat) st.setLayer("heat", heat);
}

export function AtlasPanel() {
  const open = useAtlasUi((s) => s.open);
  const mode = useAtlasUi((s) => s.mode);
  const tabByMode = useAtlasUi((s) => s.tab);
  const setOpen = useAtlasUi((s) => s.setOpen);
  const setTab = useAtlasUi((s) => s.setTab);
  const setFocus = useAtlasUi((s) => s.setFocus);
  const focusByTab = useAtlasUi((s) => s.focus);
  const tab = tabByMode[mode];
  const focus = focusOf(tab, focusByTab);
  const foci = ATLAS_FOCI[tab];
  const sim = useTwin((s) => s.sim);
  const items = useItems(tab, sim, focus);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const shown = onlyIssues ? items.filter((i) => needsLook(i.tone)) : items;
  const issues = items.filter((i) => needsLook(i.tone)).length;
  const xray = useXray((s) => s.mode);
  const selectedId = useTwin((s) => s.selectedId);
  const tabs = ATLAS_MODES.find((m) => m.id === mode)!.tabs;
  if (!open) {
    return (
      <button type="button" data-atlas-reopen aria-label="Show the layers panel" title="Show the layers panel" onClick={() => setOpen(true)} style={{ top: "calc(84px + var(--tl-h, 0px))" }} className="pointer-events-auto absolute left-4 z-20 flex h-10 items-center gap-2 rounded-[12px] px-3 text-[13px] font-medium text-ink panel">
        <Layers className="size-4" />
        {TAB[tab].label}
      </button>
    );
  }
  let lastGroup: string | undefined;
  return (
    <aside data-atlas-panel data-hud className="pointer-events-auto absolute left-4 z-20 flex max-h-[calc(100%-var(--tl-h,0px)-100px)] flex-col overflow-hidden panel" style={{ width: ATLAS_W, top: "calc(84px + var(--tl-h, 0px))" }}>
      <div className="flex items-center gap-2 px-4 pt-4">
        <PlacePicker />
        <button type="button" aria-label="Hide the layers panel" title="Hide the layers panel" onClick={() => setOpen(false)} className="ml-auto grid size-8 place-items-center rounded-[8px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
          <PanelLeftClose className="size-4" />
        </button>
      </div>
      <div role="tablist" aria-label="Lists" className="mt-3 flex items-end gap-5 border-b border-line px-4">
        {tabs.map((t) => {
          const on = t === tab;
          return (
            <button key={t} type="button" role="tab" aria-selected={on} onClick={() => (setTab(t), stageTwin(t, focusOf(t, focusByTab)))} data-atlas-tab className={cn("relative flex items-center gap-1.5 pb-2.5 text-[13.5px] transition-colors", on ? "font-semibold text-ink" : "text-muted hover:text-ink")}>
              {TAB[t].label}
              <TabCount tab={t} sim={sim} />
              {on ? <span aria-hidden data-atlas-underline className="absolute inset-x-0 -bottom-px h-[2px] rounded-full" /> : null}
            </button>
          );
        })}
      </div>
      {/* The focus: what the list and the twin read, after crop vision's lens strip. */}
      {foci ? (
        <div role="radiogroup" aria-label="Focus" className="mx-4 mt-3 flex rounded-[10px] bg-panel-3 p-0.5">
          {foci.map((f) => {
            const on = f.id === focus;
            return (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => (setFocus(tab, f.id), stageTwin(tab, f.id))}
                className={cn("h-8 flex-1 rounded-[8px] text-[12.5px] transition-colors", on ? "bg-panel font-medium text-ink shadow-[0_1px_2px_rgb(15_18_16/0.1),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink")}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="flex min-h-9 items-center gap-2 px-4 pt-2.5 pb-1">
        <Legend tab={tab} focus={focus} />
        <button
          type="button"
          aria-pressed={onlyIssues}
          disabled={!issues && !onlyIssues}
          onClick={() => setOnlyIssues(!onlyIssues)}
          title={onlyIssues ? "Show everything" : "Show only what needs a look"}
          className={cn("ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition-colors disabled:opacity-40", onlyIssues ? "bg-solid text-on-solid" : "bg-panel-3 text-ink-2 enabled:hover:text-ink")}
        >
          <span className={cn("size-1.5 rounded-full", issues ? "bg-warn" : "bg-faint")} />
          {issues} to look at
        </button>
        <button
          type="button"
          aria-label={xray ? "Show everything again" : "Nothing isolated"}
          title={xray ? "Show everything again (Esc)" : "Everything is showing"}
          disabled={!xray}
          onClick={() => useXray.getState().set(null)}
          className="grid size-7 shrink-0 place-items-center rounded-[8px] text-muted transition-colors enabled:hover:bg-panel-3 enabled:hover:text-ink disabled:opacity-40"
        >
          <EyeOff className="size-4" />
        </button>
      </div>
      <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {shown.map((it) => {
          const head = it.group && it.group !== lastGroup ? it.group : undefined;
          lastGroup = it.group;
          const selected = selectedId === it.id;
          const isolated = selected && xray === "isolate";
          // While one row is isolated, the others read as switched off, as in the reference.
          const off = xray === "isolate" && !selected;
          return (
            <li key={it.id}>
              {head ? <div className="px-2 pt-3 pb-1 text-[11px] font-medium text-faint">{head}</div> : null}
              <div data-atlas-row data-on={selected || undefined} className={cn("group flex items-center gap-3 rounded-[10px] px-2 py-2 transition-colors hover:bg-panel-3", selected && "bg-select-soft")}>
                <button type="button" onClick={() => twin().select(it.id, { fly: true })} onMouseEnter={() => twin().hover(it.id)} onMouseLeave={() => twin().hover(undefined)} className={cn("flex min-w-0 flex-1 items-start gap-3 text-left", off && "opacity-55")}>
                  <span className={cn("mt-[1px] shrink-0", TONE_ICON[it.tone])}>{TAB[tab].icon("size-[17px]")}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex min-w-0 items-baseline gap-2">
                      {it.swatch ? <span aria-hidden className="size-2 shrink-0 self-center rounded-[3px]" style={{ background: it.swatch }} /> : null}
                      <span className="min-w-0 flex-1 truncate text-[14px] leading-tight text-ink">{it.name}</span>
                      <span className={cn("shrink-0 font-mono text-[11.5px] leading-tight tabular", needsLook(it.tone) ? (it.tone === "crit" ? "text-crit" : "text-warn-ink") : "text-ink-2")}>{it.value}</span>
                    </span>
                    {it.bar ? <ShareBar parts={it.bar} /> : it.meter ? <MeterBar v={it.meter.v} c={it.meter.c} /> : null}
                    {it.sub ? <span className={cn("truncate text-[11.5px] leading-tight", needsLook(it.tone) ? "text-warn-ink" : "text-muted")}>{it.sub}</span> : null}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={isolated ? `Show everything again` : `Isolate ${it.name}`}
                  title={isolated ? "Show everything again" : `Isolate ${it.name}`}
                  onClick={() => {
                    if (isolated) return useXray.getState().set(null);
                    twin().select(it.id, { fly: true });
                    useXray.getState().set("isolate");
                  }}
                  className={cn("grid size-7 shrink-0 place-items-center rounded-[7px] transition-colors hover:bg-panel-4", isolated ? "text-ink" : "text-muted")}
                >
                  {off ? <EyeOff className="size-[17px]" /> : <Eye className="size-[17px]" />}
                </button>
              </div>
            </li>
          );
        })}
        {shown.length ? null : <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing needs a look here.</li>}
      </ul>
      <div className="flex items-center gap-1 border-t border-line px-3 py-2.5 text-[12.5px] text-muted">
        <span className="mr-auto pl-1 tabular">{formatNumber(shown.length)} shown</span>
        <button
          type="button"
          onClick={() => {
            setOnlyIssues(false);
            useXray.getState().set(null);
            twin().select(undefined);
          }}
          className="rounded-[6px] px-1.5 py-1 font-medium text-select-ink hover:underline"
        >
          Reset
        </button>
      </div>
    </aside>
  );
}

function ShareBar({ parts }: { parts: { v: number; c: string }[] }) {
  const total = sumN(parts.map((p) => p.v)) || 1;
  return (
    <span aria-hidden className="flex h-[5px] w-full overflow-hidden rounded-full bg-panel-3">
      {parts.map((p, i) => (p.v ? <span key={i} style={{ width: `${(p.v / total) * 100}%`, background: p.c }} /> : null))}
    </span>
  );
}

function MeterBar({ v, c }: { v: number; c?: string }) {
  return (
    <span aria-hidden className="relative h-[5px] w-full overflow-hidden rounded-full bg-panel-3">
      <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: c ?? "var(--color-ink-2)" }} />
    </span>
  );
}

function TabCount({ tab, sim }: { tab: TabKey; sim: SimState }) {
  // How many rows the list holds, counted without building it.
  const n =
    tab === "rows" ? sumN(Object.values(sim.cv).map((c) => c.rows.length))
    : tab === "forecast" ? 4
    : tab === "towers" ? Object.values(sim.assets).filter((a) => a.kind === "TOWER").length
    : tab === "climate" ? ["V1", "V2", "G1", "G2", "G3", "GERM-01", "GERM-02", "GERM-03", "CR-1", "CR-2"].filter((id) => sim.assets[id]).length
    : tab === "tanks" ? TANKS.filter((t) => sim.assets[t.id]).length
    : tab === "robots" ? Object.keys(sim.amrs).length
    : tab === "quality" ? ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"].filter((id) => sim.assets[id]).length
    : ["TRK-1", "TRK-2", "TRK-3", "CR-1", "CR-2"].filter((id) => sim.assets[id]).length;
  return <span className="rounded-[5px] bg-panel-3 px-1.5 py-px font-mono text-[10.5px] font-normal text-muted tabular">{n}</span>;
}

/** "Place" and the zone the twin is on, like the reference's topic picker. */
function PlacePicker() {
  const focus = useTwin((s) => s.focus);
  return (
    <label className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px]">
      <span className="shrink-0 text-muted">Place</span>
      <span className="relative flex h-9 min-w-0 flex-1 items-center rounded-[10px] border border-line-2 bg-panel pr-8 pl-3 text-ink">
        <select aria-label="Place" value={focus} onChange={(e) => twin().flyToZone(e.target.value as ZoneId | "SITE")} className="absolute inset-0 cursor-pointer appearance-none opacity-0">
          <option value="SITE">Whole campus</option>
          {ZONES.map((z) => (
            <option key={z.id} value={z.id}>
              {z.short}
            </option>
          ))}
        </select>
        <span className="truncate">{focus === "SITE" ? "Whole campus" : (ZONES.find((z) => z.id === focus)?.short ?? focus)}</span>
        <ChevronDown className="pointer-events-none absolute right-2.5 size-4 text-muted" />
      </span>
    </label>
  );
}

/**
 * Luna's input at the foot of the canvas: one card, the question on top (with the subject it is about),
 * the modes (Crop · Climate · Operations) and the camera beneath. ⌘K, / and the top bar's search land here.
 */
export function AtlasModes() {
  const mode = useAtlasUi((s) => s.mode);
  const open = useAtlasUi((s) => s.open);
  const tabByMode = useAtlasUi((s) => s.tab);
  const setMode = useAtlasUi((s) => s.setMode);
  const ins = useInsight();
  const [q, setQ] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLFormElement>(null);

  useEffect(() => {
    setPrimaryComposer((seed) => {
      setQ(seed);
      requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    });
    return () => setPrimaryComposer(null);
  }, []);

  const ask = (text: string) => {
    const t = text.trim();
    if (!t) return;
    askLuna(t);
    setQ("");
    input.current?.blur();
  };
  const suggest = !q.trim();
  // One suggestion at a time; it turns over by itself every few seconds while the field is empty
  // (resting on it with the pointer holds it), and Tab steps it.
  const prompts = ins.prompts;
  const [nth, setNth] = useState(0);
  const [hold, setHold] = useState(false);
  const pick = prompts.length ? prompts[nth % prompts.length] : undefined;
  useEffect(() => {
    if (hold || !suggest || prompts.length < 2) return;
    const id = window.setInterval(() => setNth((n) => n + 1), 4000);
    return () => window.clearInterval(id);
  }, [hold, suggest, prompts.length, nth]);
  useEffect(() => setNth(0), [ins.tag]);

  return (
    <div data-atlas-modes className="pointer-events-none absolute bottom-[calc(var(--tb)+16px)] z-20 flex justify-center px-3" style={{ left: open ? ATLAS_W + 16 : 0, right: "var(--atlas-rail-r, 420px)" }}>
      <div data-atlas-ask data-focused={focused || undefined} className="relative w-full max-w-[620px]">
      <span aria-hidden data-atlas-glow />
      <form
        ref={card}
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          if (!card.current?.contains(e.relatedTarget as Node)) setFocused(false);
        }}
        data-atlas-card
        className="pointer-events-auto relative w-full p-1.5 panel"
      >
        <div data-atlas-field className="flex h-12 items-center gap-2 rounded-[13px] pr-1.5 pl-1.5">
          <span title={ins.text} className="flex h-8 max-w-[38%] shrink-0 items-center gap-1.5 rounded-[9px] bg-panel px-2.5 text-[12.5px] font-medium text-ink shadow-[0_0_0_1px_rgb(17_20_18/0.08)]">
            <Sparkles className="size-3.5 shrink-0 text-[color:var(--atlas-mark)]" />
            <span className="truncate">{ins.tag}</span>
          </span>
          {/* Empty, the field reads as one sentence: "Ask Luna  When to pick it?" with one suggestion at a time.
              Click it (or Enter) to ask it; Tab shows the next; typing replaces it. */}
          <div className="relative h-full min-w-0 flex-1">
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQ("");
                  e.currentTarget.blur();
                } else if (suggest && pick && e.key === "Enter") {
                  e.preventDefault();
                  ask(pick.prompt);
                } else if (suggest && prompts.length > 1 && e.key === "Tab" && !e.shiftKey) {
                  e.preventDefault();
                  setNth((n) => n + 1);
                }
              }}
              aria-label={pick ? `Ask Luna, for example: ${pick.label}` : "Ask Luna"}
              className="absolute inset-0 size-full bg-transparent text-[14.5px] text-ink outline-none"
            />
            {suggest ? (
              <div data-atlas-prompts className="pointer-events-none absolute inset-0 flex items-center gap-1.5 text-[14.5px] whitespace-nowrap">
                <span className="text-muted">Ask Luna</span>
                {pick ? (
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.button
                      key={pick.label}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => ask(pick.prompt)}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2 }}
                      title="Ask this"
                      onPointerEnter={() => setHold(true)}
                      onPointerLeave={() => setHold(false)}
                      className="pointer-events-auto -ml-1 h-7 min-w-0 truncate rounded-[8px] px-1.5 text-ink-2 transition-colors hover:bg-panel hover:text-ink"
                    >
                      {pick.label}
                    </motion.button>
                  </AnimatePresence>
                ) : null}
                {pick && focused && prompts.length > 1 ? <kbd className="rounded-[5px] border border-line px-1 font-sans text-[10.5px] leading-4 text-muted">Tab</kbd> : null}
              </div>
            ) : null}
          </div>
          <button type="submit" aria-label="Ask" disabled={!q.trim()} className="grid size-9 shrink-0 place-items-center rounded-full bg-ink text-panel transition-opacity disabled:opacity-25">
            <ArrowUp className="size-4" />
          </button>
        </div>
        <div className="mt-1 flex items-center gap-0.5" role="tablist" aria-label="Modes">
          {ATLAS_MODES.map((m) => {
            const on = m.id === mode && open;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => {
                  setMode(m.id);
                  stageTwin(tabByMode[m.id], focusOf(tabByMode[m.id], useAtlasUi.getState().focus));
                }}
                className={cn("flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-medium transition-colors", on ? "bg-panel-3 text-ink" : "text-ink-2 hover:text-ink")}
              >
                {MODE_ICON[m.id]}
                {m.label}
              </button>
            );
          })}
          <span className="ml-auto" />
          <CameraMenu />
        </div>
      </form>
      </div>
    </div>
  );
}

/** What the colours on the twin (and in the rows) mean for this focus, in one line. */
function Legend({ tab, focus }: { tab: TabKey; focus?: AtlasFocus }) {
  const dot = (c: string, l: string) => (
    <span key={l} className="flex items-center gap-1 whitespace-nowrap">
      <span className="size-2 rounded-[3px]" style={{ background: c }} />
      {l}
    </span>
  );
  let body: ReactNode = null;
  if (tab === "rows" && focus === "ripeness") body = <span className="flex items-center gap-1"><span className="h-1.5 w-16 rounded-full" style={{ background: `linear-gradient(90deg,${RIPENESS_STAGES.map((s) => s.color).join(",")})` }} />Green to red</span>;
  else if ((tab === "rows" && focus === "yield") || tab === "forecast") body = <span className="flex items-center gap-1.5"><span className="h-1.5 w-14 rounded-full" style={{ background: "linear-gradient(90deg,#e8eef4,#1f8a4c)" }} />kg/m² in 7 days</span>;
  else if (tab === "rows" && focus === "pests") body = [dot("#e59b1a", "Whitefly · mildew"), dot("#dc4a3d", "Botrytis")];
  else if (tab === "rows" && focus === "growth") body = [dot(GROWTH_COLOR.behind, "Behind"), dot(GROWTH_COLOR.on, "On"), dot(GROWTH_COLOR.stretched, "Stretched")];
  else if (isHeat(focus)) body = <span className="flex items-center gap-1.5"><span className="h-1.5 w-14 rounded-full" style={{ background: HEAT_RAMP_CSS }} />Low · on target · high</span>;
  else if (tab === "towers") body = "Days into the crop cycle";
  return <span className="flex min-w-0 items-center gap-2 overflow-hidden text-[11px] text-muted">{body}</span>;
}

function CameraMenu() {
  const camView = useTwin((s) => s.camView);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [open]);
  const pick = (f: () => void) => () => (f(), setOpen(false));
  const items: { label: string; on?: boolean; run: () => void }[] = [
    { label: "Orbit", on: camView === "3d", run: () => twin().setCamView("3d") },
    { label: "Plan, from above", on: camView === "2d", run: () => twin().setCamView("2d") },
    { label: "Turn 90°", run: () => cameraNav.rotateStep?.(1) },
    { label: "Fit to view", run: () => twin().flyToZone(twin().focus) },
  ];
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[13px] font-medium text-ink-2 transition-colors hover:text-ink">
        <Orbit className="size-4" />
        {camView === "2d" ? "Plan" : "Orbit"}
        <ChevronDown className="size-3.5 text-muted" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div role="menu" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4, transition: { duration: 0.1 } }} transition={{ duration: 0.16 }} className="absolute right-0 bottom-full mb-2 flex w-[196px] flex-col p-1.5 panel">
            {items.map((it) => (
              <button key={it.label} type="button" role="menuitem" onClick={pick(it.run)} className={cn("flex h-9 items-center justify-between rounded-[8px] px-2.5 text-left text-[13px] hover:bg-panel-3", it.on ? "font-medium text-ink" : "text-ink-2")}>
                {it.label}
                {it.on ? <span className="size-1.5 rounded-full bg-select" /> : null}
              </button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
