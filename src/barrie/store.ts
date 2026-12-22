import { create } from "zustand";
import { nextCameraN, twin, useTwin, type CameraRequest } from "@/sim/store";
import { IN, ROOM } from "./spec";

/**
 * Which site the twin shows. Kent is the full campus with its whole
 * operation; Barrie GY1 is a single grow room, built as a fidelity test from
 * its SketchUp drawings. `?site=barrie` opens straight on Barrie.
 */
export type SiteId = "kent" | "barrie";

export const SITES: { id: SiteId; name: string; sub: string }[] = [
  { id: "kent", name: "Kent CEA Campus", sub: "Kent, WA · 9 zones · 4.2 ha" },
  { id: "barrie", name: "Barrie GY1", sub: "Barrie, ON · tower grow room · 2,950 sq ft" },
];

/** The whole room, framed with a little air above the racks. */
export const BARRIE_VIEW = (): CameraRequest => ({
  target: [0, 0.8, 0],
  extent: [(ROOM.width + 24) * IN, 3.2, (ROOM.depth + 30) * IN],
  n: nextCameraN(),
  resetAngle: true,
});

interface BarrieState {
  site: SiteId;
  hover?: string;
  selected?: string;
  /** Dimension callouts in the scene, matching the drawing's. */
  dims: boolean;
  setSite(s: SiteId): void;
  setHover(id?: string): void;
  select(id?: string): void;
  setDims(v: boolean): void;
}

const fromUrl = (): SiteId => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("site") === "barrie" ? "barrie" : "kent");

function writeUrl(site: SiteId) {
  if (typeof window === "undefined") return;
  document.documentElement.dataset.site = site;
  const u = new URL(window.location.href);
  if (site === "barrie") u.searchParams.set("site", "barrie");
  else u.searchParams.delete("site");
  window.history.replaceState(window.history.state, "", u);
}

export const useBarrie = create<BarrieState>((set, get) => ({
  site: fromUrl(),
  hover: undefined,
  selected: undefined,
  dims: true,
  setSite(site) {
    if (get().site === site) {
      if (site === "barrie") useTwin.setState({ camera: BARRIE_VIEW() });
      return;
    }
    writeUrl(site);
    const t = twin();
    t.select(undefined);
    if (site === "barrie") {
      useTwin.setState({ exec: false, focusMode: false });
      t.setLayer("heat", null);
      t.setViewDays(0);
      set({ site, selected: undefined, hover: undefined });
      useTwin.setState({ camera: BARRIE_VIEW() });
    } else {
      set({ site, selected: undefined, hover: undefined });
      t.flyToZone("SITE");
      useTwin.setState((s) => ({ camera: { ...s.camera, angle: undefined, resetAngle: true } }));
    }
  },
  setHover(hover) {
    if (get().hover !== hover) set({ hover });
  },
  select(selected) {
    set({ selected });
  },
  setDims(dims) {
    set({ dims });
  },
}));

export const barrie = () => useBarrie.getState();
export const isBarrie = () => useBarrie.getState().site === "barrie";

// Opening on Barrie: start the camera there rather than flying in from Kent.
if (typeof document !== "undefined") document.documentElement.dataset.site = fromUrl();
if (fromUrl() === "barrie") useTwin.setState({ camera: BARRIE_VIEW(), exec: false });
