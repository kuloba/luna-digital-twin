import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, type InstancedMesh, MeshBasicMaterial, NormalBlending, Object3D } from "three";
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
/**
 * The falloff is worked out in metres per pad: full under the object, smooth
 * to nothing `spread` beyond it, so a 20 m row fades as softly at its long
 * sides as at its ends. aPad: half width, half depth, spread, strength.
 */
function padMaterial(add: boolean, opacity: number) {
  const m = new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: add ? AdditiveBlending : NormalBlending, opacity });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = "attribute vec4 aPad;\nvarying vec4 vPad;\nvarying vec2 vPadP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vPad = aPad;\n  vPadP = position.xy * 2.0 * (aPad.xy + aPad.z);");
    sh.fragmentShader =
      "varying vec4 vPad;\nvarying vec2 vPadP;\n" +
      sh.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  {
    vec2 inner = max(vPad.xy - vPad.z * 0.4, 0.0);
    vec2 q = max(abs(vPadP) - inner, 0.0) / (vPad.xy + vPad.z - inner);
    float t = max(0.0, 1.0 - length(q));
    diffuseColor.a *= t * t * (3.0 - 2.0 * t) * vPad.w;
  }`,
      );
  };
  m.customProgramCacheKey = () => "glow-pad";
  return m;
}

/** `mode="light"` adds coloured light (in light themes it is a faint tint instead); `mode="shade"` darkens. */
export function GlowPads({ pads, mode = "light", strength = 1 }: { pads: Pad[]; mode?: "light" | "shade"; strength?: number }) {
  const ref = useRef<InstancedMesh>(null);
  const dark = isDark();
  const add = mode === "light" && dark;
  const opacity = strength * (mode === "shade" ? (dark ? 0.55 : 0.28) : dark ? 0.5 : 0.16);
  const material = useMemo(() => padMaterial(add, opacity), [add, opacity]);
  useEffect(() => () => material.dispose(), [material]);
  const data = useMemo(() => new Float32Array(pads.flatMap((p) => [p.w / 2, p.d / 2, p.spread ?? 1.5, p.k ?? 1])), [pads]);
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
      m.setColorAt(i, col);
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [pads, mode]);
  return (
    <instancedMesh ref={ref} key={pads.length} args={[undefined, undefined, pads.length]} material={material} renderOrder={1} raycast={() => null} userData={{ dynamic: true }}>
      <planeGeometry args={[1, 1]}>
        <instancedBufferAttribute key={data.length} attach="attributes-aPad" args={[data, 4]} />
      </planeGeometry>
    </instancedMesh>
  );
}
