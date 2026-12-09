import { useEffect, useMemo, useState } from "react";
import { BufferGeometry, CircleGeometry, Color, ExtrudeGeometry, Float32BufferAttribute, InstancedMesh, type Material, MeshBasicMaterial, MeshLambertMaterial, Object3D, Shape, ShapeGeometry, Vector3, Vector4 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { C, isDark, tintContext } from "@/lib/theme";
import { CAMPUS_SLAB } from "@/sim/layout";
import { coneTree, roundTree, scatterTrees, type Tree } from "./context-scatter";

/**
 * Low-fidelity surroundings drawn from OpenStreetMap: roads, rail, parcels,
 * green space and water as a faint flat map, and on it a low-poly clay model:
 * white extruded building blocks and faceted trees, each with a soft shadow
 * baked onto the ground, all fading into the canvas with distance. The data is generated per site by
 * scripts/osm-context.mjs into public/context/<site>.json; with no file the
 * twin simply shows the plinth on plain ground.
 */
export const CONTEXT_SITE = "kent";

interface ContextData {
  attribution: string;
  roads: { k: string; w: number; lines: number[][] }[];
  rail: number[][];
  water: { w: number; p: number[] }[];
  areas: Record<"water" | "green" | "field" | "paved", number[][]>;
  buildings: { h: number; p: number[] }[];
}

const MAJOR = new Set(["motorway", "trunk", "primary", "secondary", "tertiary"]);
/** Building heights are flattened a little so the context reads as massing, never competing with the campus. */
const HEIGHT_SCALE = 0.6;
/** Where the baked shadows fall on the ground (x, z per metre of height): north-east, away from the key light in the south-west of every look. */
const SHADOW_DIR: [number, number] = [0.62, -0.34];
/** Fade from full strength near the plinth to the canvas colour by this distance (m). */
const FADE: [number, number] = [120, 520];

export const PALETTE = {
  light: { paved: "#e2e7ec", green: "#d3ead0", field: "#e2ecd6", water: "#cfe0ee", road: "#ffffff", minor: "#f5f7f9", rail: "#c3cbd4", building: "#fbfcfd", tree: "#8fd07c", shadow: "#d3dae1" },
  dark: { paved: "#0d151f", green: "#11241e", field: "#121a16", water: "#0c1d2d", road: "#1b2635", minor: "#141e2a", rail: "#26344a", building: "#3a4859", tree: "#4f9a6e", shadow: "#070c13" },
};

export function SiteContext() {
  const [data, setData] = useState<ContextData>();
  useEffect(() => {
    let live = true;
    fetch(`/context/${CONTEXT_SITE}.json`)
      .then((r) => (r.ok ? r.json() : undefined))
      .then((d) => live && d && setData(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  if (!data) return null;
  return <ContextMeshes data={data} />;
}

function ContextMeshes({ data }: { data: ContextData }) {
  const pal = tintContext(isDark() ? PALETTE.dark : PALETTE.light);
  const geo = useMemo(() => {
    const areas = (k: keyof ContextData["areas"]) => merge(data.areas[k].map(polygon));
    const major = data.roads.filter((r) => MAJOR.has(r.k));
    const minor = data.roads.filter((r) => !MAJOR.has(r.k));
    return {
      paved: areas("paved"),
      field: areas("field"),
      green: areas("green"),
      water: merge([...data.areas.water.map(polygon), ...data.water.map((w) => ribbons([w.p], w.w))]),
      major: merge(major.map((r) => ribbons(r.lines, r.w))),
      minor: merge(minor.map((r) => ribbons(r.lines, r.w))),
      rail: ribbons(data.rail, 1.8),
      buildings: merge(data.buildings.map((b) => block(b.p, height(b.h)))),
      shadows: merge(data.buildings.map((b) => castShadowOf(b.p, height(b.h)))),
    };
  }, [data]);

  const mat = useMemo(() => {
    const fade = srgb(C.bg);
    const m = (hex: string, lit = false) => fadeWithDistance(lit ? new MeshLambert(hex) : new MeshBasic(hex), fade);
    return {
      paved: m(pal.paved),
      field: m(pal.field),
      green: m(pal.green),
      water: m(pal.water),
      major: m(pal.road),
      minor: m(pal.minor),
      rail: m(pal.rail),
      buildings: m(pal.building, true),
      shadow: m(pal.shadow),
    };
  }, [pal]);

  // Flat layers stack just above the ground plane and grid (y = -0.02 / -0.01), under the building slab.
  return (
    <group name="site-context" position={[0, -0.02, 0]} raycast={() => null}>
      {geo.paved ? <mesh geometry={geo.paved} material={mat.paved} position-y={0.011} receiveShadow /> : null}
      {geo.field ? <mesh geometry={geo.field} material={mat.field} position-y={0.012} /> : null}
      {geo.water ? <mesh geometry={geo.water} material={mat.water} position-y={0.014} /> : null}
      {geo.minor ? <mesh geometry={geo.minor} material={mat.minor} position-y={0.015} /> : null}
      {geo.rail ? <mesh geometry={geo.rail} material={mat.rail} position-y={0.016} /> : null}
      {geo.major ? <mesh geometry={geo.major} material={mat.major} position-y={0.017} /> : null}
      {/* The clay model: soft-washed by the focus field, so the shapes still read beyond the campus. */}
      <group userData={{ focusSoft: true }}>
        {geo.green ? <mesh geometry={geo.green} material={mat.green} position-y={0.013} receiveShadow /> : null}
        {geo.shadows ? <mesh geometry={geo.shadows} material={mat.shadow} position-y={0.018} /> : null}
        {geo.buildings ? <mesh geometry={geo.buildings} material={mat.buildings} receiveShadow /> : null}
        <Trees data={data} tree={pal.tree} shadow={pal.shadow} />
      </group>
    </group>
  );
}

const height = (h: number) => Math.max(3, h * HEIGHT_SCALE);

/**
 * Low-poly trees: two instanced meshes (conifers, broadleaves) and one for
 * their ground shadows, so the whole wood is three draw calls. Each tree gets
 * a slightly different green.
 */
function Trees({ data, tree, shadow }: { data: ContextData; tree: string; shadow: string }) {
  const trees = useMemo(() => scatterTrees(data), [data]);
  const meshes = useMemo(() => {
    const fade = srgb(C.bg);
    const leaf = fadeWithDistance(new MeshLambertMaterial({ color: "#ffffff", vertexColors: true, flatShading: true }), fade);
    const shade = fadeWithDistance(new MeshBasic(shadow), fade);
    const base = new Color(tree);
    const tint = new Color();
    const o = new Object3D();
    const build = (list: Tree[], geo: BufferGeometry) => {
      const m = new InstancedMesh(geo, leaf, list.length);
      list.forEach((t, i) => {
        o.position.set(t.x, 0, t.z);
        o.rotation.set(0, t.shade * Math.PI * 2, 0);
        o.scale.set(t.r * 2, t.h, t.r * 2);
        o.updateMatrix();
        m.setMatrixAt(i, o.matrix);
        // Lighter and darker, a touch warmer or cooler: a wood, not a wallpaper.
        tint.copy(base).offsetHSL((t.shade - 0.5) * 0.05, (t.shade - 0.5) * 0.1, (t.shade - 0.5) * 0.12);
        m.setColorAt(i, tint);
      });
      m.computeBoundingSphere();
      m.raycast = () => null;
      return m;
    };
    const disc = new CircleGeometry(0.5, 8).rotateX(-Math.PI / 2);
    const shadows = new InstancedMesh(disc, shade, trees.length);
    trees.forEach((t, i) => {
      // A stretched disc from the trunk out along the shadow direction, about as long as the tree is tall.
      const len = t.h * 0.75;
      o.position.set(t.x + SHADOW_DIR[0] * len * 0.5, 0, t.z + SHADOW_DIR[1] * len * 0.5);
      o.rotation.set(0, Math.atan2(-SHADOW_DIR[1], SHADOW_DIR[0]), 0);
      o.scale.set(Math.max(t.r * 2, len), 1, t.r * 1.7);
      o.updateMatrix();
      shadows.setMatrixAt(i, o.matrix);
    });
    shadows.computeBoundingSphere();
    shadows.raycast = () => null;
    return [build(trees.filter((t) => t.kind === 0), coneTree()), build(trees.filter((t) => t.kind === 1), roundTree()), shadows];
  }, [trees, tree, shadow]);
  useEffect(
    () => () =>
      meshes.forEach((m) => {
        m.geometry.dispose();
        (m.material as Material).dispose();
        m.dispose();
      }),
    [meshes],
  );
  return (
    <>
      <primitive object={meshes[2]} position-y={0.019} />
      <primitive object={meshes[0]} />
      <primitive object={meshes[1]} />
    </>
  );
}

/* Geometry ----------------------------------------------------------- */

const pairs = (p: number[]) => {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
};

/** Shapes are drawn in XY with y = -z, then turned flat onto the ground. */
function shapeOf(p: number[]) {
  const pts = pairs(p);
  const s = new Shape();
  pts.forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  s.closePath();
  return s;
}

function polygon(p: number[]) {
  if (p.length < 6) return undefined;
  const g = new ShapeGeometry(shapeOf(p));
  g.rotateX(-Math.PI / 2);
  return g;
}

function block(p: number[], h: number) {
  if (p.length < 6) return undefined;
  const g = new ExtrudeGeometry(shapeOf(p), { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A building's shadow on the ground: the hull of its footprint and the footprint pushed away from the sun by its height. */
function castShadowOf(p: number[], h: number) {
  if (p.length < 6) return undefined;
  const dx = SHADOW_DIR[0] * h, dz = SHADOW_DIR[1] * h;
  const pts = pairs(p);
  const hull = convexHull([...pts, ...pts.map(([x, z]) => [x + dx, z + dz] as [number, number])]);
  return polygon(hull.flat());
}

function convexHull(pts: [number, number][]) {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], hi: [number, number][] = [];
  for (const p of s) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
    lo.push(p);
  }
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
    hi.push(p);
  }
  return [...lo.slice(0, -1), ...hi.slice(0, -1)];
}

/** Flat quads along each polyline, every segment stretched by half a width at both ends so joints close. */
function ribbons(lines: number[][], w: number) {
  const pos: number[] = [];
  const idx: number[] = [];
  const h = w / 2;
  for (const line of lines) {
    const pts = pairs(line);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.01) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      const nx = -uz * h, nz = ux * h;
      const sx = ax - ux * h, sz = az - uz * h;
      const ex = bx + ux * h, ez = bz + uz * h;
      const v = pos.length / 3;
      pos.push(sx + nx, 0, sz + nz, sx - nx, 0, sz - nz, ex - nx, 0, ez - nz, ex + nx, 0, ez + nz);
      idx.push(v, v + 2, v + 1, v, v + 3, v + 2);
    }
  }
  if (!pos.length) return undefined;
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

function merge(gs: (BufferGeometry | undefined)[]) {
  const list = gs.filter((g): g is BufferGeometry => !!g).map((g) => {
    // mergeGeometries needs matching attributes: keep position + normal only.
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g.index ? g.toNonIndexed() : g;
  });
  if (!list.length) return undefined;
  const m = mergeGeometries(list, false);
  list.forEach((g) => g.dispose());
  return m ?? undefined;
}

/* Materials ---------------------------------------------------------- */

class MeshBasic extends MeshBasicMaterial {
  constructor(hex: string) {
    super({ color: hex, toneMapped: false });
  }
}
class MeshLambert extends MeshLambertMaterial {
  constructor(hex: string) {
    super({ color: hex });
  }
}

/** Blends a material into the ground colour with distance from the campus, so the map dissolves at the edges. */
/** A hex colour as sRGB components: the fade mixes after the colour-space conversion, in output space. */
export function srgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// The map stops at the campus slab (each rectangle grown by a metre), so no bare ground shows between them.
const SLAB = CAMPUS_SLAB.map(([x0, z0, x1, z1]) => new Vector4(x0 - 1, z0 - 1, x1 + 1, z1 + 1));

/** Blends a material into the canvas colour with distance from the campus, and leaves the campus footprint itself empty. */
function fadeWithDistance<M extends Material>(m: M, to: Vector3) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFadeTo = { value: to };
    sh.uniforms.uFade = { value: FADE };
    sh.uniforms.uSite = { value: SLAB };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vCtxXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n{ vec4 cw = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\ncw = instanceMatrix * cw;\n#endif\nvCtxXZ = (modelMatrix * cw).xz; }");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vCtxXZ;\nuniform vec3 uFadeTo;\nuniform vec2 uFade;\nuniform vec4 uSite[${SLAB.length}];`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\nfor (int i = 0; i < ${SLAB.length}; i++) { vec4 r = uSite[i]; if (vCtxXZ.x > r.x && vCtxXZ.x < r.z && vCtxXZ.y > r.y && vCtxXZ.y < r.w) discard; }`)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uFadeTo, smoothstep(uFade.x, uFade.y, length(vCtxXZ)));");
  };
  m.customProgramCacheKey = () => "ctx-fade";
  return m;
}
