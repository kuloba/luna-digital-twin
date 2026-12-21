import { Minimize } from "lucide-react";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { PREVIEW } from "@/lib/embed";

/* Map view controls live in the canvas controls rail: the view cube and the Views menu (src/hud/ViewCube.tsx). */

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

export { HINT as NAV_HINT };
