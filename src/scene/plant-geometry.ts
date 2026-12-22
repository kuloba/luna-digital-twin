import { BufferGeometry, Float32BufferAttribute, Sphere, Vector3 } from "three";

/** Kept for Glasshouse.tsx, which still asks: the pre-close-up crop is gone. */
export const LEGACY: boolean = false;

/**
 * Foliage for the glasshouse: one mesh per plant, instanced per compartment.
 *
 * A plant is a dark, leafy core (it keeps the bush full and casts the shadow)
 * wrapped in layers of real leaves on a leaning stem. The same leaves, in the
 * same places, are built at three levels of tessellation, so a level change
 * only redraws each leaf with more or fewer triangles and nothing jumps:
 *
 *   0 site   one folded blade per leaf
 *   1 house  separate leaflets (tomato) or a lobed fan (cucumber)
 *   2 aisle  folded, curled leaflets; cupped, veined blades; stem and twine
 *
 * Normals lean out from the plant's axis so the bush lights as one soft mass,
 * with enough of each leaf's own angle left in to tell the leaves apart.
 *
 * The index buffer is [shadow-only fronds][core][everything else]: the shadow
 * pass draws the first two parts and the picture draws the last two, by moving
 * the draw range (see Crop.tsx), so leaves in close-up cost nothing in shadow.
 *
 * `aLeaf` per vertex: x 1 = keeps its own colour (stem, flowers), 0 = takes the
 * plant's; y how freely it moves (0 stem, 1 leaf tip); z how much light passes
 * through; w a number per leaf (phase), or 10 + n for the plant's nth flower.
 *
 * `aFace` is the leaf's own normal, for light coming through from behind.
 *
 * Metres, with y up from the gutter top; instances scale y to the scanned head.
 */
export type Crop = "TOMATO" | "CUCUMBER";
export type Level = 0 | 1 | 2;

export const GUTTER_TOP = 0.56;
/** Nominal head height above the gutter the plant is laid out for. */
export const DETAIL_H = 3.15 - GUTTER_TOP;
/** High wire above the gutter (world 3.6 m). */
const WIRE = 3.6 - GUTTER_TOP;
/** Lowest leaf: below it the plant is de-leafed and the ripe trusses hang free. */
const LEAF_LOW = { TOMATO: 1.02, CUCUMBER: 0.94 };
/** The most open flowers a scan reports at one head. */
const FLOWERS_MAX = 6;

const UP = new Vector3(0, 1, 0);
type RGB = [number, number, number];
type Leaf = [number, number, number, number];

export function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
const mix = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));

/** Indexed mesh builder with its own normals. */
export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  leaf: number[] = [];
  face: number[] = [];
  idx: number[] = [];
  /** `face` is the leaf's own normal, where the lighting normal `n` has been softened toward the bush. */
  v(p: Vector3, n: Vector3, c: RGB, l: Leaf, face = n) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(...c);
    this.leaf.push(...l);
    this.face.push(face.x, face.y, face.z);
    return this.pos.length / 3 - 1;
  }
  tri(...i: number[]) {
    this.idx.push(...i);
  }
  /** A round tube through points; `c` colours it along its length. */
  tube(pts: Vector3[], r: (t: number) => number, sides: number, c: (t: number) => RGB, l: (t: number) => Leaf) {
    const d = new Vector3();
    const a = new Vector3();
    const b = new Vector3();
    const n = new Vector3();
    let prev = 0;
    pts.forEach((p, i) => {
      const t = i / (pts.length - 1);
      d.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      a.set(1, 0, 0);
      if (Math.abs(d.x) > 0.8) a.set(0, 0, 1);
      a.addScaledVector(d, -a.dot(d)).normalize();
      b.crossVectors(d, a);
      const first = this.pos.length / 3;
      for (let k = 0; k < sides; k++) {
        const an = (k / sides) * Math.PI * 2;
        n.copy(a).multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an));
        this.v(p.clone().addScaledVector(n, r(t)), n, c(t), l(t));
      }
      if (i) for (let k = 0; k < sides; k++) {
        const k2 = (k + 1) % sides;
        this.tri(prev + k, first + k, prev + k2, prev + k2, first + k, first + k2);
      }
      prev = first;
    });
  }
  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new Float32BufferAttribute(this.col, 3));
    g.setAttribute("aLeaf", new Float32BufferAttribute(this.leaf, 4));
    g.setAttribute("aFace", new Float32BufferAttribute(this.face, 3));
    g.setIndex(this.idx);
    g.boundingSphere = new Sphere(new Vector3(0, 1.3, 0), 2);
    return g;
  }
}

/** Where the stem runs, along the row, at a height above the gutter: it leaves its block and leans up to the wire. */
export const stemZ = (y: number) => {
  const t = Math.max(0, 1 - y / 1.25);
  return -0.5 * t * t * t;
};

/* Light baked into the leaves ---------------------------------------- */

/** Dark and cool deep inside and low down, lighter and yellower at the tips and in the young growth of the head. */
function leafTone(p: Vector3, young: number, tint: number, k = 1): RGB {
  const out = Math.hypot(p.x / 0.5, (p.z - stemZ(p.y) * 0.5) / 0.6);
  const depth = mix(0.36, 1, (out - 0.2) / 0.7);
  const high = mix(0.68, 1.06, (p.y - 0.7) / 1.7);
  const s = Math.max(depth * high, young * 0.8) * k;
  const warm = 0.16 * (depth - 0.5) + 0.34 * young + tint;
  return [s * (1 + warm), s * (1.02 + 0.12 * young), s * (0.94 - warm * 0.55)];
}

const soft = new Vector3();
/** A leaf's own normal, turned to the sky and leaned toward the outside of the bush. */
function leafNormal(own: Vector3, p: Vector3, k: number, to: Vector3) {
  soft.set(p.x, 0, p.z * 0.8);
  if (soft.lengthSq() > 1e-6) soft.normalize();
  soft.y = 0.45 + Math.max(0, p.y - DETAIL_H + 0.5);
  soft.normalize();
  to.copy(own);
  if (to.dot(soft) < 0) to.negate();
  return to.multiplyScalar(k).addScaledVector(soft, 1 - k).normalize();
}

/* Core --------------------------------------------------------------- */

/** The bush's deep interior: an uneven column, mostly hidden, that closes the gaps between leaves. */
function core(b: Builder, crop: Crop, level: Level) {
  const sides = level === 0 ? 6 : 8;
  const rings = level === 0 ? 5 : 7;
  const y0 = LEAF_LOW[crop] + 0.04;
  const y1 = DETAIL_H - (level === 0 ? 0.14 : 0.34);
  const n = new Vector3();
  const p = new Vector3();
  // Few leaves from far away: a fuller, lighter core stands in for the rest.
  const k = [0.48, 0.34, 0.3][level];
  const r0 = [0.32, 0.24, 0.2][level];
  const first = b.pos.length / 3;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const y = y0 + (y1 - y0) * t;
    const body = Math.sin(Math.PI * Math.min(1, 0.02 + t * 0.9)) ** 0.7 * (1 - 0.45 * t * t);
    for (let j = 0; j < sides; j++) {
      const a = ((j + (i % 2) * 0.5) / sides) * Math.PI * 2;
      const r = r0 * body * (0.78 + 0.44 * hash(i * 9.1 + j * 3.7));
      p.set(Math.cos(a) * r, y + (hash(i + j * 5.3) - 0.5) * 0.1, Math.sin(a) * r * 1.3 + stemZ(y));
      n.set(Math.cos(a), 0.35 + t * 0.4, Math.sin(a)).normalize();
      const s = k * (0.7 + 0.45 * t);
      b.v(p, n, [s * 0.95, s, s * 0.9], [0, 0.25, 0, hash(j)]);
      if (i) {
        const o = first + (i - 1) * sides;
        const j2 = (j + 1) % sides;
        const [x0, x1, x2, x3] = [o + j, o + j2, o + sides + j, o + sides + j2];
        if (i % 2) b.tri(x0, x2, x1, x1, x2, x3);
        else b.tri(x0, x2, x3, x0, x3, x1);
      }
    }
  }
  const top = b.v(p.set(0, y1 + 0.1, 0), UP, [k * 1.1, k * 1.15, k], [0, 0.25, 0, 0]);
  const last = first + rings * sides;
  for (let j = 0; j < sides; j++) b.tri(last + j, top, last + ((j + 1) % sides));
}

/* Leaves ------------------------------------------------------------- */

interface Blade {
  /** Base, direction, across, normal (unit). */
  b: Vector3;
  u: Vector3;
  v: Vector3;
  n: Vector3;
  len: number;
  half: number;
  /** How far the tip curls down, as a share of the length. */
  curl: number;
}

/** One leaflet: folded along its midrib, curled at the tip and, close up, notched into lobes. 10 triangles close up, 2 further out. */
function leaflet(b: Builder, l: Blade, young: number, tint: number, phase: number, flex: [number, number], fine: boolean, tone = 1, thin = 0.9) {
  const { len, half, curl } = l;
  const at = (t: number, side: number) => {
    // Edges stand up from the midrib near the base and roll down toward the tip.
    const lift = side ? half * (0.32 - 0.7 * t) : 0;
    return l.b.clone().addScaledVector(l.u, t * len).addScaledVector(l.v, side * half).addScaledVector(l.n, lift - curl * len * t * t);
  };
  const own = new Vector3();
  const n = new Vector3();
  const put = (t: number, side: number, k: number) => {
    const p = at(t, side);
    own.copy(l.n).addScaledVector(l.v, -Math.sign(side) * (0.75 - 1.3 * t)).addScaledVector(l.u, curl * 2 * t).normalize();
    const [r, g, bl] = leafTone(p, young, tint, k * tone);
    return b.v(p, leafNormal(own, p, 0.55, n), [r, g, bl], [0, mix(flex[0], flex[1], t), thin, phase], own);
  };
  if (!fine) {
    const B = put(0, 0, 0.82);
    const L = put(0.42, 1, 1);
    const R = put(0.42, -1, 0.94);
    const T = put(1, 0, 1.12);
    b.tri(B, L, T, B, T, R);
    return;
  }
  const B = put(0, 0, 0.72);
  const M1 = put(0.34, 0, 0.84);
  const M2 = put(0.68, 0, 0.92);
  const T = put(1, 0, 1.16);
  for (const e of [1, -1]) {
    // The two edges are never quite the same.
    const o = e > 0 ? 0 : 0.05;
    const A = put(0.2 + o, e, 1.0);
    const N = put(0.42 + o, e * 0.66, 0.94);
    const D = put(0.56 + o, e * 0.86, 1.1);
    b.tri(B, A, M1, A, N, M1, M1, N, M2, N, D, M2, D, T, M2);
  }
}

/**
 * The inner layer: older leaves hanging close around the core like shingles,
 * in the shade of the outer ones. They keep the bush full from every side
 * without its middle ever reading as a solid shape.
 */
// Two triangles each at every level: they are only ever glimpsed.
function innerLeaves(b: Builder, crop: Crop, level: Level) {
  if (level === 0) return;
  const cuke = crop === "CUCUMBER";
  const N = cuke ? 34 : 66;
  const p = new Vector3();
  for (let i = 0; i < N; i++) {
    const f = (i + 0.5) / N;
    const y = mix(LEAF_LOW[crop] + 0.1, DETAIL_H - 0.12, f);
    const th = i * 2.39996 + hash(i * 3.7) * 0.8;
    const r = (0.2 + hash(i * 1.9) * 0.13) * (1 - 0.45 * Math.max(0, (f - 0.8) / 0.2));
    const d = new Vector3(Math.cos(th), 0, Math.sin(th));
    p.set(d.x * r, y, d.z * r * 1.35 + stemZ(y));
    // Hanging: down, a little out, and swung to one side.
    const u = d.clone().multiplyScalar(0.55 + hash(i * 5.1) * 0.5).addScaledVector(UP, -0.95);
    u.x += (hash(i * 6.7) - 0.5) * 1.1 * d.z;
    u.z -= (hash(i * 6.7) - 0.5) * 1.1 * d.x;
    u.normalize();
    const size = 0.8 + hash(i * 2.3) * 0.45;
    const blade = bladeAt(p.clone(), u, d, (hash(i * 4.9) - 0.5) * 0.9, (cuke ? 0.32 : 0.22) * size, (cuke ? 0.14 : 0.072) * size, 0.2);
    // Turned so the blade faces out from the stem.
    leaflet(b, blade, 0, (hash(i * 8.8) - 0.5) * 0.16, hash(i * 7.1), [0.1, 0.4], false, 0.7, 0.4);
  }
}

/** Pairs of leaflets along a tomato leaf: position, length, half width; then the big end one. */
const PAIRS = [
  [0.3, 0.13, 0.038],
  [0.54, 0.19, 0.055],
  [0.8, 0.18, 0.053],
] as const;

interface Frond {
  P: (t: number) => Vector3;
  L: number;
  size: number;
  young: number;
  tint: number;
  phase: number;
}

/** The arching leaves of a tomato plant, wound up the stem and longer along the row than into the aisle. */
function tomatoFronds(): Frond[] {
  const N = 38;
  return Array.from({ length: N }, (_, i) => {
    const f = (i + 0.5) / N;
    const y = mix(LEAF_LOW.TOMATO, DETAIL_H - 0.05, f ** 0.92);
    const th = i * 2.39996 + (hash(i) - 0.5) * 0.7;
    const d = new Vector3(Math.cos(th), 0, Math.sin(th));
    const young = Math.max(0, (f - 0.78) / 0.22);
    const size = (1 - young * 0.5) * (0.86 + hash(i * 1.7) * 0.28);
    // Every third leaf is a short inner one, so the bush has layers and not one shell.
    const L = (0.42 + 0.13 * Math.abs(d.z)) * size * (i % 3 === 1 ? 0.72 : 1);
    const lift = mix(0.42, 1.15, young) + (hash(i * 4.4) - 0.5) * 0.25;
    const droop = mix(0.98, 0.7, young);
    const bend = (hash(i * 6.1) - 0.5) * 0.3;
    const z0 = stemZ(y);
    return {
      P: (t: number) => new Vector3((d.x + d.z * bend * t) * L * t, y + (lift * t - droop * t * t) * L, z0 + (d.z - d.x * bend * t) * L * t),
      L,
      size,
      young,
      tint: (hash(i * 8.3) - 0.5) * 0.2,
      phase: hash(i * 2.9),
    };
  });
}

function bladeAt(b: Vector3, u: Vector3, up: Vector3, roll: number, len: number, half: number, curl: number): Blade {
  const v = new Vector3().crossVectors(up, u).normalize();
  const n = new Vector3().crossVectors(u, v).normalize();
  v.multiplyScalar(Math.cos(roll)).addScaledVector(n, Math.sin(roll));
  n.crossVectors(u, v).normalize();
  return { b, u, v, n, len, half, curl };
}

function tomato(b: Builder, level: Level) {
  tomatoFronds().forEach((f, i) => {
    const tangent = (t: number) => f.P(Math.min(1, t + 0.04)).sub(f.P(t - 0.04)).normalize();
    const { size, young, tint, phase } = f;
    if (level === 0) {
      const u = f.P(1).sub(f.P(0.1)).normalize();
      leaflet(b, bladeAt(f.P(0.1), u, UP, (hash(i) - 0.5) * 0.8, f.L * 1.15, 0.17 * size, 0.1), young, tint, phase, [0.2, 0.8], false);
      return;
    }
    const fine = level === 2;
    const grow = fine ? 1 : 1.12;
    PAIRS.forEach(([t, len, half], j) => {
      const base = f.P(t);
      const tan = tangent(t);
      const across = new Vector3().crossVectors(UP, tan).normalize();
      for (const s of [1, -1]) {
        const h = hash(i * 7.7 + j * 3.1 + s);
        const u = across.clone().multiplyScalar(s).addScaledVector(tan, 0.45 + h * 0.4);
        u.y -= 0.18 + h * 0.3;
        u.normalize();
        const k = size * grow * (0.84 + h * 0.3);
        leaflet(b, bladeAt(base, u, UP, (h - 0.5) * 0.9, len * k, half * k, 0.22), young, tint + (h - 0.5) * 0.12, phase, [t * 0.7, t * 0.7 + 0.3], fine);
      }
    });
    const tan = tangent(0.96);
    leaflet(b, bladeAt(f.P(0.9), tan, UP, (hash(i + 0.5) - 0.5) * 0.5, 0.21 * size * grow, 0.068 * size * grow, 0.25), young, tint, phase, [0.7, 1], fine);
    if (fine) {
      // The leaf's own stalk: a slim pale strip.
      const pts = [0, 0.33, 0.66, 0.95].map(f.P);
      b.tube(pts, (t) => 0.007 - t * 0.004, 3, () => [0.72, 0.85, 0.5], (t) => [0, t * 0.7, 0.3, phase]);
    }
  });
}

/** Cucumber: fewer, much broader blades with five shallow points, each held out on its own stalk. */
function cucumber(b: Builder, level: Level) {
  const N = 28;
  const K = [5, 10, 15][level];
  const e1 = new Vector3();
  const own = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < N; i++) {
    const f = (i + 0.5) / N;
    const y = mix(LEAF_LOW.CUCUMBER, DETAIL_H - 0.12, f);
    const th = i * 2.39996 + (hash(i * 5.3) - 0.5) * 0.6;
    const d = new Vector3(Math.cos(th), 0, Math.sin(th));
    const young = Math.max(0, (f - 0.8) / 0.2);
    const R = 0.215 * (1 - young * 0.52) * (0.88 + hash(i * 1.7) * 0.26);
    const inner = i % 3 === 1;
    const reach = (0.13 + 0.07 * Math.abs(d.z)) * (inner ? 0.5 : 1) * (1 - young * 0.5);
    const base = new Vector3(0, y, stemZ(y));
    const joint = base.clone().addScaledVector(d, reach).addScaledVector(UP, 0.09 + young * 0.08);
    const phase = hash(i * 2.9);
    const tint = (hash(i * 8.3) - 0.5) * 0.18;
    // The blade hangs from the joint: level at the head, tipped down the side of the bush lower down.
    const tip = mix(0.95, 0.35, young) + (hash(i * 3.3) - 0.5) * 0.4;
    const a = d.clone().multiplyScalar(Math.cos(tip)).addScaledVector(UP, -Math.sin(tip));
    const w = new Vector3().crossVectors(UP, d).normalize();
    const roll = (hash(i * 9.9) - 0.5) * 0.6;
    const nn = new Vector3().crossVectors(a, w).normalize();
    if (nn.y < 0) nn.negate();
    w.multiplyScalar(Math.cos(roll)).addScaledVector(nn, Math.sin(roll));
    nn.crossVectors(a, w).normalize();
    if (nn.y < 0) nn.negate();
    const point = (ang: number, r: number, lift: number) =>
      joint.clone().addScaledVector(a, (Math.cos(ang) * r + 0.6) * R).addScaledVector(w, Math.sin(ang) * r * R * 1.06).addScaledVector(nn, lift * R);
    const put = (p: Vector3, dir: number, r: number, k: number) => {
      e1.copy(a).multiplyScalar(Math.cos(dir)).addScaledVector(w, Math.sin(dir));
      own.copy(nn).addScaledVector(e1, r * 0.75).normalize();
      return b.v(p, leafNormal(own, p, 0.6, n), leafTone(p, young, tint, k), [0, 0.2 + r * 0.45, 0.85, phase], own);
    };
    const C = put(point(Math.PI, 0.35, 0.02), 0, 0, 0.82);
    const rim: number[] = [];
    const mid: number[] = [];
    for (let k = 0; k < K; k++) {
      const ang = ((k + (level === 0 ? 0.5 : 0)) / K) * Math.PI * 2;
      // Five points; the veins run to them and sit low, the panels between puff up.
      const lobe = level === 0 ? 0.6 : 0.5 + 0.5 * Math.cos(ang * 5);
      const notch = 1 - 0.42 * Math.max(0, -Math.cos(ang)) ** 10;
      const r = (0.76 + 0.34 * lobe) * notch;
      rim.push(put(point(ang, r, -0.3 - 0.06 * lobe + (k % 3 === 1 ? 0.07 : 0)), ang, 1, 0.98 + 0.26 * lobe));
      if (level === 2) mid.push(put(point(ang, r * 0.55, 0.06 - 0.12 * lobe), ang, 0.45, 0.84 + 0.34 * lobe));
    }
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      if (level === 2) b.tri(C, mid[k], mid[k2], mid[k], rim[k], rim[k2], mid[k], rim[k2], mid[k2]);
      else b.tri(C, rim[k], rim[k2]);
    }
    if (level === 2) b.tube([base, base.clone().lerp(joint, 0.5).addScaledVector(UP, 0.03), point(Math.PI, 0.35, 0)], () => 0.0065, 3, () => [0.7, 0.86, 0.5], (t) => [0, t * 0.2, 0.3, phase]);
  }
}

/* Stem, twine, flowers ------------------------------------------------ */

/** The stem in its own colour (linear), woody and bare at the bottom, with the twine that carries it. */
function stem(b: Builder, crop: Crop, level: Level) {
  if (level === 0) return;
  const fine = level === 2;
  const sides = fine ? 5 : 3;
  const r = crop === "TOMATO" ? 0.0145 : 0.0125;
  const tone = (y: number): RGB => {
    const old = Math.max(0, 1 - y / 0.7);
    return [0.12 + old * 0.09, 0.24 - old * 0.07, 0.055 + old * 0.02];
  };
  const own: Leaf = [1, 0, 0, 0];
  const ys = fine ? [0.13, 0.19, 0.3, 0.46, 0.68, 0.95, 1.3, 1.7, 2.1, DETAIL_H - 0.02] : [0.13, 0.35, 0.95, 1.7];
  const pts = ys.map((y, i) => new Vector3(i > 3 ? Math.sin(y * 5) * 0.012 : 0, y, stemZ(y - 0.1)));
  pts.unshift(new Vector3(0, 0.1, -0.5));
  b.tube(pts, () => r, sides, (t) => tone(0.1 + t * 2.4), () => own);
  if (!fine) return;
  // The older stem of the next plant along, laid on the slab: the crop is lowered as it grows.
  const laid = [-0.62, -0.3, 0.05, 0.4, 0.56].map((z, i) => new Vector3(0.055 + Math.sin(i * 2.1) * 0.012, 0.092 + (i % 2) * 0.01, z));
  b.tube(laid, () => r * 0.95, 4, () => tone(0.05), () => own);
  const pale: RGB = [0.62, 0.62, 0.56];
  b.tube([new Vector3(0, DETAIL_H - 0.5, 0.012), new Vector3(0, WIRE, 0.012)], () => 0.005, 3, () => pale, () => own);
}

/** Small yellow stars on short stalks just under the head; the shader shows as many as the scan counted. */
function flowers(b: Builder, crop: Crop, level: Level) {
  if (level === 0) return;
  const petals = level === 2 ? 5 : 3;
  const R = level === 2 ? 0.027 : 0.034;
  const n = new Vector3();
  for (let k = 0; k < FLOWERS_MAX; k++) {
    // Tomato: a loose truss on one side. Cucumber: one at each young leaf.
    const th = crop === "TOMATO" ? (k < 3 ? -1.9 : 1.1) + (k % 3) * 0.3 : k * 2.4 + 0.6;
    const y = DETAIL_H - (crop === "TOMATO" ? 0.2 + (k % 3) * 0.05 : 0.14 + k * 0.1);
    const out = crop === "TOMATO" ? 0.3 + (k % 3) * 0.035 : 0.27;
    const at = new Vector3(Math.cos(th) * out, y, Math.sin(th) * out);
    n.set(Math.cos(th), 0.55, Math.sin(th)).normalize();
    const u = new Vector3().crossVectors(UP, n).normalize();
    const v = new Vector3().crossVectors(n, u);
    const l: Leaf = [1, 0, 0.6, 10 + k];
    const C = b.v(at.clone().addScaledVector(n, 0.012), n, [0.75, 0.42, 0.03], l);
    for (let j = 0; j < petals; j++) {
      const p = (a: number, r: number, lift: number) => {
        const an = ((j + a) / petals) * Math.PI * 2;
        return at.clone().addScaledVector(u, Math.cos(an) * r).addScaledVector(v, Math.sin(an) * r).addScaledVector(n, lift);
      };
      const A = b.v(p(-0.3, R * 0.55, 0.002), n, [0.86, 0.62, 0.06], l);
      const T = b.v(p(0, R, -0.006), n, [0.92, 0.72, 0.12], l);
      const B = b.v(p(0.3, R * 0.55, 0.002), n, [0.86, 0.62, 0.06], l);
      b.tri(C, A, T, C, T, B);
    }
  }
}

/** Index ranges for the two passes, kept on the geometry. */
export interface Passes {
  shadow: number;
  start: number;
  count: number;
}

const cache = new Map<string, BufferGeometry>();
export function foliageGeometry(crop: Crop, level: Level): BufferGeometry {
  const key = `${crop}${level}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const b = new Builder();
  const leaves = (l: Level) => (crop === "TOMATO" ? tomato(b, l) : cucumber(b, l));
  // Simple fronds for the shadow pass only; at level 0 the leaves themselves are that simple.
  if (level > 0) leaves(0);
  const start = b.idx.length;
  core(b, crop, level);
  let shadow = b.idx.length;
  leaves(level);
  if (level === 0) shadow = b.idx.length;
  innerLeaves(b, crop, level);
  stem(b, crop, level);
  flowers(b, crop, level);
  const g = b.geometry();
  g.userData.passes = { shadow, start, count: b.idx.length - start } satisfies Passes;
  g.setDrawRange(start, b.idx.length - start);
  cache.set(key, g);
  return g;
}
