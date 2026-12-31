import { Check, ClipboardList, Play, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { ME_BY_ROLE, PEOPLE } from "@/sim/comments";
import { useTwin } from "@/sim/store";
import type { SimState } from "@/sim/types";
import { Bar, BatchLink, Btn, Chip, EmptyState, Facts, Field, GroupHead, Input, LinkBtn, ListRow, ObjectTitle, Page, PersonLink, Select, Split, Tabs, Textarea, openEntity, rowCls } from "@/studio/kit";
import { GROWER_KINDS, KIND_LABEL, KINDS, PERSON_KEYS, SOURCE_LABEL, dayOffset, dayStart, dayTitle, fromLocalInput, minutesLabel, nextHalfHour, personFirst, personName, placeGroups, placeName, placeTarget, toLocalInput, whenLabel, isLate, rank } from "@/studio/data/tasks";
import { SOP_BY_ID } from "@/studio/data/seed-ops";
import { usePageState } from "@/studio/page-state";
import { crewLoad, openTaskLike, useOps, type CrewId, type PersonKey, type Task, type TaskKind } from "@/studio/ops";
import type { PageProps } from "@/studio/registry";
import { goTo, useStudio } from "@/studio/state";

/**
 * Tasks and crews. The day's work from ops: today by crew (late first), or by
 * person, by place, or the next three days. A task opens in a detail pane with
 * its place, batch and procedure, and with Start, Done, Reopen, reassign, move
 * the time and edit the note. The param may be a task id (opens it) or a place
 * id (filters the list to that place).
 */

type View = "crew" | "person" | "place" | "next";
const VIEW_OPTIONS: { id: View; label: string }[] = [
  { id: "crew", label: "Crew" },
  { id: "person", label: "Person" },
  { id: "place", label: "Place" },
  { id: "next", label: "3 days" },
];

const DAY = 24 * 60 * 60_000;
const hours = (min: number) => {
  const h = min / 60;
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
};

/** "Tue 22 Dec", with no comma whatever the browser's en-GB adds. */
const noComma = (s: string) => s.replace(",", "");
const shortDate = (t: number) => noComma(new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }));
/** The picker follows the browser's own date format, so the time is read back here on the 24-hour clock. */
const readBack = (v: string) => {
  const ms = fromLocalInput(v);
  return ms === undefined ? "" : `${shortDate(ms)} ${new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

const byRank = (now: number) => (a: Task, b: Task) => rank(a, now) - rank(b, now) || a.dueAt - b.dueAt;

/** Mine: assigned to the viewer's person, or, when unassigned, a kind that belongs to the viewer's role. */
function isMine(t: Task, role: string): boolean {
  const me = ME_BY_ROLE[role as keyof typeof ME_BY_ROLE] as PersonKey | undefined;
  if (t.assignee) return t.assignee === me;
  return (role === "GROWER") === GROWER_KINDS.includes(t.kind);
}

/** A place named on a row or in the detail. Opens the twin when it has somewhere to go. */
function PlaceLink({ sim, id }: { sim: SimState; id?: string }) {
  if (!id) return <span className="text-muted">None</span>;
  const name = placeName(sim, id);
  const tgt = placeTarget(sim, id);
  if (!tgt) return <span className="text-ink">{name}</span>;
  return (
    <LinkBtn title="Show in the twin" onClick={() => (tgt.kind === "camera" ? goTo({ asset: tgt.id }) : openEntity(id))}>
      {name}
    </LinkBtn>
  );
}

/** A task's place in the facts: a batch opens its own page, anything else is shown in the twin. */
function TaskPlace({ sim, id }: { sim: SimState; id?: string }) {
  return id && placeTarget(sim, id)?.kind === "batch" ? <BatchLink id={id} /> : <PlaceLink sim={sim} id={id} />;
}

function TaskRow({ t, sim, now, selected, onSelect }: { t: Task; sim: SimState; now: number; selected: boolean; onSelect: () => void }) {
  const late = isLate(t, now);
  const done = t.status === "done";
  const who = t.assignee ? personFirst(t.assignee) : "Unassigned";
  return (
    // The wrapper carries the id for the arrow keys.
    <div data-task-row data-id={t.id}>
      <ListRow
        title={done ? <span className="text-muted">{t.title}</span> : t.title}
        sub={`${placeName(sim, t.spot ?? t.target ?? t.batchId)} · ${who}`}
        value={late ? `Late · ${whenLabel(t.dueAt, now)}` : <span className="text-muted">{whenLabel(t.dueAt, now)}</span>}
        tone={late ? "crit" : "neutral"}
        valueMin={false}
        selected={selected}
        onClick={onSelect}
      />
    </div>
  );
}

function TaskDetail({ t, sim, now }: { t: Task; sim: SimState; now: number }) {
  const crews = useOps((s) => s.crews);
  const updateTask = useOps((s) => s.updateTask);
  const setTaskStatus = useOps((s) => s.setTaskStatus);
  const [note, setNote] = useState(t.note ?? "");
  const [when, setWhen] = useState(toLocalInput(t.dueAt));
  const [saved, setSaved] = useState<"time" | "note" | null>(null);
  const late = isLate(t, now);
  const sop = t.sopId ? SOP_BY_ID[t.sopId] : undefined;
  const statusText = late ? "Late" : t.status === "doing" ? "In progress" : t.status === "done" ? "Done" : "To do";
  const batchLink = t.batchId && t.batchId !== t.target ? t.batchId : undefined;
  const facts: [ReactNode, ReactNode][] = [["Place", <TaskPlace key="p" sim={sim} id={t.target ?? t.batchId} />]];
  if (batchLink) facts.push(["Batch", <BatchLink key="b" id={batchLink} />]);
  if (t.assignee) facts.push(["Who", <PersonLink key="w" who={t.assignee}>{personName(t.assignee)}</PersonLink>]);
  /** A recipe approval is done on the draft itself. */
  const recipeRoom = t.title.startsWith("Approve climate recipe") ? t.target : undefined;
  if (sop) {
    facts.push([
      "Procedure",
      <LinkBtn key="s" onClick={() => useStudio.getState().open("sops", t.target ? `${sop.id}@${t.target}` : sop.id)}>
        {sop.title}
      </LinkBtn>,
    ]);
  }
  facts.push(["Estimate", minutesLabel(t.estMin)], ["Source", SOURCE_LABEL[t.source]]);

  // Saved quietly for a moment after each change.
  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(null), 1600);
    return () => clearTimeout(id);
  }, [saved]);

  /** Time saves as soon as a full, different date and time is entered. */
  const changeTime = (v: string) => {
    setWhen(v);
    const ms = fromLocalInput(v);
    if (ms !== undefined && v !== toLocalInput(t.dueAt)) {
      updateTask(t.id, { dueAt: ms });
      setSaved("time");
    }
  };

  /** Note saves when the box loses focus, if it changed. */
  const saveNote = () => {
    const next = note.trim() || undefined;
    if ((t.note ?? undefined) !== next) {
      updateTask(t.id, { note: next });
      setSaved("note");
    }
  };

  const savedHint = (what: "note") => <span role="status" className="block h-4 text-[12px] text-muted">{saved === what ? "Saved" : ""}</span>;

  return (
    <article className="flex flex-col gap-6 px-6 py-6">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[12px] text-muted">
            <span>{KIND_LABEL[t.kind]}</span>
            <span className="text-faint">·</span>
            <span>{noComma(dayTitle(t.dueAt, now))}</span>
          </div>
          <ObjectTitle className="mt-1.5">{t.title}</ObjectTitle>
        </div>
        <Chip tone={late ? "crit" : "neutral"}>{statusText}</Chip>
      </header>

      <div className="flex flex-wrap gap-2">
        {t.status === "todo" ? (
          <Btn kind="primary" icon={<Play />} onClick={() => setTaskStatus(t.id, "doing")}>
            Start
          </Btn>
        ) : null}
        {t.status !== "done" ? (
          <Btn kind={t.status === "doing" ? "primary" : "quiet"} icon={<Check />} onClick={() => setTaskStatus(t.id, "done")}>
            Mark done
          </Btn>
        ) : (
          <Btn kind="quiet" icon={<RotateCcw />} onClick={() => setTaskStatus(t.id, "todo")}>
            Reopen
          </Btn>
        )}
        {recipeRoom ? <Btn onClick={() => useStudio.getState().open("recipes", recipeRoom)}>Review draft</Btn> : null}
      </div>

      <Facts items={facts} />

      <div className="grid grid-cols-2 gap-4">
        <Field label="Assigned to">
          <Select
            label="Assigned to"
            value={t.assignee ?? ""}
            onChange={(v) => updateTask(t.id, { assignee: (v || undefined) as PersonKey | undefined })}
            options={[{ value: "", label: "Unassigned" }, ...PERSON_KEYS.map((k) => ({ value: k, label: PEOPLE[k]?.name ?? k }))]}
            className="w-full max-w-none"
          />
        </Field>
        <Field label="Crew">
          <Select
            label="Crew"
            value={t.crew ?? ""}
            onChange={(v) => updateTask(t.id, { crew: (v || undefined) as CrewId | undefined })}
            options={[{ value: "", label: "No crew" }, ...crews.map((c) => ({ value: c.id, label: c.name }))]}
            className="w-full max-w-none"
          />
        </Field>
      </div>

      <Field label="Time" hint={<span role="status" className="block tabular">{[readBack(when), saved === "time" ? "Saved" : ""].filter(Boolean).join(" · ")}</span>}>
        <Input type="datetime-local" lang="en-GB" aria-label="Time" value={when} onChange={(e) => changeTime(e.target.value)} onBlur={() => setWhen(toLocalInput(t.dueAt))} className="tabular-nums" />
      </Field>

      <Field label="Note" hint={savedHint("note")}>
        <Textarea aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} onBlur={saveNote} rows={3} placeholder="Add a note for the crew" className="resize-y" />
      </Field>
    </article>
  );
}

function NewTaskForm({ sim, now, onCancel, onAdded }: { sim: SimState; now: number; onCancel: () => void; onAdded: (id: string) => void }) {
  const crews = useOps((s) => s.crews);
  const addTask = useOps((s) => s.addTask);
  // The half-written task is kept while you look elsewhere.
  const [draft, setDraft] = usePageState("tasks.new", { title: "", kind: "crop work" as TaskKind, place: "", crew: "", when: "" });
  const { title, kind, place, crew } = draft;
  const [fallbackWhen] = useState(() => toLocalInput(nextHalfHour(now)));
  const when = draft.when || fallbackWhen;
  const edit = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const clear = () => setDraft({ title: "", kind: "crop work", place: "", crew: "", when: "" });
  const groups = useMemo(() => placeGroups(sim), [sim.assets, sim.batches]);
  const whenMs = fromLocalInput(when);
  const ready = title.trim().length > 0 && !!place && whenMs !== undefined;
  const isBatch = !!place && Object.values(sim.batches).some((b) => b.code === place);
  const tasks = useOps((s) => s.tasks);
  const existing = ready ? openTaskLike({ title: title.trim(), target: place }, tasks) : undefined;

  const submit = () => {
    if (!ready || existing || whenMs === undefined) return;
    const id = addTask({
      title,
      kind,
      target: place,
      ...(isBatch ? { batchId: place } : {}),
      ...(crew ? { crew: crew as CrewId } : {}),
      dueAt: whenMs,
      estMin: 30,
      status: "todo",
      source: "person",
    });
    if (!id) return;
    clear();
    onAdded(id);
  };

  return (
    <form
      className="flex flex-col gap-5 px-6 py-6"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ObjectTitle>New task</ObjectTitle>
      <Field label="Title">
        <Input aria-label="Title" value={title} onChange={(e) => edit({ title: e.target.value })} placeholder="What needs doing" autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Kind">
          <Select label="Kind" value={kind} onChange={(v) => edit({ kind: v as TaskKind })} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} className="w-full max-w-none" />
        </Field>
        <Field label="Crew">
          <Select label="Crew" value={crew} onChange={(v) => edit({ crew: v })} options={[{ value: "", label: "No crew" }, ...crews.map((c) => ({ value: c.id, label: c.name }))]} className="w-full max-w-none" />
        </Field>
      </div>
      <Field label="Place" hint={place ? undefined : "Pick the room, row, tower, tank or batch the task is for"}>
        {/* Native, because the places are grouped. */}
        <select aria-label="Place" value={place} onChange={(e) => edit({ place: e.target.value })} className="h-9 w-full min-w-0 rounded-[var(--radius-control)] bg-panel px-3 text-[13px] text-ink ring-1 ring-line-2 ring-inset outline-none focus-visible:ring-select-line">
          <option value="">Choose a place</option>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Field label="Time" hint={<span className="tabular">{readBack(when)}</span>}>
        <Input type="datetime-local" lang="en-GB" aria-label="Time" value={when} onChange={(e) => edit({ when: e.target.value })} className="tabular-nums" />
      </Field>
      <div className="flex items-center justify-end gap-2 pt-2">
        {existing ? <span className="mr-auto text-[12.5px] text-muted">This task is already open.</span> : null}
        <Btn
          kind="ghost"
          onClick={() => {
            clear();
            onCancel();
          }}
        >
          Cancel
        </Btn>
        {existing ? (
          <Btn kind="primary" onClick={() => onAdded(existing.id)}>
            Open task
          </Btn>
        ) : (
          <Btn kind="primary" type="submit" icon={<Plus />} disabled={!ready}>
            Add task
          </Btn>
        )}
      </div>
    </form>
  );
}

function CrewStrip({ now }: { now: number }) {
  // Reading the whole store re-renders the strip when any task changes.
  const state = useOps();
  return (
    <div aria-label="Crew load today" className="grid grid-cols-4 gap-5 border-b border-line px-6 py-3">
      {state.crews.map((c) => {
        const { planned, available } = crewLoad(c.id, dayStart(now), state);
        const over = planned > available;
        const ratio = available ? planned / available : 0;
        return (
          <div key={c.id} className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12.5px]">
              <span className="truncate text-ink-2">{c.name}</span>
              <span className={cn("tabular whitespace-nowrap", over ? "text-warn-ink" : "text-ink")}>
                {hours(planned)} of {hours(available)} h
              </span>
            </div>
            <Bar value={ratio} tone={over ? "warn" : "neutral"} className="mt-1.5 h-1 w-full" />
          </div>
        );
      })}
    </div>
  );
}

export default function Tasks({ param }: PageProps) {
  const tasks = useOps((s) => s.tasks);
  const role = useTwin((s) => s.role);
  const sim = useTwin((s) => s.live);
  const crews = useOps((s) => s.crews);
  // Note: `sim` changes every tick; the place names below are read from it.
  const [view, setView] = usePageState<View>("tasks.view", "crew");
  const [mine, setMine] = usePageState("tasks.mine", false);
  const [placeFilter, setPlaceFilter] = usePageState("tasks.place", "");
  const [selected, setSelected] = usePageState("tasks.selected", "");
  const [mode, setMode] = usePageState<"list" | "new">("tasks.mode", "list");
  const [showDone, setShowDone] = usePageState("tasks.showDone", false);
  const [now, setNow] = useState(() => clockNow());
  const listRef = useRef<HTMLDivElement>(null);
  /** The address this page wrote itself, so that a pick is not mistaken for a link in. */
  const picked = useRef<string>(undefined);

  const pick = (id: string) => {
    picked.current = id;
    setSelected(id);
    setMode("list");
    useStudio.getState().swap(id);
  };

  // Keep late tasks honest as the clock runs.
  useEffect(() => {
    const id = setInterval(() => setNow(clockNow()), 30_000);
    return () => clearInterval(id);
  }, []);

  // A task id opens that task; anything else is a place to filter on.
  useEffect(() => {
    if (!param || param === picked.current) return;
    const t = tasks.find((x) => x.id === param);
    setMode("list");
    if (t) {
      setSelected(param);
      // Only what would hide the task is cleared.
      if (mine && !isMine(t, role)) setMine(false);
      if (placeFilter && t.target !== placeFilter && t.batchId !== placeFilter) setPlaceFilter("");
      if (t.status === "done") setShowDone(true);
    } else {
      setPlaceFilter(param);
      setSelected("");
    }
    // Only a new param should move the page; the list is read when it arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [param]);

  // The day's work for the list: today (with anything overdue) or the next three days.
  const scoped = useMemo(() => {
    return tasks.filter((t) => {
      if (mine && !isMine(t, role)) return false;
      // A place filter shows that place on every day it has work, so upcoming jobs are not hidden.
      if (placeFilter) return t.target === placeFilter || t.batchId === placeFilter;
      const off = dayOffset(t.dueAt, now);
      if (view === "next") return off >= 0 && off <= 2;
      return off === 0 || (off < 0 && t.status !== "done");
    });
  }, [tasks, mine, role, placeFilter, view, now]);
  // Grouping: a place filter, or the next-days view, groups by day.
  const grouping: View = placeFilter ? "next" : view;

  const open = useMemo(() => scoped.filter((t) => t.status !== "done"), [scoped]);
  const done = useMemo(() => scoped.filter((t) => t.status === "done").sort((a, b) => a.dueAt - b.dueAt), [scoped]);

  const groups = useMemo(() => {
    const buckets = new Map<string, Task[]>();
    for (const t of open) {
      const key =
        grouping === "crew" ? (t.crew ?? "none")
        : grouping === "person" ? (t.assignee ?? "none")
        : grouping === "place" ? (t.target ?? t.batchId ?? "none")
        : String(dayOffset(t.dueAt, now));
      const list = buckets.get(key);
      if (list) list.push(t);
      else buckets.set(key, [t]);
    }
    const labelOf = (k: string): string => {
      if (grouping === "crew") return k === "none" ? "No crew" : (crews.find((c) => c.id === k)?.name ?? k);
      if (grouping === "person") return k === "none" ? "Unassigned" : personName(k);
      if (grouping === "place") return k === "none" ? "No place" : placeName(sim, k);
      return noComma(dayTitle(now + Number(k) * DAY, now));
    };
    const order =
      grouping === "crew" ? [...crews.map((c) => c.id), "none"]
      : grouping === "person" ? [...PERSON_KEYS, "none"]
      : grouping === "next" ? [...buckets.keys()].sort((a, b) => Number(a) - Number(b))
      : [...buckets.keys()].sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
    return order
      .filter((k) => buckets.has(k))
      .map((k) => ({ key: k, label: labelOf(k), rows: buckets.get(k)!.sort(byRank(now)) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, grouping, now, crews, sim.assets, sim.batches]);

  const openTotal = open.length;
  // With nothing picked, the first late task opens (else the next due one), so the pane is never empty.
  const fallback = useMemo(() => {
    const byDue = [...open].sort((a, b) => a.dueAt - b.dueAt);
    return byDue.find((t) => isLate(t, now)) ?? byDue.find((t) => t.dueAt >= now) ?? byDue[0];
  }, [open, now]);
  const selectedTask = tasks.find((t) => t.id === selected) ?? tasks.find((t) => t.id === fallback?.id);

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-task-row] > button") ?? []);
    if (!rows.length) return;
    e.preventDefault();
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const step = e.key === "ArrowDown" ? 1 : -1;
    const next = rows[Math.min(rows.length - 1, Math.max(0, i < 0 ? 0 : i + step))];
    next.focus();
    pick(next.parentElement!.dataset.id!);
  };

  const meta = shortDate(now);

  const rightActions = (
    <>
      <Btn kind="quiet" aria-pressed={mine} onClick={() => setMine((m) => !m)} className={cn(mine && "bg-select-soft text-select-ink ring-select-line")}>
        Mine
      </Btn>
      <Btn kind="primary" icon={<Plus />} onClick={() => { setMode("new"); setSelected(""); }}>
        New task
      </Btn>
    </>
  );

  const side = (
    <>
      <div className="flex flex-col gap-2 border-b border-line px-3 py-3">
        <Tabs value={view} onChange={setView} options={VIEW_OPTIONS} label="Group tasks by" fill />
        <div className="flex h-7 items-center justify-between gap-2 px-1 text-[12px] text-muted">
          <span>
            {placeFilter ? (
              <>
                Only <span className="text-ink">{placeName(sim, placeFilter)}</span>, all days
              </>
            ) : view === "next" ? (
              "Today and the next two days"
            ) : (
              `${openTotal} open`
            )}
          </span>
          {placeFilter ? (
            <Btn
              kind="ghost"
              className="h-7 px-2 text-[12px]"
              onClick={() => {
                setPlaceFilter("");
                // A place in the address would bring the filter back on return.
                if (param === placeFilter) useStudio.getState().swap(selected);
              }}
            >
              Show all
            </Btn>
          ) : null}
        </div>
      </div>
      <div ref={listRef} onKeyDown={onListKey} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4" role="group" aria-label="Tasks">
        {groups.length === 0 ? <EmptyState compact title="Nothing to do in this view." /> : null}
        {groups.map((g) => {
          const late = g.rows.filter((t) => isLate(t, now)).length;
          return (
            <div key={g.key}>
              <GroupHead
                label={g.label}
                figure={
                  <>
                    {g.rows.length} open
                    {late ? <span className="text-crit-ink"> · {late} late</span> : null}
                  </>
                }
              />
              {g.rows.map((t) => (
                <TaskRow key={t.id} t={t} sim={sim} now={now} selected={mode === "list" && t.id === selected} onSelect={() => pick(t.id)} />
              ))}
            </div>
          );
        })}
        {done.length ? (
          <div className="mt-3">
            <button
              type="button"
              aria-expanded={showDone}
              onClick={() => setShowDone((v) => !v)}
              className={cn(rowCls(), "flex h-9 w-full items-center justify-between px-[var(--row-x,12px)] text-[12.5px] text-muted")}
            >
              <span>{showDone ? "Hide done" : "Show done"}</span>
              <span className="font-mono tabular-nums">{done.length}</span>
            </button>
            {showDone
              ? done.map((t) => <TaskRow key={t.id} t={t} sim={sim} now={now} selected={mode === "list" && t.id === selected} onSelect={() => pick(t.id)} />)
              : null}
          </div>
        ) : null}
      </div>
    </>
  );

  return (
    <Page icon={<ClipboardList className="size-5" />} title="Tasks and crews" meta={meta} right={rightActions} flush>
      <Split side={side}>
        <div className="flex min-h-0 flex-col">
          <CrewStrip now={now} />
          {mode === "new" ? (
            <NewTaskForm sim={sim} now={now} onCancel={() => setMode("list")} onAdded={(id) => { pick(id); setMine(false); setShowDone(false); }} />
          ) : selectedTask ? (
            <TaskDetail key={selectedTask.id} t={selectedTask} sim={sim} now={now} />
          ) : (
            <EmptyState compact title="Nothing open in this view." />
          )}
        </div>
      </Split>
    </Page>
  );
}
