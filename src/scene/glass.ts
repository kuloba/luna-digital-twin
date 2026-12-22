import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshBasicMaterial } from "three";
import { C, isDark } from "@/lib/theme";

type V3 = [number, number, number];
type V2 = [number, number];

/** What a pane is: upright wall glass, roof glass (fades when you are inside the zone), or the woven energy screen. */
export const PANE = { wall: 0, roof: 1, cloth: 2 };

/**
 * Collects panes into one geometry. Each corner carries its place on the sheet
 * in metres and the spacing of the glazing bars, so the bars are drawn by the
 * glass shader: always anti-aliased, and no geometry however many there are.
 */
export class GlassBuilder {
  private p: number[] = [];
  private n: number[] = [];
  private s: number[] = [];
  private k: number[] = [];

  /** Corners in order around the sheet, `uv` in metres, `grid` the bar spacing along u and v. */
  sheet(pts: V3[], uv: V2[], grid: V2, kind: number) {
    const [a, b, c] = pts;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let i = 1; i < pts.length - 1; i++)
      for (const j of [0, i, i + 1]) {
        this.p.push(...pts[j]);
        this.n.push(n[0] / l, n[1] / l, n[2] / l);
        this.s.push(uv[j][0], uv[j][1], grid[0], grid[1]);
        this.k.push(kind);
      }
    return this;
  }

  /** An upright sheet from (x0, z0) to (x1, z1), between two heights. Bars count from (x0, z0) and the ground. */
  wall(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, grid: V2, u0 = 0, kind = PANE.wall) {
    const w = Math.hypot(x1 - x0, z1 - z0);
    return this.sheet([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], [[u0, y0], [u0 + w, y0], [u0 + w, y1], [u0, y1]], grid, kind);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("aSheet", new BufferAttribute(new Float32Array(this.s), 4));
    g.setAttribute("aKind", new BufferAttribute(new Float32Array(this.k), 1));
    return g;
  }
}

/**
 * Glass that is nearly nothing face-on and brightens at a glancing angle, with
 * a few long soft streaks as if the studio's strip lights were reflected in
 * it. Every pane sits a hair off true, so a streak breaks from pane to pane.
 * It is unlit (one cheap pass), and `inside` fades the roof while the camera
 * is in the zone so it never veils the crop.
 */
export function glassMaterial(inside: { value: number }) {
  const dark = isDark();
  const m = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false });
  const uniforms = {
    uGlInside: inside,
    uGlTint: { value: new Color(dark ? "#5f8aa3" : "#7fa9bd") },
    uGlShine: { value: new Color(dark ? "#dcebf5" : "#ffffff") },
    uGlBar: { value: new Color(dark ? C.glassEdge : "#8ea2b0").lerp(new Color(dark ? "#c3d0da" : "#8ea2b0"), 0.35) },
    uGlCloth: { value: new Color(dark ? "#b9c1c8" : "#f2f4f4") },
    /** Resting opacity, Fresnel gain, streak gain, bar opacity. */
    uGlK: { value: dark ? [0.014, 0.42, 0.22, 0.46] : [0.05, 0.42, 0.34, 0.62] },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader =
      "attribute vec4 aSheet;\nattribute float aKind;\nvarying vec4 vSheet;\nvarying float vKind;\nvarying vec3 vGlP;\nvarying vec3 vGlN;\n" +
      sh.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
  {
    vec4 gp = vec4(transformed, 1.0);
    vec3 gn = normal;
    #ifdef USE_INSTANCING
    gp = instanceMatrix * gp;
    gn = mat3(instanceMatrix) * gn;
    #endif
    vGlP = (modelMatrix * gp).xyz;
    vGlN = mat3(modelMatrix) * gn;
    vSheet = aSheet;
    vKind = aKind;
  }`,
      );
    sh.fragmentShader =
      "varying vec4 vSheet;\nvarying float vKind;\nvarying vec3 vGlP;\nvarying vec3 vGlN;\nuniform float uGlInside;\nuniform vec3 uGlTint;\nuniform vec3 uGlShine;\nuniform vec3 uGlBar;\nuniform vec3 uGlCloth;\nuniform float uGlK[4];\n" +
      sh.fragmentShader.replace(
        "#include <opaque_fragment>",
        `
  {
    vec2 px = fwidth(vSheet.xy) + 1e-5;
    vec2 cell = vSheet.xy / vSheet.zw;
    vec2 d = (0.5 - abs(fract(cell) - 0.5)) * vSheet.zw;
    // Bars 36 mm wide; thinner than a pixel, they fade by how much of it they cover.
    vec2 cov = (1.0 - smoothstep(vec2(0.018) - px * 0.5, vec2(0.018) + px * 0.5, d)) * min(vec2(1.0), 0.05 / px);
    float bar = max(cov.x, cov.y);
    vec3 V = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
    vec2 id = floor(cell + 0.0001);
    vec3 h = fract(sin(vec3(dot(id, vec2(12.98, 78.23)), dot(id, vec2(39.34, 11.13)), dot(id, vec2(73.15, 52.23))) + floor(vGlP.x / 2.3333) * 1.7) * 43758.54);
    vec3 N = normalize(normalize(vGlN) + (h - 0.5) * 0.022);
    N *= dot(N, V) < 0.0 ? -1.0 : 1.0;
    float c = dot(N, V);
    float fres = 0.04 + 0.96 * pow(1.0 - c, 5.0);
    // Where the mirror ray lands 35 m out, crossed by long light strips.
    vec3 q = vGlP + reflect(-V, N) * 35.0;
    float s = dot(q, vec3(0.13, 0.05, 0.115));
    float streak = smoothstep(0.72, 0.98, sin(s)) + 0.55 * smoothstep(0.93, 0.995, sin(s + 0.95));
    float roof = step(0.5, vKind);
    float far = 1.0 - uGlInside * mix(0.35, 0.72, roof);
    float shine = (fres * uGlK[1] + streak * uGlK[2] * (0.45 + 1.8 * fres)) * far;
    float a = uGlK[0] * far + shine;
    vec3 col = mix(uGlTint, uGlShine, clamp(shine * 2.6, 0.0, 1.0));
    float ba = bar * uGlK[3] * mix(1.0, 0.72, uGlInside * roof);
    col = mix(col, uGlBar, ba / max(ba + a * (1.0 - ba), 1e-4));
    a = ba + a * (1.0 - ba);
    if (vKind > 1.5) {
      // Energy screen: a pleated, see-through weave of aluminium strips with a solid leading edge.
      float pleat = 0.5 + 0.5 * sin(vSheet.x * 15.7);
      pleat = mix(0.5, pleat, 1.0 - smoothstep(0.08, 0.2, px.x));
      col = uGlCloth * (0.8 + 0.3 * pleat);
      a = mix(0.28, 0.16, uGlInside) * (0.75 + 0.5 * pleat);
      a = max(a, 0.8 * smoothstep(0.965, 0.98, vSheet.y));
    }
    gl_FragColor = vec4(col, a);
  }`,
      );
  };
  m.customProgramCacheKey = () => "luna-glass";
  return m;
}
