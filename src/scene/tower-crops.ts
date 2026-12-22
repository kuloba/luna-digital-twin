import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { CropType } from "@/sim/types";

/**
 * Vertical farm crops, one geometry per crop and level of detail. Units are the
 * plant's own radius (about 1), y up from the tray. Vertex colours are a baked
 * light ramp, dark in the heart and bright at the leaf tips where the grow light
 * lands, with only a light hue shift: the instance colour (crop or climate)
 * multiplies over it.
 */

export type TowerCrop = "LETTUCE" | "BASIL" | "ARUGULA" | "KALE" | "MICROGREENS" | "STRAWBERRY";
export const TOWER_CROPS: TowerCrop[] = ["LETTUCE", "BASIL", "ARUGULA", "KALE", "MICROGREENS", "STRAWBERRY"];
export const towerCrop = (c: CropType): TowerCrop => (TOWER_CROPS as string[]).includes(c) ? (c as TowerCrop) : "BASIL";

/** Plant radius in metres when seeded and when ready, and canopy height in radii. */
export const CROP_SIZE: Record<TowerCrop, { r: [number, number]; h: number }> = {
  LETTUCE: { r: [0.09, 0.225], h: 0.95 },
  BASIL: { r: [0.08, 0.205], h: 1.65 },
  ARUGULA: { r: [0.09, 0.22], h: 1.5 },
  KALE: { r: [0.13, 0.235], h: 1.45 },
  MICROGREENS: { r: [0.195, 0.195], h: 0.75 },
  STRAWBERRY: { r: [0.13, 0.225], h: 1.3 },
};

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

type RGB = [number, number, number];
const ab = new Vector3();
const ac = new Vector3();
const n = new Vector3();
const out = new Vector3();

class Soup {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  tri(a: Vector3, b: Vector3, c: Vector3, ca: RGB, cb: RGB, cc: RGB) {
    n.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
    // Every leaf face looks up, towards the light and the camera.
    const flip = n.y < 0;
    if (flip) n.negate();
    for (const [p, k] of (flip ? [[a, ca], [c, cc], [b, cb]] : [[a, ca], [b, cb], [c, cc]]) as [Vector3, RGB][]) {
      this.pos.push(p.x, p.y, p.z);
      this.col.push(...k);
      // Soft foliage light: the face, the way out from the heart, and the sky.
      out.set(p.x, 0.25, p.z).normalize().multiplyScalar(0.35).addScaledVector(n, 0.6);
      out.y += 0.3;
      out.normalize();
      this.nor.push(out.x, out.y, out.z);
    }
  }
  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

interface Leaf {
  /** Heading around the plant, where it starts, how long and how wide. */
  a: number;
  from: [number, number, number];
  len: number;
  w: number;
  /** Rise at the base and at the tip (radians): a leaf that arches over ends below zero. */
  rise: [number, number];
  segs: number;
  /** Half width along the leaf, 0..1 of `w`. */
  shape: (t: number) => number;
  /** Edge waves, up and down, and how far the edges lift above the midrib. */
  frill?: number;
  cup?: number;
  /** Brightness at the base and tip, rib brightness, and a tint. */
  light: [number, number];
  rib?: number;
  tint?: RGB;
}

function leaf(s: Soup, l: Leaf) {
  const d = new Vector3(Math.cos(l.a), 0, Math.sin(l.a));
  const across = new Vector3(-d.z, 0, d.x);
  const p = new Vector3(...l.from);
  const tint = l.tint ?? [1, 1, 0.94];
  const shade = (k: number): RGB => [k * tint[0], k * tint[1], k * tint[2]];
  type Row = { c: Vector3; l: Vector3; r: Vector3; m: RGB; e: RGB; wide: boolean };
  let prev: Row | undefined;
  const drawn = (w: number) => w > l.w * 0.23;
  for (let i = 0; i <= l.segs; i++) {
    const t = i / l.segs;
    const el = l.rise[0] + (l.rise[1] - l.rise[0]) * t;
    const w = l.w * l.shape(t);
    const wave = (l.frill ?? 0) * (i % 2 ? 1 : -0.6) * Math.min(1, t * 2);
    const lift = (l.cup ?? 0) * w;
    const k = l.light[0] + (l.light[1] - l.light[0]) * Math.min(1, t * 1.15);
    const row: Row = {
      c: p.clone(),
      l: p.clone().addScaledVector(across, w).add(new Vector3(0, lift + wave, 0)),
      r: p.clone().addScaledVector(across, -w).add(new Vector3(0, lift - wave * 0.8, 0)),
      m: shade(k * (l.rib ?? 0.94)),
      e: shade(k * (1 + (i % 2) * 0.07)),
      wide: drawn(w),
    };
    // A row narrower than a stalk is a point: it needs no side triangles.
    const wide = row.wide;
    if (prev) {
      if (prev.wide) {
        s.tri(prev.c, prev.l, wide ? row.l : row.c, prev.m, prev.e, row.e);
        s.tri(prev.c, wide ? row.r : row.c, prev.r, prev.m, row.e, prev.e);
      }
      if (wide) {
        s.tri(prev.c, row.l, row.c, prev.m, row.e, row.m);
        s.tri(prev.c, row.c, row.r, prev.m, row.m, row.e);
      }
    }
    prev = row;
    const step = l.len / l.segs;
    p.addScaledVector(d, Math.cos(el) * step);
    p.y += Math.sin(el) * step;
  }
}

/** Rosette leaf outline: narrow at the heart, broad and blunt at the end. */
const paddle = (t: number) => 0.22 + 0.78 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.62);
const oval = (t: number) => Math.sin(Math.min(1, t) * Math.PI) ** 0.75;

function lettuce(s: Soup, near: boolean) {
  const rings = near ? [6, 5, 4] : [6, 5, 3];
  const segs = near ? 4 : 2;
  rings.forEach((count, r) => {
    for (let i = 0; i < count; i++) {
      const j = hash(r * 17 + i);
      const inner = r / 2;
      leaf(s, {
        a: (i / count) * Math.PI * 2 + r * 0.55 + j * 0.3,
        from: [0, 0.06 + r * 0.05, 0],
        len: 1.12 - inner * 0.34 + j * 0.12,
        w: 0.52 - inner * 0.08,
        rise: [0.55 + inner * 0.75, -0.1 + inner * 1.35],
        segs,
        shape: paddle,
        frill: near ? 0.055 : 0.03,
        cup: 0.3 + inner * 0.3,
        light: [0.42, 1.02 + inner * 0.16],
        rib: 1.12,
        tint: [1.04, 1, 0.82],
      });
    }
  });
}

function kale(s: Soup, near: boolean) {
  const count = 11;
  for (let i = 0; i < count; i++) {
    const j = hash(i * 3.1);
    const f = i / count;
    leaf(s, {
      a: i * 2.4 + j * 0.5,
      from: [0, 0.04, 0],
      len: 1.55 - f * 0.35 + j * 0.15,
      w: 0.36 + j * 0.06,
      rise: [0.95 + f * 0.45, 0.1 + f * 0.9],
      segs: near ? 5 : 2,
      shape: (t) => (t < 0.2 ? 0.12 : 0.45 + 0.6 * Math.sin((t - 0.1) * Math.PI * 0.8)),
      frill: near ? 0.13 : 0.09,
      cup: 0.25,
      light: [0.42, 1.05],
      rib: 0.86,
      tint: [0.84, 1, 1.12],
    });
  }
}

function arugula(s: Soup, near: boolean) {
  const count = near ? 12 : 15;
  for (let i = 0; i < count; i++) {
    const j = hash(i * 5.7);
    leaf(s, {
      a: i * 2.4 + j,
      from: [Math.cos(i * 1.9) * 0.12, 0.02, Math.sin(i * 1.9) * 0.12],
      len: 1.35 + j * 0.45,
      w: 0.25 + j * 0.05,
      rise: [1.3 - (i % 3) * 0.22, 0.25 + (i % 3) * 0.1],
      segs: near ? 5 : 2,
      // Lobed like a rocket leaf: in and out along the stem, then a rounded end.
      shape: near ? (t) => (t < 0.25 ? 0.1 : t > 0.95 ? 0.35 : t > 0.6 ? 1 : Math.round(t * 5) % 2 ? 0.95 : 0.3) : (t) => (t < 0.2 ? 0.1 : t < 0.9 ? 0.95 : 0.45),
      cup: 0.2,
      light: [0.42, 1.04],
      rib: 1.05,
    });
  }
}

function basil(s: Soup, near: boolean) {
  // Shoots around a leader, each a stack of cupped leaf pairs, together a rounded mound.
  const shoots = near ? 6 : 5;
  for (let k = 0; k < shoots; k++) {
    const a = k ? (k / (shoots - 1)) * Math.PI * 2 : 0;
    const r = k ? 0.52 : 0;
    const top = (k ? 1.15 + hash(k) * 0.2 : 1.45);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const pairs = 2;
    for (let i = 0; i < pairs; i++) {
      const y = top * (1 - i * 0.4);
      const size = 0.4 + i * 0.12;
      for (let q = 0; q < (i === 0 ? 3 : 2); q++) {
        leaf(s, {
          a: a + q * (i === 0 ? 2.09 : Math.PI) + i * 1.57 + k,
          from: [x * (1 + i * 0.12), y, z * (1 + i * 0.12)],
          len: size * 1.25,
          w: size * 0.42,
          rise: [0.55 - i * 0.2, -0.45 - i * 0.2],
          segs: near ? 3 : 2,
          shape: oval,
          cup: 0.35,
          light: [0.5 + (1 - i / pairs) * 0.25, 1.1 - i * 0.2],
          rib: 0.88,
        });
      }
    }
  }
}

function microgreens(s: Soup, near: boolean) {
  // One cell of a sown mat: rows of little stems, each with a pair of seed leaves.
  const nx = near ? 6 : 4, nz = near ? 5 : 4;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const k = i * 7 + j * 3.3;
      const x = ((i + 0.5) / nx - 0.5) * 2 + (hash(k) - 0.5) * 0.3;
      const z = ((j + 0.5) / nz - 0.5) * 1.76 + (hash(k + 9) - 0.5) * 0.3;
      const y = 0.48 + hash(k + 4) * 0.22;
      const a = hash(k + 2) * 6.28;
      const light = 0.88 + hash(k + 6) * 0.22;
      const L = near ? 0.2 : 0.3;
      for (const t of [a, a + 2.7]) leaf(s, { a: t, from: [x, y, z], len: L, w: L * 0.5, rise: [0.7, -0.2], segs: 1, shape: () => 1, light: [light * 0.8, light * 1.1] });
      const st = (k: number): RGB => [k * 1.1, k, k * 0.95];
      s.tri(new Vector3(x - 0.025, 0, z), new Vector3(x + 0.025, 0, z), new Vector3(x, y, z), st(0.4), st(0.4), st(0.85));
    }
}

function strawberry(s: Soup, near: boolean) {
  const count = near ? 9 : 7;
  for (let i = 0; i < count; i++) {
    const j = hash(i * 2.3);
    const a = i * 2.4 + j * 0.4;
    const reach = 0.3 + (i % 3) * 0.24;
    const y = 1.2 - (i % 3) * 0.26 + j * 0.12;
    const x = Math.cos(a) * reach, z = Math.sin(a) * reach;
    // Petiole, then three broad toothed leaflets.
    const w = new Vector3(-Math.sin(a) * 0.025, 0, Math.cos(a) * 0.025);
    const foot = new Vector3(0, 0, 0), top = new Vector3(x, y, z);
    s.tri(foot.clone().add(w), foot.clone().sub(w), top, [0.5, 0.5, 0.4], [0.5, 0.5, 0.4], [0.9, 0.9, 0.6]);
    for (const t of [-1.25, 0, 1.25])
      leaf(s, {
        a: a + t,
        from: [x, y, z],
        len: 0.56 - Math.abs(t) * 0.05,
        w: 0.27,
        rise: [0.3, -0.55],
        segs: near ? 3 : 1,
        shape: (q) => (near ? (q < 0.1 ? 0.2 : q > 0.95 ? 0.4 : 1) : 0.55 + q * 0.4),
        cup: 0.22,
        light: [0.68, 1.06 - (i % 3) * 0.13],
        rib: 0.85,
      });
  }
}

const BUILD: Record<TowerCrop, (s: Soup, near: boolean) => void> = { LETTUCE: lettuce, KALE: kale, ARUGULA: arugula, BASIL: basil, MICROGREENS: microgreens, STRAWBERRY: strawberry };
const cache = new Map<string, BufferGeometry>();
export function cropGeometry(crop: TowerCrop, near: boolean) {
  const key = `${crop}${near ? 1 : 0}`;
  let g = cache.get(key);
  if (!g) {
    const s = new Soup();
    BUILD[crop](s, near);
    cache.set(key, (g = s.build()));
  }
  return g;
}

let berries: BufferGeometry | undefined;
/** What hangs over the tray's lip on a strawberry tower: a ripe berry, a paler one, and a white flower. Metres; +x points off the tray. */
export function berryGeometry() {
  if (berries) return berries;
  const s = new Soup();
  const green: RGB = [0.1, 0.27, 0.05];
  const berry = (x: number, y: number, z: number, r: number, top: RGB, tip: RGB) => {
    const N = 6;
    const ring = (h: number, k: number) => Array.from({ length: N }, (_, i) => new Vector3(x + Math.cos((i / N) * 6.283) * r * k, y - h * r, z + Math.sin((i / N) * 6.283) * r * k));
    const a = ring(0.1, 0.62), b = ring(0.75, 1), end = new Vector3(x, y - r * 2.3, z), cap = new Vector3(x, y + r * 0.35, z), star = ring(0.35, 1.12);
    for (let i = 0; i < N; i++) {
      const q = (i + 1) % N;
      s.tri(a[i], a[q], b[q], top, top, tip);
      s.tri(a[i], b[q], b[i], top, tip, tip);
      s.tri(b[i], b[q], end, tip, tip, tip);
      if (i % 2 === 0) s.tri(cap, star[i], a[q], green, green, green);
    }
    // The stalk back over the lip.
    s.tri(cap, new Vector3(x - 0.09, y + r + 0.07, z - 0.006), new Vector3(x - 0.09, y + r + 0.07, z + 0.006), green, green, green);
  };
  berry(0.03, -0.02, 0, 0.034, [0.62, 0.035, 0.03], [0.72, 0.03, 0.03]);
  berry(0.025, 0.0, 0.085, 0.026, [0.72, 0.5, 0.24], [0.7, 0.1, 0.06]);
  const c = new Vector3(0.0, 0.12, -0.09);
  const white: RGB = [0.95, 0.93, 0.9], yolk: RGB = [0.85, 0.55, 0.06];
  for (let i = 0; i < 5; i++) {
    const p = (k: number, r: number) => new Vector3(c.x + 0.012 + Math.cos(k * 1.2566) * r * 0.5, c.y + Math.sin(k * 1.2566) * r, c.z + Math.cos(k * 1.2566) * r);
    s.tri(c, p(i - 0.42, 0.036), p(i + 0.42, 0.036), yolk, white, white);
  }
  return (berries = s.build());
}

let canopy: BufferGeometry | undefined;
/**
 * The canopy as one lumpy slab (unit footprint, unit height). Close up it is the
 * shaded depth under the leaves and casts the crop's shadow; from the site view
 * it is the crop.
 */
export function canopyGeometry() {
  if (canopy) return canopy;
  const s = new Soup();
  const NX = 5, NZ = 9;
  const top: Vector3[][] = [], tint: RGB[][] = [];
  for (let i = 0; i <= NX; i++) {
    top.push([]);
    tint.push([]);
    for (let j = 0; j <= NZ; j++) {
      const edge = i === 0 || i === NX || j === 0 || j === NZ;
      const h = (edge ? 0.72 : 0.84) + hash(i * 13 + j * 7.7) * (edge ? 0.12 : 0.18);
      top[i].push(new Vector3(i / NX - 0.5 + (edge ? 0 : (hash(i + j * 9) - 0.5) * 0.09), h, j / NZ - 0.5 + (edge ? 0 : (hash(i * 3 + j) - 0.5) * 0.05)));
      const k = 0.72 + hash(i * 5 + j * 11) * 0.42;
      tint[i].push([k * 1.02, k, k * 0.9]);
    }
  }
  for (let i = 0; i < NX; i++)
    for (let j = 0; j < NZ; j++) {
      s.tri(top[i][j], top[i + 1][j], top[i + 1][j + 1], tint[i][j], tint[i + 1][j], tint[i + 1][j + 1]);
      s.tri(top[i][j], top[i + 1][j + 1], top[i][j + 1], tint[i][j], tint[i + 1][j + 1], tint[i][j + 1]);
    }
  // Skirt down to the tray, dark at the bottom.
  const low: RGB = [0.24, 0.26, 0.22];
  const rim: [number, number][] = [];
  for (let i = 0; i < NX; i++) rim.push([i, 0]);
  for (let j = 0; j < NZ; j++) rim.push([NX, j]);
  for (let i = NX; i > 0; i--) rim.push([i, NZ]);
  for (let j = NZ; j > 0; j--) rim.push([0, j]);
  rim.forEach(([i, j], k) => {
    const [i2, j2] = rim[(k + 1) % rim.length];
    const a = top[i][j], b = top[i2][j2];
    const a0 = new Vector3(a.x * 0.94, 0, a.z * 0.96), b0 = new Vector3(b.x * 0.94, 0, b.z * 0.96);
    const outward = new Vector3((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    const push = (p: Vector3, q: Vector3, r: Vector3, cp: RGB, cq: RGB, cr: RGB) => {
      // The skirt faces sideways, so its winding goes by which way is out, not up.
      n.crossVectors(ab.subVectors(q, p), ac.subVectors(r, p));
      const flip = n.dot(outward) < 0;
      const o = outward.clone().normalize();
      for (const [v, c] of (flip ? [[p, cp], [r, cr], [q, cq]] : [[p, cp], [q, cq], [r, cr]]) as [Vector3, RGB][]) {
        s.pos.push(v.x, v.y, v.z);
        s.nor.push(o.x * 0.9, 0.43, o.z * 0.9);
        s.col.push(...c);
      }
    };
    push(a0, b0, b, low, low, tint[i2][j2]);
    push(a0, b, a, low, tint[i2][j2], tint[i][j]);
  });
  return (canopy = s.build());
}
