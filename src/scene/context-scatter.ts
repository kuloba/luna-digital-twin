import { CAMPUS_OUTLINE, CAMPUS_SLAB, campusAt } from "@/sim/layout";
import { edgeNormal, hash, outline, type Pt, pairs, walk } from "./context-geometry";

/**
 * Where things stand around the campus. OpenStreetMap has few mapped trees
 * around an industrial site, so they are placed from what it does have: woods
 * in the parks, one species to a street, hedgerows on the parcel lines,
 * clumps on open ground and a planted edge around the campus, never on a
 * building, a road, rail, water or the campus. Seeded, so every load and
 * every machine gets the same trees.
 */

export interface ContextData {
  roads: { k: string; w: number; lines: number[][] }[];
  rail: number[][];
  water: { w: number; p: number[] }[];
  areas: Record<"water" | "green" | "field" | "paved", number[][]>;
  buildings: { h: number; p: number[] }[];
}

/** One tree: position, canopy radius, height, species (see treeModel) and a 0-1 shade. */
export interface Tree {
  x: number;
  z: number;
  r: number;
  h: number;
  species: number;
  shade: number;
}

/** Trees stop here (m from the campus centre); the haze has taken nearly everything by then. */
const REACH = 430;
const MAX_TREES = 1700;

/** The truck court outside the dispatch yard, its road to the street, and the staff car park beside the east drive. */
export const COURT: [number, number, number, number] = [38, 49, 59, 77];
export const ACCESS: Pt[] = [[57, 71], [100, 71], [112, 68], [125, 68]];
export const CAR_PARK: [number, number, number, number] = [70, 0, 114, 37];

/** From the default camera (azimuth 158, tilt 69) a thing this tall covers about this much ground behind it. */
const BEHIND: Pt = [-0.375, 0.927];
export function hidesCampus(x: number, z: number, h: number) {
  const reach = h * 2.6 + 2;
  if (Math.abs(x) > 75 + reach || Math.abs(z) > 50 + reach) return false;
  for (let s = 0; s < reach; s += 1.5) if (campusAt(x + BEHIND[0] * s, z + BEHIND[1] * s)) return true;
  return campusAt(x + BEHIND[0] * reach, z + BEHIND[1] * reach);
}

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

function poly(p: number[]): Poly {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 1 < p.length; i += 2) {
    x0 = Math.min(x0, p[i]);
    x1 = Math.max(x1, p[i]);
    z0 = Math.min(z0, p[i + 1]);
    z1 = Math.max(z1, p[i + 1]);
  }
  return { p, x0, z0, x1, z1 };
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
export class SegmentGrid {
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

const inRect = ([x0, z0, x1, z1]: readonly number[], x: number, z: number, pad: number) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;

/** Lookups shared by everything that has to find a free spot. */
export class SiteMap {
  readonly roads = new SegmentGrid();
  readonly buildings = new PolyGrid();
  readonly paved = new PolyGrid();
  private walls = new SegmentGrid();
  private water = new PolyGrid();
  constructor(d: ContextData) {
    d.roads.forEach((r) => r.lines.forEach((l) => this.roads.add(l, r.w / 2)));
    d.rail.forEach((l) => this.roads.add(l, 2.5));
    d.water.forEach((w) => this.roads.add(w.p, w.w / 2));
    this.roads.add(ACCESS.flat(), 3.5);
    d.buildings.forEach((b) => {
      this.buildings.add(poly(b.p));
      this.walls.add([...b.p, b.p[0], b.p[1]], 0);
    });
    d.areas.water.forEach((p) => this.water.add(poly(p)));
    d.areas.paved.forEach((p) => this.paved.add(poly(p)));
  }
  /** Clear of the campus, its court and car park, streets (by `road`), buildings (by `wall`) and water. */
  free(x: number, z: number, road: number, wall: number, campus = 3) {
    if (CAMPUS_SLAB.some((r) => inRect(r, x, z, campus)) || inRect(COURT, x, z, campus) || inRect(CAR_PARK, x, z, 1)) return false;
    return !this.roads.near(x, z, road) && !this.buildings.hit(x, z) && !this.walls.near(x, z, wall) && !this.water.hit(x, z);
  }
}

export function scatterTrees(d: ContextData, map: SiteMap, seed = 7): Tree[] {
  const rand = rng(seed);
  const greens = d.areas.green.map((p) => poly(p));
  const greenGrid = new PolyGrid();
  greens.forEach((q) => greenGrid.add(q));

  const out: Tree[] = [];
  const taken = new Map<number, Tree[]>();
  const cell = (x: number, z: number) => Math.floor(x / 8) * 100003 + Math.floor(z / 8);
  /** `size` scales the tree; `gap` is how much of its own width it keeps from the next (below 1 the crowns run together). */
  const plant = (x: number, z: number, species: number, size: number, gap = 1, pad = 1.2) => {
    if (Math.hypot(x, z) > REACH) return false;
    const v = rand(), u = rand();
    // Canopy radius and height by species; sizes lean toward the middle with the odd big one.
    const k = size * (0.78 + 0.3 * v + 0.22 * u * u);
    const [r, h] = [[3.4, 6], [2.7, 6.6], [1.25, 7.6], [2, 7.6], [2.3, 6.2], [1.25, 1.35]][species].map((n) => n * k);
    if (!map.free(x, z, r * 0.45 + pad, r * 0.6 + 0.8) || hidesCampus(x, z, h)) return false;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) for (const t of taken.get(cell(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(t.x - x, t.z - z) < (r + t.r) * gap) return false;
    const t: Tree = { x, z, r: r * (0.92 + 0.16 * rand()), h, species, shade: rand() };
    out.push(t);
    const key = cell(x, z);
    const c = taken.get(key);
    if (c) c.push(t);
    else taken.set(key, [t]);
    return true;
  };
  /** A few of one kind standing together, the biggest in the middle, with some undergrowth. */
  const clump = (x: number, z: number, n: number, species: number, size: number) => {
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, q = i ? 2.5 + Math.sqrt(rand()) * n * 1.15 : 0;
      plant(x + Math.cos(a) * q, z + Math.sin(a) * q, rand() < 0.14 ? 4 : species, size * (i ? 0.9 : 1.12), 0.72);
    }
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2, q = 3 + rand() * n * 1.5;
      plant(x + Math.cos(a) * q, z + Math.sin(a) * q, 5, 0.8 + rand() * 0.5, 0.55);
    }
  };

  // 1. The campus edge: groups of trees where they stand behind or beside the buildings, low shrubs everywhere.
  const ring: Pt[] = [...CAMPUS_OUTLINE, CAMPUS_OUTLINE[0]];
  for (let i = 0; i + 1 < ring.length; i++) {
    const n = edgeNormal(outline(CAMPUS_OUTLINE.flat()), i);
    walk([ring[i], ring[i + 1]], 15, 6, (x, z) => {
      const off = 9 + rand() * 5;
      if (hash(x, z) < 0.78) clump(x + n[0] * off, z + n[1] * off, 2 + Math.floor(rand() * 3), rand() < 0.45 ? 1 : rand() < 0.6 ? 4 : 0, 0.9);
    });
    walk([ring[i], ring[i + 1]], 2.6, 1, (x, z) => {
      if (rand() < 0.45) plant(x + n[0] * (5 + rand() * 1.4), z + n[1] * (5 + rand() * 1.4), 5, 0.7 + rand() * 0.4, 0.5);
    });
  }
  // The car park's two planted islands and its screen of columns along the far side.
  const [px0, pz0, px1, pz1] = CAR_PARK;
  for (let x = px0 + 2; x < px1; x += 4.4) plant(x, pz1 + 3.4, 2, 0.8, 0.9);
  for (let z = pz0 + 3; z < pz1; z += 9) plant(px1 + 4, z, 1, 0.8, 0.9);
  // The access road gets a proper avenue.
  walk(ACCESS, 9.5, 10, (x, z, ux, uz) => [-1, 1].forEach((s) => plant(x - uz * 6.6 * s, z + ux * 6.6 * s, 1, 0.85, 0.8)));

  // 2. Street trees: one species to a street, evenly spaced, a gap now and then.
  for (const r of d.roads) {
    if (r.k === "motorway" || r.k === "trunk") continue;
    const off = r.w / 2 + (r.k === "service" || r.k === "track" ? 3 : 5.6);
    for (const l of r.lines) {
      const kind = [1, 0, 4, 0, 1, 2, 4][Math.floor(hash(l[0], l[1]) * 7)];
      for (const side of [-1, 1])
        walk(pairs(l), kind === 2 ? 8 : 12, 7 + side, (x, z, ux, uz) => {
          const px = x - uz * off * side, pz = z + ux * off * side;
          // Every fourth stretch of about 50 m is left open, so the row has a rhythm.
          if (hash(Math.floor(px / 50), Math.floor(pz / 50), 3) < 0.28 || rand() < 0.1 || (r.k === "service" && rand() < 0.5)) return;
          plant(px, pz, kind, 0.82, 0.8, 0.6);
        });
    }
  }
  // 3. Hedgerows on the parcel lines, a taller tree standing in them here and there.
  for (const p of d.areas.paved)
    walk(pairs(p), 2.2, 1, (x, z) => {
      if (Math.hypot(x, z) > 300 || hash(Math.floor(x / 34), Math.floor(z / 34), 9) < 0.52) return;
      plant(x + rand() * 0.6, z + rand() * 0.6, rand() < 0.07 ? 0 : 5, 0.85 + rand() * 0.5, 0.48);
    });
  // 4. Parks and woods: dense, crowns touching, a stand of conifers where the noise says so.
  for (const q of greens) {
    const step = 6.5;
    for (let x = Math.max(q.x0, -REACH); x < Math.min(q.x1, REACH); x += step)
      for (let z = Math.max(q.z0, -REACH); z < Math.min(q.z1, REACH); z += step) {
        const px = x + (rand() - 0.5) * step, pz = z + (rand() - 0.5) * step;
        if (rand() > 0.6 || !inPoly(q, px, pz)) continue;
        plant(px, pz, noise(px / 40, pz / 40) > 0.56 ? 3 : rand() < 0.6 ? 0 : 1, 1, 0.7);
      }
  }
  // 5. Open ground: clumps, more of them where the noise is high.
  for (let n = 0; n < 900 && out.length < MAX_TREES; n++) {
    const a = rand() * Math.PI * 2, rr = 75 + Math.sqrt(rand()) * (REACH - 75);
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const k = noise(x / 60, z / 60);
    if (k < 0.5 || greenGrid.hit(x, z)) continue;
    clump(x, z, 2 + Math.floor(rand() * 6 * k), [0, 1, 3, 3, 4][Math.floor(hash(Math.floor(x / 70), Math.floor(z / 70), 5) * 5)], 1);
  }
  return out.slice(0, MAX_TREES);
}
