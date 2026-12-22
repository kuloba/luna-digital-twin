import { Download, Lock, ShieldCheck, Timer, Unlock } from "lucide-react";
import { useEffect, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { useTwin } from "@/sim/store";
import { STAGES, type Asset, type Batch } from "@/sim/types";
import { Btn, Chip, Entity, Facts, Field, GroupHead, ListRow, Page, SearchField, SectionTitle, Select, Split, Tabs, downloadCsv, openEntity, type Tone } from "@/studio/kit";
import {
  CALIBRATION_DAYS,
  HOLD_REASONS,
  PAA_BAND,
  STATE_RANK,
  buildChain,
  buildChecks,
  currentIndex,
  fmtWhen,
  sharedWith,
  stopsOf,
  traceRows,
  useHolds,
  windowLabel,
  type Check,
  type ChainStep,
  type CheckState,
  type Hold,
} from "@/studio/data/safety";
import { ops, useOps } from "@/studio/ops";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

/** Food safety: the trace of a lot through its real route, and the checks that support audit prep. */

type Tab = "trace" | "checks";

/** A trace run: how long it took, what it found, and the rows for the CSV. */
interface Drill {
  batchId: string;
  ms: number;
  steps: number;
  assets: number;
  lots: number;
  rows: (string | number)[][];
}

const findLot = (batches: Record<string, Batch>, id?: string): Batch | undefined => (id ? batches[id] ?? Object.values(batches).find((b) => b.code === id) : undefined);

/** Where a lot is now, in the route's words: the step it is in, or the next one. */
const nowStep = (b: Batch): string => {
  const chain = buildChain(b);
  return chain[currentIndex(b, chain)]?.label ?? "";
};

/** The lot list's second column, kept short: the customer's first two words, else the asset the lot is at now. */
const listNote = (b: Batch): string => {
  if (b.order) return b.order.customer.split(" · ")[0].split(" ").slice(0, 2).join(" ");
  const chain = buildChain(b);
  return chain[currentIndex(b, chain)]?.stops[0] ?? nowStep(b);
};

/** The lot opened by default: the lead lot of the demo (LET-1124, on a 14:00 order), else the first lot with an order. */
const defaultLot = (batches: Record<string, Batch>): Batch | undefined => {
  const all = Object.values(batches).sort((a, b) => a.code.localeCompare(b.code));
  return batches["LET-1124"] ?? all.find((b) => b.order) ?? all[0];
};

export default function Safety({ param, onClose }: PageProps) {
  const sim = useTwin((s) => s.sim);
  const batches = sim.batches;
  const holds = useHolds((s) => s.holds);
  // Overdue checks are the first thing shown, unless the page was opened on a lot.
  const [tab, setTab] = useState<Tab>(() => (!param && buildChecks(sim, clockNow()).some((c) => c.state === "overdue") ? "checks" : "trace"));
  const [picked, setPicked] = useState<string | undefined>(param);
  useEffect(() => {
    if (param) setPicked(param);
  }, [param]);

  const lot = findLot(batches, picked) ?? defaultLot(batches);
  const checks = buildChecks(sim, clockNow());
  const attention = checks.filter((c) => c.state !== "ok").length;

  return (
    <Page
      icon={<ShieldCheck className="size-5" />}
      title="Food safety"
      meta="Trace and checks · supports audit prep"
      onClose={onClose}
      flush
      right={<Tabs value={tab} onChange={setTab} label="Food safety view" options={[{ id: "trace", label: "Trace" }, { id: "checks", label: "Checks", count: attention }]} />}
    >
      {tab === "trace" ? (
        lot ? (
          <TraceView batches={batches} lot={lot} assets={sim.assets} holds={holds} onPick={setPicked} />
        ) : (
          <div className="px-6 py-16 text-center text-[13px] text-muted">No lots on the floor.</div>
        )
      ) : (
        <ChecksView checks={checks} />
      )}
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Trace                                                               */
/* ------------------------------------------------------------------ */

function TraceView({
  batches,
  lot,
  assets,
  holds,
  onPick,
}: {
  batches: Record<string, Batch>;
  lot: Batch;
  assets: Record<string, Asset>;
  holds: Record<string, Hold>;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [drill, setDrill] = useState<Drill | null>(null);
  const [holdOpen, setHoldOpen] = useState(false);
  const [reason, setReason] = useState("");

  const now = clockNow();
  const hold = holds[lot.id];
  const chain = buildChain(lot);
  const idx = currentIndex(lot, chain);
  const shared = sharedWith(lot, batches);
  const drillHere = drill?.batchId === lot.id ? drill : null;

  const needle = q.trim().toLowerCase();
  const list = Object.values(batches)
    .filter((b) => !needle || [b.code, b.cropName, b.variety, b.order?.customer ?? ""].some((s) => s.toLowerCase().includes(needle)))
    .sort((a, b) => a.code.localeCompare(b.code));
  const groups = STAGES.map((st) => ({ st, lots: list.filter((b) => b.stage === st.key) })).filter((g) => g.lots.length);

  const runDrill = () => {
    const t0 = performance.now();
    const steps = buildChain(lot);
    const others = sharedWith(lot, batches);
    const ms = performance.now() - t0;
    const rows = traceRows(lot, steps, others, now, ms, hold);
    setDrill({ batchId: lot.id, ms, steps: steps.length, assets: stopsOf(lot).length, lots: others.length, rows });
    ops().log(`Trace drill on ${lot.code}: ${steps.length} steps, ${others.length} other lots share an asset`, lot.id);
  };

  const placeHold = () => {
    if (!reason) return;
    const qa = chain.find((s) => s.stage === "QUALITY")?.stops[0] ?? chain.find((s) => s.stage === lot.stage)?.stops[0];
    const taskId = ops().addTask({
      title: `Hold check on ${lot.code}: ${reason.toLowerCase()}`,
      kind: "quality",
      target: qa,
      batchId: lot.id,
      dueAt: now,
      estMin: 15,
      priority: true,
      source: "person",
    });
    useHolds.getState().hold({ batchId: lot.id, code: lot.code, since: now, reason, taskId });
    setHoldOpen(false);
    setReason("");
  };

  const release = () => {
    if (!hold) return;
    ops().setTaskStatus(hold.taskId, "done");
    useHolds.getState().release(lot.id);
  };

  const truck = lot.order ? assets[lot.order.truckId] : undefined;
  const timeLabel = drillHere ? (drillHere.ms < 1 ? `${drillHere.ms.toFixed(2)} ms` : `${drillHere.ms.toFixed(1)} ms`) : "";

  return (
    <Split
      sideWidth={340}
      side={
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="p-3">
            <SearchField value={q} onChange={setQ} placeholder="Find a lot or customer" label="Find a lot or customer" />
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {groups.map((g) => (
              <div key={g.st.key}>
                <GroupHead label={g.st.short} figure={`${g.lots.length} ${g.lots.length === 1 ? "lot" : "lots"}`} />
                {g.lots.map((b) => (
                  <ListRow
                    key={b.id}
                    title={`${b.code} · ${b.cropName}`}
                    value={<span className="block max-w-[96px] truncate font-sans text-[12.5px] text-muted">{listNote(b)}</span>}
                    selected={b.id === lot.id}
                    onClick={() => {
                      setDrill(null);
                      setHoldOpen(false);
                      onPick(b.id);
                    }}
                    tone={holds[b.id] ? "warn" : "neutral"}
                    note={holds[b.id] ? `On hold: ${holds[b.id].reason.toLowerCase()}` : undefined}
                  />
                ))}
              </div>
            ))}
            {!groups.length ? <p className="px-3 py-6 text-[13px] text-muted">No lot matches.</p> : null}
          </div>
        </div>
      }
    >
      <article className="flex flex-col gap-6 px-6 py-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-[15px]">
              <Entity id={lot.id} label={lot.code} />
            </span>
            <span className="text-[13px] text-muted">
              {lot.cropName}, {lot.variety}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Btn icon={<Timer />} onClick={runDrill}>
              Trace drill
            </Btn>
            {hold ? (
              <Btn icon={<Unlock />} onClick={release}>
                Release hold
              </Btn>
            ) : (
              <Btn icon={<Lock />} aria-expanded={holdOpen} onClick={() => setHoldOpen((v) => !v)}>
                Hold this lot
              </Btn>
            )}
          </div>
        </header>

        {hold ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-warn-soft px-4 py-3 text-[13px] text-warn-ink">
            <span>
              On hold since {fmtWhen(hold.since, now)}. {hold.reason}. The quality task is open.
            </span>
          </div>
        ) : null}

        {holdOpen && !hold ? (
          <div className="flex flex-wrap items-end gap-3 rounded-[12px] bg-panel-2 px-4 py-3 ring-1 ring-line ring-inset">
            <Field label="Reason for the hold">
              <Select label="Reason for the hold" value={reason} onChange={setReason} options={[{ value: "", label: "Choose a reason" }, ...HOLD_REASONS.map((r) => ({ value: r, label: r }))]} />
            </Field>
            <Btn kind="primary" icon={<Lock />} disabled={!reason} onClick={placeHold}>
              Place hold
            </Btn>
            <Btn kind="ghost" onClick={() => setHoldOpen(false)}>
              Cancel
            </Btn>
          </div>
        ) : null}

        {drillHere ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-panel px-4 py-3 ring-1 ring-line ring-inset">
            <p className="text-[13px] text-ink-2">
              Traced {lot.code} in <span className="font-mono tabular-nums text-ink">{timeLabel}</span>. {drillHere.steps} steps, {drillHere.assets} assets, {drillHere.lots} other{" "}
              {drillHere.lots === 1 ? "lot shares" : "lots share"} an asset.
            </p>
            <Btn icon={<Download />} onClick={() => downloadCsv(`trace-${lot.code}-${new Date(now).toISOString().slice(0, 10)}`, drillHere.rows)}>
              Download trace (CSV)
            </Btn>
          </div>
        ) : null}

        <Facts
          items={[
            ["Order", lot.order ? `${lot.order.id} · ${lot.order.cases.toLocaleString("en-US")} cases` : "No order"],
            ["Customer", lot.order ? lot.order.customer : "None"],
            ["Truck", lot.order && truck ? (
              <span>
                <Entity id={lot.order.truckId} /> leaves {String(truck.detail?.departs ?? "")}
              </span>
            ) : "None"],
          ]}
        />

        <section>
          <SectionTitle>Route</SectionTitle>
          <ol className="divide-y divide-line overflow-hidden rounded-[12px] ring-1 ring-line ring-inset">
            {chain.map((s, i) => (
              <RouteRow key={s.key} step={s} role={roleOf(i, idx, s)} current={i === idx} now={now} lot={lot} />
            ))}
          </ol>
          <p className="mt-2.5 text-[12px] leading-[1.5] text-muted">
            Wash water isn't logged per lot yet, so WASH-01 is not used to match lots.
          </p>
        </section>

        <section>
          <SectionTitle>What else it touched</SectionTitle>
          {shared.length ? (
            <ul className="divide-y divide-line overflow-hidden rounded-[12px] ring-1 ring-line ring-inset">
              {shared.map((x) => (
                <li key={x.batch.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5">
                  <span className="flex min-w-[200px] items-baseline gap-2 text-[13px]">
                    <Entity id={x.batch.id} label={x.batch.code} />
                    <span className="text-muted">{x.batch.cropName}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
                    {x.assets.map((a, j) => (
                      <span key={a} className="flex items-center gap-1.5">
                        {j > 0 ? <span className="text-faint">·</span> : null}
                        <Entity id={a} />
                      </span>
                    ))}
                  </span>
                  <span className="shrink-0 font-mono text-[13px] tabular-nums text-ink">{x.assets.length} shared</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted">No other lot shares an asset with this one.</p>
          )}
        </section>
      </article>
    </Split>
  );
}

/** Where a step sits against the lot now: one back, now, one forward; the rest are done or planned. */
function roleOf(i: number, idx: number, s: ChainStep): "Back" | "Now" | "Forward" | "Done" | "Planned" {
  if (idx < 0) return s.status === "DONE" ? "Done" : "Planned";
  if (i === idx - 1) return "Back";
  if (i === idx) return "Now";
  if (i === idx + 1) return "Forward";
  return s.status === "DONE" ? "Done" : "Planned";
}

function RouteRow({ step, role, current, now, lot }: { step: ChainStep; role: string; current: boolean; now: number; lot: Batch; }) {
  const focus = role === "Back" || role === "Now" || role === "Forward";
  const windowText = step.stage == null ? `Due ${fmtWhen(step.start, now)}` : windowLabel(step.start, step.end, now);
  return (
    <li className={cn("grid grid-cols-[76px_minmax(0,1fr)_auto] items-start gap-4 px-4 py-3", current && "bg-select-soft")}>
      <span className={cn("pt-0.5 text-[11.5px] font-medium", focus ? "text-ink-2" : "text-faint")}>{role}</span>
      <div className="min-w-0">
        <div className={cn("text-[13px]", focus ? "text-ink" : "text-muted")}>{step.label}</div>
        {step.stops.length ? (
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
            {step.stops.map((a, j) => (
              <span key={a} className="flex items-center gap-1.5">
                {j > 0 ? <span className="text-faint">·</span> : null}
                <Entity id={a} />
              </span>
            ))}
          </div>
        ) : null}
        {step.stage == null && lot.order ? (
          <div className="mt-0.5 text-[12px] text-muted">
            {lot.order.cases.toLocaleString("en-US")} cases · {lot.order.id}
          </div>
        ) : null}
      </div>
      <span className="pt-0.5 text-right font-mono text-[12.5px] whitespace-nowrap tabular-nums text-muted">{windowText}</span>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

const STATE: Record<CheckState, { tone: Tone; text: string }> = {
  overdue: { tone: "crit", text: "Overdue" },
  due: { tone: "warn", text: "Due" },
  ok: { tone: "neutral", text: "OK" },
};

function ChecksView({ checks }: { checks: Check[] }) {
  const sorted = [...checks].sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state]);
  const overdue = checks.filter((c) => c.state === "overdue").length;
  const due = checks.filter((c) => c.state === "due").length;
  return (
    <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
      <SectionTitle right={<span className="font-mono text-[12.5px] whitespace-nowrap tabular-nums text-muted">{overdue} overdue · {due} due</span>}>Checks</SectionTitle>
      <ul className="divide-y divide-line overflow-hidden rounded-[12px] ring-1 ring-line ring-inset">
        {sorted.map((c) => (
          <CheckLine key={c.id} check={c} />
        ))}
      </ul>
      <p className="mt-4 text-[12px] leading-[1.5] text-muted">
        Temperature limits are the plant's own settings. The PAA band ({PAA_BAND[0]} to {PAA_BAND[1]} ppm) and the {CALIBRATION_DAYS}-day checkweigher calibration are assumed until confirmed.
      </p>
    </div>
  );
}

function CheckLine({ check: c }: { check: Check }) {
  const kind = c.task?.kind;
  const target = c.task?.target;
  const taskOpen = useOps((s) => s.tasks.some((t) => t.target === target && t.kind === kind && t.status !== "done"));
  const st = STATE[c.state];

  const action =
    c.state === "ok" ? (
      <Btn onClick={() => openEntity(c.asset)}>In twin</Btn>
    ) : c.sop ? (
      <Btn onClick={() => useStudio.getState().open("sops", c.sop)}>Open procedure</Btn>
    ) : taskOpen ? (
      <Btn onClick={() => useStudio.getState().open("tasks")}>Task open</Btn>
    ) : c.task ? (
      <Btn onClick={() => ops().addTask(c.task!)}>Create task</Btn>
    ) : (
      <Btn onClick={() => openEntity(c.asset)}>In twin</Btn>
    );

  return (
    <li className="grid grid-cols-[84px_minmax(0,1fr)_152px_168px] items-center gap-3 px-4 py-2.5">
      <span>
        <Chip tone={st.tone}>{st.text}</Chip>
      </span>
      <div className="min-w-0">
        <div className="truncate text-[13px] text-ink">{c.title}</div>
        {c.note ? <div className="mt-0.5 truncate text-[11.5px] text-crit-ink">{c.note}</div> : null}
      </div>
      <span className={cn("text-right font-mono text-[13px] whitespace-nowrap tabular-nums", c.state === "overdue" ? "text-crit" : "text-ink")}>{c.value}</span>
      <div className="flex justify-end">{action}</div>
    </li>
  );
}
