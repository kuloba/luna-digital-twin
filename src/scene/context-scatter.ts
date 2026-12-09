import { BufferGeometry, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CAMPUS_SLAB } from "@/sim/layout";

/**
 * Where the low-poly trees around the campus stand. OpenStreetMap has few
 * mapped trees around an industrial site, so they are placed from what it
 * does have: thick in parks and woods, lining the streets, and in loose
 * clumps on open ground, never on a building, a road, rail, water, a car park
 * or the campus. Seeded, so every load and every machine gets the same trees.
 */

export interface ScatterInput {
  roads: { k: string; w: number; lines: number[][] }[];
  rail: number[][];
  water: { w: number; p: number[] }[];
  areas: Record<"water" | "green" | "field" | "paved", number[][]>;
  buildings: { h: number; p: number[] }[];
}

/** One tree: position, canopy radius, height, kind (0 cone, 1 round) and a 0–1 shade. */
export interface Tree {
  x: number;
  z: number;
  r: number;
  h: number;
  kind: 0 | 1;
  shade: number;
}

/** Trees stop here (m from the campus centre); the haze has taken nearly everything by then. */
const REACH = 560;
const MAX_TREES = 2600;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise, for clumps rather than an even sprinkle. */
function noise(x: number, z: number) {
  const h = (i: number, j: number) => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x), j = Math.floor(z);
  const fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

interface Poly {
  p: number[];
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

function poly(p: number[], pad = 0): Poly {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]);
    z1 = Math.max(z1, p[i + 1]);
  }
  return { p, x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

function inPoly(q: Poly, x: number, z: number) {
  if (x < q.x0 || x > q.x1 || z < q.z0 || z > q.z1) return false;
  const p = q.p;
  const n = p.length / 2;
  let c = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

/** A grid of line segments with their half widths, so "how close is the nearest road" is a few lookups. */
class SegmentGrid {
  private cells = new Map<number, number[]>();
  private segs: number[] = [];
  constructor(private size = 40) {}
  add(line: number[], half: number) {
    for (let i = 0; i + 3 < line.length; i += 2) {
      const k = this.segs.length;
      this.segs.push(line[i], line[i + 1], line[i + 2], line[i + 3], half);
      const x0 = Math.min(line[i], line[i + 2]) - half, x1 = Math.max(line[i], line[i + 2]) + half;
      const z0 = Math.min(line[i + 1], line[i + 3]) - half, z1 = Math.max(line[i + 1], line[i + 3]) + half;
      for (let gx = Math.floor(x0 / this.size); gx <= Math.floor(x1 / this.size); gx++)
        for (let gz = Math.floor(z0 / this.size); gz <= Math.floor(z1 / this.size); gz++) {
          const key = gx * 100003 + gz;
          let c = this.cells.get(key);
          if (!c) this.cells.set(key, (c = []));
          c.push(k);
        }
    }
  }
  /** True when (x, z) is within each segment's half width plus `pad`. */
  near(x: number, z: number, pad: number) {
    const c = this.cells.get(Math.floor(x / this.size) * 100003 + Math.floor(z / this.size));
    if (!c) return false;
    const s = this.segs;
    for (const k of c) {
      const ax = s[k], az = s[k + 1], bx = s[k + 2], bz = s[k + 3], h = s[k + 4] + pad;
      const dx = bx - ax, dz = bz - az;
      const L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const ex = ax + dx * t - x, ez = az + dz * t - z;
      if (ex * ex + ez * ez < h * h) return true;
    }
    return false;
  }
}

/** Polygons bucketed by grid cell, so a point is tested against the few that could hold it. */
class PolyGrid {
  private cells = new Map<number, Poly[]>();
  constructor(private size = 60) {}
  add(q: Poly) {
    for (let gx = Math.floor(q.x0 / this.size); gx <= Math.floor(q.x1 / this.size); gx++)
      for (let gz = Math.floor(q.z0 / this.size); gz <= Math.floor(q.z1 / this.size); gz++) {
        const key = gx * 100003 + gz;
        let c = this.cells.get(key);
        if (!c) this.cells.set(key, (c = []));
        c.push(q);
      }
  }
  hit(x: number, z: number) {
    const c = this.cells.get(Math.floor(x / this.size) * 100003 + Math.floor(z / this.size));
    return !!c && c.some((q) => inPoly(q, x, z));
  }
}

export function scatterTrees(d: ScatterInput, seed = 7): Tree[] {
  const rand = rng(seed);
  const roads = new SegmentGrid();
  d.roads.forEach((r) => r.lines.forEach((l) => roads.add(l, r.w / 2)));
  d.rail.forEach((l) => roads.add(l, 2.5));
  d.water.forEach((w) => roads.add(w.p, w.w / 2));
  const blocked = new PolyGrid();
  d.buildings.forEach((b) => blocked.add(poly(b.p, 3)));
  d.areas.water.forEach((p) => blocked.add(poly(p)));
  const paved = new PolyGrid();
  d.areas.paved.forEach((p) => paved.add(poly(p)));
  const green = d.areas.green.map((p) => poly(p));
  const greenGrid = new PolyGrid();
  green.forEach((q) => greenGrid.add(q));
  // The buildings themselves: a margin of 3 m around each, tested exactly (the bounding box alone would clear whole blocks).
  const buildings = new PolyGrid();
  d.buildings.forEach((b) => buildings.add(poly(b.p)));

  const campus = CAMPUS_SLAB.map(([x0, z0, x1, z1]) => [x0 - 8, z0 - 8, x1 + 8, z1 + 8]);
  const onCampus = (x: number, z: number) => campus.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

  const out: Tree[] = [];
  const taken = new Map<number, [number, number][]>();
  const free = (x: number, z: number, r: number, gap = 1.2) => {
    if (Math.hypot(x, z) > REACH || onCampus(x, z)) return false;
    if (roads.near(x, z, r * 0.6 + 1)) return false;
    if (buildings.hit(x, z) || blocked.hit(x, z)) return false;
    // Not on top of another tree.
    const gx = Math.floor(x / 8), gz = Math.floor(z / 8);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const [tx, tz] of taken.get((gx + i) * 100003 + gz + j) ?? []) if (Math.hypot(tx - x, tz - z) < r * gap + 1.5) return false;
    return true;
  };
  const plant = (x: number, z: number, scale: number, coneBias: number) => {
    const kind: 0 | 1 = rand() < coneBias ? 0 : 1;
    const r = (kind ? 2.4 + rand() * 1.6 : 1.9 + rand() * 1.1) * scale;
    if (!free(x, z, r)) return false;
    const h = kind ? r * (1.9 + rand() * 0.5) : r * (3.4 + rand() * 1.2);
    out.push({ x, z, r, h, kind, shade: rand() });
    const key = Math.floor(x / 8) * 100003 + Math.floor(z / 8);
    let c = taken.get(key);
    if (!c) taken.set(key, (c = []));
    c.push([x, z]);
    return true;
  };

  // 1. Parks, woods and grass: dense, mostly round canopies with a few conifers.
  for (const q of green) {
    const step = 7.5;
    for (let x = q.x0; x < q.x1; x += step)
      for (let z = q.z0; z < q.z1; z += step) {
        const px = x + (rand() - 0.5) * step, pz = z + (rand() - 0.5) * step;
        if (!inPoly(q, px, pz) || rand() > 0.62) continue;
        plant(px, pz, 0.9 + rand() * 0.35, 0.3);
      }
  }
  // 2. Street trees on both kerbs of the smaller roads, a gap now and then.
  for (const r of d.roads) {
    if (r.k === "motorway" || r.k === "trunk") continue;
    const off = r.w / 2 + 3.5;
    for (const l of r.lines)
      for (let i = 0; i + 3 < l.length; i += 2) {
        const ax = l[i], az = l[i + 1], bx = l[i + 2], bz = l[i + 3];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 6) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L;
        for (let s = 6; s < L - 4; s += 13 + rand() * 6)
          for (const side of [-1, 1]) {
            if (rand() < 0.25) continue;
            const x = ax + ux * s - uz * off * side, z = az + uz * s + ux * off * side;
            if (paved.hit(x, z) && rand() < 0.7) continue;
            plant(x, z, 0.75 + rand() * 0.2, 0.15);
          }
      }
  }
  // 3. Open ground: clumps where the noise is high, kept off the car parks and yards.
  for (let n = 0; n < 16000 && out.length < MAX_TREES; n++) {
    const a = rand() * Math.PI * 2, rr = 70 + Math.sqrt(rand()) * (REACH - 70);
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const k = noise(x / 55, z / 55) * 0.7 + noise(x / 17, z / 17) * 0.3;
    if (k < 0.52 || greenGrid.hit(x, z) || paved.hit(x, z)) continue;
    plant(x, z, 0.85 + rand() * 0.4, 0.45);
  }
  return out.slice(0, MAX_TREES);
}

/* Tree models: one unit-sized, flat-shaded mesh per kind, canopy white (the instance colour tints it) over a grey trunk. */

function colored(g: BufferGeometry, v: number) {
  const n = g.attributes.position.count;
  g.setAttribute("color", new Float32BufferAttribute(new Array(n * 3).fill(v), 3));
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal" && k !== "color") g.deleteAttribute(k);
  return g.index ? g.toNonIndexed() : g;
}

/** A conifer 1 m wide and 1 m tall, base at y = 0: a short trunk, then two stacked six-sided cones. */
export function coneTree() {
  const trunk = new CylinderGeometry(0.06, 0.08, 0.16, 5).translate(0, 0.08, 0);
  const low = new ConeGeometry(0.5, 0.62, 6).translate(0, 0.12 + 0.31, 0);
  const high = new ConeGeometry(0.36, 0.46, 6).rotateY(Math.PI / 6).translate(0, 0.5 + 0.23, 0);
  const g = mergeGeometries([colored(trunk, 0.62), colored(low, 1), colored(high, 1.06)])!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** A broadleaf 1 m wide and 1 m tall, base at y = 0: a trunk under a faceted twenty-sided crown. */
export function roundTree() {
  const trunk = new CylinderGeometry(0.06, 0.09, 0.32, 5).translate(0, 0.16, 0);
  const crown = new IcosahedronGeometry(0.5, 0).scale(1, 0.72 / 1, 1).translate(0, 0.26 + 0.36, 0);
  const g = mergeGeometries([colored(trunk, 0.62), colored(crown, 1)])!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
