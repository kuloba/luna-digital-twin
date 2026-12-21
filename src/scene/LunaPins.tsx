import { Html } from "@react-three/drei";
import { Check } from "lucide-react";
import { useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo } from "@/lib/format";
import { ZONE_BY_ID } from "@/sim/layout";
import { answers, lastAnswer, plainText, useThreads, type LunaThread } from "@/sim/luna-threads";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { useStage } from "@/hud/luna-stage";
import { openThread } from "@/hud/luna-chat";
import { LunaAvatar } from "@/hud/LunaThreads";
import { anchor, useLabelSlot } from "./Tags";

/**
 * Luna's threads, pinned on what they are about: once an answer is written
 * out, a Luna pin lands on that place or thing, styled like a team note but
 * clearly hers (her mark, her amber). Hover previews the last answer and
 * offers the check to resolve it; clicking opens the thread in the Ask Luna
 * panel. Resolved threads leave the twin (they stay in the inbox).
 */
export function LunaPins() {
  const on = useTwin((s) => s.layers.labels);
  const all = useThreads((s) => s.threads);
  const activeId = useThreads((s) => s.activeId);
  // While a conversation is open over the canvas, Luna herself stands on the thing, so its pin steps aside.
  const talking = useStage((s) => s.talk);
  if (!on) return null;
  // A pin appears once Luna has answered, never for the whole site (that one has no place to sit).
  const pinned = all.filter((t) => !t.resolved && t.target !== "SITE" && lastAnswer(t) && !(talking && t.id === activeId));
  return (
    <group>
      {pinned.map((t) => (
        <LunaPin key={t.id} t={t} active={t.id === activeId} />
      ))}
    </group>
  );
}

function usePinAt(t: LunaThread): [number, number, number] | undefined {
  // A string key keeps the selector stable between sim ticks.
  const key = useTwin((s) => pinAt(s, t)?.map((v) => v.toFixed(2)).join(","));
  return key ? (key.split(",").map(Number) as [number, number, number]) : undefined;
}

function pinAt(s: ReturnType<typeof twin>, t: LunaThread): [number, number, number] | undefined {
  {
    if (t.spot) {
      const p = s.sim.cv[t.spot.slice(0, 2)]?.plants[t.spot];
      if (p) return [p.x, p.seen.height + 0.35, p.z] as [number, number, number];
    }
    const a = s.sim.assets[t.target];
    if (a) {
      const [x, y, z] = anchor(a);
      return [x, y + 1.1, z] as [number, number, number];
    }
    const zone = ZONE_BY_ID[t.target as ZoneId];
    if (zone) {
      const [x0, z0, x1, z1] = zone.bounds;
      return [(x0 + x1) / 2, (zone.wallHeight ?? 4) + 2.4, (z0 + z1) / 2] as [number, number, number];
    }
    return undefined;
  }
}

function LunaPin({ t, active }: { t: LunaThread; active: boolean }) {
  const at = usePinAt(t);
  const resolve = useThreads((s) => s.resolve);
  const [hover, setHover] = useState(false);
  // Luna's pins sit just above team notes: they carry an answer, notes carry a person.
  const [group, setEl] = useLabelSlot(`luna:${t.id}`, active ? 3.4 : 2.8);
  if (!at) return null;
  const last = lastAnswer(t)!;
  const n = answers(t);
  const open = hover;
  const label = t.batch ?? t.spot ?? t.target;
  return (
    <group ref={group} position={at}>
      <Html center zIndexRange={[31, 10]} style={{ pointerEvents: "none" }}>
        <div ref={setEl} className="note-slot pointer-events-auto -translate-y-1/2" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} data-luna-pin={t.id}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openThread(t.id);
            }}
            aria-label={`Luna on ${label}: ${t.title}`}
            className={cn("note-pin luna-pin", open && "note-pin--open luna-pin--open", active && "luna-pin--active", !t.seen && "luna-pin--new")}
          >
            <span className="note-pin__head">
              <LunaAvatar />
              {open ? null : n > 1 || !t.seen ? <span className="note-pin__count luna-pin__count">{n}</span> : null}
            </span>
            {open ? (
              <span className="note-pin__body pr-5">
                <span className="flex items-baseline gap-1.5">
                  <span className="truncate text-[11.5px] font-semibold text-ink">Luna</span>
                  <span className="shrink-0 text-[10px] text-faint">{formatAgo(Math.min(last.at, clockNow()))}</span>
                </span>
                <span className="note-pin__text">{plainText(last.text)}</span>
                <span className="mt-1 flex min-w-0 items-center gap-1 text-[10px] text-muted">
                  <span className="shrink-0">You asked</span>
                  <span className="truncate font-medium text-ink-2">{t.title}</span>
                  {n > 1 ? <span className="shrink-0">· {n} answers</span> : null}
                </span>
              </span>
            ) : null}
          </button>
          {open ? (
            <button
              type="button"
              onClick={(e) => (e.stopPropagation(), setHover(false), resolve(t.id, "you"))}
              aria-label="Resolve this thread"
              title="Resolve"
              className="luna-pin__resolve"
            >
              <Check size={12} strokeWidth={2.5} />
            </button>
          ) : null}
        </div>
      </Html>
    </group>
  );
}

