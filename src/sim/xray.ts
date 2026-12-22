import { scoutBotPos } from "./scout-bots";
import { create } from "zustand";
import { ZONE_BY_ID } from "./layout";
import { nextCameraN, twin, useTwin } from "./store";
import type { ZoneId } from "./types";

/**
 * Ghost, isolate and hide: ways to see one thing in the twin on its own.
 *
 * - Ghost: everything around the selection fades to faint scan lines you can
 *   see through, so the selection reads in place, inside its room.
 * - Isolate: only the selection is drawn.
 * - Hide: the selection is taken out, to see what's behind or under it.
 *
 * The target is whatever the panel is about: the selected object, or else the
 * place in focus. The mode stays on as you pick other things, so you can walk
 * through a room ghosted; Esc or the canvas pill brings everything back.
 * It is drawn by the focus field's shader (src/scene/Focus.tsx), so it costs a
 * few instructions and works on merged static geometry too.
 */
export type XrayMode = "ghost" | "isolate" | "hide";

interface XrayState {
  mode: XrayMode | null;
  set(m: XrayMode | null): void;
  /** Turn a mode on, or off again if it is the one on. */
  toggle(m: XrayMode): void;
}

export const useXray = create<XrayState>((set, get) => ({
  mode: null,
  set(m) {
    if (m && !xrayTarget()) return;
    const was = get().mode;
    set({ mode: m });
    // Isolating is asking to look at that one thing: the camera closes in until it fills the view.
    // Leaving isolate steps back out to the usual framing round it.
    if (m === "isolate" && was !== "isolate") frameIsolated();
    else if (was === "isolate" && m !== "isolate") frameAround();
  },
  toggle(m) {
    get().set(get().mode === m ? null : m);
  },
}));

/** A box in the world: centre (x, floor y, z), size (w, h, d) and turn about y. */
export interface XrayBox {
  kind: "asset" | "zone";
  id: string;
  label: string;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  rot: number;
}

/** What ghost / isolate / hide act on right now: the selected object, else the place in focus. */
export function xrayTarget(): XrayBox | undefined {
  const st = twin();
  if (st.exec) return undefined;
  const a = st.selectedId ? st.sim.assets[st.selectedId] : undefined;
  if (a) {
    const bot = a.kind === "CAMERA" ? scoutBotPos[a.id] : undefined;
    // The glasshouse cameras ride on scout robots: the box goes with the robot.
    if (bot) return { kind: "asset", id: a.id, label: a.name, x: bot[0], y: -0.25, z: bot[1], w: 1.4, h: 4.2, d: 1.7, rot: 0 };
    const [w, h, d] = a.size;
    // A little air round it so its own edges aren't clipped.
    return { kind: "asset", id: a.id, label: a.name, x: a.position[0], y: a.position[1] - 0.25, z: a.position[2], w: w + 0.5, h: h + 0.6, d: d + 0.5, rot: a.rotationY ?? 0 };
  }
  if (st.focus === "SITE") return undefined;
  const z = ZONE_BY_ID[st.focus as ZoneId];
  if (!z) return undefined;
  const [x0, z0, x1, z1] = z.bounds;
  return { kind: "zone", id: z.id, label: z.short, x: (x0 + x1) / 2, y: -0.5, z: (z0 + z1) / 2, w: x1 - x0 + 0.6, h: z.wallHeight + 2, d: z1 - z0 + 0.6, rot: 0 };
}

/** Frame the isolated thing tightly: its own box, a little air, nothing around it to show. */
export function frameIsolated() {
  const b = xrayTarget();
  if (!b) return;
  // The box already carries a margin; never frame tighter than a couple of metres so small things don't blow up past the zoom limit.
  const w = Math.max(b.w, 2.2);
  const d = Math.max(b.d, 2.2);
  useTwin.setState({ camera: { target: [b.x, b.y + b.h / 2, b.z], extent: [w * 1.08, b.h, d * 1.08], n: nextCameraN() } });
}

/** Back to the usual framing: the selection with its surroundings, else the place. */
function frameAround() {
  const st = twin();
  if (st.selectedId) st.flyToAsset(st.selectedId);
  else if (st.focus !== "SITE") st.flyToZone(st.focus);
}

// Walking through things while isolated (picking another row, another object) keeps each one filling the view.
useTwin.subscribe((s, prev) => {
  if (s.selectedId !== prev.selectedId && s.selectedId && useXray.getState().mode === "isolate") queueMicrotask(frameIsolated);
});

export const XRAY_LABEL: Record<XrayMode, string> = { ghost: "Ghosted", isolate: "Isolated", hide: "Hidden" };
export const XRAY_KEY: Record<XrayMode, string> = { ghost: "G", isolate: "I", hide: "X" };
