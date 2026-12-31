import { useLayoutEffect, useRef, type RefObject } from "react";
import { create } from "zustand";
import { useLook } from "@/lib/look";
import { twin, useTwin } from "@/sim/store";
import { openLunaPanel } from "./dock";
import { unfold } from "./luna-stage";
import { focusComposer } from "./PanelAsk";
import { LunaMark } from "./ui";

/** How the info panel slides off to the right and back; Luna's icon and the dock's edge (looks.css) move on the same beat. */
export const PANEL_SLIDE = { duration: 0.38, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] };

/** Luna's chat was asked for by name, so it shows even before the first question (elsewhere an empty chat gives the panel to the selection). */
export const useChatPage = create<{ open: boolean }>(() => ({ open: false }));

/** Open the info panel on Luna's chat, with the caret in her input. */
export function openLunaChat() {
  useChatPage.setState({ open: true });
  unfold("foldR");
  openLunaPanel();
  focusComposer();
}

/**
 * Luna's icon, kept on screen while the info panel is folded. In the open panel it sits at the left of
 * her input ([data-luna-slot]); as the panel slides away it stops at the right edge instead of leaving
 * with it, and a click there brings the panel back on her chat. The dock runs the full width below it,
 * so the icon stands on the dock's top right corner; with the dock folded it comes down to end its row.
 */
export function LunaShortcut() {
  const ref = useRef<HTMLButtonElement>(null);
  useStandOnDock(ref);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || twin().focusMode || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = el.getBoundingClientRect();
    // the panel that is leaving still holds its icon: start from there
    const slot = document.querySelector("[data-luna-slot]")?.getBoundingClientRect();
    const from = slot && slot.width > 0 ? slot : undefined;
    const dx = from ? from.left + from.width / 2 - (to.left + to.width / 2) : 0;
    const dy = from ? from.top + from.height / 2 - (to.top + to.height / 2) : 0;
    const start = from ? { transform: `translate(${dx}px, ${dy}px)` } : { transform: "scale(0.8)", opacity: 0 };
    const move = el.animate([start, { transform: "none", opacity: 1 }], { duration: from ? PANEL_SLIDE.duration * 1000 : 200, easing: `cubic-bezier(${PANEL_SLIDE.ease.join(",")})` });
    return () => move.cancel();
  }, []);
  return (
    <button ref={ref} type="button" data-luna-shortcut onClick={openLunaChat} aria-label="Ask Luna" title="Ask Luna" className="pointer-events-auto absolute right-4 bottom-[calc(var(--tb)+16px)] z-[22] grid size-[46px] place-items-center rounded-full panel">
      <LunaMark className="h-[17px] w-5" />
    </button>
  );
}

/** Between the icon and what it stands on or beside (px). */
const GAP = 8;

/**
 * Keeps the icon just above the open dock, or at the end of the folded dock's row, whichever dock the theme has. With no dock on screen (Atlas, the
 * guided demo) or none in its way (Field's strip runs the full height), it stays where looks.css puts it.
 */
function useStandOnDock(ref: RefObject<HTMLButtonElement | null>) {
  const look = useLook();
  const skin = useTwin((s) => s.skin);
  const touring = useTwin((s) => s.tour.active || s.welcomeOpen);
  useLayoutEffect(() => {
    const el = ref.current;
    const app = el?.offsetParent;
    const dock = document.querySelector<HTMLElement>('[data-ctx-dock], [data-tour="table"]');
    if (!el || !app || !dock || touring || look === "field") return;
    const full = el.offsetWidth;
    const place = () => {
      // full screen, the table is a page of its own: the icon waits under it
      if (dock.dataset.size === "full") return;
      const h = dock.offsetHeight;
      const row = dock.querySelector<HTMLElement>("[data-dock-row]")?.offsetHeight || 48;
      if (!h) {
        el.style.cssText = "";
        return;
      }
      // 0 folded: the icon ends the dock's row, as tall as the row. 1 open: it stands above the dock.
      const up = Math.min(1, Math.max(0, (h - row) / 80));
      const folded = look === "scan" ? full : row;
      const size = folded + (full - folded) * up;
      const foot = app.clientHeight - dock.offsetTop - h;
      el.style.width = el.style.height = `${size}px`;
      el.style.bottom = `${foot + (1 - up) * ((row - size) / 2) + up * (h + GAP)}px`;
      dock.style.setProperty("--luna-room", `${(1 - up) * (row + GAP)}px`);
      // a tall dock in a short window leaves no room under the strip: stand beside the strip instead
      const strip = document.querySelector<HTMLElement>('[data-tour="right-panel"][data-collapsed]');
      const tight = up === 1 && strip && dock.offsetTop - GAP - size < strip.offsetTop + strip.offsetHeight + GAP;
      el.style.marginRight = tight ? `${strip.offsetWidth + GAP}px` : "";
    };
    place();
    // follows the dock frame by frame while it opens, folds or is dragged taller
    const ro = new ResizeObserver(place);
    ro.observe(dock);
    ro.observe(app);
    return () => {
      ro.disconnect();
      el.style.cssText = "";
      dock.style.removeProperty("--luna-room");
    };
  }, [ref, look, skin, touring]);
}
