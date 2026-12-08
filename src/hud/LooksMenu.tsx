import { AnimatePresence, motion } from "motion/react";
import { Bell, Check, Clock, MapPin, Moon, Pencil, Plus, Power, RefreshCw, Sparkles, Sun, Trash2, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { CLASSIC, draftSkin, LOOKS, scenePalette, skinVars, type Draft, type Mode, type SkinSpec } from "@/lib/skins";
import { allSkins } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { clockNow } from "@/lib/clock";
import { capture, clockHHMM, describe, TRIGGER_ZONES, triggerLabel, useViews, type SavedView, type ViewTrigger } from "@/sim/views";
import type { ZoneId } from "@/sim/types";

/**
 * The header's look menu: themes on the left (frosted glass), saved views on
 * the right (the black slab), echoing the reference. Replaces the old
 * light/dark button; D still flips light and dark.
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
/* Header button + popover                                             */
/* ------------------------------------------------------------------ */

export function LooksButton() {
  const theme = useTwin((s) => s.theme);
  const skinId = useTwin((s) => s.skin);
  useTwin((s) => s.customSkins);
  const open = useViews((s) => s.open);
  const setOpen = useViews((s) => s.setOpen);
  const spec = allSkins().find((s) => s.id === skinId) ?? CLASSIC;
  return (
    <>
      <button
        type="button"
        data-looks-button
        onClick={() => setOpen(!open)}
        title="Themes and views"
        aria-label="Themes and views"
        aria-expanded={open}
        className={cn("control flex h-8 shrink-0 items-center gap-2 pr-2.5 pl-1.5 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink pointer-coarse:h-10", open && "text-ink")}
      >
        <Swatch spec={spec} mode={theme} />
        <span className="hidden xl:inline">Views</span>
      </button>
      {createPortal(<AnimatePresence>{open ? <LooksMenu key="m" onClose={() => setOpen(false)} /> : null}</AnimatePresence>, document.body)}
    </>
  );
}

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
  return (
    <motion.div
      ref={ref}
      data-hud
      role="dialog"
      aria-label="Themes and views"
      initial={{ opacity: 0, y: -6, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.985 }}
      transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
      style={{ transformOrigin: "top right" }}
      className="fixed top-[62px] right-4 z-50 flex max-h-[calc(100vh-150px)] w-[min(720px,calc(100vw-32px))] gap-2 max-[760px]:flex-col max-[760px]:overflow-y-auto"
    >
      <ThemesColumn />
      <ViewsColumn onClose={onClose} />
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Themes                                                              */
/* ------------------------------------------------------------------ */

const IDEAS = ["Basil green, calm", "Ocean night, high contrast", "Lavender, soft and airy", "Mono, sharp and technical"];

function ThemesColumn() {
  const theme = useTwin((s) => s.theme);
  const skinId = useTwin((s) => s.skin);
  const custom = useTwin((s) => s.customSkins);
  const skins = useMemo(() => allSkins().filter((s) => !s.look), [custom]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="panel flex w-[296px] shrink-0 flex-col p-4 max-[760px]:w-full">
      <header className="flex items-center justify-between">
        <h2 className="text-[13px] font-medium text-ink">Theme</h2>
        <ModeSwitch />
      </header>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {skins.map((s) => (
          <ThemeCard key={s.id} spec={s} mode={theme} active={s.id === skinId} />
        ))}
      </div>
      <h3 className="mt-4 flex items-baseline justify-between text-[12px] font-medium text-ink">
        Whole-app looks <span className="text-[11px] font-normal text-faint">layout, type, time bar, 3D</span>
      </h3>
      <div className="mt-2 flex flex-col gap-1.5">
        {LOOKS.map((s) => (
          <LookRow key={s.id} spec={s} mode={theme} active={s.id === skinId} />
        ))}
      </div>
      <AskLuna />
    </section>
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
          title={`${m === "light" ? "Light" : "Dark"} (D)`}
          onClick={() => setTheme(m)}
          className={cn("flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors", theme === m ? "bg-panel text-ink shadow-[0_0_0_1px_var(--color-line-2)]" : "text-muted hover:text-ink")}
        >
          {m === "light" ? <Sun className="size-3" /> : <Moon className="size-3" />}
          {m === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

function ThemeCard({ spec, mode, active }: { spec: SkinSpec; mode: Mode; active: boolean }) {
  const setSkin = useTwin((s) => s.setSkin);
  const remove = useTwin((s) => s.removeCustomSkin);
  return (
    <div className="group/card relative">
      <button type="button" onClick={() => setSkin(spec.id)} aria-pressed={active} className="flex w-full flex-col gap-1.5 text-left">
        <span className={cn("block overflow-hidden rounded-[12px] ring-1 transition-shadow", active ? "ring-2 ring-select" : "ring-line-2 group-hover/card:ring-line-2 group-hover/card:shadow-[0_6px_16px_-8px_rgb(0_0_0/0.35)]")}>
          <SkinPreview spec={spec} mode={mode} className="h-[68px] w-full" />
        </span>
        <span className="flex items-center gap-1.5 px-0.5">
          <span title={spec.prompt ?? spec.name} className={cn("truncate text-[12px]", active ? "font-medium text-ink" : "text-ink-2")}>{spec.name}</span>
          {spec.custom ? <Sparkles className="size-3 shrink-0 text-faint" aria-label="Drafted by LUNA" /> : null}
          {active ? <Check className="ml-auto size-3.5 shrink-0 text-select" /> : null}
        </span>
      </button>
      {spec.custom ? (
        <button
          type="button"
          onClick={() => remove(spec.id)}
          title={`Remove ${spec.name}`}
          aria-label={`Remove ${spec.name}`}
          className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover/card:opacity-100 focus-visible:opacity-100"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

/** A whole-app look: a miniature of its layout, its name and what it is for. */
function LookRow({ spec, mode, active }: { spec: SkinSpec; mode: Mode; active: boolean }) {
  const setSkin = useTwin((s) => s.setSkin);
  const setTheme = useTwin((s) => s.setTheme);
  return (
    <button
      type="button"
      // A look first opens in the mode it was drawn for (Scan and Ember are night pieces); D still flips it.
      onClick={() => (setSkin(spec.id), !active && spec.mode && setTheme(spec.mode))}
      aria-pressed={active}
      className={cn("group/look flex items-center gap-3 rounded-[12px] p-1.5 pr-2.5 text-left transition-colors", active ? "bg-select-soft" : "hover:bg-panel-3")}>
      <span className={cn("block shrink-0 overflow-hidden rounded-[8px] ring-1 transition-shadow", active ? "ring-2 ring-select" : "ring-line-2")}>
        <LookPreview id={spec.id} mode={mode} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("text-[12.5px]", active ? "font-medium text-ink" : "text-ink-2")}>{spec.name}</span>
        <span className="truncate text-[11px] text-muted">{spec.blurb}</span>
      </span>
      {active ? <Check className="size-3.5 shrink-0 text-select" /> : null}
    </button>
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
      <span className="relative block h-[54px] w-[84px]" style={{ background: bg }}>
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
  if (id === "graphite") {
    const bg = dark ? "radial-gradient(80% 70% at 45% 42%, #2a2a2e, #111113 70%, #0b0b0c)" : "radial-gradient(80% 70% at 45% 42%, #ffffff, #e4e4e7 70%, #d4d4d8)";
    const glass = dark ? "rgb(255 255 255 / 0.12)" : "rgb(255 255 255 / 0.85)";
    const ring = dark ? "rgb(255 255 255 / 0.14)" : "rgb(0 0 0 / 0.1)";
    const ink = dark ? "#f4f4f5" : "#09090b";
    return (
      <span className="relative block h-[54px] w-[84px]" style={{ background: bg }}>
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
      <span className="relative block h-[54px] w-[84px]" style={{ background: bg }}>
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
      <span className="relative block h-[54px] w-[84px]" style={{ background: bg }}>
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
      <span className="relative block h-[54px] w-[84px]" style={{ background: `radial-gradient(${dot} 0.6px, transparent 0.9px) 0 0 / 4px 4px, ${bg}` }}>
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
    <span className="relative block h-[54px] w-[84px]" style={{ background: page }}>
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
    <div className="mt-4 border-t border-line pt-3.5">
      <label htmlFor="ask-look" className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
        <Sparkles className="size-3.5 text-select" />
        Ask LUNA for a theme
      </label>
      <form
        className="mt-2 flex items-center gap-1.5 rounded-[10px] bg-panel-2 p-1 pl-2.5 ring-1 ring-line-2 focus-within:ring-select"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <input
          id="ask-look"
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
/* Views                                                               */
/* ------------------------------------------------------------------ */

function ViewsColumn({ onClose }: { onClose: () => void }) {
  const views = useViews((s) => s.views);
  const activeId = useViews((s) => s.activeId);
  const save = useViews((s) => s.save);
  const sky = useTwin((s) => s.sky);
  const [editing, setEditing] = useState<string>();
  const [triggerFor, setTriggerFor] = useState<string>();
  return (
    <section data-slab className="panel slab flex min-w-0 flex-1 flex-col p-4 text-ink">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[13px] font-medium text-ink">Views</h2>
          <span className="text-[11px] text-faint tabular">{views.length}</span>
        </div>
        <button
          type="button"
          disabled={sky}
          title={sky ? "Land on a site to save a view" : "Save the camera, layers, selection, time bar and theme"}
          onClick={() => {
            const v = save();
            if (v) setEditing(v.id);
          }}
          className="flex h-7 items-center gap-1 rounded-full bg-select pr-3 pl-2 text-[11.5px] font-medium text-white shadow-[0_4px_12px_-4px_var(--color-select)] transition hover:brightness-110 disabled:opacity-40"
        >
          <Plus className="size-3.5" />
          Save this view
        </button>
      </header>
      <div className="scroll-thin -mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 pb-1">
        <AnimatePresence initial={false}>
          {views.map((v, i) => (
            <motion.div key={v.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 12 }} transition={{ duration: 0.18 }}>
              <ViewCard
                view={v}
                index={i}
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
        {views.length === 0 ? <p className="px-1 py-6 text-center text-[12px] leading-[1.5] text-muted">Set the twin up the way you like it, then save it here.</p> : null}
      </div>
      <p className="mt-2 border-t border-line pt-2.5 text-[10.5px] text-faint">Saved on this device · ⇧1–9 jumps to a view</p>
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
    <span className={cn("relative block h-[58px] w-[92px] overflow-hidden rounded-[10px] ring-1", active ? "ring-2 ring-select" : "ring-line-2")}>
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
