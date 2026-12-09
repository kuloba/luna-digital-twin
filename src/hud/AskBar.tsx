import { AnimatePresence, motion } from "motion/react";
import { Command } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { clockNow } from "@/lib/clock";
import { cn } from "@/lib/format";
import { appBox, hudInsets, isGraphite2 } from "@/lib/hud";
import { insightFor, type Insight, type Subject } from "@/sim/insight";
import { useTwin } from "@/sim/store";
import { askNow, openAsk } from "./CommandSearch";
import { Kbd, LunaMark, StatusMark } from "./ui";

/**
 * The Ask Luna bar, centred over the twin. At rest it is an output: one line
 * about whatever is picked (a row, a tower, a batch, a place, or the campus)
 * and two or three questions worth asking about it. Click the line, or press
 * ⌘K, and the same bar opens into the ask-or-find box (CommandSearch anchors
 * to it), so it is one thing in two states.
 *
 * The line is composed from the twin's simulated data by rules (src/sim/insight.ts),
 * not written by a model. Asking still goes to Luna, whose answers open in the side panel.
 */

/** What the bar is about: the last thing the user picked. */
function useSubject(): Subject {
  const selectedId = useTwin((s) => s.selectedId);
  const plantId = useTwin((s) => s.plantId);
  const batchId = useTwin((s) => s.batchId);
  const focus = useTwin((s) => s.focus);
  const batchLast = useTwin((s) => s.batchPicked);
  if (plantId && selectedId && plantId.startsWith(selectedId)) return { kind: "plant", id: plantId, row: selectedId };
  if (batchLast) return { kind: "batch", id: batchId };
  if (selectedId) return { kind: "asset", id: selectedId };
  if (focus !== "SITE") return { kind: "zone", id: focus };
  return { kind: "site" };
}

/** The insight for the current subject, recomputed as the twin ticks (and as the time bar moves). */
export function useInsight(): Insight {
  const subject = useSubject();
  const sim = useTwin((s) => s.sim);
  const role = useTwin((s) => s.role);
  const key = JSON.stringify(subject);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const out = useMemo(() => insightFor(sim, subject, role, clockNow()), [sim, key, role]);
  lastInsight = out;
  return out;
}

/** The latest read, for the open box to show under its input. */
export let lastInsight: Insight | undefined;

const MAX_W = 760;
const G2_MAX_W = 680;
const GAP = 20;
/** Width the read keeps before any prompt chip gets a place. */
const TEXT_MIN = 300;

/** The dock's box on screen, when it is showing. */
function dockRect(): DOMRect | null {
  const d = document.querySelector<HTMLElement>("[data-ctx-dock]");
  if (!d) return null;
  const r = d.getBoundingClientRect();
  return r.width > 0 ? r : null;
}

/** Where the bar goes: centred over the free part of the twin, never over the header's own controls. */
function usePlacement(ref: React.RefObject<HTMLDivElement | null>) {
  const rp = useTwin((s) => s.rpMode);
  const collapsed = useTwin((s) => s.panelCollapsed);
  const exec = useTwin((s) => s.exec);
  const full = useTwin((s) => s.focusMode);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const bar = el?.parentElement;
    if (!el || !bar) return;
    // the dock can mount after the bar: start watching it the first time it is found
    let watched: Element | null = null;
    let ro: ResizeObserver | null = null;
    let mo: MutationObserver | null = null;
    const watchDock = () => {
      const d = document.querySelector("[data-ctx-dock]");
      if (!d || d === watched || !ro || !mo) return;
      watched = d;
      ro.observe(d);
      mo.observe(d, { attributes: true, attributeFilter: ["class", "style", "data-open"] });
    };
    const measure = () => {
      const hb = bar.getBoundingClientRect();
      let lo = hb.left + 16;
      let hi = hb.right - 16;
      for (const c of Array.from(bar.children) as HTMLElement[]) {
        if (c === el || c.offsetParent === null) continue;
        const r = c.getBoundingClientRect();
        if (!r.width) continue;
        if (c.classList.contains("ml-auto")) {
          // the right-hand group: its first visible child is where it starts
          const kids = (Array.from(c.children) as HTMLElement[]).filter((k) => k.offsetParent !== null && k.getBoundingClientRect().width > 0);
          const first = kids.length ? Math.min(...kids.map((k) => k.getBoundingClientRect().left)) : r.left;
          hi = Math.min(hi, first - GAP);
        } else lo = Math.max(lo, r.right + GAP);
      }
      // The app's box: the left nav panel pushes it over and narrows it.
      const app = appBox();
      const w = app.width;
      const ins = hudInsets(w);
      // Graphite II floats the pill like an alert banner, centred over the dock (left edge to the
      // panel's), so it follows the panel folding and anything that pushes the dock along.
      const g2 = isGraphite2();
      // Graphite II's panel runs the full height of the screen, so it shares the bar's row: stay left of it.
      const panel = g2 ? document.querySelector<HTMLElement>('[data-tour="right-panel"]:not([data-collapsed]):not([data-rp-dock])') : null;
      if (panel) {
        const pr = panel.getBoundingClientRect();
        if (pr.width && pr.top < hb.bottom) hi = Math.min(hi, pr.left - GAP);
      }
      const dr = g2 ? dockRect() : null;
      watchDock();
      const cx = dr ? (dr.left + dr.right) / 2 : app.left + (g2 ? w / 2 : (ins.left + w - ins.right) / 2);
      // over the dock it stays centred: it narrows rather than slide off the dock's centre
      const room = dr ? 2 * Math.max(0, Math.min(cx - lo, hi - cx)) : hi - lo;
      const width = Math.max(0, Math.min(g2 ? G2_MAX_W : MAX_W, room));
      const left = Math.min(Math.max(cx - width / 2, lo), hi - width) - hb.left;
      setBox((b) => (b && Math.abs(b.left - left) < 0.5 && Math.abs(b.width - width) < 0.5 ? b : { left, width }));
    };
    ro = new ResizeObserver(measure);
    mo = new MutationObserver(measure);
    measure();
    ro.observe(bar);
    for (const c of Array.from(bar.children)) if (c !== el) ro.observe(c);
    const right = bar.querySelector(":scope > .ml-auto");
    if (right) for (const c of Array.from(right.children)) ro.observe(c);
    window.addEventListener("resize", measure);
    // Graphite II follows the dock: its size, the classes and data attributes that move it, and the
    // end of any transition (a slide that moves it without resizing it).
    mo.observe(document.documentElement, { attributes: true });
    const onEnd = () => {
      if (isGraphite2()) measure();
    };
    document.addEventListener("transitionend", onEnd);
    // the panel folds and the camera insets settle after a beat
    const t = window.setTimeout(measure, 400);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      document.removeEventListener("transitionend", onEnd);
      window.removeEventListener("resize", measure);
      window.clearTimeout(t);
    };
  }, [ref, rp, collapsed, exec, full]);
  return box;
}

export function AskBar() {
  const ref = useRef<HTMLDivElement>(null);
  const box = usePlacement(ref);
  const open = useTwin((s) => s.searchOpen);
  const ins = useInsight();
  const w = box?.width ?? MAX_W;
  const tiny = w < 300;
  // The read comes first: prompts take what is left once the line has room to say something.
  const chips: typeof ins.prompts = [];
  let room = w - 40 - (ins.tag.length * 7 + 34) - (window.innerWidth >= 1440 ? 52 : 12) - 24;
  for (const p of ins.prompts.slice(0, 3)) {
    const cw = p.label.length * 6.6 + 28;
    if (room - cw < TEXT_MIN) break;
    chips.push(p);
    room -= cw;
  }
  const narrow = !chips.length;
  return (
    <div
      ref={ref}
      data-ask-bar
      data-open={open ? "" : undefined}
      style={box ? { left: box.left, width: box.width } : { left: "50%", width: 0, opacity: 0 }}
      className={cn("absolute top-1/2 flex h-11 -translate-y-1/2 items-center gap-1 pr-1.5 pl-1.5 transition-[left,width,opacity] duration-300", open && "invisible")}
      title="A read from the twin's live (simulated) data. Click to ask Luna or find anything."
    >
      <button type="button" onClick={() => openAsk()} aria-label="Ask Luna or find anything" data-ask-button className="flex h-full min-w-0 flex-1 items-center gap-2.5 pr-1 pl-0.5 text-left">
        <span data-ask-mark className="grid size-8 shrink-0 place-items-center rounded-full">
          <LunaMark className="h-[10px] w-[12px]" />
        </span>
        {tiny ? (
          <span className="truncate text-[13px] text-muted">Ask Luna…</span>
        ) : (
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={`${ins.tag}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.22 }} className="flex min-w-0 flex-1 items-center gap-2">
              <span data-ask-tag className="flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2 text-[11.5px] font-medium whitespace-nowrap">
                <StatusMark mark={ins.tone} size={7} />
                {ins.tag}
              </span>
              <span data-ask-insight className="min-w-0 flex-1 truncate text-[13px]" title={ins.text}>
                {ins.text}
              </span>
            </motion.span>
          </AnimatePresence>
        )}
      </button>
      {narrow ? null : (
        <div className="flex shrink-0 items-center gap-1" data-ask-chips>
          {chips.map((p) => (
            <button key={p.prompt} type="button" data-ask-chip onClick={() => askNow(p.prompt)} title={`Ask Luna: ${p.prompt}`} className="h-7 rounded-full px-2.5 text-[11.5px] font-medium whitespace-nowrap">
              {p.label}
            </button>
          ))}
        </div>
      )}
      <span className="hidden shrink-0 items-center gap-0.5 pr-1 pl-0.5 min-[1440px]:flex" aria-hidden>
        <Kbd>
          <Command className="size-2.5" />
        </Kbd>
        <Kbd>K</Kbd>
      </span>
    </div>
  );
}

/** Where the open box should sit: exactly over the bar, so the bar opens into it. */
export function askBarRect(): DOMRect | undefined {
  const el = document.querySelector<HTMLElement>("[data-ask-bar]");
  if (!el || el.offsetParent === null) return undefined;
  const r = el.getBoundingClientRect();
  return r.width > 200 ? r : undefined;
}

