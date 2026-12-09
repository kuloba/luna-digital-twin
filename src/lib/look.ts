import { useTwin } from "@/sim/store";
import { currentLook } from "./theme";
import { isDockLook, type LookId } from "./skins";

/**
 * The whole-app look on screen: "scan", "ember", "field", or "none" for the
 * colour-only skins. Components branch on it where a look changes structure
 * (the time bar, the KPI cards, the header); everything else is in looks.css.
 */
export function useLook(): LookId {
  // applyTheme updates the module state before the store's skin changes, so this re-renders with the right look.
  useTwin((s) => s.skin);
  return currentLook();
}

/** True for the looks built around one bottom dock and the context card (Ember, Halo, Pulse). */
export function useDockLook(): boolean {
  return isDockLook(useLook());
}

/** Graphite II moves things around in the markup too (top bar, inbox, menu), not only in looks.css. */
export function useGraphite2(): boolean {
  return useTwin((s) => s.skin === "graphite2");
}
