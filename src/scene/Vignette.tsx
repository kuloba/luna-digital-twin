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
import { hudInsets, withNav } from "@/lib/hud";
import { useTwin } from "@/sim/store";
import { blendTune, writeTuneVars } from "@/lib/graphiteTune";
import { type FocusPiece, focusState } from "./Focus";

/**
 * Depth-of-field style vignette, done in screen space after the scene is drawn.
 *
 * - The selection (the zone, or every building and yard of the campus, each as a box)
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
 * It eases out with zoom on the same curve as the focus field (CLEAR in
 * Focus.tsx): at zone scale it is gone and the pass is skipped.
 *
 * Graphite (per user, 2026-12-10) keeps a steady frame instead: the canvas
 * edge dissolve, the half fade toward the panels and a blur in the gutters
 * under and between the panels hold at every zoom, so the panels float over a
 * soft edge and the scene never shows through sharp. Only the selection's
 * focus blur eases out with zoom there.
 *
 * Graphite's strengths come from src/lib/graphiteTune.ts (zoomed-out and zoomed-in values, blended on the
 * zoom curve; live-editable with the ?tune panel): the edge dissolve, the fade toward the panels, the side
 * blur, and the top blur's strength and reach (the gutter blur box's top edge moved up or down by px).
 *
 * Cost: one framebuffer copy, a mip chain, and a full-screen pass that
 * discards every pixel that needs no work. It takes over the frame (useFrame
 * priority 1): it draws the scene itself, then the edge pass on top.
 */
const LOOK = {
  /** CSS px outside the selection at which blur reaches its peak. */
  blurReach: 500,
  /** Strongest blur radius (CSS px). */
  blurMax: 3.5,
  /**
   * Fade toward transparent, on a rounded scale where 1 is the edge of the
   * free area between the HUD panels (the camera centres the selection in it)...
   */
  fadeFrom: 1.06,
  fadeTo: 2.2,
  /** ...and over this many CSS px from the canvas edge, so a strip beside a panel still dissolves. */
  edgeFade: 140,
  /** Steady frame (Graphite): blur grows from this rounded distance (1 = free area edge, under the panels)... */
  frameFrom: 0.92,
  /** ...to full strength here. */
  frameTo: 1.3,
};

/** Pieces of the selection (one per building or yard) and points per piece (a box projects to at most six). */
const MAX_PIECES = 12;
const PIECE_PTS = 6;

const VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
#define MAX_PIECES ${MAX_PIECES}
#define PIECE_PTS ${PIECE_PTS}
uniform sampler2D tMap;
uniform vec2 uSize;     // canvas, CSS px
uniform float uDpr;
uniform vec4 uFree;     // free area insets: left, top, right, bottom (CSS px)
uniform vec2 uHull[MAX_PIECES * PIECE_PTS];  // each piece's silhouette, CCW, CSS px from bottom-left
uniform int uHullN[MAX_PIECES];
uniform int uPieces;
uniform vec3 uBlur;     // reach, max, amount (0..1, dips on a selection change)
uniform vec3 uFade;     // from, to, canvas edge
uniform float uKeep;    // 1 at the site view, 0 zoomed in to zone scale: the whole effect eases out with zoom
uniform float uFrame;   // 1 = the edge fade and gutter blur hold at every zoom (Graphite)
uniform vec2 uFrameAt;  // where the gutter blur starts and reaches full strength (rounded distance)
uniform vec3 uSide;     // Graphite: edge dissolve, fade toward the panels, side blur (strengths)
uniform vec2 uTop;      // Graphite: top blur strength, top blur reach (px, + reaches further down)

// Distance outside the nearest piece's convex silhouette (0 inside any).
float outside(vec2 p) {
  float best = 1e5;
  for (int k = 0; k < MAX_PIECES; k++) {
    if (k >= uPieces) break;
    int n = uHullN[k];
    if (n < 3) continue;
    float d = -1e5;
    for (int i = 0; i < PIECE_PTS; i++) {
      if (i >= n) break;
      vec2 a = uHull[k * PIECE_PTS + i];
      vec2 b = uHull[k * PIECE_PTS + (i + 1 < n ? i + 1 : 0)];
      vec2 e = b - a;
      vec2 nn = normalize(vec2(e.y, -e.x));     // outward for CCW
      d = max(d, dot(p - a, nn));
    }
    best = min(best, max(d, 0.0));
  }
  return best;
}

void main() {
  vec2 px = gl_FragCoord.xy / uDpr;
  vec2 lo = vec2(uFree.x, uFree.w);
  vec2 hi = uSize - vec2(uFree.z, uFree.y);
  vec2 q = abs(px - (lo + hi) * 0.5) / max((hi - lo) * 0.5, vec2(1.0));
  float dn = pow(pow(q.x, 3.0) + pow(q.y, 3.0), 1.0 / 3.0);
  float e = min(min(px.x, px.y), min(uSize.x - px.x, uSize.y - px.y));
  float hold = max(uKeep, uFrame);               // the frame's strength: eases with zoom unless held
  float edge = (1.0 - smoothstep(0.0, uFade.z, e)) * hold * mix(1.0, uSide.x, uFrame);

  float s = uPieces > 0 ? smoothstep(0.0, uBlur.x, outside(px)) * uBlur.z * uKeep : 0.0;
  // Gutter blur under the panels (Graphite). Its box's top edge moves with the top reach, and the top
  // side takes its own strength, so the top blur can be shorter or lighter than the sides.
  vec2 hiB = vec2(hi.x, hi.y - uTop.y * uFrame);
  vec2 qB = (px - (lo + hiB) * 0.5) / max((hiB - lo) * 0.5, vec2(1.0));
  vec2 aB = abs(qB);
  float dnB = pow(pow(aB.x, 3.0) + pow(aB.y, 3.0), 1.0 / 3.0);
  float topW = smoothstep(-0.15, 0.15, qB.y - aB.x);
  float g = smoothstep(uFrameAt.x, uFrameAt.y, dnB) * uFrame * mix(uSide.z, uTop.x, topW);
  float b = max(max(s, g), edge);
  float f = max(smoothstep(uFade.x, uFade.y, dn) * mix(0.5, uSide.y, uFrame) * hold, edge);  // half-strength inside the view; only the canvas edge fully dissolves
  if (b <= 0.004 && f <= 0.002) discard;        // the selection and its surroundings stay exactly as rendered

  vec2 uv = gl_FragCoord.xy / (uSize * uDpr);
  float r = b * uBlur.y * uDpr;                  // blur radius, device px
  // The blur starts from nothing: it fades in over the first device pixel of radius instead of switching
  // on at a threshold, which used to draw a faint ring where the switch happened (per user, 2026-12-10).
  vec4 col = texture(tMap, uv);
  if (r > 0.01) {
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
    col = mix(col, acc / 8.0, smoothstep(0.0, 1.0, r));
  }
  gl_FragColor = col * (1.0 - f);                // premultiplied: fades to transparent
}
`;

const drawing = new Vector2();
const corners = Array.from({ length: 8 }, () => new Vector3());

/** On-screen silhouette (convex hull, CCW, CSS px from bottom-left) of one piece of the selection, written at `at`. */
function pieceHull(camera: Camera, w: number, h: number, piece: FocusPiece, out: Vector2[], at: number) {
  const r = piece.rect;
  const pts: Vector2[] = [];
  let i = 0;
  for (const x of [r.x, r.z])
    for (const z of [r.y, r.w])
      for (const y of [0, piece.height]) {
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
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1)).slice(0, PIECE_PTS);
  hull.forEach((p, k) => out[at + k].copy(p));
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
        uHull: { value: Array.from({ length: MAX_PIECES * PIECE_PTS }, () => new Vector2()) },
        uHullN: { value: new Array<number>(MAX_PIECES).fill(0) },
        uPieces: { value: 0 },
        uBlur: { value: new Vector3(LOOK.blurReach, LOOK.blurMax, 1) },
        uFade: { value: new Vector3(LOOK.fadeFrom, LOOK.fadeTo, LOOK.edgeFade) },
        uKeep: { value: 1 },
        uFrame: { value: 0 },
        uFrameAt: { value: new Vector2(LOOK.frameFrom, LOOK.frameTo) },
        uSide: { value: new Vector3(1, 0.5, 1) },
        uTop: { value: new Vector2(1, 0) },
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
    // Zoomed in to zone scale everything is sharp: skip the copy, mips and pass altogether,
    // unless the look holds a steady frame at every zoom (Graphite).
    const keep = 1 - focusState.clear();
    const frame = useTwin.getState().skin === "graphite" ? 1 : 0;
    // Graphite's frame strengths, blended between their zoomed-out and zoomed-in values.
    const t = blendTune(1 - keep);
    writeTuneVars(frame === 1);
    if (keep < 0.004 && !frame) return;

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

    const hud = withNav(hudInsets(size.width));
    const u = pass.material.uniforms;
    u.tMap.value = tex;
    u.uSize.value.set(size.width, size.height);
    u.uDpr.value = tex.image.width / size.width;
    u.uFree.value.set(hud.left, hud.top, hud.right, hud.bottom);
    const pieces = focusState.pieces.slice(0, MAX_PIECES);
    pieces.forEach((p, k) => (u.uHullN.value[k] = pieceHull(camera, size.width, size.height, p, u.uHull.value, k * PIECE_PTS)));
    u.uPieces.value = pieces.length;
    u.uBlur.value.z = focusState.amt();
    u.uKeep.value = keep;
    u.uFrame.value = frame;
    u.uSide.value.set(t.edge, t.sideFade, t.sideBlur);
    u.uTop.value.set(t.topBlur, t.topReach);

    const auto = gl.autoClear;
    gl.autoClear = false;
    gl.render(pass.scene, pass.camera);
    gl.autoClear = auto;
  }, 1);

  return null;
}
