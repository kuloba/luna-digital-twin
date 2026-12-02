import { Maximize, Maximize2, Minimize, Minus, Plus, RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { cameraNav } from "@/scene/navigation";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { useTablet } from "@/lib/hud";

/**
 * Map controls, docked at the bottom-right of the 3D area, clear of the right
 * panel and the bottom panels at every layout size: zoom in and out, rotate
 * a quarter turn, frame the whole campus, and full screen (every panel steps aside for the twin).
 */
export function ZoomControls() {
  const folded = useTwin((s) => !s.dock.table);
  const tablet = useTablet();
  const docked = useTwin((s) => s.sheet === "peek");
  const collapsed = useTwin((s) => s.panelCollapsed);
  const full = useTwin((s) => s.focusMode);
  const setFull = useTwin((s) => s.setFocusMode);
  const place = full
    ? "right-4 bottom-[72px]"
    : tablet
      ? docked
        ? "right-3 bottom-[148px]"
        : "right-[424px] bottom-[68px]"
      : cn(collapsed ? "right-4" : "right-[348px] min-[1440px]:right-[388px] 2xl:right-[420px]", folded ? "bottom-[136px]" : "bottom-[292px]");
  return (
    <div data-map-controls className={cn("pointer-events-auto absolute z-20 flex flex-col gap-0.5 p-1 panel transition-[bottom,right] duration-300", place)}>
      <ZoomButton label="Zoom in" keys="+ or =" onClick={() => cameraNav.zoomStep?.(1)}>
        <Plus className="size-4" />
      </ZoomButton>
      <ZoomButton label="Zoom out" keys="−" onClick={() => cameraNav.zoomStep?.(-1)}>
        <Minus className="size-4" />
      </ZoomButton>
      <ZoomButton label="Rotate a quarter turn" keys="R" onClick={() => cameraNav.rotateStep?.(1)}>
        <RotateCw className="size-4" />
      </ZoomButton>
      <div className="mx-2 my-0.5 h-px bg-line" />
      <ZoomButton label="Whole campus" keys="0" onClick={() => twin().flyToZone("SITE")}>
        <Maximize2 className="size-4" />
      </ZoomButton>
      <ZoomButton label={full ? "Exit full screen" : "Full screen"} keys={full ? "Z or Esc" : "Z"} onClick={() => setFull(!full)}>
        {full ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
      </ZoomButton>
    </div>
  );
}

/** Frame the zone in view, or the whole site when nothing narrower is in focus. */
export function fitView() {
  const st = twin();
  st.flyToZone(st.focus);
}

const HINT = "Trackpad: pinch to zoom, two-finger swipe to pan. Mouse: drag to pan, right-drag to rotate.";

function ZoomButton({ label, keys, onClick, children }: { label: string; keys: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={`${label} (${keys})`} onClick={onClick} className="group/tool relative flex size-9 items-center justify-center rounded-[10px] text-ink-2 transition-colors hover:bg-panel-3 active:bg-panel-4 [@media(max-height:780px)]:size-8 pointer-coarse:size-11 [@media(max-height:780px)]:pointer-coarse:size-11">
      {children}
      <span role="tooltip" className="pointer-events-none absolute top-1/2 right-full z-10 mr-3 flex -translate-y-1/2 items-center gap-2 rounded-[8px] bg-solid px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-on-solid opacity-0 shadow-[0_6px_16px_-4px_rgb(15_27_42/0.4)] transition-opacity duration-100 group-hover/tool:opacity-100 group-hover/tool:delay-300">
        {label}
        <span className="rounded-[4px] bg-white/15 px-1 font-mono text-[10px] leading-4 text-on-solid/80">{keys}</span>
      </span>
    </button>
  );
}

export { HINT as NAV_HINT };
