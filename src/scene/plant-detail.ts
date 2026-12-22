import { BufferGeometry, CatmullRomCurve3, Vector3 } from "three";
import { Builder, type Crop, type Level } from "./plant-geometry";

export { GUTTER_TOP } from "./plant-geometry";

/**
 * Fruit and trusses. One instance per fruit at every zoom, so each truss shows
 * its own spread of ripeness (the fruit nearest the stem colours first). Fruit
 * is modelled white: the instance colour is its ripeness, or the lens.
 *
 * `aLeaf` is shared with the foliage shader: x 1 = keeps its own colour (calyx,
 * stalk), y how much of the green shoulder shows here, z light let through.
 */

/** A tomato truss in truss space: leaves the stem at the origin heading +x, arches out and hangs. */
const RACHIS = new CatmullRomCurve3([
  new Vector3(0, 0, 0),
  new Vector3(0.075, 0.018, 0),
  new Vector3(0.15, -0.012, 0),
  new Vector3(0.21, -0.095, 0),
  new Vector3(0.238, -0.21, 0),
]);
/** Where each fruit hangs, alternating either side of the truss, nearest the stem first. */
export const FRUIT_SLOTS: Vector3[] = [0.3, 0.43, 0.56, 0.69, 0.83, 0.97].map((t, k) => RACHIS.getPoint(t).add(new Vector3(0, -0.062, k % 2 ? -0.044 : 0.044)));

let stalk: BufferGeometry | undefined;
export function trussStalkGeometry(): BufferGeometry {
  if (stalk) return stalk;
  const b = new Builder();
  b.tube(RACHIS.getPoints(6), (t) => 0.0068 - t * 0.0025, 4, () => [0.17, 0.3, 0.07], () => [1, 0, 0, 0]);
  return (stalk = b.geometry());
}

/** A surface of revolution about y, pole to pole. */
function lathe(b: Builder, seg: number, rings: number, at: (t: number, a: number) => Vector3, normal: (p: Vector3, t: number, a: number) => Vector3, look: (t: number, j: number) => [[number, number, number], [number, number, number, number]]) {
  const first = b.pos.length / 3;
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j < seg; j++) {
      const t = i / rings;
      const a = ((j + (i % 2) * 0.5) / seg) * Math.PI * 2;
      const p = at(t, a);
      b.v(p, normal(p, t, a), ...look(t, j));
      if (!i) continue;
      const o = first + (i - 1) * seg;
      const j2 = (j + 1) % seg;
      const [x0, x1, x2, x3] = [o + j, o + j2, o + seg + j, o + seg + j2];
      // The rings at the poles have no width, so triangles along them are left out.
      if (i > 1) b.tri(x0, x1, i % 2 ? x2 : x3);
      if (i < rings) b.tri(i % 2 ? x1 : x0, x3, x2);
    }
}

const cache = new Map<string, BufferGeometry>();
export type FruitLevel = Level | 3;

/**
 * Tomato, unit radius: a slightly flattened, faintly ribbed ball with a
 * dimple, a green star of sepals and the knuckled stalk up to its truss.
 */
function tomatoFruit(level: FruitLevel): BufferGeometry {
  const b = new Builder();
  const seg = [4, 6, 7, 12][level];
  const rings = [2, 3, 4, 7][level];
  lathe(
    b,
    seg,
    rings,
    (t, a) => {
      const th = t * Math.PI;
      const rib = level > 1 ? 1 + 0.035 * Math.cos(a * 5) * Math.sin(th) : 1.08;
      const dimple = Math.max(0, 1 - th / 0.6) ** 2 * 0.16;
      return new Vector3(Math.sin(th) * Math.cos(a) * rib, Math.cos(th) * 0.86 - dimple, Math.sin(th) * Math.sin(a) * rib);
    },
    (_, t, a) => new Vector3(Math.sin(t * Math.PI) * Math.cos(a), Math.cos(t * Math.PI) * 1.15, Math.sin(t * Math.PI) * Math.sin(a)).normalize(),
    (t) => [[1, 1, 1], [0, Math.max(0, 1 - t / 0.42), 0.35, 0]],
  );
  if (level === 0) return b.geometry();
  const green: [number, number, number] = [0.1, 0.24, 0.045];
  const own: [number, number, number, number] = [1, 0, 0.4, 0];
  const n = new Vector3(0, 1, 0);
  const C = b.v(new Vector3(0, 0.84, 0), n, [0.07, 0.17, 0.03], own);
  for (let j = 0; j < 5; j++) {
    const p = (da: number, r: number, y: number) => new Vector3(Math.cos(((j + da) / 5) * Math.PI * 2) * r, y, Math.sin(((j + da) / 5) * Math.PI * 2) * r);
    const A = b.v(p(-0.3, 0.34, 0.86), n, green, own);
    const B = b.v(p(0.3, 0.34, 0.86), n, green, own);
    const T = b.v(p(0.08, 0.86, level > 1 ? 0.78 : 0.7), n, [0.16, 0.34, 0.07], own);
    b.tri(C, A, B, A, T, B);
  }
  // Up and in to the truss (instances mirror z so this always leans to the middle).
  if (level > 2) b.tube([new Vector3(0, 0.82, 0), new Vector3(0, 1.15, -0.25), new Vector3(0, 1.4, -0.85)], (t) => 0.075 + (t === 0.5 ? 0.03 : 0), 3, () => [0.15, 0.29, 0.07], () => own);
  return b.geometry();
}

/** Cucumber, hanging from the origin, unit length along -y: long, gently curved and ribbed, with a short neck. */
function cucumberFruit(level: FruitLevel): BufferGeometry {
  const b = new Builder();
  const seg = [4, 6, 10, 16][level];
  const rings = [3, 5, 8, 10][level];
  const R = [0.11, 0.1, 0.092, 0.092][level];
  const bow = (t: number) => 0.07 * Math.sin(t * Math.PI * 0.9);
  lathe(
    b,
    seg,
    rings,
    (t, a) => {
      const s = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
      const r = R * Math.min(1, Math.sin(Math.PI * Math.min(1, s * 0.9 + 0.1 * t)) ** 0.42) * (s < 0.22 ? 0.62 + s * 1.72 : 1);
      const rib = level > 1 ? 1 + 0.05 * Math.cos(a * (seg / 2)) : 1;
      return new Vector3(Math.cos(a) * r * rib + bow(s), -s, Math.sin(a) * r * rib);
    },
    (_, t, a) => new Vector3(Math.cos(a), t < 0.15 ? 0.6 : t > 0.88 ? -0.9 : 0, Math.sin(a)).normalize(),
    (t, j) => {
      // Darker toward the neck, paler at the blossom end, with a light line down every other rib.
      const s = (0.92 + 0.28 * t) * (level > 1 ? (j % 2 ? 1.12 : 0.88) : 1);
      return [[s * (1 + 0.2 * t), s * (1 + 0.06 * t), s], [0, 0, 0.12, 0]];
    },
  );
  if (level > 1) b.tube([new Vector3(0, 0.12, 0), new Vector3(0, -0.02, 0)], () => 0.022, 4, () => [0.14, 0.28, 0.06], () => [1, 0, 0, 0]);
  return b.geometry();
}

export function fruitGeometry(crop: Crop, level: FruitLevel): BufferGeometry {
  const key = `${crop}${level}`;
  let g = cache.get(key);
  if (!g) cache.set(key, (g = crop === "TOMATO" ? tomatoFruit(level) : cucumberFruit(level)));
  return g;
}
