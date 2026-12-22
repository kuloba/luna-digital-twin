import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  Color,
  type IUniform,
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
  type OrthographicCamera,
  Vector3,
} from "three";
import { isDark } from "@/lib/theme";

/**
 * The drawing kit for everything LUNA draws over the model: ribbons, box
 * frames, floor plates, beacons and stage nodes. Each is one mesh with an
 * unlit built-in material whose shader is extended, so weights hold in screen
 * pixels at any zoom, edges are smooth, and motion is a uniform rather than
 * new geometry.
 */

/** Metres per CSS pixel, shared by every material here (the camera is orthographic). */
const VIEW = { uPx: { value: 1 / 18 } };
export const syncView = (camera: Camera) => {
  VIEW.uPx.value = 1 / Math.max(0.5, (camera as OrthographicCamera).zoom);
};

const still = typeof window === "undefined" ? undefined : window.matchMedia("(prefers-reduced-motion: reduce)");
/** The viewer asked for less motion: overlays hold one readable phase. */
export const calm = () => !!still?.matches;

export const easeInOut = (t: number) => t * t * (3 - 2 * t);
export const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Light packets glide rather than march: a steady drift with a soft surge in it, counted in packet spacings. */
export function travel(t: number, every: number) {
  if (calm()) return 0.3;
  const u = t / every;
  return u - 0.09 * Math.sin(u * Math.PI * 2);
}

interface Shade {
  key: string;
  uniforms?: Record<string, IUniform>;
  vert: string;
  begin?: string;
  project?: string;
  fragHead: string;
  frag: string;
}

/** A built-in unlit material with our strokes in it. Built-in so the focus field and ghost mode still reach it. */
export function overlayMaterial(params: MeshBasicMaterialParameters, s: Shade) {
  const m = new MeshBasicMaterial({ transparent: true, forceSinglePass: true, depthWrite: false, toneMapped: false, fog: false, ...params });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, VIEW, s.uniforms);
    sh.vertexShader =
      "uniform float uPx;\n" +
      s.vert +
      sh.vertexShader
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${s.begin ?? ""}`)
        .replace("#include <project_vertex>", `#include <project_vertex>\n${s.project ?? ""}`);
    sh.fragmentShader = "uniform float uPx;\n" + PX + s.fragHead + sh.fragmentShader.replace("#include <alphamap_fragment>", `${s.frag}\n#include <alphamap_fragment>`);
  };
  m.customProgramCacheKey = () => `overlay-${s.key}`;
  return m;
}

/** How much `v` changes per screen pixel, the same in every direction (fwidth is heavier on diagonals). */
const PX = "float perPx(float v) { return max(1e-6, length(vec2(dFdx(v), dFdy(v)))); }\n";

/* ------------------------------------------------------------------ */
/* Ribbons                                                            */
/* ------------------------------------------------------------------ */

export interface RibbonStyle {
  color: string;
  /** Weight on screen, px. */
  px: number;
  alpha: number;
  dash?: boolean;
  /** 0..1: how bright the light packets are. */
  packet?: number;
  /** Which `uHead` entry (metres along) splits this run into behind and ahead. */
  head?: number;
}

export interface RibbonRun {
  /** Floor points (x, z). */
  pts: [number, number][];
  style: RibbonStyle;
}

interface Sample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  s: number;
}

/** Rounds a floor polyline's corners. `s` is measured along the original, so a robot's distance along its path still lines up. */
function rounded(raw: [number, number][], radius: number, s0: number): Sample[] {
  const p = raw.filter((q, i) => i === 0 || Math.hypot(q[0] - raw[i - 1][0], q[1] - raw[i - 1][1]) > 0.02);
  const out: Sample[] = [];
  if (p.length < 2) return out;
  const seg = p.slice(1).map((q, i) => {
    const l = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
    return { l, tx: (q[0] - p[i][0]) / l, tz: (q[1] - p[i][1]) / l };
  });
  let s = s0;
  out.push({ x: p[0][0], z: p[0][1], tx: seg[0].tx, tz: seg[0].tz, s });
  for (let i = 1; i < p.length - 1; i++) {
    const a = seg[i - 1];
    const b = seg[i];
    s += a.l;
    if (a.tx * b.tx + a.tz * b.tz > 0.999) continue;
    const c = Math.min(radius, a.l / 2, b.l / 2);
    const [x, z] = p[i];
    const N = 10;
    for (let k = 0; k <= N; k++) {
      const t = k / N;
      const u = 1 - t;
      const tx = a.tx * u + b.tx * t;
      const tz = a.tz * u + b.tz * t;
      const n = Math.hypot(tx, tz) || 1;
      out.push({ x: x - a.tx * c * u * u + b.tx * c * t * t, z: z - a.tz * c * u * u + b.tz * c * t * t, tx: tx / n, tz: tz / n, s: s + (2 * t - 1) * c });
    }
  }
  const l = seg[seg.length - 1];
  s += l.l;
  out.push({ x: p[p.length - 1][0], z: p[p.length - 1][1], tx: l.tx, tz: l.tz, s });
  return out;
}

/** One geometry for any number of strips; each strip is one or more runs end to end, fading at its two ends. */
export function ribbonGeometry(strips: RibbonRun[][], y: number, radius = 1.1): BufferGeometry {
  const pos: number[] = [];
  const dir: number[] = [];
  const line: number[] = [];
  const style: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const col = new Color();
  for (const strip of strips) {
    let s = 0;
    const runs = strip.map((r) => {
      const smp = rounded(r.pts, radius, s);
      if (smp.length) s = smp[smp.length - 1].s;
      return { smp, st: r.style };
    });
    for (const { smp, st } of runs) {
      col.set(st.color);
      smp.forEach((q, i) => {
        const at = pos.length / 3;
        for (const side of [-1, 1]) {
          pos.push(q.x, y, q.z);
          dir.push(q.tx, 0, q.tz);
          line.push(side, q.s, st.px / 2, s);
          style.push(st.alpha, st.dash ? 1 : 0, st.packet ?? 0, st.head ?? -1);
          color.push(col.r, col.g, col.b);
        }
        if (i) index.push(at - 2, at - 1, at, at - 1, at + 1, at);
      });
    }
  }
  const g = new BufferGeometry();
  const set = (n: string, a: number[], k: number) => g.setAttribute(n, new BufferAttribute(new Float32Array(a), k));
  set("position", pos, 3);
  set("aT", dir, 3);
  set("aLine", line, 4);
  set("aStyle", style, 4);
  set("color", color, 3);
  g.setIndex(index);
  return g;
}

export const HEADS = 8;

const RIBBON_VARY = "varying vec4 vLine;\nvarying vec4 vStyle;\n";
const RIBBON_FRAG_HEAD = `${RIBBON_VARY}uniform float uFlow;\nuniform float uEvery;\nuniform float uLit;\nuniform float uHead[${HEADS}];\n`;
const RIBBON_FRAG = `
{
  float d = abs(vLine.x), s = vLine.y, hw = vLine.z;
  float dist = d - hw;
  if (vStyle.y > 0.5) {
    // Planned: short capsules, round at any zoom.
    float along = perPx(vLine.x) / perPx(s);
    float q = (abs(mod(s, 1.9) - 0.95) - 0.55) * along + hw;
    dist = length(vec2(max(q, 0.0), d)) - hw;
  }
  float core = 1.0 - smoothstep(-0.65, 0.65, dist);
  float base = vStyle.x, lit = vStyle.z;
  if (vStyle.w > -0.5) {
    // Behind the robot the way is spent; ahead of it the way is live.
    float ahead = smoothstep(0.0, 0.8, s - uHead[int(vStyle.w + 0.5)]);
    base *= mix(0.3, 1.0, ahead);
    lit *= ahead;
  }
  // A packet: a crisp head with a tail behind it, so even a still frame says which way.
  float ph = fract(s / uEvery - uFlow);
  float pk = pow(ph, 5.0) * (1.0 - smoothstep(0.965, 1.0, ph)) * lit;
  float ends = smoothstep(0.0, 1.8, s) * smoothstep(0.0, 1.8, vLine.w - s);
  // A slightly deeper rim keeps the ribbon crisp on pale floors.
  diffuseColor.rgb *= mix(1.0, 0.74, smoothstep(-2.0, -0.4, dist) * step(1.4, hw));
  diffuseColor.rgb = mix(diffuseColor.rgb, uLit > 0.5 ? vec3(1.0) : diffuseColor.rgb * vec3(0.5, 0.36, 0.3), pk * 0.72);
  diffuseColor.a *= ends * (core * mix(base, 1.0, pk) + (1.0 - core) * exp(-max(dist, 0.0) * 0.75) * 0.16 * base);
}`;

export interface RibbonUniforms extends Record<string, IUniform> {
  uFlow: IUniform<number>;
  uEvery: IUniform<number>;
  /** 1: packets are lighter than the ribbon. 0 (pale looks): deeper, because white would read as a gap in it. */
  uLit: IUniform<number>;
  uHead: IUniform<number[]>;
}
export const ribbonUniforms = (every = 9): RibbonUniforms => ({ uFlow: { value: 0.3 }, uEvery: { value: every }, uLit: { value: isDark() ? 1 : 0 }, uHead: { value: new Array<number>(HEADS).fill(-1) } });

/** Lies flat on the floor, but its weight is corrected for the viewing angle so it reads as one even stroke. */
export function ribbonMaterial(uniforms: RibbonUniforms, params: MeshBasicMaterialParameters = {}) {
  return overlayMaterial(
    { vertexColors: true, side: 2, ...params },
    {
      key: "ribbon",
      uniforms,
      vert: `${RIBBON_VARY}attribute vec3 aT;\nattribute vec4 aLine;\nattribute vec4 aStyle;\n`,
      begin: `
{
  vec3 n = normalize(cross(vec3(0.0, 1.0, 0.0), aT));
  vec2 t2 = (modelViewMatrix * vec4(aT, 0.0)).xy;
  vec2 n2 = (modelViewMatrix * vec4(n, 0.0)).xy;
  float seen = max(0.2, abs(n2.x * t2.y - n2.y * t2.x) / max(1e-3, length(t2)));
  float hw = clamp(aLine.z * uPx, 0.02, 0.5) / uPx;
  float reach = hw + 4.0;
  transformed += n * aLine.x * reach * uPx / seen;
  vLine = vec4(aLine.x * reach, aLine.y, hw, aLine.w);
  vStyle = aStyle;
}`,
      fragHead: RIBBON_FRAG_HEAD,
      frag: RIBBON_FRAG,
    },
  );
}

/** Curves in the air whose ends can move: the bend is worked out in the shader, so nothing is rebuilt per frame. */
export const CURVES = 4;
export interface CurveUniforms extends RibbonUniforms {
  uA: IUniform<Vector3[]>;
  uM: IUniform<Vector3[]>;
  uB: IUniform<Vector3[]>;
}
const vecs = () => Array.from({ length: CURVES }, () => new Vector3());
export const curveUniforms = (every: number): CurveUniforms => ({ ...ribbonUniforms(every), uA: { value: vecs() }, uM: { value: vecs() }, uB: { value: vecs() } });

export function curveGeometry(styles: RibbonStyle[]) {
  const N = 40;
  const pos: number[] = [];
  const line: number[] = [];
  const style: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const col = new Color();
  styles.forEach((st, c) => {
    col.set(st.color);
    for (let i = 0; i <= N; i++) {
      const at = pos.length / 3;
      for (const side of [-1, 1]) {
        pos.push(i / N, side, c);
        line.push(side, 0, st.px / 2, 0);
        style.push(st.alpha, st.dash ? 1 : 0, st.packet ?? 0, -1);
        color.push(col.r, col.g, col.b);
      }
      if (i) index.push(at - 2, at - 1, at, at - 1, at + 1, at);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aLine", new BufferAttribute(new Float32Array(line), 4));
  g.setAttribute("aStyle", new BufferAttribute(new Float32Array(style), 4));
  g.setAttribute("color", new BufferAttribute(new Float32Array(color), 3));
  g.setIndex(index);
  return g;
}

export function curveMaterial(uniforms: CurveUniforms, params: MeshBasicMaterialParameters = {}) {
  return overlayMaterial(
    { vertexColors: true, side: 2, ...params },
    {
      key: "curve",
      uniforms,
      vert: `${RIBBON_VARY}attribute vec4 aLine;\nattribute vec4 aStyle;\nuniform vec3 uA[${CURVES}];\nuniform vec3 uM[${CURVES}];\nuniform vec3 uB[${CURVES}];\n`,
      begin: `
int ci = int(position.z + 0.5);
float cu = position.x;
vec3 cT = mix(uM[ci] - uA[ci], uB[ci] - uM[ci], cu);
transformed = mix(mix(uA[ci], uM[ci], cu), mix(uM[ci], uB[ci], cu), cu);
{
  float len = (2.0 * distance(uA[ci], uB[ci]) + distance(uA[ci], uM[ci]) + distance(uM[ci], uB[ci])) / 3.0;
  float hw = max(aLine.z, 0.02 / uPx);
  vLine = vec4(aLine.x * (hw + 4.0), cu * len, hw, len);
  vStyle = aStyle;
}`,
      project: `
{
  vec2 t2 = (modelViewMatrix * vec4(cT, 0.0)).xy;
  t2 /= max(1e-4, length(t2));
  mvPosition.xy += vec2(-t2.y, t2.x) * vLine.x * uPx;
  gl_Position = projectionMatrix * mvPosition;
}`,
      fragHead: RIBBON_FRAG_HEAD,
      frag: RIBBON_FRAG,
    },
  );
}

/* ------------------------------------------------------------------ */
/* Box frame                                                          */
/* ------------------------------------------------------------------ */

/** A box edge: the corner it starts from, its direction, and the two faces it borders. */
type Edge = { c: [number, number, number]; dir: [number, number, number]; f1: [number, number, number]; f2: [number, number, number] };

function boxEdgeList(): Edge[] {
  const out: Edge[] = [];
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const y = (a + 1) / 2;
      out.push({ c: [-1, y, b], dir: [1, 0, 0], f1: [0, a, 0], f2: [0, 0, b] });
      out.push({ c: [b, y, -1], dir: [0, 0, 1], f1: [0, a, 0], f2: [b, 0, 0] });
      out.push({ c: [a, 0, b], dir: [0, 1, 0], f1: [a, 0, 0], f2: [0, 0, b] });
    }
  return out;
}

/**
 * Fine edges, heavier brackets at the corners and (optionally) a soft
 * footprint on the floor, in one mesh. Unit sized: `uSize` (half width,
 * height, half depth) stretches it, and the shader drops the edges behind the box.
 */
function frameGeometry(footprint: boolean) {
  const pos: number[] = [];
  const dir: number[] = [];
  const f1: number[] = [];
  const f2: number[] = [];
  const info: number[] = [];
  const index: number[] = [];
  const quad = (e: Edge, kind: number) => {
    const at = pos.length / 3;
    for (const along of [0, 1])
      for (const side of [-1, 1]) {
        pos.push(...e.c);
        dir.push(...e.dir);
        f1.push(...e.f1);
        f2.push(...e.f2);
        info.push(side, along, kind);
      }
    index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  };
  if (footprint) {
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      pos.push(x, 0, z);
      dir.push(0, 0, 0);
      f1.push(0, 1, 0);
      f2.push(0, 1, 0);
      info.push(0, 0, 2);
    }
    index.push(0, 2, 1, 1, 2, 3);
  }
  for (const e of boxEdgeList()) {
    quad(e, 0);
    quad(e, 1);
    const end = e.c.map((v, i) => (e.dir[i] ? 1 : v)) as [number, number, number];
    quad({ ...e, c: end, dir: e.dir.map((v) => (v ? -v : 0)) as [number, number, number] }, 1);
  }
  const g = new BufferGeometry();
  const set = (n: string, a: number[]) => g.setAttribute(n, new BufferAttribute(new Float32Array(a), 3));
  set("position", pos);
  set("aDir", dir);
  set("aF1", f1);
  set("aF2", f2);
  set("aInfo", info);
  g.setIndex(index);
  return g;
}
export const FRAME = frameGeometry(false);
export const FRAME_FOOT = frameGeometry(true);

export interface FrameUniforms extends Record<string, IUniform> {
  uSize: IUniform<Vector3>;
  /** 0..1: the brackets close in on the box and draw out to full length. */
  uIn: IUniform<number>;
  /** Weight of the brackets, px. */
  uW: IUniform<number>;
  /** Strength of the fine edges between them. */
  uFine: IUniform<number>;
  uFoot: IUniform<number>;
}
export const frameUniforms = (w: number, fine: number, foot: number): FrameUniforms => ({ uSize: { value: new Vector3(1, 1, 1) }, uIn: { value: 0 }, uW: { value: w }, uFine: { value: fine }, uFoot: { value: foot } });

export function frameMaterial(uniforms: FrameUniforms, params: MeshBasicMaterialParameters) {
  return overlayMaterial(
    { side: 2, ...params },
    {
      key: "frame",
      uniforms,
      vert: "attribute vec3 aDir;\nattribute vec3 aF1;\nattribute vec3 aF2;\nattribute vec3 aInfo;\nuniform vec3 uSize;\nuniform float uIn;\nuniform float uW;\nvarying vec4 vF;\nvarying float vKind;\n",
      begin: `
float fPad = max(0.9, 8.0 * uPx);
transformed = position * uSize;
vKind = aInfo.z;
if (aInfo.z > 1.5) {
  transformed.xz += position.xz * fPad;
  vF = vec4(transformed.xz, uSize.xz);
} else {
  float len = dot(abs(aDir), vec3(2.0 * uSize.x, uSize.y, 2.0 * uSize.z));
  float arm = aInfo.z > 0.5 ? min(len * 0.3, clamp(len * 0.2, 7.0 * uPx, 24.0 * uPx)) * mix(0.3, 1.0, uIn) : len;
  transformed += aDir * arm * aInfo.y;
  transformed += vec3(position.x, position.y, position.z) * (1.0 - uIn) * 9.0 * uPx;
}`,
      project: `
if (aInfo.z < 1.5) {
  vec3 toCam = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  float shown = max(step(1e-3, dot(aF1, toCam)), step(1e-3, dot(aF2, toCam)));
  float hw = 0.5 * (aInfo.z > 0.5 ? uW : min(1.0, uW));
  vec2 t2 = (modelViewMatrix * vec4(aDir, 0.0)).xy;
  float tl = length(t2);
  shown *= step(1e-3, tl);
  t2 /= max(tl, 1e-3);
  float r = hw + 1.0;
  // Square caps, so three arms meet in a clean corner.
  mvPosition.xy += (vec2(-t2.y, t2.x) * aInfo.x * r + t2 * (aInfo.y * 2.0 - 1.0) * (aInfo.z > 0.5 ? hw : 0.0)) * uPx * shown;
  mvPosition.z += 0.05;
  if (shown < 0.5) mvPosition.xyz = vec3(0.0, 0.0, 1e5);
  gl_Position = projectionMatrix * mvPosition;
  vF = vec4(aInfo.x * r, hw, 0.0, 0.0);
}`,
      fragHead: "varying vec4 vF;\nvarying float vKind;\nuniform float uFine;\nuniform float uFoot;\nuniform float uIn;\n",
      frag: `
if (vKind > 1.5) {
  // Footprint: light gathers along the edge and falls away on both sides.
  vec2 q = abs(vF.xy) - vF.zw;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  float soft = max(0.5, 5.0 * uPx);
  float a = d < 0.0 ? 0.28 + 0.72 * exp(d / soft) : exp(-d * 2.6 / soft) * (1.0 - smoothstep(0.55, 1.0, d / max(0.9, 8.0 * uPx)));
  diffuseColor.a *= uFoot * a * uIn;
} else {
  float a = 1.0 - smoothstep(vF.y - 0.5, vF.y + 0.6, abs(vF.x));
  diffuseColor.a *= a * (vKind > 0.5 ? 1.0 : uFine) * smoothstep(0.0, 0.5, uIn);
}`,
    },
  );
}

/* ------------------------------------------------------------------ */
/* Floor plate                                                        */
/* ------------------------------------------------------------------ */

/** A unit floor square, centred, facing up. */
export const FLOOR_QUAD = (() => {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0, 1]), 3));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
})();

export interface PlateUniforms extends Record<string, IUniform> {
  uHalf: IUniform<Vector3>;
  uFill: IUniform<number>;
  uEdge: IUniform<number>;
}
/** A place's footprint: a soft fill, a little denser toward its rim, and one fine even edge. */
export function plateMaterial(uniforms: PlateUniforms, params: MeshBasicMaterialParameters) {
  return overlayMaterial(params, {
    key: "plate",
    uniforms,
    vert: "varying vec2 vP;\nuniform vec3 uHalf;\n",
    begin: "transformed = position * (uHalf + 10.0 * uPx);\nvP = transformed.xz;",
    fragHead: "varying vec2 vP;\nuniform vec3 uHalf;\nuniform float uFill;\nuniform float uEdge;\n",
    frag: `
{
  const float R = 0.5;
  vec2 q = abs(vP) - uHalf.xz + R;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - R;
  float px = d / perPx(d);
  float dpr = uPx / max(1e-6, length(dFdx(vP)));
  px /= max(1.0, dpr);
  float inside = 1.0 - smoothstep(-0.5, 0.5, px);
  float line = 1.0 - smoothstep(uEdge * 0.5 - 0.35, uEdge * 0.5 + 0.65, abs(px));
  diffuseColor.a *= max(line, inside * uFill * (0.55 + 0.45 * exp(d / 2.4) + 0.9 * exp(d / 0.5)));
}`,
  });
}

/* ------------------------------------------------------------------ */
/* Beacons and pins                                                   */
/* ------------------------------------------------------------------ */

/** Rings on the floor, a slim column, a small head: one instance per beacon. */
export function beaconGeometry() {
  const g = new BufferGeometry();
  const pos: number[] = [];
  const index: number[] = [];
  for (const kind of [0, 1, 2]) {
    const at = pos.length / 3;
    for (const v of [-1, 1]) for (const u of [-1, 1]) pos.push(u, kind, v);
    index.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
  }
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(index);
  return g;
}

/** `iB` per instance: ring radius, column height, level (0 info, 1 warning, 2 critical, 3 plant pin), phase. */
export function beaconMaterial(uniforms: { uTime: IUniform<number> }, params: MeshBasicMaterialParameters) {
  return overlayMaterial(
    { side: 2, ...params },
    {
      key: "beacon",
      uniforms,
      vert: "attribute vec4 iB;\nvarying vec4 vB;\nvarying vec3 vQ;\n",
      begin: `
vB = iB;
transformed = vec3(0.0);
if (position.y < 0.5) transformed = vec3(position.x, 0.0, position.z) * iB.x * 1.5;
vQ = vec3(position.x, position.z, position.y);`,
      project: `
if (position.y > 0.5) {
  bool isHead = position.y > 1.5;
  float up = isHead ? iB.y : iB.y * (position.z * 0.5 + 0.5);
  mvPosition = modelViewMatrix * instanceMatrix * vec4(0.0, up, 0.0, 1.0);
  mvPosition.xy += isHead ? position.xz * 9.0 * uPx : vec2(position.x * 7.0 * uPx, 0.0);
  mvPosition.z += 0.1;
  gl_Position = projectionMatrix * mvPosition;
}`,
      fragHead: "varying vec4 vB;\nvarying vec3 vQ;\nuniform float uTime;\n",
      frag: `
{
  float lvl = vB.z, a = 0.0;
  bool pin = lvl > 2.5;
  float crit = !pin && lvl > 1.5 ? 1.0 : 0.0;
  if (vQ.z < 0.5) {
    float r = length(vQ.xy) * 1.5;          // in ring radii
    float w = perPx(r);
    float dprR = max(1.0, uPx / (vB.x * 1.5) * 1.5 / max(1e-6, length(dFdx(vQ.xy)) * 1.5));
    w *= dprR;
    a = (1.0 - smoothstep(0.4, 1.5, abs(r - 1.0) / w)) * 0.9;
    if (crit > 0.5) a = max(a, (1.0 - smoothstep(0.2, 1.2, abs(r - 0.72) / w)) * 0.7);
    a = max(a, (0.05 + 0.13 * smoothstep(0.2, 1.0, r)) * (1.0 - smoothstep(1.0 - w, 1.0 + w, r)) * (0.8 + 0.6 * crit));
    // The pulse: leaves quickly, slows as it opens, and is gone before it stops.
    if (lvl > 0.5) {
      float t = fract(uTime * (crit > 0.5 ? 0.42 : 0.28) + vB.w);
      float o = 1.0 - pow(1.0 - t, 3.0);
      a = max(a, (1.0 - smoothstep(0.5, 2.2, abs(r - mix(0.3, 1.42, o)) / w)) * (1.0 - t) * (1.0 - t) * 0.85);
    }
  } else if (vQ.z < 1.5) {
    float x = abs(vQ.x) * 7.0, y = vQ.y * 0.5 + 0.5;
    a = (1.0 - smoothstep(0.35, 1.25, x)) * (pin ? 0.95 : 0.85) + (pin ? 0.0 : exp(-x * 0.55) * 0.3);
    a *= pin ? 1.0 : mix(0.95, 0.5, y);
    if (crit > 0.5) a *= 0.8 + 0.35 * exp(-abs(y - fract(uTime * 0.42 + vB.w)) * 9.0);
  } else {
    float r = length(vQ.xy) * 9.0;
    float R = pin ? 4.6 : mix(2.6, 3.8, crit);
    a = 1.0 - smoothstep(R - 0.5, R + 0.6, r);
    if (pin) {
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(R - 0.6, R + 0.4, r));
      a = 1.0 - smoothstep(R + 1.6, R + 2.6, r);
    } else a = max(a, (1.0 - smoothstep(0.3, 1.2, abs(r - R - 2.8))) * 0.55 * step(0.5, lvl));
  }
  diffuseColor.a *= a;
}`,
    },
  );
}

/* ------------------------------------------------------------------ */
/* Stage nodes                                                        */
/* ------------------------------------------------------------------ */

/** `iN` per instance: 0 done (solid), 1 active (solid with rings), 2 planned (open). Faces the viewer at a steady size. */
export function nodeMaterial(uniforms: { uTime: IUniform<number>; uPaper: IUniform<Color> }) {
  return overlayMaterial(
    { depthTest: false },
    {
      key: "node",
      uniforms,
      vert: "attribute float iN;\nvarying vec2 vQ;\nvarying float vN;\n",
      begin: "transformed = vec3(0.0);\nvN = iN;\nvQ = position.xy * 16.0;",
      project: `
mvPosition.xy += position.xy * 16.0 * uPx * clamp(0.055 / uPx, 1.0, 1.7);
gl_Position = projectionMatrix * mvPosition;`,
      fragHead: "varying vec2 vQ;\nvarying float vN;\nuniform float uTime;\nuniform vec3 uPaper;\n",
      frag: `
{
  float r = length(vQ);
  bool act = vN > 0.5 && vN < 1.5, plan = vN > 1.5;
  float R = act ? 5.0 : 4.2;
  float disc = 1.0 - smoothstep(R - 0.5, R + 0.5, r);
  // A rim of the page colour lifts the node off its own ribbon.
  float rim = 1.0 - smoothstep(R + 1.4, R + 2.4, r);
  vec3 c = diffuseColor.rgb;
  vec3 mid = plan ? uPaper : mix(c, vec3(1.0), 0.9 * (1.0 - smoothstep(0.9, 1.9, r)));
  c = mix(uPaper, plan ? mix(mid, c, smoothstep(R - 2.0, R - 1.0, r)) : mid, disc);
  float a = rim;
  if (act) {
    float t = fract(uTime * 0.36);
    float o = 1.0 - pow(1.0 - t, 3.0);
    float ring = (1.0 - smoothstep(0.3, 1.2, abs(r - 9.2))) * 0.9;
    ring = max(ring, (1.0 - smoothstep(0.3, 1.4, abs(r - mix(8.0, 15.0, o)))) * (1.0 - t) * (1.0 - t));
    c = mix(diffuseColor.rgb, c, rim);
    a = max(rim, ring);
  }
  diffuseColor = vec4(c, diffuseColor.a * a);
}`,
    },
  );
}
