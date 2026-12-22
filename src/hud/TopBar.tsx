import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LunaInbox } from "./LunaInbox";
import { ShiftChip } from "./looks";
import { LooksButton } from "./LooksMenu";
import { cn } from "@/lib/format";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, useViewMode, type Role } from "@/sim/store";
import { AskBar } from "./AskBar";
import { Kbd } from "./ui";
import { clockNow } from "@/lib/clock";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { openAsk } from "./CommandSearch";
import { SITES, useBarrie } from "@/barrie/store";
import { ROWS as BARRIE_ROWS } from "@/barrie/spec";
import { flyToRow } from "./BarriePanel";
import { Search } from "lucide-react";
import { StudioTabs } from "./Studio";
import { useStudio, viewName } from "@/studio/state";
import { NavToggle } from "./nav-ui";
import { SENSOR_COUNT } from "@/sim/climate-field";
import { TopMoment } from "./TimeScrubber";

/** After a page sent you here to look at something: the way back to it, as you left it. */
function BackToPage() {
  const from = useStudio((s) => s.trail.at(-1));
  if (!from?.panel) return null;
  return (
    <button type="button" data-back-to-page onClick={() => useStudio.getState().back()} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-solid pr-3.5 pl-2.5 text-[12.5px] font-medium whitespace-nowrap text-on-solid transition-[filter] hover:brightness-110">
      <ChevronLeft className="size-4" />
      {viewName(from)}
    </button>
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
          <NavToggle />
          <span className="font-display text-[21px] leading-none text-ink">Luna</span>
          <div className="h-6 w-px bg-line" />
          <ZoneSwitcher />
          <BackToPage />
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
        <NavToggle />
        <div data-g2-wordmark className="hidden items-center pl-1 text-ink">
          <span className="text-[18px] font-[500] tracking-[0.24em]">LUNA</span>
        </div>
        <BackToPage />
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
      <NavToggle />
      <div className="h-7 w-px bg-line" />
      <ZoneSwitcher />
      <BackToPage />
      <KentOnly>
        <ShiftChip />
        {/* Dock looks ask from the foot of the info panel. */}
        {dockLook ? null : <AskBar />}
      </KentOnly>
      {/* Dock looks leave the middle of the bar free: Twin · Reports · Compare sit centred in it. */}
      {dockLook ? (
        <div data-bar-tabs className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 max-2xl:left-[calc(50%-44px)]">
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
export const PEOPLE: { role: Role; name: string; title: string; blurb: string }[] = [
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

