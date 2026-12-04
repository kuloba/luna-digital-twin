import type { TwinSnapshot } from "./bridge";
import { TIER_PX, TIER_ZOOMS, type Observed } from "./observed";

/**
 * The weather twin behind the sites view, rendered the way a flight sim does
 * rather than as a picture of weather, over the real world:
 *
 *  - The ground is Esri World Imagery around each site (see observed.ts),
 *    sampled from the sharpest of ten tiers that covers each point. Kent's
 *    3D twin, photographed straight down by its own renderer, takes over in
 *    the last few hundred metres of the descent, so the landing is the twin.
 *  - Where the cloud is comes from the live GOES infrared scan over the site
 *    (bright = cold = high cloud), the way God's Eye View drapes it on its
 *    globe; here it is the coverage map of a ray-marched volume, so the real
 *    cloud field has real tops, bases, light and shadow. The radar mosaic is
 *    laid over it as a data layer from high up.
 *  - Clouds are volumes. Each pixel's ray is marched through up to three
 *    layers (the high cloud sea seen before choosing a site, the site's own
 *    deck, and low scud), sampling a 3D Perlin-Worley noise volume baked on
 *    the GPU at start-up. Light is the sun through the cloud (Beer-Lambert
 *    with a multiple-scattering approximation and a two-lobe phase function)
 *    plus sky and ground ambient, so tops are bright, bases grey, thin edges
 *    glow, and flying through a layer is fog, not a fade.
 *  - Rain and snow are particles in 3D: thousands of streaks or flakes in
 *    nested boxes around the camera, projected with the same camera, so they
 *    have depth, parallax and perspective, slant with the wind and stream
 *    past as you descend.
 *  - Cloud shadows fall on the ground, and the air between is Koschmieder
 *    haze driven by the reported visibility.
 *
 * Every input is a number from a weather reading (cloud cover, precipitation,
 * wind, visibility), so a real Weather API response drives it exactly like the
 * simulated one.
 *
 * Cost: the clouds are marched into a buffer at about half the CSS
 * resolution (they are soft) and upsampled; ground and particles draw at
 * near device resolution. Both scales back off if frames run long. When the
 * view isn't visible the loop stops entirely.
 */

export interface SkyParams {
  /** Ground point the camera looks at (m; x east, z south, campus origin). */
  tx: number;
  tz: number;
  /** Camera height above the ground (m). */
  h: number;
  /** Degrees below the horizon the camera looks; 90 is straight down. */
  pitch: number;
  /** 0–1: the generic sea of cloud seen from high above before choosing a site. */
  deck: number;
  /** The site's own layer: 0–1 cover, 0–1 how grey and heavy, base and thickness (m). */
  cover: number;
  dark: number;
  base: number;
  thick: number;
  /** 0–1 low ragged cloud under the deck. */
  scud: number;
  rain: number;
  snow: number;
  /** Visibility (km). */
  vis: number;
  /** Wind (m/s toward +x east, +z south). */
  windX: number;
  windZ: number;
  /** 0 light, 1 dark theme grade. */
  night: number;
  /** 0–1 how much the weather grades the ground. Falls to 0 on landing, where the twin takes over as is. */
  grade: number;
  /** 0–1 Kent's 3D twin over the satellite ground (1 at the landing). */
  twin: number;
  /** 0–1 how much the observed cloud field (GOES) drives the site's cloud, vs the reading's procedural deck. */
  obs: number;
  /** 0–1 the radar mosaic drawn over the view. */
  radar: number;
}

export const DEFAULT_SKY: SkyParams = {
  tx: 0, tz: 0, h: 3600, pitch: 36, deck: 1, cover: 0, dark: 0.1, base: 1300, thick: 700, scud: 0, rain: 0, snow: 0, vis: 30, windX: 4, windZ: 1.5, night: 0, grade: 1, twin: 0, obs: 0, radar: 0,
};

/** Vertical field of view (degrees). */
export const FOV = 40;
const TAN_HALF = Math.tan(((FOV / 2) * Math.PI) / 180);
/** Camera height (m) that shows `mPerPx` metres per CSS pixel on a straight-down view of a canvas `cssH` tall. */
export const heightFor = (mPerPx: number, cssH: number) => (mPerPx * cssH) / (2 * TAN_HALF);

/**
 * The sky's sun sits behind the camera's shoulder (east-north-east, about 50° up), so the cloud you look
 * across is front-lit: bright tops, blue-grey shade, shadows thrown away from you onto the ground. (The
 * twin's own key light is south-west; by the time the camera reaches the ground the weather, and its
 * shadows, have let go, so the two never meet.)
 */
const SUN = (() => {
  const v = [0.55, 0.78, -0.3];
  const l = Math.hypot(v[0], v[1], v[2]);
  return v.map((x) => x / l) as [number, number, number];
})();

/** Painted grounds span this many metres (see ground.ts). */
export const PAINT_M = 1600;
const NOISE3 = 128;

/* ------------------------------------------------------------------ */
/* GLSL                                                                 */
/* ------------------------------------------------------------------ */

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

/** Shared: camera rays and the cloud density field. */
const COMMON = `
uniform vec2 uRes;
uniform vec3 uCam, uF, uR, uU;
uniform float uTan, uTime;
uniform sampler3D uN3;
uniform sampler2D uN2;
// Layers: x base, y top, z cover, w density. Extra: x scale of the weather map (m), y seed, z cumulus-ness, w grey.
uniform vec4 uL[3];
uniform vec4 uLx[3];
uniform vec2 uWind;
uniform vec3 uSun;
// Observed weather per ground slot: R infrared brightness, G precipitation, A has data. uObsE: extents (m); uObsH: has textures; uObsMix: slot B's share.
uniform sampler2D uObsA, uObsB;
uniform vec2 uObsE, uObsH;
uniform float uObsMix;
// 0–1 the fine erosion detail: full close to the cloud, off from high up, where it would only sparkle.
uniform float uDetail;

/** Infrared brightness to cloud cover (the ramp in observed.ts). */
float irCover(float v) { return smoothstep(0.56, 0.8, v); }
vec4 obsSlot(sampler2D t, float e, vec2 xz) {
  vec2 uv = 0.5 + xz / e;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(t, uv, 0.0);
}
/** x cloud cover, y how tall (0–1), z precipitation, w weight of data. */
vec4 observedAt(vec2 xz) {
  vec4 a = uObsH.x > 0.5 ? obsSlot(uObsA, uObsE.x, xz) : vec4(0.0);
  vec4 b = uObsH.y > 0.5 ? obsSlot(uObsB, uObsE.y, xz) : vec4(0.0);
  vec4 m = mix(a, b, uObsMix);
  float w = m.a;
  if (w < 0.01) return vec4(0.0);
  float v = m.r / w;
  return vec4(irCover(v) * w, smoothstep(0.6, 0.92, v), m.g, w);
}

vec3 rayDir(vec2 frag) {
  vec2 p = (frag - 0.5 * uRes) / (0.5 * uRes.y);
  return normalize(uF + (p.x * uR + p.y * uU) * uTan);
}
float remap(float v, float l0, float h0, float l1, float h1) { return l1 + (v - l0) * (h1 - l1) / (h0 - l0); }
float vn(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return texture(uN2, (i + f + 0.5) / 256.0).r;
}
const mat2 M2 = mat2(1.6, 1.2, -1.2, 1.6);
float wfbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vn(p); p = M2 * p; a *= 0.5; } return s / 0.9375; }

/** The layer's 2D weather map: where cloud can be, 0–1. Layer 0 is the observed field, broken up below the satellite's 2 km pixels. */
float coverage(vec2 xz, int i) {
  vec4 L = uL[i]; vec4 X = uLx[i];
  float w = wfbm((xz + uWind * uTime) / X.x + X.y);
  if (i == 0) {
    float c = observedAt(xz).x * L.z;
    return c * smoothstep(0.18, 0.5, w + c * 0.25);
  }
  // The weather map's values sit around 0.5; cover moves the threshold across them.
  float t = mix(0.76, 0.22, L.z);
  return smoothstep(t - 0.02, t + 0.1, w);
}

/** Cloud density at a point (m). detail adds the high-frequency erosion that gives edges their wisps. */
float density(vec3 p, int i, bool detail) {
  vec4 L = uL[i]; vec4 X = uLx[i];
  if (L.w <= 0.0 || p.y <= L.x || p.y >= L.y) return 0.0;
  float top = L.y;
  float cov;
  float obsTall = 1.0;
  // How far off this point is, 0 near to 1 at tens of kilometres, where sub-kilometre detail can only alias.
  float far = smoothstep(25000.0, 80000.0, distance(p, uCam));
  // The site's own modelled layers (deck, scud) belong to the site, not the region: from high up the satellite's
  // observed field carries the weather on its own.
  if (i != 0 && far >= 1.0) return 0.0;
  if (i == 0) {
    // Observed cloud stands as tall as the infrared says it is cold.
    vec4 ob = observedAt(p.xz);
    top = mix(L.x + (L.y - L.x) * 0.35, L.y, ob.y);
    obsTall = ob.y;
    float c0 = ob.x * L.z;
    float w = wfbm((p.xz + uWind * uTime) / X.x + X.y);
    cov = c0 * mix(smoothstep(0.18, 0.5, w + c0 * 0.25), 1.0, far);
  } else cov = coverage(p.xz, i) * (1.0 - far);
  float hf = (p.y - L.x) / (top - L.x);
  if (hf >= 1.0) return 0.0;
  // Flat bases and rounded, tapering tops; stratiform layers are flatter.
  float prof = smoothstep(0.0, mix(0.22, 0.1, X.z), hf) * smoothstep(1.0, mix(0.55, 0.25, X.z), hf);
  float c = cov * prof;
  if (c <= 0.01) return 0.0;
  vec3 drift = vec3(uWind.x, 0.0, uWind.y) * uTime;
  vec3 q = (p + drift) / 1500.0;
  vec4 n = texture(uN3, q);
  float wf = n.g * 0.625 + n.b * 0.25 + n.a * 0.125;
  float shape = remap(n.r, wf - 1.0, 1.0, 0.0, 1.0);
  // Tens of kilometres off, the 1.5 km noise is finer than a pixel and only sparkles as specks: let the
  // cloud follow its smooth coverage map instead, so far cloud reads as soft banks, not halftone.
  shape = mix(shape, 0.8, far);
  // Coverage carves the shape; it doesn't thin it (a small cumulus is as dense as a big one).
  float d = clamp(remap(shape, 1.0 - c, 1.0, 0.0, 1.0), 0.0, 1.0) * smoothstep(0.0, 0.25, c);
  // Thin, warm cloud (dim in the infrared) is a veil you see the ground through; cold, tall cloud is solid.
  if (i == 0) d *= mix(0.03, 1.0, pow(smoothstep(0.1, 0.85, obsTall), 1.5));
  if (detail && uDetail > 0.01 && d > 0.0 && d < 0.6) {
    vec4 m = texture(uN3, q * 6.1 + vec3(0.0, uTime * 0.004, 0.0));
    float df = m.g * 0.625 + m.b * 0.25 + m.a * 0.125;
    // Wispy at the base, billowy higher up.
    df = mix(df, 1.0 - df, clamp(hf * 3.0, 0.0, 1.0));
    d = mix(d, clamp(remap(d, df * 0.42, 1.0, 0.0, 1.0), 0.0, 1.0), uDetail);
  }
  return d * L.w;
}
`;

const CLOUD_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
out vec4 o;
${COMMON}
uniform vec3 uSunCol, uAmbTop, uAmbBot;
uniform float uGroundT;

float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
float ign(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void marchLayer(int i, vec3 ro, vec3 rd, float tMax, float jit, inout vec3 S, inout float T) {
  vec4 L = uL[i];
  if (L.w <= 0.0 || L.z <= 0.001) return;
  float t0, t1;
  if (abs(rd.y) < 1e-4) {
    if (ro.y < L.x || ro.y > L.y) return;
    t0 = 0.0; t1 = 40000.0;
  } else {
    float a = (L.x - ro.y) / rd.y, b = (L.y - ro.y) / rd.y;
    t0 = max(0.0, min(a, b)); t1 = max(a, b);
  }
  t1 = min(t1, min(tMax, 500000.0));
  if (t1 <= t0) return;
  float len = t1 - t0;
  int N = int(clamp(len / 70.0, 8.0, 28.0));
  float dt = len / float(N);
  float t = t0 + dt * jit;
  float cosA = dot(rd, uSun);
  // Two-lobe phase: a silver lining toward the sun and a soft glow looking down-sun.
  float ph = mix(hg(cosA, -0.2), hg(cosA, 0.72), 0.55) * 4.0 * 3.14159 * 0.5 + 0.35;
  float sigma = 0.075;
  for (int k = 0; k < 28; k++) {
    if (k >= N || T < 0.03) break;
    vec3 p = ro + rd * t;
    float d = density(p, i, true);
    if (d > 0.004) {
      // Light reaching this point from the sun, through the cloud above it.
      float od = 0.0;
      od += density(p + uSun * 45.0, i, false) * 45.0;
      od += density(p + uSun * 140.0, i, false) * 95.0;
      od += density(p + uSun * 330.0, i, false) * 190.0;
      od *= sigma;
      // Multiple scattering, three octaves (Hillaire 2016): light that bounced around inside still gets out.
      float beer = exp(-od) + 0.5 * exp(-od * 0.25) * 0.7 + 0.25 * exp(-od * 0.0625) * 0.5;
      float powder = 1.0 - exp(-d * sigma * 60.0);
      float hf = (p.y - L.x) / (L.y - L.x);
      vec3 amb = mix(uAmbBot, uAmbTop, smoothstep(0.0, 1.0, hf)) * (1.0 - 0.45 * uLx[i].w * (1.0 - hf));
      vec3 Ls = uSunCol * beer * mix(0.55, 1.0, powder) * ph + amb;
      float st = d * sigma;
      float tr = exp(-st * dt);
      S += T * Ls * (1.0 - tr);
      T *= tr;
    }
    t += dt;
  }
}

void main() {
  vec3 rd = rayDir(gl_FragCoord.xy);
  vec3 ro = uCam;
  float tMax = rd.y < -1e-4 ? -ro.y / rd.y : 1e9;
  float jit = ign(gl_FragCoord.xy);
  vec3 S = vec3(0.0);
  float T = 1.0;
  // Front to back: whichever layer the ray meets first.
  float e[3];
  for (int i = 0; i < 3; i++) {
    vec4 L = uL[i];
    float tb = abs(rd.y) < 1e-4 ? 0.0 : min((L.x - ro.y) / rd.y, (L.y - ro.y) / rd.y);
    e[i] = (ro.y > L.x && ro.y < L.y) ? -1.0 : (tb < 0.0 ? 1e9 : tb);
  }
  int a = 0, b = 1, c = 2;
  if (e[b] < e[a]) { int s = a; a = b; b = s; }
  if (e[c] < e[b]) { int s = b; b = c; c = s; }
  if (e[b] < e[a]) { int s = a; a = b; b = s; }
  marchLayer(a, ro, rd, tMax, jit, S, T);
  marchLayer(b, ro, rd, tMax, jit, S, T);
  marchLayer(c, ro, rd, tMax, jit, S, T);
  // Soft shoulder instead of clipping: sunlit tops keep their gradation.
  float A = 1.0 - T;
  S = (1.0 - exp(-S / max(A, 1e-3) * 1.3)) * A;
  o = vec4(S, 1.0 - T);
}`;

/** Ground, cloud shadows, haze and sky. Draws every pixel. */
const GROUND_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
precision highp sampler2DArray;
out vec4 o;
${COMMON}
uniform sampler2D uTierN, uTierW, uPaintA, uPaintB;
uniform sampler2DArray uSatA, uSatB;
uniform float uSatEA[${TIER_ZOOMS.length}], uSatEB[${TIER_ZOOMS.length}]; // per tier, coarse to fine: extent (m), 0 until loaded
uniform vec4 uTierNB, uTierWB; // centre x, centre z, extent, has
uniform vec2 uKind;            // per slot: 1 twin tiers, 0 painted
uniform vec2 uPaint;           // per slot: has a painting
uniform float uMix, uHasA, uHasB, uPaintM, uTwin;
uniform vec3 uBg, uPatchA, uPatchB, uPatchC, uRoad;
uniform vec3 uHaze, uSkyTop, uSkyHor;
uniform float uVisM, uGrade, uDarkG, uNight, uHazeK;

vec4 tier(sampler2D t, vec4 B, vec2 xz) {
  vec2 uv = vec2((B.x + B.z * 0.5 - xz.x) / B.z, (xz.y - B.y + B.z * 0.5) / B.z);
  vec4 c = texture(t, uv);
  // Feather the tier's own edge.
  float e = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  return c * smoothstep(0.0, 0.015, e) * B.w;
}

/** The world past each site's map: the twin's own pale map palette, very quiet, out to the horizon. */
vec3 far(vec2 xz) {
  float n = vn(xz / 260.0 + 17.0);
  float m = vn(xz / 90.0 + 3.0);
  vec3 c = mix(uPatchA, uPatchB, smoothstep(0.35, 0.65, n));
  c = mix(c, uPatchC, smoothstep(0.62, 0.8, m) * 0.7);
  // A loose grid of section roads.
  vec2 g = abs(fract((xz + vec2(vn(xz / 900.0) * 140.0)) / 805.0) - 0.5) * 805.0;
  float road = 1.0 - smoothstep(4.0, 7.0, min(g.x, g.y));
  c = mix(c, uRoad, road * 0.8);
  float r = length(xz);
  return mix(uBg, c, smoothstep(420.0, 1000.0, r) * 0.85);
}

/**
 * Satellite imagery: the sharpest loaded tier that covers the point, feathered into the next one out at its
 * edge, and the coarsest tier's mean colour past them all. Explicit gradients, so mip selection holds inside
 * the loop. Returns premultiplied colour and coverage.
 */
vec4 sat(sampler2DArray t, float E[${TIER_ZOOMS.length}], vec2 xz, vec2 dx, vec2 dy) {
  vec3 acc = vec3(0.0);
  float rem = 1.0;
  float coarse = -1.0;
  for (int k = ${TIER_ZOOMS.length - 1}; k >= 0; k--) {
    if (E[k] < 1.0) continue;
    coarse = float(k);
    float e = E[k];
    vec2 uv = 0.5 + xz / e;
    float edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    float w = smoothstep(0.0, 0.07, edge);
    if (w <= 0.0) continue;
    acc += textureGrad(t, vec3(uv, float(k)), dx / e, dy / e).rgb * w * rem;
    rem *= 1.0 - w;
    if (rem < 0.004) break;
  }
  if (coarse < 0.0) return vec4(0.0);
  if (rem > 0.004) acc += textureLod(t, vec3(0.5, 0.5, coarse), 12.0).rgb * rem;
  return vec4(acc, 1.0);
}

/** Satellite colour, graded to sit under the product: a touch of lift by day; by night, dim, cool and quiet. */
vec3 satGrade(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // Esri's mosaic is a little flat and grey from this far up (winter, haze in the source scenes): a touch of
  // vibrance and contrast so fields read green and water reads blue.
  vec3 day = clamp((mix(vec3(l), c, 1.22) - 0.5) * 1.08 + 0.5 + 0.02, 0.0, 1.0);
  vec3 night = mix(vec3(l), c, 0.55) * vec3(0.42, 0.47, 0.56);
  return mix(day, night, uNight);
}

vec3 site(float kind, float paint, sampler2D painted, sampler2DArray st, float E[${TIER_ZOOMS.length}], vec2 xz, vec2 dx, vec2 dy, vec3 base) {
  vec3 c = base;
  if (paint > 0.5) {
    vec2 uv = vec2(0.5 - xz.x / uPaintM, 0.5 - xz.y / uPaintM);
    float e = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    c = mix(c, texture(painted, uv).rgb, smoothstep(0.0, 0.12, e));
  }
  vec4 s = sat(st, E, xz, dx, dy);
  c = mix(c, satGrade(s.rgb), s.a);
  if (kind > 0.5 && uTwin > 0.001) {
    // Kent's twin, as Today draws it, over its own pale map.
    vec4 w = tier(uTierW, uTierWB, xz);
    vec4 n = tier(uTierN, uTierNB, xz);
    vec3 tw = w.rgb + base * (1.0 - w.a);
    tw = n.rgb + tw * (1.0 - n.a);
    c = mix(c, tw, uTwin);
  }
  return c;
}

void main() {
  vec3 rd = rayDir(gl_FragCoord.xy);
  if (rd.y > -1e-4) {
    float k = pow(1.0 - clamp(rd.y, 0.0, 1.0), 6.0);
    o = vec4(mix(uSkyTop, uSkyHor, k), 1.0);
    return;
  }
  float t = -uCam.y / rd.y;
  vec2 xz = uCam.xz + rd.xz * t;
  vec2 dx = dFdx(xz), dy = dFdy(xz);
  vec3 base = far(xz);
  vec3 a = uHasA > 0.5 ? site(uKind.x, uPaint.x, uPaintA, uSatA, uSatEA, xz, dx, dy, base) : base;
  vec3 b = uHasB > 0.5 ? site(uKind.y, uPaint.y, uPaintB, uSatB, uSatEB, xz, dx, dy, base) : base;
  vec3 col = mix(a, b, uMix);

  // Cloud shadows: the sun's ray from this point through each layer's middle.
  float od = 0.0;
  for (int i = 0; i < 3; i++) {
    vec4 L = uL[i];
    if (L.w <= 0.0 || L.z <= 0.001) continue;
    float mid = mix(L.x, L.y, i == 0 ? 0.25 : 0.4);
    vec2 p = xz + uSun.xz * (mid / uSun.y);
    od += density(vec3(p.x, mid, p.y), i, false) * (L.y - L.x) * 0.5;
  }
  float sh = 1.0 - exp(-od * 0.008);
  col *= 1.0 - 0.32 * sh * uGrade;
  // Overcast takes the sparkle out of the light.
  col = mix(col, col * vec3(0.88, 0.9, 0.93), uDarkG * uGrade);
  // Air between you and the ground (Koschmieder: 3.9 / visibility). The haze lives in the lowest couple of
  // kilometres, so the light crosses that column, not the whole straight path: from orbit the ground keeps its
  // colour and only the horizon goes milky. Exact for density exp(-y / H), and the straight path when low.
  const float HAZE_H = 2000.0;
  float air = HAZE_H / max(-rd.y, 1e-3) * (1.0 - exp(-uCam.y / HAZE_H));
  float fog = 1.0 - exp(-air * 1.5 / uVisM);
  col = mix(col, uHaze, clamp(fog, 0.0, 0.9) * uGrade * uHazeK);
  o = vec4(col, 1.0);
}`;

/** The radar mosaic over everything, as a data layer: reflectivity on God's Eye View's kind of ramp, soft at the edges. */
const RADAR_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
out vec4 o;
${COMMON}
uniform float uRadar, uNight;
vec3 ramp(float v) {
  vec3 c = mix(vec3(0.33, 0.86, 0.92), vec3(0.2, 0.55, 0.98), smoothstep(0.15, 0.35, v));
  c = mix(c, vec3(0.3, 0.85, 0.42), smoothstep(0.35, 0.52, v));
  c = mix(c, vec3(0.98, 0.84, 0.22), smoothstep(0.55, 0.7, v));
  c = mix(c, vec3(0.97, 0.36, 0.24), smoothstep(0.72, 0.9, v));
  return c;
}
void main() {
  vec3 rd = rayDir(gl_FragCoord.xy);
  if (rd.y > -1e-4) { o = vec4(0.0); return; }
  float t = -uCam.y / rd.y;
  vec2 xz = uCam.xz + rd.xz * t;
  float v = observedAt(xz).z;
  float a = smoothstep(0.08, 0.3, v) * uRadar * (0.55 + 0.45 * smoothstep(0.3, 0.9, v));
  // Fade toward the horizon, where it would only be a smear.
  a *= smoothstep(0.08, 0.3, -rd.y);
  vec3 c = ramp(v) * mix(1.0, 0.8, uNight);
  o = vec4(c * a, a);
}`;

/** The cloud buffer laid over the ground, and a quiet vignette. */
const COMP_FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform sampler2D uClouds;
uniform vec2 uRes;
uniform float uVig;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  // A small tent filter over the low-res march hides its per-pixel jitter.
  vec2 px = 0.75 / vec2(textureSize(uClouds, 0));
  vec4 c = 0.25 * (texture(uClouds, uv + vec2(px.x, px.y)) + texture(uClouds, uv + vec2(-px.x, px.y)) + texture(uClouds, uv + vec2(px.x, -px.y)) + texture(uClouds, uv - px));
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float v = mix(1.0 - uVig, 1.0, smoothstep(1.05, 0.3, length(p * vec2(0.8, 1.0))));
  // Premultiplied cloud over the ground, then the vignette darkens both.
  o = vec4(c.rgb * v, c.a);
}`;

/** Vignette on the ground where no cloud covers it (multiply pass). */
const VIG_FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform float uVig;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float v = mix(1.0 - uVig, 1.0, smoothstep(1.05, 0.3, length(p * vec2(0.8, 1.0))));
  o = vec4(vec3(v), 1.0);
}`;

/** Rain streaks and snowflakes: instanced quads, positions entirely from the instance id and time. */
const PART_VERT = `#version 300 es
precision highp float;
uniform mat4 uVP;
uniform vec3 uCam, uF;
uniform vec2 uRes;
uniform float uTime, uBox, uLen, uAlpha, uSeed, uKind, uTop, uFocal, uSize;
uniform vec3 uFall;
out float vA;
out vec2 vQ;
out float vSoft;
uint hu(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
vec3 h3(uint n) { return vec3(hu(n), hu(n ^ 0x9e3779b9u), hu(n ^ 0x85ebca6bu)) / 4294967295.0; }
void main() {
  vec3 r = h3(uint(gl_InstanceID) + uint(uSeed) * 65537u);
  float spd = mix(0.8, 1.2, fract(r.x * 7.13));
  vec3 pos = r * uBox + uFall * spd * uTime;
  if (uKind > 0.5) pos.xz += sin(uTime * (0.6 + r.yz) + r.zx * 6.28) * 0.35 * uSize * 60.0;
  // Wrap into a box ahead of the camera; particles stay put in the world and only wrap at its faces.
  vec3 lo = uCam + uF * uBox * 0.5 - uBox * 0.5;
  pos = lo + mod(pos - lo, uBox);
  vec3 e3 = min(pos - lo, lo + uBox - pos) / (uBox * 0.12);
  float edge = clamp(min(e3.x, min(e3.y, e3.z)), 0.0, 1.0);
  // Only between the ground and the cloud base.
  float alive = step(0.0, pos.y) * (1.0 - smoothstep(uTop - 60.0, uTop, pos.y));
  int v = gl_VertexID;
  // Two triangles: (0,1,2) (2,1,3) over corners t in {0,1}, s in {-1,1}.
  int c = v < 3 ? v : (v == 3 ? 2 : (v == 4 ? 1 : 3));
  float t = float(c & 1);
  float s = (c & 2) == 0 ? -1.0 : 1.0;
  vec4 ca = uVP * vec4(pos, 1.0);
  vA = 0.0;
  vQ = vec2(t, s);
  vSoft = 0.0;
  if (ca.w < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float dist = ca.w;
  if (uKind < 0.5) {
    // A streak: the drop's path over the exposure, from here back up its fall line.
    vec4 cb = uVP * vec4(pos - normalize(uFall) * uLen, 1.0);
    if (cb.w < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 sa = ca.xy / ca.w, sb = cb.xy / cb.w;
    vec2 d = (sb - sa) * uRes;
    float l = length(d);
    vec2 nrm = l > 1e-3 ? vec2(-d.y, d.x) / l : vec2(1.0, 0.0);
    float wpx = max(1.0, uSize / dist * uFocal);
    vec4 p = mix(ca, cb, t);
    p.xy += nrm * s * wpx / uRes * p.w;
    gl_Position = p;
    // Thin drops far away cover less of their pixel.
    vA = uAlpha * edge * alive * clamp(uSize / dist * uFocal, 0.18, 1.0);
  } else {
    // A flake: a soft disc; the nearest are big and out of focus.
    float rpx = max(1.2, uSize / dist * uFocal);
    vec2 corner = vec2(t * 2.0 - 1.0, s);
    vec4 p = ca;
    p.xy += corner * rpx / uRes * 2.0 * p.w;
    gl_Position = p;
    vQ = corner;
    vSoft = clamp(rpx / 14.0, 0.0, 0.75);
    vA = uAlpha * edge * alive * clamp(rpx / 1.6, 0.25, 1.0) * mix(1.0, 0.45, vSoft);
  }
}`;

const PART_FRAG = `#version 300 es
precision highp float;
in float vA;
in vec2 vQ;
in float vSoft;
out vec4 o;
uniform float uKind;
uniform vec3 uCol;
void main() {
  float a;
  if (uKind < 0.5) a = vA * (1.0 - abs(vQ.y)) * smoothstep(0.0, 0.35, vQ.x) * (0.35 + 0.65 * vQ.x);
  else a = vA * (1.0 - smoothstep(1.0 - vSoft - 0.25, 1.0, length(vQ)));
  if (a < 0.002) discard;
  o = vec4(uCol * a, a);
}`;

/** One slice of the 3D noise volume: Perlin-Worley in R, Worley fBm at three frequencies in G, B, A. */
const NOISE_FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform float uZ;
uniform float uN;
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float worley(vec3 p, float per) {
  vec3 id = floor(p), f = fract(p);
  float md = 1.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 n = vec3(x, y, z);
    vec3 r = n + hash33(mod(id + n, per)) - f;
    md = min(md, dot(r, r));
  }
  return 1.0 - sqrt(md);
}
float grad(vec3 p, float per) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float r = 0.0;
  float v[8];
  for (int k = 0; k < 8; k++) {
    vec3 o = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    vec3 g = normalize(hash33(mod(i + o, per)) * 2.0 - 1.0);
    v[k] = dot(g, f - o);
  }
  return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
}
float wfbm(vec3 p, float fr) { return worley(p * fr, fr) * 0.625 + worley(p * fr * 2.0, fr * 2.0) * 0.25 + worley(p * fr * 4.0, fr * 4.0) * 0.125; }
void main() {
  vec3 p = vec3(gl_FragCoord.xy / uN, uZ);
  float pf = 0.0, a = 1.0, fr = 4.0, norm = 0.0;
  for (int i = 0; i < 5; i++) { pf += a * grad(p * fr, fr); norm += a; a *= 0.5; fr *= 2.0; }
  pf = clamp(pf / norm * 0.9 + 0.5, 0.0, 1.0);
  pf = abs(pf * 2.0 - 1.0);
  pf = 1.0 - pf;
  float w = wfbm(p, 4.0);
  // Perlin-Worley: billowy Perlin, cut into cells by Worley.
  float pw = clamp(w + (pf - 0.5) * (1.0 - w) * 1.6, 0.0, 1.0);
  o = vec4(pw, w, wfbm(p, 8.0), wfbm(p, 16.0));
}`;

/* ------------------------------------------------------------------ */
/* Renderer                                                             */
/* ------------------------------------------------------------------ */

type Uniforms = Record<string, WebGLUniformLocation | null>;

interface Prog {
  p: WebGLProgram;
  u: Uniforms;
}

interface Ground {
  /** The painted stand-in (remote sites), until the satellite arrives. */
  tex?: WebGLTexture;
  kind: "paint" | "twin";
  /** Satellite tiers (a texture array, coarse to fine), each tier's extent (m) and whether it has loaded. */
  sat?: WebGLTexture;
  satE: number[];
  satH: number[];
  /** Observed weather and its extent (m). */
  obs?: WebGLTexture;
  obsE: number;
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const mix3 = (a: number[], b: number[], k: number) => a.map((x, i) => x + (b[i] - x) * k) as [number, number, number];

/** Map palettes, matching the twin's context map (Context.tsx). */
export interface SkyPalette {
  bg: string;
  patchA: string;
  patchB: string;
  patchC: string;
  road: string;
}

export class SkyRenderer {
  private gl: WebGL2RenderingContext;
  private cloud: Prog;
  private ground: Prog;
  private comp: Prog;
  private vig: Prog;
  private part: Prog;
  private radar: Prog;
  private blankArr: WebGLTexture;
  private blank2: WebGLTexture;
  private noise3: WebGLTexture;
  private noise2: WebGLTexture;
  private noiseSlice = 0;
  private noiseProg?: Prog;
  private noiseFb?: WebGLFramebuffer;
  private cloudFb: WebGLFramebuffer;
  private cloudTex: WebGLTexture;
  private cloudW = 0;
  private cloudH = 0;
  private vao: WebGLVertexArrayObject;
  private emptyVao: WebGLVertexArrayObject;
  private grounds = new Map<string, Ground>();
  private tiers: (WebGLTexture | undefined)[] = [];
  private tierB: [number, number, number, number][] = [
    [0, 0, 1, 0],
    [0, 0, 1, 0],
  ];
  private groundA?: string;
  private groundB?: string;
  private groundMix = 1;
  private palette: SkyPalette = { bg: "#eef1f4", patchA: "#e6e8d6", patchB: "#d8e4d6", patchC: "#e2e7ec", road: "#ffffff" };
  private raf = 0;
  private last = 0;
  private t0 = performance.now();
  /** Main canvas: fraction of device pixels. Clouds: fraction of CSS pixels. */
  private scale = 0.85;
  private cscale = 0.55;
  private frameMs = 16;
  private settleUntil = 0;
  private winMs = 0;
  private winN = 0;
  private goodWins = 0;
  private cssW = 0;
  private cssH = 0;
  cur: SkyParams = { ...DEFAULT_SKY };
  target: SkyParams = { ...DEFAULT_SKY };
  /** Seconds to reach ~63 % of a new target. */
  tau = 0.7;
  /**
   * The weather control's layer settings (God's Eye View's Weather group), each 0–1: how much of the satellite's
   * cloud is drawn, the rain and snow, and the haze. Eased on their own clock, apart from the camera's tweens.
   */
  controls = { clouds: 1, precip: 1, haze: 1 };
  private ctl = { clouds: 1, precip: 1, haze: 1 };
  /** Called every frame after the params update, so a tween can drive them. */
  onFrame?: (dt: number) => void;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: true, premultipliedAlpha: true });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.cloud = this.program(VERT, CLOUD_FRAG);
    this.ground = this.program(VERT, GROUND_FRAG);
    this.comp = this.program(VERT, COMP_FRAG);
    this.vig = this.program(VERT, VIG_FRAG);
    this.part = this.program(PART_VERT, PART_FRAG);
    this.radar = this.program(VERT, RADAR_FRAG);

    // Full-screen triangle.
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.emptyVao = gl.createVertexArray()!;
    gl.bindVertexArray(null);

    // 2D value noise for the weather maps and the far ground.
    const N = 256;
    const data = new Uint8Array(N * N);
    let s = 1234567;
    for (let i = 0; i < data.length; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      data[i] = s >>> 24;
    }
    this.noise2 = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.noise2);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    this.texParams(gl.TEXTURE_2D, gl.LINEAR, gl.REPEAT);

    // The 3D cloud noise, filled a few slices per frame on the GPU (see bakeNoise).
    this.noise3 = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.noise3);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, NOISE3, NOISE3, NOISE3);
    this.texParams(gl.TEXTURE_3D, gl.LINEAR, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);

    this.cloudTex = gl.createTexture()!;
    this.cloudFb = gl.createFramebuffer()!;
    const blank = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    this.tiers = [blank, blank];
    this.blank2 = blank;
    this.blankArr = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.blankArr);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
  }

  private program(vs: string, fs: string): Prog {
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${type === gl.VERTEX_SHADER ? "vertex" : "fragment"} shader: ${gl.getShaderInfoLog(s) || "no log"}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, "a");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    const u: Uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const name = info.name.replace(/\[0\]$/, "");
      u[name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }

  private texParams(target: number, filter: number, wrap: number) {
    const gl = this.gl;
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  }

  /** Bake 16 slices of the noise volume. Returns true once the whole volume is done. */
  private bakeNoise() {
    if (this.noiseSlice >= NOISE3) return true;
    const gl = this.gl;
    if (!this.noiseProg) {
      this.noiseProg = this.program(VERT, NOISE_FRAG);
      this.noiseFb = gl.createFramebuffer()!;
    }
    const { p, u } = this.noiseProg;
    gl.useProgram(p);
    gl.bindVertexArray(this.vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.noiseFb!);
    gl.viewport(0, 0, NOISE3, NOISE3);
    gl.disable(gl.BLEND);
    gl.uniform1f(u.uN, NOISE3);
    const end = Math.min(NOISE3, this.noiseSlice + 16);
    for (; this.noiseSlice < end; this.noiseSlice++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.noise3, 0, this.noiseSlice);
      gl.uniform1f(u.uZ, (this.noiseSlice + 0.5) / NOISE3);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (this.noiseSlice >= NOISE3) {
      gl.deleteProgram(p);
      gl.deleteFramebuffer(this.noiseFb!);
      this.noiseProg = undefined;
      return true;
    }
    return false;
  }

  private site(id: string): Ground {
    let g = this.grounds.get(id);
    if (!g) {
      g = { kind: "paint", satE: TIER_ZOOMS.map(() => 1), satH: TIER_ZOOMS.map(() => 0), obsE: 1 };
      this.grounds.set(id, g);
    }
    if (!this.groundA) this.groundA = this.groundB = id;
    return g;
  }

  /** Register a site so its ground can be shown before anything has loaded for it. */
  addSite(id: string) {
    this.site(id);
  }

  /** One satellite tier (index into TIER_ZOOMS) for a site, `extent` metres on a side. */
  setImageryTier(id: string, k: number, source: HTMLCanvasElement, extent: number) {
    const gl = this.gl;
    const g = this.site(id);
    if (!g.sat) {
      g.sat = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, g.sat);
      const levels = Math.floor(Math.log2(TIER_PX)) + 1;
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, TIER_PX, TIER_PX, TIER_ZOOMS.length);
      this.texParams(gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
      const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
      if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, g.sat);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, TIER_PX, TIER_PX, 1, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    g.satE[k] = extent;
    g.satH[k] = 1;
  }

  /** The observed cloud and radar field over a site. */
  setObserved(id: string, ob: Observed) {
    const gl = this.gl;
    const g = this.site(id);
    g.obs ??= gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, g.obs);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    // Premultiply by the data mask so edges and gaps blend to nothing.
    const px = new Uint8Array(ob.px.length);
    for (let i = 0; i < px.length; i += 4) {
      const a = ob.px[i + 3] / 255;
      px[i] = ob.px[i] * a;
      px[i + 1] = ob.px[i + 1] * a;
      px[i + 3] = ob.px[i + 3];
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ob.n, ob.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    this.texParams(gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE);
    g.obsE = ob.extent;
  }

  /** Whether a site's observed weather has arrived. */
  hasObserved(id: string) {
    return !!this.grounds.get(id)?.obs;
  }

  /** A painted ground (ground.ts) for a site with no 3D twin: the stand-in until its satellite tiers load. */
  addGround(id: string, source: HTMLCanvasElement) {
    const gl = this.gl;
    const old = this.site(id);
    // The twin's own pictures beat a painting of it.
    if (old.kind === "twin") return;
    const tex = old.tex ?? gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.texParams(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    old.tex = tex;
  }

  /** The twin's own pictures of itself become this site's ground. */
  setTwinGround(id: string, snap: TwinSnapshot) {
    const gl = this.gl;
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    snap.tiers.slice(0, 2).forEach((t, i) => {
      let tex = this.tiers[i];
      if (!tex || this.tierB[i][3] === 0) tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.n, t.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, t.px);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.texParams(gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      this.tiers[i] = tex;
      this.tierB[i] = [t.cx, t.cz, t.extent, 1];
    });
    const g = this.site(id);
    g.kind = "twin";
    g.tex = undefined;
  }

  setPalette(p: SkyPalette) {
    this.palette = p;
  }

  /** Cross-fade the ground to another site's. */
  showGround(id: string | undefined, immediate = false) {
    if (!id || !this.grounds.has(id)) return;
    if (immediate) {
      this.groundA = this.groundB = id;
      this.groundMix = 1;
      return;
    }
    if (id === this.groundB) return;
    this.groundA = this.groundMix > 0.5 ? this.groundB : this.groundA;
    this.groundB = id;
    this.groundMix = 0;
  }

  set(p: Partial<SkyParams>, opts: { immediate?: boolean } = {}) {
    Object.assign(this.target, p);
    if (opts.immediate) Object.assign(this.cur, p);
  }

  start() {
    if (this.raf) return;
    this.last = performance.now();
    this.settle(this.last);
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.frameMs = this.frameMs * 0.92 + (now - this.last) * 0.08;
      this.adapt(now, now - this.last);
      this.last = now;
      this.step(dt);
      this.onFrame?.(dt);
      this.draw(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Stops drawing. The context stays with the canvas (React may mount the view again on the same element). */
  dispose() {
    this.stop();
    this.onFrame = undefined;
  }

  private step(dt: number) {
    const k = 1 - Math.exp(-dt / this.tau);
    const c = this.cur as unknown as Record<string, number>;
    const t = this.target as unknown as Record<string, number>;
    for (const key in t) c[key] += (t[key] - c[key]) * k;
    const kc = 1 - Math.exp(-dt / 0.35);
    const ctl = this.ctl as Record<string, number>;
    const want = this.controls as Record<string, number>;
    for (const key in ctl) ctl[key] += (want[key] - ctl[key]) * kc;
    if (this.groundMix < 1) this.groundMix = Math.min(1, this.groundMix + dt / 0.9);
  }

  private settle(now: number) {
    this.settleUntil = now + 1000;
    this.winMs = 0;
    this.winN = 0;
    this.goodWins = 0;
  }

  /**
   * Judge the frame rate over half-second windows. A slow window (over 22 ms a frame) drops quality a step,
   * clouds first; two good windows in a row (under 18 ms, so 60 Hz at 16.7 ms counts) bring it back.
   * The first second after a start or resize is ignored: those frames are slow for reasons that pass.
   */
  /** Pin the render scales (diagnostics and screenshots); undefined goes back to adaptive. */
  lockQuality(main?: number, clouds?: number) {
    this.locked = main !== undefined;
    if (main !== undefined) this.scale = main;
    if (clouds !== undefined) this.cscale = clouds;
  }
  private locked = false;

  private adapt(now: number, ms: number) {
    if (this.locked || now < this.settleUntil) return;
    this.winMs += ms;
    this.winN++;
    if (this.winMs < 500) return;
    const avg = this.winMs / this.winN;
    this.winMs = 0;
    this.winN = 0;
    if (avg > 22) {
      if (this.cscale > 0.34) this.cscale = Math.max(0.34, this.cscale - 0.05);
      else this.scale = Math.max(0.5, this.scale - 0.05);
      this.goodWins = 0;
      this.settleUntil = now + 300;
    } else if (avg < 18 && (this.cscale < 0.55 || this.scale < 0.85)) {
      if (++this.goodWins >= 2) {
        if (this.scale < 0.85) this.scale = Math.min(0.85, this.scale + 0.05);
        else this.cscale = Math.min(0.55, this.cscale + 0.05);
        this.goodWins = 0;
        this.settleUntil = now + 300;
      }
    } else this.goodWins = 0;
  }

  private resize() {
    const gl = this.gl;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (cw !== this.cssW || ch !== this.cssH) {
      this.cssW = cw;
      this.cssH = ch;
      this.settle(performance.now());
    }
    const w = Math.max(1, Math.round(cw * dpr * this.scale));
    const h = Math.max(1, Math.round(ch * dpr * this.scale));
    if (Math.abs(this.canvas.width - w) > 8 || Math.abs(this.canvas.height - h) > 8) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const cwp = Math.max(1, Math.round(cw * this.cscale));
    const chp = Math.max(1, Math.round(ch * this.cscale));
    if (cwp !== this.cloudW || chp !== this.cloudH) {
      this.cloudW = cwp;
      this.cloudH = chp;
      gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cwp, chp, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      this.texParams(gl.TEXTURE_2D, gl.LINEAR, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.cloudFb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.cloudTex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /** Current render scales, for diagnostics. */
  get quality() {
    return { main: this.scale, clouds: this.cscale };
  }

  get fps() {
    return 1000 / this.frameMs;
  }

  /** The camera, from the params: position and basis, looking south and down. */
  private camera() {
    const c = this.cur;
    const pitch = (Math.min(89.95, Math.max(5, c.pitch)) * Math.PI) / 180;
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const f = [0, -sp, cp];
    const r = [-1, 0, 0];
    const u = [0, cp, sp];
    const back = c.h / Math.tan(pitch);
    const pos = [c.tx, c.h, c.tz - back];
    return { pos, f, r, u };
  }

  private layers() {
    const c = this.cur;
    // The observed cloud field, the reading's own deck where there is no observation, low scud.
    const obs = Math.max(0, Math.min(1, c.obs));
    // The weather control's cloud opacity thins every layer (and its shadow) rather than shrinking it.
    const k = this.ctl.clouds < 0.01 ? 0 : this.ctl.clouds;
    const L = [
      [c.base, c.base + c.thick * 1.25, obs, k],
      [c.base, c.base + c.thick, c.cover * (1 - obs), k],
      [Math.max(200, c.base * 0.45), Math.max(380, c.base * 0.45 + 260), c.scud * 0.42, 0.55 * k],
    ];
    const X = [
      [1700, 1.7, 0.55, c.dark],
      [c.cover > 0.7 ? 3600 : c.cover > 0.4 ? 2200 : 1300, 4.1, 1 - c.dark * 0.8, c.dark],
      [1500, 7.3, 0.2, Math.min(1, c.dark + 0.2)],
    ];
    return { L: L.flat(), X: X.flat() };
  }

  private setCommon(u: Uniforms, w: number, h: number, now: number) {
    const gl = this.gl;
    const cam = this.camera();
    const c = this.cur;
    const { L, X } = this.layers();
    gl.uniform2f(u.uRes, w, h);
    gl.uniform3fv(u.uCam, cam.pos);
    gl.uniform3fv(u.uF, cam.f);
    gl.uniform3fv(u.uR, cam.r);
    gl.uniform3fv(u.uU, cam.u);
    gl.uniform1f(u.uTan, TAN_HALF);
    gl.uniform1f(u.uTime, (now - this.t0) / 1000);
    gl.uniform4fv(u.uL, L);
    gl.uniform4fv(u.uLx, X);
    // Cloud drifts at a few times the wind so a breeze reads on screen.
    gl.uniform2f(u.uWind, c.windX * 3, c.windZ * 3);
    gl.uniform3fv(u.uSun, SUN);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, this.noise3);
    gl.uniform1i(u.uN3, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.noise2);
    gl.uniform1i(u.uN2, 1);
    const a = this.groundA ? this.grounds.get(this.groundA) : undefined;
    const b = this.groundB ? this.grounds.get(this.groundB) : undefined;
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, a?.obs ?? this.blank2);
    gl.uniform1i(u.uObsA, 6);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, b?.obs ?? this.blank2);
    gl.uniform1i(u.uObsB, 7);
    gl.uniform2f(u.uObsE, a?.obsE ?? 1, b?.obsE ?? 1);
    gl.uniform2f(u.uObsH, a?.obs ? 1 : 0, b?.obs ? 1 : 0);
    gl.uniform1f(u.uObsMix, this.groundMix);
    gl.uniform1f(u.uDetail, 1 - Math.max(0, Math.min(1, (c.h - 4500) / 3500)));
    return cam;
  }

  private draw(now: number) {
    const gl = this.gl;
    const ready = this.bakeNoise();
    this.resize();
    const c = this.cur;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const night = c.night;
    const pal = this.palette;
    const bg = hex(pal.bg);
    // Lighting, graded for the dark theme as dusk.
    const dark = c.dark;
    const sunCol = mix3([1.0, 0.96, 0.9].map((x) => x * 2.3), [0.34, 0.38, 0.46], night);
    const ambTop = mix3([0.66, 0.74, 0.88], [0.1, 0.125, 0.165], night);
    const ambBot = mix3([0.36, 0.4, 0.47], [0.05, 0.07, 0.11], night);
    const hazeCol = mix3(mix3([0.6, 0.69, 0.8], [0.78, 0.8, 0.83], dark), mix3(bg, [0.09, 0.12, 0.17], 0.6), night);

    // 1. Clouds into the low-res buffer.
    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.cloudFb);
    gl.viewport(0, 0, this.cloudW, this.cloudH);
    if (ready) {
      const { p, u } = this.cloud;
      gl.useProgram(p);
      this.setCommon(u, this.cloudW, this.cloudH, now);
      gl.uniform3fv(u.uSunCol, sunCol);
      gl.uniform3fv(u.uAmbTop, ambTop);
      gl.uniform3fv(u.uAmbBot, ambBot);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    // 2. Ground, shadows, haze.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    {
      const { p, u } = this.ground;
      gl.useProgram(p);
      this.setCommon(u, W, H, now);
      const a = this.groundA ? this.grounds.get(this.groundA) : undefined;
      const b = this.groundB ? this.grounds.get(this.groundB) : undefined;
      const bind = (unit: number, tex: WebGLTexture | undefined, name: string) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex ?? this.tiers[0] ?? null);
        gl.uniform1i(u[name], unit);
      };
      bind(2, this.tiers[0], "uTierN");
      bind(3, this.tiers[1], "uTierW");
      bind(4, a?.tex, "uPaintA");
      bind(5, b?.tex ?? a?.tex, "uPaintB");
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, a?.sat ?? this.blankArr);
      gl.uniform1i(u.uSatA, 8);
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, b?.sat ?? this.blankArr);
      gl.uniform1i(u.uSatB, 9);
      const none = TIER_ZOOMS.map(() => 0);
      gl.uniform1fv(u.uSatEA, a?.sat ? a.satE.map((e, i) => (a.satH[i] ? e : 0)) : none);
      gl.uniform1fv(u.uSatEB, b?.sat ? b.satE.map((e, i) => (b.satH[i] ? e : 0)) : none);
      gl.uniform2f(u.uPaint, a?.tex ? 1 : 0, b?.tex ? 1 : 0);
      gl.uniform1f(u.uTwin, Math.max(0, Math.min(1, c.twin)));
      gl.uniform4fv(u.uTierNB, this.tierB[0]);
      gl.uniform4fv(u.uTierWB, this.tierB[1]);
      gl.uniform2f(u.uKind, a?.kind === "twin" ? 1 : 0, b?.kind === "twin" ? 1 : 0);
      gl.uniform1f(u.uMix, this.groundMix);
      gl.uniform1f(u.uHasA, a ? 1 : 0);
      gl.uniform1f(u.uHasB, b ? 1 : 0);
      gl.uniform1f(u.uPaintM, PAINT_M);
      gl.uniform3fv(u.uBg, bg);
      gl.uniform3fv(u.uPatchA, hex(pal.patchA));
      gl.uniform3fv(u.uPatchB, hex(pal.patchB));
      gl.uniform3fv(u.uPatchC, hex(pal.patchC));
      gl.uniform3fv(u.uRoad, hex(pal.road));
      gl.uniform3fv(u.uHaze, hazeCol);
      gl.uniform3fv(u.uSkyTop, mix3([0.55, 0.68, 0.85], [0.05, 0.08, 0.14], night));
      gl.uniform3fv(u.uSkyHor, hazeCol);
      gl.uniform1f(u.uVisM, Math.max(1, c.vis) * 1000);
      gl.uniform1f(u.uHazeK, this.ctl.haze);
      gl.uniform1f(u.uGrade, Math.max(0, Math.min(1, c.grade)));
      gl.uniform1f(u.uDarkG, dark);
      gl.uniform1f(u.uNight, night);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // 3. Rain and snow, in 3D, under the cloud base.
    const cam = this.camera();
    const fade = Math.max(0, Math.min(1, c.grade));
    const pk = this.ctl.precip;
    if ((c.rain * pk > 0.01 || c.snow * pk > 0.01) && fade > 0.01) {
      const { p, u } = this.part;
      gl.useProgram(p);
      gl.bindVertexArray(this.emptyVao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const vp = viewProj(cam.pos, cam.f, cam.r, cam.u, W / H);
      gl.uniformMatrix4fv(u.uVP, false, vp);
      gl.uniform3fv(u.uCam, cam.pos);
      gl.uniform3fv(u.uF, cam.f);
      gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uTime, (now - this.t0) / 1000);
      gl.uniform1f(u.uFocal, H / 2 / TAN_HALF);
      gl.uniform1f(u.uTop, c.base);
      const wind = [c.windX * 0.9, c.windZ * 0.9];
      const rainCol = mix3([0.86, 0.89, 0.93], [0.45, 0.52, 0.62], night);
      const snowCol = mix3([1, 1, 1], [0.7, 0.76, 0.86], night);
      // Nested boxes: a few drops right by the camera, more in the middle distance, a veil of them to the ground.
      const rain: [number, number, number, number, number][] = [
        [45, 2600, 2.2, 0.55, 0.012],
        [220, 5200, 7, 0.42, 0.03],
        [900, 7000, 26, 0.32, 0.1],
      ];
      const snow: [number, number, number, number, number][] = [
        [30, 1600, 0, 0.95, 0.03],
        [140, 4200, 0, 0.85, 0.06],
        [700, 7000, 0, 0.7, 0.4],
      ];
      const draw = (kind: number, amt: number, set: typeof rain, fall: number[], col: number[]) => {
        if (amt <= 0.01) return;
        gl.uniform1f(u.uKind, kind);
        gl.uniform3fv(u.uFall, fall);
        gl.uniform3fv(u.uCol, col);
        set.forEach(([box, n, len, alpha, size], i) => {
          gl.uniform1f(u.uBox, box);
          gl.uniform1f(u.uLen, len);
          gl.uniform1f(u.uAlpha, alpha * Math.min(1, amt) * fade);
          gl.uniform1f(u.uSize, size);
          gl.uniform1f(u.uSeed, i * 9137.0 + kind * 311.0);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, Math.round(n * Math.min(1, 0.35 + amt * 0.65)));
        });
      };
      draw(0, c.rain * pk, rain, [wind[0], -9, wind[1]], rainCol);
      draw(1, c.snow * pk, snow, [wind[0] * 0.8, -1.1, wind[1] * 0.8], snowCol);
      gl.bindVertexArray(this.vao);
    }

    // 4. Clouds over everything, then the vignette.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    {
      const { p, u } = this.comp;
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.cloudTex);
      gl.uniform1i(u.uClouds, 0);
      gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uVig, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    // 5. The radar mosaic, from high up.
    if (c.radar > 0.01) {
      const { p, u } = this.radar;
      gl.useProgram(p);
      this.setCommon(u, W, H, now);
      gl.uniform1f(u.uRadar, Math.min(1, c.radar));
      gl.uniform1f(u.uNight, night);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    {
      const { p, u } = this.vig;
      gl.useProgram(p);
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
      gl.uniform2f(u.uRes, W, H);
      gl.uniform1f(u.uVig, 0.12 * fade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
  }
}

/** Perspective view-projection (column-major) for the sky camera. */
function viewProj(pos: number[], f: number[], r: number[], u: number[], aspect: number) {
  const n = 0.5;
  const fa = 640000;
  const t = 1 / TAN_HALF;
  // View: rows r, u, -f.
  const view = [
    r[0], u[0], -f[0], 0,
    r[1], u[1], -f[1], 0,
    r[2], u[2], -f[2], 0,
    -(r[0] * pos[0] + r[1] * pos[1] + r[2] * pos[2]), -(u[0] * pos[0] + u[1] * pos[1] + u[2] * pos[2]), f[0] * pos[0] + f[1] * pos[1] + f[2] * pos[2], 1,
  ];
  const proj = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, -(fa + n) / (fa - n), -1, 0, 0, (-2 * fa * n) / (fa - n), 0];
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 4; row++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += proj[k * 4 + row] * view[col * 4 + k];
      out[col * 4 + row] = s;
    }
  return out;
}
