import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Check, MessageSquareText, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { cn, formatAgo } from "@/lib/format";
import { ME_BY_ROLE, PEOPLE, linkIds, useComments, type Person, type TeamComment } from "@/sim/comments";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { EntityChip, RichText } from "./RichText";
import { Section } from "./ui";

/* ------------------------------------------------------------------ */
/* Shared bits                                                        */
/* ------------------------------------------------------------------ */

const initials = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0])
    .join("");

export function PersonAvatar({ person, size = 26 }: { person: Person; size?: number }) {
  const [a, b, ink] = person.tint;
  return (
    <span
      title={`${person.name} · ${person.title}`}
      className="flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-panel"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: `linear-gradient(135deg, ${a}, ${b})`, color: ink }}
    >
      {initials(person.name)}
    </span>
  );
}

export const isKnown = (id: string) => {
  const st = twin();
  return !!st.sim.assets[id] || !!ZONE_BY_ID[id as ZoneId] || !!st.sim.batches[id];
};

export function useMe() {
  const role = useTwin((s) => s.role);
  return ME_BY_ROLE[role];
}

/** Open notes on one target, for badges. */
export function useNoteCount(target: string) {
  return useComments((s) => s.comments.filter((c) => c.target === target && !c.resolved).length);
}

export function NoteItem({ c, me, showTarget, onOpenTarget }: { c: TeamComment; me: string; showTarget?: boolean; onOpenTarget?: () => void }) {
  const person = PEOPLE[c.author];
  const toggle = useComments((s) => s.toggleResolved);
  const remove = useComments((s) => s.remove);
  const mine = c.author === me;
  const flash = useComments((s) => s.flash);
  const ref = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  useEffect(() => {
    if (flash?.id !== c.id || showTarget) return;
    ref.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    setLit(true);
    const t = setTimeout(() => setLit(false), 2200);
    return () => clearTimeout(t);
  }, [flash, c.id, showTarget]);
  return (
    <div ref={ref} className={cn("group/note relative flex gap-2.5 rounded-[7px] transition-[background-color,box-shadow] duration-500", c.resolved && "opacity-55", lit && "bg-select-soft/60 shadow-[0_0_0_6px_var(--color-select-soft)]")}>
      <PersonAvatar person={person} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="truncate text-[12px] font-semibold text-ink">{mine ? "You" : person.name}</span>
          <span className="truncate text-[10.5px] text-faint">{person.title}</span>
          <span className="ml-auto shrink-0 text-[10.5px] whitespace-nowrap text-faint">{formatAgo(c.at)}</span>
        </div>
        {showTarget ? (
          <div onClickCapture={(e) => (e.stopPropagation(), onOpenTarget?.())} className="mt-0.5 flex cursor-pointer items-center gap-1 text-[10.5px] text-muted hover:text-ink">
            on {c.target === "SITE" ? <span className="font-medium text-ink-2">the whole campus</span> : <EntityChip id={c.target} size="sm" />}
          </div>
        ) : null}
        <p className={cn("mt-0.5 text-[12px] leading-[1.5] text-ink-2", c.resolved && "line-through decoration-faint")}>
          <RichText text={c.text} chipSize="sm" />
        </p>
        <div className="mt-1 flex items-center gap-2 text-[10.5px] opacity-0 transition-opacity group-hover/note:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
          <button type="button" onClick={() => toggle(c.id)} className="flex items-center gap-1 font-medium text-muted hover:text-ink">
            {c.resolved ? <RotateCcw className="size-3" /> : <Check className="size-3" />}
            {c.resolved ? "Reopen" : "Resolve"}
          </button>
          {c.own ? (
            <button type="button" onClick={() => remove(c.id)} className="flex items-center gap-1 font-medium text-muted hover:text-crit">
              <Trash2 className="size-3" /> Delete
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Composer({ target, placeholder, focusTick, compact }: { target: string; placeholder: string; focusTick?: number; compact?: boolean }) {
  const me = useMe();
  const add = useComments((s) => s.add);
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!focusTick || !ref.current) return;
    ref.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    ref.current.focus({ preventScroll: true });
  }, [focusTick]);
  const post = () => {
    if (!text.trim()) return;
    // A note left while a plant in this row is picked stays at that plant in 3D.
    const plant = twin().plantId;
    add(target, me, linkIds(text, isKnown), plant?.startsWith(`${target}-`) ? plant : undefined);
    setText("");
  };
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation(); // keep twin shortcuts (H, V, Z…) out of typing
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      post();
    }
    if (e.key === "Escape") ref.current?.blur();
  };
  return (
    // Same field as Ask Luna's composer (data-ask-composer / data-ask-send), so the two inputs match in every theme.
    <div data-ask-composer data-note-composer className="flex min-h-11 items-end gap-2 py-1.5 pr-1.5 pl-1.5">
      <span className="grid size-8 shrink-0 place-items-center">
        <PersonAvatar person={PEOPLE[me]} size={26} />
      </span>
      <textarea
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKey}
        rows={compact ? 1 : 2}
        placeholder={placeholder}
        className="field-sizing-content max-h-32 min-h-8 flex-1 resize-none bg-transparent py-[6px] text-[13px] leading-[20px] text-ink outline-none placeholder:text-faint"
      />
      <button type="button" onClick={post} disabled={!text.trim()} aria-label="Post note" data-ask-send className="grid size-8 shrink-0 place-items-center rounded-full transition">
        <ArrowUp className="size-4" />
      </button>
    </div>
  );
}

/** Fly to what a note is on, open it in the inspector and flash the note. */
export function openNote(c: TeamComment) {
  const st = twin();
  if (c.target === "SITE" || ZONE_BY_ID[c.target as ZoneId]) {
    st.flyToZone(c.target as ZoneId | "SITE");
    return;
  }
  if (c.spot && st.sim.cv[c.spot.slice(0, 2)]?.plants[c.spot] && c.spot.startsWith(`${c.target}-`)) {
    st.selectPlant(c.spot, c.target);
    st.flyToPlant(c.spot);
  } else st.select(c.target, { fly: true });
  st.setRightPanel("inspector");
  // Let the inspector mount the thread before asking it to scroll.
  setTimeout(() => useComments.getState().reveal(c.id), 120);
}

/* ------------------------------------------------------------------ */
/* Inspector: notes on the selected thing                             */
/* ------------------------------------------------------------------ */

export function NoteThread({ target }: { target: string }) {
  const me = useMe();
  const all = useComments((s) => s.comments);
  const tick = useComments((s) => s.composeTick);
  const notes = useMemo(() => all.filter((c) => c.target === target), [all, target]);
  const open = notes.filter((c) => !c.resolved).length;
  // Only a press of the header button after this panel opened should grab focus.
  const [baseTick] = useState(tick);
  return (
    <Section
      title={
        <span id="team-notes" className="flex items-center gap-1.5">
          <MessageSquareText className="size-3.5 text-luna-ink" /> Team notes
        </span>
      }
      action={<span className="text-[10.5px] text-faint">{notes.length ? `${open} open` : "visible to your team"}</span>}
    >
      {notes.length ? (
        <div className="flex flex-col gap-3">
          {notes.map((c) => (
            <NoteItem key={c.id} c={c} me={me} />
          ))}
        </div>
      ) : null}
      <Composer target={target} placeholder={notes.length ? "Reply to the team…" : `Leave a note on ${target} for the team…`} focusTick={tick > baseTick ? tick : undefined} />
    </Section>
  );
}

/* ------------------------------------------------------------------ */
/* Top bar: every team note, newest first                             */
/* ------------------------------------------------------------------ */

type Filter = "open" | "mine" | "all";

export function TeamNotesButton() {
  const me = useMe();
  const all = useComments((s) => s.comments);
  const seenAt = useComments((s) => s.seenAt);
  const markSeen = useComments((s) => s.markSeen);
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("open");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);
  // Opening the feed reads it; closing it moves the "new" line.
  useEffect(() => {
    if (!open) return;
    return () => markSeen();
  }, [open, markSeen]);
  const unread = all.filter((c) => c.at > seenAt && c.author !== me).length;
  const list = [...all]
    .filter((c) => (filter === "open" ? !c.resolved : filter === "mine" ? c.author === me : true))
    .sort((a, b) => b.at - a.at);
  const target = selectedId ?? (focus === "SITE" ? "SITE" : focus);
  const targetLabel = selectedId ?? (focus === "SITE" ? "the whole campus" : ZONE_BY_ID[focus].short);
  const go = (id: string) => {
    const st = twin();
    if (id === "SITE" || ZONE_BY_ID[id as ZoneId]) st.flyToZone(id as ZoneId | "SITE");
    else {
      st.select(id, { fly: true });
      st.setRightPanel("inspector");
    }
    setOpen(false);
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Team notes${unread ? `: ${unread} new` : ""}`}
        title={unread ? `Team notes · ${unread} new` : "Team notes"}
        aria-expanded={open}
        className={cn("relative flex size-9 items-center justify-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3", open && "bg-panel-3")}
      >
        <MessageSquareText className="size-[18px]" strokeWidth={1.9} />
        {unread ? <span className="absolute -top-0.5 -right-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-select px-1 font-mono text-[10px] font-semibold text-on-solid ring-2 ring-panel">{unread}</span> : null}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute top-12 right-0 flex max-h-[min(620px,calc(100vh-90px))] w-[360px] origin-top-right flex-col panel"
          >
            <div className="flex items-center gap-2 px-3.5 pt-3 pb-2">
              <span className="text-[13px] font-semibold text-ink">Team notes</span>
              {unread ? <span className="rounded-full bg-select-soft px-1.5 py-px font-mono text-[10px] text-select-ink">{unread} new</span> : null}
              <div className="ml-auto flex rounded-[6px] bg-panel-2 p-0.5 ring-1 ring-line ring-inset">
                {(["open", "mine", "all"] as Filter[]).map((f) => (
                  <button key={f} type="button" onClick={() => setFilter(f)} className={cn("rounded-[5px] px-2 py-0.5 text-[11px] font-medium capitalize transition-colors", filter === f ? "bg-panel text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08)]" : "text-muted hover:text-ink")}>
                    {f === "mine" ? "Mine" : f}
                  </button>
                ))}
              </div>
            </div>
            <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1.5 pb-1.5">
              {list.length ? (
                list.map((c) => (
                  <div key={c.id} className={cn("relative rounded-[8px] px-2 py-2 hover:bg-panel-2", c.at > seenAt && c.author !== me && "bg-select-soft/40")}>
                    {c.at > seenAt && c.author !== me ? <span className="absolute top-3.5 left-0.5 size-1.5 rounded-full bg-select" aria-label="New" /> : null}
                    <NoteItem c={c} me={me} showTarget onOpenTarget={() => go(c.target)} />
                  </div>
                ))
              ) : (
                <div className="px-2 py-6 text-center text-[12px] text-muted">{filter === "mine" ? "You haven't left any notes yet." : "No open notes. The team is all caught up."}</div>
              )}
            </div>
            <div className="border-t border-line p-2">
              <div className="mb-1.5 px-1 text-[10.5px] text-faint">
                New note on <span className="font-medium text-muted">{targetLabel}</span>
                {selectedId ? null : <span> · select something to note on it</span>}
              </div>
              <Composer target={target} placeholder="Leave a note for the team…" compact />
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
