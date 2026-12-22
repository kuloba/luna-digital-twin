import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, ShapeUtils, Vector2, Vector3 } from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Mesh building for the surroundings: one growing buffer with a colour on
 * every vertex, so the whole street map is one draw call and every building
 * with its roof plant, doors and fences is another. Coordinates are ground
 * metres (x, z) with y up; faces are turned to match the normal they are given.
 */
export type Pt = [number, number];
export type RGB = [number, number, number];

const colorCache = new Map<string, RGB>();
/** Vertex colours are linear; hex colours are not. */
export function rgb(hex: string): RGB {
  let c = colorCache.get(hex);
  if (!c) colorCache.set(hex, (c = new Color(hex).toArray() as RGB));
  return c;
}
export const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** A repeatable 0..1 number for a place, so detail does not depend on the order things are built in. */
export const hash = (x: number, z: number, k = 0) => {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

function double(a: Float32Array) {
  const b = new Float32Array(a.length * 2);
  b.set(a);
  return b;
}

export class Mesher {
  // Typed buffers that double when full: building the map is most of what it costs to load, and plain arrays spend half of that in clean-up.
  private pos = new Float32Array(3 * 512);
  private nor = new Float32Array(3 * 512);
  private col: Float32Array;
  private idx = new Uint32Array(1024);
  private nv = 0;
  private ni = 0;
  private size: 3 | 4;
  /** With `alpha`, colours carry a fourth number for soft edges. */
  constructor(alpha = false) {
    this.size = alpha ? 4 : 3;
    this.col = new Float32Array(this.size * 512);
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB, a = 1) {
    const v = this.nv++, k = v * 3, q = v * this.size;
    if (k === this.pos.length) {
      this.pos = double(this.pos);
      this.nor = double(this.nor);
      this.col = double(this.col);
    }
    const { pos, nor, col } = this;
    pos[k] = x;
    pos[k + 1] = y;
    pos[k + 2] = z;
    nor[k] = nx;
    nor[k + 1] = ny;
    nor[k + 2] = nz;
    col[q] = c[0];
    col[q + 1] = c[1];
    col[q + 2] = c[2];
    if (this.size === 4) col[q + 3] = a;
    return v;
  }

  /** A triangle, wound so it faces along its first vertex's normal. */
  tri(a: number, b: number, c: number) {
    const p = this.pos, n = this.nor;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const d = (uy * vz - uz * vy) * n[a * 3] + (uz * vx - ux * vz) * n[a * 3 + 1] + (ux * vy - uy * vx) * n[a * 3 + 2];
    if (this.ni + 3 > this.idx.length) {
      const old = this.idx;
      this.idx = new Uint32Array(old.length * 2);
      this.idx.set(old);
    }
    this.idx[this.ni++] = a;
    this.idx[this.ni++] = d >= 0 ? b : c;
    this.idx[this.ni++] = d >= 0 ? c : b;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A filled outline lying flat. */
  poly(pts: Pt[], y: number, c: RGB, a = 1) {
    if (pts.length < 3) return;
    const v0 = this.nv;
    for (const [x, z] of pts) this.vert(x, y, z, 0, 1, 0, c, a);
    for (const [i, j, k] of ShapeUtils.triangulateShape(pts.map(([x, z]) => new Vector2(x, z)), [])) this.tri(v0 + i, v0 + j, v0 + k);
  }

  /** A flat rectangle about (x, z), turned so its length `l` runs along (ux, uz). */
  slab(x: number, z: number, ux: number, uz: number, l: number, w: number, y: number, c: RGB) {
    const lx = (ux * l) / 2, lz = (uz * l) / 2, wx = (-uz * w) / 2, wz = (ux * w) / 2;
    const v = this.vert(x - lx - wx, y, z - lz - wz, 0, 1, 0, c);
    this.vert(x + lx - wx, y, z + lz - wz, 0, 1, 0, c);
    this.vert(x + lx + wx, y, z + lz + wz, 0, 1, 0, c);
    this.vert(x - lx + wx, y, z - lz + wz, 0, 1, 0, c);
    this.quad(v, v + 1, v + 2, v + 3);
  }

  /** The band between two outlines with the same number of points (a kerb, a parapet, a soft shadow edge). */
  band(a: Pt[], ya: number, b: Pt[], yb: number, n: (i: number) => [number, number, number], ca: RGB, cb = ca, aa = 1, ab = 1) {
    const m = a.length;
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m;
      const [nx, ny, nz] = n(i);
      const v = this.vert(a[i][0], ya, a[i][1], nx, ny, nz, ca, aa);
      this.vert(a[j][0], ya, a[j][1], nx, ny, nz, ca, aa);
      this.vert(b[j][0], yb, b[j][1], nx, ny, nz, cb, ab);
      this.vert(b[i][0], yb, b[i][1], nx, ny, nz, cb, ab);
      this.quad(v, v + 1, v + 2, v + 3);
    }
  }

  /** A road-like ribbon with mitred bends and rounded ends, `off` metres to the side of its line. */
  strip(pts: Pt[], w: number, y: number, c: RGB, off = 0, round = true) {
    const n = pts.length;
    if (n < 2) return;
    const h = w / 2;
    let prev = -1;
    for (let i = 0; i < n; i++) {
      const [mx, mz] = miter(pts, i);
      const [x, z] = pts[i];
      const v = this.vert(x + mx * (off + h), y, z + mz * (off + h), 0, 1, 0, c);
      this.vert(x + mx * (off - h), y, z + mz * (off - h), 0, 1, 0, c);
      if (prev >= 0) this.quad(prev, prev + 1, v + 1, v);
      prev = v;
    }
    if (!round) return;
    // Ways that meet end to end close up without a notch.
    this.disc(pts[0][0], pts[0][1], h, y, c);
    this.disc(pts[n - 1][0], pts[n - 1][1], h, y, c);
  }

  /** A flat disc, fading from `a` in the middle to `edge` at the rim. */
  disc(x: number, z: number, r: number, y: number, c: RGB, a = 1, edge = a, seg = 10, rz = r) {
    const v = this.vert(x, y, z, 0, 1, 0, c, a);
    for (let i = 0; i < seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      this.vert(x + Math.cos(t) * r, y, z + Math.sin(t) * rz, 0, 1, 0, c, edge);
    }
    for (let i = 0; i < seg; i++) this.tri(v, v + 1 + i, v + 1 + ((i + 1) % seg));
  }

  /** An upright box without a floor, its length `l` along (ux, uz); `taper` narrows the top. */
  box(x: number, z: number, ux: number, uz: number, l: number, w: number, y0: number, y1: number, side: RGB, top = side, taper = 1) {
    const c = (s: number, t: number, k: number): Pt => [x + (ux * l * s * k) / 2 - (uz * w * t * k) / 2, z + (uz * l * s * k) / 2 + (ux * w * t * k) / 2];
    const lo = [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)];
    const hi = [c(-1, -1, taper), c(1, -1, taper), c(1, 1, taper), c(-1, 1, taper)];
    const ns: [number, number, number][] = [[uz, 0, -ux], [ux, 0, uz], [-uz, 0, ux], [-ux, 0, -uz]];
    this.band(lo, y0, hi, y1, (i) => ns[i], side);
    const v = this.vert(hi[0][0], y1, hi[0][1], 0, 1, 0, top);
    for (let i = 1; i < 4; i++) this.vert(hi[i][0], y1, hi[i][1], 0, 1, 0, top);
    this.quad(v, v + 1, v + 2, v + 3);
  }

  /** A rectangle standing on a wall: `s` metres along it from (x, z), facing (nx, nz), a hair proud of the surface. */
  panel(x: number, z: number, ux: number, uz: number, nx: number, nz: number, s: number, w: number, y0: number, y1: number, c: RGB, proud = 0.06) {
    const px = x + nx * proud, pz = z + nz * proud, a = s - w / 2, b = s + w / 2;
    const v = this.vert(px + ux * a, y0, pz + uz * a, nx, 0, nz, c);
    this.vert(px + ux * b, y0, pz + uz * b, nx, 0, nz, c);
    this.vert(px + ux * b, y1, pz + uz * b, nx, 0, nz, c);
    this.vert(px + ux * a, y1, pz + uz * a, nx, 0, nz, c);
    this.quad(v, v + 1, v + 2, v + 3);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    g.setAttribute("normal", new BufferAttribute(this.nor.slice(0, this.nv * 3), 3));
    g.setAttribute("color", new BufferAttribute(this.col.slice(0, this.nv * this.size), this.size));
    g.setIndex(new BufferAttribute(this.idx.slice(0, this.ni), 1));
    g.computeBoundingSphere();
    return g;
  }
}

/* Outlines and lines -------------------------------------------------- */

export const pairs = (p: number[]) => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
};

/** An outline as points, without a repeated last point or doubled corners, always wound the same way. */
export function outline(p: number[]): Pt[] {
  const pts = pairs(p).filter(([x, z], i, all) => {
    const [ax, az] = all[(i + all.length - 1) % all.length];
    return Math.hypot(x - ax, z - az) > 0.3;
  });
  return area(pts) < 0 ? pts.reverse() : pts;
}

export function area(pts: Pt[]) {
  let a = 0;
  pts.forEach(([x, z], i) => {
    const [nx, nz] = pts[(i + 1) % pts.length];
    a += x * nz - nx * z;
  });
  return a / 2;
}

/** The outward direction of edge i of an {@link outline}. */
export function edgeNormal(pts: Pt[], i: number): Pt {
  const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
  const L = Math.hypot(bx - ax, bz - az) || 1;
  return [(bz - az) / L, -(bx - ax) / L];
}

/** The outline grown by d metres (shrunk when negative), with sharp corners kept in check. */
export function grow(pts: Pt[], d: number): Pt[] {
  return pts.map(([x, z], i) => {
    const a = edgeNormal(pts, (i + pts.length - 1) % pts.length), b = edgeNormal(pts, i);
    const k = d / Math.max(0.5, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}

/** Sideways direction at a point of a line, lengthened at bends so the width holds. */
function miter(pts: Pt[], i: number): Pt {
  const side = (a: Pt, b: Pt): Pt => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
  };
  const n = i > 0 ? side(pts[i - 1], pts[i]) : side(pts[0], pts[1]);
  const m = i < pts.length - 1 ? side(pts[i], pts[i + 1]) : n;
  const k = 1 / Math.max(0.5, 1 + n[0] * m[0] + n[1] * m[1]);
  return [(n[0] + m[0]) * k, (n[1] + m[1]) * k];
}

/** Visits a line every `step` metres with the position, direction and distance so far. */
export function walk(pts: Pt[], step: number, start: number, visit: (x: number, z: number, ux: number, uz: number, s: number) => void) {
  let next = start, done = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    for (; next <= done + L; next += step) visit(ax + ux * (next - done), az + uz * (next - done), ux, uz, next);
    done += L;
  }
}

/** Where a line of constant z crosses an outline, as inside stretches of x. */
export function spans(pts: Pt[], z: number): Pt[] {
  const xs: number[] = [];
  pts.forEach(([ax, az], i) => {
    const [bx, bz] = pts[(i + 1) % pts.length];
    if (az > z !== bz > z) xs.push(ax + ((bx - ax) * (z - az)) / (bz - az));
  });
  xs.sort((a, b) => a - b);
  const out: Pt[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

/* Trees ---------------------------------------------------------------- */

/** Oak, maple, column, conifer, birch, shrub. */
export const SPECIES = 6;
type Blob = [x: number, y: number, z: number, r: number, squash?: number];
const CROWNS: Record<number, Blob[]> = {
  0: [[0, 0.68, 0, 0.33, 0.8], [0.25, 0.56, 0.08, 0.25, 0.8], [-0.2, 0.57, 0.18, 0.26, 0.8], [-0.12, 0.55, -0.24, 0.26, 0.8], [0.13, 0.75, -0.14, 0.24, 0.85]],
  1: [[0, 0.56, 0, 0.42, 0.85], [0.08, 0.79, 0.05, 0.29, 0.75], [-0.19, 0.44, -0.13, 0.28, 0.75], [0.2, 0.42, 0.15, 0.27, 0.75]],
  2: [[0, 0.42, 0, 0.46, 0.68], [0.03, 0.7, 0, 0.35, 0.84]],
  4: [[0, 0.74, 0, 0.26, 0.9], [0.22, 0.56, 0.12, 0.22, 0.8], [-0.24, 0.6, 0.06, 0.22, 0.85], [0.02, 0.5, -0.25, 0.21, 0.8]],
  5: [[0, 0.42, 0, 0.36, 1.3], [0.27, 0.3, 0.13, 0.25, 1.3], [-0.26, 0.32, -0.1, 0.27, 1.25]],
};
const TRUNK: Record<number, [height: number, r: number]> = { 0: [0.5, 0.05], 1: [0.4, 0.04], 2: [0.18, 0.07], 3: [0.16, 0.045], 4: [0.6, 0.026] };

/**
 * One species, a metre wide and a metre tall, standing on y = 0. The canopy is
 * white (each tree brings its own green) and darker toward its underside, a
 * few overlapping puffs with round normals so they shade as one soft mass.
 * `trunk` is what the tree's green has to be multiplied by to look like bark.
 */
export function treeModel(species: number, near: boolean, trunk: RGB) {
  const m = new Mesher();
  const bark = TRUNK[species];
  if (bark) {
    const [h, r] = bark;
    const seg = near ? 6 : 3;
    const ring = (rr: number): Pt[] => Array.from({ length: seg }, (_, i) => [Math.cos((i / seg) * Math.PI * 2) * rr, Math.sin((i / seg) * Math.PI * 2) * rr]);
    const mid = (i: number): [number, number, number] => [Math.cos(((i + 0.5) / seg) * Math.PI * 2), 0, Math.sin(((i + 0.5) / seg) * Math.PI * 2)];
    m.band(ring(r * 1.35), 0, ring(r * 0.8), h, mid, trunk);
  }
  if (species === 3) {
    // Drooping tiers, each a skirt with a shaded underside line where the next begins.
    const tiers = near ? 5 : 3, seg = near ? 10 : 6;
    for (let t = 0; t < tiers; t++) {
      const y0 = 0.12 + (t / tiers) * 0.72, y1 = Math.min(1, y0 + 0.34 + (near ? 0 : 0.1)), r = 0.5 * (1 - t / (tiers + 0.6));
      const lift = 0.5;
      const tip = m.vert(0, y1, 0, 0, 1, 0, [1.05, 1.05, 1.05]);
      for (let i = 0; i < seg; i++) {
        const a = ((i + t * 0.5) / seg) * Math.PI * 2;
        const rr = r * (near && i % 2 ? 0.86 : 1);
        m.vert(Math.cos(a) * rr, y0 + (near && i % 2 ? 0.02 : 0), Math.sin(a) * rr, Math.cos(a), lift, Math.sin(a), [0.72, 0.72, 0.72]);
      }
      for (let i = 0; i < seg; i++) m.tri(tip, tip + 1 + i, tip + 1 + ((i + 1) % seg));
    }
    return m.build();
  }
  const blobs = species === 5 ? CROWNS[5].slice(0, near ? 2 : 3) : near ? CROWNS[species] : CROWNS[species].slice(0, 2).map(([x, y, z, r, q], i): Blob => (species === 2 ? [x, y, z, r, q] : i ? [x * 0.8, y * 0.95, z, r * 1.25, q] : [x, y - 0.06, z, r * 1.25, q]));
  const lo = Math.min(...blobs.map((b) => b[1] - b[3] * (b[4] ?? 1)));
  const ball = puff(near ? 1 : 0);
  const p = ball.attributes.position, d = new Vector3();
  blobs.forEach(([bx, by, bz, r, q = 1], k) => {
    const v0: number[] = [];
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      // A little lumpy, so no puff is a perfect ball.
      const rr = r * (0.94 + 0.13 * hash(d.x * 3.1 + k, d.y * 2.7, d.z * 1.9));
      const x = bx + d.x * rr, y = by + d.y * rr * q, z = bz + d.z * rr;
      const ao = 0.6 + 0.5 * Math.min(1, Math.max(0, (y - lo) / (1 - lo)));
      v0.push(m.vert(x, y, z, d.x + bx * 0.8, d.y + 0.12, d.z + bz * 0.8, [ao, ao, ao]));
    }
    const ix = ball.index!;
    for (let i = 0; i < ix.count; i += 3) m.tri(v0[ix.getX(i)], v0[ix.getX(i + 1)], v0[ix.getX(i + 2)]);
  });
  return m.build();
}

const puffs: BufferGeometry[] = [];
function puff(detail: number) {
  if (!puffs[detail]) {
    const g = new IcosahedronGeometry(1, detail);
    g.deleteAttribute("normal");
    g.deleteAttribute("uv");
    puffs[detail] = mergeVertices(g, 1e-3);
  }
  return puffs[detail];
}

/* Vehicles ------------------------------------------------------------- */

const W: RGB = [1, 1, 1], GLASS: RGB = [0.22, 0.24, 0.28], UNDER: RGB = [0.12, 0.12, 0.13];

/** A saloon car, nose along +x, 4.4 m long: skirt, body, tapered glasshouse and roof. */
export function carModel() {
  const m = new Mesher();
  m.box(0, 0, 1, 0, 4, 1.7, 0.12, 0.45, UNDER);
  m.box(0, 0, 1, 0, 4.4, 1.85, 0.4, 0.9, W, W, 0.94);
  m.box(-0.25, 0, 1, 0, 2.7, 1.62, 0.88, 1.38, GLASS, W, 0.76);
  return m.build();
}

/** An articulated lorry, nose along +x, 15 m long. */
export function truckModel() {
  const m = new Mesher();
  m.box(-1.6, 0, 1, 0, 11, 2.2, 0.3, 1.05, UNDER);
  m.box(5.6, 0, 1, 0, 3, 2.2, 0.3, 0.9, UNDER);
  m.box(-1.7, 0, 1, 0, 11.6, 2.55, 1.05, 3.9, W, [1.1, 1.1, 1.1]);
  m.box(5.7, 0, 1, 0, 2.5, 2.45, 0.8, 2.2, W);
  m.box(5.5, 0, 1, 0, 2.1, 2.4, 2.2, 3.3, GLASS, W, 0.86);
  return m.build();
}
