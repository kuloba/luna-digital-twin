import { BufferAttribute, BufferGeometry, CapsuleGeometry, ConeGeometry, IcosahedronGeometry, SphereGeometry, Vector3 } from "three";

/** `?lod=legacy` draws the crop as it was before the close-up pass, for before/after frame-time benches. */
export const LEGACY = typeof location !== "undefined" && new URLSearchParams(location.search).get("lod") === "legacy";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Soft, bushy crop geometry for the glasshouse.
 *
 * One plant is one instance: a column of overlapping leaf clumps merged into a
 * single mesh, so 600 plants stay 600 draws-worth of instances. Normals bend
 * out from the plant's axis rather than each clump's centre, which reads as one
 * rounded mass of foliage under soft light. Vertex colours carry a baked
 * occlusion ramp (dark and cool inside and low, sunlit at the crown); the
 * per-plant instance colour multiplies over it, so every crop-vision lens still
 * recolours the same geometry.
 */

/** Nominal foliage height the clumps are laid out for; instances scale y to each plant's real height. */
export const BUSH_H = 2.5;

function hash(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const bushes: Partial<Record<"TOMATO" | "CUCUMBER", BufferGeometry>> = {};
/**
 * Tomato: a narrow hedge of many small clumps. Cucumber: fewer, broader and
 * flatter clumps (big lobed leaves held out level), so the two crops read
 * apart even from the compartment view.
 */
export function bushGeometry(crop: "TOMATO" | "CUCUMBER" = "TOMATO"): BufferGeometry {
  if (LEGACY) crop = "TOMATO";
  const hit = bushes[crop];
  if (hit) return hit;
  const cuke = crop === "CUCUMBER" && !LEGACY;
  const parts: BufferGeometry[] = [];
  const centre = new Vector3();
  const v = new Vector3();
  const axis = new Vector3();
  const N = cuke ? 10 : 14;
  // High-wire crops are de-leafed up to the ripening trusses: leave the bottom
  // third bare, so the ripest fruit reads from above instead of hiding in the hedge.
  const Y0 = BUSH_H * (LEGACY ? 0.1 : 0.3);
  for (let i = 0; i < N; i++) {
    const f = i / (N - 1);
    // Clumps wind up the stem as a hedge: thin across the row, long along it.
    const a = i * 2.39996 + hash(i) * 0.6;
    const spread = 0.12 + Math.sin(f * Math.PI) * 0.12;
    const y = Y0 + f * (BUSH_H - Y0 - 0.12);
    centre.set(Math.cos(a) * spread * 0.7, y, Math.sin(a) * spread * 2.2);
    const r = (cuke ? 0.33 : 0.26) + Math.sin(f * Math.PI) * 0.08 + hash(i + 9) * 0.05 - (f > 0.9 ? 0.05 : 0);
    const g = new IcosahedronGeometry(1, 1);
    const pos = g.getAttribute("position") as BufferAttribute;
    const nor = g.getAttribute("normal") as BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let k = 0; k < pos.count; k++) {
      v.fromBufferAttribute(pos, k).normalize();
      // Leafy lumps: a cheap angular noise on the radius.
      const bump = 0.86 + 0.22 * hash(Math.round(v.x * 7) * 13.1 + Math.round(v.y * 7) * 71.7 + Math.round(v.z * 7) * 3.3 + i * 5.1);
      const p = v.clone().multiplyScalar(r * bump);
      p.x *= 0.78;
      p.add(centre);
      // Squash clumps a touch so the column reads as foliage, not beads.
      p.y = centre.y + (p.y - centre.y) * (cuke ? 0.62 : 0.82);
      pos.setXYZ(k, p.x, p.y / BUSH_H, p.z);
      // Normal: blend the clump's own normal with the direction out from the plant axis.
      axis.set(p.x, 0, p.z);
      const out = axis.lengthSq() > 1e-6 ? axis.normalize() : axis.set(0, 1, 0);
      const n = v.clone().multiplyScalar(0.55).add(out.multiplyScalar(0.45)).normalize();
      // Undo the y squash on the normal so lighting matches the scaled shape.
      nor.setXYZ(k, n.x, n.y * BUSH_H, n.z);
      // Baked occlusion: inner faces and the lower canopy sit in shade.
      const facing = Math.max(0, n.x * p.x + n.z * p.z) / Math.max(0.15, Math.hypot(p.x, p.z));
      const shade = 0.6 + 0.28 * Math.min(1, facing + Math.max(0, v.y) * 0.7) + 0.16 * f;
      const hue = hash(i * 3.7) * 0.08 - 0.04;
      colors[k * 3] = shade * (1 + hue * 1.6);
      colors[k * 3 + 1] = shade;
      colors[k * 3 + 2] = shade * (0.92 - hue);
    }
    g.setAttribute("color", new BufferAttribute(colors, 3));
    g.deleteAttribute("uv");
    parts.push(g);
  }
  const bush = mergeGeometries(parts, false);
  // Instanced y-scale stretches back to metres; renormalise in the shader via the scaled normal above.
  bush.computeBoundingSphere();
  parts.forEach((p) => p.dispose());
  bushes[crop] = bush;
  return bush;
}

/** A hanging truss: three or four fruit, the largest and ripest at the tip. Unit radius ~1. */
const TRUSS: [number, number, number, number][] = [
  [0, 0, 0, 0.58],
  [0.52, -0.3, 0.22, 0.5],
  [-0.38, -0.36, 0.34, 0.47],
  [0.08, -0.78, -0.12, 0.42],
];

let truss: BufferGeometry | undefined;
export function trussGeometry(): BufferGeometry {
  if (truss) return truss;
  const parts = TRUSS.map(([x, y, z, r]) => {
    // 80 triangles a fruit: at this distance a fruit is a few pixels across.
    const g = LEGACY ? new SphereGeometry(r, 10, 8) : new IcosahedronGeometry(r, 1);
    g.scale(1, 0.9, 1);
    g.translate(x, y, z);
    g.deleteAttribute("uv");
    return g;
  });
  truss = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return truss;
}

let calyx: BufferGeometry | undefined;
/** Green star crowns sitting on each fruit of the truss above. */
export function calyxGeometry(): BufferGeometry {
  if (calyx) return calyx;
  const parts = TRUSS.map(([x, y, z, r]) => {
    const g = new ConeGeometry(r * 0.62, r * 0.24, 5);
    g.translate(x, y + r * 0.86, z);
    g.deleteAttribute("uv");
    return g;
  });
  calyx = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return calyx;
}

let cukes: BufferGeometry | undefined;
/** Two hanging cucumbers side by side, unit width; instances stretch y as they size up. */
export function cucumberClusterGeometry(): BufferGeometry {
  if (cukes) return cukes;
  const parts = [
    [0, 0, 0],
    [0.55, 0.3, 0.35],
  ].map(([x, y, z]) => {
    const g = new CapsuleGeometry(0.28, 2, 2, 6);
    g.translate(x, y - 1.2, z);
    g.deleteAttribute("uv");
    return g;
  });
  cukes = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return cukes;
}
