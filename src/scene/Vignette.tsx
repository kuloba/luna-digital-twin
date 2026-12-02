import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  type Camera,
  FramebufferTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene as ThreeScene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from "three";
import { hudInsets } from "@/lib/hud";
import { focusState } from "./Focus";

/**
 * Depth-of-field style vignette, done in screen space after the scene is drawn.
 *
 * - The selection (its on-screen silhouette: the zone, or the campus, as a box)
 *   is never touched: those pixels stay exactly as rendered, at full device
 *   resolution, so its edge is crisp.
 * - Outside it, the picture gets softer the further it is from the selection
 *   (a mip-based blur whose radius grows with distance).
 * - Toward the edge of the view it also fades to transparent, so the map
 *   dissolves into the page background instead of stopping at a line. That
 *   fade is fixed to the screen and never moves.
 *
 * On a change of selection the blur dips out and comes back around the new
 * one (the same beat as the in-scene muting in Focus.tsx); nothing slides.
 *
 * Cost: one framebuffer copy, a mip chain, and a full-screen pass that
 * discards every pixel that needs no work. It takes over the frame (useFrame
 * priority 1): it draws the scene itself, then the edge pass on top.
 */
const LOOK = {
  /** CSS px outside the selection at which blur reaches its peak. */
  blurReach: 420,
  /** Strongest blur radius (CSS px). */
  blurMax: 8,
  /**
   * Fade toward transparent, on a rounded scale where 1 is the edge of the
   * free area between the HUD panels (the camera centres the selection in it)...
   */
  fadeFrom: 0.9,
  fadeTo: 1.9,
  /** ...and over this many CSS px from the canvas edge, so a strip beside a panel still dissolves. */
  edgeFade: 140,
};

const MAX_HULL = 8;

const VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
#define MAX_HULL ${MAX_HULL}
uniform sampler2D tMap;
uniform vec2 uSize;     // canvas, CSS px
uniform float uDpr;
uniform vec4 uFree;     // free area insets: left, top, right, bottom (CSS px)
uniform vec2 uHull[MAX_HULL];  // selection silhouette, CCW, CSS px from bottom-left
uniform int uHullN;
uniform vec3 uBlur;     // reach, max, amount (0..1, dips on a selection change)
uniform vec3 uFade;     // from, to, canvas edge

// Distance outside a convex polygon (0 inside).
float outside(vec2 p) {
  float d = -1e5;
  for (int i = 0; i < MAX_HULL; i++) {
    if (i >= uHullN) break;
    vec2 a = uHull[i];
    vec2 b = uHull[i + 1 < uHullN ? i + 1 : 0];
    vec2 e = b - a;
    vec2 n = normalize(vec2(e.y, -e.x));      // outward for CCW
    d = max(d, dot(p - a, n));
  }
  return max(d, 0.0);
}

void main() {
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 lo = vec2(uFree.x, uFree.w);
  vec2 hi = uSize - vec2(uFree.z, uFree.y);
  vec2 q = abs(px - (lo + hi) * 0.5) / max((hi - lo) * 0.5, vec2(1.0));
  float dn = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0);
  float e = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float edge = 1.0 - smoothstep(0.0, uFade.z, e);

  float s = uHullN > 2 ? smoothstep(0.0, uBlur.x, outside(px)) * uBlur.z : 0.0;
  float b = max(s, edge);
  float f = max(smoothstep(uFade.x, uFade.y, dn), edge);
  if (b <= 0.004 && f <= 0.002) discard;        // the selection and its surroundings stay exactly as rendered

  vec2 uv = gl_FragCoord.xy / (uSize * uDpr);
  float r = b * uBlur.y * uDpr;                  // blur radius, device px
  vec4 col;
  if (r < 0.35) {
    col = texture(tMap, uv);
  } else {
    // A mip level matched to the radius does most of the smoothing; a 6-tap ring over it hides the mip blockiness.
    float lod = log2(max(r * 0.6, 1.0));
    vec2 o = r * 0.75 / (uSize * uDpr);
    vec4 acc = textureLod(tMap, uv, lod) * 2.0;
    acc += textureLod(tMap, uv + o * vec2(1.0, 0.0), lod);
    acc += textureLod(tMap, uv + o * vec2(0.5, 0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(-0.5, 0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(-1.0, 0.0), lod);
    acc += textureLod(tMap, uv + o * vec2(-0.5, -0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(0.5, -0.866), lod);
    col = acc / 8.0;
  }
  gl_FragColor = col * (1.0 - f);                // premultiplied: fades to transparent
}
`;

const drawing = new Vector2();
const corners = Array.from({ length: 8 }, () => new Vector3());

/** On-screen silhouette (convex hull, CCW, CSS px from bottom-left) of the selection's box. */
function selectionHull(camera: Camera, w: number, h: number, out: Vector2[]) {
  const r = focusState.rect;
  const pts: Vector2[] = [];
  let i = 0;
  for (const x of [r.x, r.z])
    for (const z of [r.y, r.w])
      for (const y of [0, focusState.height]) {
        const c = corners[i++].set(x, y, z).project(camera);
        pts.push(new Vector2((c.x * 0.5 + 0.5) * w, (c.y * 0.5 + 0.5) * h));
      }
  // Monotone chain.
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vector2, a: Vector2, b: Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vector2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Vector2[] = [];
  for (let k = pts.length - 1; k >= 0; k--) {
    const p = pts[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1)).slice(0, MAX_HULL);
  hull.forEach((p, k) => out[k].copy(p));
  return hull.length;
}

export function ScreenVignette() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);

  const pass = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tMap: { value: null },
        uSize: { value: new Vector2() },
        uDpr: { value: 1 },
        uFree: { value: new Vector4() },
        uHull: { value: Array.from({ length: MAX_HULL }, () => new Vector2()) },
        uHullN: { value: 0 },
        uBlur: { value: new Vector3(LOOK.blurReach, LOOK.blurMax, 1) },
        uFade: { value: new Vector3(LOOK.fadeFrom, LOOK.fadeTo, LOOK.edgeFade) },
      },
      blending: NoBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    const scene = new ThreeScene();
    scene.add(quad);
    return { material, quad, scene, camera: new OrthographicCamera() };
  }, []);

  const tex = useMemo(() => {
    const t = new FramebufferTexture(Math.max(1, Math.floor(size.width * dpr)), Math.max(1, Math.floor(size.height * dpr)));
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    return t;
  }, [size.width, size.height, dpr]);

  useEffect(() => () => tex.dispose(), [tex]);
  useEffect(
    () => () => {
      pass.material.dispose();
      pass.quad.geometry.dispose();
    },
    [pass],
  );

  useFrame(({ scene, camera }) => {
    gl.render(scene, camera);

    // The drawing buffer can differ from size × dpr by a pixel; match the copy to it.
    const db = gl.getDrawingBufferSize(drawing);
    if (db.x !== tex.image.width || db.y !== tex.image.height) return;

    // Copy what was just drawn and build its mip chain for the blur.
    gl.copyFramebufferToTexture(tex);
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const handle = (gl.properties.get(tex) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!handle) return;
    ctx.bindTexture(ctx.TEXTURE_2D, handle);
    ctx.generateMipmap(ctx.TEXTURE_2D);
    ctx.bindTexture(ctx.TEXTURE_2D, null);

    const hud = hudInsets(size.width);
    const u = pass.material.uniforms;
    u.tMap.value = tex;
    u.uSize.value.set(size.width, size.height);
    u.uDpr.value = tex.image.width / size.width;
    u.uFree.value.set(hud.left, hud.top, hud.right, hud.bottom);
    u.uHullN.value = selectionHull(camera, size.width, size.height, u.uHull.value);
    u.uBlur.value.z = focusState.amt();

    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.render(pass.scene, pass.camera);
    gl.autoClear = auto;
  }, 1);

  return null;
}
