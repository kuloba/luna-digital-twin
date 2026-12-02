import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { type Material, MathUtils, type Mesh, type Object3D, Vector3, Vector4 } from "three";
import { C, isDark } from "@/lib/theme";
import { SITE_BOUNDS, ZONE_BY_ID } from "@/sim/layout";
import { useTwin } from "@/sim/store";
import { srgb } from "./Context";

/**
 * Focus field: one ground-plane rectangle (the campus, or the zone in focus)
 * stays at full colour; everything outside it is washed toward the canvas
 * colour and partly desaturated, feathering out over a few metres. It is a
 * single set of shared uniforms patched into every built-in material in the
 * scene, so new geometry, new zones and new sites pick it up with no extra
 * work, it costs a few shader instructions, and nothing is blurred.
 *
 * Opt an object out with `userData.noFocus = true` (alert beacons, selection).
 */
const U = {
  uFocusRect: { value: new Vector4(...SITE_BOUNDS) },
  uFocusFeather: { value: 30 },
  uFocusAmt: { value: 0.5 },
  uFocusTo: { value: new Vector3(1, 1, 1) },
};

/** How far outside-focus colour moves toward the canvas: the campus against the map, a zone against the campus. */
const LOOK = {
  site: { pad: 2, feather: 16, light: 0.72, dark: 0.6 },
  zone: { pad: 1.5, feather: 7, light: 0.62, dark: 0.66 },
};

export function FocusField() {
  const scene = useThree((s) => s.scene);
  const focus = useTwin((s) => s.focus);
  const target = useMemo(() => {
    const zone = focus === "SITE" ? undefined : ZONE_BY_ID[focus];
    const look = zone ? LOOK.zone : LOOK.site;
    const [x0, z0, x1, z1] = zone ? zone.bounds : SITE_BOUNDS;
    return { rect: new Vector4(x0 - look.pad, z0 - look.pad, x1 + look.pad, z1 + look.pad), feather: look.feather, amt: isDark() ? look.dark : look.light };
  }, [focus]);

  useEffect(() => {
    U.uFocusTo.value.copy(srgb(C.bg));
  });

  // Ease toward the new rectangle so focus glides with the camera flight.
  const acc = useRef(1);
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 5);
    U.uFocusRect.value.lerp(target.rect, k);
    U.uFocusFeather.value = MathUtils.lerp(U.uFocusFeather.value, target.feather, k);
    U.uFocusAmt.value = MathUtils.lerp(U.uFocusAmt.value, target.amt, k);
    // Patch materials that have appeared since the last pass (cheap: a flag per material).
    acc.current += dt;
    if (acc.current > 0.5) {
      acc.current = 0;
      patchTree(scene);
    }
  });
  return null;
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
const FRAG_DECL = "varying vec2 vFocusXZ;\nuniform vec4 uFocusRect;\nuniform float uFocusFeather;\nuniform float uFocusAmt;\nuniform vec3 uFocusTo;\n";
const FRAG_BODY = `
{
  vec2 fd = max(uFocusRect.xy - vFocusXZ, vFocusXZ - uFocusRect.zw);
  float fo = smoothstep(0.0, uFocusFeather, length(max(fd, 0.0))) * uFocusAmt;
  vec3 grey = vec3(dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(grey, uFocusTo, 0.7), fo);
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
