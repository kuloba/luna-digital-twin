import { useMemo, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { useOps, type Task, type Treatment } from "@/studio/ops";
import { Bar, Btn, Entity, Facts, LineChart, SectionTitle, StatStrip, Tabs } from "@/studio/kit";
import { useStudio } from "@/studio/state";
import { CUCUMBER_STAGES, RIPENESS_STAGES } from "@/sim/cv";
import { STAGES } from "@/sim/types";
import { useTwin } from "@/sim/store";
import type { Asset, Batch, CompartmentCv, MetricKey, SimState, StageKey } from "@/sim/types";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo, formatClock, formatNumber } from "@/lib/format";
import {
  CLIMATE_KEYS,
  CV_BANDS,
  activeVisit,
  batchRowIds,
  climateHistory,
  climateNow,
  cycleShare,
  dayLabel,
  dispatchMs,
  dueLabel,
  growRooms,
  inBand,
  nextStep,
  planKg,
  stageIndex,
  stageLabel,
  stageShort,
  TOWER_READINGS,
  towersOf,
  verdictFor,
  visionCompartment,
  visionSummary,
} from "@/studio/data/crops";

/*
 * One batch, five facets: Overview, Growth, Climate, Yield, Journey.
 * Numbers come from the sim (`sim`) and the shared ops store; the page header and footer belong to Crops.
 */

export type CropFacet = "overview" | "growth" | "climate" | "yield" | "journey";

const FACETS: { id: CropFacet; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "growth", label: "Growth" },
  { id: "climate", label: "Climate" },
  { id: "yield", label: "Yield" },
  { id: "journey", label: "Journey" },
];

export function CropDetail({ batch, sim, onBack }: { batch: Batch; sim: SimState; onBack?: () => void }) {
  const [facet, setFacet] = useState<CropFacet>("overview");
  return (
    <div className="flex flex-col gap-6 px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {onBack ? (
          <Btn kind="ghost" icon={<ChevronLeft />} onClick={onBack}>
            All batches
          </Btn>
        ) : null}
        <Tabs value={facet} onChange={setFacet} options={FACETS} label="Batch facets" />
      </div>
      {facet === "overview" ? <Overview b={batch} sim={sim} /> : null}
      {facet === "growth" ? <Growth b={batch} sim={sim} /> : null}
      {facet === "climate" ? <Climate b={batch} sim={sim} /> : null}
      {facet === "yield" ? <Yield b={batch} sim={sim} /> : null}
      {facet === "journey" ? <Journey b={batch} sim={sim} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function Overview({ b, sim }: { b: Batch; sim: SimState }) {
  const tasks = useOps((s) => s.tasks);
  const treatments = useOps((s) => s.treatments);
  const setTaskStatus = useOps((s) => s.setTaskStatus);
  const open = tasks.filter((t) => t.batchId === b.id && t.status !== "done");
  // Rechecks of treatments on this batch's rows that are due today or already late.
  const rowIds = new Set(batchRowIds(b, sim));
  const endOfToday = new Date(clockNow());
  endOfToday.setHours(24, 0, 0, 0);
  const rechecks = treatments.filter((t) => rowIds.has(t.target) && !t.result && t.recheckAt < endOfToday.getTime());
  const needs = [
    ...open.map((t) => ({ at: t.dueAt, task: t, recheck: undefined as Treatment | undefined })),
    ...rechecks.map((t) => ({ at: t.recheckAt, task: undefined as Task | undefined, recheck: t })),
  ].sort((x, y) => x.at - y.at);
  const target = sim.kpis.gradeATarget;
  const gradePct = b.gradeA * 100;
  const climate = climateNow(b, sim);
  const next = nextStep(b);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <p className="studio-serif max-w-[52ch] text-[22px] leading-snug tracking-[-0.01em] text-ink">{verdictFor(b, target)}</p>
        <StageTrack b={b} />
      </div>
      <StatStrip
        items={[
          { label: "Forecast", value: formatNumber(b.forecastKg), unit: "kg", hint: `Plan ${formatNumber(planKg(b))} kg` },
          { label: "Grade A", value: formatNumber(gradePct, 1), unit: "%", tone: gradePct < target ? "warn" : "neutral", hint: `Target ${target} %` },
          {
            label: "Climate",
            value: !climate.rooms.length ? "No sensors" : climate.out.length ? `${climate.out.length} out of band` : "In band",
            tone: climate.out.length ? "warn" : "neutral",
            hint: climate.out.length ? climate.out[0] : climate.rooms.map((r) => r.name).join(", ") || undefined,
          },
          { label: b.order ? "Dispatch" : "Ready", value: dayLabel(dispatchMs(b)), hint: b.order ? b.order.customer.split(" · ")[0] : "Cold-chain exit, planned" },
        ]}
      />
      <div className="flex flex-col gap-1.5 text-[13px]">
        {next ? (
          <p className="text-ink-2">
            Next step: <span className="text-ink">{next.text}</span>, <span className="font-mono text-ink tabular-nums">{dayLabel(next.at)}</span>
          </p>
        ) : null}
        {growthLine(b, sim) ? <p className="text-ink-2">{growthLine(b, sim)}</p> : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-8">
        <section className="flex flex-col">
          <SectionTitle>What needs doing</SectionTitle>
          {needs.length ? (
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {needs.map((n) =>
                n.task ? (
                  <TaskLine key={n.task.id} task={n.task} onMove={() => setTaskStatus(n.task!.id, n.task!.status === "todo" ? "doing" : "done")} />
                ) : (
                  <RecheckLine key={n.recheck!.id} t={n.recheck!} />
                ),
              )}
            </ul>
          ) : (
            <p className="border-y border-line py-3 text-[13px] text-muted">Nothing open for this batch.</p>
          )}
        </section>
        <section className="flex flex-col">
          {b.order ? (
            <>
              <SectionTitle>Order</SectionTitle>
              <Facts
                items={[
                  ["Customer", b.order.customer],
                  ["Order", <span key="o" className="font-mono">{b.order.id}</span>],
                  ["Cases", formatNumber(b.order.cases)],
                  ["Truck", <Entity key="t" id={b.order.truckId} />],
                  ["Due", dayLabel(Date.parse(b.order.dueAt))],
                ]}
              />
            </>
          ) : (
            <p className="pt-1 text-[13px] text-muted">Not on an order yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}

/** Where the batch is in its life: five stage segments, the current one filled to its progress, and the day of cycle. */
function StageTrack({ b }: { b: Batch }) {
  const idx = stageIndex(b.stage);
  const pct = Math.round(b.stageProgress * 100);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="text-ink-2">
          <span className="font-mono tabular-nums text-ink">{pct} %</span> through {stageLabel(b.stage).toLowerCase()}
        </span>
        <span className="font-mono text-muted tabular-nums">
          Day {b.cycleDay} of {b.cycleDays}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-1" role="img" aria-label={`${stageLabel(b.stage)}, ${pct} % through`}>
        {STAGES.map((s, i) => (
          <div key={s.key} className="relative h-1.5 overflow-hidden rounded-full bg-panel-3">
            <span className="absolute inset-y-0 left-0 rounded-full bg-select" style={{ width: `${i < idx ? 100 : i === idx ? pct : 0}%` }} />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-5 gap-1 text-[11.5px]">
        {STAGES.map((s, i) => (
          <span key={s.key} className={cn("truncate", i === idx ? "font-medium text-ink" : i < idx ? "text-ink-2" : "text-muted")}>
            {stageShort(s.key)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** One line on growth from the rail scan: ripeness and trusses. Tower batches have no scan; their progress is the stage track. */
function growthLine(b: Batch, sim: SimState): string | undefined {
  const comp = visionCompartment(b, sim);
  if (!comp) return undefined;
  const s = visionSummary(comp);
  const total = s.stages.reduce((a, v) => a + v, 0) || 1;
  const ripe = (s.stages[4] + s.stages[5]) / total;
  const ripeName = comp.crop === "CUCUMBER" ? "pick size and over" : "light red or red";
  return `Ripe: ${formatNumber(ripe * 100, 1)} % at ${ripeName} · ${formatNumber(s.trusses / Math.max(1, s.plants), 1)} trusses a plant`;
}

function TaskLine({ task, onMove }: { task: Task; onMove: () => void }) {
  const late = task.dueAt < clockNow() && task.status === "todo";
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink">{task.title}</div>
        <div className={cn("mt-0.5 text-[11.5px]", late ? "text-warn-ink" : "text-muted")}>
          {task.status === "doing" ? "In progress" : "To do"} · due {dueLabel(task.dueAt)}
          {late ? " · late" : ""}
        </div>
      </div>
      <Btn kind="quiet" onClick={onMove} aria-label={`${task.status === "todo" ? "Start" : "Finish"}: ${task.title}`}>
        {task.status === "todo" ? "Start" : "Finish"}
      </Btn>
    </li>
  );
}

/** A treatment whose recheck is due: opens the pests page on its row to log the result. */
function RecheckLine({ t }: { t: Treatment }) {
  const late = t.recheckAt < clockNow();
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink">
          Recheck {t.pest} on {t.target}
        </div>
        <div className={cn("mt-0.5 text-[11.5px]", late ? "text-warn-ink" : "text-muted")}>
          Treated {dueLabel(t.at)} · recheck due {dueLabel(t.recheckAt)}
          {late ? " · late" : ""}
        </div>
      </div>
      <Btn kind="quiet" onClick={() => useStudio.getState().open("ipm", t.target)} aria-label={`Log the recheck: ${t.pest} on ${t.target}`}>
        Log recheck
      </Btn>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Growth                                                              */
/* ------------------------------------------------------------------ */

function Growth({ b, sim }: { b: Batch; sim: SimState }) {
  const comp = visionCompartment(b, sim);
  if (comp) return <VisionGrowth comp={comp} />;
  return <TowerGrowth b={b} sim={sim} />;
}

/** One reading against its band: a name, the value, the band, and where the value sits in it. */
function ReadingRow({ label, value, unit, low, high, precision = 1 }: { label: string; value: number; unit: string; low?: number; high?: number; precision?: number }) {
  const hasBand = low != null && high != null;
  const inside = inBand(value, low, high);
  const span = hasBand ? high! - low! : 1;
  const lo = hasBand ? low! - span * 0.5 : 0;
  const pos = hasBand ? (value - lo) / (span * 2) : 0.5;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_96px_120px_72px] items-center gap-4 border-b border-line py-2.5 text-[13px]">
      <span className="truncate text-ink-2">{label}</span>
      <span className={cn("text-right font-mono tabular-nums", inside ? "text-ink" : "text-warn-ink")}>
        {formatNumber(value, precision)} <span className="text-[11.5px] text-muted">{unit}</span>
      </span>
      <span className="text-right font-mono text-[12px] tabular-nums text-muted">
        {hasBand ? `${formatNumber(low!, precision)} to ${formatNumber(high!, precision)}` : "No band"}
      </span>
      <span className="flex justify-end">{hasBand ? <Bar value={Math.min(1, Math.max(0, pos))} tone={inside ? "neutral" : "warn"} /> : null}</span>
    </div>
  );
}

function ReadingsHead() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_96px_120px_72px] gap-4 border-b border-line pb-1.5 text-[11.5px] font-medium text-muted">
      <span>Reading</span>
      <span className="text-right">Now</span>
      <span className="text-right">Band</span>
      <span />
    </div>
  );
}

function VisionGrowth({ comp }: { comp: CompartmentCv }) {
  const s = visionSummary(comp);
  const total = s.stages.reduce((a, v) => a + v, 0) || 1;
  const ripe = (s.stages[4] + s.stages[5]) / total;
  const cuc = comp.crop === "CUCUMBER";
  const stageNames = cuc ? CUCUMBER_STAGES : RIPENESS_STAGES;
  const ripeName = cuc ? "pick size and over" : "light red and red";
  const ago = formatAgo(s.lastScan);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-baseline justify-between gap-4">
        <p className="text-[13px] text-muted">Read from the LUNA rail scan, every plant in the compartment.</p>
        <span className="shrink-0 text-[12px] text-muted">Scanned {ago}</span>
      </div>
      <section>
        <ReadingsHead />
        <ReadingRow label="Plant height" value={s.avgHeight} unit="m" low={CV_BANDS.height[0]} high={CV_BANDS.height[1]} precision={2} />
        <ReadingRow label="Stem, 15 cm below head" value={s.avgStem} unit="mm" low={CV_BANDS.stem[0]} high={CV_BANDS.stem[1]} />
        <ReadingRow label="Trusses per plant" value={s.trusses / Math.max(1, s.plants)} unit="" precision={1} />
      </section>
      <section className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-8">
        <div>
          <SectionTitle right={<span className="text-[12px] text-muted">Share of fruit</span>}>Ripeness</SectionTitle>
          <ul className="flex flex-col gap-2">
            {stageNames.map((st, i) => {
              const share = s.stages[i] / total;
              return (
                <li key={st.label} className="grid grid-cols-[96px_minmax(0,1fr)_64px] items-center gap-3 text-[13px]">
                  <span className="text-ink-2">{st.label}</span>
                  <Bar value={share} className="block h-2 w-full" />
                  <span className="text-right font-mono tabular-nums text-ink">{formatNumber(share * 100, 1)} %</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[12px] text-muted">Ripe ({ripeName}): {formatNumber(ripe * 100, 1)} %</p>
        </div>
        <div>
          <SectionTitle>Pests</SectionTitle>
          {s.pests.length ? (
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {s.pests.map((p) => (
                <li key={p.kind} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                  <span className="text-ink">{p.kind}</span>
                  <span className="flex items-center gap-3 text-muted">
                    <span className="font-mono tabular-nums text-ink">{formatNumber(p.plants)} plants</span>
                    <span>worst in</span>
                    <Entity id={p.worstRow} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-y border-line py-3 text-[13px] text-muted">No pest pressure in the last scan.</p>
          )}
        </div>
      </section>
    </div>
  );
}

function TowerGrowth({ b, sim }: { b: Batch; sim: SimState }) {
  const towers = towersOf(b, sim);
  if (!towers.length) {
    return <p className="py-10 text-center text-[13px] text-muted">No growing place for this batch in the twin yet.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[13px] text-muted">Average over {formatNumber(towers.length)} {towers.length === 1 ? "tower" : "towers"} in the cultivation room, from the live sensors.</p>
      <section>
        <ReadingsHead />
        {TOWER_READINGS.map(({ key, label }) => {
          const ms = towers.map((t) => t.metrics[key]).filter((m): m is NonNullable<typeof m> => !!m);
          if (!ms.length) return null;
          const first = ms[0];
          const avg = ms.reduce((a, m) => a + m.value, 0) / ms.length;
          return <ReadingRow key={key} label={label} value={avg} unit={first.unit} low={first.low} high={first.high} precision={first.precision} />;
        })}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Climate                                                             */
/* ------------------------------------------------------------------ */

type Span = 24 | 168;

function Climate({ b, sim }: { b: Batch; sim: SimState }) {
  const rooms = growRooms(b, sim);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [span, setSpan] = useState<Span>(24);
  // The history is rebuilt from the untravelled state; it refreshes every five minutes, not every tick.
  const bucket = Math.floor(clockNow() / 300_000);
  const series = useMemo(() => {
    const room = rooms.find((r) => r.id === roomId) ?? rooms[0];
    if (!room) return {};
    return climateHistory(useTwin.getState().live, room.id, CLIMATE_KEYS.map((k) => k.key), clockNow(), span);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rooms.map((r) => r.id).join(), roomId, span, bucket]);
  if (!rooms.length) {
    return <p className="py-10 text-center text-[13px] text-muted">No room sensors for this batch's place yet.</p>;
  }
  const room = rooms.find((r) => r.id === roomId) ?? rooms[0];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {rooms.length > 1 ? (
          <Tabs value={room.id} onChange={setRoomId} options={rooms.map((r) => ({ id: r.id, label: r.name.replace(/^Grow Room /, "Room ").replace(/^Compartment /, "") }))} label="Room" />
        ) : (
          <span className="text-[13px] text-muted">{room.name}</span>
        )}
        <div className="flex items-center gap-3">
          <span className="text-[12px] text-muted">Hourly averages from the room sensors</span>
          <Tabs
            value={String(span) as `${Span}`}
            onChange={(v) => setSpan(Number(v) as Span)}
            options={[
              { id: "24", label: "24 h" },
              { id: "168", label: "7 days" },
            ]}
            label="Time span"
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        {CLIMATE_KEYS.map(({ key, label }) => (
          <ClimateCard key={key} room={room} metricKey={key} label={label} points={series[key] ?? []} span={span} />
        ))}
      </div>
    </div>
  );
}

function ClimateCard({ room, metricKey, label, points, span }: { room: Asset; metricKey: MetricKey; label: string; points: { at: number; v: number }[]; span: Span }) {
  const m = room.metrics[metricKey];
  if (!m) return null;
  const labels = points.map((p) => (span === 24 ? formatClock(p.at) : new Date(p.at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })));
  const band: [number, number] | undefined = m.low != null && m.high != null ? [m.low, m.high] : undefined;
  const inside = inBand(m.value, m.low, m.high);
  const unit = m.unit ? ` ${m.unit}` : "";
  return (
    <section className="rounded-[12px] bg-panel p-4 ring-1 ring-line ring-inset">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-ink-2">{label}</span>
        <span className={cn("font-mono text-[15px] tabular-nums", inside ? "text-ink" : "text-warn-ink")}>
          {formatNumber(m.value, m.precision)}
          <span className="text-[11.5px] text-muted">{unit}</span>
        </span>
      </div>
      <div className="mt-1 text-right font-mono text-[11.5px] text-muted tabular-nums">{band ? `Band ${formatNumber(band[0], m.precision)} to ${formatNumber(band[1], m.precision)}` : "No band"}</div>
      <div className="mt-2">
        {points.length > 1 ? (
          <LineChart series={[{ id: "v", label: "", values: points.map((p) => p.v) }]} labels={labels} band={band} height={130} unit={m.unit} />
        ) : (
          <p className="py-8 text-center text-[12.5px] text-muted">Not enough history yet.</p>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Yield                                                               */
/* ------------------------------------------------------------------ */

function Yield({ b, sim }: { b: Batch; sim: SimState }) {
  const plan = planKg(b);
  const toDate = plan * cycleShare(b);
  const vs = (b.forecastKg / plan - 1) * 100;
  const comp = visionCompartment(b, sim);
  const summary = comp ? visionSummary(comp) : undefined;
  const target = sim.kpis.gradeATarget;
  const gradePct = b.gradeA * 100;
  const items: { label: string; value: string; unit?: string; hint?: string; tone?: "neutral" | "warn" }[] = [
    { label: "Forecast", value: formatNumber(b.forecastKg), unit: "kg", hint: "Season total" },
    { label: "Season plan", value: formatNumber(plan), unit: "kg" },
    { label: "Plan to date", value: formatNumber(toDate), unit: "kg", hint: `Day ${b.cycleDay} of ${b.cycleDays}` },
    { label: "Grade A", value: formatNumber(gradePct, 1), unit: "%", hint: `Target ${target} %`, tone: gradePct < target ? "warn" : "neutral" },
  ];
  if (summary) items.push({ label: "Ready in 7 days", value: formatNumber(summary.readyKg7d), unit: "kg", hint: "From the rail scan" });
  return (
    <div className="flex flex-col gap-6">
      <StatStrip items={items} />
      <p className={cn("text-[13px]", vs < -2 ? "text-warn-ink" : "text-muted")}>
        Forecast is {formatNumber(Math.abs(vs), 1)} % {vs < 0 ? "below" : "above"} the season plan.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Journey                                                             */
/* ------------------------------------------------------------------ */

const STAGE_LABEL: Record<StageKey, string> = {
  SEEDING: "Seeding and propagation",
  CULTIVATION: "Cultivation",
  HARVEST: "Automated harvest",
  QUALITY: "Quality and food safety",
  COLD_CHAIN: "Packaging and cold chain",
};

function Journey({ b, sim }: { b: Batch; sim: SimState }) {
  const tasks = useOps((s) => s.tasks);
  const now = activeVisit(b);
  const done = tasks.filter((t) => t.batchId === b.id && t.status === "done").sort((x, y) => (x.doneAt ?? 0) - (y.doneAt ?? 0));
  return (
    <div className="flex flex-col gap-6">
      <section>
        <div className="grid grid-cols-[170px_minmax(0,1fr)_150px_150px_72px] gap-4 border-b border-line pb-1.5 text-[11.5px] font-medium text-muted">
          <span>Stage</span>
          <span>Where</span>
          <span>In</span>
          <span>Out</span>
          <span className="text-right">Status</span>
        </div>
        {b.route.map((v) => {
          const current = v === now;
          return (
            <div key={v.stage} className="grid grid-cols-[170px_minmax(0,1fr)_150px_150px_72px] items-start gap-4 border-b border-line py-2.5 text-[13px]">
              <div className="min-w-0">
                <div className={cn("truncate", current ? "font-medium text-ink" : "text-ink-2")}>{STAGE_LABEL[v.stage]}</div>
                {v.note ? <div className="mt-0.5 text-[11.5px] text-muted">{v.note}</div> : null}
              </div>
              <div className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                {v.assetIds.length ? (
                  v.assetIds.map((id, i) => (
                    <span key={id} className="flex items-center gap-x-3">
                      {i > 0 ? <span className="text-faint">·</span> : null}
                      <Entity id={id} label={sim.assets[id]?.name ?? id} />
                    </span>
                  ))
                ) : (
                  <span className="text-muted">Not assigned</span>
                )}
              </div>
              <span className="font-mono text-[12.5px] tabular-nums text-ink-2">{dayLabel(Date.parse(v.enteredAt))}</span>
              <span className="font-mono text-[12.5px] tabular-nums text-ink-2">{dayLabel(Date.parse(v.exitedAt))}</span>
              <span className={cn("text-right text-[12.5px]", current ? "font-medium text-ink" : "text-muted")}>{v.status === "DONE" ? "Done" : v.status === "ACTIVE" ? "Now" : "Planned"}</span>
            </div>
          );
        })}
      </section>
      <BatchChecks b={b} sim={sim} />
      {done.length ? (
        <section>
          <SectionTitle>Finished on this batch</SectionTitle>
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {done.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 py-2.5 text-[13px]">
                <span className="min-w-0 truncate text-ink">{t.title}</span>
                <span className="shrink-0 font-mono text-[12.5px] tabular-nums text-muted">{t.doneAt ? formatClock(t.doneAt) : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** Treatments and hand counts logged on this batch's rows, newest first. */
function BatchChecks({ b, sim }: { b: Batch; sim: SimState }) {
  const treatments = useOps((s) => s.treatments);
  const scouting = useOps((s) => s.scouting);
  const rows = new Set(batchRowIds(b, sim));
  const trts = treatments.filter((t) => rows.has(t.target)).sort((x, y) => y.at - x.at);
  const counts = scouting.filter((x) => rows.has(x.target) && x.count !== undefined).sort((x, y) => y.at - x.at);
  if (!trts.length && !counts.length) return null;
  return (
    <div className="flex flex-col gap-6">
      {trts.length ? (
        <section>
          <SectionTitle>Treatments on the rows</SectionTitle>
          <div className="grid grid-cols-[110px_minmax(0,1fr)_170px_200px] gap-4 border-b border-line pb-1.5 text-[11.5px] font-medium text-muted">
            <span>Row</span>
            <span>Treatment</span>
            <span>Treated</span>
            <span>Recheck</span>
          </div>
          {trts.map((t) => (
            <div key={t.id} className="grid grid-cols-[110px_minmax(0,1fr)_170px_200px] items-center gap-4 border-b border-line py-2.5 text-[13px]">
              <Entity id={t.target} />
              <span className="min-w-0 truncate text-ink-2">
                {t.pest}, {t.product}
              </span>
              <span className="font-mono text-[12.5px] tabular-nums text-ink-2">{dueLabel(t.at)}</span>
              <span className={cn("text-[12.5px]", t.result ? "text-ink-2" : "text-warn-ink")}>{t.result ? `Logged: ${t.result}` : `Open, due ${dueLabel(t.recheckAt)}`}</span>
            </div>
          ))}
        </section>
      ) : null}
      {counts.length ? (
        <section>
          <SectionTitle>Hand counts on the rows</SectionTitle>
          <div className="grid grid-cols-[110px_minmax(0,1fr)_170px_200px] gap-4 border-b border-line pb-1.5 text-[11.5px] font-medium text-muted">
            <span>Row</span>
            <span>Pest</span>
            <span>Counted</span>
            <span className="text-right">Count</span>
          </div>
          {counts.map((x) => (
            <div key={x.id} className="grid grid-cols-[110px_minmax(0,1fr)_170px_200px] items-center gap-4 border-b border-line py-2.5 text-[13px]">
              <Entity id={x.target} />
              <span className="min-w-0 truncate text-ink-2">{x.pest ?? "Not named"}</span>
              <span className="font-mono text-[12.5px] tabular-nums text-ink-2">{dueLabel(x.at)}</span>
              <span className="text-right font-mono text-[12.5px] tabular-nums text-ink">
                {formatNumber(x.count ?? 0, Number.isInteger(x.count ?? 0) ? 0 : 1)}
                {x.unit ? <span className="text-muted"> {x.unit}</span> : null}
              </span>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
