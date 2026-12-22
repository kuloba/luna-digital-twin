import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, Matrix4, Quaternion, Vector3 } from "three";

/**
 * A small modelling kit: adds boxes, bevelled boxes, pipes and discs to one
 * triangle list with a colour per part, so a whole machine is a single
 * geometry (and one draw call) however many parts it has.
 */

type V3 = [number, number, number];
const UP = new Vector3(0, 1, 0);
const m4 = new Matrix4();
const quat = new Quaternion();
const eul = new Euler();
const one = new Vector3(1, 1, 1);
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const n = new Vector3();
const mid = new Vector3();
const tint = new Color();

export class Kit {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];

  /** Adds any geometry at a place, turned by `rot`, in one colour. */
  add(g: BufferGeometry, at: V3, color: string, rot: V3 = [0, 0, 0]) {
    return this.put(g, m4.compose(a.set(...at), quat.setFromEuler(eul.set(...rot)), one), color);
  }

  private put(g: BufferGeometry, m: Matrix4, color: string) {
    const s = g.index ? g.toNonIndexed() : g;
    s.applyMatrix4(m);
    const p = s.attributes.position.array, q = s.attributes.normal.array;
    tint.set(color);
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]);
      this.nor.push(q[i], q[i + 1], q[i + 2]);
      this.col.push(tint.r, tint.g, tint.b);
    }
    if (s !== g) s.dispose();
    g.dispose();
    return this;
  }

  /** A box by its centre. `cut` bevels every edge by that many metres (44 triangles instead of 12). */
  box(size: V3, at: V3, color: string, cut = 0, rot?: V3) {
    return this.add(bevelBox(size, cut), at, color, rot);
  }

  /** A round pipe between two points; open ended unless `caps`. */
  pipe(from: V3, to: V3, r: number, color: string, seg = 6, caps = false, r2 = r) {
    a.set(...from);
    b.set(...to);
    const len = a.distanceTo(b);
    mid.copy(a).add(b).multiplyScalar(0.5);
    n.copy(b).sub(a).normalize();
    const g = new CylinderGeometry(r2, r, len, seg, 1, !caps);
    return this.put(g, new Matrix4().compose(mid.clone(), new Quaternion().setFromUnitVectors(UP, n), one), color);
  }

  /** A run of pipe through several points, with a ball-like coupling at each bend. */
  run(points: V3[], r: number, color: string, seg = 6) {
    for (let i = 1; i < points.length; i++) this.pipe(points[i - 1], points[i], r, color, seg);
    for (let i = 1; i < points.length - 1; i++) this.box([r * 2.3, r * 2.3, r * 2.3], points[i], color, r * 0.6);
    return this;
  }

  /** One flat rectangle: origin at its lower left corner, spanned by u and v. */
  quad(o: V3, u: V3, v: V3, color: string) {
    tint.set(color);
    n.set(...u).cross(c.set(...v)).normalize();
    const P = (i: number, j: number) => [o[0] + u[0] * i + v[0] * j, o[1] + u[1] * i + v[1] * j, o[2] + u[2] * i + v[2] * j];
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      this.pos.push(...P(i, j));
      this.nor.push(n.x, n.y, n.z);
      this.col.push(tint.r, tint.g, tint.b);
    }
    return this;
  }

  /** Pixel lettering, one quad per run: `o` is the top left corner, `u` the reading direction, `px` a pixel's size. */
  text(str: string, o: V3, u: V3, px: number, color: string) {
    [...str].forEach((ch, k) => {
      const rows = GLYPH[ch];
      if (!rows) return;
      rows.forEach((bits, r) => {
        for (let i = 0; i < 3; i++) {
          if (bits[i] !== "1") continue;
          let w = 1;
          while (bits[i + w] === "1") w++;
          const x = (k * 4 + i) * px;
          this.quad([o[0] + u[0] * x, o[1] - (r + 1) * px, o[2] + u[2] * x], [u[0] * w * px, 0, u[2] * w * px], [0, px, 0], color);
          i += w;
        }
      });
    });
    return this;
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3));
    g.computeBoundingSphere();
    return g;
  }
}

const glyph = (s: string) => s.split(" ");
const GLYPH: Record<string, string[]> = {
  A: glyph("010 101 111 101 101"), B: glyph("110 101 110 101 110"), C: glyph("011 100 100 100 011"), D: glyph("110 101 101 101 110"),
  "-": glyph("000 000 111 000 000"), "0": glyph("111 101 101 101 111"), "1": glyph("010 110 010 010 111"), "2": glyph("111 001 111 100 111"),
  "3": glyph("111 001 011 001 111"), "4": glyph("101 101 111 001 001"), "5": glyph("111 100 111 001 111"), "6": glyph("111 100 111 101 111"),
  "7": glyph("111 001 010 010 010"), "8": glyph("111 101 111 101 111"),
};

/** A box whose edges are cut at 45 degrees, so they catch light like a pressed or folded edge. */
function bevelBox([w, h, d]: V3, cut: number) {
  const half = [w / 2, h / 2, d / 2];
  const k = Math.min(cut, half[0] * 0.9, half[1] * 0.9, half[2] * 0.9);
  const pos: number[] = [];
  const nor: number[] = [];
  const tri = (p: V3, q: V3, r: V3) => {
    a.set(...p);
    b.set(...q);
    c.set(...r);
    n.copy(b).sub(a).cross(mid.copy(c).sub(a)).normalize();
    // The solid is convex around the origin: a face must look away from it.
    const flip = n.dot(a) < 0;
    if (flip) n.negate();
    for (const v of flip ? [p, r, q] : [p, q, r]) {
      pos.push(...v);
      nor.push(n.x, n.y, n.z);
    }
  };
  // The corner (sx, sy, sz) has three points, one lying on each face that meets there.
  const pt = (face: number, s: number[]) => half.map((v, i) => s[i] * (i === face ? v : v - k)) as V3;
  for (let f = 0; f < 3; f++) {
    const [u, v] = [(f + 1) % 3, (f + 2) % 3];
    for (const s of [1, -1]) {
      const at = (i: number, j: number, face = f) => {
        const q = [0, 0, 0];
        q[f] = s;
        q[u] = i;
        q[v] = j;
        return pt(face, q);
      };
      tri(at(-1, -1), at(1, -1), at(1, 1));
      tri(at(-1, -1), at(1, 1), at(-1, 1));
      if (!k) continue;
      for (const i of [1, -1]) {
        // The bevel this face shares with the face on its u side, then the corners (once each).
        tri(at(i, -1), at(i, 1), at(i, 1, u));
        tri(at(i, -1), at(i, 1, u), at(i, -1, u));
        if (f === 0) for (const j of [1, -1]) tri(at(i, j, 0), at(i, j, 1), at(i, j, 2));
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  return g;
}
