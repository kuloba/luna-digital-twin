import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type Material, type Mesh, type Object3D, Vector3, Vector4 } from "three";
import { C, isDark } from "@/lib/theme";
import { SITE_BOUNDS, ZONE_BY_ID } from "@/sim/layout";
import { useTwin } from "@/sim/store";
import { srgb } from "./Context";

/**
 * Focus field: the selection (the campus, or the zone in focus) stays at full
 * colour with a crisp edge; everything outside it is muted, and the further a
 * surface is from the selection the more it is muted and washed toward the
 * canvas colour, so it reads as slightly transparent. It is a single set of
 * shared uniforms patched into every built-in material in the scene, so new
 * geometry, new zones and new sites pick it up with no extra work, and it
 * costs a few shader instructions.
 *
 * Nothing slides: on a focus change the muting dips out, the selection
 * swaps, and it comes back in place. The soft, blurred edge of the view is a
 * separate screen-space pass ({@link ScreenVignette}) that never moves.
 *
 * Opt an object out with `userData.noFocus = true` (alert beacons, selection).
 */
const U = {
  uFocusRect: { value: new Vector4(...SITE_BOUNDS) },
  /** Metres from the selection's edge at which muting reaches its full strength. */
  uFocusReach: { value: 120 },
  /** Muting just outside the edge (0..1) and at full reach. */
  uFocusNear: { value: 0.4 },
  uFocusAmt: { value: 1 },
  uFocusWash: { value: 0.5 },
  uFocusTo: { value: new Vector3(1, 1, 1) },
};

/** The selection as last applied (ground rectangle and height) and how far the swap fade is in; the screen vignette reads it. */
export const focusState = { rect: U.uFocusRect.value, height: 8, amt: () => U.uFocusAmt.value };

/** The campus against the map, a zone against the campus. */
const LOOK = {
  site: { pad: 2, reach: 140, near: 0.42, wash: { light: 0.62, dark: 0.6 } },
  zone: { pad: 0.6, reach: 70, near: 0.42, wash: { light: 0.55, dark: 0.6 } },
};

export function FocusField() {
  const scene = useThree((s) => s.scene);
  const focus = useTwin((s) => s.focus);
  const target = useMemo(() => {
    const zone = focus === "SITE" ? undefined : ZONE_BY_ID[focus];
    const look = zone ? LOOK.zone : LOOK.site;
    const [x0, z0, x1, z1] = zone ? zone.bounds : SITE_BOUNDS;
    return { rect: new Vector4(x0 - look.pad, z0 - look.pad, x1 + look.pad, z1 + look.pad), height: zone ? zone.wallHeight + 1 : 9, reach: look.reach, near: look.near, wash: isDark() ? look.wash.dark : look.wash.light };
  }, [focus]);

  useEffect(() => {
    U.uFocusTo.value.copy(srgb(C.bg));
  });

  // Swap in place: fade the muting out, jump to the new selection, fade it back in.
  const first = useRef(true);
  const acc = useRef(1);
  useFrame((_, dt) => {
    const applied = U.uFocusRect.value.equals(target.rect);
    if (first.current) {
      first.current = false;
      apply(target);
    } else if (!applied) {
      U.uFocusAmt.value = Math.max(0, U.uFocusAmt.value - dt / 0.14);
      if (U.uFocusAmt.value === 0) apply(target);
    } else if (U.uFocusAmt.value < 1) {
      U.uFocusAmt.value = Math.min(1, U.uFocusAmt.value + dt / 0.28);
    }
    // Patch materials that have appeared since the last pass (cheap: a flag per material).
    acc.current += dt;
    if (acc.current > 0.5) {
      acc.current = 0;
      patchTree(scene);
    }
  });
  return null;
}

function apply(t: { rect: Vector4; height: number; reach: number; near: number; wash: number }) {
  U.uFocusRect.value.copy(t.rect);
  focusState.height = t.height;
  U.uFocusReach.value = t.reach;
  U.uFocusNear.value = t.near;
  U.uFocusWash.value = t.wash;
}

function patchTree(root: Object3D) {
  root.traverse((o) => {
    if (o.userData.noFocus) return;
    for (let p = o.parent; p; p = p.parent) if (p.userData.noFocus) return;
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (!m) return;
    (Array.isArray(m) ? m : [m]).forEach(patch);
  });
}

const VERT_DECL = "varying vec2 vFocusXZ;\n";
const VERT_BODY = `
{
  vec4 fw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  vFocusXZ = (modelMatrix * fw).xz;
}
`;
const FRAG_DECL = "varying vec2 vFocusXZ;\nuniform vec4 uFocusRect;\nuniform float uFocusReach;\nuniform float uFocusNear;\nuniform float uFocusAmt;\nuniform float uFocusWash;\nuniform vec3 uFocusTo;\n";
// A crisp step at the selection's edge (anti-aliased over a few centimetres), then a slow ramp with distance.
const FRAG_BODY = `
{
  vec2 fd = max(uFocusRect.xy - vFocusXZ, vFocusXZ - uFocusRect.zw);
  float fdist = length(max(fd, 0.0));
  float fedge = smoothstep(0.0, 0.08 + fwidth(fdist), fdist);
  float fo = fedge * mix(uFocusNear, 1.0, smoothstep(0.0, uFocusReach, fdist)) * uFocusAmt;
  vec3 grey = vec3(dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  vec3 muted = mix(gl_FragColor.rgb, grey, fo * 0.6);
  gl_FragColor.rgb = mix(muted, uFocusTo, fo * uFocusWash);
}
`;

function patch(m: Material) {
  if (m.userData.focus) return;
  m.userData.focus = true;
  // troika (drei <Text>) materials run their own hook and then call whatever is assigned: chaining it would recurse.
  const derived = (m as Material & { isDerivedMaterial?: boolean }).isDerivedMaterial;
  const prev = derived ? undefined : m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    // Only shaders built from three's chunks: custom ShaderMaterials (the grid) are left alone.
    if (!sh.vertexShader.includes("#include <project_vertex>") || !sh.fragmentShader.includes("#include <dithering_fragment>")) return;
    Object.assign(sh.uniforms, U);
    sh.vertexShader = VERT_DECL + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>" + VERT_BODY);
    sh.fragmentShader = FRAG_DECL + sh.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>" + FRAG_BODY);
  };
  m.customProgramCacheKey = () => prevKey.call(m) + "|focus";
  m.needsUpdate = true;
}
