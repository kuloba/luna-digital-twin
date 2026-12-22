import { useEffect, useMemo } from "react";
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, Matrix4, ShapeUtils, TubeGeometry, Vector2, Vector3 } from "three";
import { C, isDark, shadeLight } from "@/lib/theme";
import { type Finish, surf } from "./surfaces";

/**
 * A small workshop for machinery: rounded boxes, turned parts, extruded
 * profiles and hoses, each with its own colour, collected into one geometry
 * per finish. A whole hall of machines then costs one draw call per finish
 * (colour travels per vertex), so detail is cheap where it matters.
 *
 * Positions are metres. `box` stands on its y, everything else is centred.
 */
export type Mat = "paint" | "metal" | "plastic" | "cardboard" | "glow" | "glass";
type P2 = [number, number];
type P3 = [number, number, number];

interface Bin {
  p: number[];
  n: number[];
  c: number[];
  i: number[];
}

interface Turn {
  rx?: number;
  ry?: number;
  rz?: number;
}
interface BoxOpt extends Turn {
  /** Edge radius. 0 gives a plain box (tiny parts). */
  r?: number;
  /** Opacity, glass only. */
  a?: number;
}

const col = new Color();
const v = new Vector3();
const vn = new Vector3();
const part = new Matrix4();
const rot = new Matrix4();
const full = new Matrix4();

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class Kit {
  /** Keyed by finish; parts too slim to register in the shadow map sit in their own `finish-` bin that casts none. */
  bins = new Map<string, Bin>();
  private frame = new Matrix4();
  /** `grounded` bakes shade toward y = 0; leave it off for parts modelled about a joint. */
  constructor(private grounded = true) {}

  /** Runs `fn` with its origin at (x, y, z), turned by ry. Nests. */
  at(x: number, y: number, z: number, ry: number, fn: () => void) {
    const prev = this.frame.clone();
    this.frame.multiply(part.makeRotationY(ry).setPosition(x, y, z));
    fn();
    this.frame.copy(prev);
  }

  private put(mat: Mat, color: string, pos: ArrayLike<number>, nor: ArrayLike<number>, idx: ArrayLike<number>, x: number, y: number, z: number, o: Turn, alpha = 1) {
    const key = this.grounded && SPLIT.includes(mat) && !bulky(pos) ? `${mat}-` : mat;
    let b = this.bins.get(key);
    if (!b) this.bins.set(key, (b = { p: [], n: [], c: [], i: [] }));
    part.identity();
    if (o.ry) part.multiply(rot.makeRotationY(o.ry));
    if (o.rx) part.multiply(rot.makeRotationX(o.rx));
    if (o.rz) part.multiply(rot.makeRotationZ(o.rz));
    part.setPosition(x, y, z);
    full.multiplyMatrices(this.frame, part);
    col.set(color);
    const base = b.p.length / 3;
    const lit = mat === "glow" || mat === "glass";
    for (let k = 0; k < pos.length; k += 3) {
      v.set(pos[k], pos[k + 1], pos[k + 2]).applyMatrix4(full);
      vn.set(nor[k], nor[k + 1], nor[k + 2]).transformDirection(full);
      b.p.push(v.x, v.y, v.z);
      b.n.push(vn.x, vn.y, vn.z);
      // Baked soft shade: darker toward the floor and on undersides, so machines sit rather than float.
      const s = lit ? 1 : (this.grounded ? 0.6 + 0.4 * smooth(-0.05, 0.6, v.y) : 1) * (vn.y < -0.5 ? 0.6 : 1);
      b.c.push(col.r * s, col.g * s, col.b * s);
      if (mat === "glass") b.c.push(alpha);
    }
    for (let k = 0; k < idx.length; k++) b.i.push(base + idx[k]);
  }

  /** Box standing on y. Its rounded edges are one chamfer whose normals run from face to face, so they shade as a curve. */
  box(mat: Mat, color: string, w: number, h: number, d: number, x: number, y: number, z: number, o: BoxOpt = {}) {
    const r = Math.min(o.r ?? 0.015, w * 0.49, h * 0.49, d * 0.49);
    const g = r > 0 ? roundBox(w, h, d, r) : plainBox(w, h, d);
    this.put(mat, color, g.p, g.n, g.i, x, y + h / 2, z, o, o.a);
  }

  /** Turned part: a profile of [radius, height] spun about `axis`, creases kept sharp. */
  turn(mat: Mat, color: string, profile: P2[], x: number, y: number, z: number, axis: "x" | "y" | "z" = "y", seg = 16, o: Turn = {}) {
    const g = lathe(profile, seg);
    const t = axis === "x" ? { rz: -Math.PI / 2, ...o } : axis === "z" ? { rx: Math.PI / 2, ...o } : o;
    this.put(mat, color, g.p, g.n, g.i, x, y, z, t);
  }

  cyl(mat: Mat, color: string, r: number, h: number, x: number, y: number, z: number, axis: "x" | "y" | "z" = "y", seg = 12, r2 = r) {
    const c = Math.min(0.012, r * 0.25, h * 0.25);
    // Rods too thin to show a chamfer go without.
    if (r < 0.045) this.turn(mat, color, [[0, -h / 2], [r, -h / 2], [r2, h / 2], [0, h / 2]], x, y, z, axis, seg);
    else this.turn(mat, color, [[0, -h / 2], [r - c, -h / 2], [r, -h / 2 + c], [r2, h / 2 - c], [r2 - c, h / 2], [0, h / 2]], x, y, z, axis, seg);
  }

  /** A profile in the x/y plane (counter-clockwise) pushed through depth d along z. */
  extrude(mat: Mat, color: string, pts: P2[], d: number, x: number, y: number, z: number, o: BoxOpt = {}) {
    const g = prism(pts, d);
    this.put(mat, color, g.p, g.n, g.i, x, y, z, o, o.a);
  }

  hose(mat: Mat, color: string, pts: P3[], r: number, seg = 5, steps = 5) {
    const g = new TubeGeometry(new CatmullRomCurve3(pts.map((p) => new Vector3(...p))), (pts.length - 1) * steps, r, seg, false);
    this.put(mat, color, g.attributes.position.array, g.attributes.normal.array, g.index!.array, 0, 0, 0, {});
    g.dispose();
  }

  geometry(key: string) {
    return toGeometry(this.bins.get(key)!, key === "glass" ? 4 : 3);
  }

  /** Everything in one geometry, for parts that move as one piece. */
  solid() {
    const all: Bin = { p: [], n: [], c: [], i: [] };
    for (const b of this.bins.values()) {
      const base = all.p.length / 3;
      for (const x of b.p) all.p.push(x);
      for (const x of b.n) all.n.push(x);
      for (const x of b.c) all.c.push(x);
      for (const x of b.i) all.i.push(base + x);
    }
    return toGeometry(all, 3);
  }
}

/** The sun's shadow map is about 12 cm a texel: a part needs two sides well over that to leave a mark. */
function bulky(pos: ArrayLike<number>) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let k = 0; k < pos.length; k++) {
    lo[k % 3] = Math.min(lo[k % 3], pos[k]);
    hi[k % 3] = Math.max(hi[k % 3], pos[k]);
  }
  return hi.map((h, k) => h - lo[k]).sort((a, b) => a - b)[1] > 0.22;
}

function toGeometry(b: Bin, size: 3 | 4) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(b.p), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(b.n), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array(b.c), size));
  g.setIndex(b.p.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(b.i), 1) : new BufferAttribute(new Uint16Array(b.i), 1));
  g.computeBoundingSphere();
  return g;
}

/* Shapes --------------------------------------------------------------- */

const SIGN = [-1, 1];

function roundBox(w: number, h: number, d: number, r: number): Omit<Bin, "c"> {
  const half = [w / 2, h / 2, d / 2];
  const p: number[] = [], n: number[] = [], i: number[] = [];
  // Vertex id: 3 per corner, one per face it touches.
  const id = (sx: number, sy: number, sz: number, a: number) => ((sx > 0 ? 4 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 1 : 0)) * 3 + a;
  for (const sx of SIGN)
    for (const sy of SIGN)
      for (const sz of SIGN)
        for (let a = 0; a < 3; a++) {
          const s = [sx, sy, sz];
          for (let k = 0; k < 3; k++) {
            p.push(s[k] * (k === a ? half[k] : half[k] - r));
            n.push(k === a ? s[k] : 0);
          }
        }
  const tri = (a: number, b: number, c: number) => {
    // Wind outward: the solid is convex about the origin.
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const e = [p[b * 3] - ax, p[b * 3 + 1] - ay, p[b * 3 + 2] - az], f = [p[c * 3] - ax, p[c * 3 + 1] - ay, p[c * 3 + 2] - az];
    const dot = (e[1] * f[2] - e[2] * f[1]) * (ax + p[b * 3] + p[c * 3]) + (e[2] * f[0] - e[0] * f[2]) * (ay + p[b * 3 + 1] + p[c * 3 + 1]) + (e[0] * f[1] - e[1] * f[0]) * (az + p[b * 3 + 2] + p[c * 3 + 2]);
    if (dot >= 0) i.push(a, b, c);
    else i.push(a, c, b);
  };
  const quad = (a: number, b: number, c: number, e: number) => {
    tri(a, b, c);
    tri(a, c, e);
  };
  const at = (axis: number, s: number, u: number, w2: number) => {
    const q = [0, 0, 0];
    q[axis] = s;
    q[(axis + 1) % 3] = u;
    q[(axis + 2) % 3] = w2;
    return q as P3;
  };
  for (let a = 0; a < 3; a++)
    for (const s of SIGN) {
      quad(id(...at(a, s, -1, -1), a), id(...at(a, s, 1, -1), a), id(...at(a, s, 1, 1), a), id(...at(a, s, -1, 1), a));
      // Edges running along axis a, between faces b and c.
      const b = (a + 1) % 3, c = (a + 2) % 3;
      for (const t of SIGN) quad(id(...at(a, -1, s, t), b), id(...at(a, 1, s, t), b), id(...at(a, 1, s, t), c), id(...at(a, -1, s, t), c));
    }
  for (const sx of SIGN) for (const sy of SIGN) for (const sz of SIGN) tri(id(sx, sy, sz, 0), id(sx, sy, sz, 1), id(sx, sy, sz, 2));
  return { p, n, i };
}

function plainBox(w: number, h: number, d: number): Omit<Bin, "c"> {
  const half = [w / 2, h / 2, d / 2];
  const p: number[] = [], n: number[] = [], i: number[] = [];
  for (let a = 0; a < 3; a++)
    for (const s of SIGN) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const k0 = p.length / 3;
      for (const [u, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = [0, 0, 0], m = [0, 0, 0];
        q[a] = s * half[a];
        q[b] = u * half[b] * s;
        q[c] = t * half[c];
        m[a] = s;
        p.push(...q);
        n.push(...m);
      }
      i.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3);
    }
  return { p, n, i };
}

const CREASE = Math.cos(0.75);

/** Normals for each end of each segment of an outline: shared where it curves, split where it turns a corner. */
function outlineNormals(pts: P2[], closed: boolean) {
  const count = closed ? pts.length : pts.length - 1;
  const face: P2[] = [];
  for (let k = 0; k < count; k++) {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    face.push([dy / l, -dx / l]);
  }
  const mixed = (a: P2, b: P2 | undefined): P2 => {
    if (!b || a[0] * b[0] + a[1] * b[1] < CREASE) return a;
    const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  return face.map((f, k) => [mixed(f, closed ? face[(k + count - 1) % count] : face[k - 1]), mixed(f, closed ? face[(k + 1) % count] : face[k + 1])] as [P2, P2]);
}

function lathe(profile: P2[], seg: number): Omit<Bin, "c"> {
  const p: number[] = [], n: number[] = [], i: number[] = [];
  const nor = outlineNormals(profile, false);
  nor.forEach(([n0, n1], k) => {
    const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
    const k0 = p.length / 3;
    for (let s = 0; s <= seg; s++) {
      const t = (s / seg) * Math.PI * 2, cs = Math.cos(t), sn = Math.sin(t);
      p.push(r0 * cs, y0, r0 * sn, r1 * cs, y1, r1 * sn);
      n.push(n0[0] * cs, n0[1], n0[0] * sn, n1[0] * cs, n1[1], n1[0] * sn);
      if (s === seg) break;
      const q = k0 + s * 2;
      if (r0 > 1e-6) i.push(q, q + 1, q + 2);
      if (r1 > 1e-6) i.push(q + 1, q + 3, q + 2);
    }
  });
  return { p, n, i };
}

function prism(pts: P2[], d: number): Omit<Bin, "c"> {
  const p: number[] = [], n: number[] = [], i: number[] = [];
  outlineNormals(pts, true).forEach(([n0, n1], k) => {
    const a = pts[k], b = pts[(k + 1) % pts.length];
    const k0 = p.length / 3;
    p.push(a[0], a[1], -d / 2, b[0], b[1], -d / 2, b[0], b[1], d / 2, a[0], a[1], d / 2);
    n.push(n0[0], n0[1], 0, n1[0], n1[1], 0, n1[0], n1[1], 0, n0[0], n0[1], 0);
    i.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3);
  });
  const tris = ShapeUtils.triangulateShape(pts.map(([x, y]) => new Vector2(x, y)), []);
  for (const s of SIGN) {
    const k0 = p.length / 3;
    for (const [x, y] of pts) {
      p.push(x, y, (s * d) / 2);
      n.push(0, 0, s);
    }
    for (const [a, b, c] of tris) i.push(k0 + a, k0 + (s > 0 ? b : c), k0 + (s > 0 ? c : b));
  }
  return { p, n, i };
}

/** Rounded rectangle outline, centred; radii for bottom-left, bottom-right, top-right, top-left. */
export function rrect(w: number, h: number, r: number | [number, number, number, number], seg = 4): P2[] {
  const rr = typeof r === "number" ? [r, r, r, r] : r;
  const corners: [number, number, number][] = [
    [-1, -1, Math.PI],
    [1, -1, Math.PI * 1.5],
    [1, 1, 0],
    [-1, 1, Math.PI / 2],
  ];
  const out: P2[] = [];
  corners.forEach(([sx, sy, a0], k) => {
    const q = rr[k];
    if (q <= 0) {
      out.push([(sx * w) / 2, (sy * h) / 2]);
      return;
    }
    for (let s = 0; s <= seg; s++) {
      const a = a0 + (s / seg) * (Math.PI / 2);
      out.push([sx * (w / 2 - q) + Math.cos(a) * q, sy * (h / 2 - q) + Math.sin(a) * q]);
    }
  });
  return out;
}

/** A link seen from the side: two round ends (radii r0, r1) joined by straight flanks, from the origin to x = l. */
export function linkOutline(r0: number, r1: number, l: number, seg = 7): P2[] {
  const out: P2[] = [];
  for (let s = 0; s <= seg; s++) {
    const a = -Math.PI / 2 + (s / seg) * Math.PI;
    out.push([l + Math.cos(a) * r1, Math.sin(a) * r1]);
  }
  for (let s = 0; s <= seg; s++) {
    const a = Math.PI / 2 + (s / seg) * Math.PI;
    out.push([Math.cos(a) * r0, Math.sin(a) * r0]);
  }
  return out;
}

/* Colours -------------------------------------------------------------- */

/** Machine colours for the theme on screen. Read at mount. */
export function machinePalette() {
  const d = isDark();
  const pale = (hex: string, k = 0.36) => shadeLight(hex, k, "#454a52");
  return {
    body: pale("#f4f5f7", 0.3),
    panel: pale("#e3e6ea", 0.42),
    trim: d ? "#7f868f" : "#aab2bb",
    steel: d ? "#b9c0c8" : "#ccd2d8",
    steelDark: d ? "#7d858e" : "#939ca6",
    charcoal: d ? "#3a4048" : "#414a55",
    black: d ? "#23272c" : "#2b3138",
    belt: d ? "#3c4248" : "#4a525b",
    crate: d ? "#7b8794" : "#9fadba",
    card: d ? "#94806a" : "#c9ab84",
    cardEdge: d ? "#827059" : "#b5966f",
    label: d ? "#cfd3d8" : "#f6f7f8",
    wood: d ? "#95805f" : "#c4a578",
    bag: d ? "#a9aba9" : "#eceeec",
    soil: d ? "#4d3a2b" : "#5a4433",
    screen: "#0e1922",
    ink: d ? "#86d3c4" : "#6fc4b4",
    dim: "#3d5b66",
    lamp: d ? "#fff4e2" : "#ffffff",
    glass: d ? "#a9c6d6" : "#bcd6e2",
    luna: C.luna,
  };
}
export type Pal = ReturnType<typeof machinePalette>;

const FINISH: Partial<Record<Mat, Finish>> = { paint: "paint", metal: "metal", plastic: "plastic", cardboard: "cardboard" };
const CASTS: Mat[] = ["paint", "metal", "cardboard"];
/** Finishes with enough slim parts to be worth a second, shadowless bin. */
const SPLIT: Mat[] = ["paint", "metal"];

/** Draws a kit: one mesh per finish. Clicks go to the machines' own hit boxes, never to this. */
export function KitMeshes({ build }: { build: (k: Kit, c: Pal) => void }) {
  const parts = useMemo(() => {
    const k = new Kit();
    build(k, machinePalette());
    return [...k.bins.keys()].map((key) => ({ key, mat: key.replace("-", "") as Mat, geo: k.geometry(key) }));
  }, [build]);
  useEffect(() => () => parts.forEach((p) => p.geo.dispose()), [parts]);
  return (
    <group userData={{ dynamic: true }}>
      {parts.map(({ key, mat, geo }) => (
        <mesh key={key} geometry={geo} castShadow={CASTS.includes(key as Mat)} receiveShadow={!!FINISH[mat]} renderOrder={mat === "glass" ? 3 : 0} raycast={() => null}>
          {mat === "glow" ? (
            <meshBasicMaterial vertexColors toneMapped={false} />
          ) : mat === "glass" ? (
            <meshStandardMaterial vertexColors transparent depthWrite={false} {...surf("film")} roughness={0.12} />
          ) : (
            // Satin stainless rather than mirror: thin frames would otherwise go black in a dark room.
            <meshStandardMaterial vertexColors {...surf(FINISH[mat]!)} {...(mat === "metal" ? { metalness: 0.45, roughness: 0.36 } : null)} />
          )}
        </mesh>
      ))}
    </group>
  );
}

/* Shared parts --------------------------------------------------------- */

interface ConveyorOpt {
  /** Belt width over the side rails, and height of its top. */
  w?: number;
  y?: number;
  rollers?: boolean;
  guides?: boolean;
  motor?: boolean;
  drip?: boolean;
  /** No legs: the machine it runs through carries it. */
  hung?: boolean;
}

/** One hygienic conveyor section from the origin along +x: open stainless frame, belt over end rollers, legs on adjustable feet. */
export function conveyor(k: Kit, c: Pal, l: number, { w = 1.1, y = 0.86, rollers, guides = true, motor = true, drip, hung }: ConveyorOpt = {}) {
  const in2 = w - 0.09;
  if (rollers) {
    const n = Math.floor((l - 0.06) / 0.14);
    for (let i = 0; i <= n; i++) k.cyl("metal", c.steel, 0.032, in2, 0.05 + (i * (l - 0.1)) / n, y - 0.032, 0, "z", 7);
  } else {
    k.extrude("plastic", c.belt, rrect(l - 0.03, 0.08, 0.04, 3), in2, l / 2, y - 0.04, 0);
    for (const x of [0.045, l - 0.045]) k.cyl("metal", c.steelDark, 0.022, w - 0.02, x, y - 0.04, 0, "z", 6);
  }
  for (const s of [-1, 1]) {
    k.box("metal", c.steel, l - 0.04, 0.13, 0.035, l / 2, y - 0.145, (s * w) / 2, { r: 0.01 });
    if (guides) k.box("metal", c.steel, l - 0.12, 0.022, 0.016, l / 2, y + 0.13, s * (w / 2 + 0.01), { r: 0.006 });
  }
  const bays = Math.max(1, Math.round(l / 1.9));
  if (guides) for (let i = 0; i <= bays; i++) for (const s of [-1, 1]) k.box("metal", c.steelDark, 0.028, 0.18, 0.012, 0.1 + (i * (l - 0.2)) / bays, y - 0.04, s * (w / 2 + 0.024), { r: 0 });
  if (!hung) {
    const legs = Math.max(1, Math.round((l - 0.5) / 2.2));
    for (let i = 0; i <= legs; i++) {
      const x = 0.25 + (i * (l - 0.5)) / legs;
      for (const s of [-1, 1]) {
        k.box("metal", c.steel, 0.05, y - 0.2, 0.05, x, 0.07, s * (w / 2 - 0.05), { r: 0.012 });
        k.cyl("plastic", c.black, 0.045, 0.03, x, 0.06, s * (w / 2 - 0.05), "y", 8, 0.02);
      }
      k.box("metal", c.steel, 0.04, 0.04, w - 0.14, x, 0.26, 0, { r: 0.01 });
      k.box("metal", c.steel, 0.04, 0.05, w - 0.04, x, y - 0.2, 0, { r: 0.01 });
    }
    k.box("metal", c.steelDark, l - 0.5, 0.035, 0.035, l / 2, 0.265, 0, { r: 0.008 });
  }
  if (motor) {
    // Gearmotor under the drive end, on the side the default view sees.
    k.box("paint", c.trim, 0.17, 0.17, 0.13, l - 0.25, y - 0.24, -w / 2 - 0.09, { r: 0.03 });
    k.cyl("paint", c.charcoal, 0.07, 0.28, l - 0.45, y - 0.155, -w / 2 - 0.09, "x", 10);
    k.cyl("paint", c.black, 0.058, 0.05, l - 0.61, y - 0.155, -w / 2 - 0.09, "x", 10);
  }
  if (drip) k.box("metal", c.steelDark, l - 0.6, 0.05, w - 0.16, l / 2, y - 0.36, 0, { r: 0.02 });
}

/** Operator screen facing +z, centred: bezel, dark glass and a few lines of readings. */
export function screen(k: Kit, c: Pal, w: number, h: number, seed = 1) {
  k.extrude("paint", c.charcoal, rrect(w, h, 0.03, 2), 0.06, 0, 0, 0);
  const f = 0.033;
  k.box("glow", c.screen, w - 0.05, h - 0.05, 0.002, 0, -h / 2 + 0.025, f, { r: 0 });
  const iw = w - 0.12, ih = h - 0.12;
  k.box("glow", c.dim, iw, ih * 0.1, 0.002, 0, ih / 2 - ih * 0.1, f + 0.003, { r: 0 });
  for (let i = 0; i < 6; i++) {
    const v1 = 0.25 + 0.6 * Math.abs(Math.sin(i * 2.1 + seed * 1.7));
    k.box("glow", c.ink, (iw * 0.62) / 9, ih * 0.6 * v1, 0.002, -iw / 2 + iw * 0.05 + (i * iw * 0.62) / 6, -ih / 2 + ih * 0.06, f + 0.003, { r: 0 });
  }
  for (let i = 0; i < 4; i++) k.box("glow", i ? c.dim : c.ink, iw * (i ? 0.24 : 0.28), ih * 0.08, 0.002, iw * 0.33, ih * (0.2 - i * 0.18), f + 0.003, { r: 0 });
}

/** Stack-light pole and cup, open on top so the lamp reads from above; the machine's live StatusLight is its lamp (its centre goes at y + 0.06). */
export function beaconPole(k: Kit, c: Pal, x: number, y0: number, y: number, z: number) {
  k.cyl("metal", c.steel, 0.025, y - y0, x, (y + y0) / 2, z, "y", 6);
  k.cyl("paint", c.charcoal, 0.17, 0.04, x, y - 0.02, z, "y", 14);
}

/** Outline for a tunnel shell over a belt, seen end on: rounded roof, open underneath. */
export function archOutline(w: number, h: number, r: number, t: number): P2[] {
  const o = rrect(w, h, [0, 0, r, r], 4), i = rrect(w - t * 2, h - t, [0, 0, Math.max(0.01, r - t), Math.max(0.01, r - t)], 4).map(([x, y]) => [x, y - t / 2] as P2);
  // Outer from bottom right round to bottom left, then back along the inside.
  return [...o.slice(1), o[0], i[0], ...i.slice(1).reverse()];
}

/** Electrical cabinet: doors, vents, handle, plinth. Faces +z. */
export function cabinet(k: Kit, c: Pal, w: number, h: number, d: number, seed = 1) {
  k.box("paint", c.charcoal, w - 0.04, 0.1, d - 0.04, 0, 0, 0, { r: 0.01 });
  k.box("paint", c.body, w, h, d, 0, 0.1, 0, { r: 0.025 });
  const n = w > 0.9 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + ((i + 0.5) * w) / n;
    k.box("paint", c.panel, w / n - 0.07, h - 0.1, 0.03, x, 0.15, d / 2 + 0.005, { r: 0.012 });
    k.box("metal", c.steel, 0.025, 0.2, 0.03, x + (w / n) * 0.36, 0.1 + h * 0.45, d / 2 + 0.035, { r: 0.008 });
    for (let j = 0; j < 4; j++) k.box("plastic", c.black, w / n - 0.3, 0.018, 0.01, x, 0.28 + j * 0.05, d / 2 + 0.018, { r: 0 });
  }
  k.at(-w / 2 + (0.5 * w) / n, 0.1 + h * 0.74, d / 2 + 0.03, 0, () => screen(k, c, Math.min(0.42, w / n - 0.16), 0.28, seed));
}
