import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, ExtrudeGeometry, Float32BufferAttribute, IcosahedronGeometry, LinearFilter, Matrix4, OctahedronGeometry, PlaneGeometry, Euler, Quaternion, RGBAFormat, Shape, Vector2, Vector3 } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { shadeLight } from "@/lib/theme";

type V3 = [number, number, number];

const rounded = new Map<number, { sign: Int8Array; normal: Float32Array }>();
/** RoundedBoxGeometry's shape without its UVs, which nothing here reads and which take most of its time: corners from one template per `seg`. */
export function roundedBox(w: number, h: number, d: number, seg: number, radius: number) {
  let t = rounded.get(seg);
  if (!t) {
    const g = new RoundedBoxGeometry(1, 1, 1, seg, 0.1);
    t = { sign: Int8Array.from(g.attributes.position.array, Math.sign), normal: g.attributes.normal.array as Float32Array };
    rounded.set(seg, t);
  }
  const r = Math.min(w / 2, h / 2, d / 2, radius);
  const half = [w / 2 - r, h / 2 - r, d / 2 - r];
  const p = new Float32Array(t.sign.length);
  for (let i = 0; i < p.length; i++) p[i] = t.sign[i] * half[i % 3] + t.normal[i] * r;
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(p, 3));
  g.setAttribute("normal", new BufferAttribute(t.normal.slice(), 3));
  return g;
}

/**
 * Builds one vertex-coloured geometry out of many simple parts, so a whole
 * machine (or a whole room of them) is one draw call per material. Colours go
 * through shadeLight, so build inside a component: the world remounts on a
 * theme change. Mark the mesh `dynamic`: <Static> merging drops vertex colours.
 */
export class Kit {
  private parts: BufferGeometry[] = [];
  private base = new Matrix4();

  /** Everything `fn` adds is placed at this spot, turned by `ry`. */
  at(p: V3, ry: number, fn: () => void) {
    const before = this.base.clone();
    this.base.multiply(new Matrix4().makeRotationY(ry).setPosition(...p));
    fn();
    this.base.copy(before);
  }

  add(geo: BufferGeometry, color: string, p: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], grade?: (y: number) => number) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
    g.clearGroups();
    g.applyMatrix4(new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(...rot)), new Vector3(1, 1, 1)));
    const c = new Color(shadeLight(color));
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const k = grade ? grade(g.attributes.position.getY(i)) : 1;
      col.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.applyMatrix4(this.base);
    this.parts.push(g);
    return this;
  }

  /** Box by size and centre. */
  box(s: V3, p: V3, color: string, rot?: V3) {
    return this.add(new BoxGeometry(...s), color, p, rot);
  }

  /** A flat mark (label, tape, slot) facing along an axis: two triangles where a box would cost twelve. */
  mark(w: number, h: number, p: V3, face: "x" | "-x" | "y" | "z" | "-z", color: string) {
    const rot: Record<string, V3> = { x: [0, Math.PI / 2, 0], "-x": [0, -Math.PI / 2, 0], y: [-Math.PI / 2, 0, 0], z: [0, 0, 0], "-z": [0, Math.PI, 0] };
    return this.add(new PlaneGeometry(w, h), color, p, rot[face]);
  }

  /** Box with rounded edges that catch the light: for the parts you see the outline of. */
  round(s: V3, p: V3, color: string, r = 0.04, rot?: V3, seg = 1) {
    return this.add(roundedBox(s[0], s[1], s[2], seg, Math.min(r, Math.min(...s) / 2.01)), color, p, rot);
  }

  /** Cylinder along `axis`, by centre. */
  cyl(r: number, h: number, p: V3, color: string, axis: "x" | "y" | "z" = "y", seg = 12, r2 = r) {
    return this.add(new CylinderGeometry(r2, r, h, seg), color, p, axis === "x" ? [0, 0, Math.PI / 2] : axis === "z" ? [Math.PI / 2, 0, 0] : [0, 0, 0]);
  }

  /** A side profile in (z, y), `w` wide and centred on x, with bevelled edges. */
  profile(pts: [number, number][], w: number, color: string, bevel = 0, x = 0) {
    const g = new ExtrudeGeometry(new Shape(pts.map(([z, y]) => new Vector2(z, y))), {
      depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 3,
    });
    g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(-Math.PI / 2);
    return this.add(toCreasedNormals(g, 0.6), color, [x, 0, 0]);
  }

  /** A flat body with rounded corners in plan (`r`) and softened top and bottom edges. */
  slab(w: number, d: number, h: number, r: number, p: V3, color: string, bevel = 0.02) {
    const s = new Shape();
    const a = w / 2 - bevel, b = d / 2 - bevel, q = r;
    s.moveTo(-a + q, -b).lineTo(a - q, -b).absarc(a - q, -b + q, q, -Math.PI / 2, 0, false);
    s.lineTo(a, b - q).absarc(a - q, b - q, q, 0, Math.PI / 2, false);
    s.lineTo(-a + q, b).absarc(-a + q, b - q, q, Math.PI / 2, Math.PI, false);
    s.lineTo(-a, -b + q).absarc(-a + q, -b + q, q, Math.PI, Math.PI * 1.5, false);
    const g = new ExtrudeGeometry(s, { depth: h - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 4 });
    g.translate(0, 0, -(h - bevel * 2) / 2).rotateX(-Math.PI / 2);
    return this.add(toCreasedNormals(g, 0.7), color, p);
  }

  /** Loose leafy heads filling a w × d tray, seeded so they never change between renders. `rough` for ones half hidden. */
  greens(w: number, d: number, nx: number, nz: number, p: V3, size = 0.1, seed = 1, rough = false) {
    const shades = ["#5f9f3c", "#86c35a", "#74b04b", "#4f8f3a"];
    for (let i = 0; i < nx * nz; i++) {
      const h = Math.abs(Math.sin((i + 1) * 12.9898 * seed) * 43758.5453) % 1;
      const x = ((i % nx) + 0.5) / nx - 0.5, z = (Math.floor(i / nx) + 0.5) / nz - 0.5;
      this.add(new (rough ? OctahedronGeometry : IcosahedronGeometry)(size * (0.85 + h * 0.4), 0), shades[Math.floor(h * 4)], [p[0] + x * w, p[1] + h * 0.02, p[2] + z * d], [h * 3, h * 7, 0]);
    }
    return this;
  }

  build(): BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}

let puff: DataTexture | undefined;
/** A soft round spot (alphaMap): light under a lamp, contact shade, a wisp of mist. */
export function softSpot() {
  if (puff) return puff;
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const t = Math.max(0, 1 - Math.hypot((i + 0.5) / n - 0.5, (j + 0.5) / n - 0.5) * 2);
      data.fill(255 * t * t * (3 - 2 * t), (j * n + i) * 4, (j * n + i) * 4 + 4);
    }
  puff = new DataTexture(data, n, n, RGBAFormat);
  puff.magFilter = puff.minFilter = LinearFilter;
  puff.needsUpdate = true;
  return puff;
}
