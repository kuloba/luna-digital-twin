import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Bell, Boxes, Globe, Check, ChevronDown, ClipboardList, Command, Eye, FileBarChart, LineChart, Map as MapIcon, Menu, Brain, Moon, Play, Plug, RotateCcw, Search, Settings, Sparkles, Users, Sun, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TeamNotesButton } from "./TeamNotes";
import { cn } from "@/lib/format";
import { ZONES } from "@/sim/layout";
import { SITES, SITE_BY_ID } from "@/sim/sites";
import { skyCommands, useSkyUi } from "./SkyView";
import { shiftBrief } from "@/sim/luna";
import { twin, useTwin, useViewMode, type Role } from "@/sim/store";
import { askLuna } from "./luna-chat";
import { Kbd, LunaMark, StatusMark } from "./ui";
import { clockNow } from "@/lib/clock";

/* Hamburger + left nav drawer. The twin is the live view; the other
   destinations route into the panels that already exist, and the planning
   modules are listed as part of the roadmap. */
function NavMenu() {
  const [open, setOpenRaw] = useState(false);
  /* Mouse hover opens the drawer as a peek: it stays while the pointer is on
     the button or the drawer and closes a beat after it leaves. Click, tap and
     keyboard open it pinned, so it stays until closed. Touch never hovers. */
  const pinned = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const clearTimer = () => window.clearTimeout(timer.current);
  const setOpen = (v: boolean | ((p: boolean) => boolean)) => {
    clearTimer();
    setOpenRaw((p) => {
      const next = typeof v === "function" ? v(p) : v;
      if (!next) pinned.current = false;
      return next;
    });
  };
  const isMouse = (e: React.PointerEvent) => e.pointerType === "mouse";
  const hoverIn = (e: React.PointerEvent) => {
    if (!isMouse(e)) return;
    clearTimer();
    if (!open) timer.current = window.setTimeout(() => setOpenRaw(true), 90);
  };
  const hoverOut = (e: React.PointerEvent) => {
    if (!isMouse(e) || pinned.current) return;
    clearTimer();
    timer.current = window.setTimeout(() => setOpenRaw(false), 260);
  };
  useEffect(() => clearTimer, []);
  const st = useTwin;
  const openAlerts = useTwin((s) => s.sim.alerts.filter((a) => a.status === "OPEN").length);
  const tourActive = useTwin((s) => s.tour.active);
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
  const go = (fn: () => void) => () => (fn(), setOpen(false));
  const s = () => st.getState();
  return (
    <>
      <button
        type="button"
        onClick={() => {
          clearTimer();
          if (open && !pinned.current) {
            pinned.current = true;
            return;
          }
          pinned.current = !open;
          setOpen(!open);
        }}
        onPointerEnter={hoverIn}
        onPointerLeave={hoverOut}
        aria-label="Open navigation"
        aria-expanded={open}
        className="flex size-9 shrink-0 items-center justify-center rounded-[7px] text-ink transition-colors hover:bg-panel-3"
      >
        <Menu className="size-[19px]" strokeWidth={1.9} />
      </button>
      {createPortal(
      <AnimatePresence>
        {open ? (
          <>
            <motion.div
              key="scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-[#0f1a28]/20 backdrop-blur-[2px]"
            />
            <motion.nav
              key="drawer"
              initial={{ x: -24, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: -24, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
              aria-label="Main"
              onPointerEnter={hoverIn}
              onPointerLeave={hoverOut}
              className="fixed top-2 bottom-2 left-2 z-50 flex w-[288px] flex-col overflow-hidden rounded-[10px] border border-line bg-panel shadow-[0_24px_64px_-12px_rgb(15_26_40/0.28)]"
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
                <NavGroup label="Operate">
                  <NavItem icon={<Globe />} label="Sites" sub="Every site from above, with its weather" kbd="S" active={s().sky} onClick={go(() => s().setSky(true))} />
                  <NavItem icon={<Sparkles />} label="Today" sub="Kent · brief and today's decisions" kbd="E" active={s().exec && !s().sky} onClick={go(() => s().setExec(true))} />
                  <NavItem icon={<MapIcon />} label="Digital twin" sub="Kent CEA Campus · live" active={!s().exec} onClick={go(() => (s().exec ? s().land("SITE") : s().flyToZone("SITE")))} />
                  <NavItem icon={<Boxes />} label="Batches" sub="Seeding to cold chain" onClick={go(() => s().selectBatch(s().batchId, { trace: true, fly: true }))} />
                  <NavItem icon={<Bell />} label="Alerts" sub="Morning brief and actions" badge={openAlerts} onClick={go(() => s().setRightPanel("brief"))} />
                  <NavItem icon={<Brain />} label="Ask Luna" sub="Questions about the grow" kbd="A" onClick={go(() => s().setRightPanel("luna"))} />
                  <NavItem icon={<Search />} label="Search" sub="Batches, rows, sensors, AMRs" kbd="/" onClick={go(() => s().setSearchOpen(true))} />
                </NavGroup>
                <NavGroup label="Plan and report">
                  <NavItem icon={<LineChart />} label="Yield forecast" sub="14-day harvest outlook" onClick={go(() => (s().flyToZone("GH"), s().setDock({ table: true })))} />
                  <NavItem icon={<ClipboardList />} label="Pick plan" sub="Tomorrow's crews, from crop vision" onClick={go(() => askLuna("Where should the picking crews go tomorrow?"))} />
                  <NavItem icon={<FileBarChart />} label="Reports" sub="Daily, weekly and buyer QA" soon />
                  <NavItem icon={<Users />} label="Tasks and labor" sub="Crew plans from CV scouting" soon />
                </NavGroup>
                <NavGroup label="Workspace">
                  <NavItem icon={<Plug />} label="Integrations" sub="Climate, fertigation, ERP" soon />
                  <NavItem icon={<Settings />} label="Settings" sub="Sites, users and thresholds" soon />
                </NavGroup>
              </div>
              <div className="flex flex-col gap-1 border-t border-line p-2">
                <NavItem icon={<Play className="fill-current" />} label={tourActive ? "Exit guided demo" : "Guided demo"} onClick={go(() => s().setTour({ active: !tourActive, step: 0 }))} />
                <NavItem icon={<RotateCcw />} label="Reset demo" sub="Restart the simulation" onClick={go(() => s().reset())} />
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

function NavGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="pb-2 not-first:border-t not-first:border-line not-first:pt-2">
      <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">{label}</div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function NavItem({ icon, label, sub, active, badge, kbd, soon, onClick }: { icon: React.ReactNode; label: string; sub?: string; active?: boolean; badge?: number; kbd?: string; soon?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={soon}
      title={soon ? `${label} isn't in this demo yet` : undefined}
      className={cn("flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left transition-colors", soon ? "cursor-default" : "hover:bg-panel-3", active && "bg-panel-3")}
    >
      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-[6px] [&>svg]:size-[15px]", active ? "bg-solid text-on-solid" : "bg-panel-2 text-muted ring-1 ring-line-2 ring-inset", soon && "opacity-60")}>{icon}</span>
      <span className={cn("flex min-w-0 flex-1 flex-col", soon && "opacity-60")}>
        <span className="text-[12.5px] font-medium text-ink">{label}</span>
        {sub ? <span className="truncate text-[11px] text-muted">{sub}</span> : null}
      </span>
      {badge ? <span className="flex size-5 items-center justify-center rounded-full bg-warn-soft font-mono text-[10px] text-luna-ink ring-1 ring-warn-line">{badge}</span> : null}
      {kbd ? <Kbd>{kbd}</Kbd> : null}
      {soon ? <span className="rounded-full bg-panel-2 px-1.5 py-0.5 text-[9.5px] font-medium tracking-[0.04em] text-faint uppercase ring-1 ring-line-2 ring-inset">Soon</span> : null}
    </button>
  );
}

export function TopBar() {
  return (
    <>
    <header className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-panel/60 px-4 backdrop-blur-xl backdrop-saturate-150">
      <NavMenu />
      <div className="h-7 w-px bg-line" />
      <ZoneSwitcher />
      <SearchButton />
      <div className="ml-auto flex items-center gap-3">
        <LiveIndicator />
        <div className="h-7 w-px bg-line" />
        <TeamNotesButton />
        <AlertBell />
        <AltitudeToggle />
        <ThemeButton />
        <TourButton />
        <Profile />
      </div>
    </header>
    </>
  );
}

/* Site > zone. Sites are chosen in the sites view (the sky); this menu holds
   Kent's zones and the way back up to all sites. */
function ZoneSwitcher() {
  const focus = useTwin((s) => s.focus);
  const flyToZone = useTwin((s) => s.flyToZone);
  const alerts = useTwin((s) => s.sim.alerts);
  const sky = useTwin((s) => s.sky);
  const exec = useTwin((s) => s.exec);
  const skyUi = useSkyUi();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  useEffect(() => setOpen(false), [sky]);
  if (sky) {
    const remote = skyUi.phase === "remote" && skyUi.site ? SITE_BY_ID[skyUi.site] : undefined;
    return (
      <motion.div key={remote ? remote.id : "all"} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 28 }} className="flex h-9 flex-col justify-center px-2.5 leading-none">
        <span className="text-[10px] font-medium tracking-[0.06em] text-faint uppercase">{remote ? remote.region : "Sites"}</span>
        <span className="mt-1 block max-w-[190px] truncate text-[13px] font-medium whitespace-nowrap text-ink">{remote ? remote.name : `All sites · ${SITES.length}`}</span>
      </motion.div>
    );
  }
  const label = exec || focus === "SITE" ? "Kent CEA Campus" : ZONES.find((z) => z.id === focus)?.short;
  const kicker = exec ? "Site · Today" : focus === "SITE" ? "Site" : "Kent CEA Campus";
  const goKent = (z: Parameters<typeof flyToZone>[0]) => {
    setOpen(false);
    if (twin().exec) twin().land(z);
    else flyToZone(z);
  };
  const zoneAlerts = (id: string) => alerts.filter((a) => a.status === "OPEN" && a.zoneId === id);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex h-9 items-center gap-2 rounded-[7px] px-2.5 text-left transition-colors hover:bg-panel-3">
        {/* Arriving from the sites (or changing place), the name drops in from above, the way the camera came. */}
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
            <button type="button" onClick={() => (setOpen(false), twin().setSky(true))} className="flex w-full items-center gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-panel-2 text-muted ring-1 ring-line-2 ring-inset">
                <ArrowUp className="size-3.5" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[12.5px] font-medium text-ink">All sites</span>
                <span className="truncate text-[11px] text-muted">{SITES.map((x) => x.short).join(", ")} · from above</span>
              </span>
              <Kbd>S</Kbd>
            </button>
            <div className="mx-2.5 my-1 h-px bg-line" />
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Kent CEA Campus · live twin</div>
            <ZoneItem active={!exec && focus === "SITE"} label="Whole campus" hint="0" onClick={() => goKent("SITE")} sub="9 zones · 4.2 ha" />
            {ZONES.map((z) => {
              const n = zoneAlerts(z.id).length;
              return <ZoneItem key={z.id} active={!exec && focus === z.id} label={z.short} sub={z.name} hint={z.hotkey} alerts={n} onClick={() => goKent(z.id)} />;
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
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

function SearchButton() {
  const setSearchOpen = useTwin((s) => s.setSearchOpen);
  return (
    <button
      type="button"
      onClick={() => setSearchOpen(true)}
      aria-label="Search"
      className="ml-1 flex h-9 w-[min(440px,24vw)] min-w-[180px] items-center gap-2 rounded-[7px] 2xl:w-[min(440px,30vw)] bg-panel-3 px-3 text-left text-[12.5px] text-muted ring-1 ring-transparent transition hover:ring-line-2 max-[1279px]:w-10 max-[1279px]:min-w-0 max-[1279px]:justify-center max-[1279px]:px-0 pointer-coarse:h-10"
    >
      <Search className="size-4 shrink-0 text-faint" />
      <span className="flex-1 truncate max-[1279px]:hidden">Search batch IDs, towers, rows, sensors, AMRs…</span>
      <span className="flex items-center gap-1 max-[1279px]:hidden">
        <Kbd>
          <Command className="size-2.5" />
        </Kbd>
        <Kbd>K</Kbd>
      </span>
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
        <span className={cn("size-2.5 rounded-full", forecast ? "bg-select" : "bg-[#e0662c]")} />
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
          <span className="mt-1 font-mono text-[9.5px] whitespace-nowrap text-faint">1,284 sensors · 1 Hz</span>
        </div>
      </div>
      <div className="flex flex-col items-end leading-none whitespace-nowrap">
        <span className="font-mono text-[13px] font-medium text-ink tabular">{now.toLocaleTimeString("en-US", { hour12: false })}</span>
        <span className="mt-1 text-[10px] text-faint" title="The demo opens at 10:40 and runs in real time, so the day's story reads the same whenever it is viewed.">
          {now.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} · demo clock
        </span>
      </div>
    </button>
  );
}

/**
 * Altitude: the sites view from 1,000 ft, one site's Today from above the
 * campus, or the cockpit on the ground. One control for both "which site"
 * and "how deep", since in this product they are the same axis.
 */
function AltitudeToggle() {
  const exec = useTwin((s) => s.exec);
  const sky = useTwin((s) => s.sky);
  const level = sky ? "sites" : exec ? "today" : "cockpit";
  const go = (v: "sites" | "today" | "cockpit") => {
    const st = twin();
    if (v === level) return;
    if (v === "sites") st.setSky(true);
    else if (v === "today" && st.sky && skyCommands.descend && useSkyUi.getState().phase === "overview") skyCommands.descend("KENT");
    else if (v === "today") st.setExec(true);
    else if (st.exec) st.land("SITE");
    else st.setExec(false);
  };
  return (
    <div className="flex h-8 shrink-0 items-center rounded-[7px] bg-panel-3 p-0.5 pointer-coarse:h-10" role="group" aria-label="Altitude">
      {(
        [
          { v: "sites", label: "Sites", title: "Every site from above, over its weather (S)" },
          { v: "today", label: "Today", title: "Kent's brief and today's decisions (E)" },
          { v: "cockpit", label: "Cockpit", title: "The full operating view (E)" },
        ] as const
      ).map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => go(o.v)}
          title={o.title}
          aria-pressed={level === o.v}
          className={cn("h-7 rounded-[6px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors pointer-coarse:h-9", level === o.v ? "bg-panel text-ink shadow-[0_0_0_1px_rgb(15_27_42/0.08),0_1px_2px_rgb(15_27_42/0.08)]" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Light for the office, dark for a control-room wall (D). */
function ThemeButton() {
  const theme = useTwin((s) => s.theme);
  const setTheme = useTwin((s) => s.setTheme);
  const dark = theme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      title={dark ? "Light theme (D)" : "Control-room dark theme (D)"}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      className="control flex size-8 pointer-coarse:size-10 shrink-0 items-center justify-center text-ink-2 transition-colors hover:text-ink"
    >
      {dark ? <Sun className="size-[15px]" /> : <Moon className="size-[15px]" />}
    </button>
  );
}

function TourButton() {
  const tour = useTwin((s) => s.tour);
  const setTour = useTwin((s) => s.setTour);
  return (
    <button
      type="button"
      onClick={() => setTour({ active: !tour.active, step: 0 })}
      className="flex h-8 shrink-0 items-center gap-1.5 rounded-[7px] bg-solid px-3 pointer-coarse:h-10 text-[12px] font-medium whitespace-nowrap text-on-solid shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_1px_2px_rgb(0_0_0/0.2)] transition hover:bg-solid-hover"
    >
      <Play className="size-3 fill-current" />
      {tour.active ? "Exit demo" : "Guided demo"}
    </button>
  );
}

/** The avatar is also the role switch: "Viewing as" Head Grower or Facility Manager. */
const PEOPLE: { role: Role; name: string; title: string; blurb: string }[] = [
  { role: "GROWER", name: "Maya Chen", title: "Head Grower", blurb: "Crop, climate and fertigation" },
  { role: "MANAGER", name: "Dev Okafor", title: "Facility Manager", blurb: "Throughput, fleet and dispatch" },
];
const initialsOf = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0])
    .join("");

function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const grower = name.startsWith("Maya");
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

/** One count for "what needs me": open alerts on your desk plus things to watch. */
function AlertBell() {
  const role = useTwin((s) => s.role);
  const sim = useTwin((s) => s.sim);
  const setRightPanel = useTwin((s) => s.setRightPanel);
  const { alerts, watch } = useMemo(() => {
    const b = shiftBrief(sim, role);
    return { alerts: b.alerts, watch: b.watch };
  }, [sim, role]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const n = alerts.length + watch.length;
  const label = alerts.length ? `${alerts.length} need${alerts.length === 1 ? "s" : ""} you` : watch.length ? `${watch.length} to watch` : "All clear";
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label={`Alerts: ${label}`} title={label} aria-expanded={open} className={cn("relative flex size-9 items-center justify-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3", open && "bg-panel-3")}>
        <Bell className="size-[18px]" strokeWidth={1.9} />
        {n ? (
          <span className={cn("absolute -top-0.5 -right-0.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold ring-2 ring-panel", alerts.length ? "bg-crit text-white" : "bg-warn text-white")}>{n}</span>
        ) : null}
      </button>
      <AnimatePresence>
        {open ? (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className="absolute top-12 right-0 w-[320px] origin-top-right p-1.5 panel"
          >
            <div className="flex items-center px-2.5 pt-1.5 pb-2">
              <span className="text-[12.5px] font-semibold text-ink">{label}</span>
              <span className="ml-auto text-[10.5px] text-faint">{role === "GROWER" ? "Head Grower" : "Facility Manager"}</span>
            </div>
            {alerts.map((a) => (
              <button key={a.id} type="button" onClick={() => (twin().select(a.assetId, { fly: true }), setRightPanel("brief"), setOpen(false))} className="flex w-full items-start gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3">
                <StatusMark mark={a.severity === "CRITICAL" ? "crit" : "warn"} size={8} className="mt-1" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium text-ink">{a.title}</span>
                  <span className="block truncate text-[11px] text-muted">{a.recommendation.title}</span>
                </span>
              </button>
            ))}
            {watch.length ? (
              <>
                {alerts.length ? <div className="mx-2.5 my-1 h-px bg-line" /> : null}
                <div className="px-2.5 pt-1 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">To watch</div>
                {watch.map((w) => (
                  <button key={w.assetId} type="button" onClick={() => (twin().select(w.assetId, { fly: true }), setOpen(false))} className="flex w-full items-start gap-2.5 rounded-[7px] px-2.5 py-2 text-left hover:bg-panel-3">
                    <Eye className="mt-0.5 size-3.5 shrink-0 text-warn-ink" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-medium text-ink">{w.label}</span>
                      <span className="block truncate text-[11px] text-muted">{w.detail}</span>
                    </span>
                  </button>
                ))}
              </>
            ) : null}
            {!n ? <div className="px-2.5 pb-2 text-[12px] text-muted">Nothing is drifting. Luna will flag anything that does.</div> : null}
            <button type="button" onClick={() => (setRightPanel("brief"), setOpen(false))} className="mt-1 flex w-full items-center justify-center rounded-[6px] border-t border-line py-2 text-[11.5px] font-medium text-luna-ink hover:bg-panel-2">
              Open the shift brief
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
