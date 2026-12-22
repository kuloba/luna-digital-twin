import { BufferAttribute, BufferGeometry, Color } from "three";

/**
 * A pen for static scenery: boxes, floor paint and prisms go into one indexed
 * geometry with a colour per vertex, so a whole building draws in one call.
 * World metres. Colours are sRGB hex, stored linear as three expects.
 */
const c = new Color();

/** Which wall a transparent part belongs to: x is the side it faces (0 N, 1 E, 2 S, 3 W), y its zone's index. */
export type Tag = readonly [number, number];

/** Box sides, to leave out the ones nobody sees. */
export const SIDES = { xp: 1, xn: 2, yp: 4, yn: 8, zp: 16, zn: 32 } as const;
const NO_BASE = 63 & ~SIDES.yn;

export class Pen {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private tag: number[] = [];
  private idx: number[] = [];
  constructor(private alpha = false) {}

  /** A flat convex polygon, anticlockwise seen from its front. */
  poly(pts: [number, number, number][], n: [number, number, number], color: string, a = 1, tag?: Tag) {
    const i0 = this.pos.length / 3;
    c.set(color);
    for (const p of pts) {
      this.pos.push(...p);
      this.nor.push(...n);
      if (this.alpha) this.col.push(c.r, c.g, c.b, a);
      else this.col.push(c.r, c.g, c.b);
      if (tag) this.tag.push(tag[0], tag[1]);
    }
    for (let i = 2; i < pts.length; i++) this.idx.push(i0, i0 + i - 1, i0 + i);
  }

  /** A box from corner to corner. The underside is left out unless asked for. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: string, a = 1, tag?: Tag, sides = NO_BASE) {
    if (sides & SIDES.xp) this.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], color, a, tag);
    if (sides & SIDES.xn) this.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], color, a, tag);
    if (sides & SIDES.yp) this.poly([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], color, a, tag);
    if (sides & SIDES.yn) this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], color, a, tag);
    if (sides & SIDES.zp) this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], color, a, tag);
    if (sides & SIDES.zn) this.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], color, a, tag);
  }

  /** A rectangle painted on the floor at height y. */
  flat(x0: number, z0: number, x1: number, z1: number, y: number, color: string, a = 1) {
    this.poly([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], [0, 1, 0], color, a);
  }

  /** The outline of a rectangle, painted inside its bounds. */
  frame(x0: number, z0: number, x1: number, z1: number, t: number, y: number, color: string) {
    this.flat(x0, z0, x1, z0 + t, y, color);
    this.flat(x0, z1 - t, x1, z1, y, color);
    this.flat(x0, z0 + t, x0 + t, z1 - t, y, color);
    this.flat(x1 - t, z0 + t, x1, z1 - t, y, color);
  }

  /** An upright post with n sides. */
  post(x: number, z: number, r: number, y0: number, y1: number, color: string, cap = color, n = 8) {
    const p = Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r]);
    for (let i = 0; i < n; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % n];
      const m = ((i + 0.5) / n) * Math.PI * 2;
      this.poly([[bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz]], [Math.cos(m), 0, Math.sin(m)], color);
    }
    this.poly(p.map(([px, pz]) => [px, y1, pz] as [number, number, number]).reverse(), [0, 1, 0], cap);
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), this.alpha ? 4 : 3));
    if (this.tag.length) g.setAttribute("aWall", new BufferAttribute(new Float32Array(this.tag), 2));
    g.setIndex(this.idx);
    return g;
  }
}
