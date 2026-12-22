import { DataTexture, LinearFilter, LinearMipmapLinearFilter, type Material, NoColorSpace, RepeatWrapping, RGBAFormat, Vector4 } from "three";

/**
 * Surface finishes. A finish gives a plain MeshStandardMaterial the grain,
 * sheen and relief of a real material without image files or UVs: detail comes
 * from one small tiling noise texture, projected along the face's main axis
 * from positions in metres, so it survives <Static> merging and instancing and
 * its mipmaps fade it out by themselves when the camera pulls back.
 *
 *   <meshStandardMaterial {...surf("metal")} color={C.steel} />
 *
 * The shader part is added by the hook in Focus.tsx (which patches every
 * built-in material anyway), and Static.tsx keys its batches on the finish.
 */
export type Finish =
  | "concrete"
  | "epoxy"
  | "asphalt"
  | "soil"
  | "paint"
  | "panel"
  | "corrugated"
  | "metal"
  | "galvanised"
  | "plastic"
  | "rubber"
  | "cardboard"
  | "wood"
  | "film"
  /** Smooth and even: what a material without a finish gets, so it can share the shader. */
  | "plain";

interface Spec {
  roughness: number;
  metalness: number;
  env: number;
  /** Detail: tiles per metre (fine), albedo strength, roughness strength, relief. */
  detail: [number, number, number, number];
  /** Pattern: 0 grain, 1 streaks (brushing, wood grain), 2 vertical ribs, 3 joints, 4 flat cells (zinc spangle, aggregate); period in metres; strength; coarse blotches. */
  pattern: [number, number, number, number];
}

const FINISH: Record<Finish, Spec> = {
  concrete: { roughness: 0.84, metalness: 0, env: 0.08, detail: [0.55, 0.075, 0.14, 0.12], pattern: [3, 4, 0.35, 0.09] },
  epoxy: { roughness: 0.34, metalness: 0, env: 0.08, detail: [0.3, 0.006, 0.04, 0.012], pattern: [0, 0, 0, 0.035] },
  asphalt: { roughness: 0.95, metalness: 0, env: 0.35, detail: [1.1, 0.3, 0.1, 0.35], pattern: [4, 0, 0.6, 0.12] },
  soil: { roughness: 1, metalness: 0, env: 0.3, detail: [1.6, 0.6, 0.06, 0.8], pattern: [4, 0, 0.35, 0.16] },
  paint: { roughness: 0.42, metalness: 0.05, env: 0.8, detail: [1.6, 0.01, 0.06, 0.04], pattern: [0, 0, 0, 0.015] },
  panel: { roughness: 0.5, metalness: 0.1, env: 0.75, detail: [1.2, 0.014, 0.06, 0.025], pattern: [3, 1.2, 0.4, 0.015] },
  corrugated: { roughness: 0.46, metalness: 0.35, env: 0.9, detail: [1.2, 0.03, 0.08, 0.05], pattern: [2, 0.2, 1, 0.03] },
  metal: { roughness: 0.34, metalness: 0.7, env: 1.15, detail: [1.4, 0.07, 0.16, 0.03], pattern: [1, 0, 0.85, 0.03] },
  galvanised: { roughness: 0.48, metalness: 0.55, env: 1, detail: [1.1, 0.09, 0.2, 0], pattern: [4, 0, 0.9, 0.05] },
  plastic: { roughness: 0.38, metalness: 0, env: 0.8, detail: [2.4, 0.008, 0.05, 0.03], pattern: [0, 0, 0, 0.012] },
  rubber: { roughness: 0.88, metalness: 0, env: 0.5, detail: [2.4, 0.12, 0.08, 0.15], pattern: [0, 0, 0, 0.05] },
  cardboard: { roughness: 0.92, metalness: 0, env: 0.35, detail: [1.6, 0.11, 0.03, 0.06], pattern: [1, 0, 0.6, 0.05] },
  wood: { roughness: 0.82, metalness: 0, env: 0.4, detail: [1, 0.2, 0.08, 0.1], pattern: [1, 0, 1, 0.1] },
  film: { roughness: 0.18, metalness: 0, env: 1.2, detail: [0.9, 0.03, 0.16, 0.5], pattern: [0, 0, 0, 0.04] },
  plain: { roughness: 0.5, metalness: 0, env: 1, detail: [1, 0, 0, 0], pattern: [0, 0, 0, 0] },
};

export type Surfaced = Material & { finish?: Finish };

/** Props for a meshStandardMaterial with this finish. Later props (roughness, metalness) still win. */
export function surf(finish: Finish) {
  const s = FINISH[finish];
  return { finish, roughness: s.roughness, metalness: s.metalness, envMapIntensity: s.env };
}

/* Shader ------------------------------------------------------------- */

const N = 256;
let tex: DataTexture | undefined;

/** R: fine grain, G: soft blotches, B: horizontal streaks, A: flat cells. Tiles, and averages to 0.5 so far mips are neutral. */
function noiseTexture() {
  if (tex) return tex;
  const data = new Uint8Array(N * N * 4);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const octave = (nx: number, ny: number) => {
    const g = Float32Array.from({ length: nx * ny }, rnd);
    return (x: number, y: number) => {
      const fx = (x / N) * nx, fy = (y / N) * ny;
      const i = Math.floor(fx), j = Math.floor(fy);
      let u = fx - i, v = fy - j;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      const a = g[(j % ny) * nx + (i % nx)], b = g[(j % ny) * nx + ((i + 1) % nx)];
      const c = g[((j + 1) % ny) * nx + (i % nx)], d = g[((j + 1) % ny) * nx + ((i + 1) % nx)];
      return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
    };
  };
  const fine = [octave(32, 32), octave(64, 64), octave(128, 128)];
  const soft = [octave(4, 4), octave(8, 8), octave(16, 16)];
  const streak = [octave(4, 128), octave(6, 48), octave(3, 20)];
  const sum = (o: ((x: number, y: number) => number)[], w: number[], x: number, y: number) => o.reduce((s, f, i) => s + f(x, y) * w[i], 0);
  // Mixing octaves flattens them toward grey: stretch the result so a finish's strength means what it says.
  const stretch = (v: number) => 255 * Math.min(1, Math.max(0, 0.5 + (v - 0.5) * 2));
  // A jittered grid of points; each texel takes the tone of its nearest one.
  const K = 22;
  const seeds = Float32Array.from({ length: K * K * 3 }, rnd);
  const cells = (x: number, y: number) => {
    const u = (x / N) * K, v = (y / N) * K;
    let best = 9, tone = 0;
    for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++)
      for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
        const s = (((j + K) % K) * K + ((i + K) % K)) * 3;
        const d = (i + seeds[s] - u) ** 2 + (j + seeds[s + 1] - v) ** 2;
        if (d < best) (best = d), (tone = seeds[s + 2]);
      }
    return tone;
  };
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = (y * N + x) * 4;
      data[k] = stretch(sum(fine, [0.4, 0.34, 0.26], x, y));
      data[k + 1] = stretch(sum(soft, [0.5, 0.3, 0.2], x, y));
      data[k + 2] = stretch(sum(streak, [0.35, 0.35, 0.3], x, y));
      data[k + 3] = 255 * cells(x, y);
    }
  tex = new DataTexture(data, N, N, RGBAFormat);
  // Our own mip levels rather than the driver's: the same everywhere, and the average is what far views show.
  const levels = [{ data, width: N, height: N }];
  for (let n = N / 2; n >= 1; n /= 2) {
    const up = levels[levels.length - 1].data, out = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        for (let c = 0; c < 4; c++) {
          const at = (i: number, j: number) => up[((y * 2 + j) * n * 2 + x * 2 + i) * 4 + c];
          out[(y * n + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1) + 2) >> 2;
        }
    levels.push({ data: out, width: n, height: n });
  }
  tex.mipmaps = levels as unknown as typeof tex.mipmaps;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 4;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const vec = new Map<Finish, { detail: Vector4; pattern: Vector4 }>();

/** Adds the finish to a MeshStandardMaterial shader. Called from the shared hook in Focus.tsx, before the focus code goes in. */
export function applyFinish(sh: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }, finish: Finish) {
  if (!sh.fragmentShader.includes("#include <lights_physical_fragment>")) return;
  let v = vec.get(finish);
  if (!v) vec.set(finish, (v = { detail: new Vector4(...FINISH[finish].detail), pattern: new Vector4(...FINISH[finish].pattern) }));
  sh.uniforms.uSurfTex = { value: noiseTexture() };
  sh.uniforms.uSurfD = { value: v.detail };
  sh.uniforms.uSurfP = { value: v.pattern };
  sh.vertexShader =
    "varying vec3 vSurfP;\nvarying vec3 vSurfN;\nuniform vec4 uSurfP;\n" +
    sh.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
  // Local metres: merged scenery is already in world space, moving things carry their finish with them.
  vSurfP = transformed;
  vSurfN = objectNormal;
  #ifdef USE_INSTANCING
  vec3 surfS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  // Patterns line up across instances; grain gets its own patch per instance, fixed to it so it never slides as it moves.
  vSurfP = transformed * surfS + (uSurfP.x > 1.5 && uSurfP.x < 3.5 ? instanceMatrix[3].xyz : fract(float(gl_InstanceID) * vec3(0.618, 0.755, 0.57)) * 7.0);
  vSurfN = objectNormal / max(surfS, vec3(1e-4));
  #endif`,
    );
  sh.fragmentShader =
    "varying vec3 vSurfP;\nvarying vec3 vSurfN;\nuniform sampler2D uSurfTex;\nuniform vec4 uSurfD;\nuniform vec4 uSurfP;\n" +
    sh.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      `#include <normal_fragment_maps>
  {
    vec3 an = abs(vSurfN);
    // u runs along the ground, v up the wall (or both on the ground for floors and tops).
    bool top = an.y >= max(an.x, an.z);
    vec2 suv = top ? vSurfP.xz : (an.x > an.z ? vSurfP.zy : vSurfP.xy);
    vec4 sFine = texture2D(uSurfTex, suv * uSurfD.x);
    float sCoarse = texture2D(uSurfTex, suv * 0.043 + 0.37).g - 0.5;
    float g = sFine.r - 0.5;
    float h = g;
    float dark = 0.0;
    if (uSurfP.x > 3.5) {
      h = mix(g, sFine.a - 0.5, uSurfP.z);
    } else if (uSurfP.x > 2.5) {
      // Panel joints: a fine recessed line, anti-aliased and gone once it is thinner than a pixel.
      vec2 jw = fwidth(suv) + 1e-5;
      vec2 jd = abs(fract(suv / uSurfP.y + 0.5) - 0.5) * uSurfP.y;
      vec2 j = 1.0 - smoothstep(vec2(0.008), vec2(0.008) + jw * 1.2, jd);
      j *= clamp(0.02 / jw, 0.0, 1.0);
      float jj = top ? max(j.x, j.y) : j.x;
      dark = jj * uSurfP.z;
    } else if (uSurfP.x > 1.5) {
      // Vertical ribs, on walls only; relief shows as light and shade, faded before it can shimmer.
      float rw = fwidth(suv.x) / uSurfP.y;
      float rib = top ? 0.0 : sin(suv.x / uSurfP.y * 6.2831853) * (1.0 - smoothstep(0.2, 0.5, rw));
      h += rib * 0.55 * uSurfP.z;
      dark = (0.5 - 0.5 * rib) * 0.12 * uSurfP.z * (top ? 0.0 : 1.0);
    } else if (uSurfP.x > 0.5) {
      h = mix(g, texture2D(uSurfTex, suv * uSurfD.x * 0.7).b - 0.5, uSurfP.z);
    }
    diffuseColor.rgb *= clamp(1.0 + h * uSurfD.y * 2.0 + sCoarse * uSurfP.w * 2.0 - dark, 0.0, 2.0);
    roughnessFactor = clamp(roughnessFactor + (h + sCoarse * 0.7) * uSurfD.z, 0.05, 1.0);
    // Relief from the height's screen-space slope (Mikkelsen), as three's bump map does it.
    vec3 sX = dFdx(-vViewPosition), sY = dFdy(-vViewPosition);
    float hs = h * uSurfD.w * 0.02;
    float dhx = dFdx(hs), dhy = dFdy(hs);
    vec3 r1 = cross(sY, normal), r2 = cross(normal, sX);
    float det = dot(sX, r1) * faceDirection;
    vec3 sg = sign(det) * (dhx * r1 + dhy * r2);
    normal = normalize(abs(det) * normal - sg);
  }`,
    );
}
