import { Bug, Check, ClipboardList, MapPin, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo } from "@/lib/format";
import { PEOPLE } from "@/sim/comments";
import { useTwin } from "@/sim/store";
import type { CompartmentCv } from "@/sim/types";
import { openTaskLike, useOps, tasksFor, type PersonKey, type Scouting, type TreatmentResult } from "@/studio/ops";
import { usePageState } from "@/studio/page-state";
import { Btn, Card, EmptyState, Entity, GroupHead, Input, LinkBtn, ListRow, ObjectTitle, Page, PersonLink, Select, SectionTitle, Split, StatStrip, Tabs, rowCls, type Tone } from "@/studio/kit";
import {
  COMPARTMENTS,
  FLAG_LEVEL,
  KIND_LABEL,
  PESTS,
  PRODUCTS,
  RECHECK_OPTIONS,
  SCOUT_UNIT,
  buildFindings,
  countsFor,
  dayAt,
  findingNote,
  firstAction,
  isClear,
  isRecheckDue,
  pct,
  plantRanges,
  plantsLabel,
  treatmentsFor,
  whenLabel,
  type Finding,
} from "@/studio/data/ipm";
import { goTo, useStudio } from "@/studio/state";
import type { PageProps } from "@/studio/registry";

/** Pests and scouting: what the cameras flag now, where, and what is being done about it. */
export default function Ipm({ param }: PageProps) {
  const sim = useTwin((s) => s.live);
  const treatments = useOps((s) => s.treatments);
  const scouting = useOps((s) => s.scouting);
  const now = clockNow();

  const findings = buildFindings(sim.cv, scouting);
  const groups = PESTS.map((pest) => ({
    pest,
    rows: findings
      .filter((f) => f.pest === pest)
      .sort((a, b) => b.pressure - a.pressure || b.plants - a.plants || a.rowId.localeCompare(b.rowId)),
  }))
    .filter((g) => g.rows.length)
    .sort((a, b) => b.rows[0].pressure - a.rows[0].pressure);
  const flat = groups.flatMap((g) => g.rows);
  const action = firstAction(flat, treatments, scouting, now);

  // The address names what is open: a finding, or the row, pest or compartment a link asked for.
  const hit = flat.find((f) => f.key === param) ?? flat.find((f) => f.rowId === param) ?? flat.find((f) => f.pest === param) ?? flat.find((f) => f.comp === param);
  const pick = (key: string) => useStudio.getState().swap(key);

  if (!flat.length) {
    return (
      <Page icon={<Bug className="size-5" />} title="Pests and scouting" meta="What cameras and scouts found">
        <EmptyState title="No pests flagged" body="The cameras have not flagged a plant on the last pass, and no scout has counted one." />
      </Page>
    );
  }

  // With nothing picked, the row to act on first is open.
  const current = hit ?? action?.f ?? flat[0];
  const flaggedRows = flat.filter((f) => f.plants > 0).length;
  const untreated = flat.filter((f) => !isClear(f, scouting) && treatmentsFor(f, treatments).length === 0).length;
  const dueNow = treatments.filter((t) => isRecheckDue(t, now));
  const pest = action?.f.pest.toLowerCase();

  const counts = [
    `${flaggedRows} ${flaggedRows === 1 ? "row" : "rows"} flagged by the cameras.`,
    untreated ? `${untreated} not treated yet.` : "",
    dueNow.length ? `${dueNow.length} ${dueNow.length === 1 ? "recheck is" : "rechecks are"} due now.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Page icon={<Bug className="size-5" />} title="Pests and scouting" meta="What cameras and scouts found">
      <Split
        sideWidth={340}
        side={
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {groups.map((g) => {
              const total = Math.round(g.rows.reduce((n, f) => n + f.plants, 0));
              return (
                <div key={g.pest}>
                  <GroupHead label={g.pest} figure={total ? plantsLabel(total) : "Hand count only"} />
                  {g.rows.map((f) => {
                    const note = findingNote(f, treatments, now, scouting);
                    const tone: Tone = note?.tone ?? "neutral";
                    return (
                      <ListRow
                        key={f.key}
                        title={f.rowId}
                        value={f.plants ? Math.round(f.plants) : (countsFor(f, scouting)[0]?.count ?? 0)}
                        meter={f.plants ? f.pressure : undefined}
                        tone={tone}
                        note={note?.text}
                        selected={f.key === current.key}
                        onClick={() => pick(f.key)}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        }
      >
        <div className="flex flex-col gap-5 px-6 py-6">
          <div className="flex flex-col gap-1">
            {action ? (
              <p className="text-[15px] font-medium text-ink">
                {action.kind === "treat" ? "Treat" : "Recheck"} {pest} on{" "}
                <Entity id={action.f.rowId} />{" "}
                today.
              </p>
            ) : (
              <p className="text-[15px] font-medium text-ink">Nothing needs doing today.</p>
            )}
            <p className="text-[13px] text-muted">{counts}</p>
          </div>
          <FloorMap
            cv={sim.cv}
            selected={current.rowId}
            onPick={(rowId) => {
              const hit = flat.find((f) => f.rowId === rowId && f.pest === current.pest) ?? flat.find((f) => f.rowId === rowId);
              if (hit) pick(hit.key);
            }}
          />
          <Detail key={current.key} f={current} now={now} />
        </div>
      </Split>
    </Page>
  );
}

/* ------------------------------------------------------------------ */
/* Floor map                                                           */
/* ------------------------------------------------------------------ */

function FloorMap({ cv, selected, onPick }: { cv: Record<string, CompartmentCv>; selected: string; onPick: (rowId: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  return (
    <Card role="region" className="shrink-0 p-4" aria-label="Floor map of the glasshouse">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4" onMouseLeave={() => setHover(null)}>
        {COMPARTMENTS.map((c) => {
          const comp = cv[c];
          if (!comp) return null;
          const flaggedRows = comp.rows.filter((row) => row.plantIds.some((id) => comp.plants[id]?.seen.pest && comp.plants[id].seen.pestLevel > FLAG_LEVEL)).length;
          return (
            <div key={c}>
              <div className="mb-2 flex items-baseline gap-2">
                <button type="button" onClick={() => goTo({ asset: c })} className="rounded-[4px] text-[13px] font-medium text-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line">
                  {c}
                </button>
                <span className="text-[11.5px] text-muted">{comp.crop === "TOMATO" ? "Tomato" : "Cucumber"}</span>
                <span className="text-[11.5px] tabular text-muted">{flaggedRows ? `${flaggedRows} ${flaggedRows === 1 ? "row" : "rows"} flagged` : "none flagged"}</span>
              </div>
              <div className="flex gap-1">
                {comp.rows.map((row) => {
                  const plants = row.plantIds.map((id) => comp.plants[id]).filter(Boolean);
                  const n = plants.filter((p) => p.seen.pest && p.seen.pestLevel > FLAG_LEVEL).length;
                  const on = row.id === selected;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      aria-pressed={on}
                      aria-label={`${row.id}, ${n ? `${n} modelled plants flagged` : "nothing flagged"}`}
                      onClick={() => onPick(row.id)}
                      className={cn("flex min-h-8 flex-col items-center gap-1.5 px-0.5 pt-1 pb-1", rowCls({ selected: on }))}
                    >
                      <span className="flex flex-col gap-[3px]">
                        {plants.map((p) => {
                          const lvl = p.seen.pestLevel;
                          const flagged = !!p.seen.pest && lvl > FLAG_LEVEL;
                          return (
                            <span
                              key={p.id}
                              onMouseEnter={() => setHover(flagged ? `${p.id}, ${p.seen.pest}, ${pct(lvl)} pressure` : `${p.id}, no pest flagged`)}
                              className={cn("block size-[12px] rounded-[3px]", flagged ? (lvl >= 0.5 ? "bg-crit" : "bg-warn") : "bg-panel-3")}
                              style={flagged ? { opacity: 0.35 + 0.65 * lvl } : undefined}
                            />
                          );
                        })}
                      </span>
                      <span className={cn("font-mono text-[11px] tabular-nums", on ? "text-ink" : "text-muted")}>{row.id.slice(-2)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-3 h-5 truncate text-[12px] tabular text-muted" aria-live="polite">
        {hover ?? "Hover a plant for its pest and pressure. Click a row to open its finding."}
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Detail for the selected finding                                     */
/* ------------------------------------------------------------------ */

const RESULTS: { id: TreatmentResult; label: string }[] = [
  { id: "better", label: "Better" },
  { id: "same", label: "Same" },
  { id: "worse", label: "Worse" },
];

type Act = "count" | "treatment" | "task";

function Detail({ f, now }: { f: Finding; now: number }) {
  const treatments = useOps((s) => s.treatments);
  const scouting = useOps((s) => s.scouting);
  const tasks = useOps((s) => s.tasks);
  const setResult = useOps((s) => s.setTreatmentResult);
  const [act, setAct] = usePageState<Act>("ipm.act", "count");
  // A treatment whose result is being corrected.
  const [editing, setEditing] = useState<string | null>(null);

  const counts = countsFor(f, scouting);
  const last = counts[0];
  const trts = treatmentsFor(f, treatments);
  const openTasks = tasksFor(f.rowId, tasks).filter((t) => t.kind === "scouting" && t.status !== "done");
  const unit = SCOUT_UNIT[f.pest];
  const camera = Math.round(f.plants);

  return (
    <Card role="article" className="flex shrink-0 flex-col gap-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <ObjectTitle>
          {f.pest} on {f.rowId}
        </ObjectTitle>
        <Btn kind="quiet" icon={<MapPin />} onClick={() => goTo({ asset: f.rowId })}>
          Show in the twin
        </Btn>
      </header>

      <div className="flex flex-col gap-2">
        <StatStrip
          items={[
            { label: "Camera count", value: camera, unit: camera === 1 ? "plant" : "plants", tone: f.plants ? (f.pressure >= 0.5 ? "crit" : "warn") : "neutral", hint: f.flags.length ? "Flagged on the last pass" : "Not flagged" },
            { label: "Worst pressure", value: f.plants ? pct(f.pressure) : "None" },
            { label: "Last hand count", value: last ? last.count : "None", unit: last ? unit : undefined, hint: last ? `${whenLabel(last.at, now)}, ${PEOPLE[last.by]?.name ?? last.by}` : "Nobody has counted yet" },
            { label: "Last camera pass", value: f.scannedAt ? formatAgo(f.scannedAt, now) : "No pass yet" },
          ]}
        />
        {f.flags.length ? (
          <p className="text-[13px] text-muted">
            Affected plants: <span className="font-mono text-ink">{plantRanges(f.flags.map((x) => x.idx))}</span>
          </p>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <SectionTitle>Hand counts, {unit}</SectionTitle>
        {counts.length ? (
          <ul className="divide-y divide-line">
            {counts.slice(0, 4).map((s) => (
              <CountRow key={s.id} s={s} now={now} />
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No hand count on this row yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Treatments</SectionTitle>
        {trts.length ? (
          <ul className="divide-y divide-line">
            {trts.map((t) => {
              const due = isRecheckDue(t, now);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] text-ink">{t.product}</div>
                    <div className="text-[11.5px] text-muted">
                      {KIND_LABEL[t.kind]}, started {whenLabel(t.at, now)} by <PersonLink who={t.by}>{PEOPLE[t.by]?.name ?? t.by}</PersonLink>
                    </div>
                  </div>
                  {t.result && editing !== t.id ? (
                    <span className="flex items-center gap-2 text-[13px] text-ink-2">
                      Result: {t.result}
                      <Btn kind="ghost" className="h-8 px-2" onClick={() => setEditing(t.id)} aria-label={`Change the recheck result for ${t.product}`}>
                        Change
                      </Btn>
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <span className={cn("mr-1 text-[12.5px]", due ? "text-warn-ink" : "text-muted")}>{due ? `Recheck due, ${whenLabel(t.recheckAt, now)}` : `Recheck ${whenLabel(t.recheckAt, now)}`}</span>
                      {RESULTS.map((r) => (
                        <Btn key={r.id} className="h-8 px-2.5" onClick={() => (setResult(t.id, r.id), setEditing(null))} aria-label={`Recheck result ${r.label.toLowerCase()} for ${t.product}`}>
                          {r.label}
                        </Btn>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">Nothing started on this pest yet.</p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <SectionTitle>Scouting tasks</SectionTitle>
        {openTasks.length ? (
          <ul className="divide-y divide-line">
            {openTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5">
                <LinkBtn className="min-w-0 flex-1 truncate text-[13px]" onClick={() => useStudio.getState().open("tasks", t.id)}>
                  {t.title}
                </LinkBtn>
                <span className="shrink-0 text-[12px] text-muted">
                  {whenLabel(t.dueAt, now)}, {t.assignee ? <PersonLink who={t.assignee}>{PEOPLE[t.assignee]?.name ?? t.assignee}</PersonLink> : "unassigned"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">No open scouting task on this row.</p>
        )}
      </section>

      {/* One form at a time: count, treatment or task. */}
      <section className="flex flex-col gap-3" aria-label="Act on this finding">
        <Tabs
          label="Act on this finding"
          value={act}
          onChange={setAct}
          options={[
            { id: "count", label: "Log a count" },
            { id: "treatment", label: "Start a treatment" },
            { id: "task", label: "Create a task" },
          ]}
        />
        <Card className="bg-panel-2 p-4">
          {act === "count" ? <CountForm f={f} /> : act === "treatment" ? <TreatmentForm f={f} /> : <TaskForm f={f} />}
        </Card>
      </section>
    </Card>
  );
}

function CountRow({ s, now }: { s: Scouting; now: number }) {
  return (
    <li className="flex items-center gap-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-muted">
          {whenLabel(s.at, now)}, <PersonLink who={s.by}>{PEOPLE[s.by]?.name ?? s.by}</PersonLink>
        </div>
        {s.note ? <div className="truncate text-[13px] text-ink-2">{s.note}</div> : null}
      </div>
      <span className="shrink-0 text-[14px] tabular text-ink">{s.count}</span>
    </li>
  );
}

/** Hand count from a scout: the count, the unit for this pest, and an optional note. */
function CountForm({ f }: { f: Finding }) {
  const [n, setN] = usePageState(`ipm.count.${f.key}`, "");
  const [note, setNote] = usePageState(`ipm.countNote.${f.key}`, "");
  const add = useOps((s) => s.addScouting);
  const value = Number(n);
  const ok = n.trim() !== "" && Number.isFinite(value) && value >= 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    // Stay on this finding: logging can change which row is first in line.
    useStudio.getState().swap(f.key);
    add({ target: f.rowId, pest: f.pest, count: Math.round(value), unit: SCOUT_UNIT[f.pest], note: note.trim() });
    setN("");
    setNote("");
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <Input aria-label={`Count, ${SCOUT_UNIT[f.pest]}`} type="number" min={0} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} placeholder="0" className="w-24 text-right tabular" />
      <span className="text-[13px] text-muted">{SCOUT_UNIT[f.pest]}</span>
      <Input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note, optional" className="w-auto flex-1" />
      <Btn type="submit" disabled={!ok} icon={<Check />}>
        Log count
      </Btn>
    </form>
  );
}

/** Starts a treatment on this row: a product (kind is part of its name) and the recheck day, at 08:00. */
function TreatmentForm({ f }: { f: Finding }) {
  const options = PRODUCTS[f.pest];
  const [pi, setPi] = usePageState(`ipm.product.${f.key}`, "0");
  const [days, setDays] = usePageState(`ipm.recheck.${f.key}`, String(RECHECK_OPTIONS[1].days));
  const add = useOps((s) => s.addTreatment);
  const p = options[Number(pi)] ?? options[0];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        label="Product"
        value={pi}
        onChange={setPi}
        className="min-w-0 max-w-none flex-1"
        options={options.map((o, i) => ({ value: String(i), label: `${KIND_LABEL[o.kind]}, ${o.product}` }))}
      />
      <Select label="Recheck" value={days} onChange={setDays} options={RECHECK_OPTIONS.map((o) => ({ value: String(o.days), label: `Recheck ${o.label.toLowerCase()}` }))} />
      <Btn
        icon={<Plus />}
        onClick={() => {
          useStudio.getState().swap(f.key);
          add({ target: f.rowId, pest: f.pest, kind: p.kind, product: p.product, recheckAt: dayAt(clockNow(), Number(days), 8) });
        }}
      >
        Start treatment
      </Btn>
    </div>
  );
}

/** Creates a scouting task for this row, in the same store the Tasks page reads. */
function TaskForm({ f }: { f: Finding }) {
  const [when, setWhen] = usePageState(`ipm.when.${f.key}`, "0");
  const [who, setWho] = usePageState<PersonKey>(`ipm.who.${f.key}`, "luis");
  const [madeId, setMadeId] = useState<string | null>(null);
  const add = useOps((s) => s.addTask);
  const remove = useOps((s) => s.removeTask);
  const tasks = useOps((s) => s.tasks);
  const title = `Scout ${f.rowId} for ${f.pest.toLowerCase()}`;
  const existing = openTaskLike({ title, target: f.rowId }, tasks);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        label="When"
        value={when}
        onChange={setWhen}
        options={[
          { value: "0", label: "Today 16:00" },
          { value: "1", label: "Tomorrow 08:00" },
        ]}
      />
      <Select
        label="Assign to"
        value={who}
        onChange={(v) => setWho(v as PersonKey)}
        options={[
          { value: "luis", label: PEOPLE.luis.name },
          { value: "maya", label: PEOPLE.maya.name },
        ]}
      />
      {existing ? (
        <>
          <Btn icon={<ClipboardList />} onClick={() => useStudio.getState().open("tasks", existing.id)}>
            Open task
          </Btn>
          {existing.id === madeId ? (
            <Btn kind="ghost" onClick={() => remove(existing.id)}>
              Undo
            </Btn>
          ) : null}
        </>
      ) : (
      <Btn
        icon={<Check />}
        onClick={() => {
          const now = clockNow();
          useStudio.getState().swap(f.key);
          const id = add({
            title,
            kind: "scouting",
            target: f.rowId,
            crew: "crop-care",
            assignee: who,
            dueAt: when === "0" ? dayAt(now, 0, 16) : dayAt(now, 1, 8),
            estMin: 25,
            source: "scout",
            sopId: "sop-scout",
          });
          setMadeId(id);
        }}
      >
        Create task
      </Btn>
      )}
    </div>
  );
}
