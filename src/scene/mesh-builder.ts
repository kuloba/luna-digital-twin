import { BufferAttribute, BufferGeometry, Color, Matrix4, Vector3 } from "three";

type V3 = [number, number, number];

/**
 * Collects many small parts (boxes, rods, profiles) into one geometry with a
 * colour per vertex, so a whole structure is a single draw call. Positions are
 * in metres; `at` moves the parts that follow (for repeated assemblies).
 */
export class MeshBuilder {
  private p: number[] = [];
  private n: number[] = [];
  private c: number[] = [];
  private col = new Color();
  private last = "";
  private o: V3 = [0, 0, 0];

  at(x = 0, y = 0, z = 0) {
    this.o = [x, y, z];
    return this;
  }

  private set(color: string) {
    if (color !== this.last) this.col.set((this.last = color));
  }

  private v(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    this.p.push(x + this.o[0], y + this.o[1], z + this.o[2]);
    this.n.push(nx, ny, nz);
    this.c.push(this.col.r, this.col.g, this.col.b);
  }

  /** A flat quad, corners anticlockwise as seen from its front. */
  quad(a: V3, b: V3, c: V3, d: V3, color: string) {
    this.set(color);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (const q of [a, b, c, a, c, d]) this.v(q[0], q[1], q[2], nx, ny, nz);
    return this;
  }

  /** A box centred on x, z with its underside at y. `bevel` chamfers the four upright edges and the top rim. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, bevel = 0) {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    if (!bevel) {
      this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], color);
      this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], color);
      this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], color);
      this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], color);
      this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], color);
      return this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], color);
    }
    const b = Math.min(bevel, w / 2.01, d / 2.01, h / 2.01);
    const ring = (i: number): [number, number][] => [
      [x0 + b + i, z1 - i], [x1 - b - i, z1 - i], [x1 - i, z1 - b - i], [x1 - i, z0 + b + i],
      [x1 - b - i, z0 + i], [x0 + b + i, z0 + i], [x0 + i, z0 + b + i], [x0 + i, z1 - b - i],
    ];
    const outer = ring(0), inner = ring(b * 0.7);
    for (let i = 0; i < 8; i++) {
      const [ax, az] = outer[i], [bx, bz] = outer[(i + 1) % 8], [cx, cz] = inner[(i + 1) % 8], [ex, ez] = inner[i];
      this.quad([ax, y, az], [bx, y, bz], [bx, y1 - b, bz], [ax, y1 - b, az], color);
      this.quad([ax, y1 - b, az], [bx, y1 - b, bz], [cx, y1, cz], [ex, y1, ez], color);
      if (i > 0 && i < 7) this.tri([inner[0][0], y1, inner[0][1]], [ex, y1, ez], [cx, y1, cz], color);
    }
    return this;
  }

  tri(a: V3, b: V3, c: V3, color: string) {
    this.set(color);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    for (const q of [a, b, c]) this.v(q[0], q[1], q[2], nx / l, ny / l, nz / l);
    return this;
  }

  /** A round bar from a to b, smooth-shaded. `cap` closes the ends; `r1` tapers it. */
  rod(a: V3, b: V3, r: number, color: string, sides = 6, cap = false, r1 = r) {
    this.set(color);
    const dir = T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const u = Math.abs(dir.y) > 0.9 ? U.set(1, 0, 0) : U.set(0, 1, 0);
    const s = S.crossVectors(dir, u).normalize();
    const t = Q.crossVectors(dir, s);
    const pt = (k: number) => {
      const g = (k / sides) * Math.PI * 2;
      const c = Math.cos(g), d = Math.sin(g);
      return [s.x * c + t.x * d, s.y * c + t.y * d, s.z * c + t.z * d] as V3;
    };
    for (let k = 0; k < sides; k++) {
      const m = pt(k), n = pt(k + 1);
      const A: V3 = [a[0] + m[0] * r, a[1] + m[1] * r, a[2] + m[2] * r], B: V3 = [a[0] + n[0] * r, a[1] + n[1] * r, a[2] + n[2] * r];
      const E: V3 = [b[0] + n[0] * r1, b[1] + n[1] * r1, b[2] + n[2] * r1], F: V3 = [b[0] + m[0] * r1, b[1] + m[1] * r1, b[2] + m[2] * r1];
      this.v(...A, ...m);
      this.v(...B, ...n);
      this.v(...E, ...n);
      this.v(...A, ...m);
      this.v(...E, ...n);
      this.v(...F, ...m);
      if (cap) {
        this.tri(a, B, A, color);
        this.tri(b, F, E, color);
      }
    }
    return this;
  }

  /** A rod through several points. */
  path(pts: V3[], r: number, color: string, sides = 6) {
    for (let i = 1; i < pts.length; i++) this.rod(pts[i - 1], pts[i], r, color, sides);
    return this;
  }

  /** A closed profile (x, y; anticlockwise seen from +z) drawn along z from z0 to z1, with flat-shaded sides. */
  profileZ(shape: [number, number][], x: number, y: number, z0: number, z1: number, color: string) {
    for (let i = 0; i < shape.length; i++) {
      const [ax, ay] = shape[i], [bx, by] = shape[(i + 1) % shape.length];
      this.quad([x + ax, y + ay, z1], [x + ax, y + ay, z0], [x + bx, y + by, z0], [x + bx, y + by, z1], color);
    }
    return this;
  }

  /** Any three geometry, transformed and painted. */
  add(g: BufferGeometry, m: Matrix4, color: string) {
    this.set(color);
    const src = g.index ? g.toNonIndexed() : g;
    const pos = src.attributes.position, nor = src.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      S.fromBufferAttribute(pos, i).applyMatrix4(m);
      Q.fromBufferAttribute(nor, i).transformDirection(m);
      this.v(S.x, S.y, S.z, Q.x, Q.y, Q.z);
    }
    g.dispose();
    return this;
  }

  /** Vertices so far: where to cut the draw range to leave out whatever is added from here on. */
  get count() {
    return this.p.length / 3;
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.c), 3));
    return g;
  }
}

const T = new Vector3();
const U = new Vector3();
const S = new Vector3();
const Q = new Vector3();
