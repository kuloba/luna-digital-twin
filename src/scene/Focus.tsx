import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, type Camera, type InstancedMesh, InstancedBufferAttribute, Material, type Mesh, type MeshStandardMaterial, NoBlending, NormalBlending, type Object3D, MathUtils, type OrthographicCamera, type Scene, ShaderChunk, Vector2, Vector3, Vector4, type WebGLRenderer } from "three";
import { hudInsets, withNav } from "@/lib/hud";
import { C, currentLook, isDark } from "@/lib/theme";
import { CAMPUS_FOCUS, TRUCK_YARD, ZONE_BY_ID } from "@/sim/layout";
import { useTwin } from "@/sim/store";
import { useXray, xrayTarget } from "@/sim/xray";
import { srgb } from "./Context";
import { applyFinish, type Surfaced } from "./surfaces";
import { SKY_DECL, SKY_FRAG, SKY_ROUGH, SKY_U } from "./daylight";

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
 * separate screen-space step ({@link Post}) that never moves.
 *
 * Zoomed in, the field steps aside: past {@link CLEAR} every building and yard
 * on the campus is at full clarity, whatever is selected, so you can pan
 * around a zone's neighbours without clicking them. Only the map beyond the
 * campus stays quiet. The screen blur ({@link Post}) fades out on
 * the same curve and is skipped entirely once it is gone.
 *
 * Opt an object out with `userData.noFocus = true` (alert beacons, selection).
 * `userData.focusSoft` washes it only part way (the low-poly surroundings).
 */
const CAMPUS_N = CAMPUS_FOCUS.length;
/** The most rectangles a selection has: the campus itself. */
const MAX_RECTS = Math.max(CAMPUS_N, 2);

/**
 * Zoom-driven clarity, in metres across the free area between the HUD panels.
 * Wider than `from` (the whole-site view): full focus field and blur. Narrower
 * than `to` (zone scale, where the camera hands focus to a zone): nothing is
 * blurred or muted on the campus.
 */
export const CLEAR = { from: 132, to: 100 };

const U = {
  /**
   * The selection as ground rectangles (x0, z0, x1, z1): one for a zone, every clickable footprint for the campus.
   * After MAX_RECTS come the campus footprints themselves. One array, because three sends arrays again with every material.
   */
  uFocusRects: { value: Array.from({ length: MAX_RECTS + CAMPUS_N }, () => new Vector4()) },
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
  /** Inside the selection, a grade: contrast, the tone it turns about, colour gain, and a gamma (below 1 opens the shadows). */
  uFocusPop: { value: new Vector4(1.1, 0.5, 1.15, 1) },
  /** ...and a small neutral lift of the darkest tones, so near-black floors stand clear of the page. */
  uFocusLift: { value: 0 },
  /** Brightest a surface that does not glow may get. In the dark this keeps lit white things below the glow threshold (Post.tsx), so only emitters bloom. */
  uFocusCap: { value: 1 },
  /** How far (0..1) zoom has relaxed the selection out to the campus. */
  uFocusClear: { value: 0 },
  /** Ghost / isolate / hide (src/sim/xray.ts): 0 off, 1 ghost, 2 isolate, 3 hide. */
  uXrayMode: { value: 0 },
  /** The target box: centre (x, floor y, z), half size, and cos/sin of its turn. */
  uXrayC: { value: new Vector3() },
  uXrayH: { value: new Vector3(1, 1, 1) },
  uXrayRot: { value: new Vector2(1, 0) },
};

/**
 * Scan's point cloud: every built-in surface is drawn as specks fixed to the
 * world (a jittered 3D grid, one speck per cell), so the twin reads like a
 * lidar capture and holds still as the camera moves. The grid's pitch steps by
 * powers of two with zoom so specks stay a couple of pixels apart. It is a few
 * instructions and a discard in the same pass: no extra render.
 */
export const SCAN_U = {
  uScanDensity: { value: 4 },
  uScanGain: { value: 1.35 },
  /** 1 on a light page, where the dark things should carry the ink. */
  uScanInk: { value: 0 },
};

export interface FocusPiece {
  rect: Vector4;
  height: number;
}

/** The same zoom measure, for shaders of their own (Context.tsx). */
export const CLEAR_U = { uClear: U.uFocusClear };

/** The selection as last applied (ground rectangles and heights) and how far the swap fade is in; the screen vignette reads it. */
export const focusState: { pieces: FocusPiece[]; amt: () => number; clear: () => number } = {
  pieces: [],
  amt: () => U.uFocusAmt.value,
  clear: () => U.uFocusClear.value,
};

/** The campus against the map, a zone against the campus. */
const LOOK = {
  site: { pad: 0.2, reach: 90, near: 0.7, wash: { light: 0.82, dark: 0.78 } },
  zone: { pad: 0.6, reach: 70, near: 0.45, wash: { light: 0.6, dark: 0.6 } },
  pop: { light: new Vector4(1.4, 0.72, 1.5, 1.08), dark: new Vector4(1.3, 0.34, 1.5, 1.08) },
};

/** Surfaces stop here in dark themes; emitters go on to 1. */
export const GLOW_FROM = 0.86;

CAMPUS_FOCUS.slice(0, CAMPUS_N).forEach(({ bounds: [x0, z0, x1, z1] }, i) => {
  const p = LOOK.site.pad;
  U.uFocusRects.value[MAX_RECTS + i].set(x0 - p, z0 - p, x1 + p, z1 + p);
});

interface Target {
  key: string;
  pieces: FocusPiece[];
  site: boolean;
  reach: number;
  near: number;
  wash: number;
  pop: Vector4;
}

export function FocusField() {
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const width = useThree((s) => s.size.width);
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
    // How zoomed in are we? Ease the field out between the site view and zone scale.
    const hud = withNav(hudInsets(width));
    const visible = Math.max(320, width - hud.left - hud.right - 32) / (camera as OrthographicCamera).zoom;
    const clear = 1 - MathUtils.smoothstep(visible, CLEAR.to, CLEAR.from);
    U.uFocusClear.value = clear;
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
    blend(clear);
    applyXray();
    const wants = U.uXrayMode.value > 0;
    if (wants !== xray.on) {
      xray.on = wants;
      acc.current = 1;
    }
    if (currentLook() === "scan") {
      const z = (camera as OrthographicCamera).zoom;
      // Half-octave steps, so a step in pitch is small enough to read as the scan refining.
      SCAN_U.uScanDensity.value = Math.min(64, Math.max(1, 2 ** (Math.round(2 * Math.log2(z / 2.5)) / 2)));
      SCAN_U.uScanGain.value = isDark() ? 1.9 : 0.7;
      SCAN_U.uScanInk.value = isDark() ? 0 : 1;
    }
    // Patch materials that have appeared since the last pass (cheap: a flag per material).
    acc.current += dt;
    if (acc.current > 0.5 || arrived.now) {
      acc.current = 0;
      arrived.now = false;
      patchTree(scene);
      keepPrograms(gl);
    }
  });
  return null;
}

/**
 * A change of theme or look remounts the world, and three deletes a shader with the last material that uses it, only to
 * compile the same one again a frame later. Holding one use of each keeps them all: switching back compiles nothing.
 */
const kept = new WeakSet<object>();
function keepPrograms(gl: WebGLRenderer) {
  for (const p of gl.info.programs ?? []) {
    if (kept.has(p)) continue;
    kept.add(p);
    (p as unknown as { usedTimes: number }).usedTimes++;
  }
}

/** Asks for the ghost / isolate / hide version of one more shader. The browser compiles it on the side. */
export function warmXray(gl: WebGLRenderer, scene: Object3D, camera: Camera) {
  if (xray.on) return;
  let next: Object3D | undefined;
  scene.traverseVisible((o) => {
    const m = (o as Mesh).material as Material | undefined;
    if (next || !m || Array.isArray(m) || !m.userData.focus || m.userData.warm) return;
    m.userData.warm = true;
    next = o;
  });
  if (!next) return;
  const m = (next as Mesh).material as Material;
  xray.on = true;
  m.needsUpdate = true;
  gl.compile(next, camera, scene as Scene);
  xray.on = false;
  m.needsUpdate = true;
}

/** The look the field relaxes toward when zoomed in: the campus against the map. */
const relax = { reach: 0, near: 0, wash: 0 };

function apply(t: Target) {
  t.pieces.forEach((p, i) => U.uFocusRects.value[i].copy(p.rect));
  U.uFocusN.value = t.pieces.length;
  U.uFocusSite.value = t.site ? 1 : 0;
  focusState.pieces = t.pieces;
  base.reach = t.reach;
  base.near = t.near;
  base.wash = t.wash;
  const dark = isDark();
  relax.reach = LOOK.site.reach;
  relax.near = LOOK.site.near;
  relax.wash = dark ? LOOK.site.wash.dark : LOOK.site.wash.light;
  blend(U.uFocusClear.value);
  U.uFocusPop.value.copy(t.pop);
  U.uFocusLift.value = dark ? 0.01 : 0;
  U.uFocusCap.value = dark ? GLOW_FROM : 1;
}

const base = { reach: 0, near: 0, wash: 0 };

const XRAY_MODE = { ghost: 1, isolate: 2, hide: 3 } as const;
/** Ghost / isolate / hide follow the selection (or the place in focus) every frame; robots move. */
function applyXray() {
  const mode = useXray.getState().mode;
  const t = mode ? xrayTarget() : undefined;
  if (!mode || !t) {
    U.uXrayMode.value = 0;
    return;
  }
  U.uXrayMode.value = XRAY_MODE[mode];
  U.uXrayC.value.set(t.x, t.y + t.h / 2, t.z);
  U.uXrayH.value.set(t.w / 2, t.h / 2, t.d / 2);
  U.uXrayRot.value.set(Math.cos(t.rot), Math.sin(t.rot));
}
function blend(k: number) {
  U.uFocusReach.value = MathUtils.lerp(base.reach, relax.reach, k);
  U.uFocusNear.value = MathUtils.lerp(base.near, relax.near, k);
  U.uFocusWash.value = MathUtils.lerp(base.wash, relax.wash, k);
}

/** Set when a large part of the scene has just mounted, so its shaders are patched before they are first compiled rather than after. */
export const arrived = { now: false };

/** Whether materials are compiled with the ghost / isolate / hide code. */
const xray = { on: false };

function patchTree(root: Object3D) {
  const look = currentLook();
  root.traverse((o) => {
    if (o.userData.noFocus) return;
    let roams = !!o.userData.focusSite;
    let soft = !!o.userData.focusSoft;
    for (let p = o.parent; p; p = p.parent) {
      if (p.userData.noFocus) return;
      roams ||= !!p.userData.focusSite;
      soft ||= !!p.userData.focusSoft;
    }
    const m = (o as Mesh).material as Material | Material[] | undefined;
    if (!m) return;
    // One shader for instances with and without colours of their own.
    const inst = o as InstancedMesh;
    if (inst.isInstancedMesh && !inst.instanceColor) inst.instanceColor = new InstancedBufferAttribute(new Float32Array(inst.instanceMatrix.count * 3).fill(1), 3);
    (Array.isArray(m) ? m : [m]).forEach((x) => {
      patch(x, roams, soft);
      // A material compiled under another look (shared across remounts) recompiles with this one's shader.
      const key = look + (xray.on ? "|xray" : "");
      if (x.userData.focusLook !== key) {
        x.userData.focusLook = key;
        x.needsUpdate = true;
      }
    });
  });
}

const VERT_DECL = "varying vec2 vFocusXZ;\nvarying float vFocusY;\n";
const VERT_BODY = `
{
  vec4 fw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  fw = instanceMatrix * fw;
  #endif
  vec4 fwp = modelMatrix * fw;
  vFocusXZ = fwp.xz;
  vFocusY = fwp.y;
}
`;
const FRAG_DECL = `varying vec2 vFocusXZ;\nvarying float vFocusY;\nuniform float uXrayMode;\nuniform vec3 uXrayC;\nuniform vec3 uXrayH;\nuniform vec2 uXrayRot;\nuniform vec4 uFocusRects[${MAX_RECTS + CAMPUS_N}];\nuniform int uFocusN;\nuniform float uFocusSite;\nuniform vec4 uFocusPop;\nuniform float uFocusCap;\nuniform float uFocusLift;\nuniform float uFocusReach;\nuniform float uFocusNear;\nuniform float uFocusAmt;\nuniform float uFocusWash;\nuniform vec3 uFocusTo;\nuniform float uFocusClear;\n// What the material is: moves about the campus, only adds light, gives off light, lets nothing through.\nuniform vec4 uFocusKind;\nuniform float uStudio;\n`;
// A crisp step at the selection's edge (anti-aliased over a few centimetres), then a slow ramp with distance.
// Distance is to the nearest rectangle of the selection, so the edge follows each building rather than one box around them.
// Inside, the picture gets a little more contrast, colour and light; outside it is muted and washed toward the page.
const SCAN_VERT = `
#ifdef LUNA_SCAN
{
  vec4 sw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  sw = instanceMatrix * sw;
  #endif
  vLunaWP = (modelMatrix * sw).xyz;
}
#endif
`;
const SCAN_FRAG = `
#ifdef LUNA_SCAN
{
  vec3 sp = vLunaWP * uScanDensity + vec3(0.37, 0.61, 0.13);
  vec3 cell = floor(sp);
  vec3 f = fract(sp) - 0.5;
  float h1 = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float h2 = fract(sin(dot(cell, vec3(39.3468, 11.1351, 83.1559))) * 24634.6345);
  float h3 = fract(h1 * 7.13 + h2 * 3.71);
  vec3 jit = (vec3(h1, h2, h3) - 0.5) * 0.55;
  float sd = length(f - jit);
  float slum = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float rad = mix(0.13, 0.33, h2) * (0.5 + 0.85 * mix(slum, 1.0 - slum, uScanInk));
  if (sd > rad) discard;
  gl_FragColor.rgb *= uScanGain * (0.85 + 0.35 * h1);
}
#endif
`;
/**
 * The studio (StudioLight.tsx) is there to be reflected. Left to light matt surfaces as well it lays a pale veil over
 * every floor and leaf, so that half of it is taken out: the lamps in lighting.ts decide how bright a matt thing is.
 * And three gives a scene's studio the same strength on everything; here each material's own envMapIntensity counts.
 */
const STUDIO_MAPS = ShaderChunk.lights_fragment_maps.replace("iblIrradiance += getIBLIrradiance( geometryNormal );", "").replace("radiance += getIBLRadiance( geometryViewDir,", "radiance += uStudio * getIBLRadiance( geometryViewDir,");

const FRAG_BODY = `
{
  float fdist = 1e5;
  for (int i = 0; i < ${MAX_RECTS}; i++) {
    if (i >= uFocusN) break;
    vec4 r = uFocusRects[i];
    vec2 fd = max(r.xy - vFocusXZ, vFocusXZ - r.zw);
    fdist = min(fdist, length(max(fd, 0.0)));
  }
  fdist *= 1.0 - uFocusSite * uFocusKind.x;
  float fedge = smoothstep(0.0, 0.08 + fwidth(fdist), fdist);
  // The swap dip (uFocusAmt) only touches the zone's own field; the campus field below is the same for every zone.
  float fo = fedge * mix(uFocusNear, 1.0, smoothstep(0.0, uFocusReach, fdist)) * uFocusAmt;
  float fin = (1.0 - fedge) * uFocusAmt;
  if (uFocusClear > 0.0) {
    // Zoomed in: blend toward the whole campus as the selection, so a zone's neighbours are as clear as the zone.
    float cdist = 1e5;
    for (int i = 0; i < ${CAMPUS_N}; i++) {
      vec4 r = uFocusRects[i + ${MAX_RECTS}];
      vec2 fd = max(r.xy - vFocusXZ, vFocusXZ - r.zw);
      cdist = min(cdist, length(max(fd, 0.0)));
    }
    cdist *= 1.0 - uFocusKind.x;
    float cedge = smoothstep(0.0, 0.08 + fwidth(cdist), cdist);
    fo = mix(fo, cedge * mix(uFocusNear, 1.0, smoothstep(0.0, uFocusReach, cdist)), uFocusClear);
    fin = mix(fin, 1.0 - cedge, uFocusClear);
  }
  vec3 fc = gl_FragColor.rgb;
  float lum = dot(fc, vec3(0.2126, 0.7152, 0.0722));
  bool adds = uFocusKind.y > 0.5;
  if (!adds) {
  // Graded by brightness, then scaled: hue holds, and dark tones open up instead of falling to black.
  // The contrast is eased off toward black and white, so neither end is clipped.
  float tone = pow(max(lum, 1e-4), uFocusPop.w);
  tone += (tone - uFocusPop.y) * (uFocusPop.x - 1.0) * 4.0 * tone * (1.0 - tone);
  fc = mix(fc, clamp(mix(vec3(lum), fc, uFocusPop.z) * (tone / max(lum, 1e-4)) + uFocusLift * pow(1.0 - tone, 5.0), 0.0, 1.0), fin);
  float fpeak = max(fc.r, max(fc.g, fc.b));
  float fknee = uFocusCap - 0.2;
  if (uFocusKind.z < 0.5 && uFocusCap < 1.0 && fpeak > fknee) fc *= (fknee + 0.2 * (1.0 - exp((fknee - fpeak) / 0.2))) / fpeak;
  }
  // Daylight and weather, out of doors only (daylight.ts).
  ${SKY_FRAG}
  vec3 muted = mix(fc, vec3(lum), fo * 0.25);
  #ifdef FOCUS_SOFT
  // The 3D surroundings (context blocks and trees) wash only part way, so their shapes still read beyond the campus.
  fo *= 0.42;
  muted = mix(fc, vec3(lum), fo * 0.35);
  #endif
  gl_FragColor.rgb = adds ? muted * (1.0 - fo * uFocusWash) : mix(muted, uFocusTo, fo * uFocusWash);
  // Compiled in only while a mode is on: a shader that may discard cannot use the GPU's hidden-surface removal.
  #ifdef LUNA_XRAY
  if (uXrayMode > 0.5) {
    // Inside the target's box (turned with it)?
    vec3 xq = vec3(vFocusXZ.x, vFocusY, vFocusXZ.y) - uXrayC;
    vec3 xl = vec3(uXrayRot.x * xq.x - uXrayRot.y * xq.z, xq.y, uXrayRot.y * xq.x + uXrayRot.x * xq.z);
    vec3 xd = abs(xl) - uXrayH;
    bool xin = max(max(xd.x, xd.y), xd.z) <= 0.0;
    if (uXrayMode < 1.5) {
      // Ghost: the surroundings become faint scan lines; the gaps between them show what's inside.
      if (!xin) {
        if (mod(floor(gl_FragCoord.y), 3.0) > 0.5) discard;
        float xlum = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor.rgb = mix(mix(gl_FragColor.rgb, vec3(xlum), 0.7), uFocusTo, 0.62);
      }
    } else if (uXrayMode < 2.5) {
      if (!xin) discard;
    } else if (xin) {
      discard;
    }
  }
  #endif
  // Under a step of noise, so slow gradients across the floors do not band.
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
`;

/** Things that give off light, by how they are made: never tone mapped, or strongly emissive. */
function emits(m: Material) {
  const e = m as Material & { emissive?: { r: number; g: number; b: number }; emissiveIntensity?: number };
  return m.toneMapped === false || (!!e.emissive && e.emissive.r + e.emissive.g + e.emissive.b > 0.02 && (e.emissiveIntensity ?? 0) >= 0.5);
}

function patch(m: Material, roams: boolean, soft = false) {
  if (m.userData.focus) return;
  m.userData.focus = true;
  // troika (drei <Text>) materials run their own hook and then call whatever is assigned: chaining it would recurse.
  const derived = (m as Material & { isDerivedMaterial?: boolean }).isDerivedMaterial;
  const prev = derived ? undefined : m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey;
  // A shader of its own is left as it is; the rest take the same one, with a finish that does nothing where none was asked for.
  const own = m.customProgramCacheKey !== Material.prototype.customProgramCacheKey;
  const finish = (m as Surfaced).finish ?? ((m as MeshStandardMaterial).isMeshStandardMaterial && !derived && !own ? "plain" : undefined);
  // Added light can only be dimmed: washing it toward the page would brighten what it falls on.
  const add = m.blending === AdditiveBlending;
  const kind = new Vector4(+roams, +add, +emits(m), +!m.transparent);
  // Nothing shows through an opaque material either way, and this spares a second copy of every shader that see-through things share.
  if (!derived && !m.transparent && m.blending === NormalBlending) m.blending = NoBlending;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    // Only shaders built from three's chunks: custom ShaderMaterials (the grid) are left alone.
    if (!sh.vertexShader.includes("#include <project_vertex>") || !sh.fragmentShader.includes("#include <dithering_fragment>")) return;
    if (finish) applyFinish(sh, finish);
    Object.assign(sh.uniforms, U, SCAN_U, SKY_U, { uFocusKind: { value: kind }, uStudio: { value: (m as MeshStandardMaterial).envMapIntensity ?? 1 } });
    const scan = currentLook() === "scan" ? "#define LUNA_SCAN\nvarying vec3 vLunaWP;\nuniform float uScanDensity;\nuniform float uScanGain;\nuniform float uScanInk;\n" : "";
    sh.vertexShader = scan + VERT_DECL + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>" + VERT_BODY + SCAN_VERT);
    sh.fragmentShader = scan + (soft ? "#define FOCUS_SOFT\n" : "") + (xray.on ? "#define LUNA_XRAY\n" : "") + FRAG_DECL + SKY_DECL + sh.fragmentShader.replace("#include <lights_fragment_maps>", STUDIO_MAPS).replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>" + SKY_ROUGH).replace("#include <dithering_fragment>", "#include <dithering_fragment>" + FRAG_BODY + SCAN_FRAG);
  };
  m.customProgramCacheKey = () => prevKey.call(m) + "|focus" + (soft ? "|soft" : "") + (xray.on ? "|xray" : "") + (finish ? "|finish" : "") + (currentLook() === "scan" ? "|scan" : "");
  m.needsUpdate = true;
}
