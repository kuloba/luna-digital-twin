import { useLayoutEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, DataTexture, type InstancedMesh, LinearFilter, NormalBlending, Object3D, RGBAFormat } from "three";
import { isDark } from "@/lib/theme";

/**
 * Light spilled on the floor by things that glow (grow lights, screens, status
 * lamps), and soft contact shade under things that stand on it. One instanced
 * draw call for the whole list, no real lights. `x, z` is the centre, `w, d`
 * the lit object's footprint; the falloff reaches `spread` metres beyond it.
 */
export interface Pad {
  x: number;
  z: number;
  y?: number;
  w: number;
  d: number;
  spread?: number;
  color?: string;
  /** 0..1, multiplied by the group's strength. */
  k?: number;
}

const tmp = new Object3D();
const col = new Color();
let falloff: DataTexture | undefined;

/** A soft square falloff: full in the middle third, smooth to nothing at the edge. */
function falloffTexture() {
  if (falloff) return falloff;
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = Math.abs((i + 0.5) / n - 0.5) * 2, v = Math.abs((j + 0.5) / n - 0.5) * 2;
      const q = Math.max(0, u - 0.33) / 0.67, r = Math.max(0, v - 0.33) / 0.67;
      const t = Math.max(0, 1 - Math.hypot(q, r));
      data.fill(255 * t * t * (3 - 2 * t), (j * n + i) * 4, (j * n + i) * 4 + 4); // alphaMap reads green
    }
  falloff = new DataTexture(data, n, n, RGBAFormat);
  falloff.magFilter = falloff.minFilter = LinearFilter;
  falloff.needsUpdate = true;
  return falloff;
}

/** `mode="light"` adds coloured light (in light themes it is a faint tint instead); `mode="shade"` darkens. */
export function GlowPads({ pads, mode = "light", strength = 1 }: { pads: Pad[]; mode?: "light" | "shade"; strength?: number }) {
  const ref = useRef<InstancedMesh>(null);
  const dark = isDark();
  const add = mode === "light" && dark;
  const map = useMemo(falloffTexture, []);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    pads.forEach((p, i) => {
      const s = p.spread ?? 1.5;
      tmp.position.set(p.x, p.y ?? 0.075, p.z);
      tmp.rotation.set(-Math.PI / 2, 0, 0);
      tmp.scale.set(p.w + s * 2, p.d + s * 2, 1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      col.set(mode === "shade" ? "#05070a" : (p.color ?? "#ffffff"));
      if (add) col.multiplyScalar(p.k ?? 1);
      m.setColorAt(i, col);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [pads, mode, add]);
  return (
    <instancedMesh ref={ref} key={pads.length} args={[undefined, undefined, pads.length]} renderOrder={1} raycast={() => null} userData={{ dynamic: true }}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial
        alphaMap={map}
        transparent
        depthWrite={false}
        blending={add ? AdditiveBlending : NormalBlending}
        opacity={strength * (mode === "shade" ? (dark ? 0.55 : 0.28) : dark ? 0.5 : 0.16)}
        toneMapped={false}
      />
    </instancedMesh>
  );
}
