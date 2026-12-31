import { ArrowRight, Camera, Check, Plus, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { ME_BY_ROLE, linkIds, useComments } from "@/sim/comments";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin, useViewMode } from "@/sim/store";
import type { Asset, ZoneId } from "@/sim/types";
import { below, happenings, isLateWork, isPlant, openWork, personOf, scopeOf, type Happening, type Work } from "@/studio/activity";
import { dayOffset, nextHalfHour, personFirst, whenLabel } from "@/studio/data/tasks";
import { openTaskLike, ops, useOps, type PersonKey, type Task, type TaskKind, type TaskStatus } from "@/studio/ops";
import { useStudio } from "@/studio/state";
import { ThreadRow, useThreadList } from "./LunaThreads";
import { EntityChip, RichText } from "./RichText";
import { Composer, NoteItem, PersonAvatar, isKnown, openNote, useMe } from "./TeamNotes";
import { Section, StatusMark } from "./ui";

/**
 * The panel's Activity tab: the work and the record of whatever is in view. The campus shows everything,
 * a zone or compartment its own share, and a row, machine or single plant only what touched it. Picking
 * something else keeps the tab and moves it there. What needs you is the top bar's inbox; this is the log.
 */

const WORK_SHOWN = 5;
const LOG_SHOWN = 12;

/** The place or thing the tab is about right now. */
export const useActivityScope = () => useTwin(scopeOf);

/** Open jobs in view, for the tab's count. */
export function useOpenWorkCount() {
  const scope = useActivityScope();
  const tasks = useOps((s) => s.tasks);
  const workOrders = useOps((s) => s.workOrders);
  return useMemo(() => openWork(scope, { tasks, workOrders }, twin().live, clockNow()).length, [scope, tasks, workOrders]);
}

function scopeName(scope: string) {
  if (scope === "SITE") return "the campus";
  return ZONE_BY_ID[scope as ZoneId]?.short ?? scope;
}

/** Go one step down, staying on this tab. */
function goInto(id: string) {
  const st = twin();
  if (isPlant(id)) {
    st.selectPlant(id, id.slice(0, 6));
    st.flyToPlant(id);
  } else if (ZONE_BY_ID[id as ZoneId]) {
    st.select(undefined);
    st.flyToZone(id as ZoneId);
  } else st.select(id, { fly: true });
}

export function ActivityTab() {
  const scope = useActivityScope();
  return <ScopeActivity key={scope} scope={scope} />;
}

function ScopeActivity({ scope }: { scope: string }) {
  const mode = useViewMode();
  const viewDays = useTwin((s) => s.viewDays);
  const feed = useTwin((s) => s.sim.feed);
  const notes = useComments((s) => s.comments);
  const flash = useComments((s) => s.flash);
  const o = useOps();
  const threads = useThreadList();
  const me = useMe();
  // Relative times and "late" move on by themselves.
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  const now = clockNow();
  const live = mode === "live";
  // A replay shows the record up to its moment; a forecast shows what is planned for that day too.
  const until = mode === "history" ? now + viewDays * 86_400_000 : mode === "forecast" ? Number.POSITIVE_INFINITY : now + 60_000;
  const world = twin().live;
  const allThreads = [...threads.open, ...threads.closed];
  const events = happenings(scope, { ops: o, feed, notes, threads: allThreads }, world, until);
  const scan = useScan(scope);
  if (scan && live) {
    const i = events.findIndex((e) => e.time < scan.time);
    events.splice(i < 0 ? events.length : i, 0, scan);
  }
  const allWork = openWork(scope, o, world, now);
  const work = mode === "forecast" ? allWork.filter((x) => x.dueAt <= now + viewDays * 86_400_000) : allWork;
  const late = work.filter((x) => isLateWork(x, now)).length;
  const parts = below(scope, mode === "history" ? [] : work, events, world);
  const name = scopeName(scope);

  const [allLog, setAllLog] = useState(false);
  // A note opened from elsewhere is always on the page, however old.
  const flashed = flash ? events.findIndex((e) => e.id === flash.id) : -1;
  const shown = allLog || flashed >= LOG_SHOWN ? events : events.slice(0, LOG_SHOWN);

  return (
    <div className="scroll-thin flex-1 overflow-y-auto px-5 pt-5 pb-8" data-activity={scope}>
      <p className="text-[14px] leading-[1.55] font-medium text-ink-2" data-activity-summary>
        {summary(scope, name, mode, work.length, late, events, now)}
      </p>
      {parts.length ? (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label={`Inside ${name}`} data-activity-parts>
          {parts.slice(0, 10).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => goInto(p.id)}
              onMouseEnter={() => twin().sim.assets[p.id] && twin().hover(p.id)}
              onMouseLeave={() => twin().hover(undefined)}
              title={`${scopeName(p.id)}: ${p.open ? `${p.open} open ${p.open === 1 ? "task" : "tasks"}` : "nothing open"}`}
              className="flex h-7 items-center gap-1.5 rounded-full bg-panel-2 px-2.5 text-[12px] font-medium text-ink-2 ring-1 ring-line transition-colors ring-inset hover:bg-panel-3 hover:text-ink"
            >
              {isPlant(p.id) ? p.id.slice(7) : scopeName(p.id)}
              {p.open ? <span className="text-[11px] text-muted tabular">{p.open}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {mode === "history" ? null : <WorkList scope={scope} name={name} work={work} now={now} editable={live} />}

      <Section title={mode === "forecast" ? "Planned and recorded" : "History"} className="mt-8">
        {live ? <NoteBox scope={scope} name={name} /> : null}
        {shown.length ? (
          <div className="flex flex-col gap-1" data-activity-log>
            {shown.map((e, i) => (
              <div key={`${e.type}-${e.id}`}>
                {i === 0 || dayOffset(e.time, now) !== dayOffset(shown[i - 1].time, now) ? <div className={cn("pb-1.5 text-[12px] font-medium text-muted", i ? "pt-4" : "pt-1")}>{dayName(e.time, now)}</div> : null}
                <EventRow e={e} scope={scope} me={me} />
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] leading-[1.6] text-muted">Nothing on record for {name} yet.</p>
        )}
        {shown.length < events.length ? (
          <button type="button" onClick={() => setAllLog(true)} className="self-start py-1 text-[12px] font-medium text-ink-2 hover:text-ink hover:underline">
            Show earlier ({events.length - shown.length})
          </button>
        ) : null}
      </Section>
    </div>
  );
}

function summary(scope: string, name: string, mode: string, open: number, late: number, events: Happening[], now: number) {
  const where = scope === "SITE" ? "across the campus" : ZONE_BY_ID[scope as ZoneId] || /^G\d$/.test(scope) ? `in ${name}` : `on ${name}`;
  if (mode === "history") return `What was on record ${where} at this moment.`;
  if (mode === "forecast") return open ? `${open} ${open === 1 ? "task" : "tasks"} due ${where} by then.` : `Nothing due ${where} by then.`;
  const jobs = open ? `${open} ${open === 1 ? "task" : "tasks"} open ${where}${late ? `, ${late} late` : ""}.` : `No open tasks ${where}.`;
  const today = events.filter((e) => dayOffset(e.time, now) === 0).length;
  if (today) return `${jobs} ${today} ${today === 1 ? "entry" : "entries"} today.`;
  return events.length ? `${jobs} Last entry ${formatAgo(events[0].time)}.` : jobs;
}

function dayName(t: number, now: number) {
  const off = dayOffset(t, now);
  if (off === 0) return "Today";
  if (off === -1) return "Yesterday";
  if (off === 1) return "Tomorrow";
  return new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
}

/** What the scout bot last saw of this row or plant: the one thing every plant has on record. */
function useScan(scope: string): Happening | undefined {
  const comp = useTwin((s) => (/^G\d-R\d{2}/.test(scope) ? s.live.cv[scope.slice(0, 2)] : undefined));
  if (!comp) return undefined;
  const base = { type: "log" as const, id: `scan-${scope}`, at: scope };
  if (isPlant(scope)) {
    const p = comp.plants[scope];
    if (!p) return undefined;
    const pest = p.seen.pest && p.seen.pestLevel > 0.08 ? `${p.seen.pest.toLowerCase()} flagged` : "no pests seen";
    return { ...base, time: p.scannedAt, tone: p.seen.pest && p.seen.pestLevel > 0.08 ? "warning" : "info", text: `Camera pass: ${formatNumber(p.seen.height, 2)} m tall, ${pest}.` };
  }
  const row = comp.rows.find((r) => r.id === scope);
  if (!row) return undefined;
  const plants = row.plantIds.map((id) => comp.plants[id]);
  const hit = plants.filter((p) => p.seen.pest && p.seen.pestLevel > 0.08).length;
  return { ...base, time: Math.max(...plants.map((p) => p.scannedAt)), tone: hit ? "warning" : "info", text: hit ? `Camera pass: pests flagged at ${hit} of ${plants.length} spots on the row.` : "Camera pass: no pests seen." };
}

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

function WorkList({ scope, name, work, now, editable }: { scope: string; name: string; work: Work[]; now: number; editable: boolean }) {
  const [all, setAll] = useState(false);
  // Jobs ticked off here stay in place until you leave, so a slip can be undone.
  const [ticked, setTicked] = useState<Record<string, { was: TaskStatus; i: number }>>({});
  const tasks = useOps((s) => s.tasks);
  const rows: { x: Work; done: boolean }[] = work.map((x) => ({ x, done: false }));
  for (const [id, { i }] of Object.entries(ticked)) {
    const t = tasks.find((k) => k.id === id && k.status === "done");
    if (t) rows.splice(Math.min(i, rows.length), 0, { x: { type: "task", id, at: t.spot ?? t.target ?? t.batchId ?? "SITE", dueAt: t.dueAt, task: t }, done: true });
  }
  const shown = all ? rows : rows.slice(0, WORK_SHOWN);
  const toggle = (t: Task, i: number) => {
    if (t.status === "done") ops().setTaskStatus(t.id, ticked[t.id]?.was ?? "todo");
    else {
      setTicked((k) => ({ ...k, [t.id]: { was: t.status, i } }));
      ops().setTaskStatus(t.id, "done");
    }
  };
  return (
    <Section title={`Tasks${work.length ? ` · ${work.length}` : ""}`} className="mt-8">
      {shown.length ? (
        <div className="-mx-2 flex flex-col" data-activity-work>
          {shown.map(({ x, done }, i) => (
            <WorkRow key={x.id} x={x} scope={scope} now={now} done={done} onToggle={editable && x.type === "task" ? () => toggle(x.task, i) : undefined} />
          ))}
        </div>
      ) : null}
      {rows.length > shown.length ? (
        <button type="button" onClick={() => setAll(true)} className="self-start py-1 text-[12px] font-medium text-ink-2 hover:text-ink hover:underline">
          Show all {rows.length}
        </button>
      ) : null}
      {editable ? <AddTask scope={scope} name={name} /> : null}
    </Section>
  );
}

function WorkRow({ x, scope, now, done, onToggle }: { x: Work; scope: string; now: number; done: boolean; onToggle?: () => void }) {
  const title = x.type === "task" ? x.task.title : x.order.title;
  const who = personFirst(x.type === "task" ? x.task.assignee : x.order.assignee);
  const late = !done && isLateWork(x, now);
  const doing = !done && x.type === "task" && x.task.status === "doing";
  const open = () => (x.type === "task" ? useStudio.getState().open("tasks", x.id) : useStudio.getState().open("equipment", x.order.assetId));
  return (
    <div className="group/work flex items-start gap-2.5 rounded-[10px] px-2 py-2 transition-colors hover:bg-panel-2" data-work={x.id}>
      {x.type === "task" ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={done}
          aria-label={done ? `Reopen: ${title}` : `Mark done: ${title}`}
          title={done ? "Reopen" : "Mark done"}
          disabled={!onToggle}
          onClick={onToggle}
          className={cn("mt-px grid size-[18px] shrink-0 place-items-center rounded-full ring-[1.5px] transition-colors ring-inset", done ? "bg-ok text-white ring-ok" : "text-transparent ring-line-2 enabled:hover:text-ok enabled:hover:ring-ok")}
        >
          <Check className="size-3" strokeWidth={3} />
        </button>
      ) : (
        <span className="mt-px grid size-[18px] shrink-0 place-items-center text-muted" title="Work order">
          <Wrench className="size-3.5" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <button type="button" onClick={open} className={cn("block w-full text-left text-[13px] leading-[1.4] font-medium text-ink", done && "text-muted line-through")}>
          {title}
        </button>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-muted">
          <span>
            {who} · {done ? "done" : <span className={cn(late && "font-medium text-crit-ink")}>{late ? "late, was due" : "due"} {whenLabel(x.dueAt, now)}</span>}
          </span>
          {doing ? <span>· in progress</span> : null}
          {x.at !== scope && x.at !== "SITE" && !title.includes(x.at) ? <EntityChip id={x.at} size="sm" /> : null}
        </span>
      </span>
      <ArrowRight aria-hidden className="mt-1 size-3 shrink-0 text-faint opacity-0 transition-opacity group-hover/work:opacity-100" />
    </div>
  );
}

const GROWING: Asset["kind"][] = ["ROW", "COMPARTMENT", "TOWER", "ROOM"];
function kindFor(scope: string): TaskKind {
  if (scope === "SITE" || isPlant(scope)) return "crop work";
  const a = twin().live.assets[scope];
  return a && !GROWING.includes(a.kind) ? "maintenance" : "crop work";
}

/** One line to put a job on whatever is in view, given to you and due at the next half hour. The Tasks page changes the rest. */
function AddTask({ scope, name }: { scope: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  const add = () => {
    const title = text.trim();
    if (!title) return;
    const spot = isPlant(scope) ? scope : undefined;
    const target = scope === "SITE" ? undefined : spot ? spot.slice(0, 6) : scope;
    const same = openTaskLike({ title, target });
    if (!same || same.spot !== spot) ops().addTask({ title, kind: kindFor(scope), dueAt: nextHalfHour(clockNow()), assignee: ME_BY_ROLE[twin().role] as PersonKey, ...(target ? { target } : {}), ...(spot ? { spot } : {}) });
    setText("");
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} data-add-task className="-mx-2 flex h-8 items-center gap-2.5 self-start rounded-[10px] px-2 text-[12.5px] font-medium text-ink-2 transition-colors hover:bg-panel-2 hover:text-ink">
        <span className="grid size-[18px] place-items-center">
          <Plus className="size-3.5" />
        </span>
        Add a task
      </button>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
      className="flex items-center gap-2"
    >
      <input
        ref={input}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // keep twin shortcuts out of typing
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label={`New task for ${name}`}
        placeholder={`New task for ${name}`}
        className="h-9 min-w-0 flex-1 rounded-[10px] bg-panel-2 px-3 text-[13px] text-ink ring-1 ring-line outline-none ring-inset placeholder:text-faint focus:ring-line-2"
      />
      <button type="submit" disabled={!text.trim()} className="h-9 shrink-0 rounded-[10px] bg-solid px-3 text-[12.5px] font-medium text-on-solid transition-opacity disabled:opacity-40">
        Add
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

let caretWanted = false;

function NoteBox({ scope, name }: { scope: string; name: string }) {
  const tick = useComments((s) => s.composeTick);
  // Asked for before this box was on screen: take the caret as it arrives.
  const [base] = useState(() => (caretWanted ? tick - 1 : tick));
  useEffect(() => {
    caretWanted = false;
  }, []);
  // A plant's note goes on its row and stays at the plant (Composer keeps the spot).
  return <Composer compact target={isPlant(scope) ? scope.slice(0, 6) : scope} placeholder={`Leave a note on ${name}…`} focusTick={tick > base ? tick : undefined} />;
}

/** Open the tab with the caret in its note box, for the inspector's note button. */
export function composeNote() {
  caretWanted = twin().rightPanel !== "activity";
  useComments.getState().compose();
  twin().setRightPanel("activity");
}

function EventRow({ e, scope, me }: { e: Happening; scope: string; me: string }) {
  if (e.type === "thread")
    return (
      <div className="-mx-2.5">
        <ThreadRow t={e.thread} />
      </div>
    );
  if (e.type === "note")
    return (
      <div className="py-1.5">
        <NoteItem c={e.note} me={me} showTarget={e.at !== scope} onOpenTarget={() => openNote(e.note)} />
      </div>
    );
  const person = personOf(e.by);
  const text = linkIds(e.text, isKnown);
  return (
    <div className="flex items-start gap-2.5 py-1.5" data-log={e.id}>
      {person ? (
        <PersonAvatar person={person} />
      ) : (
        <span className="grid size-[26px] shrink-0 place-items-center rounded-full bg-panel-2 text-muted ring-1 ring-line ring-inset">
          {e.id.startsWith("scan-") ? <Camera className="size-3.5" /> : <StatusMark mark={e.tone === "critical" ? "crit" : e.tone === "warning" ? "warn" : e.tone === "positive" ? "ok" : "info"} size={7} />}
        </span>
      )}
      <div className="min-w-0 flex-1 pt-[3px] text-[12.5px] leading-[1.55] text-ink-2">
        {person ? <span className="font-medium text-ink">{e.by === me ? "You" : person.name.split(" ")[0]}: </span> : null}
        <RichText text={text} chipSize="sm" />
        {e.at !== scope && e.at !== "SITE" && !e.text.includes(e.at) ? (
          <>
            {" "}
            <EntityChip id={e.at} size="sm" />
          </>
        ) : null}
      </div>
      <span className="shrink-0 pt-[5px] text-[10.5px] whitespace-nowrap text-faint">{formatAgo(e.time)}</span>
    </div>
  );
}
