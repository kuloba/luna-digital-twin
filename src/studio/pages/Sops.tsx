import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ListChecks, ListPlus, MapPin, Play, RotateCcw, TriangleAlert } from "lucide-react";
import { clockNow } from "@/lib/clock";
import { cn, formatClock } from "@/lib/format";
import { PEOPLE } from "@/sim/comments";
import { Bar, Btn, Card, EmptyState, Entity, Facts, GroupHead, ListRow, ObjectTitle, openEntity, Page, PersonLink, rowCls, SearchField, Select, Split, SectionTitle } from "@/studio/kit";
import { usePageState } from "@/studio/page-state";
import { SOP_AREAS, SOP_BY_ID, SOPS } from "@/studio/data/sops";
import { openTaskLike, ops, useOps, type Sop, type SopRun } from "@/studio/ops";
import type { PageProps } from "@/studio/registry";
import { useStudio } from "@/studio/state";

/** Procedures: the standard steps for the floor, with runs that tick off and finish. */

const DAY = 86_400_000;
const HOUR = 3_600_000;

const personName = (key: string) => PEOPLE[key]?.name ?? key;
const Who = ({ k }: { k: string }) => <PersonLink who={k}>{personName(k)}</PersonLink>;
/** "Mon 14 Dec", with no comma whatever the browser's en-GB adds. */
const dateText = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-GB", opts).replace(",", "");

/** "Today 10:10", "Yesterday 16:00", or "Mon 14 Dec 09:30" on the demo clock. */
function when(t: number): string {
  const now = new Date(clockNow());
  const d = new Date(t);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const day =
    d.toDateString() === now.toDateString()
      ? "Today"
      : d.toDateString() === yesterday.toDateString()
        ? "Yesterday"
        : dateText(d, { weekday: "short", day: "numeric", month: "short" });
  return `${day} ${formatClock(t)}`;
}

const reviewedOn = (daysAgo: number) => dateText(new Date(clockNow() - daysAgo * DAY), { day: "numeric", month: "short", year: "numeric" });

/** The param is a procedure id, or `id@placeId` to open it with that place picked. */
function parseParam(param?: string): { sop?: string; place?: string } {
  if (!param) return {};
  const [id, place] = param.split("@");
  return SOP_BY_ID[id] ? { sop: id, place: place || undefined } : {};
}

/** Every word typed must appear somewhere in the title, area, purpose or places. */
function matches(sop: Sop, q: string) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [sop.title, sop.area ?? "", sop.purpose ?? "", ...(sop.places ?? [])].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export default function Sops({ param }: PageProps) {
  const runs = useOps((s) => s.sopRuns);
  const tasks = useOps((s) => s.tasks);
  const [sopId, setSopId] = usePageState("sops.sel", SOPS[0].id);
  const [q, setQ] = usePageState("sops.q", "");
  /** The run whose checklist is open on the right. */
  const [runId, setRunId] = usePageState("sops.run", "");
  /** The place picked before a run starts. */
  const [place, setPlace] = usePageState("sops.place", "");
  /** The task just added here, so that it can be opened or taken back. */
  const [added, setAdded] = useState("");
  const runRef = useRef<HTMLElement>(null);
  const stepsRef = useRef<HTMLElement>(null);
  /** The address this page wrote itself, so that a pick is not mistaken for a link in. */
  const picked = useRef<string>(undefined);
  const address = (next: string) => {
    picked.current = next;
    useStudio.getState().swap(next);
  };

  // Opened on a procedure (from a task or another page), maybe with a place: show that one.
  useEffect(() => {
    if (param === picked.current) return;
    const p = parseParam(param);
    if (!p.sop) return;
    // An open run stays open unless the link is about another procedure or place.
    const run = runs.find((r) => r.id === runId);
    if (run && (run.sopId !== p.sop || (p.place && run.target !== p.place))) setRunId("");
    setSopId(p.sop);
    setPlace(p.place ?? "");
    // Only a new param should move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param]);

  const sop = SOP_BY_ID[sopId] ?? SOPS[0];
  const steps = sop.steps;
  // A place from the param that is not on the procedure's list is still offered, first.
  const listed = sop.places ?? [];
  const places = place && !listed.includes(place) ? [place, ...listed] : listed;
  const chosenPlace = place && places.includes(place) ? place : places[0];

  const sopRuns = useMemo(() => runs.filter((r) => r.sopId === sop.id).sort((a, b) => b.startedAt - a.startedAt), [runs, sop.id]);
  const shownRun: SopRun | null = runs.find((r) => r.id === runId && r.sopId === sop.id) ?? null;
  const openRun = sopRuns.find((r) => !r.finishedAt) ?? null;

  const groups = useMemo(
    () => SOP_AREAS.map((area) => ({ area, items: SOPS.filter((s) => s.area === area && matches(s, q)) })).filter((g) => g.items.length > 0),
    [q],
  );

  const choose = (id: string) => {
    if (id === sop.id) return;
    setSopId(id);
    setRunId("");
    setPlace("");
    setAdded("");
    address(id);
  };

  const start = () => {
    const id = ops().startSop(sop.id, chosenPlace);
    if (id) setRunId(id);
  };

  /** One open task per procedure and place: after that the button opens it. */
  const existing = openTaskLike({ sopId: sop.id, target: chosenPlace }, tasks);

  const makeTask = () => {
    const id = ops().addTask({
      title: chosenPlace ? `${sop.title} on ${chosenPlace}` : sop.title,
      kind: sop.taskKind ?? "crop work",
      target: chosenPlace,
      assignee: sop.who,
      estMin: sop.minutes ?? 30,
      dueAt: clockNow() + HOUR,
      sopId: sop.id,
      source: "person",
    });
    setAdded(id);
  };

  const done = shownRun?.done ?? [];
  const allDone = steps.length > 0 && done.length === steps.length;
  const finished = !!shownRun?.finishedAt;
  /** The open run, when its steps can be ticked. */
  const liveRun = shownRun && !finished ? shownRun : null;

  // Starting or resuming a run brings its steps to the top, under the progress panel that stays put.
  useEffect(() => {
    const steps = stepsRef.current;
    const box = steps?.closest<HTMLElement>(".overflow-y-auto");
    if (!steps || !box || !runId || !shownRun) return;
    const cover = runRef.current?.offsetHeight ?? 0;
    const offset = steps.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTo({ top: box.scrollTop + offset - cover - 12, behavior: "smooth" });
    // Only a new run should move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);

  const side = (
    <>
      <div className="p-3 pb-2">
        <SearchField value={q} onChange={setQ} placeholder="Find a procedure" label="Find a procedure" />
      </div>
      <nav aria-label="Procedures" className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {groups.length === 0 ? <EmptyState compact title={`No procedure matches "${q}".`} /> : null}
        {groups.map((g) => (
          <div key={g.area}>
            <GroupHead label={g.area} figure={g.items.length} />
            {g.items.map((s) => (
              <ListRow key={s.id} title={s.title} value={s.minutes ? `${s.minutes} min` : undefined} selected={s.id === sop.id} onClick={() => choose(s.id)} />
            ))}
          </div>
        ))}
      </nav>
    </>
  );

  return (
    <Page icon={<ListChecks className="size-5" />} title="Procedures" meta="Step-by-step, on the floor" flush>
      <Split side={side} sideWidth={340}>
        <article className="flex w-full max-w-[760px] flex-col gap-6 px-6 py-6">
          <header className="flex flex-col gap-2">
            {sop.area ? <span className="text-[12.5px] text-muted">{sop.area}</span> : null}
            <ObjectTitle>{sop.title}</ObjectTitle>
            {sop.purpose ? <p className="max-w-[620px] text-[14px] leading-[1.6] text-ink-2">{sop.purpose}</p> : null}
          </header>

          <Facts
            items={[
              [
                "Who",
                sop.who ? (
                  <>
                    <Who k={sop.who} />, {PEOPLE[sop.who]?.title ?? ""}
                  </>
                ) : (
                  "Not set"
                ),
              ],
              ["Time", sop.minutes ? `About ${sop.minutes} min` : "Not set"],
              [
                "Where",
                places.length ? (
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {places.map((id) => (
                      <Entity key={id} id={id} />
                    ))}
                  </span>
                ) : (
                  "Not set"
                ),
              ],
              ["Needs", sop.needs?.length ? sop.needs.join(", ") : "Nothing special"],
              [
                "Reviewed",
                sop.reviewed ? (
                  <>
                    {reviewedOn(sop.reviewed.daysAgo)} by <Who k={sop.reviewed.by} />
                  </>
                ) : (
                  "Not yet"
                ),
              ],
            ]}
          />

          {sop.safety ? (
            <Card className="flex shrink-0 gap-2.5 bg-warn-soft px-3.5 py-3 text-[13px] leading-[1.55] text-warn-ink">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{sop.safety}</span>
            </Card>
          ) : null}

          {openRun && openRun.id !== shownRun?.id ? (
            <Card className="flex shrink-0 items-center justify-between gap-3 bg-panel-2 px-3.5 py-2.5">
              <span className="min-w-0 truncate text-[13px] text-ink-2">
                Unfinished run{openRun.target ? ` on ${openRun.target}` : ""}, started {when(openRun.startedAt)} by <Who k={openRun.by} />
              </span>
              <Btn kind="quiet" icon={<RotateCcw />} onClick={() => setRunId(openRun.id)}>
                Resume
              </Btn>
            </Card>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            {!shownRun ? (
              <>
                {places.length > 1 ? (
                  <Select
                    label="Place for this run"
                    value={chosenPlace ?? ""}
                    onChange={(v) => {
                      setPlace(v);
                      setAdded("");
                      address(`${sop.id}@${v}`);
                    }}
                    options={places.map((id) => ({ value: id, label: id }))}
                  />
                ) : null}
                <Btn kind="primary" icon={<Play />} onClick={start} disabled={steps.length === 0}>
                  Start
                </Btn>
              </>
            ) : null}
            <Btn icon={<MapPin />} onClick={() => chosenPlace && openEntity(chosenPlace)} disabled={!chosenPlace}>
              Show where
            </Btn>
            {existing ? (
              <Btn icon={<ListChecks />} onClick={() => useStudio.getState().open("tasks", existing.id)}>
                Open task
              </Btn>
            ) : (
              <Btn icon={<ListPlus />} onClick={makeTask}>
                Create task
              </Btn>
            )}
            {existing && existing.id === added ? (
              <span role="status" className="flex items-center gap-1 text-[12.5px] text-muted">
                Added to tasks, due in an hour.
                <Btn
                  kind="ghost"
                  className="h-8 px-2"
                  onClick={() => {
                    ops().removeTask(added);
                    setAdded("");
                  }}
                >
                  Undo
                </Btn>
              </span>
            ) : null}
          </div>

          {shownRun ? (
            <section ref={runRef} aria-label="Run" className="sticky top-0 z-10">
              <Card className="flex flex-col gap-3 p-4 shadow-[0_6px_16px_rgb(15_18_16/0.08)]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
                <span className="text-muted">Run at</span>
                {shownRun.target ? <Entity id={shownRun.target} /> : <span className="text-muted">No place</span>}
                <span className="text-muted">
                  started {when(shownRun.startedAt)} by <Who k={shownRun.by} />
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Bar value={steps.length ? done.length / steps.length : 0} className="w-auto flex-1" />
                <span className="font-mono text-[13px] whitespace-nowrap tabular-nums text-ink">
                  {done.length} of {steps.length}
                </span>
                {finished ? (
                  <>
                    <span className="text-[12.5px] text-muted">Finished {when(shownRun.finishedAt ?? shownRun.startedAt)}</span>
                    <Btn kind="quiet" onClick={() => setRunId("")}>
                      Start again
                    </Btn>
                  </>
                ) : (
                  <Btn kind="primary" icon={<Check />} disabled={!allDone} onClick={() => ops().finishSop(shownRun.id)}>
                    Finish run
                  </Btn>
                )}
              </div>
              {!finished && !allDone ? <p className="text-[12px] text-muted">Tick every step to finish the run.</p> : null}
              </Card>
            </section>
          ) : null}

          <section ref={stepsRef} aria-label="Steps" className="flex w-full flex-col">
            <SectionTitle>Steps</SectionTitle>
            <ol className="flex flex-col">
              {steps.map((text, i) => {
                const ticked = done.includes(i);
                const inner = (
                  <>
                    <span
                      className={cn(
                        "flex size-6 shrink-0 items-center justify-center rounded-[min(var(--radius-control),7px)] ring-1 ring-inset",
                        ticked ? "bg-solid text-on-solid ring-transparent" : "bg-panel ring-line-2",
                      )}
                    >
                      {ticked ? <Check className="size-3.5" /> : <span className="font-mono text-[11px] tabular-nums text-faint">{i + 1}</span>}
                    </span>
                    <span className={cn("min-w-0 flex-1 pt-0.5 text-[14px] leading-[1.55]", ticked ? "text-muted line-through" : "text-ink")}>{text}</span>
                  </>
                );
                const stepCls = cn(rowCls({ clickable: !!liveRun }), "flex w-full items-start gap-3 px-3 py-2.5 text-left");
                return (
                  <li key={i} className="w-full">
                    {liveRun ? (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={ticked}
                        onClick={() => ops().toggleSopStep(liveRun.id, i)}
                        className={stepCls}
                      >
                        {inner}
                      </button>
                    ) : (
                      <div className={stepCls}>{inner}</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>

          <section aria-label="Recent runs" className="flex flex-col">
            <SectionTitle>Recent runs</SectionTitle>
            {sopRuns.length ? (
              <ul className="flex flex-col divide-y divide-line">
                {sopRuns.map((r) => {
                  const isDone = !!r.finishedAt;
                  return (
                    <li key={r.id} className="flex items-center gap-3 py-2">
                      <span className="w-[120px] shrink-0 truncate">{r.target ? <Entity id={r.target} /> : <span className="text-[13px] text-muted">No place</span>}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                        <Who k={r.by} />, {when(r.startedAt)}
                      </span>
                      <span className={cn("shrink-0 font-mono text-[12.5px] whitespace-nowrap tabular-nums", isDone ? "text-muted" : "text-ink")}>
                        {isDone ? "Finished" : `${r.done.length} of ${steps.length}`}
                      </span>
                      <Btn kind="ghost" className="h-8 px-2.5" onClick={() => setRunId(r.id)}>
                        {isDone ? "View" : "Open"}
                      </Btn>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState compact title="No runs yet. Start one above." />
            )}
          </section>
        </article>
      </Split>
    </Page>
  );
}
