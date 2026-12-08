import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, BadgeCheck, Bot, Box, Brain, CalendarRange, ChevronDown, ChevronRight, ChevronsUp, ChevronUp, Columns3, Droplets, MapPin, Route, Rows3, Thermometer, Truck } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatNumber } from "@/lib/format";
import { useLook } from "@/lib/look";
import { summarise } from "@/sim/cv";
import { ZONE_BY_ID } from "@/sim/layout";
import { PRESETS, watchList } from "@/sim/luna";
import { hudInsets } from "@/lib/hud";
import { askLuna } from "./luna-chat";
import { LunaMark } from "./ui";
import { inBand } from "@/sim/metrics";
import { SITE_VIEW, twin, useTwin } from "@/sim/store";
import type { Asset, AssetKind, Metric, SimState, ZoneId } from "@/sim/types";
import { ZONE_READINGS, zoneAssets, zoneSummary } from "@/sim/zone-brief";
import { BatchTracker } from "./BatchTracker";
import { KIND_LABEL } from "./Inspector";
import { DockPage } from "./dock-pages";
import { MiniChart } from "./dock-kit";
import { type TabKey } from "./ZoneTable";
import { STRIP_H, ToolStrip } from "./dock-tools";

/**
 * The structure Ember, Halo and Pulse share.
 *
 * - ContextReadout heads the right panel: where you are (campus › place ›
 *   object) and the four numbers that matter there. It follows the camera's
 *   focus and the selection, so the numbers on screen are always about what
 *   you are looking at (fixed KPI cards were not).
 * - ContextDock is the one panel along the bottom: the toolbelt. A pill per
 *   tool (the batch, then every page) over one page with its tool strip. The
 *   dock leads: picking a tool frames its place and sets its overlays (see
 *   src/sim/tools.ts); moving or clicking in the twin never swaps the tool.
 */

/* ------------------------------------------------------------------ */
/* Context: what the user is looking at, and the numbers for it        */
/* ------------------------------------------------------------------ */

export type Tone = "ok" | "warn" | "crit";

export interface CtxTile {
  key: string;
  label: string;
  value: number;
  digits: number;
  unit: string;
  /** Short line under the number. */
  sub?: string;
  data?: number[];
  tone?: Tone;
  /** Signed change to show with an arrow, and what it is against. */
  delta?: { value: number; unit: string; against: string };
}

export interface Ctx {
  level: "site" | "place" | "object";
  crumbs: { label: string; go?: () => void }[];
  title: string;
  /** One plain line: the state in words. */
  line: string;
  tone: Tone;
  /** What the status chip says. */
  status: string;
  hero?: CtxTile;
  tiles: CtxTile[];
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Share of the day's plan that should be harvested by now (05:00–17:00 ramp). */
function paceShare(d = new Date(clockNow())) {
  const h = d.getHours() + d.getMinutes() / 60;
  return Math.min(1, Math.max(0.18, (h - 5) / 12));
}

function metricTile(key: string, m: Metric, label = m.label, data = m.history): CtxTile {
  return { key, label, value: m.value, digits: m.precision, unit: m.unit, data: data.slice(-40), tone: inBand(m) ? undefined : "warn", sub: inBand(m) ? `band ${formatNumber(m.low, m.precision)}–${formatNumber(m.high, m.precision)}` : "outside its band" };
}

/** Average of one metric across a zone's representative assets, as a tile. */
function readingTile(s: SimState, ids: string[], key: Metric["key"]): CtxTile | undefined {
  const ms = ids.map((id) => s.assets[id]?.metrics[key]).filter(Boolean) as Metric[];
  if (!ms.length) return undefined;
  const m = ms[0];
  const value = avg(ms.map((x) => x.value));
  const out = ms.some((x) => !inBand(x));
  return { key, label: m.label, value, digits: m.precision, unit: m.unit, data: m.history.slice(-40), tone: out ? "warn" : undefined, sub: ids.length > 1 ? `avg of ${ids.length}` : out ? "outside its band" : "in band" };
}

function toneOf(s: SimState, filter: (assetId: string, zone: ZoneId) => boolean): Tone {
  const open = s.alerts.filter((a) => a.status === "OPEN" && filter(a.assetId, a.zoneId));
  if (open.some((a) => a.severity === "CRITICAL")) return "crit";
  if (open.some((a) => a.severity === "WARNING")) return "warn";
  return "ok";
}

/** The things to watch on the user's own desk (the same list the shift brief reads from). */
const watched = (s: SimState) => watchList(s, twin().role);

function siteCtx(s: SimState): Omit<Ctx, "crumbs"> {
  const k = s.kpis;
  const share = paceShare();
  const g1 = summarise(Object.values(s.cv.G1.plants), "TOMATO");
  const g2 = summarise(Object.values(s.cv.G2.plants), "TOMATO");
  const g3 = summarise(Object.values(s.cv.G3.plants), "CUCUMBER");
  const w = watched(s);
  const open = s.alerts.filter((a) => a.status === "OPEN").length;
  const tone = toneOf(s, () => true);
  return {
    level: "site",
    title: "Kent CEA Campus",
    line: open ? `${open} alert${open > 1 ? "s" : ""} open · ${w.length} to watch` : w.length ? `${w.length} to watch: ${w.map((x) => x.label).slice(0, 2).join(", ")}` : "Every room in band.",
    tone,
    status: tone === "crit" ? "Needs you" : tone === "warn" ? "Watch" : w.length ? "Nothing urgent" : "All clear",
    hero: { key: "yield", label: "Harvested today", value: k.yieldTodayKg, digits: 0, unit: "kg", data: k.history.yieldTodayKg.slice(-40), delta: { value: (k.yieldTodayKg / Math.max(1, k.yieldPlanKg * share) - 1) * 100, unit: "%", against: "vs plan" } },
    tiles: [
      { key: "grade", label: "Grade-A", value: k.gradeA, digits: 1, unit: "%", data: k.history.gradeA.slice(-40), sub: `target ${formatNumber(k.gradeATarget, 0)} %`, tone: k.gradeA < k.gradeATarget ? "warn" : undefined },
      { key: "towers", label: "Towers growing", value: k.activeTowers, digits: 0, unit: `/ ${k.totalTowers}`, data: k.history.activeTowers.slice(-40), sub: "+ 30 glasshouse rows" },
      { key: "ripe", label: "Ripe in 7 days", value: (g1.readyKg7d + g2.readyKg7d) / 1000, digits: 2, unit: "t", sub: `cucumbers ${formatNumber(g3.readyKg7d / 1000, 2)} t`, data: [g1.stages, g2.stages].flat() },
    ],
  };
}

function placeHero(s: SimState, zone: ZoneId): CtxTile {
  const a = (id: string) => s.assets[id] as Asset | undefined;
  switch (zone) {
    case "GH": {
      const g1 = summarise(Object.values(s.cv.G1.plants), "TOMATO");
      const g2 = summarise(Object.values(s.cv.G2.plants), "TOMATO");
      const g3 = summarise(Object.values(s.cv.G3.plants), "CUCUMBER");
      return { key: "ripe", label: "Tomatoes ripe in 7 days", value: g1.readyKg7d + g2.readyKg7d, digits: 0, unit: "kg", sub: `cucumbers ${formatNumber(g3.readyKg7d)} kg · ${formatNumber(g1.plants + g2.plants + g3.plants)} plants seen` };
    }
    case "V1":
    case "V2": {
      const towers = zoneAssets(s, zone).filter((t) => t.kind === "TOWER");
      const growing = towers.filter((t) => t.status === "ACTIVE").length;
      return { key: "towers", label: "Towers growing", value: growing, digits: 0, unit: `/ ${towers.length}`, sub: towers.length - growing ? `${towers.length - growing} being sanitised` : "all growing" };
    }
    case "HARV":
      return { key: "tph", label: "Line throughput", value: s.kpis.traysPerHour, digits: 0, unit: "trays/h", data: s.kpis.history.traysPerHour.slice(-40), delta: { value: ((s.kpis.traysPerHour - 240) / 240) * 100, unit: "%", against: "vs plan" } };
    case "QA": {
      const m = a("QA-02")?.metrics.passRate;
      if (m) return { ...metricTile("pass", m, "Grade-A pass"), sub: "on the line now" };
      break;
    }
    case "COLD": {
      const rooms = ["CR-1", "CR-2"].map((id) => a(id)).filter(Boolean) as Asset[];
      const p = rooms.reduce((n, r) => n + Number(r.detail?.pallets ?? 0), 0);
      const cap = rooms.reduce((n, r) => n + Number(r.detail?.capacity ?? 0), 0);
      return { key: "pallets", label: "Pallets in cold store", value: p, digits: 0, unit: `/ ${cap}`, sub: `${s.kpis.onTimeDispatch.toFixed(1)} % dispatched on time` };
    }
    case "UTIL": {
      const tanks = zoneAssets(s, "UTIL").filter((t) => t.detail?.daysLeft !== undefined).sort((x, y) => Number(x.detail!.daysLeft) - Number(y.detail!.daysLeft));
      const low = tanks[0];
      if (low) return { key: "runway", label: `Shortest runway · ${low.id}`, value: Number(low.detail!.daysLeft), digits: 1, unit: "days", tone: Number(low.detail!.daysLeft) < 3 ? "warn" : undefined, data: low.metrics.level?.history.slice(-40), sub: low.metrics.level ? `${formatNumber(low.metrics.level.value)} % full` : undefined };
      break;
    }
    case "PROP": {
      const germ = ["GERM-01", "GERM-02", "GERM-03"].map((id) => a(id)?.metrics.germination?.value ?? 0);
      return { key: "germ", label: "Germination", value: avg(germ), digits: 1, unit: "%", sub: "across three chambers", data: a("GERM-01")?.metrics.germination?.history.slice(-40) };
    }
    case "PACK": {
      const seal = a("SEAL-01");
      return { key: "packed", label: "Packed today", value: Number(seal?.detail?.packedToday ?? 0), digits: 0, unit: String(seal?.detail?.format ?? "units").split(" ")[0], sub: seal?.activity };
    }
  }
  const r = ZONE_READINGS[zone];
  return readingTile(s, r.ids, r.keys[0]) ?? { key: "none", label: "Running", value: 0, digits: 0, unit: "" };
}

function placeCtx(s: SimState, zone: ZoneId): Omit<Ctx, "crumbs"> {
  const z = ZONE_BY_ID[zone];
  const sum = zoneSummary(s, zone);
  const r = ZONE_READINGS[zone];
  const hero = placeHero(s, zone);
  const tiles = r.keys.map((k) => readingTile(s, r.ids, k)).filter((t): t is CtxTile => !!t && t.key !== hero.key).slice(0, 3);
  const tone = toneOf(s, (_, zid) => zid === zone);
  return {
    level: "place",
    title: z.name,
    line: `${sum.running} running${sum.idle ? ` · ${sum.idle} idle` : ""}${sum.watch ? ` · ${sum.watch} to watch` : ""}${sum.alerts ? ` · ${sum.alerts} alert${sum.alerts > 1 ? "s" : ""}` : ""}`,
    tone: tone === "ok" && sum.watch ? "warn" : tone,
    status: tone === "crit" ? "Needs you" : tone === "warn" || sum.watch ? "Watch" : "In band",
    hero,
    tiles,
  };
}

function objectCtx(s: SimState, a: Asset): Omit<Ctx, "crumbs"> {
  const ms = Object.entries(a.metrics) as [string, Metric][];
  const alert = s.alerts.find((x) => x.assetId === a.id && x.status === "OPEN");
  const tone: Tone = alert ? (alert.severity === "CRITICAL" ? "crit" : "warn") : a.status === "ALERT" ? "crit" : a.status === "WATCH" ? "warn" : "ok";
  const row = rowTiles(s, a);
  const hero: CtxTile | undefined = row ? row.hero : ms.length ? metricTile(ms[0][0], ms[0][1]) : a.progress !== undefined ? { key: "progress", label: a.activity, value: a.progress * 100, digits: 0, unit: "% done", sub: KIND_LABEL[a.kind] } : undefined;
  return {
    level: "object",
    title: a.name,
    line: alert ? alert.title : a.activity,
    tone,
    status: alert ? (alert.severity === "CRITICAL" ? "Critical" : "Warning") : tone === "warn" ? "Watch" : a.status === "IDLE" ? "Idle" : a.status === "OFFLINE" ? "Offline" : "Running",
    hero,
    tiles: row ? row.tiles : ms.slice(1, 4).map(([k, m]) => metricTile(k, m)),
  };
}

/** A crop row has no sensors of its own: its numbers are what the cameras saw on it. */
function rowTiles(s: SimState, a: Asset): { hero: CtxTile; tiles: CtxTile[] } | undefined {
  if (a.kind !== "ROW" || !a.roomId) return undefined;
  const comp = s.cv[a.roomId];
  const row = comp?.rows.find((r) => r.id === a.id);
  if (!comp || !row) return undefined;
  const sum = summarise(row.plantIds.map((id) => comp.plants[id]), comp.crop);
  const crop = comp.crop === "TOMATO" ? "tomatoes" : "cucumbers";
  return {
    hero: { key: "ripe", label: `Ready to pick in 7 days`, value: sum.readyKg7d, digits: 0, unit: "kg", sub: `${formatNumber(sum.fruits)} ${crop} on the row` },
    tiles: [
      { key: "plants", label: "Plants seen", value: sum.plants, digits: 0, unit: "", data: sum.stages },
      { key: "height", label: "Head height", value: sum.avgHeight, digits: 2, unit: "m" },
      { key: "pests", label: "Pest plants", value: sum.pestPlants, digits: 0, unit: "", tone: sum.pestPlants ? "warn" : undefined },
    ],
  };
}

export function useFocusContext(scope: "auto" | "place" = "auto"): Ctx {
  const sim = useTwin((s) => s.sim);
  const focus = useTwin((s) => s.focus);
  const selectedId = useTwin((s) => s.selectedId);
  const asset = selectedId && scope === "auto" ? sim.assets[selectedId] : undefined;
  const zone: ZoneId | undefined = asset ? asset.zoneId : focus === "SITE" ? undefined : focus;
  const goSite = () => {
    twin().select(undefined);
    twin().flyToZone("SITE");
  };
  const goZone = (z: ZoneId) => () => {
    twin().select(undefined);
    twin().flyToZone(z);
  };
  const crumbs: Ctx["crumbs"] = [{ label: "Campus", go: zone || asset ? goSite : undefined }];
  if (zone) crumbs.push({ label: ZONE_BY_ID[zone].short, go: asset ? goZone(zone) : undefined });
  if (asset) crumbs.push({ label: asset.id });
  const body = asset ? objectCtx(sim, asset) : zone ? placeCtx(sim, zone) : siteCtx(sim);
  return { ...body, crumbs };
}

/* ------------------------------------------------------------------ */
/* Numbers and small charts, per look                                   */
/* ------------------------------------------------------------------ */

/** A big number with its tail dimmed (thousands or decimals), as in the reference dashboards. */
export function SplitNum({ value, digits, className }: { value: number; digits: number; className?: string }) {
  const s = formatNumber(value, digits);
  const cut = s.search(/[.,]/);
  if (cut < 0) return <span className={className}>{s}</span>;
  const comma = s[cut] === ",";
  const head = comma ? s.slice(0, cut + 1) : s.slice(0, cut);
  const tail = comma ? s.slice(cut + 1) : s.slice(cut);
  return (
    <span className={className}>
      {head}
      <span data-num-tail className="opacity-40">
        {tail}
      </span>
    </span>
  );
}

const TONE_TEXT: Record<Tone, string> = { ok: "text-ok", warn: "text-warn", crit: "text-crit" };

/** The dock page behind each number: click a tile and the dock turns to the rows it comes from. */
const TILE_TAB: Record<string, TabKey> = {
  yield: "forecast", ripe: "forecast", grade: "quality", towers: "towers", temp: "climate", rh: "climate", vpd: "climate", co2: "climate", ppfd: "climate", dli: "climate", germination: "climate", germ: "climate",
  level: "tanks", ec: "tanks", ph: "tanks", runway: "tanks", tph: "robots", throughput: "quality", cycleTime: "quality", load: "robots", pass: "quality", passRate: "quality", rejectRate: "quality", weightDev: "quality", pallets: "dispatch", packed: "quality", waterTemp: "quality",
};
const openDock = (tab: TabKey) => window.dispatchEvent(new CustomEvent<TabKey>("luna:dock", { detail: tab }));
const TAB_LABEL = (t: TabKey) => ({ forecast: "Harvest", rows: "Crop rows", towers: "Towers", climate: "Climate", robots: "Robots", quality: "Line & QA", dispatch: "Dispatch", tanks: "Tanks" })[t];

/* ------------------------------------------------------------------ */
/* ContextReadout: the head of the right panel                         */
/* ------------------------------------------------------------------ */

export function ContextReadout({ compact = false }: { compact?: boolean }) {
  const look = useLook();
  const dock = look === "ember" || look === "halo" || look === "pulse";
  const ctx = useFocusContext();
  if (!dock) return null;
  const { hero } = ctx;
  return (
    <div data-ctx data-compact={compact || undefined} className={cn("shrink-0", compact ? "px-2 pt-2" : "px-3 pt-3")}>
      <div data-ctx-card data-tone={ctx.tone} className={cn("relative isolate overflow-hidden rounded-[calc(var(--radius-panel)-8px)] px-4", compact ? "pt-3 pb-3" : "pt-3.5 pb-4")}>
        <span data-ctx-glow aria-hidden />
        <div className="flex items-center gap-1 text-[12px]">
          {ctx.crumbs.map((c, i) => (
            <span key={c.label} className="flex min-w-0 items-center gap-1">
              {i ? <ChevronRight className="size-3 shrink-0 opacity-50" /> : null}
              {c.go ? (
                <button type="button" onClick={c.go} className="truncate rounded-full opacity-70 transition-opacity hover:opacity-100" title={`Back to ${c.label}`}>
                  {c.label}
                </button>
              ) : (
                <span className="truncate font-medium">{c.label}</span>
              )}
            </span>
          ))}
          <span data-ctx-status className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium">
            <span className="size-1.5 rounded-full bg-current" />
            {ctx.status}
          </span>
        </div>
        <motion.div key={ctx.title} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
          <div data-ctx-title className={cn("truncate leading-tight font-[400] tracking-[-0.02em]", compact ? "mt-1 text-[19px]" : "mt-2 text-[22px]")}>
            {ctx.title}
          </div>
          {compact ? null : (
            <div data-ctx-line className="mt-0.5 truncate text-[12.5px] opacity-75" title={ctx.line}>
              {ctx.line}
            </div>
          )}
          {hero ? (
          <div data-ctx-hero className={cn("flex items-end justify-between gap-3", compact ? "mt-2" : "mt-4")}>
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5 whitespace-nowrap">
                  <SplitNum value={hero.value} digits={hero.digits} className={cn("leading-[0.95] font-[300] tracking-[-0.04em] tabular [font-family:var(--lk-num,inherit)]", compact ? "text-[34px]" : "text-[44px]")} />
                  <span className="text-[15px] opacity-70">{hero.unit}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[12px] whitespace-nowrap">
                  <span className="opacity-75">{hero.label}</span>
                  {hero.delta ? (
                    <span className="flex items-center gap-0.5 font-medium">
                      {hero.delta.value >= 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
                      {formatNumber(Math.abs(hero.delta.value), 1)}
                      {hero.delta.unit} <span className="font-normal opacity-70">{hero.delta.against}</span>
                    </span>
                  ) : hero.sub ? (
                    <span className="truncate opacity-60">· {hero.sub}</span>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </motion.div>
      </div>
      <div data-ctx-tiles className={cn("grid grid-cols-3", compact ? "mt-1.5 gap-1.5" : "mt-2 gap-2")}>
        {ctx.tiles.map((t) => (
          <button
            type="button"
            key={`${ctx.title}-${t.key}`}
            data-ctx-tile
            onClick={() => TILE_TAB[t.key] && openDock(TILE_TAB[t.key])}
            title={TILE_TAB[t.key] ? `Show ${TAB_LABEL(TILE_TAB[t.key])} in the dock` : undefined}
            className={cn("relative flex min-w-0 flex-col rounded-[calc(var(--radius-panel)-10px)] bg-panel-2 px-3 text-left ring-1 ring-line ring-inset", compact ? "pt-2 pb-2" : "pt-2.5 pb-2.5")}
          >
            <span className="truncate text-[11px] text-muted">{t.label}</span>
            <span className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
              <SplitNum value={t.value} digits={t.digits} className={cn(compact ? "text-[19px]" : "text-[22px]", "leading-none font-[350] tracking-[-0.03em] text-ink tabular [font-family:var(--lk-num,inherit)]", t.tone && TONE_TEXT[t.tone])} />
              <span className="truncate text-[10.5px] text-muted">{t.unit}</span>
            </span>
            {compact ? null : (
              <span className="mt-2 block h-[26px] overflow-hidden">
                <MiniChart look={look} data={t.data} />
              </span>
            )}
            {t.sub && !compact ? <span className="mt-1.5 truncate text-[10.5px] text-faint">{t.sub}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* In the full panel the card comes apart: crumbs head the panel, the   */
/* numbers open each tab's page and scroll with it.                     */
/* ------------------------------------------------------------------ */

/** Where you are, as the panel's first line: campus › place › object. Each step goes back. */
export function ContextCrumbs() {
  const look = useLook();
  const ctx = useFocusContext();
  if (look !== "ember" && look !== "halo" && look !== "pulse") return null;
  return (
    <nav data-ctx-crumbs aria-label="Where you are" className="flex h-10 shrink-0 items-center gap-1 px-3.5 pt-2 text-[12.5px] leading-none">
      {ctx.crumbs.map((c, i) => {
        const last = i === ctx.crumbs.length - 1;
        return (
          <span key={c.label} className={cn("flex items-center gap-1", last ? "min-w-0" : "shrink-0")}>
            {i ? <ChevronRight className="size-3 shrink-0 text-faint" /> : null}
            {c.go ? (
              <button type="button" onClick={c.go} className="truncate rounded-[6px] px-1 py-0.5 text-muted transition-colors hover:bg-panel-3 hover:text-ink" title={`Back to ${c.label}`}>
                {c.label}
              </button>
            ) : (
              <span className={cn("truncate px-1 font-medium text-ink", ctx.level === "object" && last && "font-mono text-[12px]")}>{c.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

/**
 * The numbers for one subject, at the top of its page: one hero reading in the look's colour and
 * three tiles that open their dock tool. "place" speaks for the zone (or campus) you're in,
 * "object" for the selection, whose name, status and actions the Inspector's header already carries.
 */
export function ContextKpis({ scope }: { scope: "place" | "object" }) {
  const look = useLook();
  const ctx = useFocusContext(scope === "place" ? "place" : "auto");
  if (look !== "ember" && look !== "halo" && look !== "pulse") return null;
  if (scope === "object" && ctx.level !== "object") return null;
  const { hero } = ctx;
  if (!hero && !ctx.tiles.length) return null;
  return (
    <div data-ctx-kpis className="flex flex-col gap-1.5 px-3 pt-3">
      {hero ? (
        <div data-ctx-card data-tone={ctx.tone} className="relative isolate overflow-hidden rounded-[calc(var(--radius-panel)-10px)] px-3.5 pt-3 pb-3">
          <span data-ctx-glow aria-hidden />
          <motion.div key={`${ctx.title}-${hero.key}`} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] opacity-75">{hero.label}</div>
              <div className="mt-1 flex items-baseline gap-1.5 whitespace-nowrap">
                <SplitNum value={hero.value} digits={hero.digits} className="text-[36px] leading-[0.95] font-[300] tracking-[-0.04em] tabular [font-family:var(--lk-num,inherit)]" />
                <span className="text-[14px] opacity-70">{hero.unit}</span>
              </div>
              {hero.delta ? (
                <div className="mt-1.5 flex items-center gap-1 text-[11.5px] whitespace-nowrap">
                  <span className="flex items-center gap-0.5 font-medium">
                    {hero.delta.value >= 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}
                    {formatNumber(Math.abs(hero.delta.value), 1)}
                    {hero.delta.unit}
                  </span>
                  <span className="opacity-70">{hero.delta.against}</span>
                </div>
              ) : hero.sub ? (
                <div className="mt-1.5 truncate text-[11.5px] opacity-65" title={hero.sub}>
                  {hero.sub}
                </div>
              ) : null}
            </div>
            {scope === "place" ? (
              <span data-ctx-status className="flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium">
                <span className="size-1.5 rounded-full bg-current" />
                {ctx.status}
              </span>
            ) : null}
          </motion.div>
        </div>
      ) : null}
      {ctx.tiles.length ? (
        <div data-ctx-tiles className="grid grid-cols-3 gap-1.5">
          {ctx.tiles.map((t) => (
            <button
              type="button"
              key={`${ctx.title}-${t.key}`}
              data-ctx-tile
              onClick={() => TILE_TAB[t.key] && openDock(TILE_TAB[t.key])}
              title={[t.sub, TILE_TAB[t.key] && `Show ${TAB_LABEL(TILE_TAB[t.key])} in the dock`].filter(Boolean).join(" · ") || undefined}
              className="relative flex min-w-0 flex-col rounded-[calc(var(--radius-panel)-12px)] bg-panel-2 px-2.5 pt-2 pb-2 text-left ring-1 ring-line ring-inset"
            >
              <span className="truncate text-[11px] text-muted">{t.label}</span>
              <span className="mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
                <SplitNum value={t.value} digits={t.digits} className={cn("text-[18px] leading-none font-[350] tracking-[-0.03em] text-ink tabular [font-family:var(--lk-num,inherit)]", t.tone && TONE_TEXT[t.tone])} />
                <span className="truncate text-[10.5px] text-muted">{t.unit}</span>
              </span>
              {t.data?.length ? (
                <span className="mt-1.5 block h-[16px] overflow-hidden">
                  <MiniChart look={look} data={t.data} />
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ContextDock: one panel along the bottom, a pill per page            */
/* ------------------------------------------------------------------ */

type DockKey = "batch" | TabKey;

const DOCK_TABS: { key: DockKey; label: string; icon: ReactNode }[] = [
  { key: "batch", label: "Batch", icon: <Route /> },
  { key: "forecast", label: "Harvest", icon: <CalendarRange /> },
  { key: "rows", label: "Crop rows", icon: <Rows3 /> },
  { key: "towers", label: "Towers", icon: <Columns3 /> },
  { key: "climate", label: "Climate", icon: <Thermometer /> },
  { key: "robots", label: "Robots", icon: <Bot /> },
  { key: "quality", label: "Line & QA", icon: <BadgeCheck /> },
  { key: "dispatch", label: "Dispatch", icon: <Truck /> },
  { key: "tanks", label: "Tanks", icon: <Droplets /> },
];

/** Which page an asset's issues count toward. */
const KIND_TAB: Partial<Record<AssetKind, TabKey>> = {
  TOWER: "towers", ROOM: "climate", COMPARTMENT: "climate", HVAC: "climate", GERMINATION: "climate", SEEDER: "climate",
  DOSING: "tanks", TANK: "tanks", AMR: "robots", HARVESTER: "robots", CONVEYOR: "quality", QA: "quality", WASHER: "quality", SEALER: "quality",
  COLD_ROOM: "dispatch", DOCK: "dispatch", TRUCK: "dispatch", ROW: "rows", CAMERA: "rows",
};

const DOCK_H = 216 + STRIP_H;

export function ContextDock() {
  const look = useLook();
  const focus = useTwin((s) => s.focus);
  const sim = useTwin((s) => s.sim);
  const batchId = useTwin((s) => s.batchId);
  const open = useTwin((s) => s.dock.table);
  const setDock = useTwin((s) => s.setDock);
  const touring = useTwin((s) => s.tour.active || s.welcomeOpen);
  // The dock leads: the open tool changes only when someone picks it (a pill, [ ], a tile in the context card).
  const tab = useTwin((s) => s.dockTool) as DockKey;
  const openTool = useTwin((s) => s.openTool);
  const [dir, setDir] = useState(1);
  const [tall, setTall] = useState(false);
  const order = DOCK_TABS.map((t) => t.key);
  const tabRef = useRef(tab);
  const prev = useRef(tab);
  if (prev.current !== tab) {
    setDir(order.indexOf(tab) >= order.indexOf(prev.current) ? 1 : -1);
    prev.current = tab;
  }
  tabRef.current = tab;
  const setTab = (k: DockKey) => openTool(k);

  // The open tool's overlays come back with the page (without moving the camera).
  useEffect(() => {
    twin().setToolSetting(twin().dockTool, {});
  }, []);

  // A tile in the context card asks for its page.
  useEffect(() => {
    const on = (e: Event) => twin().openTool((e as CustomEvent<TabKey>).detail);
    window.addEventListener("luna:dock", on);
    return () => window.removeEventListener("luna:dock", on);
  }, []);

  // [ and ] step through the tools.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key !== "[" && e.key !== "]") return;
      const i = order.indexOf(tabRef.current);
      twin().openTool(order[(i + (e.key === "]" ? 1 : -1) + order.length) % order.length]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Issues per page: open alerts and watch items on the assets each page lists.
  const issues = useMemo(() => {
    const out: Partial<Record<DockKey, { n: number; crit: boolean }>> = {};
    const add = (assetId: string, crit: boolean) => {
      const kind = sim.assets[assetId]?.kind;
      const t = kind && KIND_TAB[kind];
      if (!t) return;
      const cur = out[t] ?? { n: 0, crit: false };
      out[t] = { n: cur.n + 1, crit: cur.crit || crit };
    };
    const seen = new Set<string>();
    for (const a of sim.alerts) if (a.status === "OPEN" && !seen.has(a.assetId)) seen.add(a.assetId), add(a.assetId, a.severity === "CRITICAL");
    for (const w of watched(sim)) if (!seen.has(w.assetId)) seen.add(w.assetId), add(w.assetId, false);
    const b = sim.batches[batchId];
    if (b && b.health !== "HEALTHY") out.batch = { n: 1, crit: b.health !== "WATCH" };
    return out;
  }, [sim, batchId]);

  // The dock's height on :root, so the map controls and toasts stack above it.
  const h = tall ? Math.round(window.innerHeight * 0.46) : DOCK_H;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--dock-stack", `${open && !touring ? h + 50 + 20 : 50 + 20}px`);
    // where the pill row sits: the panel's bar lines up with it
    root.style.setProperty("--dock-pill-y", `${open && !touring ? h + 10 + 20 : 20}px`);
    return () => {
      root.style.removeProperty("--dock-stack");
      root.style.removeProperty("--dock-pill-y");
    };
  }, [open, h, touring]);

  if (look !== "ember" && look !== "halo" && look !== "pulse") return null;
  const b = sim.batches[batchId];

  return (
    <div data-ctx-dock data-open={open || undefined} className={cn("pointer-events-auto absolute z-20 flex flex-col transition-opacity duration-300", touring && "pointer-events-none opacity-0")}>
      <div className="flex items-center gap-2">
        <div data-dock-pills className="scroll-none flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto" role="tablist" aria-label="Dock pages">
          {DOCK_TABS.map((t) => {
            const on = tab === t.key && open;
            const iss = issues[t.key];
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={on}
                data-on={on || undefined}
                onClick={() => (tab === t.key && open ? setDock({ table: false }) : setTab(t.key))}
                title={tab === t.key && open ? "Fold the dock" : undefined}
                className="group flex h-10 shrink-0 items-center gap-2 rounded-full pr-3.5 pl-[7px] text-[13px] whitespace-nowrap"
              >
                <span data-pill-icon className="grid size-[26px] place-items-center rounded-full [&>svg]:size-[13px]">
                  {t.icon}
                </span>
                {t.key === "batch" && b ? (
                  <span title={`Batch ${b.id}`}>{b.id}</span>
                ) : (
                  t.label
                )}
                {iss ? <span data-pill-badge data-crit={iss.crit || undefined} className="-mr-1 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-semibold tabular">{iss.n}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button type="button" data-dock-btn onClick={() => setDock({ table: !open })} className="grid size-10 place-items-center rounded-full" title={open ? "Fold the dock" : "Open the dock"} aria-label={open ? "Fold the dock" : "Open the dock"} aria-expanded={open}>
            <ChevronUp className={cn("size-4 transition-transform duration-300", open && "rotate-180")} />
          </button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            key="body"
            data-dock-body
            initial={{ height: 0, opacity: 0, marginTop: 0 }}
            animate={{ height: h, opacity: 1, marginTop: 10 }}
            exit={{ height: 0, opacity: 0, marginTop: 0 }}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative panel [overflow-x:clip]"
          >
            <button
              type="button"
              data-dock-grip
              onClick={() => setTall((v) => !v)}
              title={tall ? "Shorter (click)" : "Taller (click)"}
              aria-label={tall ? "Make the dock shorter" : "Make the dock taller"}
              className="group absolute top-0 left-1/2 z-20 flex h-3 w-24 -translate-x-1/2 cursor-ns-resize justify-center"
            >
              <span className="mt-[4px] h-1 w-9 rounded-full bg-line-2 opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
            <AnimatePresence initial={false} custom={dir} mode="popLayout">
              <motion.div
                key={tab}
                custom={dir}
                variants={{ enter: (d: number) => ({ x: d * 48, opacity: 0 }), center: { x: 0, opacity: 1 }, exit: (d: number) => ({ x: d * -48, opacity: 0 }) }}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
                className="absolute inset-0 flex flex-col overflow-hidden rounded-[inherit]"
              >
                <ToolStrip tool={tab} />
                <div className="relative min-h-0 flex-1 -mt-2">{tab === "batch" ? <BatchTracker embedded /> : <DockPage tab={tab} sim={sim} focus={focus} />}</div>
              </motion.div>
            </AnimatePresence>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hero over the twin                                                  */
/* ------------------------------------------------------------------ */

const ASK: { w: string; q?: string }[] = [
  { w: "anything" },
  { w: "why V2 is humid", q: "Why is Grow Room V2 running humid?" },
  { w: "what ripens next", q: "What will the tomato compartments yield this week?" },
  { w: "when Stock B runs out", q: "How are the fertigation tanks?" },
];
const HERO_PRESETS = ["What needs me?", "Why is V2 warm?", "Tomato yield", "Tank levels"];

/** Open the right panel on Ask Luna from any state it is folded into. */
export function openLunaPanel() {
  const t = twin();
  t.setRightPanel("luna");
  if (t.rpMode !== "full") t.setRpMode("full");
  if (t.panelCollapsed) t.setPanelCollapsed(false);
  if (t.sheet === "peek") t.setSheet("half");
}

/** Ask from the hero: the conversation continues in the panel, which opens on Ask Luna. */
function askFromHero(text: string) {
  const q = text.trim();
  if (!q) return;
  openLunaPanel();
  askLuna(q);
}

/** The ask box hands the wheel and trackpad to the map, so it never gets in the way of zooming or panning. */
function forwardWheel(e: React.WheelEvent) {
  const host = (window as { __twinGl?: { domElement: HTMLElement } }).__twinGl?.domElement.parentElement;
  if (!host) return;
  const n = e.nativeEvent;
  host.dispatchEvent(new WheelEvent("wheel", { deltaX: n.deltaX, deltaY: n.deltaY, deltaMode: n.deltaMode, ctrlKey: n.ctrlKey, clientX: n.clientX, clientY: n.clientY, bubbles: true, cancelable: true }));
}

/** Middle of the free area between the rail and the right panel (px), so the ask line sits over the campus. */
function useFreeCentre() {
  const rp = useTwin((s) => s.rpMode);
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  void rp;
  const hud = hudInsets(w);
  return (hud.left + w - hud.right) / 2;
}

/** True once the user takes the camera off the default framing (the scene tells us on `luna:camera`). */
function useCameraAway() {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setAway(!!(e as CustomEvent<{ away: boolean }>).detail?.away);
    window.addEventListener("luna:camera", on);
    return () => window.removeEventListener("luna:camera", on);
  }, []);
  return away;
}

export function LookHero() {
  const look = useLook();
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const sky = useTwin((s) => s.sky);
  const exec = useTwin((s) => s.exec);
  const full = useTwin((s) => s.focusMode);
  const panel = useTwin((s) => s.rightPanel);
  const rp = useTwin((s) => s.rpMode);
  const ctx = useFocusContext();
  const [word, setWord] = useState(0);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const away = useCameraAway();
  // A tool that framed somewhere smaller than the campus (Towers, Line & QA…) has zoomed in: the hero tucks away.
  const framedIn = useTwin((s) => s.camera.extent !== SITE_VIEW.extent && !s.camera.pose);
  const cx = useFreeCentre();
  const dockLook = look === "ember" || look === "halo";
  useEffect(() => {
    if (!dockLook || typing) return;
    const t = window.setInterval(() => setWord((w) => (w + 1) % ASK.length), 3200);
    return () => window.clearInterval(t);
  }, [dockLook, typing]);
  if (sky || exec) return null;
  if (look === "pulse") {
    // Pulse: the one reading that matters here, in big dots, always about what you're looking at.
    const { hero } = ctx;
    return (
      <div data-pulse-hero data-hud={full ? undefined : ""} className={cn("pointer-events-none absolute left-1/2 z-[15] flex -translate-x-1/2 flex-col items-center text-center transition-opacity duration-500", full && "opacity-0")}>
        <span data-pulse-dots aria-hidden />
        <motion.span key={ctx.title} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="relative text-[20px] font-[500] tracking-[-0.01em] text-ink">
          {ctx.title}
        </motion.span>
        {hero ? (
          <>
            <span className="relative mt-1.5 flex items-baseline gap-2 whitespace-nowrap">
              <span className="text-[54px] leading-none font-[700] tracking-[0.02em] text-ink tabular [font-family:var(--lk-num)]">{formatNumber(hero.value, hero.digits)}</span>
              <span className="text-[15px] text-ink-2">{hero.unit}</span>
            </span>
            <span className="relative mt-1.5 text-[13px] text-muted">{hero.label}</span>
          </>
        ) : null}
      </div>
    );
  }
  if (!dockLook) return null;
  const h = new Date(clockNow()).getHours();
  const hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  // The big ask line is the default view's headline. Once you're somewhere else (a place, a selection,
  // or you've taken the camera in), it tucks into a slim ask bar under the timeline, so Luna is always one
  // keystroke away. With the chat already open in the panel, the bar steps aside.
  const compact = away || framedIn || !!selectedId || focus !== "SITE";
  const chatOpen = panel === "luna" && rp === "full";
  const hidden = full || (compact && chatOpen);
  const about = selectedId ?? (focus === "SITE" ? "the campus" : ZONE_BY_ID[focus].short);
  const send = () => {
    askFromHero(draft);
    setDraft("");
  };
  const sug = ASK[word];
  const word0 = sug.w;
  return (
    <div
      data-ember-hero
      data-look-hero={compact ? "compact" : "full"}
      data-hud={hidden ? undefined : ""}
      style={{ left: cx }}
      onWheel={forwardWheel}
      className={cn("pointer-events-none absolute z-[15] flex -translate-x-1/2 flex-col items-center text-center transition-[opacity,transform,left] duration-500", hidden && "-translate-y-3 opacity-0 [&_*]:pointer-events-none!")}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {compact ? (
          <motion.form
            key="bar"
            data-hero-bar
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: 0.34, ease: [0.2, 0.8, 0.2, 1] }}
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="pointer-events-auto flex h-11 w-[min(440px,calc(100vw-48px))] items-center gap-2.5 rounded-full pr-1.5 pl-2"
          >
            <span data-hero-mark className="grid size-8 shrink-0 place-items-center rounded-full">
              <LunaMark className="h-[11px] w-[14px]" />
            </span>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Ask Luna about ${about}…`}
              aria-label="Ask Luna"
              data-hero-input
              className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-muted"
            />
            <button type="submit" disabled={!draft.trim()} aria-label="Ask" data-hero-send className="grid size-8 shrink-0 place-items-center rounded-full transition disabled:opacity-40">
              <ArrowUp className="size-4" />
            </button>
          </motion.form>
        ) : (
          <motion.div
            key="hero"
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
            className="flex flex-col items-center"
          >
            <span data-hero-hi className="text-[22px] font-[500] tracking-[-0.01em] text-ink">
              {hi}, Maya. Need a hand?
            </span>
            <form
              data-hero-ask
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
              className="pointer-events-auto relative mt-1 flex w-[min(760px,calc(100vw-280px))] cursor-text items-center justify-center"
            >
              {/* The rotating prompt stands in for the placeholder; typing replaces it in the same big type. */}
              {draft ? null : (
                <span aria-hidden className="pointer-events-none absolute inset-0 flex items-baseline justify-center text-[40px] leading-[1.15] font-[300] tracking-[-0.025em] whitespace-nowrap text-ink-2">
                  {typing ? null : <span className="mr-1 inline-block h-[40px] w-[2px] translate-y-[6px] animate-[blink_1.1s_steps(1)_infinite] bg-ink" />}
                  <span>Just ask me</span>
                  <motion.span key={word0} data-hero-word initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} className="ml-[0.25em] text-ink">
                    {word0}
                  </motion.span>
                </span>
              )}
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onFocus={() => setTyping(true)}
                onBlur={() => setTyping(false)}
                onKeyDown={(e) => {
                  // Tab takes the suggestion on screen, as a search box would.
                  if (e.key === "Tab" && !draft && sug.q) {
                    e.preventDefault();
                    setDraft(sug.q);
                  }
                }}
                aria-label="Ask Luna"
                data-hero-input
                className="h-[46px] w-full bg-transparent text-center text-[40px] leading-[1.15] font-[300] tracking-[-0.025em] text-ink caret-[var(--color-accent,currentColor)] outline-none"
              />
              <span data-hero-rule aria-hidden className="absolute right-[12%] -bottom-1.5 left-[12%] h-px origin-center scale-x-50 opacity-0 transition duration-300" />
            </form>
            <div className="pointer-events-auto mt-4 flex items-center gap-1.5" data-hero-chips>
              {draft.trim() ? (
                <button type="button" onClick={send} data-hero-chip data-primary className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-[500]">
                  Ask Luna <ArrowUp className="size-3.5" />
                </button>
              ) : (
                HERO_PRESETS.map((t) => {
                  const p = PRESETS.find((x) => x.title === t);
                  return p ? (
                    <button key={t} type="button" onClick={() => askFromHero(p.prompt)} data-hero-chip className="h-8 rounded-full px-3.5 text-[12.5px] font-[450] whitespace-nowrap">
                      {t}
                    </button>
                  ) : null;
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The panel folded down: its context card at the dock's height, or a bar */
/* ------------------------------------------------------------------ */

type PanelTab = "brief" | "inspector" | "luna";

/**
 * The right panel when it folds down (dock looks). It takes the dock's shape:
 * a row of pills over one page. The card mode keeps the context card at the
 * dock's height; the bar mode keeps only the pills, in the dock's pill row,
 * so the dock's page runs to the right edge. A pill opens the full panel there.
 */
export function PanelDock({ mode, badge, onOpen }: { mode: "card" | "bar"; badge: number; onOpen: (p: PanelTab) => void }) {
  const setRp = useTwin((s) => s.setRpMode);
  const focus = useTwin((s) => s.focus);
  const selectedId = useTwin((s) => s.selectedId);
  const bar = mode === "bar";
  const pills: { key: PanelTab; icon: ReactNode; title: string; badge?: number }[] = [
    { key: "brief", icon: <MapPin />, title: `Open the panel on ${focus === "SITE" ? "Places" : ZONE_BY_ID[focus].short}`, badge },
    { key: "inspector", icon: <Box />, title: selectedId ? `Open the panel on ${selectedId}` : "Open the panel on the Inspector" },
    { key: "luna", icon: <Brain />, title: "Ask Luna" },
  ];
  return (
    <motion.aside
      data-tour="right-panel"
      data-rp-dock={mode}
      // folding down from the full panel: it settles into place
      initial={{ opacity: 0, y: -18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.36, ease: [0.2, 0.8, 0.2, 1] }}
      className="pointer-events-auto absolute z-20 flex flex-col"
    >
      <div className="flex h-10 shrink-0 items-center gap-1.5" data-panel-pills>
        {pills.map((p) => (
          <button key={p.key} type="button" data-pill onClick={() => onOpen(p.key)} title={p.title} aria-label={p.title} className="relative grid size-10 shrink-0 place-items-center rounded-full">
            <span data-pill-icon className="grid size-[26px] shrink-0 place-items-center rounded-full [&>svg]:size-[13px]">
              {p.icon}
            </span>
            {p.badge ? <span data-pill-badge className="absolute -top-1 -right-1 grid h-[16px] min-w-[16px] place-items-center rounded-full px-1 text-[10px] font-semibold tabular">{p.badge}</span> : null}
          </button>
        ))}
        <span className="flex-1" />
        {bar ? null : (
          <button type="button" data-dock-btn onClick={() => setRp("bar")} className="grid size-10 shrink-0 place-items-center rounded-full" title="Fold to a bar" aria-label="Fold the panel to a bar">
            <ChevronDown className="size-4" />
          </button>
        )}
        <button type="button" data-dock-btn onClick={() => setRp(bar ? "card" : "full")} className="grid size-10 shrink-0 place-items-center rounded-full" title={bar ? "Show the context card" : "Open the full panel"} aria-label={bar ? "Show the context card" : "Open the full panel"}>
          {bar ? <ChevronUp className="size-4" /> : <ChevronsUp className="size-4" />}
        </button>
      </div>
      <AnimatePresence initial={false}>
        {bar ? null : (
          <motion.div
            key="card"
            data-dock-body
            initial={{ height: 0, opacity: 0, marginTop: 0 }}
            animate={{ height: DOCK_H, opacity: 1, marginTop: 10 }}
            exit={{ height: 0, opacity: 0, marginTop: 0 }}
            transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
            className="overflow-hidden panel"
          >
            <ContextReadout compact />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.aside>
  );
}
