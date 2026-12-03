/**
 * The weather twin behind the sites view: one full-screen WebGL2 pass that
 * looks straight down from altitude through up to three cloud layers onto the
 * site's ground. Everything is driven by a handful of numbers that map 1:1 to
 * a weather reading (cloud cover, precipitation, wind, visibility), so a real
 * Weather API response drives it exactly like the simulated one.
 *
 * Cost: one textured noise fetch per octave (no procedural hash noise), three
 * layers at four or five octaves, rendered below device resolution (clouds are
 * soft) with an adaptive scale that backs off if frames run long. When the
 * view isn't visible the loop stops entirely.
 */

export interface SkyParams {
  /** Camera height in km above the ground. */
  h: number;
  /** 0–1 cloud cover of the site's own layers. */
  cover: number;
  /** 0–1: how grey and heavy the cloud is (overcast). */
  dark: number;
  rain: number;
  snow: number;
  /** 0–1 extra haze (low visibility). */
  haze: number;
  /** 0–1: the generic sea of cloud you see from high above before choosing a site. */
  deck: number;
  /** Wind, km/h toward x/y in screen space. */
  windX: number;
  windY: number;
  /** Camera offset across the ground, km in screen space. */
  camX: number;
  camY: number;
  /** 0–1 whiteout (passing through cloud). */
  white: number;
  /** 0 light, 1 dark theme grade. */
  night: number;
}

export const DEFAULT_SKY: SkyParams = { h: 1.35, cover: 0.55, dark: 0.1, rain: 0, snow: 0, haze: 0.15, deck: 1, windX: 6, windY: 2, camX: 0, camY: 0, white: 0, night: 0 };

const VERT = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform float uTime;
uniform sampler2D uNoise;
uniform sampler2D uGroundA;
uniform sampler2D uGroundB;
uniform float uGroundMix;
uniform float uHasGround;
uniform float uH, uCover, uDark, uRain, uSnow, uHaze, uDeck, uWhite, uNight;
uniform vec2 uWind, uCam;

const float K = 0.9;        // field of view: ground width seen per km of height
const float G = 1.6;        // km the ground texture spans
const vec2 SUN = vec2(-0.55, 0.42);

float n(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (i + f + 0.5) / 256.0).r;
}
const mat2 M = mat2(1.6, 1.2, -1.2, 1.6);
float fbm5(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * n(p); p = M * p; a *= 0.56; } return s / 1.0758; }
float fbm3(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * n(p); p = M * p; a *= 0.5; } return s / 0.875; }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

// Cloud density of a layer at a world point (km), cheap version for shadows. size = km per noise cell.
float densityLo(vec2 w, float size, float cover, vec2 drift, float seed) {
  vec2 q = (w + drift) / size + seed;
  float d = fbm3(q);
  float t = mix(0.72, 0.30, cover);
  return smoothstep(t - 0.05, t + 0.16, d);
}

vec3 groundAt(vec2 w) {
  vec2 uv = vec2(0.5 + w.x / G, 0.5 - w.y / G);
  vec3 a = texture(uGroundA, uv).rgb;
  vec3 b = texture(uGroundB, uv).rgb;
  vec3 g = mix(a, b, uGroundMix);
  // Beyond the painted square the texture mirrors; soften it so the repeat never reads.
  float edge = smoothstep(0.5, 0.9, max(abs(uv.x - 0.5), abs(uv.y - 0.5)));
  vec3 far = mix(g, vec3(dot(g, vec3(0.33))) * vec3(0.98, 1.0, 0.97), 0.35);
  g = mix(g, far, edge);
  return mix(vec3(0.62, 0.67, 0.70), g, uHasGround);
}

// One cloud layer composited over col. Returns the new colour; adds to whiteout via inout.
vec3 layer(vec3 col, vec2 p, float h, float size, float cover, float amt, float seed, inout float white, inout float shadowAcc, float t) {
  float rel = uH - h;
  if (rel <= 0.0 || amt <= 0.001) return col;
  vec2 drift = uWind * t * (0.6 + h);
  vec2 w = uCam + p * rel * K;
  vec2 q = (w + drift) / size + seed;
  float hgt = fbm5(q);
  float tcov = mix(0.72, 0.30, cover);
  float d = smoothstep(tcov - 0.03, tcov + 0.10, hgt);
  if (d < 0.003) return col;
  // Treat the noise as the cloud's height and light its relief from the sun: billows, not flat blobs.
  float e = 0.16;
  float hx = fbm5(q + vec2(e, 0.0));
  float hy = fbm5(q + vec2(0.0, e));
  vec3 nrm = normalize(vec3((hgt - hx) * 9.0, (hgt - hy) * 9.0, 1.0) * vec3(1.0, 1.0, 0.35 + 0.65 * (1.0 - d)));
  float lam = clamp(dot(nrm, normalize(vec3(SUN, 0.55))), 0.0, 1.0);
  // Edges are thin and catch light; cores sit in their own shade.
  float lit = mix(clamp(0.22 + 0.88 * lam, 0.0, 1.0), 0.5, 0.45 * uDark);
  vec3 sunCol = mix(vec3(1.0, 0.985, 0.955), vec3(0.82, 0.84, 0.87), uDark);
  vec3 shadeCol = mix(vec3(0.58, 0.62, 0.71), vec3(0.44, 0.48, 0.54), uDark);
  vec3 c = mix(shadeCol, sunCol, lit);
  // Thick cores go grey under overcast.
  c *= 1.0 - 0.22 * uDark * smoothstep(0.6, 1.0, d);
  // Near the camera the layer thins out and turns to fog: you're flying through it.
  float near = smoothstep(0.0, 0.14, rel);
  white += d * amt * (1.0 - near) * 0.95;
  float a = d * amt * near;
  return mix(col, c, a);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime;

  // Ground, with cloud shadows from the site's low layer.
  vec2 wg = uCam + p * uH * K;
  vec3 col = groundAt(wg);
  float sh = 0.0;
  if (uCover > 0.02) {
    vec2 drift = uWind * t * 0.85;
    sh = densityLo(wg + SUN * 0.18, 0.32, uCover, drift, 3.1) * step(0.25, uH);
  }
  col *= 1.0 - 0.38 * sh;
  // Overcast flattens the ground light; snow brightens what's left.
  col = mix(col, col * vec3(0.78, 0.81, 0.86), uDark * 0.7);
  // Air between you and the ground: more of it from higher up, plus low visibility.
  vec3 hazeCol = mix(vec3(0.80, 0.85, 0.90), vec3(0.72, 0.75, 0.79), uDark);
  col = mix(col, hazeCol, clamp(0.08 + uH * 0.22 + uHaze * 0.45, 0.0, 0.85));

  float white = 0.0, acc = 0.0;
  // Low scud, the site's main layer, and the high deck seen before choosing a site.
  col = layer(col, p, 0.24, 0.11, uCover * 0.75, smoothstep(0.35, 0.8, uCover), 7.3, white, acc, t);
  col = layer(col, p, 0.46, 0.2, uCover, 1.0, 1.7, white, acc, t);
  col = layer(col, p, 0.92, 0.1, 0.62 + 0.28 * uDeck, uDeck, 4.9, white, acc, t);

  // Rain from above: streaks rushing away toward the ground, so they converge on the nadir.
  if (uRain > 0.01) {
    float r = length(p) + 1e-3;
    float ang = atan(p.y, p.x) / 6.2831853;
    vec2 lp = vec2(ang * 260.0, log(r) * 16.0);
    float col0 = floor(lp.x);
    lp.y += t * (5.0 + 3.0 * hash(vec2(col0, 1.0))) + hash(vec2(col0, 7.0)) * 20.0;
    vec2 cell = floor(lp), f = fract(lp);
    float on = step(1.0 - 0.1 * uRain, hash(cell));
    float streak = on * (1.0 - smoothstep(0.0, 0.18, abs(f.x - 0.5))) * smoothstep(0.0, 0.5, f.y) * (1.0 - smoothstep(0.55, 1.0, f.y));
    col = mix(col, vec3(0.88, 0.91, 0.95), streak * 0.26 * smoothstep(0.12, 0.6, r));
  }
  // Snow: soft flakes drifting with the wind at three depths.
  if (uSnow > 0.01) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float sc = 26.0 + fi * 18.0;
      vec2 q = p * sc + uWind * t * (0.05 + 0.03 * fi) + vec2(t * 0.15 * (1.0 + fi), t * 0.9 * (1.0 + 0.4 * fi));
      vec2 cell = floor(q), f = fract(q) - 0.5;
      float hsh = hash(cell + fi * 13.0);
      vec2 off = vec2(hash(cell + 3.1), hash(cell + 5.7)) - 0.5;
      float rad = 0.10 + 0.08 * hash(cell + 9.2);
      float flake = step(1.0 - 0.55 * uSnow, hsh) * (1.0 - smoothstep(rad * 0.4, rad, length(f - off * 0.6)));
      col = mix(col, vec3(0.97, 0.98, 1.0), flake * (0.75 - 0.15 * fi));
    }
  }

  vec3 fogCol = mix(vec3(0.93, 0.94, 0.95), vec3(0.74, 0.77, 0.81), uDark);
  col = mix(col, fogCol, clamp(white + uWhite, 0.0, 1.0));

  // Control-room grade for the dark theme: same weather, at dusk exposure.
  vec3 night = col * vec3(0.30, 0.34, 0.42) + vec3(0.012, 0.018, 0.03);
  col = mix(col, night, uNight);
  // A quiet vignette keeps the cards the brightest thing.
  float v = smoothstep(1.25, 0.35, length(p * vec2(0.85, 1.0)));
  col *= mix(0.86, 1.0, v);
  o = vec4(col, 1.0);
}`;

type Uniforms = Record<string, WebGLUniformLocation | null>;

export class SkyRenderer {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: Uniforms = {};
  private grounds = new Map<string, WebGLTexture>();
  private groundA?: string;
  private groundB?: string;
  private groundMix = 1;
  private raf = 0;
  private last = 0;
  private t0 = performance.now();
  private scale = 0.75;
  private frameMs = 16;
  /** Adaptive quality: frame times are judged over short windows, and not at all just after a start or resize. */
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
  /** Called every frame after the params update, so a tween can drive them. */
  onFrame?: (dt: number) => void;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${type === gl.VERTEX_SHADER ? "vertex" : "fragment"} shader: ${gl.getShaderInfoLog(s) || "no log"}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    this.prog = p;
    gl.useProgram(p);
    for (const name of ["uRes", "uTime", "uNoise", "uGroundA", "uGroundB", "uGroundMix", "uHasGround", "uH", "uCover", "uDark", "uRain", "uSnow", "uHaze", "uDeck", "uWhite", "uNight", "uWind", "uCam"]) this.u[name] = gl.getUniformLocation(p, name);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(p, "a");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    // Tileable value noise: random bytes, smoothed in the shader.
    const N = 256;
    const data = new Uint8Array(N * N);
    let s = 1234567;
    for (let i = 0; i < data.length; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      data[i] = s >>> 24;
    }
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, N, N, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.uniform1i(this.u.uNoise, 0);
    gl.uniform1i(this.u.uGroundA, 1);
    gl.uniform1i(this.u.uGroundB, 2);
  }

  addGround(id: string, source: HTMLCanvasElement) {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.grounds.set(id, tex);
    if (!this.groundA) this.groundA = this.groundB = id;
  }

  /** Cross-fade the ground to another site's. */
  showGround(id: string | undefined) {
    if (!id || !this.grounds.has(id) || id === this.groundB) return;
    // Whatever is on screen now becomes A; the new ground fades in as B.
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
    if (this.groundMix < 1) this.groundMix = Math.min(1, this.groundMix + dt / 0.9);
  }

  private settle(now: number) {
    this.settleUntil = now + 1000;
    this.winMs = 0;
    this.winN = 0;
    this.goodWins = 0;
  }

  /**
   * Judge the frame rate over half-second windows. A slow window (over 22 ms a frame) drops quality a step;
   * two good windows in a row (under 18 ms, so a 60 Hz display at 16.7 ms counts) bring it back a step.
   * The first second after a start or resize is ignored: those frames are slow for reasons that pass.
   */
  private adapt(now: number, ms: number) {
    if (now < this.settleUntil) return;
    this.winMs += ms;
    this.winN++;
    if (this.winMs < 500) return;
    const avg = this.winMs / this.winN;
    this.winMs = 0;
    this.winN = 0;
    if (avg > 22 && this.scale > 0.45) {
      this.scale = Math.max(0.45, this.scale - 0.05);
      this.goodWins = 0;
      this.settleUntil = now + 300;
    } else if (avg < 18 && this.scale < 0.75) {
      if (++this.goodWins >= 2) {
        this.scale = Math.min(0.75, this.scale + 0.05);
        this.goodWins = 0;
        this.settleUntil = now + 300;
      }
    } else this.goodWins = 0;
  }

  /** Keep the backing store a little under device pixels, scaled by the adaptive quality. */
  private resize() {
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
  }

  /** Current render scale, for diagnostics. */
  get quality() {
    return this.scale;
  }

  private draw(now: number) {
    this.resize();
    const gl = this.gl;
    const c = this.cur;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.prog);
    const a = this.groundA ? this.grounds.get(this.groundA) : undefined;
    const b = this.groundB ? this.grounds.get(this.groundB) : undefined;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, a ?? null);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, b ?? a ?? null);
    gl.uniform1f(this.u.uHasGround, a ? 1 : 0);
    gl.uniform1f(this.u.uGroundMix, this.groundMix);
    gl.uniform2f(this.u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.u.uTime, (now - this.t0) / 1000);
    gl.uniform1f(this.u.uH, c.h);
    gl.uniform1f(this.u.uCover, c.cover);
    gl.uniform1f(this.u.uDark, c.dark);
    gl.uniform1f(this.u.uRain, c.rain);
    gl.uniform1f(this.u.uSnow, c.snow);
    gl.uniform1f(this.u.uHaze, c.haze);
    gl.uniform1f(this.u.uDeck, c.deck);
    gl.uniform1f(this.u.uWhite, c.white);
    gl.uniform1f(this.u.uNight, c.night);
    // km/h to km per second of drift, sped up so a breeze is visible.
    gl.uniform2f(this.u.uWind, c.windX * 0.0011, c.windY * 0.0011);
    gl.uniform2f(this.u.uCam, c.camX, c.camY);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  get fps() {
    return 1000 / this.frameMs;
  }
}
