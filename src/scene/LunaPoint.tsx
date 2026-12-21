import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import { cardId, cursorId, stage } from "@/hud/luna-stage";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { amrPos } from "./Overlays";
import { anchor } from "./Tags";

/**
 * Where on screen Luna's cursor and her card point, in window px. Written every frame while a
 * conversation is open over the canvas, read by src/hud/LunaCanvas.tsx (no React in between).
 */
export const lunaPoint: { cursor?: [number, number]; card?: [number, number] } = {};

const v = new Vector3();

function worldAt(id: string): Vector3 | undefined {
  const a = twin().sim.assets[id];
  if (a) {
    const [x, y, z] = anchor(a);
    if (a.kind !== "AMR") return v.set(x, y, z);
    const p = amrPos(id);
    return v.set(p[0], y, p[2]);
  }
  const zone = ZONE_BY_ID[id as ZoneId];
  if (!zone) return undefined;
  const [x0, z0, x1, z1] = zone.bounds;
  return v.set((x0 + x1) / 2, zone.wallHeight ?? 4, (z0 + z1) / 2);
}

export function LunaPoint() {
  useFrame(({ camera, gl }) => {
    const s = stage();
    if (!s.talk) {
      lunaPoint.cursor = lunaPoint.card = undefined;
      return;
    }
    const box = gl.domElement.getBoundingClientRect();
    const at = (id?: string): [number, number] | undefined => {
      const p = id ? worldAt(id)?.project(camera) : undefined;
      return p ? [box.left + ((p.x + 1) / 2) * box.width, box.top + ((1 - p.y) / 2) * box.height] : undefined;
    };
    lunaPoint.cursor = at(cursorId(s, twin().lunaTarget?.ids[0]));
    lunaPoint.card = at(cardId(s));
  });
  return null;
}
