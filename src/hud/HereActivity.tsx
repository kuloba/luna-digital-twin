import { MessageSquareText } from "lucide-react";
import { useMemo, useState } from "react";
import { useComments } from "@/sim/comments";
import { useTwin } from "@/sim/store";
import { Composer, NoteItem, openNote, useMe } from "./TeamNotes";
import { ThreadRow, useThreadList } from "./LunaThreads";
import { Section } from "./ui";

/** Graphite (the original, not Granite) splits the inbox in two: the top bar has the whole site, the panel's tabs carry their own. */
export function useGraphite1(): boolean {
  return useTwin((s) => s.skin === "graphite");
}

/**
 * The info panel's half of the inbox, scoped to what the tab is about: Luna's open threads and the
 * team's notes on this place or thing (and, for a place, on anything in it), with a note box for it.
 * Its alerts already lead the tab as cards, so they aren't repeated here.
 */
export function HereActivity({ match, target, label, className }: { match: (id: string) => boolean; target: string; label: string; className?: string }) {
  const me = useMe();
  const all = useComments((s) => s.comments);
  const tick = useComments((s) => s.composeTick);
  const [baseTick] = useState(tick);
  const { open } = useThreadList();
  const lunas = useMemo(() => open.filter((t) => match(t.target)), [open, match]);
  const notes = useMemo(() => all.filter((c) => match(c.target)).sort((a, b) => Number(!!a.resolved) - Number(!!b.resolved) || b.at - a.at), [all, match]);
  const openNotes = notes.filter((c) => !c.resolved).length;
  const n = lunas.length + openNotes;
  return (
    <Section
      title={
        <span id="team-notes" className="flex items-center gap-1.5">
          <MessageSquareText className="size-3.5 text-luna-ink" /> Luna and the team{n ? ` · ${n}` : ""}
        </span>
      }
      action={<span className="text-[10.5px] text-faint">{n ? `on ${label}` : "nothing open here"}</span>}
      className={className}
    >
      <div data-here-activity className="flex flex-col gap-3">
        {lunas.length ? (
          <div className="-mx-2.5 flex flex-col">
            {lunas.map((t) => (
              <ThreadRow key={t.id} t={t} />
            ))}
          </div>
        ) : null}
        {notes.map((c) => (
          <NoteItem key={c.id} c={c} me={me} showTarget={c.target !== target} onOpenTarget={c.target !== target ? () => openNote(c) : undefined} />
        ))}
        <Composer target={target} placeholder={notes.length ? "Reply to the team…" : `Leave a note on ${label} for the team…`} focusTick={tick > baseTick ? tick : undefined} />
      </div>
    </Section>
  );
}
