import { ArrowRight, LayoutGrid } from "lucide-react";
import { useEffect, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { useTwin } from "@/sim/store";
import type { Batch, CropType } from "@/sim/types";
import { stageLabel } from "@/studio/data/crops";
import {
  CROP_LABEL,
  DAY,
  LANES,
  LANE_BY_ID,
  SEED_MS,
  WINDOW_DAYS,
  batchSpans,
  cropPlans,
  dayToSowAt,
  fitLane,
  fmtDay,
  fmtShort,
  gapsIn,
  largestGapSuggestion,
  loadPlanned,
  mondayOf,
  nextFree,
  overlapping,
  placesOf,
  plannedSpans,
  savePlanned,
  towerShareAt,
  toDayInput,
  type Lane,
  type Planned,
  type Span,
} from "@/studio/data/planning";
import { BarChart, BatchLink, Btn, Card, EmptyState, Facts, GroupHead, Input, LinkBtn, openEntity, Page, Select, SectionTitle } from "@/studio/kit";
import { ops, useOps } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

/**
 * Space planning: where the tower places and compartments are free over the next 8 weeks. One lane per place (a block of four towers,
 * or a compartment). Click a bar for its facts. "Plan a sowing" proposes a sow date for the first gap that fits, and saves a bar and a task.
 */
export default function Planning({ param }: PageProps) {
  const sim = useTwin((s) => s.live);
  const now = clockNow();
  const batches = Object.values(sim.batches);
  const plans = cropPlans(batches);
  const [planned, setPlanned] = useState<Planned[]>(loadPlanned);
  const real = batchSpans(batches, now);
  const spans: Span[] = [...real, ...plannedSpans(planned)];
  const byLane = (id: string) => spans.filter((s) => s.lane === id);

  // The picked bar is in the address (a batch or a planned sowing), and kept for when you come back from the menu.
  const named = param ? (batches.find((b) => b.id === param || b.code === param)?.id ?? planned.find((p) => p.id === param)?.id) : undefined;
  const [kept, setKept] = usePageState<string | undefined>("planning.bar", undefined);
  useEffect(() => {
    if (named) setKept(named);
  }, [named, setKept]);
  const sel = named ?? kept;
  const pick = (id: string) => {
    setKept(id);
    useStudio.getState().swap(id);
  };

  // The suggestion for the largest gap sets the form's first state.
  const sug = largestGapSuggestion(plans, byLane, now);
  // The suggested sowing for the suggested place: the same fit the form uses, so the text and the form agree.
  const sugAt = sug ? (fitLane(byLane(sug.lane.id), sug.crop, now) ?? sug.fit) : null;
  // The draft holds only what was chosen; the rest follows the suggestion, so clearing it starts afresh.
  const [cropDraft, setCropType] = usePageState<CropType | null>("planning.crop", null);
  const [laneDraft, setLaneId] = usePageState<string | null>("planning.lane", null);
  const [sowDay, setSowDay] = usePageState<string | null>("planning.sowDay", null);
  const cropType: CropType = cropDraft ?? sug?.crop.type ?? plans[0]?.type ?? "LETTUCE";
  const laneId: string = laneDraft ?? sug?.lane.id ?? LANES[0].id;
  const [saved, setSaved] = useState<{ text: string; taskId: string } | null>(null);
  const savedTask = useOps((s) => s.tasks.some((t) => t.id === saved?.taskId));

  /* Next free place, in one sentence. */
  const blocks = LANES.filter((l) => l.kind === "block");
  const minGrow = Math.min(...plans.filter((p) => p.kind === "block").map((p) => p.growMs));
  const nf = Number.isFinite(minGrow) ? nextFree(blocks, byLane, now, minGrow) : null;
  const nfSow = nf ? Math.max(now, nf.from - SEED_MS) : 0;
  const nfFill = nfSow + SEED_MS;
  const nextSentence = nf
    ? `Next free place: ${nf.lane.label}, free from ${fmtDay(nf.from)}; a sowing ${nfSow <= now ? "today" : `on ${fmtDay(nfSow)}`} fills it from ${fmtDay(nfFill)}.`
    : "No tower place is free for a full crop cycle in the next 8 weeks.";

  /* Weekly share of tower places in use, planned sowings included. */
  const weeks = Array.from({ length: 8 }, (_, k) => {
    const t = now + k * 7 * DAY;
    return { label: fmtShort(t), value: towerShareAt(spans, t) };
  });

  /* Plan a sowing. */
  const crop = plans.find((p) => p.type === cropType) ?? null;
  const lane: Lane | null = LANE_BY_ID[laneId] ?? null;
  const laneSpans = lane ? byLane(lane.id) : [];
  const proposal = crop && lane ? fitLane(laneSpans, crop, now) : null;
  const sowAt = sowDay ? dayToSowAt(sowDay) : (proposal?.sowAt ?? null);
  const start = sowAt != null ? sowAt + SEED_MS : null;
  const end = start != null && crop ? start + crop.growMs : null;
  const clash = start != null && end != null ? overlapping(laneSpans, start, end) : [];
  const passed = sowAt != null && sowAt < now;
  const canSave = !!crop && !!lane && sowAt != null && start != null && end != null && clash.length === 0 && !passed;
  const placeOptions = crop
    ? LANES.filter((l) => l.kind === crop.kind).map((l) => {
        const f = fitLane(byLane(l.id), crop, now);
        const when = !f ? "no room" : f.freeFrom <= now + DAY / 2 ? "free now" : `free from ${fmtDay(f.freeFrom)}`;
        return { value: l.id, label: `${l.label} · ${when}` };
      })
    : [];

  const pickCrop = (t: CropType) => {
    const next = plans.find((p) => p.type === t);
    setCropType(t);
    setSowDay(null);
    setSaved(null);
    setLaneId(next && LANE_BY_ID[laneId]?.kind !== next.kind ? (LANES.find((l) => l.kind === next.kind)?.id ?? laneId) : laneId);
  };
  const pickLane = (id: string) => {
    setCropType(cropType);
    setLaneId(id);
    setSowDay(null);
    setSaved(null);
  };
  const useSuggestion = () => {
    if (!sug) return;
    setCropType(sug.crop.type);
    setLaneId(sug.lane.id);
    setSowDay(null);
    setSaved(null);
  };

  const save = () => {
    if (!canSave || !crop || !lane || sowAt == null || start == null || end == null) return;
    const due = new Date(sowAt);
    due.setHours(8, 0, 0, 0);
    const taskId = ops().addTask({
      title: `Sow ${crop.label.toLowerCase()} into ${lane.label}`,
      kind: "crop work",
      target: lane.towers[0],
      crew: "crop-care",
      assignee: "maya",
      dueAt: due.getTime(),
      estMin: 60,
      source: "plan",
      note: `Fills ${lane.label} from ${fmtDay(start)}. Ready ${fmtDay(end)}.`,
    });
    const rec: Planned = { id: `plan-${sowAt.toString(36)}-${lane.id}`, crop: crop.type, lane: lane.id, sowAt, start, end, kg: crop.kg, taskId };
    const next = [...planned, rec];
    savePlanned(next);
    setPlanned(next);
    pick(rec.id);
    // The form goes back to a fresh suggestion, worked out from the places as they now stand.
    setCropType(null);
    setLaneId(null);
    setSowDay(null);
    setSaved({ text: `Saved. Crop care has it on ${fmtDay(due.getTime())} at 08:00.`, taskId });
  };

  const removePlanned = (id: string) => {
    // The task made for the sowing goes with it; a finished one stays, as a record of work done.
    const task = ops().tasks.find((t) => t.id === planned.find((p) => p.id === id)?.taskId);
    if (task && task.status !== "done") ops().removeTask(task.id);
    const next = planned.filter((p) => p.id !== id);
    savePlanned(next);
    setPlanned(next);
    setSaved(null);
  };

  /* Facts for the selected bar. */
  const selBatch = sel ? batches.find((b) => b.id === sel) : undefined;
  const selPlan = sel ? planned.find((p) => p.id === sel) : undefined;

  const winStart = now - 2 * DAY;
  const winEnd = now + WINDOW_DAYS * DAY;
  const WIN = winEnd - winStart;
  const pct = (t: number) => Math.min(100, Math.max(0, ((t - winStart) / WIN) * 100));
  const ticks = Array.from({ length: 9 }, (_, k) => now + k * 7 * DAY);
  const weekLabels = ticks.slice(0, 8);
  const groups: { label: string; room: Lane["room"] }[] = [
    { label: "Grow Room V1", room: "V1" },
    { label: "Grow Room V2", room: "V2" },
    { label: "Glasshouse", room: "GH" },
  ];

  return (
    <Page icon={<LayoutGrid className="size-5" />} title="Space planning" meta="Batches by room and week">
      <div className="flex flex-col gap-6 px-6 py-6">
        <section className="flex flex-col gap-4">
          <p className="text-[15px] leading-relaxed text-ink">{nextSentence}</p>
          <div>
            <div className="pb-1 text-[12px] text-muted">Tower places in use, share by week for the next 8 weeks (planned sowings included)</div>
            <BarChart bars={weeks.map((w) => ({ label: w.label, value: w.value }))} unit="%" height={150} highlight={null} />
          </div>
        </section>

        <Card role="region" aria-label="Places by week">
          <div className="flex items-end gap-3 px-3 pt-3">
            <div className="w-[168px] shrink-0" />
            <div className="relative h-6 min-w-0 flex-1 text-[11px] text-muted">
              {weekLabels.map((t, k) => (
                <span key={k} className="absolute top-1 -translate-x-0 whitespace-nowrap" style={{ left: `${pct(t)}%` }}>
                  {fmtShort(t)}
                </span>
              ))}
            </div>
          </div>
          {groups.map((g) => {
            const lanes = LANES.filter((l) => l.room === g.room);
            const busy = lanes.filter((l) => byLane(l.id).some((s) => s.start <= now && s.end > now)).length;
            return (
              <div key={g.label}>
                <div>
                  <GroupHead label={g.label} figure={`${busy} of ${lanes.length} in use now`} />
                </div>
                <div className="px-3 pb-2">
                  {lanes.map((l) => {
                    const ls = byLane(l.id);
                    const gaps = gapsIn(ls, now);
                    const batchOnly = ls.filter((s) => s.batchId);
                    const over: { start: number; end: number }[] = [];
                    batchOnly.forEach((a, i) =>
                      batchOnly.slice(i + 1).forEach((b) => {
                        if (a.start < b.end && b.start < a.end) over.push({ start: Math.max(a.start, b.start), end: Math.min(a.end, b.end) });
                      }),
                    );
                    return (
                      <div key={l.id} className="flex h-8 items-stretch">
                        <div className="flex w-[168px] shrink-0 items-center pr-3 font-mono text-[12px] text-ink-2">{l.label}</div>
                        <div className="relative min-w-0 flex-1 overflow-hidden rounded-[6px] bg-panel-2">
                          <span className="pointer-events-none absolute top-0 z-0 h-full w-0.5 bg-select-ink" style={{ left: `${pct(now)}%` }} />
                          {gaps.map((gap, i) => {
                            const gEnd = gap.end ?? winEnd;
                            const w = pct(Math.min(gEnd, winEnd)) - pct(gap.start);
                            if (w <= 0) return null;
                            const days = Math.round((Math.min(gEnd, winEnd) - gap.start) / DAY);
                            return (
                              <span key={i} className="absolute top-0 flex h-full items-center pl-2 text-[11px] whitespace-nowrap text-faint" style={{ left: `${pct(gap.start)}%`, width: `${w}%` }}>
                                {w >= 9 ? (gap.end === null ? "Free" : `Free ${days} days`) : null}
                              </span>
                            );
                          })}
                          {ls.map((s, i) => {
                            const left = pct(s.start);
                            const w = pct(s.end) - left;
                            if (w <= 0) return null;
                            const id = s.batchId ?? s.plannedId ?? "";
                            const on = sel === id;
                            const batch = s.batchId ? batches.find((b) => b.id === s.batchId) : undefined;
                            const plan = s.plannedId ? planned.find((p) => p.id === s.plannedId) : undefined;
                            const label = batch ? batch.code : plan ? CROP_LABEL[plan.crop] : "";
                            return (
                              <button
                                key={`${id}-${i}`}
                                type="button"
                                onClick={() => pick(id)}
                                title={batch ? `${batch.code} · ${batch.cropName}` : plan ? `Planned: ${CROP_LABEL[plan.crop]}` : ""}
                                className="absolute top-0 z-[1] h-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-select-line"
                                style={{ left: `${left}%`, width: `${w}%` }}
                              >
                                <span
                                  className={cn(
                                    "absolute inset-x-0.5 top-[5px] flex h-[22px] items-center overflow-hidden rounded-[6px] font-mono text-[11px] whitespace-nowrap",
                                    batch ? "bg-panel text-ink" : "px-2 text-ink-2 outline-1 -outline-offset-1 outline-dashed outline-ink-2",
                                    on && "ring-2 ring-select-line ring-offset-1 ring-offset-panel",
                                  )}
                                >
                                  {batch ? <span aria-hidden className="absolute inset-0 bg-line-2" /> : null}
                                  <span className={cn("relative", batch && "px-2")}>{w >= 6 ? label : null}</span>
                                </span>
                              </button>
                            );
                          })}
                          {over.map((o, i) => (
                            <span key={`o${i}`} className="absolute bottom-0 h-[3px] bg-crit" style={{ left: `${pct(o.start)}%`, width: `${pct(o.end) - pct(o.start)}%` }} />
                          ))}
                          {ticks.map((t, k) => (
                            <span key={`t${k}`} className="pointer-events-none absolute top-0 h-full w-px bg-line" style={{ left: `${pct(t)}%` }} />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-4 py-2.5 text-[12px] text-muted">
            <span className="inline-flex items-center gap-2"><span className="inline-block h-3 w-5 rounded-[3px] bg-line-2" />Batch in place</span>
            <span className="inline-flex items-center gap-2"><span className="inline-block h-3 w-5 rounded-[3px] outline-1 -outline-offset-1 outline-dashed outline-ink-2" />Planned sowing</span>
            <span className="inline-flex items-center gap-2"><span className="inline-block h-[3px] w-5 bg-crit" />Two batches on one place</span>
            <span className="inline-flex items-center gap-2"><span className="inline-block h-3 w-0.5 bg-select-ink" />Now</span>
          </div>
        </Card>

        <section className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-6">
          <Card className="flex flex-col gap-4 p-5">
            <SectionTitle>Plan a sowing</SectionTitle>
            {sug ? (
              <Card className="flex flex-col gap-2 bg-panel-2 p-4 text-[13px]">
                <div className="text-muted">
                  Largest gap: {sug.lane.label}, {Math.round(sug.days)} days from {fmtDay(sug.gap.start)}.
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-ink">
                    Sow {sug.crop.label.toLowerCase()} on {fmtDay(sugAt!.sowAt)}: {sug.crop.kg.toLocaleString("en-US")} kg, ready week of {fmtShort(mondayOf(sugAt!.end))}.
                  </span>
                  <Btn kind="quiet" onClick={useSuggestion}>Use this</Btn>
                </div>
              </Card>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <Select label="Crop" value={cropType} onChange={(v) => pickCrop(v as CropType)} options={plans.map((p) => ({ value: p.type, label: p.label }))} className="w-full max-w-none" />
              <Select label="Place" value={laneId} onChange={pickLane} options={placeOptions} className="w-full max-w-none" />
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-ink-2">Sow date</span>
              <Input
                type="date"
                value={sowAt != null ? toDayInput(sowAt) : ""}
                onChange={(e) => setSowDay(e.target.value || null)}
                className="w-[200px] tabular-nums"
              />
            </label>
            {crop && lane && start != null && end != null ? (
              <Facts
                items={[
                  ["In place", `${fmtDay(start)}–${fmtDay(end)}`],
                  ["Expected", `${crop.kg.toLocaleString("en-US")} kg`],
                  ["Ready", `Week of ${fmtShort(mondayOf(end))}`],
                ]}
              />
            ) : null}
            {passed ? <p className="text-[13px] text-warn-ink">Pick a date from today on.</p> : null}
            {clash.length ? (
              <p className="text-[13px] text-warn-ink">
                Overlaps{" "}
                {clash.map((c, i) => (
                  <span key={c.batchId ?? c.plannedId}>
                    {i ? ", " : ""}
                    {c.batchId ? <BatchLink id={c.batchId} /> : "a planned sowing"}
                  </span>
                ))}{" "}
                in this place until {fmtDay(Math.max(...clash.map((c) => c.end)))}. Pick another date or place.
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <Btn kind="primary" onClick={save} disabled={!canSave}>Save sowing</Btn>
              {saved ? <span role="status" className="text-[13px] text-muted">{saved.text}</span> : null}
              {saved && savedTask ? (
                <Btn kind="ghost" onClick={() => useStudio.getState().open("tasks", saved.taskId)}>
                  Open task
                </Btn>
              ) : null}
            </div>
          </Card>

          <Card className="flex flex-col gap-4 p-5">
            <SectionTitle>{selBatch ? "Batch" : selPlan ? "Planned sowing" : "Selected"}</SectionTitle>
            {selBatch ? (
              <BatchFacts batch={selBatch} />
            ) : selPlan ? (
              <PlanFacts plan={selPlan} onRemove={() => removePlanned(selPlan.id)} />
            ) : (
              <EmptyState compact title="Click a bar to see its facts." />
            )}
          </Card>
        </section>
      </div>
    </Page>
  );
}

function BatchFacts({ batch: b }: { batch: Batch }) {
  const cult = b.route.find((v) => v.stage === "CULTIVATION");
  const places = placesOf(cult?.assetIds ?? []);
  return (
    <>
      <div className="flex items-center gap-3">
        <BatchLink id={b.id} />
        <span className="text-[13px] text-muted">{b.cropName}</span>
      </div>
      <Facts
        items={[
          ["Variety", b.variety],
          ["Stage", stageLabel(b.stage)],
          ["Cycle", `Day ${b.cycleDay} of ${b.cycleDays}`],
          ["Place", places.join(", ") || "Not in a place"],
          ["Cultivation", cult ? `${fmtShort(Date.parse(cult.enteredAt))}–${fmtShort(Date.parse(cult.exitedAt))}` : "None"],
          ["Forecast kg", b.forecastKg.toLocaleString("en-US")],
          [
            "Order",
            b.order ? (
              <>
                <LinkBtn onClick={() => useStudio.getState().open("dispatch", b.order!.id)}>{b.order.customer}</LinkBtn>, due {fmtDay(Date.parse(b.order.dueAt))}
              </>
            ) : (
              "No order"
            ),
          ],
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Btn kind="quiet" icon={<ArrowRight />} onClick={() => useStudio.getState().open("crops", b.id)}>
          Open batch
        </Btn>
        <Btn kind="ghost" onClick={() => openEntity(b.id)}>
          Show in the twin
        </Btn>
      </div>
    </>
  );
}

function PlanFacts({ plan: p, onRemove }: { plan: Planned; onRemove: () => void }) {
  const task = useOps((s) => s.tasks.find((t) => t.id === p.taskId));
  return (
    <>
      <Facts
        items={[
          ["Crop", CROP_LABEL[p.crop] ?? p.crop],
          ["Place", LANE_BY_ID[p.lane]?.label ?? p.lane],
          ["Sow", fmtDay(p.sowAt)],
          ["In place", `${fmtDay(p.start)}–${fmtDay(p.end)}`],
          ["Expected", `${p.kg.toLocaleString("en-US")} kg`],
          ["Ready", `Week of ${fmtShort(mondayOf(p.end))}`],
        ]}
      />
      <div className="flex flex-wrap items-center gap-3">
        {task ? (
          <Btn kind="quiet" onClick={() => useStudio.getState().open("tasks", task.id)}>
            Open task
          </Btn>
        ) : null}
        <Btn kind="quiet" onClick={onRemove}>Remove planned bar</Btn>
        {task ? <span className="text-[12px] text-muted">{task.status === "done" ? "Its task is done and stays in Tasks." : "Removing the bar removes its task too."}</span> : null}
      </div>
    </>
  );
}
