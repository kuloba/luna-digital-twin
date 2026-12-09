import { Box, LocateFixed, Maximize, Minimize, Minus, Plus, RotateCcw, RotateCw, Square } from "lucide-react";
import { forwardRef, useEffect, useRef, type ReactNode } from "react";
import { cameraNav } from "@/scene/navigation";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { PREVIEW } from "@/lib/embed";

/**
 * Map view controls. They live at the top of the left rail: one rail button
 * that names the view you're in (3D or 2D). Hover it (or click/tap it, or
 * press Enter on it) and a small controller opens beside the rail: 3D / 2D,
 * zoom, a quarter turn either way, reset the angle, and full screen. Moving
 * away folds it. Key 0 still frames the whole campus; P, + / −, R (Shift+R the
 * other way) and Z work as before.
 */
export const ViewRailButton = forwardRef<HTMLButtonElement, { open: boolean; onOpen: () => void; onLeave: () => void }>(function ViewRailButton(
  { open, onOpen, onLeave },
  ref,
) {
  const view = useTwin((s) => s.camView);
  const setView = useTwin((s) => s.setCamView);
  const label = view === "3d" ? "3D" : "2D";
  const other = view === "3d" ? "2D" : "3D";
  // A click (or tap, Enter, Space) switches 3D/2D straight away; the controller
  // opens on mouse hover, on a touch long-press, or with the arrow keys.
  const press = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const downAt = useRef(0);
  const cancelPress = () => window.clearTimeout(press.current);
  useEffect(() => cancelPress, []);
  return (
    <button
      ref={ref}
      type="button"
      data-view-button
      aria-haspopup="true"
      aria-expanded={open}
      aria-label={`${label} view. Click to switch to ${other} (P). Hover, long-press or arrow key for view controls`}
      onPointerEnter={(e) => e.pointerType === "mouse" && onOpen()}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onLeave();
        else cancelPress();
      }}
      onPointerDown={(e) => {
        held.current = false;
        if (e.pointerType === "mouse") return;
        cancelPress();
        downAt.current = e.timeStamp;
        press.current = window.setTimeout(() => {
          held.current = true;
          onOpen();
        }, 420);
      }}
      onPointerUp={(e) => {
        cancelPress();
        // A busy frame can hold the timer back: judge the hold by its length too.
        if (e.pointerType !== "mouse" && !held.current && e.timeStamp - downAt.current >= 420) {
          held.current = true;
          onOpen();
        }
      }}
      onPointerCancel={cancelPress}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowDown") {
          e.preventDefault();
          onOpen();
          requestAnimationFrame(() => (document.querySelector("[data-view-flyout] button") as HTMLElement | null)?.focus());
        }
      }}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        setView(view === "3d" ? "2d" : "3d");
      }}
      className={cn(
        "group/tool relative flex h-9 w-full shrink-0 touch-manipulation items-center justify-center rounded-[7px] text-ink-2 transition-colors select-none [-webkit-touch-callout:none] [@media(max-height:780px)]:h-8 pointer-coarse:h-11",
        open ? "bg-panel-4 text-ink" : "hover:bg-panel-3 hover:text-ink",
      )}
    >
      <span data-view-glyph className="font-mono text-[12px] leading-none font-semibold tracking-wide">
        {label}
      </span>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute top-1/2 left-full z-10 ml-3 flex -translate-y-1/2 items-center gap-2 rounded-[6px] bg-solid px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid opacity-0 shadow-[0_6px_16px_-4px_rgb(15_27_42/0.4)] transition-opacity duration-100",
          !open && "group-hover/tool:opacity-100 group-hover/tool:delay-300 group-focus-visible/tool:opacity-100",
        )}
      >
        Switch to {other}
        <span className="rounded-[4px] bg-white/15 px-1 font-mono text-[10px] leading-4 text-on-solid/80">P</span>
      </span>
    </button>
  );
});

/** The controller the rail's view button opens, beside the rail. */
export function ViewFlyout({ top, left, onEnter, onLeave }: { top: number; left: number; onEnter: () => void; onLeave: () => void }) {
  const full = useTwin((s) => s.focusMode);
  const setFull = useTwin((s) => s.setFocusMode);
  const view = useTwin((s) => s.camView);
  const setView = useTwin((s) => s.setCamView);
  return (
    <div
      data-view-flyout
      role="group"
      aria-label="View controls"
      onPointerEnter={(e) => e.pointerType === "mouse" && onEnter()}
      onPointerLeave={(e) => e.pointerType === "mouse" && onLeave()}
      style={{ top, left }}
      className="pointer-events-auto absolute flex w-[216px] flex-col gap-1 p-1.5 panel pointer-coarse:w-[236px]"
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
