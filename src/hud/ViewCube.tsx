import { AnimatePresence, motion } from "motion/react";
import { Bookmark, BookmarkPlus, Check, ChevronDown, LayoutGrid, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { MathUtils } from "three";
import { cn } from "@/lib/format";
import { cameraNav } from "@/scene/navigation";
import { nextCameraN, twin, useTwin } from "@/sim/store";
import { useViews } from "@/sim/views";

/**
 * The view cube heads the canvas controls. It turns with the camera, so it
 * always shows which side of the campus you're looking from; clicking a face
 * looks straight at that side (the top is the 2D plan), and dragging it
 * orbits the camera. Below it, "Views" opens the camera presets, zoom and
 * turn, and the saved views.
 *
 * North is +z in the world (the truck yard side), east is −x.
 */
export type Face = "top" | "n" | "e" | "s" | "w" | "three";

const SIDE: Record<"n" | "e" | "s" | "w", number> = { n: 0, w: 90, s: 180, e: 270 };
/** Straight on, a hair above the horizon so the floor still reads as a line. */
const SIDE_POLAR = MathUtils.degToRad(89.5);

export const FACE_LABEL: Record<Face, string> = {
  three: "Three-quarter",
  top: "Plan · from above",
  n: "North side",
  e: "East side",
  s: "South side",
  w: "West side",
};

/** Look at the campus from one face (or the standard three-quarter view). */
export function lookFrom(face: Face) {
  const st = twin();
  if (st.exec) return;
  if (face === "top") return st.setCamView("2d");
  if (face === "three") return st.setCamView("3d");
  const angle = { azimuth: MathUtils.degToRad(SIDE[face]), polar: SIDE_POLAR };
  useTwin.setState((s) => ({ camView: "3d", camera: { ...s.camera, style: undefined, pose: undefined, resetAngle: undefined, angle, n: nextCameraN() } }));
}

/** Which face the camera is looking from, if it's on one. */
function currentFace(camView: "3d" | "2d"): Face | undefined {
  if (camView === "2d") return "top";
  const a = cameraNav.angle?.();
  if (!a) return undefined;
  const deg = (r: number) => ((MathUtils.radToDeg(r) % 360) + 360) % 360;
  const az = deg(a.azimuth);
  const near = (x: number, y: number, tol: number) => Math.abs(((x - y + 540) % 360) - 180) < tol;
  if (MathUtils.radToDeg(a.polar) > 84) {
    for (const k of ["n", "e", "s", "w"] as const) if (near(az, SIDE[k], 4)) return k;
  }
  if (near(az, 158, 4) && Math.abs(MathUtils.radToDeg(a.polar) - 69) < 4) return "three";
  return undefined;
}

/* ------------------------------------------------------------------ */
/* The cube                                                            */
/* ------------------------------------------------------------------ */

const S = 24;

const FACES: { face: Exclude<Face, "three"> | "bottom"; label: string; transform: string }[] = [
  { face: "top", label: "TOP", transform: `rotateX(90deg) translateZ(${S / 2}px) rotateZ(180deg)` },
  { face: "n", label: "N", transform: `translateZ(${S / 2}px)` },
  { face: "s", label: "S", transform: `rotateY(180deg) translateZ(${S / 2}px)` },
  { face: "e", label: "E", transform: `rotateY(-90deg) translateZ(${S / 2}px)` },
  { face: "w", label: "W", transform: `rotateY(90deg) translateZ(${S / 2}px)` },
  { face: "bottom", label: "", transform: `rotateX(-90deg) translateZ(${S / 2}px)` },
];

export function ViewCube() {
  const cube = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; id: number } | null>(null);
  const exec = useTwin((s) => s.exec);
  // The cube follows the camera every frame (it's a CSS transform: no second renderer).
  useEffect(() => {
    let raf = 0;
    let last = "";
    const tick = () => {
      const m = cameraNav.viewMatrix?.();
      if (m && cube.current) {
        // World (y up) to CSS (y down): flip y on both sides of the camera's rotation.
        const f = (v: number) => (Math.abs(v) < 1e-6 ? 0 : +v.toFixed(5));
        const t = `matrix3d(${f(m[0])},${f(-m[1])},${f(m[2])},0,${f(-m[4])},${f(m[5])},${f(-m[6])},0,${f(m[8])},${f(-m[9])},${f(m[10])},0,0,0,0,1)`;
        if (t !== last) {
          last = t;
          cube.current.style.transform = t;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    d.x = e.clientX;
    d.y = e.clientY;
    // Grab the cube and turn it: the campus turns with it.
    cameraNav.orbit?.(-dx * 0.014, -dy * 0.014);
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) {
      e.preventDefault();
      return;
    }
    const face = (e.target as HTMLElement).closest<HTMLElement>("[data-cube-face]")?.dataset.cubeFace as Face | undefined;
    if (face && face !== ("bottom" as Face)) lookFrom(face);
  };

  return (
    <div
      data-view-cube
      role="group"
      aria-label="View cube: click a side to look straight at it, the top for the plan; drag to turn"
      title="Click a side to look straight at it · drag to turn"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => (drag.current = null)}
      className={cn("relative flex h-[46px] w-full shrink-0 cursor-grab touch-none items-center justify-center select-none active:cursor-grabbing", exec && "pointer-events-none opacity-40")}
      style={{ perspective: "none" }}
    >
      <div ref={cube} className="relative" style={{ width: S, height: S, transformStyle: "preserve-3d" }}>
        {FACES.map((f) => (
          <div
            key={f.face}
            data-cube-face={f.face}
            aria-label={f.face === "bottom" ? undefined : `Look from ${FACE_LABEL[f.face as Face]}`}
            role={f.face === "bottom" ? undefined : "button"}
            className={cn(
              "absolute inset-0 flex items-center justify-center rounded-[3px] border font-mono leading-none font-semibold [backface-visibility:hidden]",
              "border-[color-mix(in_srgb,var(--color-ink)_22%,transparent)] bg-[color-mix(in_srgb,var(--color-panel)_94%,var(--color-ink))] text-ink-2",
              f.face !== "bottom" && "hover:bg-select-soft hover:text-select-ink",
              f.face === "top" ? "text-[6.5px] tracking-[0.04em]" : "text-[9px]",
            )}
            style={{ transform: f.transform }}
          >
            {f.label}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Views menu                                                          */
/* ------------------------------------------------------------------ */

/** "Views" under the cube: a text button that opens the menu beside the rail. */
export function ViewsButton({ open, onToggle, btn }: { open: boolean; onToggle: () => void; btn: RefObject<HTMLButtonElement | null> }) {
  return (
    <button
      ref={btn}
      type="button"
      data-views-button
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label="Views: camera angles, zoom and saved views"
      onClick={onToggle}
      className={cn(
        "flex h-7 w-full shrink-0 items-center justify-center gap-0.5 rounded-[7px] text-[10.5px] font-medium text-ink-2 transition-colors select-none pointer-coarse:h-9",
        open ? "bg-panel-4 text-ink" : "hover:bg-panel-3 hover:text-ink",
      )}
    >
      Views
      <ChevronDown className={cn("size-3 shrink-0 transition-transform", open && "rotate-180")} strokeWidth={2} />
    </button>
  );
}

export function ViewsMenu({ onClose, style }: { onClose: () => void; style?: React.CSSProperties }) {
  const camView = useTwin((s) => s.camView);
  const full = useTwin((s) => s.focusMode);
  // Atlas keeps zoom, turn and full screen on its canvas pill, so the menu is just angles and saved views.
  const atlas = useTwin((s) => s.skin === "atlas");
  const setFull = useTwin((s) => s.setFocusMode);
  const views = useViews((s) => s.views);
  const activeId = useViews((s) => s.activeId);
  const [face, setFace] = useState<Face | undefined>(() => currentFace(camView));
  // The camera eases into a face: re-read where it is while the menu is open.
  useEffect(() => {
    const id = window.setInterval(() => setFace(currentFace(twin().camView)), 250);
    return () => window.clearInterval(id);
  }, []);
  const [saved, setSaved] = useState(false);
  return (
    <div data-views-menu role="menu" aria-label="Views" style={style} className="pointer-events-auto absolute flex w-[232px] flex-col p-1.5 panel">
      <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Camera</div>
      {(["three", "top", "n", "e", "s", "w"] as Face[]).map((f) => (
        <MenuItem key={f} active={face === f} onClick={() => lookFrom(f)} hint={f === "top" ? "P" : f === "three" ? "P" : undefined}>
          {FACE_LABEL[f]}
        </MenuItem>
      ))}
      {atlas ? null : (
        <>
      <div className="mx-2 my-1.5 h-px bg-line" />
      <div className="flex items-center justify-between gap-1 px-1">
        <div className="flex items-center">
          <Icon label="Zoom out (−)" onClick={() => cameraNav.zoomStep?.(-1)}>
            <Minus className="size-4" />
          </Icon>
          <Icon label="Zoom in (+)" onClick={() => cameraNav.zoomStep?.(1)}>
            <Plus className="size-4" />
          </Icon>
        </div>
        <div className="flex items-center">
          <Icon label="Turn left a quarter (Shift+R)" onClick={() => cameraNav.rotateStep?.(-1)}>
            <RotateCcw className="size-4" />
          </Icon>
          <Icon label="Turn right a quarter (R)" onClick={() => cameraNav.rotateStep?.(1)}>
            <RotateCw className="size-4" />
          </Icon>
        </div>
        <Icon label={full ? "Exit full screen (Z or Esc)" : "Full screen (Z)"} onClick={() => setFull(!full)}>
          {full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
        </Icon>
      </div>
        </>
      )}
      <div className="mx-2 my-1.5 h-px bg-line" />
      <div className="px-2.5 pt-1 pb-1 text-[10px] font-medium tracking-[0.06em] text-faint uppercase">Saved views</div>
      {views.slice(0, 4).map((v, i) => (
        <MenuItem key={v.id} active={activeId === v.id} onClick={() => useViews.getState().apply(v.id)} hint={`⇧${i + 1}`}>
          <span className="flex min-w-0 items-center gap-2">
            {v.thumb ? <img src={v.thumb} alt="" className="h-5 w-8 shrink-0 rounded-[4px] object-cover ring-1 ring-line" /> : <Bookmark className="size-3.5 shrink-0 text-faint" />}
            <span className="truncate">{v.name}</span>
          </span>
        </MenuItem>
      ))}
      <MenuItem
        onClick={() => {
          useViews.getState().save();
          setSaved(true);
          window.setTimeout(() => setSaved(false), 1400);
        }}
      >
        <span className="flex items-center gap-2 text-ink-2">
          {saved ? <Check className="size-3.5 text-select-ink" /> : <BookmarkPlus className="size-3.5" />}
          {saved ? "Saved" : "Save this view"}
        </span>
      </MenuItem>
      <MenuItem
        onClick={() => {
          onClose();
          useViews.getState().setOpen(true);
        }}
      >
        <span className="flex items-center gap-2 text-ink-2">
          <LayoutGrid className="size-3.5" />
          All views and themes
        </span>
      </MenuItem>
    </div>
  );
}

function MenuItem({ active, onClick, hint, children }: { active?: boolean; onClick: () => void; hint?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={!!active}
      onClick={onClick}
      className={cn(
        "flex h-8 w-full items-center justify-between gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors pointer-coarse:h-10",
        active ? "bg-select-soft font-medium text-select-ink" : "text-ink hover:bg-panel-3",
      )}
    >
      <span className="min-w-0 truncate">{children}</span>
      {hint ? <span className="shrink-0 font-mono text-[10px] text-faint">{hint}</span> : null}
    </button>
  );
}

function Icon({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink active:bg-panel-4 pointer-coarse:size-10">
      {children}
    </button>
  );
}

/** Open state and placement for the Views menu: beside the rail, level with the button. */
export function useViewsMenu(wrap: RefObject<HTMLDivElement | null>, onOpen: () => void) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const place = () => {
    const w = wrap.current?.getBoundingClientRect();
    const b = btn.current?.getBoundingClientRect();
    const rail = btn.current?.closest("[data-rail], [data-rail-head]")?.getBoundingClientRect();
    // A rail on the right of the window (Atlas) opens the menu to its left.
    const onRight = rail && rail.left > window.innerWidth / 2;
    if (w && b && rail) setAt({ top: Math.max(0, b.top - w.top - 56), left: onRight ? rail.left - w.left - 8 - 232 : rail.right - w.left + 8 });
  };
  const toggle = () => {
    if (open) return setOpen(false);
    place();
    onOpen();
    setOpen(true);
  };
  const close = () => setOpen(false);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!btn.current?.contains(t) && !t.closest?.("[data-views-menu]") && !t.closest?.("[data-view-cube]")) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
      btn.current?.focus();
    };
    const re = () => place();
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", re);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", re);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return { open, at, btn, toggle, close };
}

/** The menu, animated in beside the rail. */
export function ViewsMenuLayer({ menu }: { menu: ReturnType<typeof useViewsMenu> }) {
  return (
    <AnimatePresence initial={false}>
      {menu.open && menu.at ? (
        <motion.div
          key="views"
          className="pointer-events-none absolute z-30"
          style={{ top: 0, left: 0 }}
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -6, transition: { duration: 0.1 } }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <ViewsMenu onClose={menu.close} style={{ top: menu.at.top, left: menu.at.left }} />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
