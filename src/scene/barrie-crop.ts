import { BufferGeometry, Color, Float32BufferAttribute, Vector3 } from "three";
import { CROP, type Crop } from "@/barrie/sim";

/**
 * Leafy greens as they grow out of a vertical tower: a rosette of layered
 * leaves that leaves the slot heading out (+z) and turns up to the light (+y).
 * Unit size: 1 is roughly the head's radius. Every variety has its own leaf
 * shape and habit, and three levels of detail.
 */

type Whorl = {
  n: number;
  /** Angle of the leaf from the plant's axis where it starts, and how much it bends outward (+) or in (-) along its length. */
  pitch: number;
  curl: number;
  len: number;
  wide: number;
  /** Where on the stem it sits. */
  lift?: number;
};

interface Habit {
  /** How far the axis turns up from straight out of the slot. */
  up: number;
  whorls: Whorl[];
  /** Half width along the leaf, 0..1 at t 0..1. */
  shape: (t: number, i: number) => number;
  /** Edge ruffle, and how deeply the blade folds along its rib. */
  frill: number;
  fold: number;
  /** Colours: heart, blade and leaf tip. */
  tones: (c: { leaf: string; leaf2: string }) => [string, string, string];
}

const round = (t: number) => Math.sin(Math.PI * Math.pow(t, 0.72)) ** 0.75;
const strap = (t: number) => Math.sin(Math.PI * Math.pow(t, 0.62)) ** 0.6;
const lobed = (t: number, i: number) => Math.sin(Math.PI * Math.pow(t, 0.55)) ** 0.6 * (i % 2 ? 1 : 0.62);

const oak = (red: boolean): Habit => ({
  up: 0.5,
  whorls: [
    { n: 6, pitch: 1.2, curl: 0.55, len: 1.05, wide: 0.34 },
    { n: 6, pitch: 0.8, curl: 0.5, len: 0.95, wide: 0.32 },
    { n: 4, pitch: 0.35, curl: 0.5, len: 0.72, wide: 0.27 },
  ],
  shape: lobed,
  frill: 0.42,
  fold: 0.3,
  tones: (c) => (red ? ["#86a552", "#673540", "#7d3a48"] : ["#cfe6a0", c.leaf, c.leaf2]),
});

const HABIT: Record<Crop, Habit> = {
  Butterhead: {
    up: 0.45,
    whorls: [
      { n: 6, pitch: 1.25, curl: -0.1, len: 0.98, wide: 0.5 },
      { n: 5, pitch: 0.85, curl: -0.4, len: 0.86, wide: 0.46 },
      { n: 4, pitch: 0.45, curl: -0.7, len: 0.7, wide: 0.4 },
    ],
    shape: round,
    frill: 0.16,
    fold: 0.34,
    tones: (c) => ["#d9edae", c.leaf, c.leaf2],
  },
  "Green oakleaf": oak(false),
  "Red oakleaf": oak(true),
  Romaine: {
    up: 1.1,
    whorls: [
      { n: 6, pitch: 0.95, curl: 0.05, len: 1.15, wide: 0.34 },
      { n: 5, pitch: 0.55, curl: -0.1, len: 1.12, wide: 0.32 },
      { n: 4, pitch: 0.22, curl: -0.12, len: 0.95, wide: 0.27 },
    ],
    shape: strap,
    frill: 0.2,
    fold: 0.5,
    tones: (c) => ["#d7e8a8", c.leaf, c.leaf2],
  },
  "Genovese basil": {
    up: 1.3,
    whorls: [
      { n: 4, pitch: 1.35, curl: 0.35, len: 0.72, wide: 0.27, lift: 0.1 },
      { n: 4, pitch: 1.2, curl: 0.4, len: 0.66, wide: 0.27, lift: 0.42 },
      { n: 4, pitch: 1.05, curl: 0.4, len: 0.52, wide: 0.22, lift: 0.74 },
      { n: 4, pitch: 0.6, curl: 0.2, len: 0.3, wide: 0.13, lift: 0.95 },
    ],
    shape: round,
    frill: 0,
    fold: -0.42,
    tones: (c) => ["#79b55a", c.leaf, c.leaf2],
  },
  "Lacinato kale": {
    up: 0.75,
    whorls: [
      { n: 6, pitch: 0.95, curl: 1.0, len: 1.28, wide: 0.19 },
      { n: 5, pitch: 0.6, curl: 0.9, len: 1.2, wide: 0.18 },
      { n: 4, pitch: 0.25, curl: 0.6, len: 0.9, wide: 0.14 },
    ],
    shape: strap,
    frill: 0.5,
    fold: -0.35,
    tones: (c) => ["#9db98a", c.leaf, c.leaf2],
  },
  Arugula: {
    up: 0.7,
    whorls: [
      { n: 6, pitch: 1.05, curl: 0.5, len: 1.08, wide: 0.2 },
      { n: 6, pitch: 0.7, curl: 0.45, len: 1.05, wide: 0.19 },
      { n: 4, pitch: 0.3, curl: 0.3, len: 0.8, wide: 0.16 },
    ],
    shape: (t, i) => Math.pow(t, 0.8) * Math.sin(Math.PI * Math.min(1, t * 0.5 + 0.5)) ** 0.5 * (i % 2 ? 1.25 : 0.7),
    frill: 0.2,
    fold: 0.2,
    tones: (c) => ["#bcd88a", c.leaf, c.leaf2],
  },
};

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Leaf rows, and the share of the leaves drawn, from far to close. */
const LEVEL = [
  { rows: 2, share: 0.72, wide: 1.32 },
  { rows: 3, share: 0.86, wide: 1.14 },
  { rows: 4, share: 0.86, wide: 1.1 },
];

const cache = new Map<string, BufferGeometry>();

export function headGeometry(crop: Crop, level: number): BufferGeometry {
  const key = `${crop}|${level}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const h = HABIT[crop], L = LEVEL[level];
  const [heart, blade, tip] = h.tones(CROP[crop]).map((c) => new Color(c));
  const A = new Vector3(0, h.up, 1).normalize();
  const B = new Vector3(1, 0, 0);
  const D = new Vector3().crossVectors(A, B);
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const R = new Vector3(), T = new Vector3(), N = new Vector3(), W = new Vector3(), p = new Vector3(), q = new Vector3(), n = new Vector3(), c = new Color();
  let leafNo = 0;
  h.whorls.forEach((w, wi) => {
    const count = Math.max(2, Math.round(w.n * L.share));
    const inner = wi / (h.whorls.length - 1);
    for (let k = 0; k < count; k++) {
      const id = leafNo++;
      const az = ((k + wi * 0.5) / count) * Math.PI * 2 + (hash(id) - 0.5) * 0.5;
      const len = w.len * (0.9 + 0.2 * hash(id + 7));
      const wide = w.wide * L.wide * (0.92 + 0.16 * hash(id + 13));
      R.copy(B).multiplyScalar(Math.cos(az)).addScaledVector(D, Math.sin(az));
      W.crossVectors(A, R).normalize();
      p.copy(A).multiplyScalar(w.lift ?? inner * 0.12);
      const first = pos.length / 3;
      const put = (at: Vector3, side: number, t: number) => {
        pos.push(at.x, at.y, at.z);
        // The leaf's own upper face, rounded toward the head's outside so the plant reads as one lit mass.
        n.copy(N).multiplyScalar(0.8).addScaledVector(A, 0.18).addScaledVector(W, side * -0.3 * Math.sign(h.fold || 1));
        q.copy(at).normalize();
        n.addScaledVector(q, 0.24).normalize();
        nor.push(n.x, n.y, n.z);
        // Pale at the heart, darker down in the whorls, lightest at the rim.
        const tone = Math.min(1, t * 1.5 + (1 - inner) * 0.35);
        c.copy(heart).lerp(blade, tone);
        c.lerp(tip, Math.max(0, t - 0.45) * 1.3 * (side ? 1 : 0.55));
        const shade = (0.24 + 0.8 * Math.min(1, at.length() / 0.85) ** 1.3) * (side ? 1.08 : 0.82) * (0.92 + 0.16 * hash(id + 31));
        col.push(c.r * shade, c.g * shade, c.b * shade);
      };
      const rows = L.rows;
      for (let i = 0; i <= rows; i++) {
        const t = i / rows;
        const ph = w.pitch + w.curl * t;
        T.copy(A).multiplyScalar(Math.cos(ph)).addScaledVector(R, Math.sin(ph));
        N.copy(A).multiplyScalar(Math.sin(ph)).addScaledVector(R, -Math.cos(ph));
        if (i) p.addScaledVector(T, len / rows);
        if (i === 0 || i === rows) {
          put(p, 0, t);
          continue;
        }
        const hw = wide * h.shape(t, i);
        for (const side of [0, -1, 1]) {
          const ruffle = level === 0 ? 0 : h.frill * hw * ((i + (side > 0 ? 1 : 0)) % 2 ? 1 : -1);
          q.copy(p);
          if (side) q.addScaledVector(W, side * hw).addScaledVector(N, h.fold * hw + ruffle);
          put(q.clone(), side, t);
        }
      }
      const row = (i: number) => first + 1 + (i - 1) * 3;
      const last = first + 1 + (rows - 1) * 3;
      idx.push(first, row(1) + 1, row(1), first, row(1), row(1) + 2);
      for (let i = 1; i < rows - 1; i++) {
        const a = row(i), b = row(i + 1);
        idx.push(a, a + 1, b + 1, a, b + 1, b, a, b, b + 2, a, b + 2, a + 2);
      }
      const e = row(rows - 1);
      idx.push(e, e + 1, last, e, last, e + 2);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}
