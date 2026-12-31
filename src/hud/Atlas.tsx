import { BadgeCheck, Bot, Columns3, Cog, Cylinder, Eye, EyeOff, PanelLeftClose, PanelLeftOpen, Rows3, Sprout, Thermometer, Truck, Wheat } from "lucide-react";
import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { RIPENESS_STAGES, rowYield, summarise } from "@/sim/cv";
import { bandT, HEAT_RAMP_CSS, HEAT_STOPS, metricBand } from "@/sim/climate-field";
import type { HeatMetric } from "@/sim/tools";
import { cropColor } from "@/lib/theme";
import { TANKS } from "@/sim/layout";
import { twin, useTwin, type CvLens } from "@/sim/store";
import type { Asset, Metric, SimState } from "@/sim/types";
import { useXray } from "@/sim/xray";
import { assetState, type DockTone } from "./dock-kit";
import { kgShort } from "./Forecast";
import type { TabKey } from "./ZoneTable";
import { unfold, useStage } from "./luna-stage";
import { ATLAS_FOCI, ATLAS_MODES, ATLAS_W, focusOf, pageFor, useAtlasUi, type AtlasFocus, type AtlasMode } from "./atlas-ui";
import { PAGE_BY_ID } from "@/studio/registry";
import { LinkBtn } from "@/studio/kit";
import { StatusMark } from "./ui";
import { useStudio } from "@/studio/state";

/**
 * Atlas: the dock's pages as a layers panel on the left (one simple list per page, a row per thing,
 * an eye that isolates it in the twin) and the pages grouped into three modes at
 * the head of the panel, after the reference's Systems list. Luna's own input is src/hud/LunaCanvas.tsx.
 */

const TAB: Record<TabKey, { label: string; icon: (c?: string) => ReactNode }> = {
  rows: { label: "Rows", icon: (c) => <Rows3 className={c} /> },
  towers: { label: "Towers", icon: (c) => <Columns3 className={c} /> },
  forecast: { label: "Harvest", icon: (c) => <Wheat className={c} /> },
  climate: { label: "Climate", icon: (c) => <Thermometer className={c} /> },
  tanks: { label: "Tanks", icon: (c) => <Cylinder className={c} /> },
  robots: { label: "Robots", icon: (c) => <Bot className={c} /> },
  quality: { label: "Line and QA", icon: (c) => <BadgeCheck className={c} /> },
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
  /** The one number of the row. Empty when the thing has none. */
  value: string;
  tone: DockTone;
  /** The group header's name; a header is drawn where the group changes. */
  group?: string;
  /** The group's own figure, on its header. */
  groupStat?: string;
  /** Second line, only on rows that need a look: why, in a few words. */
  note?: string;
  /** Small facts before the bar (tank EC and pH). */
  facts?: string;
  /** The rest of the facts, on hover. */
  hint?: string;
  /** One 0–1 bar beside the value. A fill sits on a track; `rel` is a length against the list's largest, so it has none. */
  meter?: { v: number; c?: string; rel?: boolean };
  /** A colour chip before the name (crop). */
  swatch?: string;
}

const val = (m: Metric | undefined, digits = 0, unit = "") => (m ? `${formatNumber(m.value, digits)}${unit}` : "");
const needsLook = (t: DockTone) => t === "warn" || t === "crit";
const crop = (c: "TOMATO" | "CUCUMBER") => (c === "TOMATO" ? "Tomato" : "Cucumber");
const swatchOf = (c: "TOMATO" | "CUCUMBER") => cropColor[c].accent ?? cropColor[c].leaf;
const sumN = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const AMR_STATE: Record<string, string> = { TRANSPORTING: "Moving trays", RETURNING: "Returning", IDLE: "Idle", CHARGING: "Charging", LOADING: "Loading" };

/** Rows of the rows list: the growth figure, the yield and the pest share. */
const HEAD_TARGET = 3.15;
const GROWTH_COLOR = { behind: "#5b8fd6", on: "#3f9a56", stretched: "#d9a43c" } as const;
/** A row this far under its own compartment's average yield is worth a look. */
const YIELD_LOW_SHARE = 0.65;
/** A row with fewer of its plants than this at target height is worth a look. */
const GROWTH_LOW_SHARE = 0.45;
const pct = (v: number) => `${Math.round(v * 100)} %`;
const pestColor = (kind?: string) => (kind === "Botrytis" ? "#dc4a3d" : "#e59b1a");

/** The heat map's colour for a reading against its own band, as the twin paints it. */
function heatColor(heat: HeatMetric, m: Metric) {
  const t = Math.min(0.999, bandT(m.value, metricBand(m, heat))) * (HEAT_STOPS.length - 1);
  const k = Math.min(HEAT_STOPS.length - 2, Math.floor(t));
  return `color-mix(in srgb, ${HEAT_STOPS[k + 1]} ${Math.round((t - k) * 100)}%, ${HEAT_STOPS[k]})`;
}
const HEAT_FMT: Record<HeatMetric, { digits: number; unit: string; label: string }> = {
  temp: { digits: 1, unit: "°C", label: "Air" },
  rh: { digits: 0, unit: "%", label: "Humidity" },
  vpd: { digits: 2, unit: " kPa", label: "VPD" },
  co2: { digits: 0, unit: " ppm", label: "CO₂" },
  ppfd: { digits: 0, unit: " µmol", label: "Light" },
};
const towerRoom = (a: Asset) => (a.roomId === "V2" || a.zoneId === "V2" ? "Grow room V2" : "Grow room V1");
const isHeat = (f?: AtlasFocus): f is HeatMetric => f === "temp" || f === "rh" || f === "vpd" || f === "co2" || f === "ppfd";

/** A reading outside its band, said in words with its unit: "Air 27.2°C, above 26.0°C". */
function outOfBand(label: string, m: Metric, digits: number, unit: string): string | undefined {
  if (m.value >= m.low && m.value <= m.high) return undefined;
  const high = m.value > m.high;
  return `${label} ${formatNumber(m.value, digits)}${unit}, ${high ? "above" : "below"} ${formatNumber(high ? m.high : m.low, digits)}${unit}`;
}

/** Why an asset needs a look, from its first reading out of band; else what it is doing. */
function reasonOf(a: Asset): string {
  for (const m of Object.values(a.metrics)) {
    if (!m) continue;
    const why = outOfBand(m.label, m, m.precision, m.unit ? ` ${m.unit}` : "");
    if (why) return why;
  }
  return a.activity;
}

/** One list per dock page: the same things the page shows, as plain rows with what the focus asks for. */
function useItems(tab: TabKey, sim: SimState, focus?: AtlasFocus): Item[] {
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
  // Each compartment's own figures head its rows; each row then says one number, and speaks up only when something is wrong.
  const comps = new Map<string, { kg: number; ripe: number; fruits: number; on: number; n: number; yld: number; rows: number; flagged: number }>();
  const ripeOf = (stages: number[]) => stages[4] + stages[5];
  for (const { comp, s, growth, n, yld } of rowFacts) {
    const c = comps.get(comp.id) ?? { kg: 0, ripe: 0, fruits: 0, on: 0, n: 0, yld: 0, rows: 0, flagged: 0 };
    c.kg += s.readyKg7d;
    c.ripe += ripeOf(s.stages);
    c.fruits += s.fruits;
    c.on += growth.on;
    c.n += n;
    c.yld += yld;
    c.rows += 1;
    c.flagged += s.pests.length ? 1 : 0;
    comps.set(comp.id, c);
  }
  const maxRipe = Math.max(0.01, ...rowFacts.map((f) => ripeOf(f.s.stages) / Math.max(1, f.s.fruits)));
  const maxYld = Math.max(0.01, ...rowFacts.map((f) => f.yld));
  const rows = rowFacts.map(({ r, comp, s, growth, head, yld, n }): Item => {
    const c = comps.get(comp.id)!;
    const pest = s.pests[0];
    const pestTone: DockTone = pest ? (pest.kind === "Botrytis" ? "crit" : "warn") : "ok";
    const pestNote = pest ? `${pest.kind} · ${formatNumber(pest.plants)} plants` : undefined;
    const base = {
      id: r.id,
      name: `Row ${r.id.split("-R")[1]}`,
      group: `${comp.id} · ${crop(comp.crop)}`,
      hint: `${formatNumber(s.fruits)} fruit · ${kgShort(s.readyKg7d)} ready in 7 days · scanned ${formatAgo(s.lastScan)}`,
    };
    if (focus === "yield") {
      const avg = c.yld / c.rows;
      const low = yld < avg * YIELD_LOW_SHARE;
      return {
        ...base,
        value: formatNumber(yld, 2),
        groupStat: `${formatNumber(avg, 2)} kg/m² average`,
        tone: low ? "warn" : "ok",
        note: low ? `${pct(1 - yld / avg)} under the ${comp.id} average` : undefined,
        meter: { v: yld / maxYld, rel: true },
      };
    }
    if (focus === "pests") {
      const share = s.pestPlants / Math.max(1, s.plants);
      return {
        ...base,
        value: pest ? pct(share) : "Clear",
        groupStat: c.flagged ? `${c.flagged} of ${c.rows} rows flagged` : "All clear",
        tone: pestTone,
        note: pestNote,
        meter: pest ? { v: share, c: pestColor(pest.kind) } : undefined,
      };
    }
    if (focus === "growth") {
      const on = growth.on / Math.max(1, n);
      const off = growth.behind > growth.stretched ? "behind" : "stretched";
      const low = on < GROWTH_LOW_SHARE;
      return {
        ...base,
        hint: `Head at ${formatNumber(head, 2)} m · ${base.hint}`,
        value: pct(on),
        groupStat: `${pct(c.on / Math.max(1, c.n))} on target`,
        tone: low ? "warn" : "ok",
        note: low ? `Most plants ${off}` : undefined,
        meter: { v: on },
      };
    }
    const ripe = ripeOf(s.stages) / Math.max(1, s.fruits);
    return {
      ...base,
      value: pct(ripe),
      groupStat: `${pct(c.ripe / Math.max(1, c.fruits))} ripe · ${kgShort(c.kg)} in 7 days`,
      tone: pestTone,
      note: pestNote,
      meter: { v: ripe / maxRipe, rel: true },
    };
  });
  switch (tab) {
    case "rows":
      return rows;
    case "forecast": {
      // The same figure the rest of the twin quotes: the summary's kilos ready in seven days, per compartment.
      const ids: ("G1" | "G2" | "G3")[] = ["G1", "G2", "G3"];
      const kg = (id: string) => comps.get(id)?.kg ?? 0;
      const total = sumN(ids.map(kg));
      return ids.map((id) => ({
        id,
        name: `${id} · ${crop(cv[id].crop)}`,
        value: `${formatNumber(kg(id))} kg`,
        tone: "ok" as DockTone,
        group: "Ready in 7 days",
        groupStat: `${formatNumber(total)} kg`,
        swatch: swatchOf(cv[id].crop),
      }));
    }
    case "towers":
      return Object.values(sim.assets)
        .filter((a) => a.kind === "TOWER")
        .sort((a, b) => (isHeat(focus) ? 0 : towerRoom(a).localeCompare(towerRoom(b)) || (a.batchId ?? "~").localeCompare(b.batchId ?? "~")) || a.id.localeCompare(b.id))
        .map((a): Item => {
          const b = a.batchId ? sim.batches[a.batchId] : undefined;
          const room = towerRoom(a);
          const st = assetState(a, sim).tone;
          if (isHeat(focus)) {
            // light is measured per tower, air and humidity per room
            const m = a.metrics[focus] ?? (a.roomId ? sim.assets[a.roomId]?.metrics[focus] : undefined);
            const f = HEAT_FMT[focus];
            const band = m ? outOfBand(f.label, m, f.digits, f.unit) : undefined;
            const tone: DockTone = band && !needsLook(st) ? "warn" : st;
            return { id: a.id, name: `Tower ${a.id}`, hint: b ? `${b.id} · day ${b.cycleDay}/${b.cycleDays}` : a.activity, value: val(m, f.digits, f.unit), tone, group: room, swatch: m ? heatColor(focus, m) : undefined, note: needsLook(tone) ? band ?? reasonOf(a) : undefined };
          }
          // A batch fills several towers on the same day of its cycle: it heads them once, and each tower says what it is doing.
          return {
            id: a.id,
            name: `Tower ${a.id}`,
            value: a.activity,
            tone: st,
            group: b ? `${b.id} · ${room}` : `Empty · ${room}`,
            groupStat: b ? `Day ${b.cycleDay} of ${b.cycleDays}` : undefined,
            note: needsLook(st) ? reasonOf(a) : undefined,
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
          .map((a): Item => {
            const m = a.metrics[heat];
            const f = HEAT_FMT[heat];
            const band = m ? outOfBand(f.label, m, f.digits, f.unit) : undefined;
            const st = assetState(a, sim).tone;
            const tone: DockTone = band && !needsLook(st) ? "warn" : st;
            return {
              id: a.id,
              name: a.name.split(" · ").pop() ?? a.id,
              value: val(m, f.digits, f.unit),
              tone,
              group: g.label,
              swatch: m ? heatColor(heat, m) : undefined,
              note: needsLook(tone) ? band ?? reasonOf(a) : undefined,
            };
          }),
      );
    }
    case "tanks": {
      // Nutrient tanks first (they carry EC and pH), then the water, gas and heat tanks.
      const nutrient = (role: string) => !["water", "co2", "heat"].includes(role);
      return TANKS.map((t) => ({ t, a: sim.assets[t.id] }))
        .filter((x) => x.a)
        .sort((x, y) => Number(!nutrient(x.t.role)) - Number(!nutrient(y.t.role)))
        .map(({ t, a }): Item => {
          const days = a.detail?.daysLeft as number | undefined;
          const level = a.metrics.level;
          const low = level !== undefined && level.value < level.low;
          const st = assetState(a, sim).tone;
          const warn = (days !== undefined && days < 3) || low;
          const tone: DockTone = warn && !needsLook(st) ? "warn" : st;
          const ec = a.metrics.ec;
          const ph = a.metrics.ph;
          const facts = [ec && formatNumber(ec.value, ec.precision), ph && formatNumber(ph.value, ph.precision)].filter(Boolean).join(" · ");
          return {
            id: a.id,
            name: a.name.split(" · ")[0],
            hint: a.name,
            value: level ? `${formatNumber(level.value)} %` : "",
            facts: facts || undefined,
            tone,
            group: nutrient(t.role) ? "Nutrients" : "Water, gas and heat",
            groupStat: "EC mS/cm · pH",
            note: needsLook(tone) ? (days !== undefined ? `About ${formatNumber(days, 1)} days of stock left` : low && level ? `Level ${formatNumber(level.value)} %, below ${formatNumber(level.low)} %` : reasonOf(a)) : undefined,
          };
        });
    }
    case "robots":
      return Object.values(sim.amrs).map((r): Item => {
        const a = sim.assets[r.id];
        const bat = a.metrics.battery?.value ?? 0;
        const st = assetState(a, sim);
        const low = bat < 25 && r.state !== "CHARGING";
        const tone: DockTone = low && !needsLook(st.tone) ? "warn" : st.tone;
        return {
          id: r.id,
          name: a.name,
          value: `${formatNumber(bat)} %`,
          tone,
          hint: AMR_STATE[r.state] ?? a.activity,
          meter: { v: bat / 100, c: low ? "var(--color-warn)" : "var(--color-ok)" },
          note: needsLook(tone) ? (low ? `Battery ${formatNumber(bat)} %, below 25 %` : reasonOf(a)) : undefined,
        };
      });
    case "quality":
      return ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"]
        .map((id) => sim.assets[id])
        .filter(Boolean)
        .map((a): Item => {
          // A harvester with no picks is idle, not doing 1 an hour.
          const idle = a.status === "IDLE";
          const tone = assetState(a, sim).tone;
          return {
            id: a.id,
            name: a.name,
            value: idle ? "Idle" : a.metrics.passRate ? `${val(a.metrics.passRate, 1, "%")} pass` : a.metrics.throughput ? `${val(a.metrics.throughput)}/h` : val(a.metrics.load, 0, "%"),
            tone: idle ? "idle" : tone,
            hint: a.activity,
            note: needsLook(tone) ? reasonOf(a) : undefined,
          };
        });
    case "dispatch":
      return [
        ...["TRK-1", "TRK-2", "TRK-3"]
          .map((id) => sim.assets[id])
          .filter(Boolean)
          .map((a): Item => {
            const tone = assetState(a, sim).tone;
            return {
              id: a.id,
              name: a.id.replace("TRK-", "Truck "),
              value: a.metrics.load ? `${val(a.metrics.load, 0, "%")} full` : "",
              tone,
              group: "Trucks",
              hint: String(a.detail?.destination ?? a.activity),
              meter: { v: (a.metrics.load?.value ?? 0) / 100 },
              note: needsLook(tone) ? reasonOf(a) : undefined,
            };
          }),
        ...["CR-1", "CR-2"]
          .map((id) => sim.assets[id])
          .filter(Boolean)
          .map((a): Item => {
            const tone = assetState(a, sim).tone;
            const band = a.metrics.temp ? outOfBand("Temperature", a.metrics.temp, 1, "°C") : undefined;
            return { id: a.id, name: a.name.split(" · ").pop() ?? a.id, value: val(a.metrics.temp, 1, "°C"), tone, group: "Cold rooms", note: needsLook(tone) ? band ?? reasonOf(a) : undefined };
          }),
      ];
  }
}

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

/** Arrow keys (and Home, End) move across a set of tabs or radios; the one reached is picked and focused. */
function arrows(e: ReactKeyboardEvent, ids: string[], cur: string | undefined, pick: (id: string) => void, prefix: string) {
  const n = ids.length;
  const i = ids.indexOf(cur ?? "");
  const j = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % n : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
  if (j < 0) return;
  e.preventDefault();
  pick(ids[j]);
  document.getElementById(prefix + ids[j])?.focus();
}

export function AtlasPanel() {
  const open = useAtlasUi((s) => s.open);
  // A conversation over the canvas closes the panel to its strip; picking a mode there brings it back.
  const folded = useStage((s) => s.foldL);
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
  if (!open || folded) {
    // Closed: the same slim strip as the info panel on the right, one icon per mode.
    return (
      <div data-atlas-reopen data-hud className="pointer-events-auto absolute top-[var(--atlas-top)] left-4 z-20 flex w-[46px] flex-col gap-0.5 p-1 panel">
        <button
          type="button"
          aria-label="Show the layers panel"
          title="Show the layers panel"
          onClick={() => (setOpen(true), unfold("foldL"))}
          className="grid h-9 w-full shrink-0 place-items-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink"
        >
          <PanelLeftOpen className="size-4" />
        </button>
        <span aria-hidden className="mx-2 my-1 h-px bg-line" />
        <ModeSwitch folded />
      </div>
    );
  }
  const page = pageFor(tab, focus);
  let lastGroup: string | undefined;
  const onRowKey = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const btns = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-atlas-item]"));
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const j = e.key === "Home" ? 0 : e.key === "End" ? btns.length - 1 : e.key === "ArrowDown" ? Math.min(btns.length - 1, i + 1) : Math.max(0, i - 1);
    e.preventDefault();
    btns[j]?.focus();
  };
  return (
    <aside data-atlas-panel data-hud className="pointer-events-auto absolute left-4 z-20 flex top-[var(--atlas-top)] max-h-[calc(100%-var(--atlas-top)-16px)] flex-col overflow-hidden panel" style={{ width: ATLAS_W }}>
      <div className="flex items-center gap-1 pt-3 pr-3 pl-3">
        <ModeSwitch />
        <button type="button" aria-label="Hide the layers panel" title="Hide the layers panel" onClick={() => setOpen(false)} className="ml-auto grid size-8 place-items-center rounded-[8px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
          <PanelLeftClose className="size-4" />
        </button>
      </div>
      <div role="tablist" aria-label="Lists" className="mt-3 flex items-end gap-5 border-b border-line px-4" onKeyDown={(e) => arrows(e, tabs, tab, (t) => (setTab(t as TabKey), stageTwin(t as TabKey, focusOf(t as TabKey, focusByTab))), "atlas-tab-")}>
        {tabs.map((t) => {
          const on = t === tab;
          return (
            <button
              key={t}
              id={`atlas-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls="atlas-list"
              tabIndex={on ? 0 : -1}
              onClick={() => (setTab(t), stageTwin(t, focusOf(t, focusByTab)))}
              data-atlas-tab
              className={cn("relative flex items-center gap-1.5 pb-2.5 text-[13.5px] transition-colors", on ? "font-semibold text-ink" : "text-muted hover:text-ink")}
            >
              {TAB[t].label}
              <TabCount tab={t} sim={sim} />
              {on ? <span aria-hidden data-atlas-underline className="absolute inset-x-0 -bottom-px h-[2px] rounded-full" /> : null}
            </button>
          );
        })}
      </div>
      {/* The focus: what the list and the twin read, after crop vision's lens strip. */}
      {foci ? (
        <div role="radiogroup" aria-label="Focus" className="mx-4 mt-3 flex rounded-[var(--radius-control)] bg-panel-3 p-0.5" onKeyDown={(e) => arrows(e, foci.map((f) => f.id), focus, (id) => (setFocus(tab, id as AtlasFocus), stageTwin(tab, id as AtlasFocus)), "atlas-focus-")}>
          {foci.map((f) => {
            const on = f.id === focus;
            return (
              <button
                key={f.id}
                id={`atlas-focus-${f.id}`}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => (setFocus(tab, f.id), stageTwin(tab, f.id))}
                className={cn("h-8 flex-1 rounded-[calc(var(--radius-control)-2px)] text-[12.5px] transition-colors", on ? "bg-panel font-medium text-ink shadow-[0_1px_2px_rgb(15_18_16/0.1),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink")}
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
      <div id="atlas-list" role="tabpanel" aria-labelledby={`atlas-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
        <ul onKeyDown={onRowKey} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {shown.map((it) => {
            const head = it.group && it.group !== lastGroup ? it.group : undefined;
            lastGroup = it.group;
            const selected = selectedId === it.id;
            const isolated = selected && xray === "isolate";
            // While one row is isolated, the others read as switched off, as in the reference.
            const off = xray === "isolate" && !selected;
            const look = needsLook(it.tone);
            return (
              <li key={it.id}>
                {head ? (
                  <div className="flex items-baseline justify-between gap-2 px-2 pt-4 pb-1.5 text-[12px]">
                    <span className="font-medium text-ink">{head}</span>
                    {it.groupStat ? <span className="truncate text-muted tabular">{it.groupStat}</span> : null}
                  </div>
                ) : null}
                <div data-atlas-row data-on={selected || undefined} className={cn("group flex items-center gap-2 rounded-[10px] px-2 py-1 transition-colors hover:bg-panel-3", selected && "bg-select-soft")}>
                  <button
                    type="button"
                    data-atlas-item
                    aria-current={selected ? "true" : undefined}
                    title={it.hint}
                    onClick={() => twin().select(it.id, { fly: true })}
                    onMouseEnter={() => twin().hover(it.id)}
                    onMouseLeave={() => twin().hover(undefined)}
                    onFocus={() => twin().hover(it.id)}
                    onBlur={() => twin().hover(undefined)}
                    className={cn("flex min-w-0 flex-1 flex-col gap-1 rounded-[6px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-2", off && "opacity-55")}
                  >
                    <span className="flex w-full min-w-0 items-center gap-2.5">
                      {it.swatch ? <span aria-hidden className="size-2 shrink-0 rounded-[3px]" style={{ background: it.swatch }} /> : null}
                      <span className="min-w-0 flex-1 truncate text-[13.5px] leading-tight text-ink">{it.name}</span>
                      {it.facts ? <span className="shrink-0 font-mono text-[12px] leading-tight text-muted tabular">{it.facts}</span> : null}
                      {it.meter ? <MeterBar {...it.meter} wide={tab === "rows"} /> : null}
                      {it.value ? <span className={cn("shrink-0 text-right text-[12.5px] leading-tight tabular", it.meter && "min-w-[56px]", it.value === "Clear" || it.value === "Idle" ? "text-faint" : "text-ink")}>{it.value}</span> : null}
                    </span>
                    {look ? (
                      <span className="flex w-full min-w-0 items-center gap-1.5 text-[11.5px] leading-tight">
                        <StatusMark mark={it.tone === "crit" ? "crit" : "warn"} size={7} />
                        <span className={cn("truncate", it.tone === "crit" ? "text-crit" : "text-warn-ink")}>{it.note ?? "Needs a look"}</span>
                      </span>
                    ) : null}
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
                    className={cn("grid size-7 shrink-0 place-items-center rounded-[7px] transition-colors hover:bg-panel-4", isolated ? "text-ink" : "text-faint group-hover:text-muted focus-visible:text-ink")}
                  >
                    {off ? <EyeOff className="size-[17px]" /> : <Eye className="size-[17px]" />}
                  </button>
                </div>
              </li>
            );
          })}
          {shown.length ? null : <li className="px-3 py-6 text-center text-[13px] text-muted">Nothing needs a look here.</li>}
        </ul>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-3 py-2.5 text-[12.5px] text-muted">
        <span className="pl-1 tabular">{formatNumber(shown.length)} shown</span>
        <LinkBtn onClick={() => useStudio.getState().open(page)} className="ml-auto min-w-0 truncate px-1.5 py-1">
          Open {PAGE_BY_ID[page].label}
        </LinkBtn>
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

function MeterBar({ v, c, rel, wide }: { v: number; c?: string; rel?: boolean; wide?: boolean }) {
  return (
    <span aria-hidden className={cn("relative h-1 shrink-0 overflow-hidden rounded-full", wide ? "w-[108px]" : "w-16", !rel && "bg-panel-4")}>
      <span className="absolute inset-y-0 left-0 min-w-[3px] rounded-full transition-[width] duration-700" style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: c ?? "var(--color-muted)" }} />
    </span>
  );
}

function TabCount({ tab, sim }: { tab: TabKey; sim: SimState }) {
  // How many rows the list holds, counted without building it.
  const n =
    tab === "rows" ? sumN(Object.values(sim.cv).map((c) => c.rows.length))
    : tab === "forecast" ? 3
    : tab === "towers" ? Object.values(sim.assets).filter((a) => a.kind === "TOWER").length
    : tab === "climate" ? ["V1", "V2", "G1", "G2", "G3", "GERM-01", "GERM-02", "GERM-03", "CR-1", "CR-2"].filter((id) => sim.assets[id]).length
    : tab === "tanks" ? TANKS.filter((t) => sim.assets[t.id]).length
    : tab === "robots" ? Object.keys(sim.amrs).length
    : tab === "quality" ? ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"].filter((id) => sim.assets[id]).length
    : ["TRK-1", "TRK-2", "TRK-3", "CR-1", "CR-2"].filter((id) => sim.assets[id]).length;
  return <span className="rounded-[5px] bg-panel-3 px-1.5 py-px font-mono text-[10.5px] font-normal text-muted tabular">{n}</span>;
}

/**
 * Crop · Climate · Operations: what the layers panel lists. They head the panel, because they choose its
 * lists, and stay put wherever Luna is. Closed, they are the icons in its strip.
 */
function ModeSwitch({ folded }: { folded?: boolean }) {
  const mode = useAtlasUi((s) => s.mode);
  const tabByMode = useAtlasUi((s) => s.tab);
  const setMode = useAtlasUi((s) => s.setMode);
  const pick = (id: AtlasMode) => {
    setMode(id);
    unfold("foldL");
    stageTwin(tabByMode[id], focusOf(tabByMode[id], useAtlasUi.getState().focus));
  };
  return (
    <div
      role="tablist"
      aria-label="Modes"
      aria-orientation={folded ? "vertical" : undefined}
      data-atlas-modes
      onKeyDown={(e) => arrows(e, ATLAS_MODES.map((m) => m.id), mode, (id) => pick(id as AtlasMode), "atlas-mode-")}
      className={cn("flex gap-0.5", folded ? "flex-col" : "min-w-0 flex-1")}
    >
      {ATLAS_MODES.map((m) => {
        const on = m.id === mode;
        return (
          <button
            key={m.id}
            id={`atlas-mode-${m.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            aria-label={m.label}
            title={folded ? `Open ${m.label}` : m.label}
            onClick={() => pick(m.id)}
            className={cn("flex h-9 items-center justify-center gap-1.5 text-[13px] whitespace-nowrap transition-colors", folded ? "w-full rounded-[7px]" : "flex-auto rounded-[10px] px-2.5", on ? "bg-panel-3 font-medium text-ink" : "text-muted hover:text-ink")}
          >
            {MODE_ICON[m.id]}
            {folded ? null : m.label}
          </button>
        );
      })}
    </div>
  );
}

/** What the colours on the twin (and in the rows) mean for this focus, in one line. Units say what the scale measures. */
function Legend({ tab, focus }: { tab: TabKey; focus?: AtlasFocus }) {
  const dot = (c: string, l: string) => (
    <span key={l} className="flex items-center gap-1 whitespace-nowrap">
      <span className="size-2 rounded-[3px]" style={{ background: c }} />
      {l}
    </span>
  );
  let body: ReactNode = null;
  if (tab === "rows" && focus === "ripeness") body = <span className="flex items-center gap-1"><span className="h-1.5 w-16 rounded-full" style={{ background: `linear-gradient(90deg,${RIPENESS_STAGES.map((s) => s.color).join(",")})` }} />Unripe to ripe</span>;
  else if (tab === "rows" && focus === "yield") body = <span className="flex items-center gap-1.5"><span className="h-1.5 w-14 rounded-full" style={{ background: "linear-gradient(90deg,#e8eef4,#1f8a4c)" }} />kg/m² in 7 days</span>;
  else if (tab === "rows" && focus === "pests") body = [dot("#e59b1a", "Whitefly · mildew"), dot("#dc4a3d", "Botrytis")];
  else if (tab === "rows" && focus === "growth") body = [dot(GROWTH_COLOR.behind, "Behind"), dot(GROWTH_COLOR.on, "On"), dot(GROWTH_COLOR.stretched, "Stretched")];
  else if (isHeat(focus)) body = <span className="flex items-center gap-1.5"><span className="h-1.5 w-14 rounded-full" style={{ background: HEAT_RAMP_CSS }} />Low · on target · high</span>;
  else if (tab === "forecast") body = [dot(swatchOf("TOMATO"), "Tomato"), dot(swatchOf("CUCUMBER"), "Cucumber")];
  return <span className="flex min-w-0 items-center gap-2 overflow-hidden text-[11px] text-muted">{body}</span>;
}
