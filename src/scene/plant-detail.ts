import { BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, ConeGeometry, Float32BufferAttribute, IcosahedronGeometry, TubeGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Close-up crop geometry: what a grower sees standing in the aisle of a
 * high-wire glasshouse. Drawn only when the camera is near (see Glasshouse's
 * LOD switch); from further out the merged bushes in plant-geometry.ts stand in.
 *
 * - Stem: laid along the gutter from its rockwool block (the crop is lowered as
 *   it grows), then straight up the twine to the head, with the twine running
 *   on to the high wire.
 * - Leaves: tomato is compound (a rachis with paired leaflets, folded along the
 *   midrib); cucumber is a broad, cupped, lobed blade on a long petiole. The
 *   bottom of the plant is de-leafed, so the ripest trusses hang in clear view.
 * - Fruit: one instance per fruit, so every truss shows its own ripeness
 *   spread (the fruit nearest the stem colours first).
 *
 * Every piece is in metres with y measured up from the gutter top; plants
 * scale y to their scanned head height. Vertex colours are a baked light ramp
 * that the per-instance (lens) colour multiplies over, as for the bushes.
 */

export const GUTTER_TOP = 0.56;
/** Nominal head height above the gutter the pieces are laid out for. */
export const DETAIL_H = 3.15 - GUTTER_TOP;
/** High wire height above the gutter (world 3.6 m). */
const WIRE = 3.6 - GUTTER_TOP;

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function paint(g: BufferGeometry, rgb: (p: Vector3) => [number, number, number]) {
  const pos = g.getAttribute("position") as BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const p = new Vector3();
  for (let k = 0; k < pos.count; k++) {
    const c = rgb(p.fromBufferAttribute(pos, k));
    colors.set(c, k * 3);
  }
  g.setAttribute("color", new BufferAttribute(colors, 3));
  if (g.getAttribute("uv")) g.deleteAttribute("uv");
  return g;
}

function tube(points: Vector3[], radius: number, segs: number, radial: number) {
  const g = new TubeGeometry(new CatmullRomCurve3(points), segs, radius, radial, false);
  return g.index ? g.toNonIndexed() : g;
}

const UP = new Vector3(0, 1, 0);

/** Triangle soup for leaves, with soft normals. */
class Soup {
  pos: number[] = [];
  col: number[] = [];
  tri(a: Vector3, b: Vector3, c: Vector3, ca: number, cb = ca, cc = ca) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    // Grey ramp, tinted a touch warm at the light end: the instance colour does the rest.
    for (const s of [ca, cb, cc]) this.col.push(s * 1.02, s, s * 0.92);
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    // Soft, bush-like light instead of hard facets: blend each leaflet's own normal
    // (turned to face up) with the direction out from the stem and the sky.
    const nor = g.getAttribute("normal") as BufferAttribute;
    const pos = g.getAttribute("position") as BufferAttribute;
    const n = new Vector3();
    const out = new Vector3();
    for (let k = 0; k < nor.count; k++) {
      n.fromBufferAttribute(nor, k);
      if (n.y < 0) n.negate();
      out.set(pos.getX(k), 0, pos.getZ(k));
      if (out.lengthSq() > 1e-6) out.normalize();
      n.multiplyScalar(0.4).addScaledVector(out, 0.45).addScaledVector(UP, 0.35).normalize();
      nor.setXYZ(k, n.x, n.y, n.z);
    }
    return g;
  }
}


/* ------------------------------------------------------------------ */
/* Stem + twine                                                        */
/* ------------------------------------------------------------------ */

const stems: Partial<Record<string, BufferGeometry>> = {};
export function stemGeometry(crop: "TOMATO" | "CUCUMBER"): BufferGeometry {
  const hit = stems[crop];
  if (hit) return hit;
  const r = crop === "TOMATO" ? 0.014 : 0.012;
  // Laid along the gutter from the block, then up.
  const path = [
    new Vector3(0, 0.13, -0.5),
    new Vector3(0, 0.14, -0.32),
    new Vector3(0.005, 0.2, -0.1),
    new Vector3(0.01, 0.42, -0.01),
    new Vector3(-0.015, 0.9, 0.01),
    new Vector3(0.015, 1.5, -0.01),
    new Vector3(-0.01, 2.1, 0.01),
    new Vector3(0, DETAIL_H - 0.02, 0),
  ];
  const stem = paint(tube(path, r, 28, 5), (p) => {
    const s = 0.62 + 0.38 * Math.min(1, p.y / DETAIL_H);
    // Older stem at the bottom is woodier and browner.
    const old = Math.max(0, 1 - p.y / 0.8);
    // Linear RGB: this mesh carries its own colour (no instance tint).
    return [s * (0.13 + old * 0.09), s * (0.25 - old * 0.08), s * (0.07 + old * 0.01)];
  });
  // Twine from the head up to the hook on the high wire: pale polypropylene.
  const twine = paint(tube([new Vector3(0, DETAIL_H - 0.5, 0.012), new Vector3(0, WIRE, 0.012)], 0.0055, 1, 3), () => [0.78, 0.78, 0.72]);
  const hook = paint(tube([new Vector3(0, WIRE - 0.06, 0.012), new Vector3(0, WIRE + 0.02, 0.012), new Vector3(0, WIRE + 0.02, -0.03)], 0.01, 3, 3), () => [0.3, 0.32, 0.36]);
  const g = mergeGeometries([stem, twine, hook], false);
  [stem, twine, hook].forEach((x) => x.dispose());
  g.computeBoundingSphere();
  stems[crop] = g;
  return g;
}

/* ------------------------------------------------------------------ */
/* Leaves                                                              */
/* ------------------------------------------------------------------ */

/** Lowest leaf, above the gutter: below it the plant is de-leafed. */
const LEAF_LOW = { TOMATO: 1.05, CUCUMBER: 0.95 };

/** One folded leaflet: midrib from b along u, half-width w across v; edges droop by `fold`. */
function leaflet(s: Soup, b: Vector3, u: Vector3, v: Vector3, len: number, w: number, fold: number, shade: number) {
  const at = (t: number, side: number, width: number) =>
    b.clone().addScaledVector(u, t * len).addScaledVector(v, side * width).addScaledVector(UP, side ? -fold : 0);
  const B = b.clone();
  const M = at(0.5, 0, 0);
  const T = at(1, 0, 0);
  const L1 = at(0.32, 1, w * 0.9);
  const L2 = at(0.7, 1, w * 0.75);
  const R1 = at(0.32, -1, w * 0.9);
  const R2 = at(0.7, -1, w * 0.75);
  const lo = shade * 0.82;
  const hi = shade * 1.04;
  s.tri(B, L1, M, lo, shade, shade);
  s.tri(L1, L2, M, shade, hi, shade);
  s.tri(L2, T, M, hi, hi, shade);
  s.tri(B, M, R1, lo, shade, shade);
  s.tri(R1, M, R2, shade, shade, hi);
  s.tri(R2, M, T, hi, shade, hi);
}

function tomatoLeaves(seed: number) {
  const s = new Soup();
  const rachises: BufferGeometry[] = [];
  const N = 20;
  const low = LEAF_LOW.TOMATO;
  for (let i = 0; i < N; i++) {
    const f = i / (N - 1);
    const y = low + f * (DETAIL_H - 0.08 - low);
    // Leaves splay into the aisles on both sides of the row, alternating up the stem.
    const side = i % 2 ? 0 : Math.PI;
    const th = side + (hash(seed + i * 3.1) - 0.5) * 1.9 + (i % 4 < 2 ? 0.3 : -0.3);
    const d = new Vector3(Math.cos(th), 0, Math.sin(th));
    const size = (f > 0.8 ? 0.55 + (1 - f) * 2 : 0.92 + hash(seed + i) * 0.16) * (1 - f * 0.12);
    const L = 0.68 * size;
    const lift = 0.16 - f * 0.08;
    const droop = 0.34 + (1 - f) * 0.12;
    const P = (t: number) => new Vector3(d.x * L * t, y + (lift * t - droop * t * t) * L * 1.6, d.z * L * t);
    const pts = [0, 0.25, 0.5, 0.75, 1].map(P);
    rachises.push(paint(tube(pts, 0.0045, 6, 3), () => [0.75, 0.82, 0.62]));
    const shade = 0.72 + 0.3 * f;
    const across = new Vector3().crossVectors(UP, d).normalize();
    // Three pairs of leaflets and a terminal one; leaflets get smaller toward the tip.
    for (const [t, k] of [[0.18, 0.7], [0.38, 1], [0.6, 0.95], [0.82, 0.8]] as const) {
      const base = P(t);
      const tangent = P(Math.min(1, t + 0.05)).sub(base).normalize();
      for (const sgn of [1, -1]) {
        const u = across.clone().multiplyScalar(sgn).addScaledVector(tangent, 0.75).normalize();
        u.y -= 0.25;
        u.normalize();
        const v = new Vector3().crossVectors(u, UP).normalize().multiplyScalar(sgn);
        leaflet(s, base, u, v, 0.24 * size * k, 0.1 * size * k, 0.024 * size, shade);
      }
    }
    // Small leaflets between the main pairs, as on a real tomato leaf: they fill the gaps.
    for (const t of [0.28, 0.5, 0.72]) {
      const base = P(t);
      const tangent = P(Math.min(1, t + 0.05)).sub(base).normalize();
      for (const sgn of [1, -1]) {
        const u = across.clone().multiplyScalar(sgn).addScaledVector(tangent, 0.4).normalize();
        u.y -= 0.15;
        u.normalize();
        const v = new Vector3().crossVectors(u, UP).normalize().multiplyScalar(sgn);
        leaflet(s, base, u, v, 0.1 * size, 0.045 * size, 0.01 * size, shade * 0.92);
      }
    }
    const tip = P(1);
    const tu = P(1).sub(P(0.92)).normalize();
    leaflet(s, tip, tu, new Vector3().crossVectors(tu, UP).normalize(), 0.22 * size, 0.09 * size, 0.02 * size, shade * 1.03);
  }
  const g = mergeGeometries([s.geometry(), ...rachises], false);
  rachises.forEach((r) => r.dispose());
  return g;
}

function cucumberLeaves(seed: number) {
  const s = new Soup();
  const petioles: BufferGeometry[] = [];
  const N = 16;
  const low = LEAF_LOW.CUCUMBER;
  const O = new Vector3();
  for (let i = 0; i < N; i++) {
    const f = i / (N - 1);
    const y = low + f * (DETAIL_H - 0.1 - low);
    const th = (i % 2 ? 0 : Math.PI) + (hash(seed + i * 5.3) - 0.5) * 1.2;
    const d = new Vector3(Math.cos(th), 0, Math.sin(th));
    const size = f > 0.85 ? 0.6 : 0.9 + hash(seed + i * 1.7) * 0.2;
    const petiole = 0.2 * size;
    const base = new Vector3(0, y, 0);
    const end = base.clone().addScaledVector(d, petiole).add(new Vector3(0, 0.09 * size, 0));
    petioles.push(paint(tube([base, base.clone().addScaledVector(d, petiole * 0.5).add(new Vector3(0, 0.07 * size, 0)), end], 0.006, 4, 3), () => [0.85, 0.95, 0.7]));
    // The blade faces up and out to the light, tipped down at its far edge.
    const R = 0.3 * size;
    const n = new Vector3().copy(UP).multiplyScalar(0.75).addScaledVector(d, 0.55).normalize();
    const a = d.clone().addScaledVector(n, -d.dot(n)).normalize();
    const b = new Vector3().crossVectors(n, a).normalize();
    const centre = end.clone().addScaledVector(a, R * 0.62);
    const shade = 0.74 + 0.28 * f;
    const K = 14;
    const rim: Vector3[] = [];
    const mid: Vector3[] = [];
    for (let k = 0; k < K; k++) {
      const ang = (k / K) * Math.PI * 2;
      // Five shallow, pointed lobes; the notch at the petiole.
      const lobe = 0.74 + 0.26 * Math.pow(Math.abs(Math.cos(ang * 2.5)), 0.6);
      const notch = 1 - 0.35 * Math.max(0, Math.cos(ang - Math.PI)) ** 8;
      const r = R * lobe * notch;
      const dir = O.copy(a).multiplyScalar(Math.cos(ang)).addScaledVector(b, Math.sin(ang));
      // Cupped: the rim curls down, the middle ring sits between.
      rim.push(centre.clone().addScaledVector(dir, r).addScaledVector(n, -0.05 * size));
      mid.push(centre.clone().addScaledVector(dir, r * 0.5).addScaledVector(n, -0.012 * size));
    }
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      s.tri(centre, mid[k], mid[k2], shade * 0.95);
      s.tri(mid[k], rim[k], rim[k2], shade, shade * 1.05, shade * 1.05);
      s.tri(mid[k], rim[k2], mid[k2], shade, shade * 1.05, shade);
    }
  }
  const g = mergeGeometries([s.geometry(), ...petioles], false);
  petioles.forEach((p) => p.dispose());
  return g;
}

const leafCache: Partial<Record<string, BufferGeometry>> = {};
/** A few leaf arrangements per crop, so neighbouring plants never repeat. */
export const LEAF_VARIANTS = 3;
export function leafGeometry(crop: "TOMATO" | "CUCUMBER", variant: number): BufferGeometry {
  const key = `${crop}-${variant}`;
  const hit = leafCache[key];
  if (hit) return hit;
  const g = crop === "TOMATO" ? tomatoLeaves(variant * 31.7) : cucumberLeaves(variant * 17.3);
  g.computeBoundingSphere();
  leafCache[key] = g;
  return g;
}

/* ------------------------------------------------------------------ */
/* Trusses and fruit                                                   */
/* ------------------------------------------------------------------ */

/**
 * Tomato truss stalk in truss space: leaves the stem at the origin heading +x,
 * arches out and down. FRUIT_SLOTS are where each fruit hangs off it, nearest
 * the stem first (that one ripens first).
 */
const STALK = [new Vector3(0, 0, 0), new Vector3(0.05, 0.015, 0), new Vector3(0.1, -0.005, 0), new Vector3(0.15, -0.05, 0), new Vector3(0.18, -0.1, 0)];
export const FRUIT_SLOTS: [number, number, number][] = [
  [0.07, -0.035, 0.022],
  [0.1, -0.05, -0.026],
  [0.13, -0.07, 0.024],
  [0.155, -0.1, -0.022],
  [0.172, -0.135, 0.016],
  [0.18, -0.17, -0.01],
];

let stalk: BufferGeometry | undefined;
export function trussStalkGeometry(): BufferGeometry {
  if (stalk) return stalk;
  stalk = paint(tube(STALK, 0.006, 8, 3), () => [0.14, 0.27, 0.07]);
  stalk.computeBoundingSphere();
  return stalk;
}

let tomato: BufferGeometry | undefined;
/** One tomato, unit radius, slightly flattened. White: the instance colour is its ripeness. */
export function tomatoGeometry(): BufferGeometry {
  if (tomato) return tomato;
  // 20 triangles with smooth normals: even fully zoomed in a fruit is ~10 px across.
  const g = new IcosahedronGeometry(1, 0);
  g.scale(1, 0.84, 1);
  g.deleteAttribute("uv");
  tomato = g;
  return g;
}

let sepals: BufferGeometry | undefined;
/** The green star of sepals on top of a tomato, in the fruit's unit space. */
export function sepalGeometry(): BufferGeometry {
  if (sepals) return sepals;
  const g = new ConeGeometry(0.62, 0.3, 5, 1);
  g.translate(0, 0.86, 0);
  g.deleteAttribute("uv");
  sepals = g;
  return g;
}

let cucumber: BufferGeometry | undefined;
/** One cucumber, hanging: unit length along -y from its stalk end at the origin. */
export function cucumberGeometry(): BufferGeometry {
  if (cucumber) return cucumber;
  const g = new CapsuleGeometry(0.1, 0.8, 2, 7);
  g.translate(0, -0.5, 0);
  // A gentle curve, and narrower at the neck.
  const pos = g.getAttribute("position") as BufferAttribute;
  for (let k = 0; k < pos.count; k++) {
    const y = pos.getY(k);
    const t = -y; // 0 at the stalk, 1 at the tip
    const neck = t < 0.25 ? 0.7 + 1.2 * t : 1;
    pos.setX(k, pos.getX(k) * neck + 0.05 * t * t);
    pos.setZ(k, pos.getZ(k) * neck);
  }
  g.computeVertexNormals();
  g.deleteAttribute("uv");
  cucumber = g;
  return g;
}

let blossom: BufferGeometry | undefined;
/** A yellow cucumber flower at the tip of a young fruit, in the fruit's unit space. */
export function blossomGeometry(): BufferGeometry {
  if (blossom) return blossom;
  const g = new ConeGeometry(0.11, 0.08, 5, 1, true);
  g.rotateX(Math.PI);
  g.translate(0.05, -1.02, 0);
  g.deleteAttribute("uv");
  blossom = g;
  return g;
}
