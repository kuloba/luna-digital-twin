import { AnimatePresence, motion } from "motion/react";
import { revealTwin } from "@/studio/state";
import { Bell, Check, ChevronDown, Clock, Gauge, MapPin, Moon, Pencil, Plus, Power, RefreshCw, Sparkles, Sun, Trash2, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { CLASSIC, draftSkin, scenePalette, skinVars, type Draft, type Mode, type SkinSpec } from "@/lib/skins";
import { allSkins } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { clockNow } from "@/lib/clock";
import { Kbd } from "./ui";
import { capture, clockHHMM, describe, TRIGGER_ZONES, triggerLabel, useViews, type SavedView, type ViewTrigger } from "@/sim/views";
import type { ZoneId } from "@/sim/types";

/**
 * The header's Views menu: which view you're in (Today, Cockpit, saved views)
 * first, the theme last. Light and dark in its corner; D still flips them.
 */

/* ------------------------------------------------------------------ */
/* Swatches                                                            */
/* ------------------------------------------------------------------ */

interface Look {
  canvas: string;
  ground: string;
  glass: string;
  glassEdge: string;
  slab: string;
  ink: string;
  slabInk: string;
  accent: string;
}

function lookOf(s: SkinSpec, mode: Mode): Look {
  if (s.id === "classic") {
    return mode === "light"
      ? { canvas: "#eef1f4", ground: "#e6eaee", glass: "rgb(255 255 255 / 0.78)", glassEdge: "rgb(255 255 255 / 0.9)", slab: "#ffffff", ink: "#0f1b2a", slabInk: "#0f1b2a", accent: CLASSIC.accent }
      : { canvas: "#0b121b", ground: "#111a25", glass: "rgb(26 37 50 / 0.85)", glassEdge: "rgb(200 220 245 / 0.12)", slab: "#121b26", ink: "#e8eef5", slabInk: "#e8eef5", accent: "#3b74f0" };
  }
  const v = skinVars(s, mode);
  const p = scenePalette(s, mode);
  return {
    canvas: p.bg,
    ground: p.ground,
    glass: v["--sk-glass-a"],
    glassEdge: mode === "light" ? "rgb(255 255 255 / 0.75)" : "rgb(255 255 255 / 0.12)",
    slab: s.slab ? v["--slab-bg"] : v["--color-panel"],
    ink: v["--color-ink"],
    slabInk: s.slab ? v["--slab-ink"] : v["--color-ink"],
    accent: s.accent,
  };
}

/** A tiny console: the twin's ground, a glass card and a black card with the accent mark. */
function SkinPreview({ spec, mode, className }: { spec: SkinSpec; mode: Mode; className?: string }) {
  const l = lookOf(spec, mode);
  const r = Math.max(3, Math.round(spec.radius * 0.38));
  return (
    <div className={cn("relative overflow-hidden", className)} style={{ background: `radial-gradient(120% 90% at 30% 20%, ${l.ground}, ${l.canvas})` }}>
      {/* the campus slab, faintly */}
      <div className="absolute top-[22%] left-[10%] h-[58%] w-[46%] rotate-[-8deg] rounded-[3px] opacity-70" style={{ background: l.ground, boxShadow: `0 0 0 1px ${mode === "light" ? "rgb(0 0 0 / 0.05)" : "rgb(255 255 255 / 0.05)"}` }} />
      <div className="absolute top-[18%] bottom-[18%] left-[9%] flex w-[40%] flex-col gap-[5px] p-[6px]" style={{ background: l.glass, borderRadius: r, boxShadow: `inset 0 0 0 1px ${l.glassEdge}` }}>
        <span className="h-[4px] w-[62%] rounded-full opacity-80" style={{ background: l.ink }} />
        <span className="h-[3px] w-[40%] rounded-full opacity-40" style={{ background: l.ink }} />
        <span className="mt-auto h-[3px] w-[70%] rounded-full opacity-25" style={{ background: l.ink }} />
      </div>
      <div className="absolute top-[18%] right-[9%] bottom-[18%] flex w-[38%] flex-col items-start gap-[5px] p-[6px]" style={{ background: l.slab, borderRadius: r, boxShadow: spec.id === "classic" ? "0 0 0 1px rgb(15 27 42 / 0.08)" : "none" }}>
        <span className="grid grid-cols-4 gap-[3px] opacity-60">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="size-[3px] rounded-full" style={{ background: l.slabInk }} />
          ))}
        </span>
        <span className="mt-auto size-[9px] rounded-full" style={{ background: l.accent }} />
      </div>
    </div>
  );
}

/** The header button's mark: glass beside black, with the accent. */
function Swatch({ spec, mode }: { spec: SkinSpec; mode: Mode }) {
  const l = lookOf(spec, mode);
  return (
    <span className="relative flex size-[18px] overflow-hidden rounded-full ring-1 ring-line-2">
      <span className="h-full w-1/2" style={{ background: l.glass === l.slab ? l.canvas : l.ground }} />
      <span className="h-full w-1/2" style={{ background: spec.id === "classic" ? (mode === "light" ? "#0f1b2a" : "#e8eef5") : l.slab }} />
      <span className="absolute top-1/2 left-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[1.5px] ring-white/80" style={{ background: l.accent }} />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Header button + modal                                               */
/* ------------------------------------------------------------------ */

export function LooksButton() {
  const theme = useTwin((s) => s.theme);
  const skinId = useTwin((s) => s.skin);
  const exec = useTwin((s) => s.exec);
  useTwin((s) => s.customSkins);
  const open = useViews((s) => s.open);
  const setOpen = useViews((s) => s.setOpen);
  const spec = allSkins().find((s) => s.id === skinId) ?? CLASSIC;
  // The button names the view you're in, since Today and Cockpit live in here now.
  const label = exec ? "Today" : "Cockpit";
  return (
    <>
      <button
        type="button"
        data-looks-button
        onClick={() => setOpen(!open)}
        title="Views and theme"
        aria-label={`Views: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={cn("control flex h-8 shrink-0 items-center gap-2 pr-2 pl-1.5 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink pointer-coarse:h-10", open && "text-ink")}
      >
        <Swatch spec={spec} mode={theme} />
        <span className="whitespace-nowrap">{label}</span>
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {createPortal(<AnimatePresence>{open ? <LooksMenu key="m" onClose={() => setOpen(false)} /> : null}</AnimatePresence>, document.body)}
    </>
  );
}

/**
 * One modal, read top to bottom in order of how often it's used: which view
 * you're in (Today, Cockpit, then the ones you saved), and last, how it all
 * looks. Light and dark sit in the corner. The theme list stays folded until
 * asked for, and hovering a theme puts it on the app live; leaving the list
 * puts back the one you had unless you clicked.
 */
function LooksMenu({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || t.closest("[data-looks-button]")) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [onClose]);
  // A large sheet centred on the window over a faint dim (the one the hamburger
  // drawer used to have), light enough that a hovered theme still reads behind it.
  return (
    <>
      <motion.div
        key="scrim"
        aria-hidden
        data-views-scrim
        onPointerDown={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        className="fixed inset-0 z-[60] bg-[#0f1a28]/20 backdrop-blur-[2px]"
      />
      <div className="pointer-events-none fixed inset-0 z-[61] flex items-center justify-center p-6">
        <motion.div
          ref={ref}
          data-hud
          data-views-menu
          role="dialog"
          aria-modal="true"
          aria-label="Views and theme"
          initial={{ opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          className="panel scroll-thin pointer-events-auto flex max-h-[min(860px,calc(100vh-48px))] w-[min(720px,calc(100vw-48px))] flex-col overflow-y-auto p-6"
        >
          <header className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-medium text-ink">Views and theme</h2>
            <span className="flex items-center gap-2">
              <ModeSwitch />
              <button type="button" onClick={onClose} aria-label="Close" className="grid size-7 place-items-center rounded-full text-muted transition-colors hover:bg-panel-3 hover:text-ink">
                <X className="size-4" />
              </button>
            </span>
          </header>
          <Modes onClose={onClose} />
          <SavedViews onClose={onClose} />
          <ThemeSection />
        </motion.div>
      </div>
    </>
  );
}

function ModeSwitch() {
  const theme = useTwin((s) => s.theme);
  const setTheme = useTwin((s) => s.setTheme);
  return (
    <div className="inline-flex rounded-full bg-panel-3 p-0.5" role="radiogroup" aria-label="Light or dark">
      {(["light", "dark"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={theme === m}
          aria-label={m === "light" ? "Light" : "Dark"}
          title={`${m === "light" ? "Light" : "Dark"} (D)`}
          onClick={() => setTheme(m)}
          className={cn("grid h-6 w-7 place-items-center rounded-full transition-colors", theme === m ? "bg-panel text-ink shadow-[0_0_0_1px_var(--color-line-2)]" : "text-muted hover:text-ink")}
        >
          {m === "light" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Today and Cockpit                                                   */
/* ------------------------------------------------------------------ */

const MODES = [
  { id: "today", name: "Today", sub: "The brief and what to decide", icon: <Sparkles /> },
  { id: "cockpit", name: "Cockpit", sub: "The full operating view", icon: <Gauge /> },
] as const;

function Modes({ onClose }: { onClose: () => void }) {
  const exec = useTwin((s) => s.exec);
  const on = exec ? "today" : "cockpit";
  const go = (id: (typeof MODES)[number]["id"]) => {
    const st = useTwin.getState();
    if (id !== on) {
      if (id === "today") st.setExec(true);
      else st.land("SITE");
    }
    onClose();
  };
  return (
    <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label="View">
      {MODES.map((m) => {
        const active = m.id === on;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => go(m.id)}
            className={cn("group/mode flex items-start gap-2.5 rounded-[12px] p-2.5 text-left ring-1 transition-colors ring-inset", active ? "bg-select-soft ring-select-line" : "bg-panel-2 ring-line hover:ring-line-2")}
          >
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-[9px] [&>svg]:size-4", active ? "bg-select text-white" : "bg-panel-3 text-muted group-hover/mode:text-ink")}>{m.icon}</span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                {m.name}
                {active ? <Check className="ml-auto size-3.5 text-select" /> : <span className="ml-auto"><Kbd>E</Kbd></span>}
              </span>
              <span className="mt-0.5 text-[11px] leading-[1.35] text-muted">{m.sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Theme: colour themes and whole-app looks, one list                  */
/* ------------------------------------------------------------------ */

const IDEAS = ["Basil green, calm", "Ocean night, high contrast", "Lavender, soft and airy", "Mono, sharp and technical"];

/** Classic first, then the looks, then the colour themes LUNA drafted. */
function themeList(): SkinSpec[] {
  const all = allSkins();
  const built = all.filter((s) => !s.custom && !s.look);
  return [...built.filter((s) => s.id === "classic"), ...built.filter((s) => s.id !== "classic"), ...all.filter((s) => s.look), ...all.filter((s) => s.custom)];
}

/** What clicking a theme does to light/dark: a look opens in the mode it was drawn for; a colour theme keeps yours. */
const modeFor = (s: SkinSpec, current: Mode): Mode => (s.look && s.mode ? s.mode : current);

function ThemeSection() {
  const theme = useTwin((s) => s.theme);
  const skinId = useTwin((s) => s.skin);
  const custom = useTwin((s) => s.customSkins);
  const [open, setOpen] = useState(true);
  const [drafting, setDrafting] = useState(false);
  const list = useMemo(themeList, [custom]); // eslint-disable-line react-hooks/exhaustive-deps
  /* Live preview. `base` is the theme you had before hovering; it comes back when the
     pointer leaves the list, unless a click made the hovered one yours. A short dwell keeps a
     sweep across the grid from repainting the 3D for every tile it crosses. */
  const base = useRef<{ skin: string; theme: Mode } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [previewing, setPreviewing] = useState<string>();
  const put = (s: SkinSpec, mode: Mode) => {
    const st = useTwin.getState();
    st.setSkin(s.id);
    st.setTheme(mode);
  };
  const preview = (s: SkinSpec) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const st = useTwin.getState();
      if (!base.current) base.current = { skin: st.skin, theme: st.theme };
      put(s, s.id === base.current.skin ? base.current.theme : modeFor(s, base.current.theme));
      setPreviewing(s.id);
    }, 140);
  };
  const revert = () => {
    window.clearTimeout(timer.current);
    const b = base.current;
    base.current = null;
    setPreviewing(undefined);
    if (!b) return;
    const st = useTwin.getState();
    st.setSkin(b.skin);
    st.setTheme(b.theme);
  };
  const commit = (s: SkinSpec) => {
    window.clearTimeout(timer.current);
    const st = useTwin.getState();
    const was = base.current ?? { skin: st.skin, theme: st.theme };
    base.current = null;
    setPreviewing(undefined);
    put(s, s.id === was.skin ? was.theme : modeFor(s, was.theme));
  };
  // Closing the menu mid-preview puts your theme back.
  const revertRef = useRef(revert);
  revertRef.current = revert;
  useEffect(() => () => revertRef.current(), []);
  useEffect(() => {
    if (!open) revertRef.current();
  }, [open]);
  const current = list.find((s) => s.id === (base.current?.skin ?? skinId)) ?? CLASSIC;
  const shown = list.find((s) => s.id === previewing);
  return (
    <section className="mt-4 border-t border-line pt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="-mx-1.5 flex w-[calc(100%+12px)] items-center gap-2.5 rounded-[9px] px-1.5 py-1 text-left transition-colors hover:bg-panel-3">
        <Swatch spec={current} mode={base.current?.theme ?? theme} />
        <span className="text-[12px] font-medium text-ink">Theme</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{shown ? <>Previewing {shown.name}</> : current.name}</span>
        <ChevronDown className={cn("size-3.5 text-muted transition-transform", open && "rotate-180")} />
      </button>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div key="themes" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }} className="overflow-hidden">
            <div className="grid grid-cols-3 gap-x-2.5 gap-y-3 pt-3 sm:grid-cols-5" onPointerLeave={revert} role="radiogroup" aria-label="Theme">
              {list.map((s) => (
                <ThemeTile key={s.id} spec={s} mode={modeFor(s, base.current?.theme ?? theme)} active={s.id === (base.current?.skin ?? skinId)} hovered={s.id === previewing} onHover={() => preview(s)} onPick={() => commit(s)} />
              ))}
            </div>
            {drafting ? (
              <AskLuna />
            ) : (
              <button type="button" onClick={() => setDrafting(true)} className="mt-3 flex items-center gap-1.5 rounded-full px-1 text-[11.5px] text-muted transition-colors hover:text-ink">
                <Sparkles className="size-3.5 text-select" />
                Describe a theme and LUNA drafts it
              </button>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

function ThemeTile({ spec, mode, active, hovered, onHover, onPick }: { spec: SkinSpec; mode: Mode; active: boolean; hovered: boolean; onHover: () => void; onPick: () => void }) {
  const remove = useTwin((s) => s.removeCustomSkin);
  return (
    <div className="group/tile relative">
      <button
        type="button"
        role="radio"
        aria-checked={active}
        onPointerEnter={(e) => e.pointerType === "mouse" && onHover()}
        onFocus={onHover}
        onClick={onPick}
        title={spec.blurb ?? spec.prompt ?? spec.name}
        className="flex w-full flex-col gap-1 text-left outline-none"
      >
        <span className={cn("block overflow-hidden rounded-[9px] ring-1 transition-shadow", active ? "ring-2 ring-select" : hovered ? "ring-2 ring-line-2" : "ring-line-2 group-hover/tile:shadow-[0_6px_16px_-8px_rgb(0_0_0/0.35)]")}>
          {spec.look ? <LookPreview id={spec.id} mode={mode} /> : <SkinPreview spec={spec} mode={mode} className="h-[54px] w-full" />}
        </span>
        <span className="flex items-center gap-1 px-0.5">
          <span className={cn("truncate text-[11.5px]", active ? "font-medium text-ink" : "text-ink-2")}>{spec.name}</span>
          {spec.custom ? <Sparkles className="size-2.5 shrink-0 text-faint" aria-label="Drafted by LUNA" /> : null}
        </span>
      </button>
      {spec.custom ? (
        <button
          type="button"
          onClick={() => remove(spec.id)}
          title={`Remove ${spec.name}`}
          aria-label={`Remove ${spec.name}`}
          className="absolute top-1 right-1 grid size-4.5 place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover/tile:opacity-100 focus-visible:opacity-100"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}
/** Each look drawn as a tiny screen, so the menu shows the layout change, not just a colour. */
function LookPreview({ id, mode }: { id: string; mode: Mode }) {
  const dark = mode === "dark";
  if (id === "scan") {
    const bg = dark ? "#000" : "#f1f0eb";
    const ink = dark ? "rgb(255 255 255 / 0.85)" : "rgb(0 0 0 / 0.8)";
    const hair = dark ? "rgb(255 255 255 / 0.14)" : "rgb(0 0 0 / 0.14)";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: bg }}>
        <span
          className="absolute top-[12px] left-[6px] h-[28px] w-[46px] -skew-x-12"
          style={{ backgroundImage: `radial-gradient(${dark ? "#9fe08a" : "#3c6b2a"} 0.6px, transparent 0.9px), radial-gradient(${ink} 0.5px, transparent 0.8px)`, backgroundSize: "3px 3px, 4px 5px", backgroundPosition: "0 0, 1px 2px" }}
        />
        <span className="absolute top-0 right-0 bottom-0 w-[26px]" style={{ boxShadow: `inset 1px 0 0 ${hair}` }}>
          {[6, 11, 16].map((t) => (
            <span key={t} className="absolute right-[3px] left-[3px] h-px" style={{ top: t, background: hair }} />
          ))}
          <svg className="absolute right-[3px] bottom-[6px] left-[3px]" height="14" viewBox="0 0 20 14" preserveAspectRatio="none">
            <path d="M0 11 L3 10 L5 12 L8 7 L10 9 L13 5 L15 7 L18 3" stroke={ink} strokeWidth="0.8" fill="none" />
            <rect x="17" y="2" width="2" height="2" fill={ink} />
          </svg>
        </span>
        <span className="absolute right-[30px] bottom-[3px] left-[4px] h-[4px]" style={{ backgroundImage: `repeating-linear-gradient(90deg, ${ink} 0 1px, transparent 1px 4px)`, opacity: 0.6 }} />
      </span>
    );
  }
  if (id === "graphite2") {
    // a tablet: black bezel, the twin as a rounded screen, a tall white panel, the timeline along the bottom
    const screen = dark ? "radial-gradient(80% 70% at 40% 42%, #2a2a2e, #141416 75%)" : "radial-gradient(80% 70% at 40% 42%, #ffffff, #dcdce0 75%)";
    const face = dark ? "#1f1f22" : "#ffffff";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: "#000" }}>
        <span className="absolute top-[7px] right-[3px] bottom-[12px] left-[3px] rounded-[5px]" style={{ background: screen }} />
        <span className="absolute top-[7px] right-[3px] bottom-[12px] w-[17px] rounded-[5px]" style={{ background: face }} />
        <span className="absolute top-[16px] left-[6px] h-[20px] w-[5px] rounded-full" style={{ background: face }} />
        <span className="absolute right-[4px] bottom-[5px] left-[12px] h-[1.5px] rounded-full" style={{ background: "rgb(255 255 255 / 0.35)" }} />
        <span className="absolute bottom-[3px] left-[4px] size-[5px] rounded-[1.5px]" style={{ boxShadow: "inset 0 0 0 1px rgb(255 255 255 / 0.7)" }} />
        <span className="absolute bottom-[4px] left-[26px] h-[4px] w-px" style={{ background: "#ff6a3d" }} />
      </span>
    );
  }
  if (id === "graphite") {
    const bg = dark ? "radial-gradient(80% 70% at 45% 42%, #2a2a2e, #111113 70%, #0b0b0c)" : "radial-gradient(80% 70% at 45% 42%, #ffffff, #e4e4e7 70%, #d4d4d8)";
    const glass = dark ? "rgb(255 255 255 / 0.12)" : "rgb(255 255 255 / 0.85)";
    const ring = dark ? "rgb(255 255 255 / 0.14)" : "rgb(0 0 0 / 0.1)";
    const ink = dark ? "#f4f4f5" : "#09090b";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: bg }}>
        <span className="absolute top-[5px] right-[8px] left-[8px] h-[2px] rounded-[1px]" style={{ background: dark ? "rgb(255 255 255 / 0.3)" : "rgb(0 0 0 / 0.25)" }} />
        <span className="absolute top-[14px] left-1/2 h-[2px] w-[30px] -translate-x-1/2 rounded-[1px]" style={{ background: ink, opacity: 0.7 }} />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="absolute bottom-[19px] h-[3px] w-[11px] rounded-[1px]" style={{ left: 6 + i * 13, background: i === 0 ? ink : glass, boxShadow: `inset 0 0 0 0.5px ${ring}` }} />
        ))}
        <span className="absolute right-[22px] bottom-[4px] left-[6px] h-[13px] rounded-[2px]" style={{ background: glass, boxShadow: `inset 0 0 0 1px ${ring}` }} />
        <span className="absolute top-[18px] right-[4px] bottom-[4px] w-[14px] overflow-hidden rounded-[2px]" style={{ background: glass, boxShadow: `inset 0 0 0 1px ${ring}` }}>
          <span className="absolute top-[3px] left-[3px] size-[3px] rounded-full" style={{ background: "#4ade80" }} />
        </span>
      </span>
    );
  }
  if (id === "ember" || id === "eleven") {
    const noon = id === "eleven";
    const bg = noon
      ? dark ? "radial-gradient(80% 70% at 45% 40%, #1d4a70, #0a1824 70%, #04090e)" : "radial-gradient(80% 70% at 45% 40%, #ffffff, #d6e6f1 70%, #b9cfde)"
      : dark ? "radial-gradient(80% 70% at 45% 45%, #6b3415, #1a0d06 70%, #0a0604)" : "radial-gradient(80% 70% at 45% 45%, #ffd9b0, #e2c4a4 70%, #cfae8c)";
    const glass = noon ? (dark ? "rgb(210 232 255 / 0.16)" : "rgb(255 255 255 / 0.75)") : dark ? "rgb(255 230 205 / 0.16)" : "rgb(255 255 255 / 0.6)";
    const accent = noon ? "#1689f5" : "#ff6b1a";
    const first = noon ? (dark ? "#f2f8fc" : "#0c1a24") : "#fbf3ea";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: bg }}>
        <span className="absolute top-[5px] right-[8px] left-[8px] h-[3px] rounded-full" style={{ background: glass }} />
        <span className="absolute top-[4px] left-[44px] h-[5px] w-[12px] rounded-full" style={{ boxShadow: `inset 0 0 0 1px ${noon && !dark ? "rgb(12 26 36 / 0.35)" : "rgb(255 255 255 / 0.6)"}` }} />
        <span className="absolute top-[14px] left-1/2 h-[2px] w-[34px] -translate-x-1/2 rounded-full" style={{ background: noon && !dark ? "rgb(12 26 36 / 0.45)" : "rgb(255 255 255 / 0.7)" }} />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="absolute bottom-[19px] h-[3px] w-[11px] rounded-full" style={{ left: 6 + i * 13, background: i === 0 ? first : glass }} />
        ))}
        <span className="absolute right-[22px] bottom-[4px] left-[6px] h-[13px] rounded-[4px]" style={{ background: glass, boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.25)" }} />
        <span className="absolute top-[18px] right-[4px] bottom-[4px] w-[14px] overflow-hidden rounded-[4px]" style={{ background: glass }}>
          <span className="absolute inset-x-[2px] top-[2px] h-[9px] rounded-[3px] opacity-60" style={{ background: accent }} />
        </span>
      </span>
    );
  }
  if (id === "halo") {
    const bg = dark ? "#000" : "#eceef1";
    const pill = dark ? "rgb(255 255 255 / 0.12)" : "rgb(0 0 0 / 0.1)";
    const on = dark ? "#fff" : "#0a0a0c";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: bg }}>
        <span className="absolute top-[4px] left-1/2 flex -translate-x-1/2 gap-[2px]">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-[4px] w-[9px] rounded-full" style={{ background: i === 2 ? on : pill }} />
          ))}
        </span>
        <span className="absolute top-[11px] right-[8px] left-[8px] h-[2px] rounded-full" style={{ background: pill }} />
        <span className="absolute top-[18px] left-[18px] h-[14px] w-[30px] -skew-x-12 rounded-[1px]" style={{ background: dark ? "#151518" : "#fff", boxShadow: `0 0 0 1px ${dark ? "#5b5b63" : "#6b6f78"}` }} />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="absolute bottom-[17px] h-[3px] w-[10px] rounded-full" style={{ left: 6 + i * 12, background: i === 0 ? on : pill }} />
        ))}
        <span className="absolute right-[22px] bottom-[4px] left-[6px] h-[11px] rounded-[4px]" style={{ background: pill }} />
        <span className="absolute top-[17px] right-[4px] bottom-[4px] w-[15px] overflow-hidden rounded-[4px]" style={{ background: pill }}>
          <span className="absolute inset-x-0 top-0 h-[14px]" style={{ background: "radial-gradient(70% 80% at 30% 80%, #c7f6ff, #38d6ff 40%, #1f4dff 75%, #0a1a6b)" }} />
        </span>
      </span>
    );
  }
  if (id === "pulse") {
    const bg = dark ? "#06070d" : "#e8e7f1";
    const dot = dark ? "rgb(200 196 255 / 0.35)" : "rgb(40 30 120 / 0.3)";
    return (
      <span className="relative block h-[54px] w-full" style={{ background: `radial-gradient(${dot} 0.6px, transparent 0.9px) 0 0 / 4px 4px, ${bg}` }}>
        <span className="absolute top-[5px] right-[8px] left-[8px] h-px" style={{ background: `repeating-linear-gradient(90deg, ${dot} 0 1px, transparent 1px 3px)` }} />
        <span className="absolute top-[4px] left-[8px] h-[2px] w-[22px] rounded-full bg-[#d4f25a]" />
        <span className="absolute top-[12px] left-[22px] font-mono text-[9px] leading-none font-bold tracking-[1px]" style={{ color: dark ? "#fff" : "#14132a" }}>
          ⠿⠿
        </span>
        <span className="absolute right-[22px] bottom-[4px] left-[6px] h-[12px] rounded-[5px]" style={{ background: "radial-gradient(120% 100% at 50% 0%, #6f5cff, #241f6b 70%)" }} />
        <span className="absolute top-[17px] right-[4px] bottom-[4px] w-[15px] overflow-hidden rounded-[5px]" style={{ background: dark ? "rgb(38 34 86 / 0.6)" : "rgb(255 255 255 / 0.7)" }}>
          <span className="absolute inset-x-0 top-0 h-[12px]" style={{ background: "radial-gradient(120% 100% at 50% 0%, #a99cff, #241f6b 80%)" }} />
        </span>
      </span>
    );
  }
  // Field
  const page = dark ? "#0b0f14" : "#e7eaee";
  const panel = dark ? "#121821" : "#ffffff";
  const line = dark ? "#253041" : "#d6dbe2";
  return (
    <span className="relative block h-[54px] w-full" style={{ background: page }}>
      <span className="absolute inset-x-0 top-0 h-[7px]" style={{ background: dark ? "#0d1117" : "#0f2a1d" }} />
      <span className="absolute top-[7px] bottom-[6px] left-0 w-[16px]" style={{ background: panel, boxShadow: `inset -1px 0 0 ${line}` }}>
        {[4, 9, 14, 19].map((t, i) => (
          <span key={t} className="absolute left-[3px] h-[2px] rounded-full" style={{ top: t, width: i === 1 ? 10 : 8, background: i === 1 ? "#5b3fd9" : line }} />
        ))}
      </span>
      <span className="absolute top-[7px] right-[20px] left-[16px] h-[9px]" style={{ background: panel, boxShadow: `inset 0 -1px 0 ${line}` }} />
      <span className="absolute top-[7px] right-0 bottom-[6px] w-[20px]" style={{ background: panel, boxShadow: `inset 1px 0 0 ${line}` }} />
      <span className="absolute top-[22px] left-[26px] h-[16px] w-[30px] -skew-x-12 rounded-[1px]" style={{ background: dark ? "#1c2531" : "#ffffff", boxShadow: `0 0 0 1px ${dark ? "#64748b" : "#5d6b7c"}` }} />
      <span className="absolute inset-x-0 bottom-0 h-[6px]" style={{ background: panel, boxShadow: `inset 0 1px 0 ${line}` }}>
        <span className="absolute top-[2px] left-[20px] h-[2px] w-[10px]" style={{ background: "#5b3fd9" }} />
      </span>
    </span>
  );
}

function AskLuna() {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Draft>();
  const add = useTwin((s) => s.addCustomSkin);
  const setSkin = useTwin((s) => s.setSkin);
  const setTheme = useTwin((s) => s.setTheme);
  const go = (prompt = text) => {
    if (!prompt.trim() || busy) return;
    setText(prompt);
    setBusy(true);
    setResult(undefined);
    // A beat to read as "working on it"; the draft itself is instant and runs on this device.
    window.setTimeout(() => {
      const d = draftSkin(prompt);
      add(d.spec);
      setSkin(d.spec.id);
      if (d.spec.mode) setTheme(d.spec.mode);
      setResult(d);
      setBusy(false);
      setText("");
    }, 650);
  };
  return (
    <div className="mt-3">
      <form
        className="mt-2 flex items-center gap-1.5 rounded-[10px] bg-panel-2 p-1 pl-2.5 ring-1 ring-line-2 focus-within:ring-select"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <input
          id="ask-look"
          aria-label="Describe a theme"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Colours, mood, light or dark…"
          className="h-7 min-w-0 flex-1 bg-transparent text-[12px] text-ink outline-none placeholder:text-faint"
        />
        <button type="submit" disabled={!text.trim() || busy} className="h-7 shrink-0 rounded-[7px] bg-select px-2.5 text-[11.5px] font-medium text-white transition-opacity disabled:opacity-40">
          {busy ? "Drafting…" : "Make it"}
        </button>
      </form>
      <AnimatePresence mode="wait" initial={false}>
        {busy ? (
          <motion.div key="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-2.5 h-[3px] overflow-hidden rounded-full bg-panel-3">
            <motion.div className="h-full w-1/3 rounded-full bg-select" animate={{ x: ["-100%", "300%"] }} transition={{ duration: 0.9, repeat: Infinity, ease: "easeInOut" }} />
          </motion.div>
        ) : result ? (
          <motion.p key={result.spec.id} initial={{ opacity: 0, y: 3 }} animate={{ opacity: 1, y: 0 }} className="mt-2.5 text-[11.5px] leading-[1.45] text-muted">
            {result.guessed ? (
              <>No colour words there, so LUNA picked one. Try a colour or a mood.</>
            ) : (
              <>
                <span className="text-ink-2">{result.spec.name}</span> from {result.understood.slice(0, 4).join(" · ")}
              </>
            )}
          </motion.p>
        ) : (
          <motion.div key="ideas" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-2.5 flex flex-wrap gap-1.5">
            {IDEAS.map((i) => (
              <button key={i} type="button" onClick={() => go(i)} className="rounded-full bg-panel-2 px-2 py-[3px] text-[11px] text-muted ring-1 ring-line ring-inset transition-colors hover:text-ink">
                {i}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Saved views                                                         */
/* ------------------------------------------------------------------ */

/** Saved views show this many until asked for the rest. */
const FOLD = 3;

function SavedViews({ onClose }: { onClose: () => void }) {
  const views = useViews((s) => s.views);
  const activeId = useViews((s) => s.activeId);
  const save = useViews((s) => s.save);
  const [editing, setEditing] = useState<string>();
  const [triggerFor, setTriggerFor] = useState<string>();
  const [all, setAll] = useState(false);
  const shown = all || views.length <= FOLD + 1 ? views : views.filter((v, i) => i < FOLD || v.id === activeId || v.id === editing || v.id === triggerFor);
  const hidden = views.length - shown.length;
  return (
    <section className="mt-4">
      <header className="flex items-center justify-between gap-3">
        <h3 className="flex items-baseline gap-1.5 text-[11px] font-medium tracking-[0.06em] text-faint uppercase">
          Saved views <span className="tabular">{views.length}</span>
        </h3>
        <button
          type="button"
          title="Save the camera, layers, selection, time bar and theme"
          onClick={() => {
            const v = save();
            if (v) {
              setEditing(v.id);
              setAll(true);
            }
          }}
          className="-mr-1 flex h-6 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-select-ink transition-colors hover:bg-select-soft"
        >
          <Plus className="size-3.5" />
          Save this view
        </button>
      </header>
      <div className="-mx-1.5 mt-1.5 flex flex-col gap-0.5">
        <AnimatePresence initial={false}>
          {shown.map((v) => (
            <motion.div key={v.id} layout="position" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
              <ViewCard
                view={v}
                index={views.indexOf(v)}
                active={v.id === activeId}
                editing={editing === v.id}
                onEdit={(on) => setEditing(on ? v.id : undefined)}
                triggerOpen={triggerFor === v.id}
                onTrigger={(on) => setTriggerFor(on ? v.id : undefined)}
                onApplied={onClose}
              />
            </motion.div>
          ))}
        </AnimatePresence>
        {views.length === 0 ? <p className="px-1.5 py-4 text-[12px] leading-[1.5] text-muted">Set the twin up the way you like it, then save it here.</p> : null}
      </div>
      {hidden > 0 || (all && views.length > FOLD + 1) ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 flex items-center gap-1 px-0.5 text-[11.5px] text-muted transition-colors hover:text-ink">
          <ChevronDown className={cn("size-3.5 transition-transform", all && "rotate-180")} />
          {all ? "Show fewer" : `Show ${hidden} more`}
        </button>
      ) : null}
    </section>
  );
}
function ViewCard({ view, index, active, editing, onEdit, triggerOpen, onTrigger, onApplied }: { view: SavedView; index: number; active: boolean; editing: boolean; onEdit: (on: boolean) => void; triggerOpen: boolean; onTrigger: (on: boolean) => void; onApplied: () => void }) {
  const apply = useViews((s) => s.apply);
  const rename = useViews((s) => s.rename);
  const remove = useViews((s) => s.remove);
  const update = useViews((s) => s.update);
  const [name, setName] = useState(view.name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      setName(view.name);
      window.setTimeout(() => input.current?.select(), 30);
    }
  }, [editing, view.name]);
  const commit = () => {
    rename(view.id, name);
    onEdit(false);
  };
  return (
    <div className={cn("group/view rounded-[12px] transition-colors", active ? "bg-panel-3" : "hover:bg-panel-2")}>
      <div className="flex items-center gap-3 p-1.5">
        <button
          type="button"
          onClick={() => {
            revealTwin();
            apply(view.id);
            onApplied();
          }}
          className="relative shrink-0"
          aria-label={`Go to ${view.name}`}
        >
          <Thumb view={view} active={active} />
        </button>
        <div className="flex min-w-0 flex-1 flex-col">
          {editing ? (
            <input
              ref={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  onEdit(false);
                }
              }}
              className="-ml-1 h-6 rounded-[6px] bg-panel-2 px-1 text-[12.5px] font-medium text-ink outline-none ring-1 ring-select"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                revealTwin();
                apply(view.id);
                onApplied();
              }}
              className="truncate text-left text-[12.5px] font-medium text-ink"
            >
              {view.name}
            </button>
          )}
          <span className="mt-0.5 truncate text-[11px] text-muted">{describe(view.state)}</span>
          <span className="mt-1 flex items-center gap-1.5">
            {view.trigger ? (
              <button type="button" onClick={() => onTrigger(!triggerOpen)} className="flex min-w-0 items-center gap-1 truncate rounded-full bg-select-soft px-1.5 py-px text-[10.5px] whitespace-nowrap text-select-ink ring-1 ring-select-line ring-inset">
                <Zap className="size-2.5 fill-current" />
                {triggerLabel(view.trigger)}
              </button>
            ) : null}
            {view.state.theme ? (
              <span className="flex shrink-0 items-center text-faint" title={`Brings the ${themeName(view.state.skin)} ${view.state.theme} theme`}>
                {view.state.theme === "dark" ? <Moon className="size-3" /> : <Sun className="size-3" />}
              </span>
            ) : null}
          </span>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 self-stretch py-0.5">
          {index < 9 ? <span className="rounded-[4px] px-1 font-mono text-[10px] text-faint ring-1 ring-line ring-inset">⇧{index + 1}</span> : null}
          <div className="mt-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover/view:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
            <Act title="Trigger" onClick={() => onTrigger(!triggerOpen)} on={triggerOpen}>
              <Zap className="size-3.5" />
            </Act>
            <Act title="Rename" onClick={() => onEdit(true)}>
              <Pencil className="size-3.5" />
            </Act>
            <Act title="Replace with what's on screen now" onClick={() => update(view.id)}>
              <RefreshCw className="size-3.5" />
            </Act>
            <Act title="Delete" onClick={() => remove(view.id)}>
              <Trash2 className="size-3.5" />
            </Act>
          </div>
        </div>
      </div>
      <AnimatePresence initial={false}>{triggerOpen ? <TriggerEditor key="t" view={view} onDone={() => onTrigger(false)} /> : null}</AnimatePresence>
    </div>
  );
}

const themeName = (id?: string) => allSkins().find((s) => s.id === id)?.name ?? "saved";

function Act({ title, onClick, on, children }: { title: string; onClick: () => void; on?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className={cn("grid size-6 place-items-center rounded-[6px] transition-colors hover:bg-panel-3 hover:text-ink", on ? "text-select-ink" : "text-muted")}>
      {children}
    </button>
  );
}

function Thumb({ view, active }: { view: SavedView; active: boolean }) {
  const [broken, setBroken] = useState(false);
  const dark = view.state.theme === "dark";
  return (
    <span className={cn("relative block h-[44px] w-[70px] overflow-hidden rounded-[8px] ring-1", active ? "ring-2 ring-select" : "ring-line-2")}>
      {view.thumb && !broken ? (
        <img src={view.thumb} alt="" draggable={false} onError={() => setBroken(true)} className="size-full object-cover" />
      ) : (
        <span className={cn("grid size-full place-items-center", dark ? "bg-[radial-gradient(circle_at_30%_30%,#2a2420,#0c0a09)] text-white/50" : "bg-[radial-gradient(circle_at_30%_30%,#f6efe5,#dcd2c3)] text-black/35")}>
          <MapPin className="size-4" />
        </span>
      )}
      {active ? <span className="absolute right-1.5 bottom-1.5 size-2 rounded-full bg-select ring-2 ring-white/90" /> : null}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

const KINDS: { kind: ViewTrigger["kind"] | "off"; label: string; icon: React.ReactNode }[] = [
  { kind: "off", label: "Off", icon: <X className="size-3" /> },
  { kind: "alert", label: "Alert", icon: <Bell className="size-3" /> },
  { kind: "time", label: "Time", icon: <Clock className="size-3" /> },
  { kind: "place", label: "Place", icon: <MapPin className="size-3" /> },
  { kind: "open", label: "On open", icon: <Power className="size-3" /> },
];

function TriggerEditor({ view, onDone }: { view: SavedView; onDone: () => void }) {
  const setTrigger = useViews((s) => s.setTrigger);
  const t = view.trigger;
  const kind = t?.kind ?? "off";
  const pick = (k: (typeof KINDS)[number]["kind"]) => {
    if (k === "off") return setTrigger(view.id, undefined);
    if (k === "alert") return setTrigger(view.id, { kind: "alert", severity: "CRITICAL", zone: "ANY" });
    if (k === "time") return setTrigger(view.id, { kind: "time", at: nextMinute() });
    if (k === "place") return setTrigger(view.id, { kind: "place", zone: view.state.focus !== "SITE" ? view.state.focus : "GH" });
    setTrigger(view.id, { kind: "open" });
  };
  const sel = "h-7 rounded-[7px] bg-panel-2 px-2 text-[11.5px] text-ink ring-1 ring-line-2 outline-none ring-inset focus:ring-select";
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden">
      <div className="mx-1.5 mb-1.5 flex flex-col gap-2.5 rounded-[10px] bg-panel-2 p-2.5 ring-1 ring-line ring-inset">
        <div className="text-[11px] text-muted">Switch to this view automatically</div>
        <div className="flex flex-wrap gap-1">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              onClick={() => pick(k.kind)}
              aria-pressed={kind === k.kind}
              className={cn("flex h-6 items-center gap-1 rounded-full px-2 text-[11px] transition-colors", kind === k.kind ? "bg-select text-white" : "bg-panel-3 text-ink-2 hover:text-ink")}
            >
              {k.icon}
              {k.label}
            </button>
          ))}
        </div>
        {t?.kind === "alert" ? (
          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
            When
            <select className={sel} value={t.severity} onChange={(e) => setTrigger(view.id, { ...t, severity: e.target.value as typeof t.severity })}>
              <option value="CRITICAL">a critical alert</option>
              <option value="WARNING">a warning</option>
              <option value="ANY">any alert</option>
            </select>
            opens in
            <select className={sel} value={t.zone} onChange={(e) => setTrigger(view.id, { ...t, zone: e.target.value as ZoneId | "ANY" })}>
              <option value="ANY">any place</option>
              {TRIGGER_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
        ) : t?.kind === "time" ? (
          <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
            Every day at
            <input type="time" className={sel} value={t.at} onChange={(e) => e.target.value && setTrigger(view.id, { kind: "time", at: e.target.value })} />
            <span className="text-faint">twin clock {clockHHMM()}</span>
          </div>
        ) : t?.kind === "place" ? (
          <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
            When I go into
            <select className={sel} value={t.zone} onChange={(e) => setTrigger(view.id, { kind: "place", zone: e.target.value as ZoneId })}>
              {TRIGGER_ZONES.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </div>
        ) : t?.kind === "open" ? (
          <div className="text-[11.5px] text-muted">LUNA opens on this view.</div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <LookToggle view={view} />
          <button type="button" onClick={onDone} className="h-6 rounded-full px-2.5 text-[11px] font-medium text-ink-2 ring-1 ring-line-2 ring-inset hover:text-ink">
            Done
          </button>
        </div>
      </div>
    </motion.div>
  );
}

/** Whether the view brings its theme with it, or keeps the one that's on. */
function LookToggle({ view }: { view: SavedView }) {
  const on = !!view.state.skin;
  const toggle = () => {
    const cur = capture();
    const state = on ? { ...view.state, skin: undefined, theme: undefined } : { ...view.state, skin: cur.skin, theme: cur.theme };
    const views = useViews.getState().views.map((v) => (v.id === view.id ? { ...v, state } : v));
    try {
      localStorage.setItem("luna-twin:views", JSON.stringify(views));
    } catch {
      /* private mode */
    }
    useViews.setState({ views });
  };
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted">
      <input type="checkbox" checked={on} onChange={toggle} className="size-3 accent-[var(--color-select)]" />
      Bring its theme {on ? `(${view.state.theme})` : ""}
    </label>
  );
}

function nextMinute() {
  return clockHHMM(clockNow() + 60_000);
}
