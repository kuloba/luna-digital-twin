import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, ChevronLeft, Moon, Palette, Play, Search, Settings, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { LunaInbox } from "./LunaInbox";
import { ShiftChip } from "./looks";
import { LooksButton } from "./LooksMenu";
import { cn } from "@/lib/format";
import { ZONES } from "@/sim/layout";
import { twin, useTwin, type Role } from "@/sim/store";
import { AskBar } from "./AskBar";
import { Kbd } from "./ui";
import { barrieNow, clockMode, clockNow } from "@/lib/clock";
import { useDockLook, useGraphite2 } from "@/lib/look";
import { openAsk } from "./CommandSearch";
import { SITES, useBarrie } from "@/barrie/store";
import { ROWS as BARRIE_ROWS } from "@/barrie/spec";
import { flyToRow } from "./BarriePanel";
import { ViewTabs } from "./Studio";
import { revealTwin, useStudio, viewName } from "@/studio/state";
import { NavToggle, Wordmark } from "./nav-ui";
import { useViews } from "@/sim/views";
import { fmtTime, TopMoment } from "./TimeScrubber";
import { SkyChip } from "./SkyChip";

/** After a link brought you here: the way back to the view you came from, as you left it. */
function BackChip() {
  const from = useStudio((s) => s.trail.at(-1));
  if (!from) return null;
  return (
    <button type="button" data-back-to-page onClick={() => useStudio.getState().back()} className="flex h-9 min-w-0 shrink items-center gap-1 rounded-full bg-panel-3 pr-3.5 pl-2 text-[12.5px] font-medium whitespace-nowrap text-ink transition-colors hover:bg-panel-4">
      <ChevronLeft className="size-4 shrink-0" />
      <span className="truncate">{viewName(from)}</span>
    </button>
  );
}

const ROUND = "grid size-9 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink";

/** Light or dark in one click, everywhere. The rest of the look is one button along. */
function ThemeToggle() {
  const theme = useTwin((s) => s.theme);
  const setTheme = useTwin((s) => s.setTheme);
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button type="button" data-theme-toggle aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode (D)`} onClick={() => setTheme(next)} className={ROUND}>
      {theme === "dark" ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </button>
  );
}

/** The pages read the live site whatever moment the twin is showing, so the clock says live there. */
function LiveClock() {
  const onPage = useStudio((s) => s.panel !== null);
  const barrie = useBarrie((s) => s.site) === "barrie" && !onPage;
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const now = barrie ? barrieNow() : clockNow();
  return (
    <div data-live-clock title={clockMode === "demo" ? "Live. The demo's day opens at 10:40 and runs in real time" : "Live, the time at the site"} className="flex h-9 shrink-0 items-center gap-2 px-3 text-[12.5px] whitespace-nowrap text-ink tabular">
      <span aria-hidden className="size-[7px] shrink-0 animate-pulse-soft rounded-full bg-ok" />
      <span className="font-medium">Live</span>
      <span className="text-muted">{fmtTime(now)}</span>
    </div>
  );
}

/**
 * The app's one top bar. It is mounted once, above the twin and the pages alike, so it never changes
 * or moves as you go from one to the other: menu, site and the way back on the left; where you are in
 * the middle; the time, search, inbox, light or dark, look and profile on the right.
 * Only the time knows about the twin: there it also moves through the timeline.
 */
export function AppBar() {
  const onPage = useStudio((s) => s.panel !== null);
  const dockLook = useDockLook();
  const g2 = useGraphite2();
  const skin = useTwin((s) => s.skin);
  const exec = useTwin((s) => s.exec);
  const kent = useBarrie((s) => s.site) === "kent";
  // Classic, Dune, Scan and Field keep Luna's line in the middle of the bar over the twin; the rest ask from a panel.
  const askLine = !onPage && !dockLook && skin !== "atlas" && skin !== "studio" && kent;
  const side = askLine ? "" : "flex-1 basis-0";
  return (
    <header data-hud-bar data-hud className="pointer-events-auto absolute inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-line bg-panel px-4 text-ink">
      <div className={cn("flex min-w-0 items-center gap-2", side)}>
        <NavToggle />
        <Wordmark data-bar-wordmark />
        <ZoneSwitcher />
        <BackChip />
        {onPage ? null : <ShiftChip />}
      </div>
      {askLine ? <AskBar /> : <ViewTabs />}
      <div className={cn("ml-auto flex shrink-0 items-center justify-end gap-1.5", side)}>
        {onPage || !kent ? <LiveClock /> : <TopMoment timeline={!exec && !g2 && (dockLook || skin === "atlas")} />}
        <SkyChip />
        <button type="button" data-bar-search aria-label="Find or ask Luna" title="Find or ask Luna (⌘K)" onClick={() => openAsk()} className={ROUND}>
          <Search className="size-[18px]" />
        </button>
        <LunaInbox />
        <ThemeToggle />
        <LooksButton />
        <Profile />
      </div>
    </header>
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
  const onPage = useStudio((s) => s.panel !== null);
  // The pages are Kent's records; picking a place from one shows it in the twin, with the way back kept.
  const barrie = site === "barrie" && !onPage;
  const label = onPage ? "Kent CEA Campus" : barrie ? "Barrie GY1" : exec || focus === "SITE" ? "Kent CEA Campus" : ZONES.find((z) => z.id === focus)?.short;
  const kicker = onPage ? "Site" : barrie ? "Site · grow room" : exec ? "Site · Today" : focus === "SITE" ? "Site" : "Kent CEA Campus";
  const goSite = (id: (typeof SITES)[number]["id"]) => {
    setOpen(false);
    revealTwin();
    useBarrie.getState().setSite(id);
  };
  const goKent = (z: Parameters<typeof flyToZone>[0]) => {
    setOpen(false);
    revealTwin();
    if (useBarrie.getState().site !== "kent") {
      useBarrie.getState().setSite("kent");
      if (z === "SITE") return;
    }
    if (twin().exec) twin().land(z);
    else flyToZone(z);
  };
  const zoneAlerts = (id: string) => alerts.filter((a) => a.status === "OPEN" && a.zoneId === id);
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} className="flex h-10 items-center gap-2 rounded-[7px] px-2.5 text-left transition-colors hover:bg-panel-3">
        {/* Changing place, the name drops in from above, the way the camera came. */}
        <motion.div key={`${kicker}-${label}`} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 300, damping: 28, delay: 0.1 }} className="flex flex-col leading-none">
          <span className="max-w-[170px] truncate text-[10px] font-medium text-muted">{kicker}</span>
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
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium text-muted">Sites</div>
            {SITES.map((st) => (
              <ZoneItem key={st.id} active={!onPage && site === st.id} label={st.name} sub={st.sub} hint="" onClick={() => goSite(st.id)} />
            ))}
            <div className="mx-2.5 my-1.5 h-px bg-line" />
            <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium text-muted">{barrie ? "Barrie GY1 · rows" : "Kent CEA Campus · live twin"}</div>
            {barrie ? <BarrieRows onPick={() => setOpen(false)} /> : null}
            {barrie ? null : <ZoneItem active={!onPage && !exec && focus === "SITE"} label="Whole campus" hint="0" onClick={() => goKent("SITE")} sub="9 zones · 4.2 ha" />}
            {barrie ? null : ZONES.map((z) => {
              const n = zoneAlerts(z.id).length;
              return <ZoneItem key={z.id} active={!onPage && !exec && focus === z.id} label={z.short} sub={z.name} hint={z.hotkey} alerts={n} onClick={() => goKent(z.id)} />;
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
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={`Profile: ${me.name}, ${me.title}`} title={`Viewing as ${me.title}`} className="flex h-10 items-center gap-2 rounded-[7px] py-1 pr-1.5 pl-1 transition-colors hover:bg-panel-3">
        <Avatar name={me.name} />
        <div data-profile-name className="flex flex-col text-left leading-none">
          <span className="text-[12px] font-medium whitespace-nowrap text-ink">{me.name}</span>
          <span className="mt-1 text-[10.5px] whitespace-nowrap text-muted">{me.title}</span>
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
            <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-muted">Viewing as</div>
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
            <div className="mx-2.5 my-1.5 h-px bg-line" />
            {(
              [
                [Palette, "Views and theme", () => useViews.getState().setOpen(true)],
                [Settings, "Settings", () => useStudio.getState().open("settings")],
                [Play, "Guided demo", () => useTwin.getState().setTour({ active: true, step: 0 })],
              ] as const
            ).map(([Icon, label, run]) => (
              <button key={label} type="button" role="menuitem" onClick={() => (setOpen(false), run())} className="flex h-9 w-full items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[12.5px] text-ink-2 hover:bg-panel-3 hover:text-ink">
                <Icon className="size-4 text-muted" />
                {label}
              </button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

