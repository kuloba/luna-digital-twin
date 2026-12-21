import { Check, MapPin, RotateCcw, X } from "lucide-react";
import { useEffect } from "react";
import { clockNow } from "@/lib/clock";
import { cn, formatAgo } from "@/lib/format";
import { ZONE_BY_ID } from "@/sim/layout";
import { answers, lastAnswer, plainText, threads, useThreads, type LunaThread } from "@/sim/luna-threads";
import { twin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { stage } from "./luna-stage";
import { lunaSays, openThread } from "./luna-chat";
import { EntityChip } from "./RichText";
import { LunaMark } from "./ui";

const ago = (at: number) => formatAgo(Math.min(at, clockNow()));

/** Where a thread lives, in words. */
export function threadPlace(t: LunaThread) {
  if (t.target === "SITE") return "Whole campus";
  return t.batch ?? t.spot ?? ZONE_BY_ID[t.target as ZoneId]?.short ?? t.target;
}

/** Who closed it and when. */
export function resolvedLine(t: LunaThread) {
  if (!t.resolved) return "";
  return `${t.resolved.by === "luna" ? "Resolved by Luna" : "You resolved this"} · ${ago(t.resolved.at)}`;
}

/**
 * The head of the Ask Luna panel while a thread is open: what it is about
 * (a chip that flies there), and the check to resolve it. A resolved thread
 * says who resolved it, Luna or you, and can be reopened.
 */
export function ThreadBar({ onClose }: { onClose?: () => void } = {}) {
  const t = useThreads((s) => s.threads.find((x) => x.id === s.activeId));
  const resolve = useThreads((s) => s.resolve);
  const reopen = useThreads((s) => s.reopen);
  if (!t) return null;
  const pinned = t.target !== "SITE";
  return (
    <div className="shrink-0 border-b border-line" data-luna-thread-bar>
      <div className="flex items-center gap-2 px-4 py-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[11.5px] text-muted">
          {pinned ? <MapPin className="size-3.5 shrink-0 text-luna-ink" /> : <LunaMark className="h-[8px] w-[10px] shrink-0" />}
          <span className="shrink-0">{pinned ? "Pinned on" : "About"}</span>
          {pinned ? <EntityChip id={t.batch ?? t.target} size="sm" /> : <span className="font-medium text-ink-2">the whole campus</span>}
          {t.spot ? <span className="truncate font-mono text-[10.5px] text-faint">{t.spot}</span> : null}
        </span>
        {t.resolved ? (
          <button type="button" onClick={() => reopen(t.id)} className="flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium text-ink-2 ring-1 ring-line-2 transition ring-inset hover:bg-panel-2" title="Reopen this thread">
            <RotateCcw className="size-3" /> Reopen
          </button>
        ) : (
          <button type="button" onClick={() => resolve(t.id, "you")} className="flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-panel-2 px-2.5 text-[11.5px] font-medium text-ink-2 ring-1 ring-line transition ring-inset hover:bg-ok hover:text-white hover:ring-ok" title="Resolve: the pin leaves the twin, the thread stays in the inbox" data-luna-resolve>
            <Check className="size-3.5" strokeWidth={2.5} /> Resolve
          </button>
        )}
        {onClose ? (
          <button type="button" onClick={onClose} data-luna-close title="Close Luna's answer (the thread stays pinned)" aria-label="Close Luna's answer" className="-mr-1.5 grid size-7 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-panel-3 hover:text-ink">
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      {t.resolved ? (
        <div className="flex items-start gap-2 bg-ok-soft/60 px-4 py-2 text-[11.5px] leading-[1.45] text-ok-ink" data-luna-resolved>
          <span className="mt-[1px] grid size-4 shrink-0 place-items-center rounded-full bg-ok text-white">
            <Check className="size-2.5" strokeWidth={3} />
          </span>
          <span className="min-w-0">
            <span className="font-semibold">{resolvedLine(t)}</span>
            {t.resolved.why ? <span className="text-ok-ink/85"> — {t.resolved.why}</span> : null}
            <span className="block text-[10.5px] text-ok-ink/70">Off the twin, kept in the inbox. Ask a follow-up to reopen it.</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** One thread as a row (inbox, panel): Luna's mark, the question, where, and its state. */
export function ThreadRow({ t, onOpen, compact }: { t: LunaThread; onOpen?: () => void; compact?: boolean }) {
  const last = lastAnswer(t);
  const n = answers(t);
  const resolve = useThreads((s) => s.resolve);
  return (
    <div className="group/item relative">
      <button type="button" onClick={() => (openThread(t.id, { fly: true }), onOpen?.())} className={cn("flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left hover:bg-panel-2", t.resolved && "opacity-75 hover:opacity-100")} data-luna-thread-row={t.id}>
        <span className={cn("relative mt-0.5 shrink-0", t.resolved && "opacity-60 grayscale-[0.7]")}>
          <LunaAvatar />
          {!t.seen && !t.resolved ? <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-luna ring-2 ring-panel" aria-label="New answer" /> : null}
        </span>
        <span className="min-w-0 flex-1 pr-12">
          <span className="block truncate text-[12.5px] font-medium text-ink">{t.title}</span>
          {!compact && last ? <span className="block truncate text-[11.5px] text-muted">{plainText(last.text)}</span> : null}
          <span className="mt-0.5 flex items-center gap-1 text-[10.5px] text-faint">
            {t.target !== "SITE" ? <MapPin className="size-2.5" /> : null}
            <span className="truncate">{threadPlace(t)}</span>
            {n > 1 ? <span>· {n} answers</span> : null}
            {t.resolved ? (
              <span className={cn("flex items-center gap-0.5", t.resolved.by === "luna" ? "text-luna-ink" : "text-ok-ink")}>
                · <Check className="size-2.5" strokeWidth={3} /> {t.resolved.by === "luna" ? "Resolved by Luna" : "Resolved"}
              </span>
            ) : null}
          </span>
        </span>
        <span className="mt-0.5 shrink-0 text-[10.5px] whitespace-nowrap text-faint group-hover/item:opacity-0">{ago(t.resolved?.at ?? t.updatedAt)}</span>
      </button>
      {t.resolved ? null : (
        <button
          type="button"
          onClick={(e) => (e.stopPropagation(), resolve(t.id, "you"))}
          title="Resolve"
          aria-label={`Resolve: ${t.title}`}
          className="absolute top-1.5 right-2 flex h-6 items-center gap-1 rounded-full bg-panel px-2 text-[11px] font-medium text-ok-ink opacity-0 shadow-[0_0_0_1px_var(--color-line)] transition-opacity group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        >
          <Check className="size-3" strokeWidth={2.5} /> Resolve
        </button>
      )}
    </div>
  );
}

/** Open threads first (newest first), then resolved ones. */
export function useThreadList() {
  const all = useThreads((s) => s.threads);
  const done = (t: LunaThread) => !!lastAnswer(t);
  const open = all.filter((t) => !t.resolved && done(t)).sort((a, b) => b.updatedAt - a.updatedAt);
  const closed = all.filter((t) => t.resolved).sort((a, b) => b.resolved!.at - a.resolved!.at);
  return { open, closed };
}

/** How long a one-shot answer sits with nothing more to do before Luna closes it (ms of wall time). */
const ONE_SHOT_IDLE = 3 * 60_000;
const quietSince = new Map<string, number>();

/**
 * Luna closes threads that are done. Two cases:
 * - the recommendation the thread was about has cleared (the fix was applied and verified), and
 * - a one-shot answer about something in band, that nobody followed up on.
 * Either way she says so in the thread, and the pin leaves the twin.
 */
export function LunaThreadKeeper() {
  useEffect(() => {
    const tick = () => {
      const st = twin();
      // Looking back in time is not the moment to close things.
      if (st.viewDays !== 0) return;
      const T = threads();
      const now = performance.now();
      for (const t of T.threads) {
        if (t.resolved) {
          quietSince.delete(t.id);
          continue;
        }
        const last = t.messages[t.messages.length - 1];
        if (!last || last.role !== "luna") {
          quietSince.delete(t.id);
          continue;
        }
        const alert = t.alertId ? st.live.alerts.find((a) => a.id === t.alertId) : undefined;
        if (alert) {
          if (alert.status === "RESOLVED") {
            const why = `${alert.title.split(" — ")[0]}: the fix is verified and it's back in band.`;
            lunaSays(t.id, `**Resolved.** ${why} Closing this thread.`);
            threads().resolve(t.id, "luna", why);
          }
          continue;
        }
        // A one-shot answer: nothing attached, and nothing on the thing itself needs anyone.
        const a = st.live.assets[t.target];
        const quiet = !st.live.alerts.some((x) => x.assetId === t.target && x.status !== "RESOLVED") && (!a || (a.status !== "WATCH" && a.status !== "ALERT"));
        const reading = T.activeId === t.id && (st.rightPanel === "luna" || stage().talk);
        if (!quiet || reading) {
          quietSince.delete(t.id);
          continue;
        }
        const since = quietSince.get(t.id) ?? (quietSince.set(t.id, now), now);
        if (now - since >= ONE_SHOT_IDLE) {
          const why = t.target === "SITE" ? "Answered, with nothing left to act on." : `Answered, and nothing on ${threadPlace(t)} needs action.`;
          lunaSays(t.id, `**Resolved.** ${why} Ask again to reopen it.`);
          threads().resolve(t.id, "luna", why);
          quietSince.delete(t.id);
        }
      }
    };
    const iv = window.setInterval(tick, 2000);
    return () => window.clearInterval(iv);
  }, []);
  return null;
}

/** For scripted checks: the threads store. */
if (typeof window !== "undefined") (window as unknown as { lunaThreads?: typeof threads }).lunaThreads = threads;

/** Luna as an avatar: her mark knocked out of an amber disc, so it reads as Luna and never as a warning triangle. */
export function LunaAvatar() {
  return (
    <span className="luna-pin__avatar">
      <svg viewBox="0 0 29 24" className="h-[9px] w-[11px]" aria-hidden>
        <path fillRule="evenodd" clipRule="evenodd" d="M14.5 0L0 24H29L14.5 0ZM19.5581 18.6188H9.41826L14.5 10.2578L19.5581 18.6188Z" fill="currentColor" />
      </svg>
    </span>
  );
}
