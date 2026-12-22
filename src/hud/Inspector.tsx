import { XrayBar } from "./Xray";
import { ArrowRight, BatteryCharging, Box, Brain, Crosshair, MessageSquarePlus, MessageSquareText, MousePointerClick, Route, X } from "lucide-react";
import { useCallback, useMemo, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatDayTime, formatEta, formatKg, formatNumber } from "@/lib/format";
import { cropColor, healthLabel, liquidColor, statusLabel } from "@/lib/theme";
import { TANKS, ZONE_BY_ID } from "@/sim/layout";
import { assetSummary, recentlyVerified } from "@/sim/luna";
import { inBand } from "@/sim/metrics";
import { twin, useTwin } from "@/sim/store";
import type { Asset, AssetKind, Batch, Metric, MetricKey, SimState } from "@/sim/types";
import { STAGES } from "@/sim/types";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { useStudio } from "@/studio/state";
import { useOps, type Task, type WorkOrder } from "@/studio/ops";
import { whenLabel } from "@/studio/data/tasks";
import { Battery, Ring, SlotGrid, TankGauge } from "./gauges";
import { CameraRail, CompartmentVision, EdgeStory, RowVision } from "./inspector-cv";
import { askLuna } from "./luna-chat";
import { ContextKpis } from "./dock";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { AlertCard } from "./AlertCard";
import { NoteThread, useNoteCount } from "./TeamNotes";
import { HereActivity, useGraphite1 } from "./HereActivity";
import { useComments } from "@/sim/comments";
import { EntityChip, RichText } from "./RichText";
import { Eyebrow, Fact, MetricTile, Pill, Progress, Section, type Tone } from "./ui";

export const KIND_LABEL: Record<AssetKind, string> = {
  TOWER: "Grow tower",
  ROOM: "Grow room",
  COMPARTMENT: "Glasshouse compartment",
  DOSING: "Fertigation dosing",
  HVAC: "Climate · HVAC",
  SEEDER: "Seeding line",
  GERMINATION: "Germination chamber",
  AMR: "Autonomous mobile robot",
  HARVESTER: "Robotic harvester",
  CONVEYOR: "Conveyor",
  QA: "Quality station",
  WASHER: "Wash line",
  SEALER: "Packaging",
  COLD_ROOM: "Cold room",
  DOCK: "Dock door",
  TRUCK: "Reefer truck",
  CAMERA: "Luna scout bot",
  ROW: "Crop row · computer vision",
  TANK: "Tank",
  EDGE: "Luna edge node",
};

const statusTone = (a: Asset): Tone => (a.status === "ALERT" ? "crit" : a.status === "WATCH" ? "warn" : a.status === "CHARGING" ? "info" : a.status === "IDLE" || a.status === "OFFLINE" ? "neutral" : "ok");

const TRUCK_PALLETS = 26;
const palletsOn = (a: Asset) => Math.round(((a.metrics.load?.value ?? 0) / 100) * TRUCK_PALLETS);

/** The line under the status pill. It is left out when it only repeats the pill ("Idle" under "Idle"). */
function headerActivity(a: Asset): string | undefined {
  if (a.kind === "TRUCK") return `${a.activity.startsWith("Sealed") ? "Sealed" : "Loading"} · ${palletsOn(a)} of ${TRUCK_PALLETS} pallets`;
  if (a.activity.trim().toLowerCase() === statusLabel[a.status].toLowerCase()) return undefined;
  return a.activity;
}

/* Inspector footers: at most two quiet links to the workspace page that holds the same thing, opened on this id. */
export interface PageLink {
  page: PageId;
  param?: string;
}

function pageLinks(a: Asset, sim: SimState): PageLink[] {
  const batch = a.batchId;
  const crops: PageLink[] = batch ? [{ page: "crops", param: batch }] : [];
  const equipment: PageLink = { page: "equipment", param: a.id };
  switch (a.kind) {
    case "TOWER":
      return crops;
    case "ROW": {
      const comp = sim.cv[a.roomId!];
      const row = comp?.rows.find((r) => r.id === a.id);
      const pest = !!row?.plantIds.some((p) => (comp.plants[p].seen.pestLevel ?? 0) > 0.08);
      return [...crops, ...(pest ? [{ page: "ipm" as const, param: a.id }] : [])];
    }
    case "COMPARTMENT": {
      const comp = sim.cv[a.id];
      const pest = !!comp && Object.values(comp.plants).some((p) => !!p.seen.pest && p.seen.pestLevel > 0.08);
      return [...crops, ...(pest ? [{ page: "ipm" as const, param: a.id }] : [])];
    }
    case "ROOM":
      return [{ page: "recipes", param: a.id }];
    case "HVAC":
      return [{ page: "recipes", param: a.roomId }];
    case "CAMERA":
      return [{ page: "ipm", param: a.roomId }];
    case "EDGE":
      return [{ page: "systems" }];
    case "TANK":
      return [{ page: "irrigation", param: a.id }];
    case "AMR":
    case "DOSING":
    case "SEEDER":
    case "HARVESTER":
    case "CONVEYOR":
    case "WASHER":
    case "SEALER":
      return [equipment];
    case "GERMINATION":
      return [...crops, equipment];
    case "QA":
      return [equipment, ...(batch ? [{ page: "safety" as const, param: batch }] : [])];
    case "COLD_ROOM":
      return [{ page: "safety" }];
    case "DOCK": {
      const truck = a.detail?.truckAtDoor as string | undefined;
      return truck ? [{ page: "dispatch", param: truck }] : [];
    }
    case "TRUCK":
      return [{ page: "dispatch", param: a.id }, ...crops];
    default:
      return [];
  }
}

export function FooterLinks({ links }: { links: PageLink[] }) {
  if (!links.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3">
      {links.slice(0, 2).map((l) => (
        <button key={l.page} type="button" onClick={() => useStudio.getState().open(l.page, l.param)} className="flex h-8 items-center gap-1 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink hover:underline">
          {PAGE_BY_ID[l.page].label}
          <ArrowRight className="size-3" />
        </button>
      ))}
    </div>
  );
}

const WORK_MAX = 5;

/**
 * Open tasks and work orders on whatever is picked, so the job can be opened from the twin. Draws nothing when
 * there is none. The store's arrays are selected as they are and filtered here: a selector that builds a new
 * array each time would loop.
 */
export function WorkOnThis({ task, order, all, className }: { task: (t: Task) => boolean; order: (w: WorkOrder) => boolean; all?: string; className?: string }) {
  const tasks = useOps((s) => s.tasks);
  const orders = useOps((s) => s.workOrders);
  const open = useMemo(() => tasks.filter((t) => t.status !== "done" && task(t)).sort((a, b) => a.dueAt - b.dueAt), [tasks, task]);
  const wos = useMemo(() => orders.filter((w) => w.status !== "done" && order(w)).sort((a, b) => a.dueAt - b.dueAt), [orders, order]);
  if (!open.length && !wos.length) return null;
  const now = clockNow();
  return (
    <Section title="Work on this" className={className}>
      <div className="flex flex-col">
        {open.slice(0, WORK_MAX).map((t) => (
          <WorkRow key={t.id} title={t.title} sub={`Task · ${t.status === "doing" ? "In progress" : "To do"} · due ${whenLabel(t.dueAt, now)}`} onClick={() => useStudio.getState().open("tasks", t.id)} />
        ))}
        {wos.map((w) => (
          <WorkRow key={w.id} title={w.title} sub={`Work order · ${w.status === "scheduled" ? "Scheduled" : "Open"} · due ${whenLabel(w.dueAt, now)}`} onClick={() => useStudio.getState().open("equipment", w.assetId)} />
        ))}
        {open.length > WORK_MAX ? (
          <button type="button" onClick={() => useStudio.getState().open("tasks", all)} className="self-start py-1 text-[12px] font-medium text-ink-2 hover:text-ink hover:underline">
            All tasks ({open.length})
          </button>
        ) : null}
      </div>
    </Section>
  );
}

function WorkRow({ title, sub, onClick }: { title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="-mx-2 flex items-center gap-2 rounded-[7px] px-2 py-1.5 text-left transition-colors hover:bg-panel-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] text-ink">{title}</span>
        <span className="block truncate text-[11px] text-muted">{sub}</span>
      </span>
      <ArrowRight className="size-3 shrink-0 text-faint" />
    </button>
  );
}

export function Inspector() {
  const id = useTwin((s) => s.selectedId);
  if (!id) return <EmptyInspector />;
  return <AssetInspector key={id} id={id} />;
}

function EmptyInspector() {
  return (
    <div className="flex-1 overflow-y-auto px-5 pt-5">
      <div className="flex size-10 items-center justify-center rounded-[8px] bg-panel-2 ring-1 ring-line ring-inset">
        <MousePointerClick className="size-4.5 text-ink-2" />
      </div>
      <h2 className="mt-3 font-display text-[25px] leading-[1.12] text-ink">Select anything in the twin.</h2>
      <p className="mt-2 text-[12.5px] leading-[1.55] text-muted">Towers, rooms, crop rows, robots, tanks and trucks all open here with live readings, the batch they hold and what Luna thinks of them.</p>
      <div className="mt-4 text-[11px] font-medium text-muted">Worth a look</div>
      <div className="mt-2 flex flex-col gap-1.5">
        {[
          ["V2", "Vertical grow room with a climate drift"],
          ["G2-R04", "Tomato row, drawn from camera data"],
          ["EDGE-01", "Why the twin needs almost no bandwidth"],
          ["TANK-B", "Stock tank running low"],
          ["AMR-08", "Robot with a battery problem"],
          ["TRK-2", "Reefer loading for the 14:00 order"],
        ].map(([id, text]) => (
          <div key={id} className="flex items-center gap-2 rounded-[7px] bg-panel-2 px-2.5 py-2 text-[12px] text-muted">
            <EntityChip id={id} />
            {text}
          </div>
        ))}
      </div>
    </div>
  );
}

function AssetInspector({ id }: { id: string }) {
  const sim = useTwin((s) => s.sim);
  const notes = useNoteCount(id);
  // In the dock looks the crumbs above the tabs carry the zone and the ID.
  const dockLook = useDockLook();
  // Granite reads like Classic's brief: eyebrow, big title, subtitle, the summary, then the KPI block.
  const g2 = useGraphite2();
  const g1 = useGraphite1();
  const isThis = useCallback((t: string) => t === id, [id]);
  const a = sim.assets[id];
  // Work pinned to this thing, or to the batch it holds.
  const batchId = a?.batchId;
  const taskHere = useCallback((t: Task) => t.target === id || t.batchId === id || (!!batchId && (t.target === batchId || t.batchId === batchId)), [id, batchId]);
  const orderHere = useCallback((w: WorkOrder) => w.assetId === id, [id]);
  if (!a) return <EmptyInspector />;
  const now = clockNow();
  const alert = sim.alerts.find((x) => x.assetId === id && x.status !== "RESOLVED") ?? sim.alerts.find((x) => x.assetId === id && recentlyVerified(x, now));
  const zone = ZONE_BY_ID[a.zoneId];
  const summary = a.status === "IDLE" ? null : assetSummary(a, sim);
  return (
    <div className="scroll-thin flex-1 overflow-y-auto">
      <div className={g2 ? "px-5 pt-5" : "sticky top-0 z-10 border-b border-line bg-panel/95 px-5 pt-4 pb-3.5 backdrop-blur"}>
        <div className="flex items-center gap-2">
          {/* The same blue box as the selection on the canvas. */}
          <Box className="size-3.5 shrink-0 text-select" aria-hidden />
          <Eyebrow className="-ml-0.5 truncate">
            {KIND_LABEL[a.kind]}
            {dockLook ? null : ` · ${zone.short}`}
          </Eyebrow>
          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            <HeaderButton title="Frame in view" onClick={() => twin().flyToAsset(id)}>
              <Crosshair className="size-3.5" />
            </HeaderButton>
            <HeaderButton title={notes ? `Team notes (${notes} open) · add a note` : "Leave a note for the team"} onClick={() => useComments.getState().compose()} badge={notes}>
              {notes ? <MessageSquareText className="size-3.5" /> : <MessageSquarePlus className="size-3.5" />}
            </HeaderButton>
            <HeaderButton title="Ask Luna about this" onClick={() => askLuna(`Tell me about ${id}`)}>
              <Brain className="size-3.5" />
            </HeaderButton>
            <HeaderButton title="Close" onClick={() => twin().select(undefined)}>
              <X className="size-3.5" />
            </HeaderButton>
          </div>
        </div>
        <h2 className={g2 ? "mt-2 font-display text-[28px] leading-[1.1] text-ink" : "mt-1 truncate text-[18px] leading-tight font-semibold tracking-[-0.015em] text-ink"}>{a.name}</h2>
        <div className="mt-1.5 flex min-w-0 items-center gap-2">
          {dockLook ? null : <span className="shrink-0 font-mono text-[11px] whitespace-nowrap text-muted">{a.id}</span>}
          <Pill tone={statusTone(a)} dot>
            {statusLabel[a.status]}
          </Pill>
          {headerActivity(a) ? <span className="truncate text-[11.5px] text-muted">{headerActivity(a)}</span> : null}
        </div>
      </div>
      {/* An idle machine says so in its header; its summary would only restate readings it no longer makes. */}
      {g2 && summary ? (
        <p className="mt-3 px-5 text-[14px] leading-[1.55] font-medium text-ink-2">
          <RichText text={summary} />
        </p>
      ) : null}
      <ContextKpis scope="object" />
      <div className="flex flex-col gap-7 px-5 pt-5 pb-8">
        {g2 || !summary ? null : (
          <p className="text-[12.5px] leading-[1.6] text-ink-2">
            <RichText text={summary} chipSize="sm" />
          </p>
        )}
        {alert ? <AlertCard alert={alert} /> : null}
        <Body a={a} sim={sim} />
        <DetailFacts a={a} />
        {/* Graphite: this thing's own slice of the inbox (Luna's threads and the team's notes on it); the site-wide inbox is the top bar's. */}
        {g1 ? <HereActivity match={isThis} target={id} label={id} /> : <NoteThread target={id} />}
        <FooterLinks links={pageLinks(a, sim)} />
        <WorkOnThis task={taskHere} order={orderHere} all={id} />
      </div>
      <XrayBar />
    </div>
  );
}

function HeaderButton({ title, onClick, children, badge }: { title: string; onClick: () => void; children: ReactNode; badge?: number }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="relative flex size-7 items-center justify-center rounded-[6px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
      {children}
      {badge ? <span className="absolute -top-0.5 -right-0.5 flex h-[14px] min-w-[14px] items-center justify-center rounded-full bg-select px-[3px] font-mono text-[11px] leading-none font-semibold text-white ring-2 ring-panel">{badge}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Per-kind bodies                                                    */
/* ------------------------------------------------------------------ */

function Body({ a, sim }: { a: Asset; sim: SimState }) {
  switch (a.kind) {
    case "TOWER":
      return <TowerBody a={a} sim={sim} />;
    case "ROOM":
      return <RoomBody a={a} sim={sim} />;
    case "COMPARTMENT":
      return (
        <>
          <CompartmentVision compId={a.id} />
          <Tiles title="Climate" a={a} keys={["temp", "rh", "vpd", "co2", "ppfd", "dli"]} />
          <Linked ids={[`CAM-${a.id}`, "EDGE-01", "MIX-01", "CO2-01"]} />
          {a.batchId ? <BatchCard id={a.batchId} /> : null}
        </>
      );
    case "ROW":
      return (
        <>
          <RowVision rowId={a.id} compId={a.roomId!} />
          <Linked ids={[a.roomId!, `CAM-${a.roomId}`, "EDGE-01"]} />
        </>
      );
    case "CAMERA":
      return (
        <>
          <CameraRail compId={a.roomId!} />
          <Linked ids={[a.roomId!, "EDGE-01"]} />
        </>
      );
    case "EDGE":
      return (
        <>
          <EdgeStory />
          <Tiles title="Node" a={a} keys={["throughput", "power"]} />
        </>
      );
    case "AMR":
      return <AmrBody a={a} sim={sim} />;
    case "TANK":
      return <TankBody a={a} />;
    case "DOSING":
      return <DosingBody a={a} />;
    case "COLD_ROOM":
      return <ColdRoomBody a={a} sim={sim} />;
    case "TRUCK":
      return <TruckBody a={a} sim={sim} />;
    case "DOCK":
      return <DockBody a={a} sim={sim} />;
    case "QA":
      return <QaBody a={a} sim={sim} />;
    case "HVAC":
      return (
        <>
          <Tiles title="Unit" a={a} keys={["temp", "flow", "power"]} />
          <Tiles title={`Room ${a.roomId}`} a={sim.assets[a.roomId!]} keys={["temp", "rh", "vpd"]} compact />
        </>
      );
    default:
      return (
        <>
          {a.batchId && sim.batches[a.batchId] ? <BatchCard id={a.batchId} /> : null}
          {/* An idle machine has no live cycle: its readings would only read as faults, so the header's Idle says it. */}
          {a.status !== "IDLE" && Object.keys(a.metrics).length ? <Tiles title="Live readings" a={a} keys={Object.keys(a.metrics) as MetricKey[]} /> : null}
          {a.progress !== undefined && a.status !== "IDLE" ? (
            <div className="flex items-center gap-3 rounded-[8px] bg-panel-2 px-3 py-2.5">
              <span className="text-[11.5px] text-muted">Cycle progress</span>
              <Progress value={a.progress} className="flex-1" />
              <span className="font-mono text-[11px] text-ink-2">{formatNumber(a.progress * 100)} %</span>
            </div>
          ) : null}
        </>
      );
  }
}

function Tiles({ title, a, keys, compact }: { title: ReactNode; a: Asset; keys: MetricKey[]; compact?: boolean }) {
  const ms = keys.map((k) => a.metrics[k]).filter(Boolean) as Metric[];
  if (!ms.length) return null;
  return (
    <Section title={title}>
      <div className="grid grid-cols-2 gap-2">
        {ms.map((m, i) => (
          // An odd last tile spans the row instead of leaving a hole beside it.
          <MetricTile key={m.key} metric={m} compact={compact} pinFor={a.id} className={cn(i === ms.length - 1 && ms.length % 2 === 1 && "col-span-2")} />
        ))}
      </div>
    </Section>
  );
}

function Linked({ ids }: { ids: string[] }) {
  return (
    <Section title="Linked">
      <div className="flex flex-wrap gap-1.5">
        {ids.map((id) => (
          <EntityChip key={id} id={id} />
        ))}
      </div>
    </Section>
  );
}

// Detail keys that another part of the inspector already shows (or that only feed a number shown elsewhere).
const HIDDEN_FACTS = new Set(["role", "filling", "daysLeft", "tankA", "tankB", "acid", "pallets", "capacity", "destination", "departs", "truckAtDoor", "nextSlot"]);

/** Label and unit for every detail key the seed uses. A unit is added only to a bare number; text values carry their own. */
const FACT: Record<string, [label: string, unit?: string]> = {
  photoperiod: ["Photoperiod"],
  spectrum: ["Light spectrum"],
  lightsOn: ["Lights on"],
  lightsOff: ["Lights off"],
  towers: ["Towers in room"],
  tiers: ["Tiers per tower"],
  trays: ["Trays"],
  recipe: ["Recipe"],
  lastIrrigation: ["Last irrigation"],
  stages: ["Cooling stage"],
  dehumidifier: ["Dehumidifier"],
  filter: ["Filter"],
  pump2: ["Pump 2"],
  sownToday: ["Sown today", "plugs"],
  seedSingulation: ["Seed singulation"],
  nextBatch: ["Next batch"],
  dark: ["Dark phase"],
  hours: ["Time in chamber", "h"],
  crop: ["Crop"],
  area: ["Growing area"],
  sensors: ["Canopy sensors"],
  avgFruitWeight: ["Avg fruit weight"],
  cameras: ["Cameras"],
  passInterval: ["Pass interval"],
  edgeModels: ["Edge models"],
  imagesKeptOnSite: ["Images kept on site"],
  bladeHours: ["Blade hours", "h"],
  visionModel: ["Vision model"],
  traysToday: ["Trays today"],
  speed: ["Belt speed"],
  length: ["Belt length"],
  target: ["Target weight"],
  tare: ["Tare"],
  lastCal: ["Last calibration"],
  model: ["Grader model"],
  checks: ["Checks"],
  camerasOnline: ["Cameras online"],
  pending: ["Swabs pending", "swabs"],
  nextResult: ["Next result"],
  panel: ["Test panel"],
  lastPositive: ["Last positive swab"],
  sanitiser: ["Sanitiser"],
  chiller: ["Chiller"],
  format: ["Pack format"],
  labels: ["Labels"],
  packedToday: ["Packed today", "packs"],
  door: ["Door"],
  seal: ["Door seal"],
  leveller: ["Dock leveller"],
  airCurtain: ["Air curtain"],
  carrier: ["Carrier"],
  sealed: ["Sealed"],
  source: ["Source"],
  concentration: ["Concentration"],
  lastFill: ["Last fill"],
  valves: ["Valves"],
  drainShare: ["Drain share"],
  reuse: ["Reuse"],
  supplier: ["Supplier"],
  storedEnergy: ["Stored energy"],
  nightDraw: ["Night draw"],
  gpus: ["GPUs"],
  models: ["Models"],
  uplink: ["Uplink"],
  latency: ["Latency"],
  fleet: ["Fleet"],
  firmware: ["Firmware"],
  odometer: ["Odometer"],
};
const factLabel = (k: string): [label: string, unit?: string] => FACT[k] ?? [k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase())];

function DetailFacts({ a }: { a: Asset }) {
  const entries = Object.entries(a.detail ?? {}).filter(([k, v]) => !HIDDEN_FACTS.has(k) && v !== "");
  if (!entries.length) return null;
  return (
    <Section title="Details">
      <div className="rounded-[8px] bg-panel-2 px-3 py-1">
        {entries.map(([k, v]) => {
          const [label, unit] = factLabel(k);
          return (
            <Fact key={k} label={label} mono={typeof v === "number"}>
              {typeof v === "number" ? `${formatNumber(v)}${unit ? ` ${unit}` : ""}` : String(v)}
            </Fact>
          );
        })}
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Batch card                                                         */
/* ------------------------------------------------------------------ */

export function BatchCard({ id, compact }: { id: string; compact?: boolean }) {
  const b = useTwin((s) => s.sim.batches[id]) as Batch | undefined;
  const tracing = useTwin((s) => s.layers.trace && s.batchId === id);
  if (!b) return null;
  const stage = STAGES.find((st) => st.key === b.stage)!;
  const tone: Tone = b.health === "HEALTHY" ? "ok" : b.health === "WATCH" ? "warn" : "crit";
  const color = cropColor[b.cropType];
  return (
    <Section
      title="Batch"
      action={
        <button type="button" onClick={() => twin().selectBatch(id, { trace: !tracing })} className={cn("flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium ring-1 ring-inset", tracing ? "bg-luna-soft text-luna-ink ring-luna-line" : "text-muted ring-line-2 hover:text-ink")}>
          <Route className="size-3" /> {tracing ? "Tracing" : "Trace route"}
        </button>
      }
    >
      <div className="rounded-[8px] bg-panel-2 p-3">
        <div className="flex items-start gap-3">
          <Ring value={b.cycleDay / b.cycleDays} size={46} stroke={4} color={color.leaf}>
            <span className="font-mono text-[11px] font-medium text-ink">{b.cycleDay}d</span>
          </Ring>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <EntityChip id={b.id} />
              <Pill tone={tone}>{healthLabel[b.health]}</Pill>
            </div>
            <div className="mt-1 truncate text-[13px] font-semibold text-ink">
              {b.cropName} · {b.variety}
            </div>
            <div className="text-[11.5px] text-muted">
              {stage.label} · day {b.cycleDay} of {b.cycleDays}
            </div>
          </div>
        </div>
        {!compact ? (
          <>
            <p className="mt-2.5 text-[11.5px] leading-[1.5] text-ink-2">{b.headline}</p>
            <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-line pt-2.5">
              <MiniStat label="Forecast" value={formatKg(b.forecastKg)} />
              <MiniStat label="Grade A" value={`${formatNumber(b.gradeA * 100, 1)} %`} />
              <MiniStat label={b.cropType === "TOMATO" || b.cropType === "CUCUMBER" ? "Plants" : "Trays"} value={formatNumber(b.cropType === "TOMATO" || b.cropType === "CUCUMBER" ? b.plants : b.trays)} />
            </div>
            {b.order ? (
              <div className="mt-2.5 flex items-center gap-2 rounded-[6px] bg-panel px-2.5 py-1.5 text-[11.5px] text-ink-2 ring-1 ring-line ring-inset">
                <span className="truncate">
                  {b.order.id} · {b.order.customer}
                </span>
                <span className="ml-auto shrink-0 font-mono text-[11px] text-muted">{formatNumber(b.order.cases)} cs</span>
                <EntityChip id={b.order.truckId} size="sm" />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Section>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[11px] text-muted">{label}</span>
      <span className="font-mono text-[12.5px] font-medium text-ink">{value}</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Towers + rooms                                                     */
/* ------------------------------------------------------------------ */

function TowerBody({ a, sim }: { a: Asset; sim: SimState }) {
  const room = sim.assets[a.roomId!];
  const b = a.batchId ? sim.batches[a.batchId] : undefined;
  const flow = a.metrics.flow?.value ?? 0;
  return (
    <>
      <div className="flex gap-3">
        <TowerGlyph growth={b ? b.cycleDay / b.cycleDays : 0} color={b ? cropColor[b.cropType].leaf : "#cbd5e1"} accent={b ? cropColor[b.cropType].accent : undefined} irrigating={flow > 2} />
        <div className="grid flex-1 grid-cols-2 content-start gap-2">
          {(["ec", "ph", "waterTemp", "do"] as MetricKey[]).map((k) => (a.metrics[k] ? <MetricTile key={k} metric={a.metrics[k]!} compact pinFor={a.id} /> : null))}
        </div>
      </div>
      {b ? <BatchCard id={b.id} /> : null}
      <Tiles title="Light and irrigation" a={a} keys={["ppfd", "flow"]} />
      <Tiles
        title={
          <button type="button" onClick={() => twin().select(room.id, { fly: true })} className="hover:underline">
            Room climate · {room.id}
          </button>
        }
        a={room}
        keys={["temp", "rh", "vpd", "co2"]}
        compact
      />
    </>
  );
}

/** Six-tier tower elevation: trays fill in as the crop grows; drips run while irrigating. */
function TowerGlyph({ growth, color, accent, irrigating }: { growth: number; color: string; accent?: string; irrigating: boolean }) {
  const tiers = 6;
  return (
    <div className="relative flex w-[92px] shrink-0 flex-col gap-1 rounded-[8px] bg-[linear-gradient(180deg,#fbf3ff,#f4f7fa)] p-2 ring-1 ring-line ring-inset">
      {Array.from({ length: tiers }, (_, i) => (
        <div key={i} className="relative h-[19px] rounded-[4px] bg-panel ring-1 ring-line">
          <div className="absolute inset-x-1 top-px h-[2px] rounded-full bg-[#ffd9f3]" />
          <div className="absolute inset-x-1 bottom-[3px] flex items-end justify-between">
            {Array.from({ length: 5 }, (_, k) => (
              <span key={k} className="rounded-t-full transition-all duration-700" style={{ width: 9, height: 3 + growth * 9, background: color, opacity: 0.85 }} />
            ))}
          </div>
          {accent && growth > 0.6 ? <span className="absolute right-2 bottom-1 size-[5px] rounded-full" style={{ background: accent }} /> : null}
        </div>
      ))}
      {irrigating ? <div className="absolute top-2 bottom-2 left-[7px] w-[2px] animate-pulse rounded-full bg-[#5aa9e6]" /> : null}
      <div className="mt-0.5 text-center font-mono text-[11px] text-faint">{irrigating ? "irrigating" : "6 tiers"}</div>
    </div>
  );
}

function RoomBody({ a, sim }: { a: Asset; sim: SimState }) {
  const towers = Object.values(sim.assets).filter((t) => t.kind === "TOWER" && t.roomId === a.id);
  const rows = [...new Set(towers.map((t) => t.id[0]))];
  return (
    <>
      <Tiles title="Climate" a={a} keys={["temp", "rh", "vpd", "co2"]} />
      <Tiles title="Light" a={a} keys={["ppfd", "dli"]} />
      <Section title={`Towers · ${towers.filter((t) => t.batchId).length} of ${towers.length} planted`}>
        <div className="flex flex-col gap-1.5 rounded-[8px] bg-panel-2 p-2.5">
          {rows.map((r) => (
            <div key={r} className="flex items-center gap-1.5">
              <span className="w-3 font-mono text-[11px] text-faint">{r}</span>
              {towers
                .filter((t) => t.id.startsWith(r))
                .map((t) => {
                  const b = t.batchId ? sim.batches[t.batchId] : undefined;
                  const warn = Object.values(t.metrics).some((m) => m && m.key !== "flow" && !inBand(m));
                  return (
                    <button
                      key={t.id}
                      type="button"
                      title={`${t.id} · ${t.activity}`}
                      onClick={() => twin().select(t.id, { fly: true })}
                      onMouseEnter={() => twin().hover(t.id)}
                      onMouseLeave={() => twin().hover(undefined)}
                      className={cn("relative h-7 flex-1 rounded-[6px] ring-1 transition ring-inset hover:-translate-y-px", warn ? "ring-[#e59b1a]" : "ring-black/5")}
                      style={{ background: b ? cropColor[b.cropType].leaf : "#e2e8f0", opacity: b ? 0.35 + (b.cycleDay / b.cycleDays) * 0.65 : 1 }}
                    >
                      {t.activity === "Irrigating" ? <span className="absolute top-1 right-1 size-1.5 rounded-full bg-[#5aa9e6]" /> : null}
                    </button>
                  );
                })}
            </div>
          ))}
          <div className="mt-0.5 flex items-center gap-3 text-[11px] text-faint">
            <span>shade = days to harvest</span>
            <span className="flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-[#5aa9e6]" /> irrigating
            </span>
            <span className="flex items-center gap-1">
              <span className="size-2 rounded-[3px] ring-1 ring-[#e59b1a]" /> off-recipe
            </span>
          </div>
        </div>
      </Section>
      <Linked ids={[`HVAC-${a.id}`, `DOS-${a.id}`]} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Robots                                                             */
/* ------------------------------------------------------------------ */

function AmrBody({ a, sim }: { a: Asset; sim: SimState }) {
  const r = sim.amrs[a.id];
  const battery = a.metrics.battery!;
  const m = r.mission;
  const remaining = m ? Math.max(0, (m.length - r.travelled) / r.speed) : 0;
  return (
    <>
      <div className="flex items-center gap-3 rounded-[8px] bg-panel-2 p-3">
        <Ring value={battery.value / 100} size={58} stroke={5} color={r.state === "CHARGING" ? "#3f7fd6" : battery.value < 25 ? "#dc4a3d" : battery.value < 40 ? "#e59b1a" : "#2f9e5b"}>
          <span className="font-mono text-[13px] font-medium text-ink">{formatNumber(battery.value)} %</span>
        </Ring>
        <div className="min-w-0 flex-1">
          <div className="text-[11.5px] leading-[1.45] text-muted">
            {r.state === "CHARGING" ? "On the hub pad · back in service at 92 %" : `${formatNumber(r.speed, 1)} m/s · drain ${r.drain > 1 ? `${r.drain}× fleet avg` : "normal"}`}
          </div>
        </div>
        {r.state !== "CHARGING" && !r.recall ? (
          <button type="button" onClick={() => twin().recallAmr(a.id)} className="flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] bg-panel px-2.5 text-[11.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:text-ink">
            <BatteryCharging className="size-3.5" /> Send to charge
          </button>
        ) : r.recall && r.state !== "CHARGING" ? (
          <span className="text-[11px] text-luna-ink">Heading to pad…</span>
        ) : null}
      </div>
      {m ? (
        <Section title="Mission" action={<span className="font-mono text-[11px] text-faint">{m.id}</span>}>
          <div className="rounded-[8px] bg-panel-2 p-3">
            <div className="text-[13px] font-semibold text-ink">{m.label}</div>
            {/* The payload text already counts its trays ("16 trays · 186 kg"), so it is shown once. */}
            <div className="mt-1 text-[11.5px] text-muted">{m.payload}</div>
            <div className="mt-2.5 flex items-center gap-2">
              <Progress value={r.travelled / m.length} tone="luna" className="flex-1" />
              <span className="font-mono text-[11px] text-ink-2">{remaining < 60 ? `${Math.round(remaining)} s` : `${Math.round(remaining / 60)} min`}</span>
            </div>
            {m.batchId ? (
              <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-faint">
                Carrying <EntityChip id={m.batchId} size="sm" />
              </div>
            ) : null}
          </div>
        </Section>
      ) : null}
      <Section title="Fleet">
        <div className="grid grid-cols-5 gap-1.5">
          {Object.values(sim.amrs).map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => twin().select(o.id, { fly: true })}
              className={cn("flex flex-col items-center gap-1 rounded-[6px] px-1 py-1.5 ring-1 ring-inset", o.id === a.id ? "bg-luna-soft ring-luna-line" : "bg-panel-2 ring-transparent hover:ring-line-2")}
            >
              <span className="font-mono text-[11px] text-ink-2">{o.id.slice(4)}</span>
              <Battery value={sim.assets[o.id].metrics.battery!.value} charging={o.state === "CHARGING"} className="scale-90" />
            </button>
          ))}
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Tanks + dosing                                                     */
/* ------------------------------------------------------------------ */

const FEEDS: Record<string, string[]> = {
  "RAIN-01": ["MIX-01"],
  "TANK-A": ["DOS-V1", "DOS-V2", "MIX-01"],
  "TANK-B": ["DOS-V1", "DOS-V2", "MIX-01"],
  "TANK-ACID": ["DOS-V1", "DOS-V2", "MIX-01"],
  "MIX-01": ["G1", "G2", "G3"],
  "DRAIN-01": ["MIX-01"],
  "CO2-01": ["G1", "G2", "G3"],
  "BUF-01": ["G1", "G2", "G3"],
};

function TankBody({ a }: { a: Asset }) {
  const spec = TANKS.find((t) => t.id === a.id)!;
  const level = a.metrics.level!;
  const days = a.detail?.daysLeft as number | undefined;
  const others = (Object.keys(a.metrics) as MetricKey[]).filter((k) => k !== "level");
  const color = liquidColor[spec.role];
  return (
    <>
      <div className="flex items-stretch gap-4 rounded-[8px] bg-panel-2 p-3">
        <TankGauge level={level.value} color={color} low={spec.role === "drain" ? undefined : level.low} warn={a.status === "WATCH"} width={64} height={132} />
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div>
            <div className="text-[11px] text-muted">Level</div>
            <div className="flex items-baseline gap-1">
              <span className="text-[34px] leading-none font-light tracking-[-0.035em] text-ink tabular">{formatNumber(level.value, 1)}</span>
              <span className="text-[11px] text-muted">%</span>
            </div>
            <div className="mt-1 text-[11px] text-muted">of {String(a.detail?.capacity ?? "")}</div>
          </div>
          {days ? (
            <div className={cn("rounded-[6px] px-2.5 py-1.5 text-[11.5px] ring-1 ring-inset", days < 3 ? "bg-warn-soft text-luna-ink ring-warn-line" : "bg-panel text-ink-2 ring-line")}>
              <span className="font-mono font-medium">{formatNumber(days, 1)} days</span> at today's draw
              {days < 3 ? " · reorder today" : ""}
            </div>
          ) : (
            <div className="rounded-[6px] bg-panel px-2.5 py-1.5 text-[11.5px] text-ink-2 ring-1 ring-line ring-inset">{a.activity}</div>
          )}
          <SparkRow metric={level} />
        </div>
      </div>
      {others.length ? <Tiles title="Quality" a={a} keys={others} /> : null}
      <Section title="Feeds">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-faint">
          {FEEDS[a.id]?.map((id) => (
            <EntityChip key={id} id={id} />
          ))}
        </div>
      </Section>
    </>
  );
}

function SparkRow({ metric }: { metric: Metric }) {
  const h = metric.history.slice(-60);
  const lo = Math.min(...h);
  const hi = Math.max(...h);
  const trend = h[h.length - 1] - h[0];
  return (
    <div className="flex items-center gap-2 text-[11px] text-faint">
      <span>last 60 s</span>
      <span className={cn("font-mono", trend < -0.05 ? "text-warn-ink" : trend > 0.05 ? "text-ok" : "text-faint")}>
        {trend >= 0 ? "▲" : "▼"} {formatNumber(Math.abs(trend), 2)} pts
      </span>
      <span className="ml-auto font-mono">
        {formatNumber(lo, 1)}–{formatNumber(hi, 1)}
      </span>
    </div>
  );
}

function DosingBody({ a }: { a: Asset }) {
  const d = a.detail ?? {};
  const tanks = [
    // These are this station's own day tanks, not the bulk stock tanks on the yard.
    { label: "Day tank A", v: Number(d.tankA ?? 0), c: liquidColor.stockA },
    { label: "Day tank B", v: Number(d.tankB ?? 0), c: liquidColor.stockB },
    { label: "Day tank acid", v: Number(d.acid ?? 0), c: liquidColor.acid },
  ];
  return (
    <>
      <Section title="Day tanks">
        <div className="flex items-end justify-around rounded-[8px] bg-panel-2 px-3 pt-3 pb-2">
          {tanks.map((t) => (
            <div key={t.label} className="flex flex-col items-center gap-1">
              <TankGauge level={t.v} color={t.c} low={25} width={40} height={70} />
              <span className="text-center text-[11px] leading-tight font-medium text-ink-2">{t.label}</span>
              <span className="font-mono text-[11px] text-faint">{formatNumber(t.v)} %</span>
            </div>
          ))}
        </div>
      </Section>
      <Tiles title="Mix" a={a} keys={["ec", "ph", "flow"]} />
      <Linked ids={["TANK-A", "TANK-B", "TANK-ACID", a.roomId!]} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Cold chain                                                         */
/* ------------------------------------------------------------------ */

function ColdRoomBody({ a, sim }: { a: Asset; sim: SimState }) {
  const pallets = Number(a.detail?.pallets ?? 0);
  const capacity = Number(a.detail?.capacity ?? 32);
  const held = Object.values(sim.batches).filter((b) => b.stage === "COLD_CHAIN" && b.route.find((v) => v.stage === "COLD_CHAIN")?.assetIds.includes(a.id));
  const door = a.metrics.doorOpen?.value ?? 0;
  return (
    <>
      <Tiles title="Holding" a={a} keys={["temp", "rh"]} />
      <Section title={`Pallets · ${pallets} of ${capacity}`} action={<span className={cn("text-[11px] font-medium", door > 0.5 ? "text-warn-ink" : "text-faint")}>Door {door > 0.5 ? "open" : "closed"}</span>}>
        <div className="rounded-[8px] bg-panel-2 p-3">
          <SlotGrid filled={pallets} capacity={capacity} cols={8} color="#7fa6bf" />
        </div>
      </Section>
      {held.length ? (
        <Section title="Batches inside">
          <div className="flex flex-wrap gap-1.5">
            {held.map((b) => (
              // Selects the batch itself (as the batch card does), not the machine its route ends on.
              <button
                key={b.id}
                type="button"
                onClick={() => twin().selectBatch(b.id, { trace: true })}
                className="inline-flex h-8 items-center rounded-[8px] bg-panel-3 px-2.5 font-mono text-[12px] font-medium whitespace-nowrap text-ink ring-1 ring-line ring-inset outline-none hover:bg-panel hover:ring-line-2 focus-visible:ring-2 focus-visible:ring-select-line"
              >
                {b.id}
              </button>
            ))}
          </div>
        </Section>
      ) : null}
    </>
  );
}

function TruckBody({ a, sim }: { a: Asset; sim: SimState }) {
  const b = a.batchId ? sim.batches[a.batchId] : undefined;
  const pallets = palletsOn(a);
  // The departure is the order's due time, so the countdown runs on the clock rather than being typed in.
  const due = b?.order?.dueAt;
  return (
    <>
      <div className="rounded-[8px] bg-panel-2 p-3">
        <div className="text-[11px] text-muted">Destination</div>
        <div className="mt-0.5 text-[13px] font-semibold text-ink">{String(a.detail?.destination ?? "")}</div>
        <div className="mt-2.5 flex items-baseline justify-between gap-3">
          <span className="text-[12px] text-muted">Departs</span>
          <span className="font-mono text-[12px] font-medium text-ink tabular">{due ? `${formatDayTime(due)} · ${formatEta(due)}` : String(a.detail?.departs ?? "")}</span>
        </div>
        <div className="mt-3 flex items-baseline justify-between text-[11px] text-muted">
          <span>Pallets</span>
          <span className="font-mono text-ink-2 tabular">
            {pallets} of {TRUCK_PALLETS}
          </span>
        </div>
        <div className="mt-1.5">
          <SlotGrid filled={pallets} capacity={TRUCK_PALLETS} cols={13} color="#4f6d8f" />
        </div>
      </div>
      <Tiles title="Reefer" a={a} keys={["temp"]} compact />
      {/* The batch card names the order's truck; this block is the order itself, so the card is the compact one. */}
      {b ? <BatchCard id={b.id} compact /> : null}
      {b?.order ? (
        <Section title="Order">
          <div className="rounded-[8px] bg-panel-2 px-3 py-1">
            <Fact label="Order">{b.order.id}</Fact>
            <Fact label="Customer">{b.order.customer}</Fact>
            <Fact label="Cases" mono>
              {formatNumber(b.order.cases)}
            </Fact>
          </div>
        </Section>
      ) : null}
    </>
  );
}

/** A dock door: the reefer parked at it, the order it carries, and when the next slot opens. */
function DockBody({ a, sim }: { a: Asset; sim: SimState }) {
  const truckId = String(a.detail?.truckAtDoor ?? "");
  const truck = sim.assets[truckId];
  const b = Object.values(sim.batches).find((x) => x.order?.truckId === truckId);
  return (
    <>
      <Section title="At the door">
        <div className="rounded-[8px] bg-panel-2 px-3 py-1">
          <div className="flex items-center justify-between gap-3 border-b border-line py-1.5">
            <span className="text-[12px] text-muted">Truck</span>
            {truckId ? <EntityChip id={truckId} size="sm" /> : <span className="text-[12px] text-ink">None</span>}
          </div>
          {truck ? (
            <Fact label="Going to">{String(truck.detail?.destination ?? "")}</Fact>
          ) : null}
          {b?.order ? (
            <>
              <Fact label="Order">
                {b.order.id} · {formatNumber(b.order.cases)} cases
              </Fact>
              <Fact label="Due">
                {formatDayTime(b.order.dueAt)} · {formatEta(b.order.dueAt)}
              </Fact>
            </>
          ) : null}
          <Fact label="Next slot">{String(a.detail?.nextSlot ?? "")}</Fact>
        </div>
      </Section>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Quality                                                            */
/* ------------------------------------------------------------------ */

const REJECTS = [
  { label: "Tipburn", v: 0.41, color: "#dc4a3d" },
  { label: "Undersize", v: 0.33, color: "#e59b1a" },
  { label: "Colour", v: 0.18, color: "#4f6d8f" },
  { label: "Foreign matter", v: 0.08, color: "#94a3b8" },
];

function QaBody({ a, sim }: { a: Asset; sim: SimState }) {
  const b = a.batchId ? sim.batches[a.batchId] : undefined;
  const qa1 = sim.assets["QA-01"];
  const qa2 = sim.assets["QA-02"];
  const qa3 = sim.assets["QA-03"];
  const checks = [
    { label: "Checkweigher · 150 g/head", ok: inBand(qa1.metrics.passRate!), live: a.id === "QA-01", id: "QA-01" },
    { label: "Optical grade · colour, tipburn, size", ok: inBand(qa2.metrics.passRate!), live: a.id === "QA-02", id: "QA-02" },
    { label: `Micro swab panel · ${qa3.detail?.pending} pending, next ${qa3.detail?.nextResult}`, ok: null, live: a.id === "QA-03", id: "QA-03" },
    { label: "Lot label + QR trace", ok: true, live: false, id: "SEAL-01" },
  ];
  return (
    <>
      <Tiles title="Live" a={a} keys={["passRate", "rejectRate", "weightDev", "throughput"]} />
      {a.id === "QA-02" ? (
        <Section title="Why trays are rejected · today">
          <div className="rounded-[8px] bg-panel-2 p-3">
            <div className="flex h-2 overflow-hidden rounded-full">
              {REJECTS.map((r) => (
                <div key={r.label} style={{ width: `${r.v * 100}%`, background: r.color }} />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
              {REJECTS.map((r) => (
                <div key={r.label} className="flex items-center gap-1.5 text-[11px] text-muted">
                  <span className="size-2 rounded-[3px]" style={{ background: r.color }} />
                  {r.label}
                  <span className="ml-auto font-mono text-faint">{formatNumber(r.v * 100)} %</span>
                </div>
              ))}
            </div>
          </div>
        </Section>
      ) : null}
      <Section title={b ? `Release checklist · ${b.id}` : "Release checklist"}>
        <div className="flex flex-col gap-1">
          {checks.map((c) => (
            <button key={c.label} type="button" onClick={() => twin().select(c.id, { fly: true })} className={cn("flex items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left text-[12px] ring-1 ring-inset", c.live ? "bg-luna-soft/60 ring-luna-line" : "bg-panel-2 ring-transparent hover:ring-line-2")}>
              <span className={cn("flex size-4.5 shrink-0 items-center justify-center rounded-full text-[11px] text-white", c.ok === null ? "bg-line-2" : c.ok ? "bg-ok" : "bg-warn")}>{c.ok === null ? "…" : c.ok ? "✓" : "!"}</span>
              <span className="flex-1 text-ink-2">{c.label}</span>
              <span className="font-mono text-[11px] text-faint">{c.id}</span>
            </button>
          ))}
        </div>
      </Section>
      {b ? <BatchCard id={b.id} compact /> : null}
    </>
  );
}
