import { create } from "zustand";

/* The timeline's own UI state, shared by the bar and the top bar's moment.
   `open`: in the dock looks the timeline can be folded away from the top bar's toggle (remembered).
   `playing`: the sweep through the range, so "Back to live" in the top bar can stop it too. */
const KEY = "luna.timeline-open";
const saved = (() => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
})();

type TimelineUi = {
  open: boolean;
  playing: boolean;
  setOpen: (v: boolean) => void;
  toggle: () => void;
  setPlaying: (v: boolean | ((p: boolean) => boolean)) => void;
};

export const useTimelineUi = create<TimelineUi>((set, get) => ({
  open: saved !== "0",
  playing: false,
  setOpen: (v) => {
    try {
      localStorage.setItem(KEY, v ? "1" : "0");
    } catch {
      /* private mode */
    }
    set({ open: v });
  },
  toggle: () => get().setOpen(!get().open),
  setPlaying: (v) => set((s) => ({ playing: typeof v === "function" ? v(s.playing) : v })),
}));
