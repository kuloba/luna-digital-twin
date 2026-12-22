import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ChevronUp, Map as MapIcon, Minimize2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { cameraNav, type SliceView } from "@/lib/camera-nav";
import { hudInsets, isGraphite2 } from "@/lib/hud";
import { cn } from "@/lib/format";
import { isDockLook } from "@/lib/skins";
import { currentLook } from "@/lib/theme";
import { CAMPUS_OUTLINE } from "@/sim/layout";
import { axesFor, facing, sideOf, SPACES, toSlice, type Axes } from "@/sim/section";
import { useTwin } from "@/sim/store";
import { stepSlice, useSliceUi } from "./slice-ui";

/**
 * The slice map: where you are in a side view. It is a plan of the campus
 * turned to face the way you are looking, so left and right match the picture
 * and up is further in. The line is the cut: everything below it is left out
 * of the view. Drag on the plan to put the cut anywhere, or drag the slider
 * beside it to go straight in and out. The arrow keys do the same.
 */

const MAP_W = 178;
const MAP_H = 144;
/** Room round the drawing for the line's stroke. */
const EDGE = 2;

type Seen = SliceView & { x: number; y: number };

/** Follows the camera while it is in a side view. */
function useSlice(): Seen | undefined {
  const [seen, setSeen] = useState<Seen>();
  useEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const v = cameraNav.slice?.read();
      let key = "";
      let next: Seen | undefined;
      if (v) {
        const ins = hudInsets(window.innerWidth);
        // The dock's tabs stand a little above the line the camera frames to.
        next = { ...v, x: ins.left, y: ins.bottom + (isDockLook(currentLook()) ? 24 : 0) };
        key = [v.azimuth.toFixed(3), v.d.toFixed(2), v.left.toFixed(2), v.right.toFixed(2), ins.left, ins.bottom].join();
      }
      if (key === last) return;
      last = key;
      setSeen(next);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return seen;
}

export function SliceMap() {
  const seen = useSlice();
  const open = useSliceUi((s) => s.open);
  const setOpen = useSliceUi((s) => s.setOpen);
  // Granite's insets already count its timeline; elsewhere the canvas ends above the time bar.
  const bottom = seen ? (isGraphite2() ? `${seen.y}px` : `calc(var(--tb, 0px) + ${seen.y}px)`) : undefined;
  return (
    <AnimatePresence>
      {seen ? (
        <motion.div
          key={open ? "map" : "pill"}
          data-slice-map={open ? "open" : "folded"}
          className="pointer-events-auto absolute z-[21] panel"
          style={{ left: seen.x, bottom }}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8, transition: { duration: 0.1 } }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {open ? <OpenMap seen={seen} onFold={() => setOpen(false)} /> : <Folded onOpen={() => setOpen(true)} />}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function Folded({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} title="Open the slice map" className="flex h-9 items-center gap-2 px-3 text-[12.5px] font-medium text-ink-2 hover:text-ink pointer-coarse:h-11">
      <MapIcon className="size-4" />
      Slice map
    </button>
  );
}

function OpenMap({ seen, onFold }: { seen: Seen; onFold: () => void }) {
  const a = useMemo(() => axesFor(seen.azimuth), [seen.azimuth]);
  const mid = (seen.left + seen.right) / 2;
  const width = seen.right - seen.left;
  const whole = seen.d < 0.05;
  const at = facing(a, mid, seen.d, width);
  const title = whole ? "Whole campus" : at ? (at.row ? `${at.space.tag} · ${at.row}` : at.space.name) : "Past the last room";
  const sub = [`From the ${sideOf(seen.azimuth)}`, whole ? null : `${Math.round(seen.d)} m in`].filter(Boolean).join(" · ");
  return (
    <div
      className="w-[232px] p-2.5"
      onWheel={(e) => {
        if (!e.ctrlKey) cameraNav.slice?.nudge(-e.deltaY * 0.08);
      }}
    >
      <div className="flex items-start gap-0.5 pb-2 pl-0.5">
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[12.5px] font-medium text-ink">{title}</div>
          <div className="mt-0.5 truncate text-[11px] text-muted">{sub}</div>
        </div>
        <Btn label="Further in (↑)" onClick={() => stepSlice(1)}>
          <ChevronUp className="size-4" />
        </Btn>
        <Btn label="Back out (↓)" onClick={() => stepSlice(-1)}>
          <ChevronDown className="size-4" />
        </Btn>
        <Btn label="Fold the slice map" onClick={onFold}>
          <Minimize2 className="size-3.5" />
        </Btn>
      </div>
      <Plan seen={seen} a={a} title={title} here={whole ? undefined : at?.space.id} />
    </div>
  );
}

function Btn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-7 shrink-0 items-center justify-center rounded-[7px] text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink pointer-coarse:size-10">
      {children}
    </button>
  );
}

function Plan({ seen, a, title, here }: { seen: Seen; a: Axes; title: string; here?: string }) {
  const k = Math.min((MAP_W - EDGE * 2) / (a.u1 - a.u0), (MAP_H - EDGE * 2) / a.depth);
  const h = a.depth * k + EDGE * 2;
  const x = (u: number) => MAP_W / 2 + (u - (a.u0 + a.u1) / 2) * k;
  const y = (d: number) => h - EDGE - d * k;
  // The plan only changes when you turn; the line moves over it.
  const plan = useMemo(() => {
    const pt = (px: number, pz: number) => {
      const [u, d] = toSlice(a, px, pz);
      return [x(u), y(d)] as const;
    };
    const poly = (ps: (readonly [number, number])[]) => ps.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
    return {
      outline: poly(CAMPUS_OUTLINE.map(([px, pz]) => pt(px, pz))),
      spaces: SPACES.map((s) => {
        const [x0, z0, x1, z1] = s.bounds;
        const ps = [pt(x0, z0), pt(x1, z0), pt(x1, z1), pt(x0, z1)];
        const wide = Math.max(...ps.map((q) => q[0])) - Math.min(...ps.map((q) => q[0]));
        return { ...s, points: poly(ps), at: pt((x0 + x1) / 2, (z0 + z1) / 2), fits: wide > s.tag.length * 4.6 };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a]);
  const picked = useTwin((s) => (s.selectedId && !s.sim.amrs[s.selectedId] ? s.sim.assets[s.selectedId]?.position : undefined));
  const dot = picked ? toSlice(a, picked[0], picked[2]) : undefined;

  const svg = useRef<SVGSVGElement>(null);
  const grabbed = useRef(false);
  const put = (e: ReactPointerEvent, glide: boolean) => {
    const r = svg.current!.getBoundingClientRect();
    const u = (e.clientX - r.left - MAP_W / 2) / k + (a.u0 + a.u1) / 2;
    cameraNav.slice?.to({ d: (h - EDGE - (e.clientY - r.top)) / k, u }, glide);
  };

  const line = y(seen.d);
  // The part of the campus on screen: the band between the panels, from the cut on back.
  const x0 = Math.max(0, x(seen.left)), x1 = Math.min(MAP_W, x(seen.right));
  const band = Math.max(4, x1 - x0);

  return (
    <div className="flex gap-2">
      <svg
        ref={svg}
        data-slice-plan
        width={MAP_W}
        height={h}
        role="img"
        aria-label={`Plan of the campus, cut at ${title}`}
        className="block shrink-0 cursor-crosshair touch-none select-none"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          grabbed.current = true;
          put(e, true);
        }}
        onPointerMove={(e) => grabbed.current && put(e, false)}
        onPointerUp={() => (grabbed.current = false)}
        onPointerCancel={() => (grabbed.current = false)}
      >
        <polygon points={plan.outline} className="fill-ink/5 stroke-ink/20" strokeWidth={1} />
        {plan.spaces.map((s) => (
          <polygon key={s.id} points={s.points} strokeWidth={0.75} className={cn("stroke-ink/25", s.id === here ? "fill-select/25" : "fill-panel/70")}>
            <title>{s.name}</title>
          </polygon>
        ))}
        {/* In front of the cut: not drawn in the view, so faded here. */}
        <rect x={0} y={line} width={MAP_W} height={Math.max(0, h - line)} className="pointer-events-none fill-panel/75" />
        <rect x={x0} y={0} width={band} height={Math.max(0, line)} className="pointer-events-none fill-select/12" />
        {plan.spaces.map((s) =>
          s.fits ? (
            <text key={s.id} x={s.at[0]} y={s.at[1] + 2.8} textAnchor="middle" fontSize={8} className={cn("pointer-events-none", s.id === here ? "fill-ink" : "fill-muted")}>
              {s.tag}
            </text>
          ) : null,
        )}
        {dot ? <circle cx={x(dot[0])} cy={y(dot[1])} r={3} strokeWidth={1.5} className="pointer-events-none fill-select stroke-panel" /> : null}
        <line x1={0} x2={MAP_W} y1={line} y2={line} strokeWidth={1} strokeDasharray="2 3" className="pointer-events-none stroke-select/60" />
        <line x1={x0} x2={x0 + band} y1={line} y2={line} strokeWidth={2.5} strokeLinecap="round" className="pointer-events-none stroke-select" />
      </svg>
      <DepthSlider d={seen.d} depth={a.depth} h={h} title={title} />
    </div>
  );
}

/** The depth on its own: straight in and out, level with the line on the plan. */
function DepthSlider({ d, depth, h, title }: { d: number; depth: number; h: number; title: string }) {
  const el = useRef<HTMLDivElement>(null);
  const grab = useRef<number | null>(null);
  const run = h - EDGE * 2;
  const top = EDGE + run * (1 - d / depth);
  const put = (e: ReactPointerEvent, glide: boolean) => {
    const r = el.current!.getBoundingClientRect();
    cameraNav.slice?.to({ d: (1 - (e.clientY - (grab.current ?? 0) - r.top - EDGE) / run) * depth }, glide);
  };
  const onKey = (e: ReactKeyboardEvent) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by === undefined && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    cameraNav.slice?.to({ d: e.key === "Home" ? 0 : e.key === "End" ? depth : d + by! }, true);
  };
  return (
    <div
      ref={el}
      data-slice-slider
      role="slider"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label="How far into the campus the view is cut"
      aria-valuemin={0}
      aria-valuemax={Math.round(depth)}
      aria-valuenow={Math.round(d)}
      aria-valuetext={`${Math.round(d)} metres in, ${title}`}
      title="Drag to slice through the campus"
      onKeyDown={onKey}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        // Taken by the handle, it moves from where it is; elsewhere on the track it comes to the pointer.
        const off = e.clientY - e.currentTarget.getBoundingClientRect().top - top;
        const onHandle = Math.abs(off) < 10;
        grab.current = onHandle ? off : 0;
        if (!onHandle) put(e, true);
      }}
      onPointerMove={(e) => grab.current !== null && put(e, false)}
      onPointerUp={() => (grab.current = null)}
      onPointerCancel={() => (grab.current = null)}
      className="group/slide relative w-[26px] shrink-0 cursor-ns-resize touch-none rounded-[8px] outline-none select-none focus-visible:ring-2 focus-visible:ring-select-line"
      style={{ height: h }}
    >
      <span aria-hidden className="absolute left-1/2 w-1 -translate-x-1/2 rounded-full bg-ink/12" style={{ top: EDGE, height: run }} />
      <span aria-hidden className="absolute left-1/2 w-1 -translate-x-1/2 rounded-full bg-select" style={{ top, height: Math.max(0, h - EDGE - top) }} />
      <span
        aria-hidden
        className="absolute left-1/2 h-2.5 w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-select shadow-[0_0_0_2px_var(--color-panel),0_1px_4px_rgb(15_27_42/0.35)] transition-transform group-hover/slide:scale-110"
        style={{ top }}
      />
    </div>
  );
}
