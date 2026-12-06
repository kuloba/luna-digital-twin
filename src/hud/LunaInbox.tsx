import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Eye, PanelRightOpen, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { useComments } from "@/sim/comments";
import { ZONE_BY_ID } from "@/sim/layout";
import { PRESETS, shiftBrief } from "@/sim/luna";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { openLunaPanel } from "./dock";
import { askLuna } from "./luna-chat";
import { RichText, textLength } from "./RichText";
import { Composer, NoteItem, openNote, useMe } from "./TeamNotes";
import { LunaMark, StatusMark } from "./ui";

/**
 * Luna's inbox: one place in the header for asking Luna, what needs you
 * (alerts and things to watch) and the team's notes. Every item can be
 * handed to Luna with one click, and her answer lands at the top.
 */

type Tab = "all" | "needs" | "notes";

export function LunaInbox() {
  const role = useTwin((s) => s.role);
  const sim = useTwin((s) => s.sim);
  const chat = useTwin((s) => s.chat);
  const clearChat = useTwin((s) => s.clearChat);
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const me = useMe();
  const notes = useComments((s) => s.comments);
  const seenAt = useComments((s) => s.seenAt);
  const markSeen = useComments((s) => s.markSeen);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ top: 64, right: 16 });
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const { alerts, watch } = useMemo(() => {
    const b = shiftBrief(sim, role);
    return { alerts: b.alerts, watch: b.watch };
  }, [sim, role]);
  const unread = notes.filter((c) => c.at > seenAt && c.author !== me).length;
  const openNotes = [...notes].filter((c) => !c.resolved).sort((a, b) => b.at - a.at);
  const needs = alerts.length + watch.length;

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || drawer.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    // The drawer floats over everything (timeline included), hung from the button.
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (r) setAt({ top: r.bottom + 10, right: Math.max(12, window.innerWidth - r.right) });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    const t = window.setTimeout(() => input.current?.focus(), 160);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", place);
      window.clearTimeout(t);
      // Opening the inbox reads the notes; closing it moves the "new" line.
      markSeen();
    };
  }, [open, markSeen]);

  // Other parts of the app can open the inbox (the hero's ask bar, keyboard).
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener("luna:inbox", on);
    return () => window.removeEventListener("luna:inbox", on);
  }, []);

  // Follow Luna's answer as it types.
  const last = chat[chat.length - 1];
  useEffect(() => {
    const sc = scroller.current;
    if (sc) sc.scrollTo({ top: sc.scrollHeight, behavior: "smooth" });
  }, [chat.length, last?.shown, open]);

  const ask = (q: string) => {
    const t = q.trim();
    if (!t) return;
    askLuna(t, { open: false });
    setDraft("");
  };
  const continueInPanel = () => {
    openLunaPanel();
    setOpen(false);
  };
  const fly = (id: string) => {
    const st = twin();
    if (id === "SITE" || ZONE_BY_ID[id as ZoneId]) st.flyToZone(id as ZoneId | "SITE");
    else st.select(id, { fly: true });
  };

  const crit = alerts.some((a) => a.severity === "CRITICAL");
  const badge = alerts.length + watch.length + unread;
  const noteTarget = selectedId ?? (focus === "SITE" ? "SITE" : focus);
  const noteTargetLabel = selectedId ?? (focus === "SITE" ? "the whole campus" : ZONE_BY_ID[focus].short);

  const needsRows = (
    <>
      {alerts.map((a) => (
        <Row key={a.id} onOpen={() => (fly(a.assetId), twin().setRightPanel("brief"), setOpen(false))} onAsk={() => ask(`Why is ${a.assetId} flagged: ${a.title}?`)} lead={<StatusMark mark={a.severity === "CRITICAL" ? "crit" : "warn"} size={8} className="mt-1" />} title={a.title} sub={a.recommendation.title} tag={a.severity === "CRITICAL" ? "Needs you now" : "Needs you"} tone={a.severity === "CRITICAL" ? "crit" : "warn"} />
      ))}
      {watch.map((w) => (
        <Row key={w.assetId} onOpen={() => (fly(w.assetId), setOpen(false))} onAsk={() => ask(`What's going on with ${w.assetId} ${w.what}?`)} lead={<Eye className="mt-0.5 size-3.5 shrink-0 text-warn-ink" />} title={w.label} sub={w.detail} tag="Watch" />
      ))}
    </>
  );
  const noteRows = openNotes.map((c) => (
    <div key={c.id} className={cn("group/item relative rounded-[10px] px-2.5 py-2 hover:bg-panel-2", c.at > seenAt && c.author !== me && "bg-select-soft/40")}>
      {c.at > seenAt && c.author !== me ? <span className="absolute top-4 left-1 size-1.5 rounded-full bg-select" aria-label="New" /> : null}
      <NoteItem c={c} me={me} showTarget onOpenTarget={() => (openNote(c), setOpen(false))} />
      <AskButton onClick={() => ask(`What's the latest on ${c.target === "SITE" ? "the campus" : c.target}?`)} />
    </div>
  ));

  return (
    <div ref={ref} className="relative" data-luna-inbox>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Luna: ask, alerts and team notes${badge ? ` · ${badge}` : ""}`}
        title="Luna · ask, alerts and team notes"
        aria-expanded={open}
        data-inbox-button
        className={cn("relative flex h-9 items-center gap-2 rounded-full pr-3 pl-1.5 text-ink-2 ring-1 ring-line transition-colors ring-inset hover:bg-panel-3 hover:text-ink", open && "bg-panel-3 text-ink")}
      >
        <span className="grid size-6 place-items-center rounded-full bg-luna-soft ring-1 ring-luna-line ring-inset">
          <LunaMark className="h-[9px] w-[11px]" />
        </span>
        <span className="text-[12.5px] font-medium">Luna</span>
        {badge ? <span className={cn("flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold text-white", crit ? "bg-crit" : alerts.length ? "bg-warn" : unread ? "bg-select" : "bg-warn")}>{badge}</span> : null}
      </button>
      {createPortal(
      <AnimatePresence>
        {open ? (
          <motion.div
            ref={drawer}
            style={{ top: at.top, right: at.right, maxHeight: `calc(100vh - ${at.top + 12}px)` }}
            initial={{ opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
            data-inbox
            className="pointer-events-auto fixed z-[70] flex w-[420px] origin-top-right flex-col overflow-hidden panel"
          >
            {/* Luna: the conversation, always one keystroke away */}
            <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-2">
              <span className="grid size-8 place-items-center rounded-full bg-luna-soft ring-1 ring-luna-line ring-inset">
                <LunaMark className="h-[12px] w-[15px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-semibold text-ink">Luna</div>
                <div className="text-[11px] text-muted">{alerts.length ? `${alerts.length} need${alerts.length === 1 ? "s" : ""} you` : watch.length ? `Nothing urgent · ${watch.length} to watch` : "All clear"}{unread ? ` · ${unread} new note${unread === 1 ? "" : "s"}` : ""}</div>
              </div>
              {chat.length ? (
                <IconBtn title="Clear the conversation" onClick={clearChat}>
                  <RotateCcw className="size-3.5" />
                </IconBtn>
              ) : null}
              <IconBtn title="Continue in the side panel" onClick={continueInPanel}>
                <PanelRightOpen className="size-3.5" />
              </IconBtn>
              <IconBtn title="Close" onClick={() => setOpen(false)}>
                <X className="size-3.5" />
              </IconBtn>
            </div>
            {chat.length ? (
              <div ref={scroller} className="scroll-thin flex max-h-[min(300px,34vh)] min-h-0 shrink-0 flex-col gap-3 overflow-y-auto px-4 pt-1 pb-2">
                {chat.map((m) =>
                  m.role === "user" ? (
                    <div key={m.id} className="ml-10 self-end rounded-[12px] rounded-br-[5px] bg-solid px-3 py-1.5 text-[12.5px] leading-[1.5] text-on-solid">
                      {m.text}
                    </div>
                  ) : (
                    <div key={m.id} className="text-[12.5px] leading-[1.6] text-ink-2">
                      {m.text ? (
                        <>
                          <RichText text={m.text} shown={m.shown} chipSize="sm" />
                          {m.alertId && (m.shown ?? Infinity) >= textLength(m.text) ? (
                            <button type="button" onClick={continueInPanel} className="mt-1.5 text-[11.5px] font-medium text-luna-ink hover:underline">
                              See the recommendation →
                            </button>
                          ) : null}
                        </>
                      ) : (
                        <span className="flex items-center gap-2 py-0.5 text-[12px] text-muted">
                          <span className="flex gap-0.5">
                            <span className="typing-dot size-1.5 rounded-full bg-luna" />
                            <span className="typing-dot size-1.5 rounded-full bg-luna" />
                            <span className="typing-dot size-1.5 rounded-full bg-luna" />
                          </span>
                          Reading the twin…
                        </span>
                      )}
                    </div>
                  ),
                )}
              </div>
            ) : null}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(draft);
              }}
              className="mx-3 mb-2 flex shrink-0 items-center gap-2 rounded-full bg-panel-2 py-1 pr-1 pl-4 ring-1 ring-line ring-inset focus-within:bg-panel focus-within:ring-line-2"
            >
              <input
                ref={input}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder={chat.length ? "Ask a follow-up…" : "Ask Luna anything about the facility…"}
                aria-label="Ask Luna"
                className="h-8 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
              />
              <button type="submit" disabled={!draft.trim()} aria-label="Ask" className="grid size-8 shrink-0 place-items-center rounded-full bg-solid text-on-solid transition disabled:opacity-30">
                <ArrowUp className="size-4" />
              </button>
            </form>
            {chat.length ? null : (
              <div className="scroll-none -mt-0.5 mb-2 flex shrink-0 gap-1.5 overflow-x-auto px-3">
                {PRESETS.slice(0, 5).map((p) => (
                  <button key={p.title} type="button" onClick={() => ask(p.prompt)} className="h-7 shrink-0 rounded-full bg-panel-2 px-3 text-[11.5px] font-medium whitespace-nowrap text-ink-2 ring-1 ring-line transition ring-inset hover:bg-panel hover:text-ink">
                    {p.title}
                  </button>
                ))}
              </div>
            )}

            {/* The feed: what needs you and what the team said, each askable */}
            <div className="flex shrink-0 items-center gap-1 border-t border-line px-3 pt-2.5 pb-1.5">
              {(
                [
                  ["all", "Everything", needs + openNotes.length],
                  ["needs", "Needs you", needs],
                  ["notes", "Team notes", unread || openNotes.length],
                ] as [Tab, string, number][]
              ).map(([k, label, n]) => (
                <button key={k} type="button" onClick={() => setTab(k)} className={cn("flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors", tab === k ? "bg-solid text-on-solid" : "text-muted hover:bg-panel-2 hover:text-ink")}>
                  {label}
                  {n ? <span className={cn("font-mono text-[10px]", tab === k ? "opacity-70" : "text-faint")}>{n}</span> : null}
                </button>
              ))}
            </div>
            <div className="scroll-thin flex min-h-[120px] flex-1 flex-col gap-0.5 overflow-y-auto px-1.5 pb-2">
              {tab !== "notes" ? (
                needs ? (
                  <>
                    {tab === "all" ? <Label>Needs you</Label> : null}
                    {needsRows}
                  </>
                ) : tab === "needs" ? (
                  <div className="px-3 py-6 text-center text-[12px] text-muted">Nothing is drifting. Luna will flag anything that does.</div>
                ) : null
              ) : null}
              {tab !== "needs" ? (
                openNotes.length ? (
                  <>
                    {tab === "all" ? <Label>From the team</Label> : null}
                    {noteRows}
                  </>
                ) : (
                  <div className="px-3 py-6 text-center text-[12px] text-muted">No open notes. The team is all caught up.</div>
                )
              ) : null}
            </div>
            {tab === "notes" ? (
              <div className="shrink-0 border-t border-line p-2">
                <div className="mb-1.5 px-1 text-[10.5px] text-faint">
                  New note on <span className="font-medium text-muted">{noteTargetLabel}</span>
                  {selectedId ? null : <span> · select something to note on it</span>}
                </div>
                <Composer target={noteTarget} placeholder="Leave a note for the team…" compact />
              </div>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>,
      document.body,
      )}
    </div>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-2 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">{children}</div>;
}

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className="grid size-7 place-items-center rounded-full text-faint transition-colors hover:bg-panel-3 hover:text-ink">
      {children}
    </button>
  );
}

function AskButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      title="Ask Luna about this"
      className="absolute top-1.5 right-2 flex h-6 items-center gap-1 rounded-full bg-panel px-2 text-[11px] font-medium text-luna-ink opacity-0 shadow-[0_0_0_1px_var(--color-line)] transition-opacity group-hover/item:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
    >
      <LunaMark className="h-[7px] w-[9px]" /> Ask
    </button>
  );
}

function Row({ lead, title, sub, tag, tone, onOpen, onAsk }: { lead: ReactNode; title: string; sub: string; tag: string; tone?: "crit" | "warn"; onOpen: () => void; onAsk: () => void }) {
  return (
    <div className="group/item relative">
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left hover:bg-panel-2">
        {lead}
        <span className="min-w-0 flex-1 pr-12">
          <span className="block text-[12.5px] font-medium text-ink">{title}</span>
          <span className="block truncate text-[11.5px] text-muted">{sub}</span>
        </span>
        <span className={cn("mt-0.5 shrink-0 text-[10.5px] whitespace-nowrap group-hover/item:opacity-0", tone === "crit" ? "text-crit-ink" : tone === "warn" ? "text-warn-ink" : "text-faint")}>{tag}</span>
      </button>
      <AskButton onClick={onAsk} />
    </div>
  );
}

/** Used by the hero: open the inbox from elsewhere. */
export function openInbox() {
  window.dispatchEvent(new Event("luna:inbox"));
}

