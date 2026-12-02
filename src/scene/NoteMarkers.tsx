import { Html } from "@react-three/drei";
import { X } from "lucide-react";
import { useState } from "react";
import { cn, formatAgo } from "@/lib/format";
import { PEOPLE, useComments, type TeamComment } from "@/sim/comments";
import { useTwin } from "@/sim/store";
import { openNote, PersonAvatar, useMe } from "@/hud/TeamNotes";
import { useLabelSlot } from "./Tags";

/**
 * Team notes left on a plant sit at that plant in 3D, like a comment pinned on
 * a design: the newest one opens as a short preview, the rest stay as a small
 * avatar pin until hovered. Clicking either opens
 * the note in the inspector. The preview can be closed back to its pin; a
 * click on the pin, or a new reply, opens it again.
 */
export function NoteMarkers() {
  const on = useTwin((s) => s.layers.labels);
  const all = useComments((s) => s.comments);
  if (!on) return null;
  // One marker per thread: the first open note with a spot, with later notes on the same target as replies.
  const roots = all.filter((c) => c.spot && !c.resolved);
  const seen = new Set<string>();
  const threads = roots
    .filter((c) => (seen.has(c.target) ? false : (seen.add(c.target), true)))
    .map((root) => ({
      root,
      replies: all.filter(
        (c) => c.target === root.target && c.at > root.at && !c.resolved,
      ),
    }));
  const newest = [...threads].sort((a, b) => last(b) - last(a))[0]?.root.id;
  return (
    <group>
      {threads.map((t) => (
        <NoteMarker
          key={t.root.id}
          root={t.root}
          replies={t.replies}
          featured={t.root.id === newest}
        />
      ))}
    </group>
  );
}

const last = (t: { root: TeamComment; replies: TeamComment[] }) =>
  Math.max(t.root.at, ...t.replies.map((r) => r.at));

/** Chips like [[V2]] read as plain ids in a one-line preview. */
const plain = (text: string) => text.replace(/\[\[([^\]]+)\]\]/g, "$1");

function NoteMarker({
  root,
  replies,
  featured,
}: {
  root: TeamComment;
  replies: TeamComment[];
  featured: boolean;
}) {
  const me = useMe();
  const plant = useTwin((s) =>
    root.spot ? s.sim.cv[root.spot.slice(0, 2)]?.plants[root.spot] : undefined,
  );
  const selected = useTwin((s) => s.selectedId === root.target);
  const [hover, setHover] = useState(false);
  // Pinned metric cards outrank notes; notes outrank ordinary status chips.
  const [group, setEl] = useLabelSlot(`note:${root.id}`, featured ? 3.2 : 2.6);
  if (!plant) return null;
  const person = PEOPLE[root.author];
  const lastNote = replies[replies.length - 1] ?? root;
  const foldKey = `${root.id}:${lastNote.id}`;
  const folded = useComments((s) => s.folded.includes(foldKey));
  const fold = useComments((s) => s.fold);
  const pinned = featured && !folded;
  const open = hover || pinned;
  const others = [...new Set(replies.map((r) => r.author))]
    .filter((a) => a !== root.author)
    .slice(0, 2);
  return (
    <group ref={group} position={[plant.x, plant.seen.height + 0.35, plant.z]}>
      <Html center zIndexRange={[31, 10]} style={{ pointerEvents: "none" }}>
        <div
          ref={setEl}
          className="note-slot pointer-events-auto -translate-y-1/2"
          onMouseEnter={() => setHover(true)}
          onMouseLeave={() => setHover(false)}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              // A closed card comes back when its pin is clicked.
              if (featured && folded) fold(foldKey, false);
              openNote(root);
            }}
            aria-label={`Note from ${person.name} on ${root.target}: ${plain(root.text)}`}
            className={cn(
              "note-pin",
              open && "note-pin--open",
              pinned && "note-pin--pinned",
              selected && "note-pin--selected",
            )}
          >
            <span className="note-pin__head">
              <PersonAvatar person={person} size={24} />
              {open ? null : replies.length ? (
                <span className="note-pin__count">{replies.length + 1}</span>
              ) : null}
            </span>
            {open ? (
              <span className="note-pin__body">
                <span className="flex items-baseline gap-1.5">
                  <span className="truncate text-[11.5px] font-semibold text-ink">
                    {root.author === me ? "You" : person.name}
                  </span>
                  <span className="shrink-0 text-[10px] text-faint">
                    {formatAgo(root.at)}
                  </span>
                </span>
                <span className="note-pin__text">{plain(root.text)}</span>
                <span className="mt-1 flex items-center gap-1.5 text-[10px] text-muted">
                  {replies.length ? (
                    <>
                      <span className="flex -space-x-1.5">
                        {others.map((a) => (
                          <PersonAvatar key={a} person={PEOPLE[a]} size={15} />
                        ))}
                      </span>
                      <span className="font-medium text-ink-2">
                        {replies.length}{" "}
                        {replies.length === 1 ? "reply" : "replies"}
                      </span>
                      <span className="truncate">
                        · last {formatAgo(lastNote.at)}
                      </span>
                    </>
                  ) : (
                    <span>
                      on{" "}
                      <span className="font-mono text-ink-2">{root.spot}</span>
                    </span>
                  )}
                </span>
              </span>
            ) : null}
          </button>
          {pinned ? (
            <button
              type="button"
              onClick={(e) => (
                e.stopPropagation(),
                setHover(false),
                fold(foldKey, true)
              )}
              aria-label="Close note preview"
              title="Close"
              className="note-pin__close"
            >
              <X size={12} strokeWidth={2.25} />
            </button>
          ) : null}
        </div>
      </Html>
    </group>
  );
}
