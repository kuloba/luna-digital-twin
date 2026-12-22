import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Euler, Float32BufferAttribute, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector2, Vector3, Vector4 } from "three";
import { FRAME, HUSKY, IN, ROOM, ROW_PITCH, ROWS, RUNS, TOWER } from "@/barrie/spec";
import { applyFinish, type Finish, surf } from "./surfaces";

/**
 * What the Barrie room is built with: a small geometry kit that works in the
 * drawing's own inches (x right along the doors' wall, y up, z down the plan),
 * and the room's few materials.
 *
 * Everything that shares a material goes into one buffer. Colour, roughness and
 * metalness are per vertex, so a whole cart (white channel, black hose, rubber
 * wheels, steel forks) is one instanced draw.
 */

export type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Kit {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private srf: number[] = [];
  private rgb: V3 = [1, 1, 1];
  private rough = 0.5;
  private metal = 0;
  private m: Matrix4;
  private v = new Vector3();

  /** `room`: coordinates are plan inches from the room's corner. Otherwise they are offsets from an instance's own centre. */
  constructor(room = false) {
    this.m = new Matrix4().makeRotationY(Math.PI).scale(new Vector3(IN, IN, IN));
    if (room) this.m.setPosition((ROOM.width / 2) * IN, 0, (ROOM.depth / 2) * IN);
  }

  /** Paint for what follows. */
  mat(color: string, rough = 0.5, metal = 0) {
    const c = new Color(color);
    this.rgb = [c.r, c.g, c.b];
    this.rough = rough;
    this.metal = metal;
    return this;
  }

  /** Runs `fn` with the origin moved to (x, y, z) and turned. */
  at(x: number, y: number, z: number, ry: number, rx: number, fn: () => void) {
    const keep = this.m;
    this.m = keep.clone().multiply(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, 0, "YXZ")), new Vector3(1, 1, 1)));
    fn();
    this.m = keep;
  }

  private vert(p: V3, n: V3) {
    const v = this.v.set(...p).applyMatrix4(this.m);
    this.pos.push(v.x, v.y, v.z);
    v.set(...n).transformDirection(this.m);
    this.nor.push(v.x, v.y, v.z);
    this.col.push(...this.rgb);
    this.srf.push(this.rough, this.metal);
  }

  /** A triangle, wound to face its normals. */
  tri(a: V3, b: V3, c: V3, na: V3, nb = na, nc = na) {
    const f = cross(sub(b, a), sub(c, a));
    const flip = dot(f, [na[0] + nb[0] + nc[0], na[1] + nb[1] + nc[1], na[2] + nb[2] + nc[2]]) < 0;
    this.vert(a, na);
    if (flip) {
      this.vert(c, nc);
      this.vert(b, nb);
    } else {
      this.vert(b, nb);
      this.vert(c, nc);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, na: V3, nb = na, nc = na, nd = na) {
    this.tri(a, b, c, na, nb, nc);
    this.tri(a, c, d, na, nc, nd);
  }

  /** A box between two corners. With `ch` its edges are chamfered and shaded round, so they catch the light. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, ch = 0) {
    const lo: V3 = [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], hi: V3 = [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)];
    // The corner (sx, sy, sz) as it lies on the face across `axis`.
    const at = (s: V3, axis: number): V3 => [0, 1, 2].map((i) => (s[i] > 0 ? hi[i] : lo[i]) - (i === axis ? 0 : s[i] * ch)) as V3;
    const face = (s: V3, axis: number): V3 => [0, 1, 2].map((i) => (i === axis ? s[i] : 0)) as V3;
    for (let ax = 0; ax < 3; ax++) {
      const b = (ax + 1) % 3, c = (ax + 2) % 3;
      for (const s of [-1, 1]) {
        const cs = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([p, q]) => {
          const k: V3 = [0, 0, 0];
          k[ax] = s;
          k[b] = p;
          k[c] = q;
          return k;
        });
        this.quad(at(cs[0], ax), at(cs[1], ax), at(cs[2], ax), at(cs[3], ax), face(cs[0], ax));
      }
      if (!ch) continue;
      // The four edges that run along this axis.
      for (const p of [-1, 1])
        for (const q of [-1, 1]) {
          const e0: V3 = [0, 0, 0], e1: V3 = [0, 0, 0];
          e0[ax] = -1;
          e1[ax] = 1;
          e0[b] = e1[b] = p;
          e0[c] = e1[c] = q;
          this.quad(at(e0, b), at(e1, b), at(e1, c), at(e0, c), face(e0, b), face(e1, b), face(e1, c), face(e0, c));
        }
    }
    if (ch) for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
      const s: V3 = [x, y, z];
      this.tri(at(s, 0), at(s, 1), at(s, 2), face(s, 0), face(s, 1), face(s, 2));
    }
  }

  /** A round bar (or cone) from a to b. */
  cyl(a: V3, b: V3, r: number, sides = 8, caps = true, r2 = r) {
    const t = norm(sub(b, a));
    const u = norm(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const w = cross(t, u);
    const ring = (o: V3, rr: number, i: number): [V3, V3] => {
      const k = (i / sides) * Math.PI * 2, c = Math.cos(k), s = Math.sin(k);
      const n: V3 = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
      return [[o[0] + n[0] * rr, o[1] + n[1] * rr, o[2] + n[2] * rr], n];
    };
    for (let i = 0; i < sides; i++) {
      const [p0, n0] = ring(a, r, i), [p1, n1] = ring(a, r, i + 1), [q0] = ring(b, r2, i), [q1] = ring(b, r2, i + 1);
      this.quad(p0, p1, q1, q0, n0, n1, n1, n0);
      if (caps) {
        this.tri(a, p0, p1, [-t[0], -t[1], -t[2]]);
        this.tri(b, q0, q1, t);
      }
    }
  }

  /** A hose or bent pipe through the points; joints share their ring normals, so bends read smooth. */
  tube(pts: V3[], r: number, sides = 6) {
    const t = pts.map((_, i) => norm(sub(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]))) as V3[];
    let u = norm(cross(t[0], Math.abs(t[0][1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    let prev: [V3, V3][] | undefined;
    pts.forEach((p, i) => {
      // Carry the ring's zero direction along, so the tube never twists.
      const d = dot(u, t[i]);
      u = norm([u[0] - t[i][0] * d, u[1] - t[i][1] * d, u[2] - t[i][2] * d]);
      const w = cross(t[i], u);
      const ring = Array.from({ length: sides + 1 }, (_, k): [V3, V3] => {
        const a = (k / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const n: V3 = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
        return [[p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n];
      });
      if (prev) for (let k = 0; k < sides; k++) this.quad(prev[k][0], prev[k + 1][0], ring[k + 1][0], ring[k][0], prev[k][1], prev[k + 1][1], ring[k + 1][1], ring[k][1]);
      prev = ring;
    });
  }

  /** A flat patch on the floor or a table top. */
  flat(x0: number, x1: number, y: number, z0: number, z1: number) {
    this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, 1, 0]);
  }

  /** A flat patch on a face that looks down the plan (toward the default camera). */
  front(x0: number, x1: number, y0: number, y1: number, z: number) {
    this.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, 1]);
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    g.setAttribute("aSurf", new Float32BufferAttribute(this.srf, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** A sagging or swinging curve through control points, for hoses and cables. */
export function curve(a: V3, b: V3, c: V3, d: V3, n: number): V3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, s = 1 - t;
    return [0, 1, 2].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]) as V3;
  });
}

/* ------------------------------------------------------------------ */
/* Light from the lamps                                                */
/* ------------------------------------------------------------------ */

/*
 * 192 light bars cannot be real lights in a browser. They all hang in two
 * regular blocks though, so what they put on a surface has a closed form: full
 * inside a block on faces that look across the row, falling off outside it with
 * distance and angle. Every material in the room adds this one function, so the
 * towers, crop, floor, table and walls are lit together, and go dark together.
 */
const X = (px: number) => (ROOM.width / 2 - px) * IN;
const Z = (py: number) => (ROOM.depth / 2 - py) * IN;
const run = (side: "L" | "R") => {
  const rs = ROWS.filter((r) => r.side === side);
  const near = Math.max(...rs.map((r) => r.cy)) + FRAME.depth / 2 - 5, far = Math.min(...rs.map((r) => r.cy)) - FRAME.depth / 2 + 5;
  return new Vector4(X(rs[0].x1), Z(near), X(rs[0].x0), Z(far));
};
export const GROW = {
  uGrow: { value: new Color(0, 0, 0) },
  uShelf: { value: new Color(0, 0, 0) },
  uRun: { value: [run("L"), run("R")] },
  /** Per block: a row's centreline and a lamp's place along the row, for the pattern inside it. */
  uRunAt: { value: RUNS.map((r) => new Vector2(X(r.x0 + FRAME.length / FRAME.glowPerSide / 2), Z(r.firstTop + FRAME.depth / 2))) },
  uShelfAt: { value: new Vector4(X(HUSKY.x1), Z(HUSKY.depth), X(HUSKY.x0), Z(0)) },
};
const f = (n: number) => n.toFixed(4);
const GROW_GLSL = `
uniform vec3 uGrow;
uniform vec3 uShelf;
uniform vec4 uRun[2];
uniform vec2 uRunAt[2];
uniform vec4 uShelfAt;
varying vec3 vRoomP;
varying vec3 vRoomN;
float roomSpill(vec3 p, vec3 n, vec3 lo, vec3 hi, float reach) {
  vec3 d = clamp(p, lo, hi) - p;
  float l = length(d);
  float facing = l < 1e-3 ? 1.0 : clamp(dot(n, d / l) * 0.65 + 0.35, 0.0, 1.0);
  return facing / (1.0 + l * l / (reach * reach));
}
vec3 roomLight(vec3 p, vec3 n) {
  float g = 0.0;
  for (int i = 0; i < 2; i++) {
    vec4 r = uRun[i];
    vec3 lo = vec3(r.x, ${f((TOWER.foot + TOWER.plantStart) * IN)}, r.y), hi = vec3(r.z, ${f((TOWER.foot + TOWER.plantStart + FRAME.glowLength) * IN)}, r.w);
    float away = max(max(lo.x - p.x, p.x - hi.x), max(lo.z - p.z, p.z - hi.z));
    float inside = 1.0 - smoothstep(-0.02, 0.35, away);
    // Across a row: lamps either side, so faces that look out are lit and the middle of the A-frame is not.
    float zl = (fract((p.z - uRunAt[i].y) / ${f(ROW_PITCH * IN)} + 0.5) - 0.5) * ${f(ROW_PITCH * IN)};
    float face = 0.1 + 0.9 * pow(clamp(n.z * sign(zl) + 0.12 * n.y, 0.0, 1.0), 1.4);
    float deep = 0.25 + 0.75 * smoothstep(0.04, 0.42, abs(zl));
    float bar = 0.92 + 0.14 * cos((p.x - uRunAt[i].x) * ${f((Math.PI * 2 * FRAME.glowPerSide) / (FRAME.length * IN))});
    float level = smoothstep(lo.y - 0.75, lo.y + 0.25, p.y) * (1.0 - smoothstep(hi.y - 0.15, hi.y + 0.75, p.y));
    g += max(inside * face * deep * bar * level * 1.15, 0.7 * roomSpill(p, n, lo, hi, 0.95));
  }
  vec3 slo = vec3(uShelfAt.x, 0.5, uShelfAt.y), shi = vec3(uShelfAt.z, 1.85, uShelfAt.w);
  bool onShelf = all(greaterThan(p, slo)) && all(lessThan(p, shi));
  float s = roomSpill(p, n, slo, shi, 0.55) * (onShelf ? 0.3 + 0.7 * clamp(n.y, 0.0, 1.0) : 0.55);
  return uGrow * g + uShelf * s;
}
`;

type Shader = { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string };

/**
 * A lit material. With a `finish` it has that surface's grain; without one it
 * takes roughness and metalness from the vertices. `leaf` keeps the built
 * normals on both sides, so foliage shades as one soft mass.
 */
export function roomMaterial({ finish, leaf }: { finish?: Finish; leaf?: boolean } = {}) {
  const s = finish ? surf(finish) : undefined;
  const m = new MeshStandardMaterial({
    vertexColors: true,
    roughness: s?.roughness ?? (leaf ? 0.62 : 1),
    metalness: s?.metalness ?? 0,
    envMapIntensity: s?.envMapIntensity ?? (leaf ? 0.6 : 1),
    side: leaf ? DoubleSide : 0,
  });
  const perVertex = !finish && !leaf;
  // The finish is applied here because the hook in Focus.tsx is not mounted in this room.
  m.onBeforeCompile = (sh: Shader) => {
    if (finish) applyFinish(sh, finish);
    Object.assign(sh.uniforms, GROW);
    sh.vertexShader =
      `varying vec3 vRoomP;\nvarying vec3 vRoomN;\n${perVertex ? "attribute vec2 aSurf;\nvarying vec2 vRM;\n" : ""}` +
      sh.vertexShader.replace(
        "#include <project_vertex>",
        `#include <project_vertex>
  vec4 roomP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  roomP = instanceMatrix * roomP;
  #endif
  vRoomP = (modelMatrix * roomP).xyz;
  vRoomN = inverseTransformDirection(transformedNormal, viewMatrix);
  ${perVertex ? "vRM = aSurf;" : ""}`,
      );
    let fs = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
  totalEmissiveRadiance += diffuseColor.rgb * roomLight(vRoomP, normalize(vRoomN))${leaf ? " * 1.5" : ""};`);
    if (perVertex) fs = fs.replace("#include <roughnessmap_fragment>", "float roughnessFactor = vRM.x;").replace("#include <metalnessmap_fragment>", "float metalnessFactor = vRM.y * 0.55;");
    if (leaf) fs = fs.replace("#include <normal_fragment_begin>", "float faceDirection = 1.0;\n  vec3 normal = normalize(vNormal);\n  vec3 nonPerturbedNormal = normal;");
    sh.fragmentShader = GROW_GLSL + (perVertex ? "varying vec2 vRM;\n" : "") + fs;
  };
  const key = `barrie|${finish ?? (leaf ? "leaf" : "kit")}`;
  m.customProgramCacheKey = () => key;
  return m;
}

/** 0 off, 1 on: what the light bars' own faces show. */
export const LED = { uOn: { value: 1 } };

/** The bars' faces: two lines of diodes behind a diffuser close up, one even glow from further away. */
export function ledMaterial() {
  const m = new MeshBasicMaterial({ toneMapped: false });
  m.onBeforeCompile = (sh: Shader) => {
    Object.assign(sh.uniforms, LED);
    sh.vertexShader = "attribute vec2 aLed;\nvarying vec2 vLed;\n" + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vLed = aLed;");
    sh.fragmentShader =
      "varying vec2 vLed;\nuniform float uOn;\n" +
      sh.fragmentShader.replace(
        "#include <color_fragment>",
        `// aLed is in inches: across from the middle, and along the bar.
  float w = length(vec2(fwidth(vLed.x), fwidth(vLed.y))) * 0.7;
  vec2 q = vec2(abs(vLed.x) - 0.55, (fract(vLed.y / 1.25) - 0.5) * 1.25);
  float d = 1.0 - smoothstep(0.24, 0.3 + w, length(q));
  float near = clamp(1.4 - w * 2.4, 0.0, 1.0);
  vec3 on = mix(vec3(1.0, 0.86, 0.94), mix(vec3(1.0, 0.62, 0.8), vec3(1.0, 0.99, 1.0), d), near);
  vec3 off = mix(vec3(0.2, 0.19, 0.17), mix(vec3(0.13), vec3(0.62, 0.5, 0.2), d), near);
  diffuseColor.rgb = mix(off, on, uOn);`,
      );
  };
  m.customProgramCacheKey = () => "barrie|led";
  return m;
}

/** The soft bloom around a lit bar: aLed runs -1..1 across and along the card. */
export function haloMaterial() {
  const m = new MeshBasicMaterial({ color: "#ffc4de", transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide });
  m.onBeforeCompile = (sh: Shader) => {
    sh.vertexShader = "attribute vec2 aLed;\nvarying vec2 vLed;\n" + sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n  vLed = aLed;");
    sh.fragmentShader =
      "varying vec2 vLed;\n" +
      sh.fragmentShader.replace("#include <color_fragment>", "float across = 1.0 - abs(vLed.x);\n  float along = 1.0 - smoothstep(0.86, 1.0, abs(vLed.y));\n  diffuseColor.a *= across * across * across * along;");
  };
  m.customProgramCacheKey = () => "barrie|halo";
  return m;
}

/** Quads for the two materials above. */
export class Cards {
  private pos: number[] = [];
  private led: number[] = [];
  /** A card facing along z at the given place (instance inches), with its aLed corners. */
  add(x0: number, x1: number, y0: number, y1: number, z: number, out: 1 | -1, u: number, v0: number, v1: number) {
    const c: [number, number, number, number][] = [
      [x0, y0, -u, v0],
      [x1, y0, u, v0],
      [x1, y1, u, v1],
      [x0, y1, -u, v1],
    ];
    for (const i of out > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      const [x, y, a, b] = c[i];
      this.pos.push(-x * IN, y * IN, -z * IN);
      this.led.push(a, b);
    }
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("aLed", new Float32BufferAttribute(this.led, 2));
    g.computeBoundingSphere();
    return g;
  }
}
