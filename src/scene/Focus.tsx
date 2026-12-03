import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type Material, type Mesh, type Object3D, Vector3, Vector4 } from "three";
import { C, isDark } from "@/lib/theme";
import { CAMPUS_FOCUS, TRUCK_YARD, ZONE_BY_ID } from "@/sim/layout";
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
const MAX_RECTS = 12;

const U = {
  /** The selection as ground rectangles (x0, z0, x1, z1): one for a zone, every clickable footprint for the campus. */
  uFocusRects: { value: Array.from({ length: MAX_RECTS }, () => new Vector4()) },
  uFocusN: { value: 0 },
  /** 1 while the whole campus is the selection: things that move between buildings (robots, flows) then count as inside. */
  uFocusSite: { value: 1 },
  /** Metres from the selection's edge at which muting reaches its full strength. */
  uFocusReach: { value: 120 },
  /** Muting just outside the edge (0..1) and at full reach. */
  uFocusNear: { value: 0.4 },
  uFocusAmt: { value: 1 },
  uFocusWash: { value: 0.5 },
  uFocusTo: { value: new Vector3(1, 1, 1) },
  /** Inside the selection: contrast and saturation gain, and a small lift, so it reads brighter and crisper than the map. */
  uFocusPop: { value: new Vector3(1.1, 1.15, 0.02) },
};

export interface FocusPiece {
  rect: Vector4;
  height: number;
}

/** The selection as last applied (ground rectangles and heights) and how far the swap fade is in; the screen vignette reads it. */
export const focusState: { pieces: FocusPiece[]; amt: () => number } = { pieces: [], amt: () => U.uFocusAmt.value };

/** The campus against the map, a zone against the campus. */
const LOOK = {
  site: { pad: 0.4, reach: 120, near: 0.55, wash: { light: 0.72, dark: 0.64 } },
  zone: { pad: 0.6, reach: 70, near: 0.45, wash: { light: 0.6, dark: 0.6 } },
  pop: { light: new Vector3(1.16, 1.25, 0.02), dark: new Vector3(1.15, 1.25, 0.05) },
};

interface Target {
  key: string;
  pieces: FocusPiece[];
  site: boolean;
  reach: number;
  near: number;
  wash: number;
  pop: Vector3;
}

export function FocusField() {
  const scene = useThree((s) => s.scene);
  const focus = useTwin((s) => s.focus);
  const target = useMemo<Target>(() => {
    const zone = focus === "SITE" ? undefined : ZONE_BY_ID[focus];
    const look = zone ? LOOK.zone : LOOK.site;
    // Cold Chain & Dispatch owns the docks and the trucks loading at them.
    const src = zone ? [{ bounds: zone.bounds, height: zone.wallHeight + 1 }, ...(zone.id === "COLD" ? [{ bounds: TRUCK_YARD, height: 4.5 }] : [])] : CAMPUS_FOCUS;
    const pieces = src.slice(0, MAX_RECTS).map(({ bounds: [x0, z0, x1, z1], height }) => ({ rect: new Vector4(x0 - look.pad, z0 - look.pad, x1 + look.pad, z1 + look.pad), height }));
    const dark = isDark();
    return { key: focus, pieces, site: !zone, reach: look.reach, near: look.near, wash: dark ? look.wash.dark : look.wash.light, pop: dark ? LOOK.pop.dark : LOOK.pop.light };
  }, [focus]);

  useEffect(() => {
    U.uFocusTo.value.copy(srgb(C.bg));
  });

  // Swap in place: fade the muting out, jump to the new selection, fade it back in.
  const applied = useRef<string | null>(null);
  const acc = useRef(1);
  useFrame((_, dt) => {
    if (applied.current === null) {
      applied.current = target.key;
      apply(target);
    } else if (applied.current !== target.key) {
      U.uFocusAmt.value = Math.max(0, U.uFocusAmt.value - dt / 0.14);
      if (U.uFocusAmt.value === 0) {
        applied.current = target.key;
        apply(target);
      }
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

function apply(t: Target) {
  t.pieces.forEach((p, i) => U.uFocusRects.value[i].copy(p.rect));
  U.uFocusN.value = t.pieces.length;
  U.uFocusSite.value = t.site ? 1 : 0;
  focusState.pieces = t.pieces;
  U.uFocusReach.value = t.reach;
  U.uFocusNear.value = t.near;
  U.uFocusWash.value = t.wash;
  U.uFocusPop.value.copy(t.pop);
}

function patchTree(root: Object3D) {
  root.traverse((o) => {
    if (o.userData.noFocus) return;
    let roams = !!o.userData.focusSite;
    for (let p = o.parent; p; p = p.parent) {
      if (p.userData.noFocus) return;
      roams ||= !!p.userData.focusSite;
    }
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (!m) return;
    (Array.isArray(m) ? m : [m]).forEach((x) => patch(x, roams));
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
const FRAG_DECL = `varying vec2 vFocusXZ;\nuniform vec4 uFocusRects[${MAX_RECTS}];\nuniform int uFocusN;\nuniform float uFocusSite;\nuniform vec3 uFocusPop;\nuniform float uFocusReach;\nuniform float uFocusNear;\nuniform float uFocusAmt;\nuniform float uFocusWash;\nuniform vec3 uFocusTo;\n`;
// A crisp step at the selection's edge (anti-aliased over a few centimetres), then a slow ramp with distance.
// Distance is to the nearest rectangle of the selection, so the edge follows each building rather than one box around them.
// Inside, the picture gets a little more contrast, colour and light; outside it is muted and washed toward the page.
const FRAG_BODY = `
{
  float fdist = 1e5;
  for (int i = 0; i < ${MAX_RECTS}; i++) {
    if (i >= uFocusN) break;
    vec4 r = uFocusRects[i];
    vec2 fd = max(r.xy - vFocusXZ, vFocusXZ - r.zw);
    fdist = min(fdist, length(max(fd, 0.0)));
  }
  #ifdef FOCUS_ROAMS
  fdist *= 1.0 - uFocusSite;
  #endif
  float fedge = smoothstep(0.0, 0.08 + fwidth(fdist), fdist);
  float fo = fedge * mix(uFocusNear, 1.0, smoothstep(0.0, uFocusReach, fdist)) * uFocusAmt;
  float fin = (1.0 - fedge) * uFocusAmt;
  vec3 fc = gl_FragColor.rgb;
  float lum = dot(fc, vec3(0.2126, 0.7152, 0.0722));
  vec3 popped = clamp((mix(vec3(lum), fc, uFocusPop.y) - 0.5) * uFocusPop.x + 0.5 + uFocusPop.z, 0.0, 1.0);
  fc = mix(fc, popped, fin);
  vec3 muted = mix(fc, vec3(lum), fo * 0.6);
  gl_FragColor.rgb = mix(muted, uFocusTo, fo * uFocusWash);
}
`;

function patch(m: Material, roams: boolean) {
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
    sh.fragmentShader = (roams ? "#define FOCUS_ROAMS\n" : "") + FRAG_DECL + sh.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>" + FRAG_BODY);
  };
  m.customProgramCacheKey = () => prevKey.call(m) + (roams ? "|focus-roam" : "|focus");
  m.needsUpdate = true;
}
