import { AnimatePresence, motion } from "motion/react";
import { Bell, Check, ChevronDown, Map as MapIcon, Menu, Brain, Palette, Play, RotateCcw, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LunaInbox } from "./LunaInbox";
import { ShiftChip } from "./looks";
import { LooksButton } from "./LooksMenu";
import { cn } from "@/lib/format";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, useViewMode, type Role } from "@/sim/store";
import { AskBar } from "./AskBar";
import { Kbd, LunaMark } from "./ui";
import { clockNow } from "@/lib/clock";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { openAsk } from "./CommandSearch";
import { NAV_W } from "@/lib/hud";
import { useViews } from "@/sim/views";
import { SITES, useBarrie } from "@/barrie/store";
import { ROWS as BARRIE_ROWS } from "@/barrie/spec";
import { flyToRow } from "./BarriePanel";
import { Building2, Search, Sprout } from "lucide-react";
import { StudioTabs } from "./Studio";
import { useStudio, type Panel } from "@/studio/state";
import { PAGES } from "@/studio/registry";
import { lateTasks, useOps } from "@/studio/ops";
import { SENSOR_COUNT } from "@/sim/climate-field";
import { TopMoment } from "./TimeScrubber";

/* Hamburger + left nav panel. The panel pushes into the view rather than
   floating over it: the whole app (canvas, HUD and camera framing) slides
   right and narrows to make room (src/index.css [data-nav]). The twin is the
   live view; the other destinations route into the panels that already
   exist, and the planning modules are listed as part of the roadmap. */
function NavMenu() {
  const [open, setOpen] = useState(false);
  const st = useTwin;
  const openAlerts = useTwin((s) => s.sim.alerts.filter((a) => a.status === "OPEN").length);
  const tourActive = useTwin((s) => s.tour.active);
  const role = useTwin((s) => s.role);
  // Studio and Atlas: a tighter nav (no Sites group, pages two-up, 32px rows) that fits 960 high without scrolling.
  const compact = useTwin((s) => s.skin === "studio" || s.skin === "atlas");
  // Counts on two pages only: late tasks (due and still to do on the demo clock) and open incidents.
  const late = useOps((s) => lateTasks(clockNow(), s.tasks).length);
  const openPanel = useStudio((s) => s.panel);
  const countFor = (id: string) => (id === "tasks" ? late : id === "incidents" ? openAlerts : 0);
  // Granite keeps the top bar bare: who you're viewing as, and Views, live in here.
  const g2 = useGraphite2();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  useNavPush(open);
  // The panel stays open while you move around; it closes from its X, the hamburger or Esc.
  const go = (fn: () => void) => () => fn();
  // Opening a page puts the nav away, as Reports always has.
  const openPage = (id: Panel) => {
    setOpen(false);
    useStudio.getState().open(id);
  };
  const s = () => st.getState();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        data-nav-toggle
        className="flex size-9 shrink-0 items-center justify-center rounded-[7px] text-ink transition-colors hover:bg-panel-3"
      >
        <Menu className="size-[19px]" strokeWidth={1.9} />
      </button>
      {createPortal(
      <AnimatePresence>
        {open ? (
          <>
            <motion.nav
              key="drawer"
              data-nav-panel
              initial={{ x: -NAV_W }}
              animate={{ x: 0 }}
              exit={{ x: -NAV_W }}
              transition={{ duration: NAV_PUSH_S, ease: NAV_EASE }}
              aria-label="Main"
              className="fixed top-0 bottom-0 left-0 z-50 flex w-[var(--nav-panel-w)] flex-col overflow-hidden border-r border-line bg-panel"
            >
              <div className="flex h-14 items-center gap-2.5 border-b border-line px-4">
                <LunaMark className="h-[22px] w-[27px]" />
                <span className="text-[14px] font-semibold tracking-[0.12em] text-ink">LUNA</span>
                <span className="ml-1 rounded-full bg-panel-2 px-1.5 py-0.5 text-[9.5px] font-medium tracking-[0.06em] text-muted uppercase ring-1 ring-line-2 ring-inset">Concept</span>
                <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation" className="ml-auto flex size-8 items-center justify-center rounded-[6px] text-muted hover:bg-panel-3 hover:text-ink">
                  <X className="size-4" />
                </button>
              </div>
              <div className="scroll-thin flex-1 overflow-y-auto p-2">
                {/* Studio and Atlas already have the site switcher in the bar, so the nav leaves the sites out. */}
                {compact ? null : (
                  <NavGroup label="Sites">
                    {SITES.map((st) => (
                      <NavItem key={st.id} icon={st.id === "kent" ? <Building2 /> : <Sprout />} label={st.name} sub={st.sub} active={useBarrie.getState().site === st.id} onClick={go(() => useBarrie.getState().setSite(st.id))} />
                    ))}
                  </NavGroup>
                )}
                <NavGroup label="Operate" compact={compact}>
                  <NavItem icon={<Sparkles />} label="Today" sub="Kent · brief and today's decisions" kbd="E" active={s().exec} onClick={go(() => s().setExec(true))} />
                  <NavItem icon={<MapIcon />} label="Digital twin" sub="Kent CEA Campus · live" active={!s().exec} onClick={go(() => (s().exec ? s().land("SITE") : s().flyToZone("SITE")))} />
                  <NavItem icon={<Bell />} label="Alerts" sub="Morning brief and actions" badge={openAlerts} onClick={go(() => s().setRightPanel("brief"))} />
                  <NavItem icon={<Brain />} label="Ask Luna or find" sub="Questions, batches, rows, sensors" kbd="/" onClick={go(() => openAsk())} />
                </NavGroup>
                {g2 ? (
                  <NavGroup label="Viewing as">
                    {PEOPLE.map((p) => (
                      <NavItem key={p.role} icon={<Avatar name={p.name} size="sm" />} bare label={p.title} sub={`${p.name} · ${p.blurb}`} active={p.role === role} check={p.role === role} onClick={go(() => s().setRole(p.role))} />
                    ))}
                  </NavGroup>
                ) : null}
                {/* Workspace pages open in the Studio modal; each row is labelled once, its sub is the tooltip. */}
                {(["Grow", "Run"] as const).map((group) => (
                  <NavGroup key={group} label={group} compact={compact} grid={compact}>
                    {PAGES.filter((p) => p.group === group).map((p) => (
                      <NavRow key={p.id} label={p.label} sub={p.sub} active={openPanel === p.id} count={countFor(p.id)} compact={compact} onClick={go(() => openPage(p.id))} />
                    ))}
                  </NavGroup>
                ))}
                <NavGroup label="Plan" compact={compact} grid={compact}>
                  <NavRow label="Reports and plans" sub="Shift, week, climate, pick plan" active={openPanel === "reports"} compact={compact} onClick={go(() => openPage("reports"))} />
                  <NavRow label="Compare" sub="Benchmark rooms, compartments, batches" active={openPanel === "compare"} compact={compact} onClick={go(() => openPage("compare"))} />
                  {PAGES.filter((p) => p.group === "Plan").map((p) => (
                    <NavRow key={p.id} label={p.label} sub={p.sub} active={openPanel === p.id} count={countFor(p.id)} compact={compact} onClick={go(() => openPage(p.id))} />
                  ))}
                </NavGroup>
                <NavGroup label="Workspace" compact={compact} grid={compact && !g2}>
                  {g2 ? <NavItem icon={<Palette />} label="Views and theme" sub="Today, Cockpit, saved views, looks" onClick={go(() => useViews.getState().setOpen(true))} /> : null}
                  {PAGES.filter((p) => p.group === "Workspace").map((p) => (
                    <NavRow key={p.id} label={p.label} sub={p.sub} active={openPanel === p.id} count={countFor(p.id)} compact={compact} onClick={go(() => openPage(p.id))} />
                  ))}
                </NavGroup>
              </div>
              <div className="flex flex-col gap-1 border-t border-line p-2">
                {compact ? <ViewingAs /> : null}
                {compact ? (
                  <>
                    <NavRow label={tourActive ? "Exit guided demo" : "Guided demo"} sub="Thirteen steps, about two minutes" compact onClick={go(() => s().setTour({ active: !tourActive, step: 0 }))} />
                    <NavRow label="Reset demo" sub="Restart the simulation" compact onClick={go(() => s().reset())} />
                  </>
                ) : (
                  <>
                    <NavItem icon={<Play className="fill-current" />} label={tourActive ? "Exit guided demo" : "Guided demo"} sub={tourActive ? undefined : "Thirteen steps, about two minutes"} onClick={go(() => s().setTour({ active: !tourActive, step: 0 }))} />
                    <NavItem icon={<RotateCcw />} label="Reset demo" sub="Restart the simulation" onClick={go(() => s().reset())} />
                  </>
                )}
              </div>
            </motion.nav>
          </>
        ) : null}
      </AnimatePresence>,
      document.body,
      )}
    </>
  );
}

/** Seconds and easing of the push (the app's slide in src/index.css matches). */
const NAV_PUSH_S = 0.34;
const NAV_EASE = [0.32, 0.72, 0, 1] as const;

/**
 * Pushes the app over while the nav panel is open: sets [data-nav] on the root
 * (the CSS slides and narrows [data-app]) and fires resize on each frame of the
 * slide, so the canvas, the camera framing and the measured HUD (ask line,
 * hero) follow it smoothly rather than jumping at the end.
 */
function useNavPush(open: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.nav = "";
    else delete root.dataset.nav;
    let raf = 0;
    const end = performance.now() + NAV_PUSH_S * 1000 + 80;
    const tick = () => {
      window.dispatchEvent(new Event("resize"));
      if (performance.now() < end) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [open]);
  useEffect(() => () => void delete document.documentElement.dataset.nav, []);
}

function NavGroup({ label, children, compact, grid }: { label: string; children: React.ReactNode; compact?: boolean; grid?: boolean }) {
  return (
    <div className={cn("not-first:border-t not-first:border-line", compact ? "pb-1 not-first:pt-1.5" : "pb-2 not-first:pt-2")}>
      <div className={cn("px-2.5 text-[10px] font-medium tracking-[0.06em] text-faint uppercase", compact ? "pt-0.5 pb-1" : "pt-1 pb-1.5")}>{label}</div>
      <div className={grid ? "grid grid-cols-2 gap-x-0.5 gap-y-0.5" : "flex flex-col gap-0.5"}>{children}</div>
    </div>
  );
}

function NavItem({ icon, label, sub, active, badge, kbd, bare, check, onClick }: { icon: React.ReactNode; label: string; sub?: string; active?: boolean; badge?: number; kbd?: string; bare?: boolean; check?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left transition-colors hover:bg-panel-3", active && "bg-panel-3")}>
      {bare ? <span className="flex size-7 shrink-0 items-center justify-center">{icon}</span> : <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-[6px] [&>svg]:size-[15px]", active ? "bg-solid text-on-solid" : "bg-panel-2 text-muted ring-1 ring-line-2 ring-inset")}>{icon}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[12.5px] font-medium text-ink">{label}</span>
        {sub ? <span className="truncate text-[11px] text-muted">{sub}</span> : null}
      </span>
      {badge ? <span className="flex size-5 items-center justify-center rounded-full bg-warn-soft font-mono text-[10px] text-luna-ink ring-1 ring-warn-line">{badge}</span> : null}
      {kbd ? <Kbd>{kbd}</Kbd> : null}
      {check ? <Check className="size-3.5 text-luna-ink" /> : null}
    </button>
  );
}

/** Compact nav row for a workspace page: one line of text (36px, or 32px in Studio and Atlas); the sub is the tooltip. The open page carries a bar; a count only where someone has to act. */
function NavRow({ label, sub, onClick, active, count, compact }: { label: string; sub?: string; onClick: () => void; active?: boolean; count?: number; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={sub}
      aria-current={active ? "page" : undefined}
      className={cn("relative flex w-full items-center gap-2 rounded-[7px] text-left font-medium text-ink transition-colors hover:bg-panel-3", compact ? "h-8 px-2 text-[12px]" : "h-9 px-2.5 text-[12.5px]", active && "bg-panel-3")}
    >
      {active ? <span aria-hidden className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-solid" /> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count ? <span className="shrink-0 rounded-full bg-warn-soft px-1.5 font-mono text-[10px] leading-4 text-luna-ink ring-1 ring-warn-line tabular-nums">{count}</span> : null}
    </button>
  );
}

/** Studio and Atlas: who you're viewing as, offered in the nav's foot (the store's role setter). */
function ViewingAs() {
  const role = useTwin((s) => s.role);
  return (
    <div className="px-0.5 pt-1 pb-0.5">
      <div className="px-2 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Viewing as</div>
      <div role="radiogroup" aria-label="Viewing as" className="grid grid-cols-2 gap-1">
        {PEOPLE.map((p) => (
          <button
            key={p.role}
            type="button"
            role="radio"
            aria-checked={p.role === role}
            title={`${p.title}, ${p.name}`}
            onClick={() => useTwin.getState().setRole(p.role)}
            className={cn("h-8 truncate rounded-[7px] px-2 text-[12px] font-medium transition-colors", p.role === role ? "bg-solid text-on-solid" : "text-ink ring-1 ring-line-2 ring-inset hover:bg-panel-3")}
          >
            {p.title}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Luna's ask line and the shift chip talk about Kent's operation; Barrie is a single-room test site. */
function KentOnly({ children }: { children: React.ReactNode }) {
  return useBarrie((s) => s.site) === "barrie" ? <div className="flex-1" /> : <>{children}</>;
}

export function TopBar() {
  const g2 = useGraphite2();
  const dockLook = useDockLook();
  // Studio: Twin · Reports · Compare in the bar.
  const studio = useTwin((s) => s.skin === "studio" || s.skin === "atlas");
  const atlas = useTwin((s) => s.skin === "atlas");
  if (atlas) {
    // Atlas: one white bar docked across the top. It says where you are; the timeline names what is picked. Menu, wordmark and place on the left; Twin · Reports · Compare centred; search, inbox and Views on the right.
    return (
      <header data-hud-bar data-hud data-atlas-bar className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 px-4">
        {/* Left and right share the bar either side of the tabs, so the tabs stay centred and can't run under the moment. */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <NavMenu />
          <span className="font-display text-[21px] leading-none text-ink">Luna</span>
          <div className="h-6 w-px bg-line" />
          <ZoneSwitcher />
        </div>
        <div data-bar-tabs className="shrink-0">
          <StudioTabs />
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          <KentOnly>
            {/* The moment: the date opens the range, the toggle beside it folds the timeline under the bar. */}
            <TopMoment />
          </KentOnly>
          {/* With the nav open, "Ask Luna or find" is in the nav, so the bar's search icon steps aside to keep the tabs clear. */}
          <button type="button" aria-label="Search or ask Luna (⌘K)" title="Search or ask Luna (⌘K)" onClick={() => openAsk()} className="grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink [:root[data-nav]_[data-atlas-bar]_&]:hidden">
            <Search className="size-[18px]" />
          </button>
          <LunaInbox />
          <LooksButton />
        </div>
      </header>
    );
  }
  if (g2) {
    // Granite: the bar floats over the twin. Menu and wordmark, the ask pill in the centre; the
    // profile and Views are in the menu, the inbox in the right panel, the clock on the timeline.
    return (
      <header data-hud-bar data-hud className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-2 px-4">
        <NavMenu />
        <div data-g2-wordmark className="hidden items-center pl-1 text-ink">
          <span className="text-[18px] font-[500] tracking-[0.24em]">LUNA</span>
        </div>
        {/* Ask Luna lives at the foot of the info panel. */}
        {/* Views' menu is opened from the hamburger; the button stays mounted (hidden) to host it. */}
        <div className="ml-auto hidden">
          <LooksButton />
        </div>
      </header>
    );
  }
  return (
    <>
    <header data-hud-bar data-hud className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-panel/60 px-4 backdrop-blur-xl backdrop-saturate-150">
      <NavMenu />
      <div className="h-7 w-px bg-line" />
      <ZoneSwitcher />
      <KentOnly>
        <ShiftChip />
        {/* Dock looks ask from the foot of the info panel. */}
        {dockLook ? null : <AskBar />}
      </KentOnly>
      {/* Dock looks leave the middle of the bar free: Twin · Reports · Compare sit centred in it. */}
      {dockLook ? (
        <div data-bar-tabs className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          <StudioTabs />
        </div>
      ) : null}
      <div className="ml-auto flex items-center gap-3">
        {studio && !dockLook ? <StudioTabs /> : null}
        {studio && !dockLook ? <div className="h-7 w-px bg-line" /> : null}
        {/* Dock looks: the moment moved up from the timeline (the date opens the range; the toggle folds the timeline). */}
        {dockLook ? <TopMoment /> : <LiveIndicator />}
        <div className="h-7 w-px bg-line" />
        {/* The inbox: what needs you and the team's notes. Asking lives in the ⌘K box on the left. */}
        <LunaInbox />
        <LooksButton />
        <Profile />
      </div>
    </header>
    </>
  );
}

/* Site > zone: Kent's zones. */
function ZoneSwitcher() {
  const focus = useTwin((s) => s.focus);
  const flyToZone = useTwin((s) => s.flyToZone);
  const alerts = useTwin((s) => s.sim.alerts);
  const exec = useTwin((s) => s.exec);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const site = useBarrie((s) => s.site);
  const barrie = site === "barrie";
  const label = barrie ? "Barrie GY1" : exec || focus === "SITE" ? "Kent CEA Campus" : ZONES.find((z) => z.id === focus)?.short;
  const kicker = barrie ? "Site · grow room" : exec ? "Site · Today" : focus === "SITE" ? "Site" : "Kent CEA Campus";
  const goSite = (id: (typeof SITES)[number]["id"]) => {
    setOpen(false);
    useBarrie.getState().setSite(id);
  };
  const goKent = (z: Parameters<typeof flyToZone>[0]) => {
    setOpen(false);
    if (useBarrie.getState().site !== "kent") {
      useBarrie.getState().setSite("kent");
      if (z === "SITE") return;
    }
    if (twin().exec) twin().land(z);
    else flyToZone(z);
  };
  const zoneAlerts = (id: string) => alerts.filter((a) => a.status === "OPEN" && a.zoneId === id);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex h-9 items-center gap-2 rounded-[7px] px-2.5 text-left transition-colors hover:bg-panel-3">
        {/* Changing place, the name drops in from above, the way the camera came. */}
        <motion.div key={`${kicker}-${label}`} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 28, delay: 0.1 }} className="flex flex-col leading-none">
          <span className="max-w-[170px] truncate text-[10px] font-medium tracking-[0.06em] text-faint uppercase">{kicker}</span>
          <span className="mt-1 block max-w-[150px] truncate text-[13px] font-medium whitespace-nowrap text-ink">{label}</span>
        </motion.div>
        <ChevronDown className={cn("size-4 text-muted transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="scroll-thin absolute top-12 left-0 max-h-[calc(100vh-80px)] w-[320px] origin-top-left overflow-y-auto p-1.5 panel"
          >
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Sites</div>
            {SITES.map((st) => (
              <ZoneItem key={st.id} active={site === st.id} label={st.name} sub={st.sub} hint="" onClick={() => goSite(st.id)} />
            ))}
            <div className="mx-2.5 my-1.5 h-px bg-line" />
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">{barrie ? "Barrie GY1 · rows" : "Kent CEA Campus · live twin"}</div>
            {barrie ? <BarrieRows onPick={() => setOpen(false)} /> : null}
            {barrie ? null : <ZoneItem active={!exec && focus === "SITE"} label="Whole campus" hint="0" onClick={() => goKent("SITE")} sub="9 zones · 4.2 ha" />}
            {barrie ? null : ZONES.map((z) => {
              const n = zoneAlerts(z.id).length;
              return <ZoneItem key={z.id} active={!exec && focus === z.id} label={z.short} sub={z.name} hint={z.hotkey} alerts={n} onClick={() => goKent(z.id)} />;
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function BarrieRows({ onPick }: { onPick: () => void }) {
  const selected = useBarrie((s) => s.selected);
  return (
    <div className="grid grid-cols-2 gap-0.5">
      {BARRIE_ROWS.map((r) => (
        <ZoneItem
          key={r.id}
          active={selected === r.id}
          label={r.id}
          sub={r.kind === "frame" ? "LightRack frame" : "Open cart row"}
          hint=""
          onClick={() => {
            useBarrie.getState().select(r.id);
            flyToRow(r.id);
            onPick();
          }}
        />
      ))}
    </div>
  );
}

function ZoneItem({ label, sub, hint, active, alerts = 0, indent, onClick }: { label: string; sub: string; hint: string; active: boolean; alerts?: number; indent?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3", indent && "pl-5", active && "bg-panel-3")}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-[12.5px] font-medium text-ink">{label}</span>
        <span className="truncate text-[11px] text-muted">{sub}</span>
      </div>
      {alerts ? <span className="flex size-5 items-center justify-center rounded-full bg-warn-soft font-mono text-[10px] text-luna-ink ring-1 ring-warn-line">{alerts}</span> : null}
      {active ? <Check className="size-3.5 text-luna-ink" /> : hint ? <Kbd>{hint}</Kbd> : null}
    </button>
  );
}

function LiveIndicator() {
  const tick = useTwin((s) => s.sim.tick);
  const running = useTwin((s) => s.running);
  const setRunning = useTwin((s) => s.setRunning);
  const [now, setNow] = useState(() => new Date(clockNow()));
  useEffect(() => {
    const t = setInterval(() => setNow(new Date(clockNow())), 1000);
    return () => clearInterval(t);
  }, []);
  void tick;
  const mode = useViewMode();
  const viewDays = useTwin((s) => s.viewDays);
  const setViewDays = useTwin((s) => s.setViewDays);
  if (mode !== "live") {
    const forecast = mode === "forecast";
    const at = new Date(clockNow() + viewDays * 86_400_000);
    return (
      <div className={cn("flex h-10 items-center gap-3 rounded-[7px] py-1 pr-1 pl-3 ring-1 ring-inset", forecast ? "bg-select-soft ring-select-line" : "bg-hist-soft ring-hist-line")}>
        <span className={cn("size-2.5 rounded-full", forecast ? "bg-select" : "bg-hist")} />
        <div className="flex flex-col leading-none whitespace-nowrap">
          <span className={cn("text-[12px] font-semibold", forecast ? "text-select-ink" : "text-hist-ink")}>
            {forecast ? "Forecast" : "Replay"}, {at.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · {at.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false })}
          </span>
          <span className="mt-1 font-mono text-[9.5px] text-muted">{forecast ? "+" : "−"}{Math.abs(viewDays).toFixed(1)} days from now</span>
        </div>
        <button type="button" onClick={() => setViewDays(0)} className="flex h-8 items-center gap-1.5 rounded-[6px] bg-solid px-2.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid hover:bg-solid-hover">
          <span className="size-1.5 rounded-full bg-ok" /> Back to live
        </button>
      </div>
    );
  }
  return (
    <button type="button" onClick={() => setRunning(!running)} title={running ? "Pause live telemetry" : "Resume live telemetry"} className="flex items-center gap-3 rounded-[7px] px-2 py-1 hover:bg-panel-3">
      <div className="flex items-center gap-2">
        <span className="relative flex size-2.5">
          {running ? <span className="absolute inset-0 animate-ping rounded-full bg-ok opacity-50" /> : null}
          <span className={cn("relative size-2.5 rounded-full", running ? "bg-ok" : "bg-faint")} />
        </span>
        <div className="flex flex-col leading-none">
          <span className="text-[11.5px] font-medium text-ink">{running ? "Live" : "Paused"}</span>
          <span className="mt-1 font-mono text-[9.5px] whitespace-nowrap text-faint max-[1799px]:hidden">{SENSOR_COUNT} sensors · 1 Hz</span>
        </div>
      </div>
      <div className="flex flex-col items-end leading-none whitespace-nowrap">
        <span className="font-mono text-[13px] font-medium text-ink tabular">{now.toLocaleTimeString("en-US", { hour12: false })}</span>
        <span className="mt-1 text-[10px] text-faint max-[1799px]:hidden" title="The demo opens at 10:40 and runs in real time, so the day's story reads the same whenever it is viewed.">
          {now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · demo clock
        </span>
      </div>
    </button>
  );
}

/** The avatar is also the role switch: "Viewing as" Head Grower or Facility Manager. */
const PEOPLE: { role: Role; name: string; title: string; blurb: string }[] = [
  { role: "GROWER", name: "Adam Greenberg", title: "Head Grower", blurb: "Crop, climate and fertigation" },
  { role: "MANAGER", name: "Dev Okafor", title: "Facility Manager", blurb: "Throughput, fleet and dispatch" },
];
const initialsOf = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0])
    .join("");

function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const grower = name.startsWith("Adam");
  return (
    <div className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold ring-2 ring-panel", size === "md" ? "size-8 text-[11px]" : "size-7 text-[10px]", grower ? "bg-[linear-gradient(135deg,#fde2b5,#f6b85a)] text-[#6b3e00]" : "bg-[linear-gradient(135deg,#d4e4fb,#8fb0ef)] text-select-ink")}>
      {initialsOf(name)}
    </div>
  );
}

function Profile() {
  const role = useTwin((s) => s.role);
  const setRole = useTwin((s) => s.setRole);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const me = PEOPLE.find((p) => p.role === role)!;
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} title={`Viewing as ${me.title}`} className="flex h-10 items-center gap-2 rounded-[7px] py-1 pr-1.5 pl-1 transition-colors hover:bg-panel-3">
        <Avatar name={me.name} />
        <div className="flex flex-col text-left leading-none max-[1279px]:hidden">
          <span className="text-[12px] font-medium whitespace-nowrap text-ink">{me.name}</span>
          <span className="mt-1 text-[10.5px] whitespace-nowrap text-faint">{me.title}</span>
        </div>
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute top-12 right-0 w-[280px] origin-top-right p-1.5 panel"
          >
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Viewing as</div>
            {PEOPLE.map((p) => (
              <button key={p.role} type="button" role="menuitemradio" aria-checked={p.role === role} onClick={() => (setRole(p.role), setOpen(false))} className={cn("flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3", p.role === role && "bg-panel-3")}>
                <Avatar name={p.name} size="sm" />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[12.5px] font-medium text-ink">
                    {p.title} <span className="font-normal text-muted">· {p.name}</span>
                  </span>
                  <span className="truncate text-[11px] text-muted">{p.blurb}</span>
                </div>
                {p.role === role ? <Check className="size-3.5 text-luna-ink" /> : null}
              </button>
            ))}
            <div className="mt-1 border-t border-line px-2.5 pt-2 pb-1 text-[10.5px] leading-[1.45] text-faint">The same twin, re-ranked around what each role owns.</div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

