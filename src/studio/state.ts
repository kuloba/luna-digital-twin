import { create } from "zustand";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";

/** What can fill the view beside the menu: Reports, Compare, or a registry page. Null is the twin itself. */
export type Panel = "reports" | "compare" | PageId;

/** One stop on the way: a view, what it was opened on, and a key that keeps its state apart from other visits. */
export interface Stop {
  panel: Panel | null;
  param?: string;
  key: number;
}

interface StudioState extends Stop {
  /** Where links brought you from, oldest first. A pick in the menu starts afresh, so there is only a way back after following a link. */
  trail: Stop[];
  /** Follow a link: `open("crops", "LET-1124")` opens a page, `open(null)` shows the twin. The way back is kept. */
  open(p: Panel | null, param?: string): void;
  /** Go somewhere from the menu: a fresh start, with no way back to offer. */
  go(p: Panel | null): void;
  /** Show another item on the same page (previous and next batch) without adding a step to the way back. Nothing picked clears it. */
  swap(param?: string): void;
  /** One step back along the trail, with the page as it was left. */
  back(): void;
}

const TRAIL_MAX = 12;
const isPanel = (s: string): s is Panel => s === "reports" || s === "compare" || Object.hasOwn(PAGE_BY_ID, s);

/** The view named in the address: `#tasks` or `#crops/LET-1124`. */
function fromHash(): Omit<Stop, "key"> {
  if (typeof window === "undefined") return { panel: null };
  const [id, ...rest] = window.location.hash.slice(1).split("/");
  if (!isPanel(id)) return { panel: null };
  let param: string | undefined;
  try {
    param = decodeURIComponent(rest.join("/")) || undefined;
  } catch {
    param = undefined;
  }
  return { panel: id, param };
}

const hashOf = (s: Omit<Stop, "key">) => (s.panel ? `#${s.panel}${s.param ? `/${encodeURIComponent(s.param)}` : ""}` : "");

interface Entry extends Stop {
  trail: Stop[];
}

/** Every view is an address, so the browser's Back, Forward and reload work as on any site. */
function writeEntry(e: Entry, how: "push" | "replace") {
  if (typeof window === "undefined") return;
  const url = window.location.pathname + window.location.search + hashOf(e);
  const state = { luna: { panel: e.panel, param: e.param, key: e.key, trail: e.trail } };
  if (how === "push") window.history.pushState(state, "", url);
  else window.history.replaceState(state, "", url);
}

function readEntry(): Entry {
  const at = fromHash();
  const e = typeof window === "undefined" ? undefined : (window.history.state as { luna?: Entry } | null)?.luna;
  // An address typed or edited by hand has no entry of ours, or one that names another view.
  return e && e.panel === at.panel && e.param === at.param ? e : { ...at, key: Date.now(), trail: [] };
}

/**
 * The view on screen. `panel` null is the twin; anything else is a full page beside the menu
 * (src/hud/Studio.tsx). `useStudio.getState().open("tasks")` from anywhere.
 */
export const useStudio = create<StudioState>((set, get) => {
  const enter = (next: Omit<Stop, "key">, trail: Stop[]) => {
    const e: Entry = { ...next, key: Date.now() + Math.random(), trail };
    writeEntry(e, "push");
    set(e);
  };
  return {
    ...readEntry(),
    open(panel, param) {
      const s = get();
      const p = panel ? param : undefined;
      if (panel === s.panel && p === s.param) return;
      enter({ panel, param: p }, [...s.trail, { panel: s.panel, param: s.param, key: s.key }].slice(-TRAIL_MAX));
    },
    go(panel) {
      const s = get();
      if (panel === s.panel && !s.param) {
        if (s.trail.length) {
          const e: Entry = { panel, param: undefined, key: s.key, trail: [] };
          writeEntry(e, "replace");
          set(e);
        }
        return;
      }
      enter({ panel, param: undefined }, []);
    },
    swap(param) {
      const { panel, key, trail } = get();
      const e: Entry = { panel, param, key, trail };
      writeEntry(e, "replace");
      set(e);
    },
    back() {
      // The step before is always the browser's step before too.
      if (get().trail.length) window.history.back();
    },
  };
});

/** Links that ask for the twin itself: straight to it, the guided demo, Today, Barrie, the embedded preview, the speed tools. */
const TWIN_QUERIES = ["twin", "tour", "today", "sites", "site", "preview", "perf", "bench", "lod", "q", "tune"];

// A plain visit opens on the shift report, over the twin while that loads (src/hud/OpeningReport.tsx).
if (typeof window !== "undefined" && !useStudio.getState().panel) {
  const q = new URLSearchParams(window.location.search);
  if (!TWIN_QUERIES.some((k) => q.has(k))) useTwin.setState({ welcomeOpen: true });
}

// The first view is stamped too, so the way back to it finds the same page and not a fresh copy.
writeEntry(useStudio.getState(), "replace");
if (typeof window !== "undefined") window.addEventListener("popstate", () => useStudio.setState(readEntry()));

/** What a view is called, in the menu, its header and the way back to it. */
export function viewName(s: Pick<Stop, "panel" | "param">) {
  if (!s.panel) return "Digital twin";
  if (s.panel === "reports") return "Reports and plans";
  if (s.panel === "compare") return "Compare";
  if (s.panel === "crops" && s.param) return twin().sim.batches[s.param]?.code ?? s.param;
  return PAGE_BY_ID[s.panel].label;
}

/** Bring the twin on screen from a page, keeping the way back to it. Does nothing when the twin is already up. */
export function revealTwin() {
  if (useStudio.getState().panel) useStudio.getState().open(null);
}

/** Show something in the twin, with a way back to the page you came from: `goTo({ asset: "HVAC-V2" })` or `goTo({ zone: "GH" })`. */
export function goTo(target: { asset?: string; zone?: ZoneId | "SITE" }) {
  revealTwin();
  const st = twin();
  if (st.exec) st.land(target.zone ?? "SITE");
  if (target.asset) st.select(target.asset, { fly: true });
  else if (target.zone) st.flyToZone(target.zone);
}

/** Something to read is in front of the twin: a page, or the opening report. */
export function useCovered() {
  const page = useStudio((s) => s.panel !== null);
  const report = useTwin((s) => s.welcomeOpen);
  return page || report;
}
