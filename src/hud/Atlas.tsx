import { AnimatePresence, motion } from "motion/react";
import { BadgeCheck, Check, Bot, ChevronDown, Columns3, Cylinder, Eye, EyeOff, Layers, Orbit, PanelLeftClose, Rows3, Sprout, Thermometer, Truck, Wheat, Cog } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { CUCUMBER_STAGES, RIPENESS_STAGES, summarise } from "@/sim/cv";
import { cropColor, liquidColor } from "@/lib/theme";
import { TANKS, ZONES } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { Metric, SimState, ZoneId } from "@/sim/types";
import { useXray } from "@/sim/xray";
import { cameraNav } from "@/scene/navigation";
import { assetState, type DockTone } from "./dock-kit";
import { forecastTotals, kgShort, useForecast } from "./Forecast";
import type { TabKey } from "./ZoneTable";
import { ATLAS_MODES, ATLAS_W, useAtlasUi, type AtlasMode } from "./atlas-ui";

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
function useItems(tab: TabKey, sim: SimState): Item[] {
  const forecast = useForecast(["G1", "G2", "G3"]);
  const cv = sim.cv;
  const rows = useMemo(() => {
    const out: Item[] = [];
    for (const comp of Object.values(cv)) {
      const stages = comp.crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
      for (const r of comp.rows) {
        const s = summarise(
          r.plantIds.map((p) => comp.plants[p]),
          comp.crop,
        );
        const pest = s.pests[0];
        out.push({
          id: r.id,
          name: `Row ${r.id.split("-R")[1]}`,
          sub: `${formatNumber(s.fruits)} fruit · ${pest ? `${pest.kind} on ${formatNumber(s.pestPlants)}` : "no pests"} · ${formatAgo(s.lastScan)}`,
          value: kgShort(s.readyKg7d),
          tone: pest ? (pest.kind === "Botrytis" ? "crit" : "warn") : "ok",
          group: `${comp.id} · ${crop(comp.crop)} · ready in 7 days`,
          bar: stages.map((st, k) => ({ v: s.stages[k], c: st.color })),
        });
      }
    }
    return out;
  }, [cv]);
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
            sub: [a.metrics.vpd && `VPD ${val(a.metrics.vpd, 2)}`, a.metrics.co2 && `CO₂ ${val(a.metrics.co2)}`, a.metrics.ppfd && `light ${val(a.metrics.ppfd)}`].filter(Boolean).join(" · ") || a.activity,
            value: `${val(a.metrics.temp, 1, "°")} · ${val(a.metrics.rh, 0, "%")}`,
            tone: assetState(a, sim).tone,
            group: g.label,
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

/** Opening a list sets the twin up for it, as the dock's tools do: crop vision for rows, the heat map for climate. */
function stageTwin(tab: TabKey) {
  const st = twin();
  if (tab === "rows") {
    if (!st.cropVision) st.setCropVision(true);
  } else if (st.cropVision) st.setCropVision(false);
  if (tab === "climate") {
    if (!st.layers.heat) st.setLayer("heat", "temp");
  } else if (st.layers.heat) st.setLayer("heat", null);
}

export function AtlasPanel() {
  const open = useAtlasUi((s) => s.open);
  const mode = useAtlasUi((s) => s.mode);
  const tabByMode = useAtlasUi((s) => s.tab);
  const setOpen = useAtlasUi((s) => s.setOpen);
  const setTab = useAtlasUi((s) => s.setTab);
  const tab = tabByMode[mode];
  const sim = useTwin((s) => s.sim);
  const items = useItems(tab, sim);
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
            <button key={t} type="button" role="tab" aria-selected={on} onClick={() => (setTab(t), stageTwin(t))} data-atlas-tab className={cn("relative flex items-center gap-1.5 pb-2.5 text-[13.5px] transition-colors", on ? "font-semibold text-ink" : "text-muted hover:text-ink")}>
              {TAB[t].label}
              <TabCount tab={t} sim={sim} />
              {on ? <span aria-hidden data-atlas-underline className="absolute inset-x-0 -bottom-px h-[2px] rounded-full" /> : null}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-2 px-4 pt-3 pb-1.5">
        <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-[10px] border border-line-2 bg-panel px-2.5 text-[13px] text-ink-2">
          <Layers className="size-4 shrink-0 text-muted" />
          <select aria-label="Which rows to show" value={onlyIssues ? "issues" : "all"} onChange={(e) => setOnlyIssues(e.target.value === "issues")} className="min-w-0 flex-1 cursor-pointer appearance-none bg-transparent outline-none">
            <option value="all">Everything</option>
            <option value="issues">Needs a look{issues ? ` (${issues})` : ""}</option>
          </select>
          <ChevronDown className="pointer-events-none size-4 shrink-0 text-muted" />
        </div>
        <button
          type="button"
          aria-label={xray ? "Show everything again" : "Nothing isolated"}
          title={xray ? "Show everything again (Esc)" : "Everything is showing"}
          disabled={!xray}
          onClick={() => useXray.getState().set(null)}
          className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted transition-colors enabled:hover:bg-panel-3 enabled:hover:text-ink disabled:opacity-50"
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
      <div className="flex items-center justify-between border-t border-line px-4 py-3 text-[12.5px] text-muted">
        <span>
          {formatNumber(shown.length)} shown{issues ? ` · ${issues} need${issues === 1 ? "s" : ""} a look` : ""}
        </span>
        <button
          type="button"
          onClick={() => {
            setOnlyIssues(false);
            useXray.getState().set(null);
            twin().select(undefined);
          }}
          className="font-medium text-select-ink hover:underline"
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
  const n = useItems(tab, sim).length;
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

/** The mode pill at the foot of the canvas: Crop · Climate · Operations, and the camera. */
export function AtlasModes() {
  const mode = useAtlasUi((s) => s.mode);
  const open = useAtlasUi((s) => s.open);
  const tabByMode = useAtlasUi((s) => s.tab);
  const setMode = useAtlasUi((s) => s.setMode);
  return (
    <div data-atlas-modes className="pointer-events-none absolute bottom-[calc(var(--tb)+16px)] z-20 flex justify-center" style={{ left: open ? ATLAS_W + 16 : 0, right: "var(--atlas-rail-r, 420px)" }}>
      <div className="pointer-events-auto flex items-center gap-0.5 p-1 panel" role="tablist" aria-label="Modes">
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
                stageTwin(tabByMode[m.id]);
              }}
              className={cn("flex h-9 items-center gap-2 rounded-[10px] px-3.5 text-[13.5px] font-medium transition-colors", on ? "bg-panel text-ink shadow-[0_1px_3px_rgb(15_18_16/0.1),0_0_0_1px_rgb(17_20_18/0.07)]" : "text-ink-2 hover:text-ink")}
            >
              {MODE_ICON[m.id]}
              {m.label}
            </button>
          );
        })}
        <span aria-hidden className="mx-1 h-6 w-px bg-line" />
        <OverlayMenu />
        <CameraMenu />
      </div>
    </div>
  );
}

/** A small menu above the pill that closes on an outside press. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopImmediatePropagation(), setOpen(false));
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/** What's drawn over the twin, moved here from the rail: one tick list. */
function OverlayMenu() {
  const layers = useTwin((s) => s.layers);
  const vision = useTwin((s) => s.cropVision);
  const { open, setOpen, ref } = usePopover();
  const st = () => twin();
  const items: { label: string; hint: string; on: boolean; run: () => void }[] = [
    { label: "Climate heat map", hint: "H", on: !!layers.heat, run: () => st().setLayer("heat", layers.heat ? null : "temp") },
    { label: "Crop vision", hint: "V", on: vision, run: () => st().setCropVision(!vision) },
    { label: "Labels", hint: "L", on: layers.labels, run: () => st().setLayer("labels", !layers.labels) },
    { label: "Material flows", hint: "F", on: layers.flows, run: () => st().setLayer("flows", !layers.flows) },
    { label: "Batch trace", hint: "T", on: layers.trace, run: () => st().setLayer("trace", !layers.trace) },
  ];
  const n = items.filter((i) => i.on).length;
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={cn("flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13.5px] font-medium transition-colors hover:text-ink", open ? "text-ink" : "text-ink-2")}>
        <Layers className="size-4" />
        Overlays
        {n ? <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-solid px-1 text-[10.5px] text-on-solid tabular">{n}</span> : null}
        <ChevronDown className="size-3.5 text-muted" />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div role="menu" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4, transition: { duration: 0.1 } }} transition={{ duration: 0.16 }} className="absolute bottom-full left-1/2 mb-2 flex w-[232px] -translate-x-1/2 flex-col p-1.5 panel">
            {items.map((it) => (
              <button key={it.label} type="button" role="menuitemcheckbox" aria-checked={it.on} onClick={it.run} className="flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] text-ink hover:bg-panel-3">
                <span aria-hidden className={cn("grid size-4 place-items-center rounded-[4px] border", it.on ? "border-transparent bg-solid text-on-solid" : "border-line-2")}>
                  {it.on ? <Check className="size-3" /> : null}
                </span>
                <span className="flex-1">{it.label}</span>
                <kbd className="font-mono text-[10.5px] text-faint">{it.hint}</kbd>
              </button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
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
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-9 items-center gap-2 rounded-[10px] px-3 text-[13.5px] font-medium text-ink-2 transition-colors hover:text-ink">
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
