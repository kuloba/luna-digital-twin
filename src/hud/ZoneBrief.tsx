import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, MapPin } from "lucide-react";
import { useCallback, useMemo } from "react";
import { cn, formatNumber } from "@/lib/format";
import { healthColor, healthLabel, statusColor, statusLabel } from "@/lib/theme";
import { STAGES, type ZoneId } from "@/sim/types";
import { recentlyVerified } from "@/sim/luna";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin, useViewMode } from "@/sim/store";
import { ZONE_READINGS, ZONE_TANKS, zoneAssets, zoneBatches, zoneSummary, zoneWatch } from "@/sim/zone-brief";
import type { Asset, Metric, SimState } from "@/sim/types";
import { TANKS } from "@/sim/layout";
import { AlertCard } from "./AlertCard";
import { HereActivity, useGraphite1 } from "./HereActivity";
import { Feed, TankCell, WatchRows } from "./RightPanel";
import { RichText } from "./RichText";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { ContextKpis } from "./dock";
import { Eyebrow, markFor, MetricTile, Section, StatusMark } from "./ui";
import { clockNow } from "@/lib/clock";
import { FooterLinks, WorkOnThis, type PageLink } from "./Inspector";
import type { Task, WorkOrder } from "@/studio/ops";

/** The pages that hold each zone's records, two at most, as in the inspector's footer. */
const ZONE_PAGES: Record<ZoneId, PageLink[]> = {
  PROP: [{ page: "crops" }, { page: "equipment" }],
  V1: [{ page: "recipes", param: "V1" }, { page: "irrigation", param: "V1" }],
  V2: [{ page: "recipes", param: "V2" }, { page: "irrigation", param: "V2" }],
  GH: [{ page: "crops" }, { page: "ipm" }],
  HARV: [{ page: "harvest" }, { page: "equipment" }],
  QA: [{ page: "safety" }, { page: "equipment" }],
  PACK: [{ page: "dispatch" }, { page: "equipment" }],
  COLD: [{ page: "dispatch" }, { page: "safety" }],
  UTIL: [{ page: "irrigation" }, { page: "energy" }],
};

/**
 * The Brief tab while a zone is in focus: everything on it is about that
 * zone. "Whole site" flies back out and the site brief returns.
 */
export function ZoneBrief({ zone }: { zone: ZoneId }) {
  const sim = useTwin((s) => s.sim);
  const sum = useMemo(() => zoneSummary(sim, zone), [sim, zone]);
  const now = clockNow();
  const viewDays = useTwin((s) => s.viewDays);
  const offLive = useViewMode() !== "live";
  const at = now + viewDays * 86_400_000;
  const stamp = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  const cards = sim.alerts.filter((a) => a.zoneId === zone && (a.view || a.status === "OPEN" || a.status === "RESOLVING" || recentlyVerified(a, now)));
  const watch = useMemo(() => zoneWatch(sim, zone), [sim, zone]);
  const batches = useMemo(() => zoneBatches(sim, zone), [sim, zone]);
  const ids = useMemo(() => new Set(zoneAssets(sim, zone).map((a) => a.id)), [sim, zone]);
  const tanks = ZONE_TANKS[zone];
  const towers = zone === "V1" || zone === "V2";
  const dockLook = useDockLook();
  // Granite leads with Classic's brief (eyebrow, big title, subtitle, paragraph, counts); the KPI block follows it.
  const g2 = useGraphite2();
  const g1 = useGraphite1();
  const inHere = useCallback((t: string) => t === zone || ids.has(t), [zone, ids]);
  // A task with no place of its own counts here when its batch is here.
  const taskHere = useCallback((t: Task) => (t.target ? inHere(t.target) : batches.some((b) => b.id === t.batchId)), [inHere, batches]);
  const orderHere = useCallback((w: WorkOrder) => ids.has(w.assetId), [ids]);
  return (
    <div className="scroll-thin flex-1 overflow-y-auto pb-6" data-zone-brief={zone}>
      {/* In the dock looks the crumbs above the tabs already say where you are and step back out. */}
      {g2 ? null : <ContextKpis scope="place" />}
      <div className={cn("sticky top-0 z-[1] items-center gap-1.5 border-b border-line bg-panel-2 px-3 py-2", dockLook ? "hidden" : "flex")}>
        <button type="button" onClick={() => twin().flyToZone("SITE")} title="Back to the whole site (Esc)" className="flex h-7 shrink-0 items-center gap-1 rounded-[6px] bg-panel px-2 text-[11.5px] font-medium text-ink-2 ring-1 ring-line ring-inset transition-colors hover:text-ink hover:ring-line-2">
          <ArrowLeft className="size-3.5" /> Whole site
        </button>
        <span className="ml-1 flex min-w-0 items-center gap-1 text-[11.5px] font-medium text-ink-2">
          <MapPin className="size-3.5 shrink-0" />
          <span className="truncate">You're in {sum.short}</span>
        </span>
      </div>
      <div className="px-5 pt-5">
      <Eyebrow>{offLive ? `${viewDays < 0 ? "Replay" : "Forecast"} · ${new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "")} ${stamp}` : `Zone brief · ${stamp}`}</Eyebrow>
      {dockLook && !g2 ? null : (
        <>
          <h2 className="mt-2 font-display text-[28px] leading-[1.1] text-ink">{sum.short}</h2>
          <div className="mt-1 text-[11.5px] text-faint">{sum.name}</div>
        </>
      )}
      <p className="mt-3 text-[14px] leading-[1.55] font-medium text-ink-2">
        <RichText text={sum.headline} />
      </p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        <Count n={sum.alerts} label={sum.alerts === 1 ? "alert" : "alerts"} tone={sum.alerts ? "crit" : "none"} />
        <Count n={watch.length} label="to watch" tone={watch.length ? "warn" : "none"} />
      </div>
      {g2 ? (
        <div className="-mx-5 mt-3">
          <ContextKpis scope="place" />
        </div>
      ) : null}

      {cards.length ? (
        <Section title={`Alerts here · ${cards.filter((c) => c.status === "OPEN").length}`} className="mt-8">
          <div className="flex flex-col gap-2.5">
            <AnimatePresence initial={false}>
              {cards.map((a) => (
                <motion.div key={a.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22 }}>
                  <AlertCard alert={a} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </Section>
      ) : null}

      {watch.length ? (
        <Section title={`To watch · ${watch.length}`} className="mt-8">
          <WatchRows items={watch} />
        </Section>
      ) : null}

      {/* Graphite: this place's own slice of the inbox, right under its alerts and watch list. */}
      {g1 ? <HereActivity match={inHere} target={zone} label={sum.short} className="mt-8" /> : null}

      <div className="mt-8 flex flex-col gap-7">
        <FooterLinks links={ZONE_PAGES[zone]} />
        <WorkOnThis task={taskHere} order={orderHere} />
      </div>

      <Section title={towers ? "Room climate" : "Readings"} action={<span className="font-mono text-[10px] text-faint">{offLive ? (viewDays < 0 ? `recorded · ${stamp}` : `forecast · ${stamp}`) : "live · 1 Hz"}</span>} className="mt-8">
        {towers ? <RoomTiles sim={sim} zone={zone} /> : <ReadingsTable sim={sim} zone={zone} />}
      </Section>

      {towers ? (
        <Section title="Towers" action={<span className="text-[10.5px] text-faint">by batch · click to inspect</span>} className="mt-8">
          <TowerMap sim={sim} zone={zone} />
        </Section>
      ) : null}

      {batches.length ? (
        <Section title={`Batches here · ${batches.length}`} className="mt-8">
          <BatchRows sim={sim} batches={batches.map((b) => b.id)} />
        </Section>
      ) : null}

      {tanks ? (
        <Section title={zone === "UTIL" ? "Tanks" : "Fed from the yard"} action={zone !== "UTIL" ? <button type="button" onClick={() => twin().flyToZone("UTIL")} className="text-[11px] font-medium text-luna-ink hover:underline">View yard →</button> : undefined} className="mt-8">
          <div className={cn("gap-1 rounded-[8px] bg-panel-2 px-2 pt-2.5 pb-2", tanks.length > 6 ? "grid grid-cols-4 gap-y-2" : "flex justify-between")}>
            {tanks.map((id) => (
              <TankCell key={id} id={id} role={TANKS.find((t) => t.id === id)?.role ?? "water"} />
            ))}
          </div>
        </Section>
      ) : null}

      <Section title="Equipment" className="mt-8">
        <EquipmentRows sim={sim} zone={zone} />
      </Section>

      <Section title={offLive ? (viewDays < 0 ? "Log · this zone" : "Planned · this zone") : "Live feed · this zone"} className="mt-8">
        <Feed filter={(e) => !!e.assetId && ids.has(e.assetId)} empty="Nothing logged here yet today." />
      </Section>
      </div>
    </div>
  );
}

function Count({ n, label, tone }: { n: number; label: string; tone: "ok" | "warn" | "crit" | "none" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium ring-1 ring-inset",
        tone === "crit" ? "bg-crit-soft text-crit-ink ring-crit-line" : tone === "warn" ? "bg-warn-soft text-luna-ink ring-warn-line" : tone === "ok" ? "bg-ok-soft text-ok-ink ring-ok-line" : "bg-panel-2 text-muted ring-line",
      )}
    >
      <span className="font-mono tabular">{n}</span> {label}
    </span>
  );
}

function RoomTiles({ sim, zone }: { sim: SimState; zone: ZoneId }) {
  const room = sim.assets[zone];
  const keys = ZONE_READINGS[zone].keys;
  return (
    <div className="grid grid-cols-2 gap-2">
      {keys.map((k) => {
        const m = room.metrics[k];
        return m ? <MetricTile key={k} metric={m} compact pinFor={zone} /> : null;
      })}
    </div>
  );
}

function ReadingsTable({ sim, zone }: { sim: SimState; zone: ZoneId }) {
  const { ids, keys } = ZONE_READINGS[zone];
  const rows = ids.map((id) => sim.assets[id]).filter(Boolean) as Asset[];
  const cols = keys.map((k) => rows.find((r) => r.metrics[k])?.metrics[k]).filter(Boolean) as Metric[];
  const grid = { gridTemplateColumns: `1fr repeat(${cols.length}, 62px)` };
  return (
    <div className="overflow-hidden rounded-[8px] ring-1 ring-line ring-inset">
      <div className="grid items-center gap-1 bg-panel-2 px-2.5 py-1.5 text-[10px] font-medium text-muted" style={grid}>
        <span>Asset</span>
        {cols.map((m) => (
          <span key={m.key} className="truncate text-right" title={m.label}>
            {SHORT[m.key] ?? `${m.label}${m.unit && m.unit.length <= 4 ? ` ${m.unit}` : ""}`}
          </span>
        ))}
      </div>
      {rows.map((a) => {
        const bad = cols.some((c) => a.metrics[c.key] && !inBand(a.metrics[c.key]!));
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => twin().select(a.id, { fly: true })}
            onMouseEnter={() => twin().hover(a.id)}
            onMouseLeave={() => twin().hover(undefined)}
            className="grid w-full items-center gap-1 border-t border-line px-2.5 py-1.5 text-left transition-colors hover:bg-panel-2"
            style={grid}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={cn("size-1.5 shrink-0 rounded-full", bad ? "bg-warn" : "bg-ok")} />
              <span className="font-mono text-[11px] font-medium text-ink">{a.id}</span>
            </span>
            {cols.map((c) => {
              const m = a.metrics[c.key];
              const tone = !m || inBand(m) ? "text-ink" : deviation(m) > 0.35 ? "text-crit" : "text-warn-ink";
              return (
                <span key={c.key} className={cn("text-right font-mono text-[11.5px] tabular", m ? tone : "text-faint")}>
                  {m ? formatNumber(m.value, m.precision) : "—"}
                </span>
              );
            })}
          </button>
        );
      })}
    </div>
  );
}

const SHORT: Partial<Record<Metric["key"], string>> = { temp: "°C", rh: "RH", vpd: "VPD", germination: "Germ %", throughput: "Rate", cycleTime: "Cycle s", co2: "CO₂", load: "Load %", passRate: "Pass %", rejectRate: "Reject %", weightDev: "Wt Δ g", waterTemp: "Water °C", level: "Level %", ec: "EC", ph: "pH" };

const BATCH_TINT = ["#5e9a3a", "#3f7fd6", "#b46bd6", "#e08a3a", "#2fa39a", "#c2557a"];

/** The room's towers from above, two rows of eight, tinted by batch. */
function TowerMap({ sim, zone }: { sim: SimState; zone: ZoneId }) {
  const towers = zoneAssets(sim, zone)
    .filter((a) => a.kind === "TOWER")
    .sort((a, b) => a.id.localeCompare(b.id));
  const selected = useTwin((s) => s.selectedId);
  const rows = [...new Set(towers.map((t) => t.id[0]))];
  const batchIds = [...new Set(towers.map((t) => t.batchId).filter(Boolean))] as string[];
  const tint = (b?: string) => (b ? BATCH_TINT[batchIds.indexOf(b) % BATCH_TINT.length] : undefined);
  return (
    <div className="rounded-[8px] bg-panel-2 p-2.5">
      <div className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <div key={r} className="flex items-center gap-1.5">
            <span className="w-3 font-mono text-[10px] font-medium text-faint">{r}</span>
            <div className="grid flex-1 grid-cols-8 gap-1">
              {towers
                .filter((t) => t.id[0] === r)
                .map((t) => {
                  const c = tint(t.batchId);
                  const warn = t.status === "WATCH" || t.status === "ALERT";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={`${t.id} · ${t.activity}${t.batchId ? ` · ${t.batchId}` : ""}`}
                      onClick={() => twin().select(t.id, { fly: true })}
                      onMouseEnter={() => twin().hover(t.id)}
                      onMouseLeave={() => twin().hover(undefined)}
                      className={cn("relative flex h-7 items-center justify-center rounded-[6px] font-mono text-[9.5px] font-medium transition-transform hover:-translate-y-px", c ? "text-white" : "bg-panel text-faint ring-1 ring-line ring-inset", selected === t.id && "ring-2 ring-select ring-offset-1")}
                      style={c ? { background: c } : undefined}
                    >
                      {t.id.slice(2)}
                      {warn ? <span className="absolute -top-1.5 -right-1.5 flex size-3 items-center justify-center rounded-full bg-panel"><StatusMark mark="warn" size={8} /></span> : null}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 pl-[18px] text-[10.5px] text-muted">
        {batchIds.map((b) => (
          <button key={b} type="button" onClick={() => twin().selectBatch(b, { trace: true })} className="flex items-center gap-1 hover:text-ink">
            <span className="size-2 rounded-[3px]" style={{ background: tint(b) }} />
            <span className="font-mono">{b}</span>
            <span className="text-faint">{sim.batches[b]?.cropName}</span>
          </button>
        ))}
        {towers.some((t) => !t.batchId) ? (
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-[3px] bg-panel ring-1 ring-line-2" /> Empty
          </span>
        ) : null}
      </div>
    </div>
  );
}

function BatchRows({ sim, batches }: { sim: SimState; batches: string[] }) {
  return (
    <div className="overflow-hidden rounded-[8px] ring-1 ring-line ring-inset">
      {batches.map((id) => {
        const b = sim.batches[id];
        const stage = STAGES.find((s) => s.key === b.stage)?.short;
        return (
          <button key={id} type="button" onClick={() => twin().selectBatch(id, { trace: true, fly: true })} className="flex w-full items-center gap-2.5 border-t border-line px-2.5 py-2 text-left transition-colors first:border-t-0 hover:bg-panel-2">
            <StatusMark mark={b.health === "HEALTHY" ? "ok" : b.health === "WATCH" ? "warn" : "crit"} size={7} color={healthColor[b.health]} title={healthLabel[b.health]} />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline gap-1.5">
                <span className="font-mono text-[11px] font-medium text-ink">{id}</span>
                <span className="truncate text-[11.5px] text-ink-2">{b.cropName}</span>
              </span>
              <span className="mt-1 flex items-center gap-2">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-panel-4">
                  <span className="block h-full rounded-full bg-slate-blue" style={{ width: `${Math.round(b.stageProgress * 100)}%` }} />
                </span>
                <span className="shrink-0 text-[10.5px] text-faint">
                  {stage} · day {b.cycleDay}/{b.cycleDays}
                </span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Everything in the zone except towers and glasshouse rows, which have their own views. */
function EquipmentRows({ sim, zone }: { sim: SimState; zone: ZoneId }) {
  const items = zoneAssets(sim, zone)
    .filter((a) => a.kind !== "TOWER" && a.kind !== "ROW" && !ZONE_READINGS[zone].ids.includes(a.id) && !ZONE_TANKS[zone]?.includes(a.id) && a.id !== zone)
    .sort((a, b) => rankStatus(a) - rankStatus(b) || a.id.localeCompare(b.id));
  if (!items.length) return <div className="text-[12px] text-faint">The readings above cover everything in this zone.</div>;
  return (
    <div className="overflow-hidden rounded-[8px] ring-1 ring-line ring-inset">
      {items.map((a) => (
        <button
          key={a.id}
          type="button"
          onClick={() => twin().select(a.id, { fly: true })}
          onMouseEnter={() => twin().hover(a.id)}
          onMouseLeave={() => twin().hover(undefined)}
          className="flex w-full items-center gap-2.5 border-t border-line px-2.5 py-1.5 text-left transition-colors first:border-t-0 hover:bg-panel-2"
        >
          <StatusMark mark={markFor(a.status)} size={7} color={statusColor[a.status]} title={statusLabel[a.status]} />
          <span className="w-[62px] shrink-0 font-mono text-[11px] font-medium text-ink">{a.id}</span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">{a.activity}</span>
          <span className="shrink-0 text-[10.5px] text-faint">{statusLabel[a.status]}</span>
        </button>
      ))}
    </div>
  );
}

const rankStatus = (a: Asset) => (a.status === "ALERT" ? 0 : a.status === "WATCH" ? 1 : a.status === "OFFLINE" ? 2 : a.status === "ACTIVE" ? 3 : 4);
