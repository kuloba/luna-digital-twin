import { ChevronUp, ChevronsDown, ChevronsUp, Maximize2, Minimize2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from "react";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { cropColor, liquidColor, statusLabel } from "@/lib/theme";
import { RIPENESS_STAGES, CUCUMBER_STAGES, summarise } from "@/sim/cv";
import { TANKS, ZONE_BY_ID } from "@/sim/layout";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin } from "@/sim/store";
import type { Asset, Metric, SimState, ZoneId } from "@/sim/types";
import { ForecastPanel } from "./Forecast";
import { Battery } from "./gauges";
import { Pill, Progress, type Tone } from "./ui";
import { BatchBody } from "./BatchTracker";
import { DRAWER_BAR_H, RAIL_W, rightDockWidth, useTablet } from "@/lib/hud";
import { pinDrag } from "./pins";

/**
 * Bottom zone-activity table. Its tab follows the zone you are looking at
 * (towers in a grow room, rows in the glasshouse, robots in harvest…) and
 * rows fly the camera to the asset.
 */

type TabKey = "batch" | "towers" | "rows" | "forecast" | "climate" | "robots" | "quality" | "dispatch" | "tanks";

const TABS: { key: TabKey; label: string }[] = [
  { key: "batch", label: "Batch" },
  { key: "forecast", label: "Harvest forecast" },
  { key: "rows", label: "Crop rows" },
  { key: "towers", label: "Towers" },
  { key: "climate", label: "Climate" },
  { key: "robots", label: "Robots" },
  { key: "quality", label: "Line & QA" },
  { key: "dispatch", label: "Dispatch" },
  { key: "tanks", label: "Tanks" },
];

const TAB_FOR_FOCUS: Partial<Record<ZoneId | "SITE", TabKey>> = { V1: "towers", V2: "towers", GH: "forecast", HARV: "quality", QA: "quality", PACK: "quality", COLD: "dispatch", UTIL: "tanks", PROP: "climate" };

/** Default docked height, and the "taller" preset the chevron button jumps to. */
const DOCK_H = 196;
const TALL_FRACTION = 0.5;
const HEIGHT_KEY = "luna.table.height";

/** Full-screen mode bumps type and row padding so the tables read at a distance. */
const RoomyCtx = createContext(false);
const ROOMY_ZOOM = 1.25;
/** In full screen, fixed-width columns stretch too, so values spread across the width instead of hugging the right edge. */
const spread = (cols: string, roomy: boolean) => (roomy ? cols.replace(/(^|\s)(\d+)px/g, "$1minmax($2px,1fr)") : cols);
const useRoomy = () => useContext(RoomyCtx);

function useViewport() {
  const read = () => ({ w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    const on = () => setVp(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return vp;
}

function readHeight() {
  try {
    const v = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(v) && v >= DOCK_H ? v : DOCK_H;
  } catch {
    return DOCK_H;
  }
}

export function ZoneTable() {
  const focus = useTwin((s) => s.focus);
  const role = useTwin((s) => s.role);
  const [tab, setTab] = useState<TabKey>(role === "GROWER" ? "climate" : "robots");
  useEffect(() => {
    const t = TAB_FOR_FOCUS[focus];
    if (t) setTab(t);
  }, [focus]);
  useEffect(() => {
    if (focus === "SITE") setTab(role === "GROWER" ? "climate" : "robots");
  }, [role, focus]);
  const sim = useTwin((s) => s.sim);
  // The guided demo's card takes this slot; the table comes back when it ends.
  const touring = useTwin((s) => s.tour.active || s.welcomeOpen);
  const batchId = useTwin((s) => s.batchId);
  // Picking another batch anywhere brings its tab forward.
  const firstBatch = useRef(batchId);
  useEffect(() => {
    if (batchId === firstBatch.current) return;
    firstBatch.current = batchId;
    setTab("batch");
  }, [batchId]);
  const tablet = useTablet();
  const collapsed = useTwin((s) => s.panelCollapsed);
  const sheetPeek = useTwin((s) => s.sheet === "peek");
  const zoneLabel = focus === "SITE" ? "Whole campus" : ZONE_BY_ID[focus].short;

  // Size: docked height (drag the top edge, or the chevron for a half-screen preset) plus a full-screen mode.
  const vp = useViewport();
  const maxH = Math.max(DOCK_H, vp.h - 72 - 132); // stays clear of the top bar and KPI strip
  const [height, setHeightRaw] = useState(readHeight);
  const [full, setFull] = useState(false);
  // Laptop widths start folded to the tab bar; picking a tab unfolds it.
  const open = useTwin((s) => s.dock.table);
  const setDock = useTwin((s) => s.setDock);
  const [dragging, setDragging] = useState(false);
  const h = Math.min(height, maxH);
  const tallH = Math.min(maxH, Math.max(DOCK_H + 120, Math.round(vp.h * TALL_FRACTION)));
  const isTall = h > DOCK_H + 8;
  const setHeight = useCallback((v: number) => {
    setHeightRaw(v);
    try {
      localStorage.setItem(HEIGHT_KEY, String(Math.round(v)));
    } catch {
      /* private mode */
    }
  }, []);

  useEffect(() => {
    if (touring) setFull(false);
  }, [touring]);

  // Esc leaves full screen first (before the app-wide Esc clears the selection).
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || twin().searchOpen) return;
      e.stopImmediatePropagation();
      setFull(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [full]);

  const drag = useRef<{ y: number; h: number } | null>(null);
  const onGripDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (full) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, h };
    setDragging(true);
  };
  const onGripMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setHeight(Math.min(maxH, Math.max(DOCK_H, drag.current.h + drag.current.y - e.clientY)));
  };
  const onGripUp = () => {
    drag.current = null;
    setDragging(false);
  };

  // The drawer spans the gap between the icon rail and the right panel, so every dock shares an edge.
  const left = 16 + RAIL_W + 12;
  const right = tablet ? (sheetPeek ? 16 : 424) : 16 + rightDockWidth(vp.w, collapsed) + 12;
  const box = full ? { left: 16, right: 16, bottom: 16, height: vp.h - 32 } : { left, right, bottom: 72, height: open ? h : DRAWER_BAR_H };
  const iconBtn = "grid size-7 shrink-0 place-items-center rounded-[8px] text-muted transition-colors hover:bg-panel-3 hover:text-ink";

  return (
    <>
      {full ? <div className="pointer-events-auto absolute inset-0 z-[55] bg-[#0f1b2a]/25 backdrop-blur-[2px]" onClick={() => setFull(false)} aria-hidden /> : null}
      <div
        data-tour="table"
        data-size={full ? "full" : isTall ? "tall" : "docked"}
        className={cn(
          "pointer-events-auto absolute min-w-0 flex-col overflow-hidden panel",
          full ? "z-[60] flex" : cn("z-20", touring ? "hidden" : "flex"),
          !dragging && "transition-[left,right,bottom,height] duration-300 ease-out",
        )}
        style={full ? { ...box, background: "#fff" } : box}
        role={full ? "dialog" : undefined}
        aria-modal={full || undefined}
        aria-label={full ? "Zone data, full screen" : undefined}
      >
        {!full && open ? (
          <div
            className="group absolute inset-x-0 top-0 z-20 flex h-2.5 cursor-ns-resize touch-none justify-center"
            onPointerDown={onGripDown}
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={onGripUp}
            onDoubleClick={() => setHeight(isTall ? DOCK_H : tallH)}
            title="Drag to resize · double-click to toggle"
          >
            <span className={cn("mt-[3px] h-1 w-9 rounded-full bg-line-2 transition-opacity", dragging ? "opacity-100" : "opacity-0 group-hover:opacity-100")} />
          </div>
        ) : null}
        <div className={cn("flex items-center gap-2", open || full ? "border-b border-line" : "h-full", full ? "px-3 py-2.5" : "px-2 py-1.5")}>
          <div className="scroll-thin flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => (setTab(t.key), open || setDock({ table: true }))}
                className={cn("shrink-0 rounded-[8px] font-medium transition-colors", full ? "h-9 px-3.5 text-[13.5px]" : "h-7 px-2.5 text-[11.5px]", tab === t.key && (open || full) ? "bg-panel-3 text-ink" : "text-muted hover:text-ink")}
              >
                {t.label}
                {t.key === "batch" ? <span className="ml-1.5 font-mono text-[10.5px] font-normal text-faint">{batchId}</span> : null}
              </button>
            ))}
          </div>
          {full ? <span className="shrink-0 pr-1 text-[12px] text-faint">{zoneLabel}</span> : null}
          <div className="flex shrink-0 items-center gap-0.5 border-l border-line pl-1.5">
            {!full && open ? (
              <button type="button" className={iconBtn} onClick={() => setHeight(isTall ? DOCK_H : tallH)} title={isTall ? "Shrink panel" : "Make panel taller"} aria-label={isTall ? "Shrink panel" : "Make panel taller"}>
                {isTall ? <ChevronsDown className="size-4" /> : <ChevronsUp className="size-4" />}
              </button>
            ) : null}
            {!full ? (
              <button type="button" className={iconBtn} onClick={() => setDock({ table: !open })} title={open ? "Fold to the tab bar" : "Show the table"} aria-label={open ? "Fold to the tab bar" : "Show the table"} aria-expanded={open}>
                <ChevronUp className={cn("size-4 transition-transform", open && "rotate-180")} />
              </button>
            ) : null}
            <button
              type="button"
              className={cn(iconBtn, full && "size-9")}
              onClick={() => setFull(!full)}
              title={full ? "Exit full screen (Esc)" : "Full screen"}
              aria-label={full ? "Exit full screen" : "Full screen"}
            >
              {full ? <Minimize2 className="size-[18px]" /> : <Maximize2 className="size-[15px]" />}
            </button>
          </div>
        </div>
        {open || full ? (
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
            <RoomyCtx.Provider value={full}>
              <TableBody tab={tab} sim={sim} focus={focus} roomy={full} />
            </RoomyCtx.Provider>
          </div>
        ) : null}
      </div>
    </>
  );
}

function TableBody({ tab, sim, focus, roomy }: { tab: TabKey; sim: SimState; focus: ZoneId | "SITE"; roomy: boolean }) {
  switch (tab) {
    case "batch":
      return <BatchBody />;
    case "towers":
      return <TowersTable sim={sim} focus={focus} />;
    case "rows":
      return <RowsTable sim={sim} />;
    case "forecast":
      return <ForecastPanel roomy={roomy} />;
    case "climate":
      return <ClimateTable sim={sim} />;
    case "robots":
      return <RobotsTable sim={sim} />;
    case "quality":
      return <QualityTable sim={sim} />;
    case "dispatch":
      return <DispatchTable sim={sim} />;
    case "tanks":
      return <TanksTable sim={sim} />;
  }
}

/* ------------------------------------------------------------------ */
/* Table primitives                                                   */
/* ------------------------------------------------------------------ */

function Table({ cols, head, children }: { cols: string; head: ReactNode[]; children: ReactNode }) {
  const roomy = useRoomy();
  return (
    <div className="min-w-0 text-[11.5px]" style={roomy ? { zoom: ROOMY_ZOOM } : undefined}>
      <div className={cn("sticky top-0 z-10 grid items-center bg-panel/95 py-1.5 text-[10px] font-medium tracking-[0.04em] text-faint uppercase backdrop-blur", roomy ? "gap-5 px-4" : "gap-2 px-3")} style={{ gridTemplateColumns: spread(cols, roomy) }}>
        {head.map((h, i) => (
          <span key={i} className={cn("truncate", i > 0 && "text-right first:text-left")}>
            {h}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

function Row({ id, cols, children }: { id: string; cols: string; children: ReactNode }) {
  const selected = useTwin((s) => s.selectedId === id);
  const hovered = useTwin((s) => s.hoveredId === id);
  const roomy = useRoomy();
  return (
    <button
      type="button"
      onClick={() => twin().select(id, { fly: true })}
      onMouseEnter={() => twin().hover(id)}
      onMouseLeave={() => twin().hover(undefined)}
      className={cn("grid w-full items-center border-t border-line text-left transition-colors", roomy ? "gap-5 px-4 py-[8px]" : "gap-2 px-3 py-[5px]", selected ? "bg-luna-soft/60" : hovered ? "bg-panel-2" : "hover:bg-panel-2")}
      style={{ gridTemplateColumns: spread(cols, roomy) }}
    >
      {children}
    </button>
  );
}

const Id = ({ id, sub }: { id: string; sub?: string }) => (
  <span className="flex min-w-0 items-center gap-1.5">
    <span className="shrink-0 font-mono text-[11px] font-medium whitespace-nowrap text-ink">{id}</span>
    {sub ? <span className="truncate text-[10.5px] text-faint">{sub}</span> : null}
  </span>
);

const R = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn("truncate text-right font-mono text-[11px] text-ink-2 tabular", className)}>{children}</span>;

function Val({ m, digits, id }: { m?: Metric; digits?: number; id?: string }) {
  if (!m) return <R className="text-faint">—</R>;
  if (id) return <ValPin m={m} digits={digits} id={id} />;
  const tone = inBand(m) ? "" : deviation(m) > 0.35 ? "text-crit font-medium" : "text-warn-ink font-medium";
  const d = digits ?? m.precision;
  const v = Math.abs(m.value) < 0.5 * 10 ** -d ? 0 : m.value;
  return <R className={tone}>{formatNumber(v, d)}</R>;
}

/** A reading you can drag onto the twin: it lifts on hover to say so. */
function ValPin({ m, digits, id }: { m: Metric; digits?: number; id: string }) {
  const tone = inBand(m) ? "" : deviation(m) > 0.35 ? "text-crit font-medium" : "text-warn-ink font-medium";
  const d = digits ?? m.precision;
  const v = Math.abs(m.value) < 0.5 * 10 ** -d ? 0 : m.value;
  return (
    <span {...pinDrag(id, m.key)} onClick={(e) => e.stopPropagation()} className={cn("-mx-1 cursor-grab truncate rounded-[5px] px-1 text-right font-mono text-[11px] text-ink-2 tabular transition-colors hover:bg-select-soft hover:text-select-ink hover:ring-1 hover:ring-select-line active:cursor-grabbing", tone)}>
      {formatNumber(v, d)}
    </span>
  );
}

function statusPill(a: Asset, sim: SimState) {
  const alert = sim.alerts.find((x) => x.assetId === a.id && x.status !== "RESOLVED");
  if (alert) {
    const tone: Tone = alert.status === "RESOLVING" ? "info" : alert.severity === "CRITICAL" ? "crit" : "warn";
    return (
      <span className="flex justify-end">
        <Pill tone={tone} dot>
          {alert.status === "RESOLVING" ? "Recovering" : alert.severity === "CRITICAL" ? "Critical" : "Warning"}
        </Pill>
      </span>
    );
  }
  const tone: Tone = a.status === "WATCH" ? "warn" : a.status === "ALERT" ? "crit" : a.status === "CHARGING" ? "info" : a.status === "IDLE" ? "neutral" : "ok";
  return (
    <span className="flex justify-end">
      <Pill tone={tone} dot>
        {statusLabel[a.status]}
      </Pill>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Tabs                                                               */
/* ------------------------------------------------------------------ */

function TowersTable({ sim, focus }: { sim: SimState; focus: ZoneId | "SITE" }) {
  const towers = Object.values(sim.assets).filter((a) => a.kind === "TOWER" && (focus === "V1" || focus === "V2" ? a.roomId === focus : true));
  const cols = "minmax(70px,1fr) 78px minmax(70px,1.1fr) 52px 44px 40px 92px";
  return (
    <Table cols={cols} head={["Tower", "Batch", "Day", "EC", "pH", "Flow", "Status"]}>
      {towers.map((t) => {
        const b = t.batchId ? sim.batches[t.batchId] : undefined;
        return (
          <Row key={t.id} id={t.id} cols={cols}>
            <Id id={t.id} sub={t.activity} />
            <span className="flex items-center justify-end gap-1.5 font-mono text-[11px] text-ink-2">
              {b ? <span className="size-1.5 rounded-full" style={{ background: cropColor[b.cropType].accent ?? cropColor[b.cropType].leaf }} /> : null}
              {b?.id ?? "—"}
            </span>
            <span className="flex items-center gap-1.5">
              <Progress value={b ? b.cycleDay / b.cycleDays : 0} className="flex-1" height={4} />
              <span className="w-9 text-right font-mono text-[10.5px] text-muted">{b ? `${b.cycleDay}/${b.cycleDays}` : ""}</span>
            </span>
            <Val id={t.id} m={t.metrics.ec} digits={2} />
            <Val id={t.id} m={t.metrics.ph} digits={1} />
            <R>{formatNumber(Math.max(0, t.metrics.flow?.value ?? 0))}</R>
            {statusPill(t, sim)}
          </Row>
        );
      })}
    </Table>
  );
}

function RowsTable({ sim }: { sim: SimState }) {
  const rows = useMemo(() => {
    const out: { id: string; comp: string; crop: "TOMATO" | "CUCUMBER"; sum: ReturnType<typeof summarise> }[] = [];
    for (const comp of Object.values(sim.cv)) for (const r of comp.rows) out.push({ id: r.id, comp: comp.id, crop: comp.crop, sum: summarise(r.plantIds.map((p) => comp.plants[p]), comp.crop) });
    return out;
  }, [sim.cv]);
  const cols = "minmax(64px,0.8fr) minmax(90px,1.4fr) 62px 62px 74px 70px";
  return (
    <Table cols={cols} head={["Row", "Ripeness", "Fruit", "Ready 7d", "Pests", "Scanned"]}>
      {rows.map(({ id, crop, sum }) => {
        const total = sum.stages.reduce((a, b) => a + b, 0) || 1;
        const stages = crop === "TOMATO" ? RIPENESS_STAGES : CUCUMBER_STAGES;
        return (
          <Row key={id} id={id} cols={cols}>
            <Id id={id} sub={crop === "TOMATO" ? "tom" : "cuc"} />
            <span className="flex h-1.5 overflow-hidden rounded-full">
              {sum.stages.map((v, i) => (
                <span key={i} style={{ width: `${(v / total) * 100}%`, background: stages[i].color }} />
              ))}
            </span>
            <R>{formatNumber(sum.fruits)}</R>
            <R>{formatNumber(sum.readyKg7d)} kg</R>
            <span className="truncate text-right text-[11px]">{sum.pests.length ? <span className="font-medium text-warn-ink">{sum.pests[0].kind}</span> : <span className="text-faint">—</span>}</span>
            <R className="text-muted">{formatAgo(sum.lastScan)}</R>
          </Row>
        );
      })}
    </Table>
  );
}

const CLIMATE = ["V1", "V2", "G1", "G2", "G3", "GERM-01", "GERM-02", "GERM-03", "CR-1", "CR-2"];

function ClimateTable({ sim }: { sim: SimState }) {
  const cols = "minmax(80px,1.2fr) 52px 48px 52px 56px 56px 92px";
  return (
    <Table cols={cols} head={["Space", "°C", "RH %", "VPD", "CO₂", "Light", "Status"]}>
      {CLIMATE.map((id) => {
        const a = sim.assets[id];
        if (!a) return null;
        return (
          <Row key={id} id={id} cols={cols}>
            <Id id={id} sub={a.kind === "GERMINATION" ? "germ" : a.kind === "COLD_ROOM" ? "cold" : a.kind === "ROOM" ? "vertical" : "glass"} />
            <Val id={a.id} m={a.metrics.temp} digits={1} />
            <Val id={a.id} m={a.metrics.rh} digits={0} />
            <Val id={a.id} m={a.metrics.vpd} digits={2} />
            <Val id={a.id} m={a.metrics.co2} digits={0} />
            <Val id={a.id} m={a.metrics.ppfd} digits={0} />
            {statusPill(a, sim)}
          </Row>
        );
      })}
    </Table>
  );
}

function RobotsTable({ sim }: { sim: SimState }) {
  const cols = "56px 86px minmax(110px,1.6fr) 84px 92px";
  return (
    <Table cols={cols} head={["AMR", "State", "Mission", "Battery", "Status"]}>
      {Object.values(sim.amrs).map((r) => {
        const a = sim.assets[r.id];
        const st = r.state.charAt(0) + r.state.slice(1).toLowerCase();
        return (
          <Row key={r.id} id={r.id} cols={cols}>
            <Id id={r.id.replace("AMR-", "AMR ")} />
            <span className="truncate text-right text-[11px] text-ink-2">{st}</span>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted">{r.mission?.label ?? "—"}</span>
              {r.mission ? <Progress value={r.travelled / r.mission.length} tone="luna" className="w-10 shrink-0" height={4} /> : null}
            </span>
            <span className="flex justify-end">
              <Battery value={a.metrics.battery!.value} charging={r.state === "CHARGING"} />
            </span>
            {statusPill(a, sim)}
          </Row>
        );
      })}
    </Table>
  );
}

const LINE = ["HRV-01", "HRV-02", "CUT-01", "QA-01", "QA-02", "QA-03", "WASH-01", "SEAL-01"];

function QualityTable({ sim }: { sim: SimState }) {
  const cols = "minmax(110px,1.4fr) 70px 58px 58px 64px 92px";
  return (
    <Table cols={cols} head={["Station", "Batch", "Pass %", "Reject", "Rate/h", "Status"]}>
      {LINE.map((id) => {
        const a = sim.assets[id];
        if (!a) return null;
        return (
          <Row key={id} id={id} cols={cols}>
            <Id id={id} sub={a.activity} />
            <R>{a.batchId ?? "—"}</R>
            <Val id={a.id} m={a.metrics.passRate} digits={1} />
            <Val id={a.id} m={a.metrics.rejectRate} digits={1} />
            <Val id={a.id} m={a.metrics.throughput} digits={0} />
            {statusPill(a, sim)}
          </Row>
        );
      })}
    </Table>
  );
}

function DispatchTable({ sim }: { sim: SimState }) {
  const cols = "56px minmax(110px,1.6fr) 64px 84px 52px 92px";
  const ids = ["TRK-1", "TRK-2", "TRK-3", "CR-1", "CR-2"];
  return (
    <Table cols={cols} head={["Unit", "Destination", "Departs", "Load", "°C", "Status"]}>
      {ids.map((id) => {
        const a = sim.assets[id];
        if (!a) return null;
        const load = a.metrics.load?.value ?? 0;
        return (
          <Row key={id} id={id} cols={cols}>
            <Id id={id} />
            <span className="truncate text-right text-[11px] text-muted">{a.kind === "TRUCK" ? String(a.detail?.destination ?? "").split(" · ")[0] : `${a.detail?.pallets} pallets held`}</span>
            <R>{a.kind === "TRUCK" ? String(a.detail?.departs ?? "") : "—"}</R>
            <span className="flex items-center gap-1.5">
              <Progress value={load / 100} tone={a.kind === "TRUCK" ? "info" : "neutral"} className="flex-1" height={4} />
              <span className="w-7 text-right font-mono text-[10.5px] text-muted">{formatNumber(load)}%</span>
            </span>
            <Val id={a.id} m={a.metrics.temp} digits={1} />
            {statusPill(a, sim)}
          </Row>
        );
      })}
    </Table>
  );
}

function TanksTable({ sim }: { sim: SimState }) {
  const cols = "minmax(80px,1.1fr) minmax(90px,1.2fr) 54px minmax(90px,1.3fr) 92px";
  return (
    <Table cols={cols} head={["Tank", "Level", "Left", "Activity", "Status"]}>
      {TANKS.map((t) => {
        const a = sim.assets[t.id];
        const lvl = a.metrics.level!;
        const days = a.detail?.daysLeft as number | undefined;
        return (
          <Row key={t.id} id={t.id} cols={cols}>
            <Id id={t.id} />
            <span className="flex items-center gap-1.5">
              <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-panel-4">
                <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${lvl.value}%`, background: liquidColor[t.role] }} />
              </span>
              <span className="w-8 text-right font-mono text-[10.5px] text-ink-2">{formatNumber(lvl.value)}%</span>
            </span>
            <R className={days !== undefined && days < 3 ? "font-medium text-warn-ink" : ""}>{days !== undefined ? `${formatNumber(days, 1)} d` : "—"}</R>
            <span className="truncate text-right text-[11px] text-muted">{a.activity}</span>
            {statusPill(a, sim)}
          </Row>
        );
      })}
    </Table>
  );
}
