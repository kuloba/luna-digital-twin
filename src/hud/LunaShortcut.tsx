import { useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { twin } from "@/sim/store";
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
 * her input ([data-luna-slot]); as the panel slides away it stops in the bottom right corner instead of
 * leaving with it, and a click there brings the panel back on her chat.
 */
export function LunaShortcut() {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || twin().focusMode || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = el.getBoundingClientRect();
    // the panel that is leaving still holds its icon: start from there
    // (a card folding up at the top of the screen is too far off to travel from: it fades in instead)
    const slot = document.querySelector("[data-luna-slot]")?.getBoundingClientRect();
    const from = slot && Math.abs(slot.top - to.top) < 120 ? slot : undefined;
    const dx = from ? from.left + from.width / 2 - (to.left + to.width / 2) : 0;
    const dy = from ? from.top + from.height / 2 - (to.top + to.height / 2) : 0;
    const start = from ? { transform: `translate(${dx}px, ${dy}px)` } : { transform: "scale(0.8)", opacity: 0 };
    const move = el.animate([start, { transform: "none", opacity: 1 }], { duration: from ? PANEL_SLIDE.duration * 1000 : 200, easing: `cubic-bezier(${PANEL_SLIDE.ease.join(",")})` });
    return () => move.cancel();
  }, []);
  return (
    <button ref={ref} type="button" data-luna-shortcut onClick={openLunaChat} aria-label="Ask Luna" title="Ask Luna" className="pointer-events-auto absolute right-4 bottom-[calc(var(--tb)+16px)] z-[22] grid size-10 place-items-center rounded-full panel">
      <LunaMark className="h-[17px] w-5" />
    </button>
  );
}
