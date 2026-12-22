import { AnimatePresence, motion } from "motion/react";
import { BookOpenText, Building2, ChevronDown, Columns2, Map as MapIcon, Palette, Play, RotateCcw, Search, Sparkles, Sprout, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { SITES, useBarrie } from "@/barrie/store";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { NAV_W } from "@/lib/hud";
import { useGraphite2 } from "@/lib/look";
import { useTwin } from "@/sim/store";
import { useViews } from "@/sim/views";
import { lateTasks, useOps } from "@/studio/ops";
import { PAGES, type PageDef } from "@/studio/registry";
import { useStudio, type Panel } from "@/studio/state";
import { openAsk } from "./CommandSearch";
import { useNav, useNavIsOpen } from "./nav-ui";
import { PEOPLE } from "./TopBar";
import { Kbd, LunaMark } from "./ui";

/**
 * The menu: every place in LUNA in one list, the twin among them. It sits beside the view and never
 * over it (the app slides right and narrows, src/index.css [data-nav]), marks where you are, and stays
 * open while you go from place to place. Its X or the hamburger shuts it.
 */

type Entry = { id: Panel; label: string; sub: string; icon: LucideIcon };
const pages = (group: PageDef["group"]): Entry[] => PAGES.filter((p) => p.group === group);
const GROUPS: { label: string; items: Entry[] }[] = [
  { label: "Grow", items: pages("Grow") },
  { label: "Run", items: pages("Run") },
  {
    label: "Plan",
    items: [
      { id: "reports", label: "Reports and plans", sub: "Shift, week, climate, pick plan", icon: BookOpenText },
      { id: "compare", label: "Compare", sub: "Benchmark rooms, compartments, batches", icon: Columns2 },
      ...pages("Plan"),
    ],
  },
  { label: "Workspace", items: pages("Workspace") },
];

export function NavMenu() {
  const open = useNavIsOpen();
  useNavPush(open);
  return createPortal(
    <AnimatePresence initial={false}>
      {open ? (
        <motion.nav
          key="menu"
          data-nav-panel
          initial={{ x: -NAV_W }}
          animate={{ x: 0 }}
          exit={{ x: -NAV_W }}
          transition={{ duration: NAV_PUSH_S, ease: NAV_EASE }}
          aria-label="Main"
          className="fixed top-0 bottom-0 left-0 z-50 flex w-[var(--nav-panel-w)] flex-col overflow-hidden border-r border-line bg-panel text-ink"
        >
          <Menu />
        </motion.nav>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

function Menu() {
  const panel = useStudio((s) => s.panel);
  const exec = useTwin((s) => s.exec);
  const barrie = useBarrie((s) => s.site) === "barrie";
  // Counts only where someone has to act: open alerts, and tasks past their time.
  const alerts = useTwin((s) => s.live.alerts.filter((a) => a.status === "OPEN").length);
  const late = useOps((s) => lateTasks(clockNow(), s.tasks).length);
  // Granite keeps its top bar bare: the sites and Views live in here.
  const g2 = useGraphite2();
  const counts: Partial<Record<Panel, number>> = { incidents: alerts, tasks: late };

  // Every page's code is fetched once the menu is up, so a click shows the page at once.
  useEffect(() => {
    const t = window.setTimeout(() => PAGES.forEach((p) => void p.load().catch(() => {})), 600);
    return () => window.clearTimeout(t);
  }, []);

  const go = (id: Panel | null) => {
    useStudio.getState().go(id);
    useNav.getState().keep();
  };
  const goToday = () => {
    if (barrie) useBarrie.getState().setSite("kent");
    useTwin.getState().setExec(true);
    go(null);
  };
  const goTwin = () => {
    const st = useTwin.getState();
    // From a page the twin comes back as you left it; on the twin already, this is the way out to the whole site.
    const here = !panel && !exec;
    if (exec) st.land("SITE");
    else if (here) {
      if (barrie) useBarrie.getState().setSite("barrie");
      else st.flyToZone("SITE");
    }
    go(null);
  };
  const row = (e: Entry) => <Row key={e.id} icon={e.icon} label={e.label} sub={e.sub} active={panel === e.id} count={counts[e.id]} onClick={() => go(e.id)} />;

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
        <LunaMark className="h-[22px] w-[27px]" />
        <span className="text-[14px] font-semibold tracking-[0.12em] text-ink">LUNA</span>
        <span className="ml-0.5 rounded-full bg-panel-2 px-1.5 py-0.5 text-[9.5px] font-medium tracking-[0.06em] text-muted uppercase ring-1 ring-line-2 ring-inset">Concept</span>
        <button type="button" onClick={() => useNav.getState().set(false)} aria-label="Close menu" className="-mr-1.5 ml-auto flex size-8 items-center justify-center rounded-[6px] text-muted hover:bg-panel-3 hover:text-ink">
          <X className="size-4" />
        </button>
      </div>
      <div className="shrink-0 px-2 pb-2">
        <button type="button" onClick={() => openAsk()} className="flex h-9 w-full items-center gap-2.5 rounded-[8px] bg-panel-2 px-2.5 text-left text-[12.5px] text-muted ring-1 ring-line-2 transition-colors ring-inset hover:text-ink">
          <Search className="size-[15px] shrink-0" />
          <span className="flex-1">Find or ask Luna</span>
          <Kbd>/</Kbd>
        </button>
      </div>
      <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-3">
        <div className="flex flex-col gap-px">
          <Row icon={Sparkles} label="Today" sub="Kent · brief and today's decisions" active={!panel && exec} onClick={goToday} />
          <Row icon={MapIcon} label="Digital twin" sub="The live campus" active={!panel && !exec} onClick={goTwin} />
          {pages("Top").map(row)}
        </div>
        {g2 ? (
          <Group label="Sites">
            {SITES.map((s) => (
              <Row key={s.id} icon={s.id === "kent" ? Building2 : Sprout} label={s.name} sub={s.sub} active={!panel && !exec && (s.id === "barrie") === barrie} onClick={() => (useBarrie.getState().setSite(s.id), go(null))} />
            ))}
          </Group>
        ) : null}
        {GROUPS.map((g) => (
          <Group key={g.label} label={g.label} holds={g.items.some((e) => e.id === panel)}>
            {g.items.map(row)}
          </Group>
        ))}
      </div>
      <Foot views={g2} />
    </>
  );
}

/** Who you're viewing as, and the demo's own controls. */
function Foot({ views }: { views: boolean }) {
  const role = useTwin((s) => s.role);
  const touring = useTwin((s) => s.tour.active);
  const st = () => useTwin.getState();
  const small = "flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[7px] text-[12px] text-muted transition-colors hover:bg-panel-3 hover:text-ink [&>svg]:size-3.5";
  return (
    <div className="flex shrink-0 flex-col gap-1 border-t border-line p-2">
      <div role="radiogroup" aria-label="Viewing as" className="flex gap-0.5 rounded-[8px] bg-panel-3 p-0.5">
        {PEOPLE.map((p) => (
          <button
            key={p.role}
            type="button"
            role="radio"
            aria-checked={p.role === role}
            title={`View as ${p.title}, ${p.name}`}
            onClick={() => st().setRole(p.role)}
            className={cn("h-7 min-w-0 flex-1 truncate rounded-[6px] px-2 text-[12px] font-medium transition-colors", p.role === role ? "bg-solid text-on-solid" : "text-muted hover:text-ink")}
          >
            {p.title}
          </button>
        ))}
      </div>
      <div className="flex gap-0.5">
        {views ? (
          <button type="button" title="Today, Cockpit, saved views, looks" onClick={() => useViews.getState().setOpen(true)} className={small}>
            <Palette /> Views
          </button>
        ) : null}
        <button type="button" title="Thirteen steps, about two minutes" onClick={() => st().setTour({ active: !touring, step: 0 })} className={small}>
          <Play /> {touring ? "Exit demo" : views ? "Demo" : "Guided demo"}
        </button>
        <button type="button" title="Restart the simulation" onClick={() => st().reset()} className={small}>
          <RotateCcw /> Reset
        </button>
      </div>
    </div>
  );
}

const SHUT_KEY = "luna.nav.shut";
function readShut(): Record<string, boolean> {
  try {
    return JSON.parse(window.localStorage.getItem(SHUT_KEY) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** A heading that folds its rows. It opens by itself when it holds the page on screen, so you can always see where you are. */
function Group({ label, holds = false, children }: { label: string; holds?: boolean; children: ReactNode }) {
  const [shut, setShut] = useState(() => (readShut()[label] ?? label === "Workspace") && !holds);
  useEffect(() => {
    if (holds) setShut(false);
  }, [holds]);
  const toggle = () => {
    const next = !shut;
    setShut(next);
    try {
      window.localStorage.setItem(SHUT_KEY, JSON.stringify({ ...readShut(), [label]: next }));
    } catch {
      /* private mode: lasts for this visit */
    }
  };
  return (
    <div>
      <button type="button" aria-expanded={!shut} onClick={toggle} className="group flex h-7 w-full items-center gap-1 rounded-[6px] px-2.5 text-left text-[11.5px] font-medium text-muted transition-colors hover:text-ink">
        {label}
        <ChevronDown className={cn("size-3 transition-[transform,opacity]", shut ? "-rotate-90" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100")} />
      </button>
      {shut ? null : <div className="flex flex-col gap-px">{children}</div>}
    </div>
  );
}

function Row({ icon: Icon, label, sub, active, count, onClick }: { icon: LucideIcon; label: string; sub: string; active?: boolean; count?: number; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // On a short window the list scrolls: where you are is always in view.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      title={sub}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-[30px] w-full shrink-0 items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13px] transition-colors", active ? "bg-panel-4 font-medium text-ink" : "text-ink-2 hover:bg-panel-3 hover:text-ink")}
    >
      <Icon className={cn("size-[15px] shrink-0", active ? "text-ink" : "text-muted")} strokeWidth={1.9} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count ? <span className="shrink-0 rounded-full bg-warn-soft px-1.5 font-mono text-[10.5px] leading-[18px] text-warn-ink tabular-nums">{count}</span> : null}
    </button>
  );
}

/** Seconds and easing of the push (the app's slide in src/index.css matches). */
const NAV_PUSH_S = 0.34;
const NAV_EASE = [0.32, 0.72, 0, 1] as const;

/**
 * Pushes the app over while the menu is open: sets [data-nav] on the root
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
