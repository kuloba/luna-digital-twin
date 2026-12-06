import { Box, LocateFixed, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cameraNav } from "@/scene/navigation";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { useTablet } from "@/lib/hud";
import { PREVIEW } from "@/lib/embed";

/**
 * Map controls, docked at the bottom-right of the 3D area, clear of the right
 * panel and the bottom panels at every layout size. At rest it is one small
 * "view" button that says which view you're in (3D or 2D). Hover it (or tap
 * it on touch, or press Enter on it) and it grows, from the same corner, into
 * a small controller: 3D / 2D, zoom, a quarter turn either way, reset the
 * angle, and full screen. Moving away folds it back. Key 0 still frames the
 * whole campus; P, + / −, R (Shift+R the other way) and Z work as before.
 */
export function ZoomControls() {
  const folded = useTwin((s) => !s.dock.table);
  const tablet = useTablet();
  const docked = useTwin((s) => s.sheet === "peek");
  const collapsed = useTwin((s) => s.panelCollapsed);
  const full = useTwin((s) => s.focusMode);
  const setFull = useTwin((s) => s.setFocusMode);
  const view = useTwin((s) => s.camView);
  const setView = useTwin((s) => s.setCamView);
  const place = full
    ? "right-4 bottom-[calc(var(--tb)+16px)]"
    : tablet
      ? docked
        ? "right-3 bottom-[calc(var(--tb)+92px)]"
        : "right-[424px] bottom-[calc(var(--tb)+12px)]"
      : cn(collapsed ? "right-4" : "right-[348px] min-[1440px]:right-[388px] 2xl:right-[420px]", folded ? "bottom-[calc(var(--tb)+80px)]" : "bottom-[calc(var(--tb)+236px)]");

  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // The frame morphs between the pill's size and the controller's, so both are measured.
  useLayoutEffect(() => {
    const el = root.current;
    const inner = open ? card.current : pill.current;
    if (!el || !inner) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const fx = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
      const fy = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
      setSize({ w: inner.offsetWidth + fx, h: inner.offsetHeight + fy });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(inner);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, view, full]);

  const cancel = () => window.clearTimeout(timer.current);
  const show = () => {
    cancel();
    setOpen(true);
  };
  const hideSoon = (ms = 320) => {
    cancel();
    timer.current = window.setTimeout(() => setOpen(false), ms);
  };
  useEffect(() => cancel, []);

  // A tap or click anywhere else, or Esc, folds it back.
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      if (root.current?.contains(document.activeElement)) root.current.querySelector<HTMLButtonElement>("[data-view-pill]")?.focus();
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [open]);

  const ViewIcon = view === "3d" ? Box : Square;
  return (
    <div
      ref={root}
      data-map-controls
      data-open={open || undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && !root.current?.contains(document.activeElement) && hideSoon()}
      onFocus={show}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node)) hideSoon(120);
      }}
      style={{
        width: size?.w,
        height: size?.h,
        borderRadius: open ? 20 : 999,
        transition:
          "right 380ms cubic-bezier(0.2,0.8,0.2,1), bottom 320ms cubic-bezier(0.2,0.8,0.2,1), width 300ms cubic-bezier(0.2,0.9,0.25,1), height 300ms cubic-bezier(0.2,0.9,0.25,1), border-radius 300ms cubic-bezier(0.2,0.9,0.25,1)",
      }}
      className={cn("pointer-events-auto absolute z-20 overflow-hidden p-1 panel", place)}
    >
      <div className="relative size-full">
        {/* At rest: one button that names the view you're in. */}
        <div
          ref={pill}
          data-map-layer
          aria-hidden={open || undefined}
          className={cn(
            "absolute right-0 bottom-0 transition-[opacity,transform] duration-200",
            open ? "pointer-events-none scale-90 opacity-0" : "opacity-100 delay-75",
          )}
        >
          <button
            type="button"
            data-view-pill
            tabIndex={open ? -1 : 0}
            aria-haspopup="true"
            aria-expanded={open}
            aria-label={`View controls: ${view === "3d" ? "3D" : "2D"} view`}
            title="View: 3D / 2D, zoom, turn, full screen"
            onClick={() => (open ? setOpen(false) : show())}
            className="flex h-9 items-center gap-1.5 rounded-full pr-3 pl-2.5 text-ink transition-colors hover:bg-panel-3 active:bg-panel-4 pointer-coarse:h-11"
          >
            <ViewIcon className="size-4" strokeWidth={1.8} />
            <span className="font-mono text-[11.5px] font-semibold tracking-wide">{view === "3d" ? "3D" : "2D"}</span>
          </button>
        </div>

        {/* Hovered: the controller, grown out of the same corner. */}
        <div
          ref={card}
          data-map-layer
          role="group"
          aria-label="View controls"
          aria-hidden={!open || undefined}
          inert={!open || undefined}
          className={cn(
            "absolute right-0 bottom-0 flex w-[216px] flex-col gap-1 p-1 transition-[opacity,transform] duration-200 pointer-coarse:w-[236px]",
            open ? "translate-y-0 opacity-100 delay-100" : "pointer-events-none translate-y-1 opacity-0",
          )}
        >
          <div role="radiogroup" aria-label="View" className="grid grid-cols-2 gap-0.5 rounded-full bg-panel-3 p-0.5">
            <Seg active={view === "3d"} label="3D view (P)" onClick={() => setView("3d")}>
              <Box className="size-3.5" strokeWidth={1.8} />
              3D
            </Seg>
            <Seg active={view === "2d"} label="2D plan view (P)" onClick={() => setView("2d")}>
              <Square className="size-3.5" strokeWidth={1.8} />
              2D
            </Seg>
          </div>
          <Row label="Zoom">
            <Round label="Zoom out (−)" onClick={() => cameraNav.zoomStep?.(-1)}>
              <Minus className="size-4" />
            </Round>
            <Round label="Zoom in (+)" onClick={() => cameraNav.zoomStep?.(1)}>
              <Plus className="size-4" />
            </Round>
          </Row>
          <Row label="Turn">
            <Round label="Turn left a quarter (Shift+R)" onClick={() => cameraNav.rotateStep?.(-1)}>
              <RotateCcw className="size-4" />
            </Round>
            <Round label="Turn right a quarter (R)" onClick={() => cameraNav.rotateStep?.(1)}>
              <RotateCw className="size-4" />
            </Round>
          </Row>
          <div className="mx-1 h-px bg-line" />
          <div className="grid grid-cols-2 gap-1">
            <Wide label="Reset the angle" onClick={() => setView(view)}>
              <LocateFixed className="size-3.5" />
              Reset
            </Wide>
            <Wide label={full ? "Exit full screen (Z or Esc)" : "Full screen (Z)"} onClick={() => setFull(!full)}>
              {full ? <Minimize className="size-3.5" /> : <Maximize className="size-3.5" />}
              {full ? "Exit full" : "Full screen"}
            </Wide>
          </div>
        </div>
      </div>
    </div>
  );
}

/** In full screen, a floating pill at the top middle of the view takes you back out. */
export function ExitFullScreen() {
  const full = useTwin((s) => s.focusMode);
  const exec = useTwin((s) => s.exec);
  const setFull = useTwin((s) => s.setFocusMode);
  const show = full && !exec && !PREVIEW;
  return (
    <div
      aria-hidden={!show || undefined}
      className={cn(
        "absolute top-[72px] left-1/2 z-30 -translate-x-1/2 transition-[opacity,transform] duration-200",
        show ? "pointer-events-auto opacity-100" : "pointer-events-none -translate-y-2 opacity-0",
      )}
    >
      <button
        type="button"
        tabIndex={show ? 0 : -1}
        onClick={() => setFull(false)}
        className="flex h-9 items-center gap-2 rounded-full bg-solid pr-2 pl-3.5 text-[13px] font-medium text-on-solid shadow-[0_8px_24px_-6px_rgb(15_27_42/0.45)] transition-[filter] hover:brightness-110 active:brightness-95 pointer-coarse:h-11"
      >
        <Minimize className="size-4" />
        Exit full screen
        <span className="rounded-[5px] bg-white/15 px-1.5 font-mono text-[10.5px] leading-5 text-on-solid/80">Esc</span>
      </button>
    </div>
  );
}

/** Frame the zone in view, or the whole site when nothing narrower is in focus. */
export function fitView() {
  const st = twin();
  st.flyToZone(st.focus);
}

const HINT = "Trackpad: pinch to zoom, two-finger swipe to pan. Mouse: drag to pan, right-drag to rotate.";

function Seg({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center justify-center gap-1.5 rounded-full font-mono text-[11.5px] font-semibold tracking-wide transition-colors pointer-coarse:h-10",
        active ? "bg-solid text-on-solid shadow-[0_2px_8px_-3px_rgb(15_27_42/0.5)]" : "text-muted hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between pl-2.5">
      <span className="text-[12px] font-medium text-muted">{label}</span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

function Round({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex size-8 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink active:bg-panel-4 pointer-coarse:size-10">
      {children}
    </button>
  );
}

function Wide({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="flex h-8 items-center justify-center gap-1.5 rounded-full text-[12px] font-medium text-ink-2 transition-colors hover:bg-panel-3 hover:text-ink active:bg-panel-4 pointer-coarse:h-10">
      {children}
    </button>
  );
}

export { HINT as NAV_HINT };
