import { useTwin } from "@/sim/store";
import { currentLook } from "./theme";
import type { LookId } from "./skins";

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
