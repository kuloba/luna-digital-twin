import { create } from "zustand";
import { cameraNav } from "@/lib/camera-nav";
import { axesFor, stopsAt } from "@/sim/section";

/** The slice map in side views: open or folded, remembered. */
const KEY = "luna.slice-map";
const saved = () => {
  try {
    return localStorage.getItem(KEY) !== "folded";
  } catch {
    return true;
  }
};

/** The open map's height with its margin (px): side views are framed above it. */
export const SLICE_MAP_H = 220;

export const useSliceUi = create<{ open: boolean; setOpen(v: boolean): void }>((set) => ({
  open: saved(),
  setOpen(open) {
    set({ open });
    try {
      localStorage.setItem(KEY, open ? "open" : "folded");
    } catch {
      /* private mode: lasts for the session */
    }
  },
}));

/** The last stop asked for by a step, and when. */
const pressed = { d: 0, at: -1e4 };

/** Go to the next place worth stopping at, further in (1) or back out (-1). */
export function stepSlice(dir: 1 | -1) {
  const v = cameraNav.slice?.read();
  if (!v) return false;
  const a = axesFor(v.azimuth);
  const stops = stopsAt(a, (v.left + v.right) / 2, v.right - v.left);
  // From wherever a move in progress is heading, so quick presses add up.
  const from = pressed.at > performance.now() - 500 ? pressed.d : v.d;
  const d = dir > 0 ? stops.find((s) => s > from + 0.2) : [...stops].reverse().find((s) => s < from - 0.2);
  if (d === undefined) return true;
  pressed.d = d;
  pressed.at = performance.now();
  cameraNav.slice?.to({ d }, true);
  return true;
}
/** Move sideways by a third of the view. */
export function slideAcross(dir: 1 | -1) {
  const v = cameraNav.slice?.read();
  if (!v) return false;
  cameraNav.slice?.to({ u: (v.left + v.right) / 2 + (dir * (v.right - v.left)) / 3 }, true);
  return true;
}
