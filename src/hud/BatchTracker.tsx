import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Check, ChevronDown, ChevronUp, Route } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn, formatDayTime, formatEta, formatKg, formatNumber } from "@/lib/format";
import { summarise } from "@/sim/cv";
import { cropColor, healthColor, healthLabel } from "@/lib/theme";
import { clockNow } from "@/lib/clock";
import { twin, useTwin } from "@/sim/store";
import { STAGES, type Batch, type StageVisit } from "@/sim/types";
import { useStudio } from "@/studio/state";
import { CropIcon } from "./fruit-icons";
import { Ring } from "./gauges";
import { EntityChip } from "./RichText";
import { Pill, StatusMark } from "./ui";
import { BigNum } from "./dock-kit";
import { BatchBaseline } from "./BatchBaseline";

/**
 * Bottom-left batch tracker: where one batch is in the five-stage flow,
 * when it moves next and which order it is promised to. "Trace" draws the
 * batch's whole route through the facility in 3D.
 */
export function BatchTracker({ embedded = false }: { embedded?: boolean } = {}) {
  const batchId = useTwin((s) => s.batchId);
  const b = useTwin((s) => s.sim.batches[s.batchId]);
  const trace = useTwin((s) => s.layers.trace);
  const setLayer = useTwin((s) => s.setLayer);
  const docked = useTwin((s) => s.dock.batch);
  const setDock = useTwin((s) => s.setDock);
  // Inside the context dock (Ember, Halo, Pulse) the card is one page of the dock: always open, no frame of its own.
  const open = embedded || docked;
  if (!b) return null;
  if (embedded) return <DockBatch b={b} trace={trace} onTrace={() => setLayer("trace", !trace)} />;
  const active = b.route.find((v) => v.status === "ACTIVE");
  const next = b.route.find((v) => v.status === "PLANNED");
  const color = cropColor[b.cropType];
  return (
    <div
      data-tour={embedded ? undefined : "batch"}
      data-batch-embedded={embedded || undefined}
      data-open={open}
      className={cn(
        embedded ? "flex h-full flex-col px-5 pt-3.5 pb-3" : "pointer-events-auto absolute bottom-[calc(var(--tb)+16px)] left-4 z-20 flex w-[380px] flex-col px-4 panel transition-[height] duration-300 ease-out min-[1440px]:w-[420px] 2xl:w-[468px]",
        !embedded && (open ? "h-[196px] pt-3 pb-3" : "h-[48px] justify-center"),
      )}
    >
      {/* Two header rows so the crop name and the forecast read in full on 1440–1512 px screens. */}
      <div className="flex items-center gap-2.5">
        <BatchPicker current={batchId} />
        <div data-batch-name className="min-w-0 flex-1 truncate text-[12.5px] leading-tight font-semibold text-ink">
          {b.cropName} <span className="font-normal text-muted">· {b.variety}</span>
        </div>
        <button
          type="button"
          onClick={() => setLayer("trace", !trace)}
          title="Draw this batch's route through the facility"
          className={cn("flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[11.5px] font-medium ring-1 transition ring-inset", trace ? "bg-luna-soft text-luna-ink ring-luna-line" : "text-ink-2 ring-line-2 hover:bg-panel-2")}
        >
          <Route className="size-3.5" /> Trace
        </button>
        {embedded ? null : (
          <button
            type="button"
            onClick={() => setDock({ batch: !open })}
            title={open ? "Fold to one line" : "Show batch stages"}
            aria-label={open ? "Fold batch tracker" : "Show batch stages"}
            aria-expanded={open}
            className={cn(
              "shrink-0 items-center rounded-[6px] text-muted transition-colors hover:bg-panel-3 hover:text-ink",
              open ? "-mr-1.5 grid size-7 place-items-center" : "flex h-7 gap-1 px-2 text-[11.5px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset",
            )}
          >
            {open ? null : "Stages"}
            <ChevronUp className={cn("size-4 transition-transform", open && "rotate-180")} />
          </button>
        )}
      </div>
      {open ? (
        <>
      <div className="mt-1.5 flex items-center gap-2.5 text-[11px] leading-tight text-muted">
        <span data-batch-meta className="min-w-0 flex-1 truncate">
          {formatNumber(b.cropType === "TOMATO" || b.cropType === "CUCUMBER" ? b.plants : b.trays)} {b.cropType === "TOMATO" || b.cropType === "CUCUMBER" ? "plants" : "trays"} · forecast {formatKg(b.forecastKg)} · Grade A {formatNumber(b.gradeA * 100, 1)} %
        </span>
        {embedded ? null : (
          <button type="button" onClick={() => useStudio.getState().open("crops", b.id)} aria-label={`Open crops, batch ${b.id}`} className="flex shrink-0 items-center gap-0.5 text-[11px] text-muted transition-colors hover:text-ink">
            Crops
            <ArrowRight className="size-3" />
          </button>
        )}
        <span data-health={b.health} className="flex shrink-0 items-center gap-1.5 font-medium" style={{ color: healthColor[b.health] }}>
          <StatusMark mark={b.health === "HEALTHY" ? "ok" : b.health === "WATCH" ? "warn" : "crit"} size={7} color={healthColor[b.health]} />
          {healthLabel[b.health]}
        </span>
      </div>

      <Stepper b={b} accent={color.accent ?? color.leaf} />

      <div className="mt-auto flex items-center gap-2 border-t border-line pt-2.5 text-[11px] text-muted">
        <span className="shrink-0">Now at</span>
        <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {active?.assetIds.slice(0, 3).map((id) => (
            <EntityChip key={id} id={id} size="sm" />
          ))}
          {active && active.assetIds.length > 3 ? <span className="text-faint">+{active.assetIds.length - 3}</span> : null}
        </span>
        {continuous(b) ? (
          <PickingNote b={b} />
        ) : b.order ? (
          <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-panel-2 py-0.5 pr-1 pl-2 ring-1 ring-line ring-inset">
            <span className="max-w-[140px] truncate text-ink-2">{b.order.customer.split(" · ")[0]}</span>
            {active?.assetIds.includes(b.order.truckId) ? null : <EntityChip id={b.order.truckId} size="sm" />}
          </span>
        ) : next ? (
          <span className="shrink-0">
            {STAGES.find((s) => s.key === next.stage)!.short} {formatEta(next.enteredAt)}
          </span>
        ) : null}
      </div>
        </>
      ) : null}
    </div>
  );
}

/** Time left in a stage, from its planned length and live progress. */
function left(v: StageVisit, progress: number) {
  const ms = Math.max(0, (1 - progress) * (new Date(v.exitedAt).getTime() - new Date(v.enteredAt).getTime()));
  const mins = Math.round(ms / 60_000);
  return mins < 60 ? `${Math.max(1, mins)}m` : `${Math.round(mins / 60)}h`;
}

const continuous = (b: Batch) => (b.cropType === "TOMATO" || b.cropType === "CUCUMBER") && b.stage === "CULTIVATION";

/** High-wire crops are picked continuously — show what the cameras say is coming. */
function PickingNote({ b }: { b: Batch }) {
  const compId = b.route.find((v) => v.stage === "CULTIVATION")?.assetIds[0] ?? "";
  const comp = useTwin((s) => s.sim.cv[compId]);
  if (!comp) return null;
  const sum = summarise(Object.values(comp.plants), comp.crop);
  return (
    <span className="shrink-0 text-ink-2">
      Picking 3×/week · <span className="font-mono font-medium">{formatKg(sum.readyKg7d)}</span> ready in 7 d
    </span>
  );
}

function Stepper({ b, accent }: { b: Batch; accent: string }) {
  return (
    <div className="relative mt-3.5 grid grid-cols-5">
      {b.route.map((v, i) => (
        <Step key={v.stage} v={v} i={i} last={i === b.route.length - 1} progress={b.stageProgress} accent={accent} label={continuous(b) && v.status === "ACTIVE" ? `picking · wk ${Math.ceil(b.cycleDay / 7)}` : undefined} />
      ))}
    </div>
  );
}

/**
 * A stage here is this batch's stage: show where it happens and, if it is not happening now, when this batch was
 * (or will be) there. It never selects the machine, which would swap in whatever batch is in it today and drop
 * the crop that was picked. Clicking the machine in the twin is still how to see it right now.
 */
function showStage(v: StageVisit) {
  const t = twin();
  const id = v.assetIds.find((a) => t.sim.assets[a]) ?? v.assetIds.find((a) => t.live.assets[a]);
  if (id) t.flyToAsset(id);
  if (v.status === "ACTIVE") {
    if (t.viewDays !== 0) t.setViewDays(0);
    return;
  }
  const a = Date.parse(v.enteredAt);
  const b = Date.parse(v.exitedAt);
  if (!Number.isFinite(a)) return;
  const mid = Number.isFinite(b) && b > a ? (a + b) / 2 : a;
  const d = (mid - clockNow()) / 86_400_000;
  const [r0, r1] = t.viewRange;
  if (d < r0 || d > r1) t.setViewRange([Math.min(r0, d - 1), Math.max(r1, d + 1)]);
  t.setViewDays(d);
}

function Step({ v, i, last, progress, accent, label }: { v: StageVisit; i: number; last: boolean; progress: number; accent: string; label?: string }) {
  const st = STAGES.find((s) => s.key === v.stage)!;
  const done = v.status === "DONE";
  const active = v.status === "ACTIVE";
  const onClick = () => showStage(v);
  return (
    <button type="button" onClick={onClick} title={`This batch's ${st.label.toLowerCase()}${active ? " · now" : ""}`} className="group relative flex flex-col items-center text-center">
      {!last ? (
        <div className="absolute top-[13px] left-1/2 h-[2px] w-full overflow-hidden rounded-full bg-panel-4">
          <div className="h-full rounded-full bg-ok transition-[width] duration-700" style={{ width: done ? "100%" : active ? `${progress * 100}%` : "0%" }} />
        </div>
      ) : null}
      <div className="relative z-10">
        {done ? (
          <span className="flex size-7 items-center justify-center rounded-full bg-ok text-white ring-4 ring-panel">
            <Check className="size-3.5" strokeWidth={2.6} />
          </span>
        ) : active ? (
          <span className="relative flex size-7 items-center justify-center rounded-full bg-panel ring-4 ring-panel">
            <span className="absolute inset-0 animate-ping rounded-full opacity-25" style={{ background: accent }} />
            <Ring value={progress} size={28} stroke={3} color="#f0a43a" track="#f6e7cf">
              <span className="size-2 rounded-full bg-luna" />
            </Ring>
          </span>
        ) : (
          <span className="flex size-7 items-center justify-center rounded-full border border-line-2 bg-panel font-mono text-[10.5px] text-faint ring-4 ring-panel">{i + 1}</span>
        )}
      </div>
      <span className={cn("mt-1.5 text-[11.5px] font-medium transition-colors group-hover:text-luna-ink", done || active ? "text-ink" : "text-faint")}>{st.short}</span>
      <span className={cn("font-mono text-[9.5px] whitespace-nowrap tabular", active ? "text-luna-ink" : "text-faint")}>{label ?? (active ? `${formatNumber(progress * 100)} % · ${left(v, progress)} left` : done ? formatDayTime(v.exitedAt) : formatDayTime(v.enteredAt))}</span>
    </button>
  );
}

function BatchPicker({ current }: { current: string }) {
  const batches = useTwin((s) => s.sim.batches);
  const selectBatch = useTwin((s) => s.selectBatch);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The list lives in a portal on <body> so the dock's tab strip and clipping
  // can't cut it off. It opens on whichever side of the button has more room
  // and scrolls inside that room.
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number; up: boolean } | null>(null);
  const place = () => {
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const gap = 6;
    const edge = 12;
    const above = r.top - gap - edge;
    const below = window.innerHeight - r.bottom - gap - edge;
    const cap = 560;
    const want = Math.min(cap, menu.current?.scrollHeight ?? cap);
    const up = above >= want || above > below;
    const left = Math.max(edge, Math.min(r.left, window.innerWidth - 340 - edge));
    setPos(up ? { left, bottom: window.innerHeight - r.top + gap, maxH: Math.min(cap, above), up } : { left, top: r.bottom + gap, maxH: Math.min(cap, below), up });
  };
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menu.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const b = batches[current];
  const list = Object.values(batches).sort((x, y) => STAGES.findIndex((s) => s.key === y.stage) - STAGES.findIndex((s) => s.key === x.stage));
  return (
    <div ref={ref} className="relative shrink-0">
      <button ref={btn} type="button" onClick={() => setOpen((v) => !v)} className="flex h-8 items-center gap-2 rounded-[6px] bg-panel-2 pr-1.5 pl-2.5 ring-1 ring-line transition ring-inset hover:ring-line-2">
        <span className="size-2 rounded-full" style={{ background: cropColor[b.cropType].accent ?? cropColor[b.cropType].leaf }} />
        <span className="font-mono text-[12px] font-medium text-ink">{b.id}</span>
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {createPortal(
        <AnimatePresence>
          {open ? (
            <motion.div
              ref={menu}
              data-batch-menu
              initial={{ opacity: 0, y: pos?.up === false ? -4 : 4, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: pos?.up === false ? -4 : 4, scale: 0.98 }}
              transition={{ duration: 0.14 }}
              style={{ left: pos?.left ?? -9999, top: pos?.top, bottom: pos?.bottom, maxHeight: pos?.maxH ?? 380, visibility: pos ? undefined : "hidden" }}
              className={cn("scroll-thin fixed z-[70] w-[340px] overflow-y-auto p-1.5 panel", pos?.up === false ? "origin-top-left" : "origin-bottom-left")}
            >
              {list.map((x) => {
                const st = STAGES.find((s) => s.key === x.stage)!;
                return (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => {
                      selectBatch(x.id, { fly: true });
                      setOpen(false);
                    }}
                    className={cn("flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3", x.id === current && "bg-panel-3")}
                  >
                    <span className="size-2 shrink-0 rounded-full" style={{ background: cropColor[x.cropType].accent ?? cropColor[x.cropType].leaf }} />
                    <span className="w-[68px] shrink-0 font-mono text-[11.5px] font-medium text-ink">{x.id}</span>
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                      {x.cropName} · {x.variety}
                    </span>
                    <Pill tone={x.health === "HEALTHY" ? "neutral" : x.health === "WATCH" ? "warn" : "crit"}>{st.short}</Pill>
                  </button>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/**
 * On a wide dock the batches stand as a column at the far left of the batch
 * page, one click each, instead of hiding behind the picker.
 */
function BatchColumn({ current }: { current: string }) {
  const batches = useTwin((s) => s.sim.batches);
  const selectBatch = useTwin((s) => s.selectBatch);
  const box = useRef<HTMLDivElement>(null);
  const list = Object.values(batches).sort((x, y) => STAGES.findIndex((s) => s.key === y.stage) - STAGES.findIndex((s) => s.key === x.stage));
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>(`[data-batch-id="${current}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <div data-dock-group data-batch-column className="hidden w-[248px] shrink-0 flex-col py-2 @min-[1100px]:flex">
      <div className="flex items-baseline justify-between px-3.5 pt-1 pb-1.5">
        <span className="text-[11.5px] text-muted">Batches</span>
        <span className="text-[11px] text-faint tabular-nums">{list.length}</span>
      </div>
      <div ref={box} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-1.5">
        {list.map((x) => {
          const st = STAGES.find((s) => s.key === x.stage)!;
          const on = x.id === current;
          return (
            <button
              key={x.id}
              type="button"
              data-batch-id={x.id}
              aria-pressed={on}
              onClick={() => selectBatch(x.id, { fly: true })}
              className={cn("flex w-full items-center gap-2 rounded-[7px] px-2 py-[5px] text-left transition-colors hover:bg-panel-3", on && "bg-panel-3 ring-1 ring-line-2 ring-inset")}
            >
              <span className="size-2 shrink-0 rounded-full" style={{ background: cropColor[x.cropType].accent ?? cropColor[x.cropType].leaf }} />
              <span className={cn("w-[64px] shrink-0 font-mono text-[11.5px] font-medium", on ? "text-ink" : "text-ink-2")}>{x.id}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-muted">{x.cropName}</span>
              <span className="shrink-0 text-[10.5px]" style={{ color: x.health === "HEALTHY" ? "var(--color-faint)" : healthColor[x.health] }}>
                {st.short}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The crop as it reads in front of "plants" or "trays". */
const CROP_WORD: Record<Batch["cropType"], string> = { LETTUCE: "Lettuce", BASIL: "Basil", ARUGULA: "Arugula", KALE: "Kale", MICROGREENS: "Microgreen", STRAWBERRY: "Strawberry", TOMATO: "Tomato", CUCUMBER: "Cucumber" };

/**
 * The batch as a page of the context dock (Ember, Eleven, Halo, Pulse): the
 * five stages across the width, and the three numbers that matter for the
 * batch beside them, in the context card's light numerals. On a wide dock the
 * baseline chart takes the whole width: it carries the forecast, Grade A and
 * each stage's dates itself, and the count sits by the batch's name.
 */
function DockBatch({ b, trace, onTrace }: { b: Batch; trace: boolean; onTrace: () => void }) {
  const active = b.route.find((v) => v.status === "ACTIVE");
  const next = b.route.find((v) => v.status === "PLANNED");
  const color = cropColor[b.cropType];
  const plants = b.cropType === "TOMATO" || b.cropType === "CUCUMBER";
  const mark = b.health === "HEALTHY" ? "ok" : b.health === "WATCH" ? "warn" : "crit";
  const perUnit = b.forecastKg / Math.max(1, plants ? b.plants : b.trays);
  const units = plants ? b.plants : b.trays;
  // Days while it grows. From the cut on the day count is full, so the ring follows the stage it is in, in minutes or hours.
  const growing = b.stage === "SEEDING" || b.stage === "CULTIVATION";
  const ring = growing || !active
    ? { label: "Seed to harvest", share: Math.min(1, b.cycleDay / Math.max(1, b.cycleDays)), main: `Day ${b.cycleDay}`, sub: `of ${b.cycleDays}` }
    : b.stageProgress >= 1
      ? { label: STAGES.find((s) => s.key === b.stage)!.short, share: 1, main: "Done", sub: b.stage === "COLD_CHAIN" ? "dispatched" : "" }
      : { label: STAGES.find((s) => s.key === b.stage)!.short, share: b.stageProgress, main: left(active, b.stageProgress).replace(/m$/, " min").replace(/h$/, " h"), sub: "left" };
  const where = (
    <>
      <span className="shrink-0">Now at</span>
      <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {active?.assetIds.slice(0, 4).map((id) => (
          <EntityChip key={id} id={id} size="sm" />
        ))}
        {active && active.assetIds.length > 4 ? <span className="text-faint">+{active.assetIds.length - 4}</span> : null}
      </span>
      {continuous(b) ? (
        <PickingNote b={b} />
      ) : b.order ? (
        <span className="flex min-w-0 shrink items-center gap-1.5">
          <span className="shrink-0 text-faint">for</span>
          <span className="truncate text-ink-2">{b.order.customer.split(" · ")[0]}</span>
          {active?.assetIds.includes(b.order.truckId) ? null : <EntityChip id={b.order.truckId} size="sm" />}
        </span>
      ) : next ? (
        <span className="shrink-0">
          {STAGES.find((s) => s.key === next.stage)!.short} {formatEta(next.enteredAt)}
        </span>
      ) : null}
    </>
  );
  return (
    <div data-batch-embedded className="@container flex h-full min-w-0 gap-2.5 p-3.5">
      <BatchColumn current={b.id} />
      <div data-dock-group className="flex min-w-0 flex-1 flex-col px-4 pt-3 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="contents @min-[1100px]:hidden">
            <BatchPicker current={b.id} />
          </div>
          <span className="hidden shrink-0 @min-[1400px]:block">
            <CropIcon crop={b.cropType} size={15} />
          </span>
          <div data-batch-name className="min-w-0 flex-1 truncate text-[14px] leading-tight font-medium text-ink">
            {b.cropName} <span className="font-normal text-muted">· {b.variety}</span>
            <span className="ml-3 hidden text-[12px] font-normal text-muted tabular-nums @min-[1400px]:inline">
              {formatNumber(units)} {plants ? "plants" : "trays"}
              {growing ? ` · Day ${b.cycleDay} of ${b.cycleDays}, seed to harvest` : ""}
            </span>
          </div>
          {/* on a wide dock the foot row moves up here, so the chart gets its height */}
          <div className="hidden min-w-0 items-center gap-2 pr-2 text-[11.5px] text-muted @min-[1400px]:flex">{where}</div>
          <span data-health={b.health} className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium" style={{ color: healthColor[b.health] }}>
            <StatusMark mark={mark} size={7} color={healthColor[b.health]} />
            {healthLabel[b.health]}
          </span>
          <button
            type="button"
            onClick={onTrace}
            title="Draw this batch's route through the facility"
            className={cn("flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ring-1 transition ring-inset", trace ? "bg-luna-soft text-luna-ink ring-luna-line" : "text-ink-2 ring-line-2 hover:bg-panel-3")}
          >
            <Route className="size-3.5" /> Trace route
          </button>
          <button type="button" onClick={() => useStudio.getState().open("crops", b.id)} aria-label={`Open crops, batch ${b.id}`} className="flex shrink-0 items-center gap-0.5 text-[12px] text-muted transition-colors hover:text-ink">
            Crops
            <ArrowRight className="size-3" />
          </button>
        </div>
        <div className="mt-3 hidden min-h-0 flex-1 @min-[1400px]:flex">
          <BatchBaseline b={b} onStage={showStage} />
        </div>
        <div data-batch-stepper className="my-auto @min-[1400px]:hidden">
          <Stepper b={b} accent={color.accent ?? color.leaf} />
        </div>
        <div className="flex items-center gap-2 text-[11.5px] text-muted @min-[1400px]:hidden">{where}</div>
      </div>
      <div data-dock-readout className="hidden w-[150px] shrink-0 flex-col px-4 pt-3 pb-3 min-[1180px]:flex @min-[1400px]:hidden">
        <span className="text-[11.5px] text-muted">Forecast</span>
        <span className="mt-1.5">
          <BigNum value={b.forecastKg >= 1000 ? b.forecastKg / 1000 : b.forecastKg} digits={b.forecastKg >= 1000 ? 2 : 0} unit={b.forecastKg >= 1000 ? "t" : "kg"} className="text-[30px]" />
        </span>
        <span className="mt-auto text-[11px] leading-snug text-faint">
          {formatNumber(perUnit, perUnit < 10 ? 1 : 0)} kg per {plants ? "plant" : "tray"}
          <br />
          {plants ? "this cycle" : "at harvest"}
        </span>
      </div>
      <div data-dock-readout className="hidden w-[150px] shrink-0 flex-col px-4 pt-3 pb-3 min-[1180px]:flex @min-[1400px]:hidden">
        <span className="text-[11.5px] text-muted">Grade A</span>
        <span className="mt-1.5">
          <BigNum value={b.gradeA * 100} digits={1} unit="%" className="text-[30px]" />
        </span>
        <span className="mt-auto flex flex-col gap-1.5">
          <span className="relative block h-[5px] rounded-full bg-panel-4">
            <span className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, Math.max(0, (b.gradeA * 100 - 80) * 5))}%`, background: b.gradeA >= 0.93 ? "var(--color-ok)" : "var(--color-warn)" }} />
            <span className="absolute -top-[3px] h-[11px] w-[2px] rounded-full bg-ink" style={{ left: `${(93 - 80) * 5}%` }} title="Target 93%" />
          </span>
          <span className="flex justify-between text-[10.5px] text-faint">
            <span>80</span>
            <span>target 93</span>
            <span>100</span>
          </span>
        </span>
      </div>
      <div data-dock-readout className="hidden w-[150px] shrink-0 flex-col px-4 pt-3 pb-3 min-[1180px]:flex @min-[1400px]:hidden">
        <span className="flex items-center gap-1.5 text-[11.5px] whitespace-nowrap text-muted">
          <CropIcon crop={b.cropType} />
          {CROP_WORD[b.cropType]} {plants ? "plants" : "trays"}
        </span>
        <span className="mt-1.5">
          <BigNum value={units} className="text-[30px]" />
        </span>
        {/* time, in grey: colour here would read as a status */}
        <span className="mt-auto mb-2 text-[11.5px] whitespace-nowrap text-muted">{ring.label}</span>
        <span className="flex items-center gap-2.5" role="img" aria-label={`${ring.label}, ${formatNumber(ring.share * 100)} %. ${ring.main} ${ring.sub}`}>
          <Ring value={ring.share} size={54} stroke={5} color="var(--color-ink-2)" track="var(--color-panel-4)">
            <span className="text-[12px] font-medium text-ink tabular-nums">{formatNumber(ring.share * 100)}%</span>
          </Ring>
          <span className="flex flex-col text-[11px] leading-[15px] whitespace-nowrap text-muted tabular-nums">
            <span className="text-[12px] text-ink">{ring.main}</span>
            <span>{ring.sub}</span>
          </span>
        </span>
      </div>
    </div>
  );
}
