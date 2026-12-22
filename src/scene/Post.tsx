import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import {
  BufferGeometry,
  DepthTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  RGBAFormat,
  Scene as ThreeScene,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { useXray } from "@/sim/xray";
import { C } from "@/lib/theme";
import { srgb } from "./Context";
import { GLOW_FROM, warmXray } from "./Focus";
import type { Rig } from "./lighting";
import { quality } from "./quality";
import { Arrival, mounted } from "./arrive";
import { updateVignette, VIGNETTE_GLSL, vignetteUniforms } from "./Vignette";

/**
 * Draws the frame: the scene once into an offscreen picture (4x multisampled,
 * with depth), then contact shade, glow and the soft edge of the view on the
 * way to the canvas. Nothing in the scene is drawn twice.
 *
 *   contact shade  half resolution, from depth alone            2 draws
 *   glow           quarter and eighth resolution, dark themes    5 draws
 *   composite      shade + glow + vignette (Vignette.tsx)        1 draw
 *
 * The offscreen picture holds finished, output-space colour, because Focus.tsx
 * grades and washes after tone mapping and blending should look as it does on
 * the canvas. three only does that for its own XR targets, so this one is
 * marked as such: its colour space is then what materials convert to, and tone
 * mapping stays on (WebGLPrograms.getParameters, WebGLRenderer.setProgram).
 * `internalFormat` keeps the storage plain RGBA8, so nothing decodes it on the way out.
 */

const VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NOISE = /* glsl */ `
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/** Depth travels with the shade in two 8-bit channels, over the span the campus can occupy. */
const PACK = /* glsl */ `
vec2 pack16(float d) { d = clamp(d, 0.0, 0.9999) * 255.0; return vec2(floor(d) / 255.0, fract(d)); }
float unpack16(vec2 v) { return v.x + v.y / 255.0; }
`;

/**
 * Contact shade. The camera is orthographic, so positions come straight from
 * depth. A sample only counts by how far it rises above the plane of the
 * surface, so open floor stays exactly as lit, and the empty page (depth 1)
 * is far behind everything, so silhouettes get no dark or light rim.
 */
const AO = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uTexel;     // one full-resolution pixel, uv
uniform float uStep;     // full-resolution pixels per pixel of this pass
uniform vec2 uView;      // metres across the picture
uniform float uSpan;     // metres of depth in the buffer
uniform float uRadius;   // metres
${NOISE}${PACK}
vec3 at(vec2 uv) { return vec3((uv - 0.5) * uView, -texture(tDepth, uv).r * uSpan); }
void main() {
  vec2 uv = gl_FragCoord.xy * uStep * uTexel;
  uv = (floor(uv / uTexel) + 0.5) * uTexel;
  vec3 p = at(uv);
  float d = -p.z / uSpan;
  if (d > 0.9999) { gl_FragColor = vec4(1.0, pack16(1.0), 1.0); return; }
  // The surface's facing, from whichever neighbour on each side is on the same surface.
  vec3 l = p - at(uv - vec2(uTexel.x, 0.0)), r = at(uv + vec2(uTexel.x, 0.0)) - p;
  vec3 b = p - at(uv - vec2(0.0, uTexel.y)), t = at(uv + vec2(0.0, uTexel.y)) - p;
  vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
  float turn = ign(floor(mod(gl_FragCoord.xy, 4.0))) * 6.2831853;
  float r2 = uRadius * uRadius;
  float sum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float k = (float(i) + 0.5) / float(SAMPLES);
    float a = turn + float(i) * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * uRadius * k / uView;
    vec2 q = uv + o;
    if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
    vec3 v = at((floor(q / uTexel) + 0.5) * uTexel) - p;
    float vv = dot(v, v);
    float f = max(0.0, 1.0 - vv / r2);
    sum += max(0.0, dot(v, n) - 0.03 * uRadius - 0.004) / sqrt(vv + 1e-6) * f;
  }
  gl_FragColor = vec4(clamp(1.0 - 2.4 * sum / float(SAMPLES), 0.0, 1.0), pack16(d * uSpan / 1000.0), 1.0);
}
`;

/** Averages the 4x4 noise pattern away, only among pixels at the same depth. */
const AO_BLUR = /* glsl */ `
uniform sampler2D tMap;
uniform float uNear;     // metres of depth that still count as the same surface
${PACK}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 top = textureSize(tMap, 0) - 1;
  vec4 c = texelFetch(tMap, at, 0);
  float d = unpack16(c.yz);
  float sum = c.x, w = 1.0;
  for (int j = -2; j < 2; j++)
    for (int i = -2; i < 2; i++) {
      vec4 s = texelFetch(tMap, clamp(at + ivec2(i, j), ivec2(0), top), 0);
      float k = max(0.0, 1.0 - abs(unpack16(s.yz) - d) * 1000.0 / uNear);
      sum += s.x * k;
      w += k;
    }
  gl_FragColor = vec4(sum / w, c.yz, 1.0);
}
`;

/** What glows: in dark themes nothing but an emitter is ever brighter than GLOW_FROM (see Focus.tsx). */
const BRIGHT = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
vec3 take(vec2 uv) {
  vec4 c = texture(tMap, uv);
  float m = max(c.r, max(c.g, c.b));
  return c.rgb * smoothstep(${(GLOW_FROM + 0.02).toFixed(2)}, 0.98, m);
}
void main() {
  vec2 uv = gl_FragCoord.xy * 4.0 * uTexel;
  gl_FragColor = vec4((take(uv + uTexel * vec2(-1.0, -1.0)) + take(uv + uTexel * vec2(1.0, -1.0)) + take(uv + uTexel * vec2(-1.0, 1.0)) + take(uv + uTexel)) * 0.25, 1.0);
}
`;

const BLUR = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uDir;       // step, uv
uniform vec2 uInv;       // one pixel of this pass, uv
void main() {
  vec2 uv = gl_FragCoord.xy * uInv;
  vec3 c = texture(tMap, uv).rgb * 0.227027;
  c += (texture(tMap, uv + uDir * 1.384615).rgb + texture(tMap, uv - uDir * 1.384615).rgb) * 0.316216;
  c += (texture(tMap, uv + uDir * 3.230769).rgb + texture(tMap, uv - uDir * 3.230769).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tDepth;
uniform sampler2D tShade;
uniform sampler2D tGlowA;
uniform sampler2D tGlowB;
uniform vec2 uOut;       // canvas, device px
uniform float uSpan;
uniform float uAo;
uniform vec3 uAoTint;
uniform float uGlow;
uniform float uNear;
uniform vec3 uPage;      // the page behind the canvas
${NOISE}${PACK}${VIGNETTE_GLSL}
/** The shade is smaller than the picture: take it from the neighbours at this pixel's own depth, so it stops at edges. */
float shadeAt(vec2 uv) {
  vec2 sz = vec2(textureSize(tShade, 0));
  float d = texture(tDepth, uv).r;
  if (d > 0.9999) return 1.0;
  d *= uSpan / 1000.0;
  vec2 p = uv * sz - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  ivec2 top = ivec2(sz) - 1;
  float sum = 0.0, w = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    vec4 s = texelFetch(tShade, clamp(i + o, ivec2(0), top), 0);
    float bw = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 0.02;
    bw *= 0.002 + max(0.0, 1.0 - abs(unpack16(s.yz) - d) * 1000.0 / uNear);
    sum += s.x * bw;
    w += bw;
  }
  return sum / w;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec4 col = texture(tMap, uv);
  vec3 v = lunaVignette(gl_FragCoord.xy);
  float r = v.x * v.z * uDpr;                    // blur radius, device px
  // The blur starts from nothing: it fades in over the first device pixel of radius instead of switching
  // on at a threshold, which used to draw a faint ring where the switch happened (per user, 2026-12-10).
  if (r > 0.01) {
    // A mip level matched to the radius does most of the smoothing; a 6-tap ring over it hides the mip blockiness.
    float lod = log2(max(r * 0.6, 1.0));
    vec2 o = r * 0.75 / uOut;
    vec4 acc = textureLod(tMap, uv, lod) * 2.0;
    acc += textureLod(tMap, uv + o * vec2(1.0, 0.0), lod);
    acc += textureLod(tMap, uv + o * vec2(0.5, 0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(-0.5, 0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(-1.0, 0.0), lod);
    acc += textureLod(tMap, uv + o * vec2(-0.5, -0.866), lod);
    acc += textureLod(tMap, uv + o * vec2(0.5, -0.866), lod);
    col = mix(col, acc / 8.0, smoothstep(0.0, 1.0, r));
  }
  if (uAo > 0.0) {
    // Light sources are not shaded, and the shade leans toward the look's own dark tone rather than plain black.
    float lit = uGlow > 0.0 ? smoothstep(${(GLOW_FROM - 0.02).toFixed(2)}, 0.95, max(col.r, max(col.g, col.b))) : 0.0;
    float k = (1.0 - shadeAt(uv)) * uAo * (1.0 - lit) * (1.0 - v.x * 0.5);
    col.rgb *= mix(vec3(1.0), uAoTint, k);
  }
  if (uGlow > 0.0) {
    vec3 g = texture(tGlowA, uv).rgb * 0.55 + texture(tGlowB, uv).rgb * 0.75;
    col.rgb += g * uGlow * (1.0 - col.rgb);
  }
  col *= 1.0 - v.y;                              // premultiplied: fades to transparent
  // The browser lays this over the page and rounds each part to 8 bits on its own, which showed as rings in the
  // corners. So the page's share is worked out as the browser will, and the sum of the two is what gets the noise.
  // The alpha gets some too (the colour makes up for it), so a browser that rounds the other way leaves grain, not rings.
  float n = ign(gl_FragCoord.xy) - 0.5;
  float n2 = ign(gl_FragCoord.yx + 47.0) - 0.5;
  float a = col.a > 0.998 ? 1.0 : clamp(floor(col.a * 255.0 + 0.5 + n2 * 12.0 * min(1.0, (1.0 - col.a) * 40.0)) / 255.0, 0.0, 1.0);
  vec3 under = uPage * (1.0 - a);
  vec3 seen = floor((col.rgb + uPage * (1.0 - col.a)) * 255.0 + 0.5 + n) / 255.0;
  gl_FragColor = vec4(clamp(seen - floor(under * 255.0 + 0.5) / 255.0, 0.0, 1.0), a);
}
`;

/** Contact shade reaches this far, in metres, at a zoom of 1 CSS px per metre; it shrinks as you go in, so it stays a contact shade. */
const REACH = 7;

type Uniforms = ShaderMaterial["uniforms"];

function pass(fragmentShader: string, uniforms: Uniforms, defines: Record<string, number> = {}) {
  return new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false });
}

const small = (filter: typeof LinearFilter | typeof NearestFilter) =>
  new WebGLRenderTarget(1, 1, { minFilter: filter, magFilter: filter, format: RGBAFormat, type: UnsignedByteType, depthBuffer: false });

class Pipeline {
  readonly scene = new ThreeScene();
  readonly camera = new OrthographicCamera();
  readonly quad: Mesh;
  readonly picture: WebGLRenderTarget;
  readonly shadeA = small(NearestFilter);
  readonly shadeB = small(NearestFilter);
  readonly glow = [small(LinearFilter), small(LinearFilter), small(LinearFilter), small(LinearFilter)];
  readonly ao: ShaderMaterial;
  readonly aoBlur = pass(AO_BLUR, { tMap: { value: null }, uNear: { value: 1 } });
  readonly bright = pass(BRIGHT, { tMap: { value: null }, uTexel: { value: new Vector2() } });
  readonly blur = pass(BLUR, { tMap: { value: null }, uDir: { value: new Vector2() }, uInv: { value: new Vector2() } });
  readonly composite: ShaderMaterial;
  /** How far in the effects are (they fade, never switch). */
  aoIn = 0;
  glowIn = 0;
  fresh = true;
  /** Holds each part of the scene back until its shader is built. */
  readonly arrival = new Arrival();
  asked = false;
  prepared = false;
  /** null until the first frame has shown whether this machine can make the target. */
  ok: boolean | null = null;

  constructor() {
    const depth = new DepthTexture(1, 1, UnsignedIntType);
    depth.minFilter = depth.magFilter = NearestFilter;
    this.picture = new WebGLRenderTarget(1, 1, { samples: 4, depthTexture: depth, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, colorSpace: SRGBColorSpace, internalFormat: "RGBA8" });
    (this.picture as WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.ao = pass(
      AO,
      { tDepth: { value: depth }, uTexel: { value: new Vector2() }, uStep: { value: 2 }, uView: { value: new Vector2() }, uSpan: { value: 1 }, uRadius: { value: 1 } },
      { SAMPLES: 12 },
    );
    this.composite = pass(COMPOSITE, {
      ...vignetteUniforms(),
      tMap: { value: this.picture.texture },
      tDepth: { value: depth },
      tShade: { value: this.shadeB.texture },
      tGlowA: { value: this.glow[0].texture },
      tGlowB: { value: this.glow[2].texture },
      uOut: { value: new Vector2() },
      uSpan: { value: 1 },
      uAo: { value: 0 },
      uAoTint: { value: new Vector3() },
      uGlow: { value: 0 },
      uPage: { value: new Vector3() },
      uNear: { value: 1 },
    });
    // One triangle over the whole view.
    const tri = new BufferGeometry();
    tri.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new Mesh(tri, this.composite);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  draw(gl: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material;
    gl.setRenderTarget(to);
    gl.render(this.scene, this.camera);
  }

  /** Has the driver start on the screen effects while the scene is still being put together. */
  prepare(gl: WebGLRenderer, taps: number) {
    if (taps) this.ao.defines.SAMPLES = taps;
    const jobs: [ShaderMaterial, WebGLRenderTarget | null][] = [[this.composite, null], [this.ao, this.shadeA], [this.aoBlur, this.shadeB], [this.bright, this.glow[0]], [this.blur, this.glow[1]]];
    for (const [material, to] of jobs) {
      this.quad.material = material;
      gl.setRenderTarget(to);
      gl.compile(this.scene, this.camera);
    }
  }

  blurInto(gl: WebGLRenderer, from: Texture, via: WebGLRenderTarget, to: WebGLRenderTarget) {
    const u = this.blur.uniforms;
    u.uInv.value.set(1 / to.width, 1 / to.height);
    u.tMap.value = from;
    u.uDir.value.set(1 / to.width, 0);
    this.draw(gl, this.blur, via);
    u.tMap.value = via.texture;
    u.uDir.value.set(0, 1 / to.height);
    this.draw(gl, this.blur, to);
  }

  resize(w: number, h: number, aoStep: number) {
    const set = (t: WebGLRenderTarget, k: number) => {
      const x = Math.max(1, Math.ceil(w / k)), y = Math.max(1, Math.ceil(h / k));
      if (t.width !== x || t.height !== y) t.setSize(x, y);
    };
    set(this.picture, 1);
    set(this.shadeA, aoStep);
    set(this.shadeB, aoStep);
    set(this.glow[0], 4);
    set(this.glow[1], 4);
    set(this.glow[2], 8);
    set(this.glow[3], 8);
  }

  /**
   * Builds the blur's mip chain only while something is blurred. A texture that asks for mips it was never given
   * reads as black, so the filter has to change with it; three only sends that with an upload, hence by hand.
   */
  mips(gl: WebGLRenderer, on: boolean) {
    const t = this.picture.texture;
    if (t.generateMipmaps === on) return;
    t.generateMipmaps = on;
    t.minFilter = on ? LinearMipmapLinearFilter : LinearFilter;
    const handle = (gl.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!handle) return;
    const ctx = gl.getContext();
    gl.state.bindTexture(ctx.TEXTURE_2D, handle);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, on ? ctx.LINEAR_MIPMAP_LINEAR : ctx.LINEAR);
    gl.state.unbindTexture();
  }

  dispose() {
    this.picture.depthTexture?.dispose();
    for (const t of [this.picture, this.shadeA, this.shadeB, ...this.glow]) t.dispose();
    for (const m of [this.ao, this.aoBlur, this.bright, this.blur, this.composite]) m.dispose();
    this.quad.geometry.dispose();
  }
}

const canvas = new Vector2();
/** Whole pictures drawn since the page opened; the loader waits for the first few. */
export const drawn = { frames: 0 };
const toward = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

/** Takes over the frame (useFrame priority 1). */
export function Post({ rig, vignette }: { rig: Rig; vignette: boolean }) {
  const gl = useThree((s) => s.gl);
  const pipe = useMemo(() => new Pipeline(), []);

  useEffect(() => () => pipe.dispose(), [pipe]);
  // The counters add up every pass of a frame; the probe reads them as the next one starts.
  useEffect(() => {
    gl.info.autoReset = false;
    return () => void (gl.info.autoReset = true);
  }, [gl]);

  useFrame(({ scene, camera, size }, dt) => {
    gl.info.autoReset = false;
    gl.info.reset();
    if (pipe.arrival.done) quality.tick(performance.now());
    if (pipe.ok === false) {
      gl.setRenderTarget(null);
      gl.render(scene, camera);
      drawn.frames++;
      return;
    }

    const cam = camera as OrthographicCamera;
    const { scale, ao: taps, bloom } = quality.now;
    gl.getDrawingBufferSize(canvas);
    const w = Math.max(1, Math.round(canvas.x * scale)), h = Math.max(1, Math.round(canvas.y * scale));
    const dpr = canvas.x / size.width;
    // Half resolution on sharp screens and big ones; a small coarse screen has no pixels to spare.
    const aoStep = dpr >= 1.5 || w * h > 2.6e6 ? 2 : 1;
    pipe.resize(w, h, aoStep);

    // Ghost draws the surroundings as scan lines, which would read as a surface full of slits.
    const wantAo = pipe.arrival.done && rig.ao > 0 && taps > 0 && useXray.getState().mode !== "ghost" ? 1 : 0;
    const wantGlow = pipe.arrival.done && rig.bloom > 0 && bloom ? 1 : 0;
    const step = pipe.fresh ? 1 : Math.min(dt, 0.1) / 0.5;
    // Straight in with the first whole picture where that came at once, faded in where it took a while.
    if (pipe.arrival.done) pipe.fresh = false;
    pipe.aoIn = toward(pipe.aoIn, wantAo, step);
    pipe.glowIn = toward(pipe.glowIn, wantGlow, step);

    const cu = pipe.composite.uniforms;
    const soft = updateVignette(cu, camera, size.width, size.height, dpr, vignette);

    pipe.mips(gl, soft);
    pipe.picture.resolveDepthBuffer = pipe.aoIn > 0;
    gl.setRenderTarget(pipe.picture);
    if (pipe.ok === null) {
      const ctx = gl.getContext();
      pipe.ok = ctx.checkFramebufferStatus(ctx.FRAMEBUFFER) === ctx.FRAMEBUFFER_COMPLETE;
      if (!pipe.ok) {
        // No offscreen picture on this machine: draw straight to the canvas, without effects.
        gl.setRenderTarget(null);
        gl.render(scene, camera);
        drawn.frames++;
        return;
      }
    }
    if (!pipe.arrival.done) {
      if (!pipe.prepared) {
        pipe.prepared = true;
        pipe.prepare(gl, taps);
        gl.setRenderTarget(pipe.picture);
      }
      if (!mounted.now) {
        gl.setRenderTarget(null);
        return;
      }
      if (!pipe.asked) {
        pipe.asked = true;
        pipe.arrival.begin(gl, scene, camera);
      }
      if (!pipe.arrival.step(gl, scene, camera, pipe.picture)) {
        gl.setRenderTarget(null);
        return;
      }
      gl.setRenderTarget(pipe.picture);
    }
    gl.render(scene, camera);
    // Once loading has settled, a shader now and then: the first use of ghost, isolate or hide then has them ready.
    if (pipe.arrival.done && ++drawn.frames > 600 && drawn.frames % 40 === 0) warmXray(gl, scene, camera);

    const auto = gl.autoClear;
    gl.autoClear = false;

    const span = cam.far - cam.near;
    cu.uSpan.value = span;
    if (pipe.aoIn > 0) {
      const u = pipe.ao.uniforms;
      const radius = REACH / cam.zoom ** 0.6;
      const near = radius * 0.6 + 2 / cam.zoom;
      if (taps && pipe.ao.defines.SAMPLES !== taps) {
        pipe.ao.defines.SAMPLES = taps;
        pipe.ao.needsUpdate = true;
      }
      u.uTexel.value.set(1 / w, 1 / h);
      u.uStep.value = aoStep;
      u.uView.value.set((cam.right - cam.left) / cam.zoom, (cam.top - cam.bottom) / cam.zoom);
      u.uSpan.value = span;
      u.uRadius.value = radius;
      pipe.draw(gl, pipe.ao, pipe.shadeA);
      pipe.aoBlur.uniforms.tMap.value = pipe.shadeA.texture;
      pipe.aoBlur.uniforms.uNear.value = cu.uNear.value = near;
      pipe.draw(gl, pipe.aoBlur, pipe.shadeB);
    }
    if (pipe.glowIn > 0) {
      const [a, b, c, d] = pipe.glow;
      pipe.bright.uniforms.tMap.value = pipe.picture.texture;
      pipe.bright.uniforms.uTexel.value.set(1 / w, 1 / h);
      pipe.draw(gl, pipe.bright, a);
      pipe.blurInto(gl, a.texture, b, a);
      pipe.blurInto(gl, a.texture, d, c);
    }

    cu.uAo.value = rig.ao * pipe.aoIn;
    cu.uAoTint.value.set(...rig.aoTint);
    cu.uGlow.value = rig.bloom * pipe.glowIn;
    cu.uPage.value.copy(srgb(C.bg));
    cu.uOut.value.copy(canvas);
    pipe.draw(gl, pipe.composite, null);
    gl.autoClear = auto;
  }, 1);

  return null;
}
