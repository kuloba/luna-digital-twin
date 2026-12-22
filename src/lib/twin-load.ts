import { create } from "zustand";
import { useTwin } from "@/sim/store";

/**
 * How far the 3D twin has got while someone reads a page: its code, then its parts one after
 * another, then its shaders. `sceneReady` in the twin's store says it has been drawn.
 */
interface TwinLoad {
  /** The twin's code could not be fetched (a dropped connection, a new version just went out). */
  failed: boolean;
  /** Parts of the scene in place, of how many. */
  parts: number;
  of: number;
}

export const useTwinLoad = create<TwinLoad>(() => ({ failed: false, parts: 0, of: 0 }));

/** 0 to 1, in the steps the load really takes. The last one, shaders, has no parts to count. */
export function useTwinProgress() {
  const ready = useTwin((s) => s.sceneReady);
  return useTwinLoad((s) => (ready ? 1 : s.of ? 0.2 + 0.6 * (s.parts / s.of) : 0.08));
}
