import { AnimatePresence, motion } from "motion/react";
import { Eye, Inbox, Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { cn } from "@/lib/format";
import { useComments } from "@/sim/comments";
import { ZONE_BY_ID } from "@/sim/layout";
import { shiftBrief } from "@/sim/luna";
import { twin, useTwin } from "@/sim/store";
import { revealTwin, useStudio } from "@/studio/state";
import type { Alert, ZoneId } from "@/sim/types";
import { AlertCard, revealAlert } from "./AlertCard";
import { foldToPills, openLunaPanel, rpFold } from "./dock";
import { askLuna } from "./luna-chat";
import { Composer, NoteItem, openNote, useMe } from "./TeamNotes";
import { ThreadRow, useThreadList } from "./LunaThreads";
import { LunaMark, StatusMark } from "./ui";
import { useGraphite1 } from "./HereActivity";

/**
 * The inbox: one place in the header for what needs you (alerts and things
 * to watch) and the team's notes. It has no ask box of its own: typing to
 * Luna happens in the ⌘K box. Any item can still be handed to Luna with one
 * click, and her answer opens in the side panel.
 */

type Tab = "all" | "needs" | "luna" | "notes";
/** Graphite's top bar inbox: a sheet laid over the info panel, or a dialog centred on the window. */
export type InboxLayout = "panel" | "centre";
const LAYOUT_KEY = "luna.inbox-layout";
const savedLayout = (): InboxLayout => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "centre" ? "centre" : "panel";
  } catch {
    return "panel";
  }
};

/**
 * Whether the inbox is open, shared by every inbox button and the right panel. Where the right panel
 * is on screen, the open inbox takes the whole panel over (header, tabs and body) instead of floating
 * over it; closing it gives the panel back. Where there's no panel (Today, focus mode) it floats.
 */
interface InboxState {
  open: boolean;
  tab: Tab;
  layout: InboxLayout;
  setLayout(l: InboxLayout): void;
  /** Set by the right panel while it's mounted: unfolds it and returns how to fold it back. */
  host: (() => () => void) | null;
  restore: (() => void) | null;
  setTab(t: Tab): void;
  setHost(h: (() => () => void) | null): void;
}
export const useInbox = create<InboxState>((set) => ({
  open: false,
  tab: "all",
  layout: savedLayout(),
  setLayout: (layout) => {
    try {
      localStorage.setItem(LAYOUT_KEY, layout);
    } catch {
      /* private mode */
    }
    set({ layout });
  },
  host: null,
  restore: null,
  setTab: (tab) => set({ tab }),
  setHost: (host) => set({ host }),
}));

/** Open the inbox: in the right panel when there is one (unfolding it first), floating otherwise. */
export function showInbox() {
  const st = useInbox.getState();
  if (st.open) return;
  // Graphite keeps the top bar's inbox off the panel: it floats over it (or in the centre) instead.
  const restore = st.host && !useStudio.getState().panel && twin().skin !== "graphite" ? st.host() : null;
  useInbox.setState({ open: true, restore });
}
/**
 * Close the inbox. `back` (the X, Escape, the button again) also folds the panel back if opening the
 * inbox unfolded it; following a row leaves the panel open on what the row points at.
 */
export function closeInbox(back = false) {
  const st = useInbox.getState();
  if (!st.open) return;
  useInbox.setState({ open: false, restore: null });
  if (back) st.restore?.();
  // Opening the inbox reads the notes; closing it moves the "new" line.
  useComments.getState().markSeen();
}
function toggleInbox() {
  if (useInbox.getState().open) closeInbox(true);
  else showInbox();
}
/**
 * Granite's inbox tab and pill behave like the panel's other tabs: tapping the open one folds the
 * panel to its pills, and the same tap brings it back; tapping it while another tab is open switches.
 */
function tapInboxTab(kind: "tab" | "pill") {
  const st = twin();
  const docked = !!document.documentElement.dataset.rp;
  if (!useInbox.getState().open) return showInbox();
  if (!docked) return closeInbox(true);
  if (kind === "tab" || st.rpMode === "card") return foldToPills();
  st.setRpMode(rpFold.last);
}

/**
 * The inbox button. `compact`: an icon button with a count, for Granite, where the inbox lives in
 * the right panel (its tab row, or the folded panel's pill row) instead of the top bar.
 */
export function LunaInbox({ compact }: { compact?: "tab" | "pill" } = {}) {
  const role = useTwin((s) => s.role);
  const sim = useTwin((s) => s.live);
  const me = useMe();
  const notes = useComments((s) => s.comments);
  const seenAt = useComments((s) => s.seenAt);
  const open = useInbox((s) => s.open);
  const hosted = useInbox((s) => !!s.host);
  const g1 = useGraphite1();
  const layout = useInbox((s) => s.layout);
  const centre = g1 && layout === "centre";
  const [over, setOver] = useState<{ top: number; left: number; width: number; height: number; radius: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const drawer = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ top?: number; bottom?: number; right: number }>({ top: 64, right: 16 });
  const { alerts, watch } = useMemo(() => {
    const b = shiftBrief(sim, role);
    return { alerts: b.alerts, watch: b.watch };
  }, [sim, role]);
  const unread = notes.filter((c) => c.at > seenAt && c.author !== me).length;
  const lunaThreads = useThreadList();
  const unseenLuna = lunaThreads.open.filter((t) => !t.seen).length;
  // Only the top bar's button floats a drawer, and only where there's no panel to take over.
  // Graphite: the top bar's button always floats its own inbox, never the panel's tab.
  // On a page the panel is out of sight, so there it always floats.
  const onPage = useStudio((s) => s.panel !== null);
  const floats = open && (!hosted || g1 || onPage) && !compact;

  useLayoutEffect(() => {
    if (!floats) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      // by attribute, not the ref: while one layout swaps for another, both are briefly mounted
      if (ref.current?.contains(t) || drawer.current?.contains(t) || (t as Element).closest?.("[data-inbox]")) return;
      closeInbox();
    };
    // The drawer floats over everything (timeline included), hung from the button.
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      // Graphite, over the panel: a sheet inset in the open info panel, which dims behind it.
      const aside = g1 && !centre && !onPage ? document.querySelector<HTMLElement>('[data-tour="right-panel"]:not([data-collapsed])') : null;
      const pr = aside?.getBoundingClientRect();
      if (aside && pr && pr.width >= 280 && pr.height >= 320) {
        setOver({ top: pr.top, left: pr.left, width: pr.width, height: pr.height, radius: getComputedStyle(aside).borderRadius });
        return;
      }
      setOver(null);
      const right = Math.max(12, window.innerWidth - r.right);
      setAt(r.top > window.innerHeight / 2 ? { bottom: window.innerHeight - r.top + 10, right } : { top: r.bottom + 10, right });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("mousedown", onDoc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("resize", place);
    };
  }, [floats, g1, centre, onPage]);

  // Going somewhere else puts it away.
  useEffect(() => {
    if (!compact) closeInbox();
  }, [compact, onPage]);

  // Other parts of the app can open the inbox. One listener is enough: the top bar's button is always mounted.
  useEffect(() => {
    if (compact) return;
    const on = () => showInbox();
    window.addEventListener("luna:inbox", on);
    return () => window.removeEventListener("luna:inbox", on);
  }, [compact]);

  const crit = alerts.some((a) => a.severity === "CRITICAL");
  const badge = alerts.length + watch.length + unread + unseenLuna;

  return (
    <div ref={ref} className={cn("relative", compact === "tab" && "flex min-w-0 flex-1")} data-luna-inbox>
      {compact ? (
        <button
          type="button"
          onClick={() => tapInboxTab(compact)}
          aria-label={`Activity: alerts, Luna and team notes${badge ? ` · ${badge}` : ""}`}
          title="Activity · alerts, Luna and team notes"
          aria-pressed={open}
          data-inbox-button
          data-pill={compact === "pill" ? "" : undefined}
          data-on={compact === "pill" && open ? "" : undefined}
          className={cn(
            "relative transition-colors", compact === "pill" && "grid shrink-0 place-items-center",
            // the tab reads like the panel's Places and object tabs (place > thing > action): icon, word, count
            compact === "pill" ? "size-10 rounded-full" : "flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[6px] px-1.5 text-[12px] font-medium pointer-coarse:h-10 pointer-coarse:text-[12.5px]",
            compact === "tab" && (open ? "bg-panel-3 text-ink" : "text-muted hover:bg-panel-2 hover:text-ink"),
          )}
        >
          {compact === "tab" && open ? <span aria-hidden className="absolute inset-x-2 -bottom-[9px] h-[1.5px] rounded-full bg-place" /> : null}
          {compact === "pill" ? (
            <span data-pill-icon className="grid size-[26px] shrink-0 place-items-center rounded-full">
              <Inbox className="size-[13px]" />
            </span>
          ) : (
            <>
              <Inbox className="size-3.5 shrink-0" />
              <span className="truncate">Activity</span>
            </>
          )}
          {compact === "tab" ? (
            badge ? <span data-tab-badge className={cn("flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-semibold", crit ? "bg-crit text-on-solid" : alerts.length || !unread ? "bg-warn text-on-solid" : "bg-ink text-canvas")}>{badge}</span> : null
          ) : badge ? <span className={cn("absolute -top-0.5 -right-0.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[9.5px] font-semibold", crit ? "bg-crit text-on-solid" : alerts.length || !unread ? "bg-warn text-on-solid" : "bg-ink text-canvas")}>{badge}</span> : null}
        </button>
      ) : (
      <button
        type="button"
        onClick={toggleInbox}
        aria-label={`Inbox: alerts and team notes${badge ? ` · ${badge}` : ""}`}
        title="Inbox · alerts and team notes"
        aria-expanded={open}
        data-inbox-button
        className={cn("relative flex h-9 items-center gap-2 rounded-full pr-3 pl-2.5 text-ink-2 ring-1 ring-line transition-colors ring-inset hover:bg-panel-3 hover:text-ink", open && "bg-panel-3 text-ink")}
      >
        <Inbox className="size-4 shrink-0" />
        <span data-inbox-word className="text-[12.5px] font-medium">Inbox</span>
        {badge ? <span className={cn("flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold text-on-solid", crit ? "bg-crit" : alerts.length ? "bg-warn" : unread ? "bg-select" : "bg-warn")}>{badge}</span> : null}
      </button>
      )}
      {compact
        ? null
        : createPortal(
            <AnimatePresence>
              {floats && centre ? (
                // Graphite, centred: a dialog on the window over a faint dim, like Views and theme.
                <motion.div key="centre" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="fixed inset-0 z-[70]">
                  <div aria-hidden data-inbox-scrim className="absolute inset-0 bg-[#0f1a28]/20 backdrop-blur-[2px]" />
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
                    <motion.div
                      ref={drawer}
                      role="dialog"
                      aria-modal="true"
                      aria-label="Inbox"
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.98 }}
                      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                      data-inbox
                      data-inbox-layout="centre"
                      data-hud
                      className="pointer-events-auto flex h-[min(720px,calc(100vh-96px))] w-[min(600px,calc(100vw-48px))] flex-col overflow-hidden panel"
                    >
                      <InboxBody />
                    </motion.div>
                  </div>
                </motion.div>
              ) : floats && over ? (
                // Graphite, over the panel: the panel dims and the inbox sits inside it as a smaller sheet.
                <motion.div key="over" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="pointer-events-none fixed inset-0 z-[70]">
                  <div aria-hidden data-inbox-scrim className="absolute bg-[#0b1018]/35 backdrop-blur-[3px]" style={{ top: over.top, left: over.left, width: over.width, height: over.height, borderRadius: over.radius }} />
                  <motion.div
                    ref={drawer}
                    role="dialog"
                    aria-label="Inbox"
                    initial={{ opacity: 0, y: -8, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.985 }}
                    transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
                    data-inbox
                    data-inbox-layout="panel"
                    data-hud
                    style={{ top: over.top + 10, left: over.left + 10, width: over.width - 20, maxHeight: over.height - 20 }}
                    className="pointer-events-auto absolute flex origin-top flex-col overflow-hidden panel shadow-[0_18px_48px_-12px_rgba(0,0,0,0.55)]"
                  >
                    <InboxBody />
                  </motion.div>
                </motion.div>
              ) : floats ? (
                <motion.div
                  ref={drawer}
                  style={at.bottom !== undefined ? { bottom: at.bottom, right: at.right, maxHeight: `calc(100vh - ${at.bottom + 24}px)` } : { top: at.top, right: at.right, maxHeight: `calc(100vh - ${(at.top ?? 64) + 12}px)` }}
                  initial={{ opacity: 0, y: -6, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.985 }}
                  transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                  data-inbox
                  className="pointer-events-auto fixed z-[70] flex w-[420px] origin-top-right flex-col overflow-hidden panel"
                >
                  <InboxBody />
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )}
    </div>
  );
}

/**
 * What the inbox shows: its header (with the close X), the tabs and the feed. `inPanel`: it has the
 * whole right panel, so it takes the panel's padding and type instead of the floating drawer's.
 */
export function InboxBody({ inPanel }: { inPanel?: boolean } = {}) {
  const role = useTwin((s) => s.role);
  const sim = useTwin((s) => s.live);
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const me = useMe();
  const notes = useComments((s) => s.comments);
  const seenAt = useComments((s) => s.seenAt);
  const tab = useInbox((s) => s.tab);
  const setTab = useInbox((s) => s.setTab);
  const g1 = useGraphite1();
  const layout = useInbox((s) => s.layout);
  const setLayout = useInbox((s) => s.setLayout);
  const { alerts, watch } = useMemo(() => {
    const b = shiftBrief(sim, role);
    return { alerts: b.alerts, watch: b.watch };
  }, [sim, role]);
  const unread = notes.filter((c) => c.at > seenAt && c.author !== me).length;
  const openNotes = [...notes].filter((c) => !c.resolved).sort((a, b) => b.at - a.at);
  const needs = alerts.length + watch.length;
  // Luna's threads: open ones are pinned on the twin; resolved ones live only here.
  const lunaThreads = useThreadList();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      closeInbox(true);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const close = () => closeInbox();
  // Asking about an item hands it to Luna; her answer opens in the side panel.
  const ask = (q: string) => {
    closeInbox();
    revealTwin();
    openLunaPanel();
    askLuna(q);
  };
  const fly = (id: string) => {
    revealTwin();
    const st = twin();
    // What needs you is happening now: a twin left at another moment comes back to live to show it.
    if (st.viewDays) st.setViewDays(0);
    if (id === "SITE" || ZONE_BY_ID[id as ZoneId]) st.flyToZone(id as ZoneId | "SITE");
    else st.select(id, { fly: true });
  };
  const noteTarget = selectedId ?? (focus === "SITE" ? "SITE" : focus);
  const noteTargetLabel = selectedId ?? (focus === "SITE" ? "the whole campus" : ZONE_BY_ID[focus].short);

  // An alert row opens where the alert lives (the place's brief, or the object's inspector) with its
  // card scrolled to the top of the panel, ready to act on.
  const openAlert = (a: Alert) => {
    close();
    fly(a.assetId);
    const place = a.assetId === "SITE" || !!ZONE_BY_ID[a.assetId as ZoneId];
    twin().setRightPanel(place ? "brief" : "inspector");
    revealAlert(a.id);
  };
  const needsRows = (
    <>
      {alerts.map((a) =>
        tab === "needs" ? (
          // "Needs you" shows the whole card, Luna's recommendation and Approve included: no click to act
          <div key={a.id} className="px-1.5 pb-2">
            <AlertCard alert={a} />
          </div>
        ) : (
        <Row key={a.id} onOpen={() => openAlert(a)} onAsk={() => ask(`Why is ${a.assetId} flagged: ${a.title}?`)} lead={<StatusMark mark={a.severity === "CRITICAL" ? "crit" : "warn"} size={8} className="mt-1" />} title={a.title} sub={a.recommendation.title} tag={a.severity === "CRITICAL" ? "Needs you now" : "Needs you"} tone={a.severity === "CRITICAL" ? "crit" : "warn"} />
        ),
      )}
      {tab === "needs" && alerts.length && watch.length ? <Label>To watch</Label> : null}
      {watch.map((w) => (
        <Row key={w.assetId} onOpen={() => (close(), fly(w.assetId))} onAsk={() => ask(`What's going on with ${w.assetId} ${w.what}?`)} lead={<Eye className="mt-0.5 size-3.5 shrink-0 text-warn-ink" />} title={w.label} sub={w.detail} tag="Watch" />
      ))}
    </>
  );
  const noteRows = openNotes.map((c) => (
    <div key={c.id} className={cn("group/item relative rounded-[10px] px-2.5 py-2 hover:bg-panel-2", c.at > seenAt && c.author !== me && "bg-select-soft/40")}>
      {c.at > seenAt && c.author !== me ? <span className="absolute top-4 left-1 size-1.5 rounded-full bg-select" aria-label="New" /> : null}
      <NoteItem c={c} me={me} showTarget onOpenTarget={() => (close(), openNote(c))} />
      <AskButton onClick={() => ask(`What's the latest on ${c.target === "SITE" ? "the campus" : c.target}?`)} />
    </div>
  ));

  return (
    <>
      {/* In the panel it is a tab like Places and the object: no header of its own, the panel's crumbs and tabs stay. */}
      {inPanel ? null : (
        <>
      <div className={cn("flex shrink-0 items-center gap-2.5", inPanel ? "px-5 pt-4 pb-3" : "px-4 pt-3.5 pb-2.5")} data-inbox-head>
        <span className="grid size-8 place-items-center rounded-full bg-panel-2 text-ink-2 ring-1 ring-line ring-inset">
          <Inbox className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-ink">Inbox</div>
          <div className="text-[11px] text-muted">{alerts.length ? `${alerts.length} need${alerts.length === 1 ? "s" : ""} you` : watch.length ? `Nothing urgent · ${watch.length} to watch` : "All clear"}{unread ? ` · ${unread} new note${unread === 1 ? "" : "s"}` : ""}</div>
        </div>
        {g1 ? (
          <IconBtn title={layout === "centre" ? "Show over the info panel" : "Open in the centre"} onClick={() => setLayout(layout === "centre" ? "panel" : "centre")}>
            {layout === "centre" ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </IconBtn>
        ) : null}
        <IconBtn title="Close" onClick={() => closeInbox(true)}>
          <X className="size-3.5" />
        </IconBtn>
      </div>
        </>
      )}

      {/* The feed: what needs you and what the team said, each askable */}
      <div className={cn("flex shrink-0 items-center gap-1 overflow-x-auto", inPanel ? "px-4 pt-4 pb-2" : "border-t border-line px-3 pt-2.5 pb-1.5")} data-inbox-tabs>
        {(
          [
            ["all", "Everything", needs + lunaThreads.open.length + openNotes.length],
            ["needs", "Needs you", needs],
            ["luna", "Luna", lunaThreads.open.length],
            ["notes", "Team notes", unread || openNotes.length],
          ] as [Tab, string, number][]
        ).map(([k, label, n]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={cn("flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium whitespace-nowrap transition-colors", tab === k ? "bg-solid text-on-solid" : "text-muted hover:bg-panel-2 hover:text-ink")}>
            {label}
            {n ? <span className={cn("font-mono text-[10px]", tab === k ? "opacity-70" : "text-faint")}>{n}</span> : null}
          </button>
        ))}
      </div>
      <div className={cn("scroll-thin flex min-h-[120px] flex-1 flex-col gap-0.5 overflow-y-auto pb-2", inPanel ? "px-2.5" : "px-1.5")}>
        {tab === "all" || tab === "needs" ? (
          needs ? (
            <>
              {tab === "all" ? <Label>Needs you</Label> : null}
              {needsRows}
            </>
          ) : tab === "needs" ? (
            <div className="px-3 py-6 text-center text-[12px] text-muted">Nothing is drifting. Luna will flag anything that does.</div>
          ) : null
        ) : null}
        {tab === "all" && lunaThreads.open.length ? (
          <>
            <Label>From Luna</Label>
            {lunaThreads.open.map((t) => (
              <ThreadRow key={t.id} t={t} onOpen={close} />
            ))}
          </>
        ) : null}
        {tab === "luna" ? (
          <>
            {lunaThreads.open.length ? (
              <>
                <Label>Open · pinned on the twin</Label>
                {lunaThreads.open.map((t) => (
                  <ThreadRow key={t.id} t={t} onOpen={close} />
                ))}
              </>
            ) : (
              <div className="px-3 py-6 text-center text-[12px] text-muted">No open threads. Ask Luna about anything and her answer is pinned where it belongs.</div>
            )}
            {lunaThreads.closed.length ? (
              <>
                <Label>Resolved</Label>
                {lunaThreads.closed.map((t) => (
                  <ThreadRow key={t.id} t={t} onOpen={close} />
                ))}
              </>
            ) : null}
          </>
        ) : null}
        {tab !== "needs" && tab !== "luna" ? (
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
        <div className="shrink-0 px-3 pt-2 pb-3" data-note-foot>
          <div className="mb-2 px-1 text-[12px] text-muted">
            New note on <span className="font-semibold text-ink">{noteTargetLabel}</span>
            {selectedId ? null : <span> · select something to note on it</span>}
          </div>
          <Composer target={noteTarget} placeholder="Leave a note for the team…" compact />
        </div>
      ) : null}
    </>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <div className="px-2.5 pt-4 pb-1.5 text-[10.5px] font-medium tracking-[0.07em] text-faint uppercase first:pt-2">{children}</div>;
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
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2.5 text-left hover:bg-panel-2">
        {lead}
        <span className="min-w-0 flex-1 pr-12">
          <span className="block text-[13px] leading-[1.4] font-medium text-ink">{title}</span>
          <span className="mt-0.5 block truncate text-[12px] leading-[1.45] text-muted">{sub}</span>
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

