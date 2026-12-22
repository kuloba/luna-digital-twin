import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * A small modelling kit for plant machinery: turned shells, bevelled boxes and
 * swept pipes with elbows. Parts are collected per material with their colour
 * baked into the vertices, so a whole yard draws in a handful of calls.
 */
export type P3 = [number, number, number];
type Profile = [number, number][];

const col = new Color();
const mat = new Matrix4();

function geometry(pos: number[], nor: number[], idx: number[]) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  return g;
}

export class Kit {
  private parts = new Map<string, BufferGeometry[]>();
  private base = new Matrix4();

  /** Later parts are placed relative to this point, turned by `ry`. */
  at(x: number, y: number, z: number, ry = 0) {
    this.base.makeRotationY(ry).setPosition(x, y, z);
    return this;
  }

  add(bucket: string, color: string, g: BufferGeometry, p?: P3, ry = 0) {
    if (p || ry) g.applyMatrix4(mat.makeRotationY(ry).setPosition(...(p ?? [0, 0, 0])));
    g.applyMatrix4(this.base);
    col.set(color);
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.toArray(c, i * 3);
    g.setAttribute("color", new BufferAttribute(c, 3));
    const list = this.parts.get(bucket);
    if (list) list.push(g);
    else this.parts.set(bucket, [g]);
    return this;
  }

  /** One merged geometry per bucket. */
  build(): Record<string, BufferGeometry> {
    const out: Record<string, BufferGeometry> = {};
    for (const [k, list] of this.parts) {
      const g = mergeGeometries(list, false);
      list.forEach((p) => p.dispose());
      if (g) out[k] = g;
    }
    return out;
  }
}

/**
 * Turns a profile of [radius, height] points (bottom outside to top centre)
 * round the y axis. Shallow bends are smoothed, corners stay crisp. Angle 0
 * faces +z and grows toward +x, the same as the camera's azimuth.
 */
export function turned(profile: Profile, seg = 32, from = 0, sweep = Math.PI * 2) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const flat = profile.slice(1).map(([r, y], i) => {
    const dr = r - profile[i][0], dy = y - profile[i][1], l = Math.hypot(dr, dy) || 1;
    return [dy / l, -dr / l];
  });
  const blend = (a: number[], b?: number[]) => {
    if (!b || a[0] * b[0] + a[1] * b[1] < 0.72) return a;
    const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  flat.forEach((n, i) => {
    const start = pos.length / 3;
    const ends = [
      [...profile[i], ...blend(n, flat[i - 1])],
      [...profile[i + 1], ...blend(n, flat[i + 1])],
    ];
    for (let k = 0; k <= seg; k++) {
      const a = from + (sweep * k) / seg, s = Math.sin(a), c = Math.cos(a);
      for (const [r, y, nr, ny] of ends) {
        pos.push(r * s, y, r * c);
        nor.push(nr * s, ny, nr * c);
      }
    }
    for (let k = 0; k < seg; k++) {
      const a = start + k * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  return geometry(pos, nor, idx);
}

/** A plain upright cylinder with a closed top, its base at y = 0. */
export const drum = (r: number, h: number, seg = 16, bevel = Math.min(0.02, r * 0.2)) =>
  turned([[r, 0], [r, h - bevel], [r - bevel, h], [0, h]], seg);

/** A flat hoop round a tank: `out` metres proud of radius r, centred on y. */
export const hoop = (r: number, y: number, h: number, out: number, seg = 48, from = 0, sweep = Math.PI * 2) =>
  turned([[r, y - h / 2], [r + out, y - h / 2 + out * 0.3], [r + out, y + h / 2 - out * 0.3], [r, y + h / 2]], seg, from, sweep);

/** A box with eased edges for 44 triangles: face normals run over the chamfer, so it catches light like a radius. Base at y = 0. */
export function box(w: number, h: number, d: number, bevel = 0.02) {
  const half = [w / 2, h / 2, d / 2];
  const b = Math.min(bevel, w * 0.4, h * 0.4, d * 0.4);
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  // Three vertices per corner, one on each face that meets there.
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (let f = 0; f < 3; f++) {
      for (let a = 0; a < 3; a++) {
        pos.push(s[a] * (half[a] - (a === f ? 0 : b)) + (a === 1 ? h / 2 : 0));
        nor.push(a === f ? s[a] : 0);
      }
    }
  }
  const v = (c: number, f: number) => c * 3 + f;
  const tri = (a: number, b2: number, c: number) => {
    // Wind each triangle to agree with its normals.
    const p = (i: number, k: number) => pos[i * 3 + k];
    const ux = p(b2, 0) - p(a, 0), uy = p(b2, 1) - p(a, 1), uz = p(b2, 2) - p(a, 2);
    const wx = p(c, 0) - p(a, 0), wy = p(c, 1) - p(a, 1), wz = p(c, 2) - p(a, 2);
    const n = [0, 1, 2].map((k) => nor[a * 3 + k] + nor[b2 * 3 + k] + nor[c * 3 + k]);
    const dot = (uy * wz - uz * wy) * n[0] + (uz * wx - ux * wz) * n[1] + (ux * wy - uy * wx) * n[2];
    if (dot >= 0) idx.push(a, b2, c);
    else idx.push(a, c, b2);
  };
  const quad = (a: number, b2: number, c: number, d2: number) => {
    tri(a, b2, c);
    tri(b2, d2, c);
  };
  for (let f = 0; f < 3; f++) {
    const u = 1 << (f + 1) % 3, w2 = 1 << (f + 2) % 3, n = 1 << f;
    for (const s of [0, n]) quad(v(s, f), v(s | u, f), v(s | w2, f), v(s | u | w2, f));
    // The four edges that run along axis f join its two neighbouring faces.
    const fu = (f + 1) % 3, fw = (f + 2) % 3;
    for (const e of [0, u, w2, u | w2]) quad(v(e, fu), v(e | n, fu), v(e, fw), v(e | n, fw));
  }
  for (let c = 0; c < 8; c++) tri(v(c, 0), v(c, 1), v(c, 2));
  return geometry(pos, nor, idx);
}

/** A round pipe along straight runs with swept elbows of radius `bend`. Ends are closed. */
export function pipe(points: P3[], r: number, seg = 10, bend = r * 2.4) {
  const pts = points.map((p) => new Vector3(...p));
  const path: { p: Vector3; t: Vector3 }[] = [];
  const dir = (a: Vector3, b: Vector3) => b.clone().sub(a).normalize();
  path.push({ p: pts[0], t: dir(pts[0], pts[1]) });
  for (let i = 1; i < pts.length - 1; i++) {
    const a = dir(pts[i - 1], pts[i]), b = dir(pts[i], pts[i + 1]);
    const cut = Math.min(bend, pts[i].distanceTo(pts[i - 1]) * 0.48, pts[i].distanceTo(pts[i + 1]) * 0.48);
    const p0 = pts[i].clone().addScaledVector(a, -cut), p1 = pts[i].clone().addScaledVector(b, cut);
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, m = 1 - t;
      const p = new Vector3().addScaledVector(p0, m * m).addScaledVector(pts[i], 2 * m * t).addScaledVector(p1, t * t);
      path.push({ p, t: a.clone().multiplyScalar(m).addScaledVector(b, t).normalize() });
    }
  }
  const last = pts.length - 1;
  path.push({ p: pts[last], t: dir(pts[last - 1], pts[last]) });
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const side = Math.abs(path[0].t.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const up = new Vector3(), n = new Vector3();
  path.forEach(({ p, t }, i) => {
    // Carry the frame along the path so the pipe never twists.
    side.addScaledVector(t, -side.dot(t)).normalize();
    up.crossVectors(t, side);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      n.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      nor.push(n.x, n.y, n.z);
      if (i && k < seg) {
        const q = i * (seg + 1) + k, o = q - seg - 1;
        idx.push(o, o + 1, q, q, o + 1, q + 1);
      }
    }
  });
  for (const [i, s] of [[0, -1], [path.length - 1, 1]]) {
    const { p, t } = path[i], c = pos.length / 3, ring = i * (seg + 1);
    pos.push(p.x, p.y, p.z);
    nor.push(t.x * s, t.y * s, t.z * s);
    for (let k = 0; k <= seg; k++) {
      pos.push(...pos.slice((ring + k) * 3, (ring + k) * 3 + 3));
      nor.push(t.x * s, t.y * s, t.z * s);
      if (k < seg) idx.push(c, s > 0 ? c + 1 + k : c + 2 + k, s > 0 ? c + 2 + k : c + 1 + k);
    }
  }
  return geometry(pos, nor, idx);
}

/** A flat rectangle facing up at height y. */
export function plate(w: number, d: number, y = 0) {
  const x = w / 2, z = d / 2;
  return geometry([-x, y, -z, -x, y, z, x, y, z, x, y, -z], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], [0, 1, 2, 0, 2, 3]);
}

/** Stencil letters as strokes on a 4 x 6 grid: enough for a tank's name plate, and no font or texture. */
const GLYPH: Record<string, Profile[]> = {
  A: [[[0, 0], [2, 6], [4, 0]], [[0.8, 2], [3.2, 2]]],
  B: [[[0, 0], [0, 6], [3.2, 6], [4, 5], [4, 4], [3.2, 3.1], [0, 3.1]], [[3.2, 3.1], [4, 2.2], [4, 0.9], [3.2, 0], [0, 0]]],
  C: [[[4, 5], [3.2, 6], [0.8, 6], [0, 5], [0, 1], [0.8, 0], [3.2, 0], [4, 1]]],
  H: [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
  I: [[[2, 0], [2, 6]]],
  L: [[[0, 6], [0, 0], [3.6, 0]]],
  M: [[[0, 0], [0, 6], [2, 2.6], [4, 6], [4, 0]]],
  N: [[[0, 0], [0, 6], [4, 0], [4, 6]]],
  O: [[[0.8, 0], [3.2, 0], [4, 1], [4, 5], [3.2, 6], [0.8, 6], [0, 5], [0, 1], [0.8, 0]]],
  U: [[[0, 6], [0, 1], [0.8, 0], [3.2, 0], [4, 1], [4, 6]]],
  V: [[[0, 6], [2, 0], [4, 6]]],
  X: [[[0, 0], [4, 6]], [[0, 6], [4, 0]]],
  "2": [[[0, 5], [0.8, 6], [3.2, 6], [4, 5], [4, 4], [0, 0], [4, 0]]],
  "3": [[[0, 6], [4, 6], [2, 3.6], [3.2, 3.4], [4, 2.4], [4, 1], [3.2, 0], [0.8, 0], [0, 1]]],
};

/** Lettering facing +z, centred on the origin, `size` metres tall. */
export function lettering(text: string, size: number, weight = 0.95) {
  const k = size / 6, adv = 5.8;
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const x0 = -((text.length - 1) * adv + 4) / 2;
  [...text].forEach((ch, i) =>
    (GLYPH[ch] ?? []).forEach((line) =>
      line.slice(1).forEach(([bx, by], j) => {
        const [ax, ay] = line[j];
        const l = Math.hypot(bx - ax, by - ay), dx = ((bx - ax) / l) * weight * 0.5, dy = ((by - ay) / l) * weight * 0.5;
        const s = pos.length / 3, ox = x0 + i * adv;
        for (const [x, y] of [[ax - dx + dy, ay - dy - dx], [bx + dx + dy, by + dy - dx], [bx + dx - dy, by + dy + dx], [ax - dx - dy, ay - dy + dx]]) {
          pos.push((ox + x) * k, (y - 3) * k, 0);
          nor.push(0, 0, 1);
        }
        idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
      }),
    ),
  );
  return geometry(pos, nor, idx);
}
