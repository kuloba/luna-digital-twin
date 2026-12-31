import { XrayBar } from "./Xray";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Box, Brain, ChevronUp, Eye, History, Inbox, MapPin, PanelRightClose, PanelRightOpen, RotateCcw, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn, formatAgo, formatNumber } from "@/lib/format";
import { liquidColor } from "@/lib/theme";
import { TANKS, ZONE_BY_ID } from "@/sim/layout";
import { momentBrief } from "@/sim/timetravel";
import { greeting, onDesk, PRESETS, recentlyVerified, shiftBrief, TANK_SHORT, type WatchItem } from "@/sim/luna";
import { deviation, inBand } from "@/sim/metrics";
import { twin, useTwin, useViewMode, type Sheet } from "@/sim/store";
import { useTablet } from "@/lib/hud";
import type { Alert, FeedEvent, Metric } from "@/sim/types";
import { AlertCard } from "./AlertCard";
import { TankGauge } from "./gauges";
import { Inspector } from "./Inspector";
import { ZoneBrief } from "./ZoneBrief";
import { askLuna, newConversation } from "./luna-chat";
import { unfold, useLunaPlace, useStage } from "./luna-stage";
import { ThreadBar, ThreadRow, useThreadList } from "./LunaThreads";
import { useThreads } from "@/sim/luna-threads";
import { EntityChip, RichText, textLength } from "./RichText";
import { ScanReadout } from "./looks";
import { ContextCrumbs, ContextKpis, foldToPills, PanelDock, rpFold } from "./dock";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { HereActivity, useGraphite1 } from "./HereActivity";
import { closeInbox, InboxBody, LunaInbox, showInbox, useInbox } from "./LunaInbox";
import { closeConversation, focusComposer, PanelAsk } from "./PanelAsk";
import { AnswerPage } from "./LunaPageLink";
import { LunaShortcut, PANEL_SLIDE, useChatPage } from "./LunaShortcut";
import { Eyebrow, LunaMark, Num, Section, Sparkline, StatusMark } from "./ui";
import { clockNow } from "@/lib/clock";

export function RightPanel() {
  const panel = useTwin((s) => s.rightPanel);
  const setPanel = useTwin((s) => s.setRightPanel);
  const openAlerts = useTwin((s) => s.sim.alerts.filter((a) => a.status === "OPEN" && onDesk(a, s.role)).length);
  const selectedId = useTwin((s) => s.selectedId);
  const focus = useTwin((s) => s.focus);
  const zoneAlerts = useTwin((s) => s.sim.alerts.filter((a) => a.status === "OPEN" && a.zoneId === s.focus).length);
  // Granite keeps its full-height panel (and the rail fold) at iPad and laptop widths too: no bottom sheet.
  const g2 = useGraphite2();
  const tablet = useTablet() && !g2;
  const sheet = useTwin((s) => s.sheet);
  const setSheet = useTwin((s) => s.setSheet);
  // Ember, Halo and Pulse collapse the panel upward, toward its tabs (to its card, or the tabs alone), instead of to the side strip.
  // Granite folds like Classic instead: one click sends the panel to a slim rail on the right.
  const dockLook = useDockLook() && !tablet && !g2;
  const rp = useTwin((s) => s.rpMode);
  const setRp = useTwin((s) => s.setRpMode);
  // Dock looks: Ask Luna is the composer at the panel's foot, not a tab. Her answer takes the panel's
  // page until it is closed or something else is picked.
  const merged = useDockLook();
  const chatLen = useTwin((s) => s.chat.length);
  // Atlas: Luna is over the canvas (no tab here), or here with her input at the panel's foot. Never both.
  const at = useLunaPlace();
  // Opened from her icon, the chat shows before the first question too.
  const chatPage = useChatPage((s) => s.open);
  useEffect(() => {
    if (panel !== "luna") useChatPage.setState({ open: false });
  }, [panel]);
  const view = panel === "luna" && ((merged && !chatLen && !chatPage) || at === "canvas") ? (selectedId ? "inspector" : "brief") : panel;
  useEffect(() => {
    const root = document.documentElement;
    if (dockLook) root.dataset.rp = rp;
    else delete root.dataset.rp;
  }, [dockLook, rp]);
  // On a tablet the panel is a bottom sheet: tapping a tab while it's docked low opens it.
  const collapsed = [useTwin((s) => s.panelCollapsed), useStage((s) => s.foldR)].some(Boolean) && !tablet && !dockLook;
  // Granite has no half-folded states: if a saved view or another look left one behind, open in full.
  useEffect(() => {
    if (g2 && rp !== "full") setRp("full");
  }, [g2, rp, setRp]);
  const setPanelCollapsed = useTwin((s) => s.setPanelCollapsed);
  const setCollapsed = (v: boolean) => {
    if (!v) unfold("foldR");
    setPanelCollapsed(v);
  };
  const asideRef = useRef<HTMLElement>(null);
  // Graphite: the top bar's inbox is its own overlay; the panel never grows an Inbox tab.
  const g1 = useGraphite1();
  const inbox = useInbox((s) => s.open) && !g1;
  const inboxTab = useInbox((s) => s.tab);
  const open = (p: typeof panel) => {
    // The inbox is a tab like the others: picking Places or the object switches to it.
    if (inbox) {
      closeInbox();
      setPanel(p);
      if (dockLook && rp !== "full") setRp("full");
      if (collapsed) setCollapsed(false);
      return;
    }
    // Dock looks: the open tab again folds the panel to its tabs alone (the same tap brings it back).
    if (dockLook && rp === "full" && p === panel) return foldToPills();
    setPanel(p);
    if (tablet && sheet === "peek") setSheet("half");
    if (collapsed) setCollapsed(false);
    if (dockLook && rp !== "full") setRp("full");
  };
  const badge = focus === "SITE" ? openAlerts : zoneAlerts;
  // The inbox is the panel's third tab: crumbs, chevron and tab row stay, its feed takes the body. Opening it unfolds the panel (and closing
  // it with X or Escape folds it back); picking another tab or something on the canvas gives the panel back.
  useEffect(() => {
    useInbox.getState().setHost(() => {
      const st = twin();
      const was = { rp: st.rpMode, collapsed: st.panelCollapsed, sheet: st.sheet };
      if (dockLook && was.rp !== "full") st.setRpMode("full");
      if (!tablet && !dockLook && was.collapsed) st.setPanelCollapsed(false);
      unfold("foldR");
      if (tablet && was.sheet === "peek") st.setSheet("half");
      return () => {
        const now = twin();
        if (dockLook && was.rp !== "full") now.setRpMode(was.rp);
        if (!tablet && !dockLook && was.collapsed) now.setPanelCollapsed(true);
        if (tablet && was.sheet === "peek") now.setSheet("peek");
      };
    });
    return () => useInbox.getState().setHost(null);
  }, [dockLook, tablet]);
  const seen = useRef({ panel, selectedId });
  useEffect(() => {
    if (seen.current.panel !== panel || seen.current.selectedId !== selectedId) closeInbox();
    seen.current = { panel, selectedId };
  }, [panel, selectedId]);
  if (dockLook && rp !== "full")
    return (
      <>
        <PanelDock mode={rp} badge={badge} onOpen={open} />
        {rp === "bar" ? <LunaShortcut /> : null}
      </>
    );
  // Where Luna's input is at the panel's foot and the panel folds to the strip, it slides off to the right,
  // and her icon stays behind in the corner.
  const slides = (g2 || at === "side") && !tablet;
  const framed = (aside: ReactNode) =>
    slides ? (
      <>
        <AnimatePresence initial={false}>{aside}</AnimatePresence>
        {collapsed ? <LunaShortcut /> : null}
      </>
    ) : (
      aside
    );
  if (collapsed) {
    // Folded: a slim strip the same width as the icon rail, one icon per tab.
    return framed(
      <motion.aside key="strip" {...(slides ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.2, delay: 0.16 } } : {})} data-tour="right-panel" data-collapsed data-slab className="pointer-events-auto absolute top-[72px] right-4 z-20 flex w-[46px] flex-col gap-0.5 p-1 panel slab">
        <StripButton label="Show panel" onClick={() => setCollapsed(false)}>
          <PanelRightOpen className="size-4" />
        </StripButton>
        <span aria-hidden className="mx-2 my-1 h-px bg-line" />
        <StripButton label={focus === "SITE" ? "Places" : `Places · ${ZONE_BY_ID[focus].short}`} badge={badge} onClick={() => open("brief")}>
          <MapPin className="size-4" />
        </StripButton>
        <StripButton label={selectedId ? `Inspector · ${selectedId}` : "Inspector"} onClick={() => open("inspector")}>
          <Box className={cn("size-4", selectedId && "text-select")} />
        </StripButton>
        {g2 ? (
          <StripButton label="Inbox" onClick={() => (inbox ? setCollapsed(false) : showInbox())}>
            <Inbox className={cn("size-4", inbox && "text-select")} />
          </StripButton>
        ) : null}
        {/* Dock looks: Ask Luna is the composer at the panel's foot, so this opens the panel with the caret in it. */}
        {at === "canvas" ? null : (
          <StripButton label="Ask Luna" onClick={() => (merged ? focusComposer() : open("luna"))}>
            <Brain className="size-4" />
          </StripButton>
        )}
      </motion.aside>,
    );
  }
  const foldBtn = (
    <button
      type="button"
      data-panel-fold
      onClick={() => {
        if (!dockLook) return setCollapsed(true);
        // the card rolls up out of the panel's own height
        rpFold.fromH = asideRef.current?.getBoundingClientRect().height ?? 0;
        setRp("card");
      }}
      title={dockLook ? "Collapse to the summary" : "Collapse the panel"}
      aria-label={dockLook ? "Collapse the panel to its summary" : "Collapse the panel"}
      className="grid size-7 shrink-0 place-items-center rounded-[6px] text-faint transition-colors hover:bg-panel-3 hover:text-ink"
    >
      {dockLook ? <ChevronUp className="size-4" /> : <PanelRightClose className="size-4" />}
    </button>
  );
  return framed(
    <motion.aside
      key="panel"
      {...(slides ? { initial: { x: "calc(100% + 16px)" }, animate: { x: 0 }, exit: { x: "calc(100% + 16px)" }, transition: PANEL_SLIDE } : {})}
      data-slides={slides || undefined}
      ref={asideRef}
      data-tour="right-panel"
      data-slab
      className={cn(
        "pointer-events-auto absolute z-20 flex flex-col overflow-hidden panel slab",
        tablet ? "right-3 bottom-[calc(var(--tb)+12px)] w-[400px] transition-[height] duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]" : "top-[72px] right-4 bottom-[calc(var(--tb)+16px)] w-[320px] min-[1440px]:w-[360px] 2xl:w-[392px]",
      )}
      style={tablet ? { height: sheet === "peek" ? 72 : sheet === "half" ? "min(58%, 480px)" : "calc(100% - var(--tb) - 84px)" } : undefined}
    >
      {tablet ? <SheetGrabber /> : null}
      <ScanReadout />
      {/* Dock looks: the fold sits in the panel's top right corner, across from the crumbs, so the tabs get the row. */}
      <ContextCrumbs end={dockLook || g2 ? foldBtn : undefined} />
      <div data-panel-tabs className={cn("flex items-center gap-0.5 border-b border-line px-2", tablet ? "pb-2" : "py-2")}>
        <Tab
          active={!inbox && view === "brief"}
          selected={focus !== "SITE" ? "place" : undefined}
          onClick={() => open("brief")}
          icon={<MapPin className="size-3.5" />}
          label={
            <motion.span key={focus} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="block truncate">
              {focus === "SITE" ? "Places" : ZONE_BY_ID[focus].short}
            </motion.span>
          }
          title={focus === "SITE" ? "Places: the whole site, or the zone you're in" : `Places · ${ZONE_BY_ID[focus].name}`}
          badge={badge}
        />
        <Tab active={!inbox && view === "inspector"} selected={selectedId ? "object" : undefined} onClick={() => open("inspector")} icon={<Box className="size-3.5" />} label={selectedId ? <span className="font-mono text-[11.5px]">{selectedId}</span> : "Inspector"} />
        {merged || at === "canvas" ? null : <Tab active={panel === "luna"} onClick={() => open("luna")} icon={<Brain className="size-3.5" />} label="Ask Luna" />}
        {/* The top bar opens the inbox; while it is up it shows here as the open tab. */}
        {inbox ? <LunaInbox compact="tab" /> : null}
        {tablet || dockLook || g2 ? null : foldBtn}
      </div>
      <OffLiveBanner />
      <div className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={inbox ? "inbox" : view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }} className="absolute inset-0 flex flex-col">
            {inbox ? <InboxBody inPanel /> : view === "brief" ? <Brief /> : view === "inspector" ? <Inspector /> : <AskLuna merged={merged || at === "side"} onClose={at === "side" ? newConversation : closeConversation} />}
          </motion.div>
        </AnimatePresence>
      </div>
      {(merged || at === "side") && !(inbox && inboxTab === "notes") ? <PanelAsk /> : null}
    </motion.aside>,
  );
}

/** An icon in the folded panel strip, with the same dark tooltip as the left rail (it opens leftward). */
function StripButton({ label, badge, onClick, children }: { label: string; badge?: number; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="group/tool relative flex h-9 w-full items-center justify-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink">
      {children}
      {badge ? <span className="absolute top-1 right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-crit px-1 text-[11px] leading-none font-semibold text-on-solid">{badge}</span> : null}
      <span role="tooltip" className="pointer-events-none absolute top-1/2 right-full z-10 mr-3 -translate-y-1/2 rounded-[6px] bg-solid px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid opacity-0 shadow-[0_6px_16px_-4px_rgb(15_27_42/0.4)] transition-opacity duration-100 group-hover/tool:opacity-100 group-hover/tool:delay-300">
        {label}
      </span>
    </button>
  );
}

const SHEETS: Sheet[] = ["peek", "half", "full"];

/** The sheet's handle: tap to open or dock it, drag up or down to snap a step. */
function SheetGrabber() {
  const sheet = useTwin((s) => s.sheet);
  const setSheet = useTwin((s) => s.setSheet);
  const start = useRef<number | null>(null);
  const i = SHEETS.indexOf(sheet);
  return (
    <button
      type="button"
      aria-label={sheet === "peek" ? "Open the panel" : "Dock the panel"}
      title={sheet === "peek" ? "Open the panel" : "Drag to resize · tap to dock"}
      className="flex h-[18px] w-full shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
      onPointerDown={(e) => {
        start.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (start.current === null) return;
        const dy = e.clientY - start.current;
        start.current = null;
        if (dy < -24) setSheet(SHEETS[Math.min(2, i + 1 + (dy < -220 ? 1 : 0))]);
        else if (dy > 24) setSheet(SHEETS[Math.max(0, i - 1 - (dy > 220 ? 1 : 0))]);
        else setSheet(sheet === "peek" ? "half" : "peek");
      }}
      onPointerCancel={() => (start.current = null)}
    >
      <span className="h-[5px] w-9 rounded-full bg-line-2" />
    </button>
  );
}

/** While the time bar is off live, say plainly what follows it and what doesn't. */
function OffLiveBanner() {
  const mode = useViewMode();
  const viewDays = useTwin((s) => s.viewDays);
  if (mode === "live") return null;
  const at = new Date(clockNow() + viewDays * 86_400_000);
  const day = `${at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }).replace(",", "")} ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
  const forecast = mode === "forecast";
  return (
    <div className={cn("flex items-start gap-2.5 border-b px-3 py-2.5", forecast ? "border-select-line bg-select-soft" : "border-hist-line bg-hist-soft")}>
      <span className={cn("mt-px flex size-6 shrink-0 items-center justify-center rounded-[5px] text-on-solid", forecast ? "bg-select" : "bg-hist")}>
        {forecast ? <TrendingUp className="size-3.5" /> : <History className="size-3.5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn("text-[12px] font-semibold", forecast ? "text-select-ink" : "text-hist-ink")}>
          {forecast ? "Forecast" : "Replay"} · {day}
        </div>
        <div className="mt-0.5 text-[11px] leading-[1.4] text-ink-2">{forecast ? "Everything on screen is projected for this moment: crop, climate, tanks, alerts and KPIs." : "Everything on screen is replayed from this moment: crop, climate, tanks, alerts, robots and KPIs."}</div>
      </div>
    </div>
  );
}

/**
 * A panel tab. `selected` says its subject is selected on the canvas, and the tab wears the
 * same colour as the outline there: "place" (the zone you're in) a medium grey, "object"
 * (the thing you picked) the selection blue. While open it carries that line under it.
 */
function Tab({ active, selected, onClick, icon, label, badge, title }: { active: boolean; selected?: "place" | "object"; onClick: () => void; icon: ReactNode; label: ReactNode; badge?: number; title?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      className={cn("relative flex h-8 min-w-0 flex-1 [&>svg]:shrink-0 items-center justify-center gap-1.5 rounded-[6px] px-1.5 text-[12px] font-medium transition-colors pointer-coarse:h-10 pointer-coarse:text-[12.5px]", active ? "bg-panel-3 text-ink" : "text-muted hover:bg-panel-2 hover:text-ink", selected === "object" && "[&>svg]:text-select")}
    >
      {active && selected ? <span aria-hidden className={cn("absolute inset-x-2 -bottom-[9px] rounded-full", selected === "object" ? "h-[2px] bg-select" : "h-[1.5px] bg-place")} /> : null}
      {icon}
      <span className="truncate">{label}</span>
      {/* The count sits on the tab's corner, so it never takes width from the label. */}
      {badge ? <span className="absolute -top-1 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-crit px-1 font-mono text-[11px] leading-none font-semibold text-on-solid ring-2 ring-panel">{badge}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Brief                                                              */
/* ------------------------------------------------------------------ */

function Brief() {
  const focus = useTwin((s) => s.focus);
  // Moving between places slides the brief over, so the change is noticed.
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={focus} initial={{ opacity: 0, x: focus === "SITE" ? -14 : 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: focus === "SITE" ? 14 : -14 }} transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }} className="flex min-h-0 flex-1 flex-col">
        {focus !== "SITE" ? <ZoneBrief zone={focus} /> : <SiteBrief />}
        {/* A place in focus: ghost or isolate it like an object. */}
        {focus !== "SITE" ? <XrayBar /> : null}
      </motion.div>
    </AnimatePresence>
  );
}

function SiteBrief() {
  const role = useTwin((s) => s.role);
  const operator = useTwin((s) => s.operator);
  const sim = useTwin((s) => s.sim);
  const brief = useMemo(() => shiftBrief(sim, role), [sim, role]);
  const viewDays = useTwin((s) => s.viewDays);
  const offLive = useViewMode() !== "live";
  const moment = useMemo(() => (offLive ? momentBrief(sim, twin().live, viewDays, clockNow()) : undefined), [offLive, sim, viewDays]);
  const now = clockNow();
  // Cards are the alerts on this role's desk; the brief names the rest in one line.
  const cards = (moment ? sim.alerts : sim.alerts.filter((a) => onDesk(a, role) && (a.status !== "RESOLVED" || recentlyVerified(a, now)))).sort((a, b) => rank(a) - rank(b));
  const first = operator.split(" ")[0];
  // Granite leads with the brief, as in Classic; the KPI block follows it.
  const g2 = useGraphite2();
  const g1 = useGraphite1();
  return (
    <div className="scroll-thin flex-1 overflow-y-auto pb-6">
      {g2 ? null : <ContextKpis scope="place" />}
      <div className="px-5 pt-5">
      {moment ? (
        <>
          <Eyebrow>
            {moment.view === "history" ? "Replay" : "Forecast"} · {moment.time}
          </Eyebrow>
          <h2 className="mt-2 font-display text-[28px] leading-[1.1] text-ink">{moment.day}.</h2>
          <p className="mt-3 text-[14px] leading-[1.55] font-medium text-ink-2">
            <RichText text={moment.headline} />
          </p>
        </>
      ) : (
        <>
          <Eyebrow>
            Shift brief · {new Date(clockNow()).toLocaleDateString("en-GB", { weekday: "long" })} {new Date(clockNow()).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })}
          </Eyebrow>
          <h2 className="mt-2 font-display text-[28px] leading-[1.1] text-ink">
            {greeting()}, {first}.
          </h2>
          <p className="mt-3 text-[14px] leading-[1.55] font-medium text-ink-2">
            <RichText text={brief.headline} />
          </p>
        </>
      )}
      <ul className="mt-4 flex flex-col gap-3">
        {(moment ? moment.lines : brief.lines).map((l, i) => (
          <li key={i} className="flex gap-3 text-[13px] leading-[1.65] text-muted">
            <span className="mt-[9.5px] size-1 shrink-0 rounded-full bg-[#b6c2ce]" />
            <span>
              <RichText text={l} chipSize="sm" />
            </span>
          </li>
        ))}
      </ul>
      {g2 ? (
        <div className="-mx-5 mt-3">
          <ContextKpis scope="place" />
        </div>
      ) : null}

      {cards.length ? (
        <Section title={moment ? (moment.view === "history" ? `Alerts that day · ${cards.length}` : `Coming up · ${cards.length}`) : needsTitle(cards)} className="mt-8">
          <div className="flex flex-col gap-2.5">
            <AnimatePresence initial={false}>
              {cards.map((a) => (
                <motion.div key={a.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22 }}>
                  <AlertCard alert={a} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </Section>
      ) : null}

      {brief.watch.length && !moment ? (
        <Section title={`To watch · ${brief.watch.length}`} className="mt-8">
          <WatchRows items={brief.watch} />
        </Section>
      ) : null}

      {/* Graphite: the campus's own notes and Luna threads (the top bar's inbox has everything) */}
      {g1 ? <HereActivity match={isSite} target="SITE" label="the campus" className="mt-8" /> : null}

      <Section title="Climate" action={<span className="font-mono text-[11px] text-faint">{moment ? `${moment.view === "history" ? "recorded" : "forecast"} · ${moment.time}` : "live · 1 Hz"}</span>} className="mt-8">
        <ClimateTable />
      </Section>

      <Section title="Tanks and fertigation" action={<button type="button" onClick={() => twin().flyToZone("UTIL")} className="text-[11px] font-medium text-luna-ink hover:underline">View yard →</button>} className="mt-8">
        <TankRow />
      </Section>

      <Section title={moment ? (moment.view === "history" ? "Log · that day" : "Planned") : "Live feed"} className="mt-8">
        <Feed />
      </Section>
      </div>
    </div>
  );
}

/** Drifting but not yet an alert: one row each, click to fly there. */
export function WatchRows({ items, onPick }: { items: WatchItem[]; onPick?: () => void }) {
  return (
    <div className="overflow-hidden rounded-[8px] ring-1 ring-line ring-inset">
      {items.map((w) => (
        <button
          key={w.assetId}
          type="button"
          onClick={() => (twin().select(w.assetId, { fly: true }), onPick?.())}
          onMouseEnter={() => twin().hover(w.assetId)}
          onMouseLeave={() => twin().hover(undefined)}
          className="flex w-full items-center gap-2.5 border-t border-line px-2.5 py-2 text-left transition-colors first:border-t-0 hover:bg-panel-2"
        >
          <Eye className="size-3.5 shrink-0 text-warn-ink" />
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-medium text-ink">{w.label}</span>
            <span className="block truncate text-[11px] text-muted">{w.detail}</span>
          </span>
          <span className="shrink-0 rounded-full bg-warn-soft px-1.5 py-px text-[11px] font-medium text-luna-ink ring-1 ring-warn-line ring-inset">Watch</span>
        </button>
      ))}
    </div>
  );
}

const isSite = (t: string) => t === "SITE";
const rank = (a: Alert) => (a.status === "OPEN" ? (a.severity === "CRITICAL" ? 0 : 1) : a.status === "RESOLVING" ? 2 : 3);

/* ------------------------------------------------------------------ */
/* Climate table + tanks + feed                                       */
/* ------------------------------------------------------------------ */

const CLIMATE = ["V1", "V2", "G1", "G2", "G3", "CR-1", "CR-2"];

function ClimateTable() {
  return (
    <div className="overflow-hidden rounded-[8px] ring-1 ring-line ring-inset">
      <div className="grid grid-cols-[1fr_58px_50px_56px_58px] items-center gap-1 bg-panel-2 px-2.5 py-1.5 text-[11px] font-medium text-muted">
        <span>Space</span>
        <span className="text-right">°C</span>
        <span className="text-right">RH %</span>
        <span className="text-right">VPD</span>
        <span className="text-right">Trend</span>
      </div>
      {CLIMATE.map((id) => (
        <ClimateRow key={id} id={id} />
      ))}
    </div>
  );
}

function ClimateRow({ id }: { id: string }) {
  const a = useTwin((s) => s.sim.assets[id]);
  const selected = useTwin((s) => s.selectedId === id);
  if (!a) return null;
  const t = a.metrics.temp!;
  const rh = a.metrics.rh!;
  const vpd = a.metrics.vpd;
  const lead = vpd ?? t;
  const tone = (m?: Metric) => (!m || inBand(m) ? "text-ink" : deviation(m) > 0.35 ? "text-crit" : "text-warn-ink");
  const bad = [t, rh, vpd].some((m) => m && !inBand(m));
  return (
    <button
      type="button"
      onClick={() => twin().select(id, { fly: true })}
      onMouseEnter={() => twin().hover(id)}
      onMouseLeave={() => twin().hover(undefined)}
      className={cn("grid w-full grid-cols-[1fr_58px_50px_56px_58px] items-center gap-1 border-t border-line px-2.5 py-1.5 text-left transition-colors hover:bg-panel-2", selected && "bg-select-soft/70")}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <StatusMark mark={bad ? "warn" : "ok"} size={7} />
        <span className="font-mono text-[11px] font-medium text-ink">{id}</span>
        <span className="truncate text-[11px] text-faint">{a.kind === "COLD_ROOM" ? "cold" : a.kind === "ROOM" ? "vertical" : a.id === "G3" ? "cucumber" : "tomato"}</span>
      </span>
      <Num value={t.value} digits={1} className={cn("text-right font-mono text-[11.5px]", tone(t))} />
      <Num value={rh.value} digits={0} className={cn("text-right font-mono text-[11.5px]", tone(rh))} />
      {vpd ? <Num value={vpd.value} digits={2} className={cn("text-right font-mono text-[11.5px]", tone(vpd))} /> : <span className="text-right font-mono text-[11px] text-faint">—</span>}
      <span className="flex justify-end">
        <Sparkline data={lead.history.slice(-30)} band={[lead.low, lead.high]} color={inBand(lead) ? "#4f6d8f" : "#d98a0b"} width={50} height={16} fill={false} />
      </span>
    </button>
  );
}


function TankRow() {
  return (
    <div className="grid grid-cols-4 gap-1 rounded-[8px] bg-panel-2 px-2 pt-2.5 pb-2">
      {TANKS.map((t) => (
        <TankCell key={t.id} id={t.id} role={t.role} />
      ))}
    </div>
  );
}

export function TankCell({ id, role }: { id: string; role: string }) {
  const level = useTwin((s) => s.sim.assets[id]?.metrics.level);
  const days = useTwin((s) => s.sim.assets[id]?.detail?.daysLeft as number | undefined);
  const watch = useTwin((s) => s.sim.assets[id]?.status === "WATCH");
  const selected = useTwin((s) => s.selectedId === id);
  if (!level) return null;
  return (
    <button
      type="button"
      title={`${TANK_SHORT[id] ?? id} · ${formatNumber(level.value)} % full${days ? ` · about ${formatNumber(days, 1)} days at today's draw` : ""}`}
      onClick={() => twin().select(id, { fly: true })}
      onMouseEnter={() => twin().hover(id)}
      onMouseLeave={() => twin().hover(undefined)}
      className={cn("flex min-w-0 flex-col items-center gap-1 rounded-[6px] px-0.5 py-1 whitespace-nowrap transition-colors hover:bg-panel", selected && "bg-select-soft ring-1 ring-select")}
    >
      <TankGauge level={level.value} color={liquidColor[role]} low={role === "drain" ? undefined : level.low} warn={watch} width={28} height={46} />
      <span className="text-[11px] leading-none font-medium text-ink-2">{TANK_SHORT[id]}</span>
      {/* Both figures, each with its unit: fill in percent, and days of stock left where the sim gives it. */}
      <span className={cn("font-mono text-[11px] leading-none tabular", watch ? "text-warn-ink" : "text-faint")}>{formatNumber(level.value)} %</span>
      {days ? <span className={cn("font-mono text-[11px] leading-none tabular", watch ? "text-warn-ink" : "text-faint")}>{formatNumber(days, 1)} d</span> : null}
    </button>
  );
}

const toneDot: Record<FeedEvent["tone"], string> = { info: "#3f7fd6", positive: "#2f9e5b", warning: "#e59b1a", critical: "#dc4a3d" };

export function Feed({ filter, empty = "Quiet so far." }: { filter?: (e: FeedEvent) => boolean; empty?: string } = {}) {
  const all = useTwin((s) => s.sim.feed);
  const feed = filter ? all.filter(filter) : all;
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);
  if (!feed.length) return <div className="text-[12px] text-faint">{empty}</div>;
  return (
    <ol className="relative flex flex-col">
      <span className="absolute top-2 bottom-2 left-[3.5px] w-px bg-line" />
      {feed.slice(0, 14).map((e) => (
        <li key={e.id} className="relative flex animate-rise gap-2.5 py-1.5">
          <span className="relative mt-[5px] size-2 shrink-0 rounded-full ring-2 ring-panel" style={{ background: toneDot[e.tone] }} />
          <div className="min-w-0 flex-1 text-[12px] leading-[1.45] text-ink-2">
            {e.assetId ? <EntityChip id={e.assetId} size="sm" className="mr-1" /> : null}
            {e.text}
          </div>
          <span className="shrink-0 pt-0.5 font-mono text-[11px] text-faint">{formatAgo(e.at)}</span>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ */
/* Ask Luna                                                           */
/* ------------------------------------------------------------------ */

function AskLuna({ merged = false, onClose }: { merged?: boolean; onClose: () => void }) {
  const chat = useTwin((s) => s.chat);
  const alerts = useTwin((s) => s.sim.alerts);
  const activeThread = useThreads((s) => s.activeId);
  const { open: openThreads } = useThreadList();
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const question = useRef<HTMLDivElement>(null);
  const last = chat[chat.length - 1];
  const lastQuestionId = [...chat].reverse().find((m) => m.role === "user")?.id;
  // Follow the answer as it reveals, but never scroll the question out of
  // view: a long answer stays pinned at its question, so the "why" is read first.
  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    const bottom = sc.scrollHeight - sc.clientHeight;
    const q = question.current;
    const top = q ? q.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 12 : bottom;
    sc.scrollTo({ top: Math.max(0, Math.min(bottom, top)), behavior: "smooth" });
  }, [chat.length, last?.shown, last?.text]);
  const send = (text: string) => {
    const t = text.trim();
    if (!t) return;
    // The box under a conversation carries that thread on.
    askLuna(t, { followUp: true });
    setDraft("");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {activeThread ? <ThreadBar onClose={merged ? onClose : undefined} /> : null}
      <div ref={scroller} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-3">
        {chat.length === 0 ? (
          <div>
            <div className="flex size-10 items-center justify-center rounded-[8px] bg-luna-soft ring-1 ring-luna-line ring-inset">
              <LunaMark className="h-[18px] w-[22px]" />
            </div>
            <h2 className="mt-3 font-display text-[25px] leading-[1.12] text-ink">Ask about anything in the facility.</h2>
            <p className="mt-2.5 text-[13px] leading-[1.65] text-muted">Luna answers from the live twin — sensors, robots, batches and what the cameras see — and cites what it looked at. Tap a chip in any answer to fly there.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {PRESETS.slice(0, 8).map((p) => (
                <button key={p.title} type="button" onClick={() => send(p.prompt)} className="flex flex-col items-start gap-0.5 rounded-[8px] bg-panel-2 px-3 py-2.5 text-left ring-1 ring-line transition ring-inset hover:bg-panel hover:ring-line-2">
                  <span className="text-[12px] font-medium text-ink">{p.title}</span>
                  <span className="line-clamp-2 text-[11px] leading-[1.35] text-muted">{p.prompt}</span>
                </button>
              ))}
            </div>
            {openThreads.length ? (
              <div className="mt-8" data-luna-open-threads>
                <div className="mb-1 text-[11px] font-medium text-muted">Open threads · pinned on the twin</div>
                <div className="-mx-2.5 flex flex-col gap-0.5">
                  {openThreads.slice(0, 5).map((t) => (
                    <ThreadRow key={t.id} t={t} compact />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {chat.map((m) =>
              m.system ? (
                <div key={m.id} className="flex items-start gap-2 rounded-[8px] bg-panel-2 px-2.5 py-2 text-[11.5px] leading-[1.5] text-ink-2 ring-1 ring-line ring-inset" data-luna-system>
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full bg-luna-soft ring-1 ring-luna-line ring-inset">
                    <LunaMark className="h-[6px] w-[8px]" />
                  </span>
                  <RichText text={m.text} />
                </div>
              ) : m.role === "user" ? (
                <div key={m.id} ref={m.id === lastQuestionId ? question : undefined} className="ml-10 self-end rounded-[9px] rounded-br-[5px] bg-solid px-3.5 py-2.5 text-[13px] leading-[1.55] text-on-solid">
                  {m.text}
                </div>
              ) : (
                <div key={m.id} className="flex gap-2.5">
                  <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-luna-soft ring-1 ring-luna-line ring-inset">
                    <LunaMark className="h-[10px] w-[12px]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {m.text ? (
                      <div className="text-[13px] leading-[1.7] text-ink-2">
                        <RichText text={m.text} shown={m.shown} />
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 py-1 text-[12px] text-muted">
                        <span className="flex gap-0.5">
                          <span className="typing-dot size-1.5 rounded-full bg-luna" />
                          <span className="typing-dot size-1.5 rounded-full bg-luna" />
                          <span className="typing-dot size-1.5 rounded-full bg-luna" />
                        </span>
                        Reading the twin…
                      </div>
                    )}
                    {m.alertId && m.text && (m.shown ?? Infinity) >= textLength(m.text) ? <ChatAlert id={m.alertId} alerts={alerts} /> : null}
                    <AnswerPage m={m} />
                  </div>
                </div>
              ),
            )}
          </div>
        )}
      </div>
      {merged ? null : (
      <div className="border-t border-line px-3 pt-2.5 pb-3">
        {chat.length ? (
          <div className="scroll-thin -mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 pb-1">
            {PRESETS.map((p) => (
              <button key={p.title} type="button" onClick={() => send(p.prompt)} className="h-6 shrink-0 rounded-full bg-panel-2 px-2.5 text-[11px] font-medium whitespace-nowrap text-ink-2 ring-1 ring-line transition ring-inset hover:bg-panel hover:ring-line-2">
                {p.title}
              </button>
            ))}
          </div>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="flex items-center gap-2 rounded-[8px] bg-panel-2 py-1.5 pr-1.5 pl-3 ring-1 ring-line ring-inset focus-within:bg-panel focus-within:ring-line-2"
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={chat.length ? "Ask a follow-up…" : "Ask Luna about a batch, room, row or robot…"}
            className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint"
            data-luna-input
          />
          {chat.length ? (
            <button type="button" title="New conversation (this thread stays pinned)" onClick={newConversation} className="flex size-7 items-center justify-center rounded-[6px] text-faint hover:bg-panel-3 hover:text-ink">
              <RotateCcw className="size-3.5" />
            </button>
          ) : null}
          <button type="submit" disabled={!draft.trim()} className="flex size-7 items-center justify-center rounded-[6px] bg-solid text-on-solid transition disabled:bg-line-2">
            <ArrowUp className="size-4" />
          </button>
        </form>
      </div>
      )}
    </div>
  );
}

function ChatAlert({ id, alerts }: { id: string; alerts: Alert[] }) {
  const a = alerts.find((x) => x.id === id);
  if (!a) return null;
  return (
    <div className="mt-2.5 animate-rise">
      <AlertCard alert={a} compact />
    </div>
  );
}

function needsTitle(cards: { status: string }[]) {
  const open = cards.filter((c) => c.status === "OPEN").length;
  const verifying = cards.filter((c) => c.status === "RESOLVING").length;
  return `Needs you · ${open}${verifying ? ` · ${verifying} verifying` : ""}`;
}
