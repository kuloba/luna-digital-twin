import { AnimatePresence, motion } from "motion/react";
import { BadgeCheck, Bot, ChevronDown, Columns3, Cylinder, Eye, EyeOff, Layers, Orbit, PanelLeftClose, Rows3, Sprout, Thermometer, Truck, Wheat, Cog } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, formatNumber } from "@/lib/format";
import { summarise } from "@/sim/cv";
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
  value: string;
  tone: DockTone;
  group?: string;
}

const val = (m: Metric | undefined, digits = 0, unit = "") => (m ? `${formatNumber(m.value, digits)}${unit}` : "—");
const needsLook = (t: DockTone) => t === "warn" || t === "crit";

/** One list per dock page: the same things the page shows, as plain rows. */
function useItems(tab: TabKey, sim: SimState): Item[] {
  const forecast = useForecast(["G1", "G2", "G3"]);
  const cv = sim.cv;
  const rows = useMemo(() => {
    const out: Item[] = [];
    for (const comp of Object.values(cv)) {
      for (const r of comp.rows) {
        const s = summarise(
          r.plantIds.map((p) => comp.plants[p]),
          comp.crop,
        );
        const pest = s.pests[0];
        out.push({
          id: r.id,
          name: `Row ${r.id.split("-R")[1]}`,
          value: pest ? pest.kind : kgShort(s.readyKg7d),
          tone: pest ? (pest.kind === "Botrytis" ? "crit" : "warn") : "ok",
          group: `${comp.id} · ${comp.crop === "TOMATO" ? "Tomato" : "Cucumber"}`,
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
      return forecast.map((s) => ({
        id: s.id,
        name: `${s.id} · ${s.crop === "TOMATO" ? "Tomato" : "Cucumber"}`,
        value: kgShort(s.fc.days.slice(0, 7).reduce((a, b) => a + b, 0)),
        tone: "ok" as DockTone,
        group: `${kgShort(t.week1)} ripening in 7 days`,
      }));
    }
    case "towers":
      return Object.values(sim.assets)
        .filter((a) => a.kind === "TOWER")
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((a) => ({ id: a.id, name: a.id, value: a.batchId ?? "Empty", tone: assetState(a, sim).tone, group: a.roomId === "V2" || a.zoneId === "V2" ? "Grow room V2" : "Grow room V1" }));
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
          .map((a) => ({ id: a.id, name: a.name.split(" · ").pop() ?? a.id, value: `${val(a.metrics.temp, 1, "°")} · ${val(a.metrics.rh, 0, "%")}`, tone: assetState(a, sim).tone, group: g.label })),
      );
    }
    case "tanks":
      return TANKS.map((t) => sim.assets[t.id])
        .filter(Boolean)
        .map((a) => ({ id: a.id, name: a.name.split(" · ")[0], value: val(a.metrics.level, 0, "%"), tone: assetState(a, sim).tone }));
    case "robots":
      return Object.values(sim.amrs).map((r) => {
        const a = sim.assets[r.id];
        const bat = a.metrics.battery?.value ?? 0;
        const st = assetState(a, sim);
        const low = bat < 25 && r.state !== "CHARGING";
        return { id: r.id, name: a.name, value: `${formatNumber(bat)}%`, tone: low && !needsLook(st.tone) ? "warn" : st.tone };
      });
    case "quality":
      return ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"]
        .map((id) => sim.assets[id])
        .filter(Boolean)
        .map((a) => ({ id: a.id, name: a.name, value: a.metrics.passRate ? val(a.metrics.passRate, 1, "%") : val(a.metrics.throughput, 0, "/h"), tone: assetState(a, sim).tone }));
    case "dispatch":
      return [
        ...["TRK-1", "TRK-2", "TRK-3"].map((id) => sim.assets[id]).filter(Boolean).map((a) => ({ id: a.id, name: a.id.replace("TRK-", "Truck "), value: val(a.metrics.load, 0, "%"), tone: assetState(a, sim).tone, group: "Trucks" })),
        ...["CR-1", "CR-2"].map((id) => sim.assets[id]).filter(Boolean).map((a) => ({ id: a.id, name: a.name.split(" · ").pop() ?? a.id, value: val(a.metrics.temp, 1, "°"), tone: assetState(a, sim).tone, group: "Cold rooms" })),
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
      <button type="button" data-atlas-reopen aria-label="Show the layers panel" title="Show the layers panel" onClick={() => setOpen(true)} className="pointer-events-auto absolute top-[84px] left-4 z-20 flex h-10 items-center gap-2 rounded-[12px] px-3 text-[13px] font-medium text-ink panel">
        <Layers className="size-4" />
        {TAB[tab].label}
      </button>
    );
  }
  let lastGroup: string | undefined;
  return (
    <aside data-atlas-panel data-hud className="pointer-events-auto absolute top-[84px] left-4 z-20 flex max-h-[calc(100%-var(--tb)-100px)] flex-col overflow-hidden panel" style={{ width: ATLAS_W }}>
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
              <div data-atlas-row data-on={selected || undefined} className={cn("group flex h-10 items-center gap-3 rounded-[10px] px-2 transition-colors hover:bg-panel-3", selected && "bg-select-soft")}>
                <button type="button" onClick={() => twin().select(it.id, { fly: true })} onMouseEnter={() => twin().hover(it.id)} onMouseLeave={() => twin().hover(undefined)} className={cn("flex min-w-0 flex-1 items-center gap-3 text-left", off && "opacity-55")}>
                  <span className={cn("shrink-0", TONE_ICON[it.tone])}>{TAB[tab].icon("size-[17px]")}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{it.name}</span>
                  <span className={cn("shrink-0 font-mono text-[11.5px] tabular", needsLook(it.tone) ? (it.tone === "crit" ? "text-crit" : "text-warn-ink") : "text-muted")}>{it.value}</span>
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
        <CameraMenu />
      </div>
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
