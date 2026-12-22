import { create } from "zustand";
import type { PageId } from "@/studio/registry";
import { twin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";

/** What the Studio modal can show: Reports, Compare, or a registry page. */
export type Panel = "reports" | "compare" | PageId;

/**
 * The open Studio panel (null when closed) and an optional parameter for pages (a row, tank or batch id).
 * `useStudio.getState().open("crops", "LET-1124")` opens a page; `open(null)` closes it.
 */
export const useStudio = create<{ panel: Panel | null; param?: string; open(p: Panel | null, param?: string): void }>((set) => ({
  panel: null,
  param: undefined,
  open(p, param) {
    set({ panel: p, param: p ? param : undefined });
  },
}));

/** Go to something in the twin and put the Studio panel away: `goTo({ asset: "HVAC-V2" })` or `goTo({ zone: "GH" })`. */
export function goTo(target: { asset?: string; zone?: ZoneId | "SITE" }) {
  useStudio.getState().open(null);
  const st = twin();
  if (st.exec) st.land(target.zone ?? "SITE");
  if (target.asset) st.select(target.asset, { fly: true });
  else if (target.zone) st.flyToZone(target.zone);
}
