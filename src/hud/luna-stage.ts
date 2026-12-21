import { create } from "zustand";
import { ZONE_BY_ID } from "@/sim/layout";
import { reframe, twin, useTwin } from "@/sim/store";
import type { SimState, ZoneId } from "@/sim/types";

/**
 * Where Luna lives in Atlas. Two modes, never both on screen:
 *  - "canvas": Luna is the focus. The conversation grows out of her input over the twin, the side
 *    panels fold to their strips, and she works on the twin as a second cursor: she visits the
 *    things she names, selects them, and opens a small card on each (src/hud/LunaCanvas.tsx).
 *  - "side": the conversation and the input are both in the right panel, and nothing sits over the twin.
 * The choice is remembered; the rest lasts as long as the conversation.
 */
const KEY = "luna.atlas-luna";
export type LunaPlace = "canvas" | "side";

/** Something on the twin Luna's answer names, in the order she names it. */
export interface Stop {
  /** An asset, or a zone. A batch stands where its kit is. */
  id: string;
  batch?: string;
}

interface Stage {
  at: LunaPlace;
  /** A conversation is open over the canvas. */
  talk: boolean;
  /** Reading the twin, writing the answer, or done. */
  phase: "reading" | "writing" | "idle";
  stops: Stop[];
  /** The stop Luna is on; -1 before the first. */
  i: number;
  /** The thing Luna's words are on while she writes. */
  word?: string;
  /** Something the viewer picked during the conversation: the card moves there, Luna's cursor waits. */
  own?: string;
  /** The side panels are folded for the conversation (the viewer can open either back up). */
  foldL: boolean;
  foldR: boolean;
  /** The conversation card's height (px), so the camera frames above it. */
  sheetH: number;
}

const saved = (): LunaPlace => {
  try {
    return localStorage.getItem(KEY) === "side" ? "side" : "canvas";
  } catch {
    return "canvas";
  }
};

const QUIET = { talk: false, phase: "idle", stops: [], i: -1, word: undefined, own: undefined, foldL: false, foldR: false } satisfies Partial<Stage>;

export const useStage = create<Stage>(() => ({ at: saved(), sheetH: 0, ...QUIET }));
export const stage = () => useStage.getState();

/** The guided tour points at the info panel, so Luna answers there while it runs. */
const place = (skin: string, touring: boolean, at: LunaPlace): LunaPlace | null => (skin !== "atlas" ? null : touring ? "side" : at);
/** Atlas's Luna mode; null in every other look, which place her their own way. */
export const lunaPlace = () => place(twin().skin, twin().tour.active, stage().at);
export function useLunaPlace() {
  const skin = useTwin((s) => s.skin);
  const touring = useTwin((s) => s.tour.active);
  const at = useStage((s) => s.at);
  return place(skin, touring, at);
}

/** Open the conversation over the canvas; the side panels step back for it. */
export function beginTalk() {
  const st = twin();
  if (st.rightPanel === "luna") st.setRightPanel(st.selectedId ? "inspector" : "brief");
  useStage.setState(stage().talk ? { stops: [], i: -1, word: undefined, own: undefined } : { ...QUIET, talk: true, foldL: true, foldR: true });
}

/** Put the conversation away. Its thread stays pinned on the twin. */
export function endTalk() {
  if (!stage().talk) return;
  useStage.setState(QUIET);
  reframe();
}

/** Give one side panel back during a conversation. */
export function unfold(side: "foldL" | "foldR") {
  if (!stage()[side]) return;
  useStage.setState({ [side]: false });
  reframe();
}

/** Move Luna, conversation and all, between the canvas and the side panel. */
export function moveLuna(at: LunaPlace) {
  try {
    localStorage.setItem(KEY, at);
  } catch {
    /* private mode: lasts for the session */
  }
  const st = twin();
  const talking = st.chat.length > 0;
  if (at === "side") {
    useStage.setState({ ...QUIET, at });
    st.setRightPanel("luna");
    if (st.panelCollapsed) st.setPanelCollapsed(false);
    if (st.sheet === "peek") st.setSheet("half");
  } else {
    useStage.setState({ at });
    if (st.rightPanel === "luna") st.setRightPanel(st.selectedId ? "inspector" : "brief");
    if (talking) {
      beginTalk();
      const last = [...st.chat].reverse().find((m) => m.role === "luna" && m.text);
      if (last) useStage.setState({ stops: stopsIn(last.text, st.sim) });
    }
  }
  reframe();
}

const MAX_STOPS = 8;

/** Where a batch is now: the first asset of its active stop. */
export function batchHome(id: string, s: SimState) {
  const b = s.batches[id];
  const visit = b?.route.find((v) => v.status === "ACTIVE") ?? b?.route[b.route.length - 1];
  return visit?.assetIds.find((a) => s.assets[a]);
}

function toStop(id: string, s: SimState): Stop | undefined {
  if (s.assets[id] || ZONE_BY_ID[id as ZoneId]) return { id };
  const home = batchHome(id, s);
  return home ? { id: home, batch: id } : undefined;
}

/** The things an answer names, once each, in order. `first` is what the question was about. */
export function stopsIn(text: string, s: SimState, first?: string): Stop[] {
  const out: Stop[] = [];
  for (const id of [...(first ? [first] : []), ...[...text.matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1])]) {
    const stop = toStop(id, s);
    if (stop && !out.some((o) => o.id === stop.id)) out.push(stop);
  }
  return out.slice(0, MAX_STOPS);
}

/** The last thing named in what has been written so far (`shown` counts characters the way RichText does). */
export function wordAt(text: string, shown: number, s: SimState): string | undefined {
  let left = shown;
  let hit: string | undefined;
  for (const part of text.split(/(\[\[[^\]]+\]\])/)) {
    if (left <= 0) break;
    if (part.startsWith("[[")) {
      const id = part.slice(2, -2);
      hit = toStop(id, s)?.id ?? hit;
      left -= id.length;
    } else left -= part.replace(/\*/g, "").length;
  }
  return hit;
}

/** Where she starts: the first thing she named that needs someone, else the first she named. */
export function firstStop() {
  const s = twin().sim;
  const { stops } = stage();
  const alerted = stops.findIndex((x) => s.alerts.some((a) => a.assetId === x.id && a.status === "OPEN"));
  const watched = stops.findIndex((x) => s.assets[x.id]?.status === "WATCH");
  return Math.max(0, alerted >= 0 ? alerted : watched);
}

/** Luna goes to one of her stops: she selects it and the camera follows. */
export function goTo(i: number, opts: { fly?: boolean } = {}) {
  const stop = stage().stops[i];
  if (!stop) return;
  useStage.setState({ i, own: undefined, word: undefined });
  const st = twin();
  const fly = opts.fly !== false;
  if (st.sim.assets[stop.id]) st.select(stop.id, { fly });
  else {
    st.select(undefined);
    if (fly) st.flyToZone(stop.id as ZoneId);
  }
}

/** What the card on the twin is about: the viewer's own pick, else Luna's stop. */
export const cardId = (s: Stage) => s.own ?? s.stops[s.i]?.id;
/** Where Luna's cursor is: on her stop, on the word she is writing, or on what she is reading. */
export const cursorId = (s: Stage, reading?: string) => s.stops[s.i]?.id ?? s.word ?? reading;
