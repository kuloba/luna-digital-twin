import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { AdditiveBlending, type BufferGeometry, Color, InstancedMesh, type Material, MeshBasicMaterial, Object3D, Path, ShadowMaterial, Shape, ShapeGeometry, Vector3, Vector4 } from "three";
import { mix } from "@/lib/skins";
import { C, isDark } from "@/lib/theme";
import { FALL_U } from "./daylight";
import { arrived, CLEAR_U } from "./Focus";
import { lamps } from "./Sky";
import { CAMPUS_OUTLINE, CAMPUS_SLAB } from "@/sim/layout";
import { carModel, Mesher, type Pt, type RGB, rgb, SPECIES, treeModel, truckModel } from "./context-geometry";
import { type ContextData, scatterTrees, SiteMap, type Tree } from "./context-scatter";
import { buildSite, type Palette, type Site, type Spot } from "./context-site";

/**
 * The world around the campus, drawn from OpenStreetMap as an architect's clay
 * model: streets with kerbs, verges and markings, pale blocks with parapets
 * and roof plant, planting by species, parked cars and a little slow traffic,
 * all fading into the page with distance. It is unlit in the three.js sense:
 * a soft studio light is worked out per vertex, so it is cheap, matches the
 * page colour exactly, and never outshines the campus. The data is generated
 * per site by scripts/osm-context.mjs into public/context/<site>.json; with no
 * file the twin simply stands on plain ground.
 *
 * context-geometry.ts: mesh building and the tree and vehicle models.
 * context-scatter.ts: where trees go. context-site.ts: roads, buildings, fences.
 */
export const CONTEXT_SITE = "kent";

/** Fade from full strength near the campus to the canvas colour by this distance (m). */
const FADE: [number, number] = [110, 470];
/** Trees closer than this get the full model; the rest a lighter one. */
const NEAR_TREES = 150;

/** Everything is mixed from the look's own page, pale and line colours, with a breath of mint, so it follows every skin. */
function palette(): Palette {
  const dark = isDark();
  const { bg, line } = C;
  if (dark) {
    const g = (k: number, tint?: string, t = 0.25) => (tint ? mix(mix(bg, C.white, k), tint, t) : mix(bg, C.white, k));
    const leaf = "#3d7a5e";
    return {
      parcel: g(0.03), lawn: g(0.05, leaf, 0.1), mown: g(0.062, leaf, 0.13), green: g(0.05, leaf, 0.16), greenMown: g(0.06, leaf, 0.2),
      water: g(0.08, "#2c5f80", 0.3), sheen: g(0.16, "#5d93b4", 0.3), bank: g(0.09, leaf, 0.12),
      path: g(0.15), kerb: g(0.24), road: g(0.1), minor: g(0.085), yard: g(0.11), mark: g(0.36),
      ballast: g(0.12), sleeper: g(0.2), steel: g(0.36),
      wall: g(0.42), wallLow: g(0.32), cap: g(0.56), roof: g(0.27), seam: g(0.24), door: g(0.16), frame: g(0.5), glass: g(0.2, "#3a5a70", 0.3), lit: mix(g(0.4), "#ffdcae", 0.4),
      plant: g(0.44), fan: g(0.16), skylight: g(0.5, "#a9c4d2", 0.35), fence: g(0.4), hedge: g(0.24, leaf, 0.34), pole: g(0.44), lamp: "#ffe9cb", shadow: "#000000", pool: "#ffd9a8",
    };
  }
  const w = (k: number, tint?: string, t = 0.25) => (tint ? mix(mix(bg, "#ffffff", k), tint, t) : mix(bg, "#ffffff", k));
  const d = (k: number) => mix(bg, line, k);
  const leaf = "#8cc9a0";
  return {
    parcel: d(0.025), lawn: w(0.25, leaf, 0.16), mown: w(0.4, leaf, 0.2), green: w(0.2, leaf, 0.24), greenMown: w(0.35, leaf, 0.28),
    water: w(0.2, "#9fc6dc", 0.42), sheen: w(0.7, "#c4dfec", 0.4), bank: w(0.2, leaf, 0.3),
    path: w(0.75), kerb: d(0.2), road: d(0.075), minor: d(0.05), yard: d(0.06), mark: w(1),
    ballast: d(0.1), sleeper: d(0.24), steel: d(0.36),
    wall: w(0.95), wallLow: w(0.55), cap: "#ffffff", roof: w(0.35), seam: d(0.12), door: d(0.3), frame: w(1), glass: d(0.36), lit: d(0.3),
    plant: w(0.7), fan: d(0.4), skylight: w(0.5, "#b9d3df", 0.45), fence: d(0.4), hedge: w(0, leaf, 0.5), pole: d(0.36), lamp: "#ffffff", shadow: mix(line, "#101820", 0.55), pool: "#ffffff",
  };
}
const greens = () => (isDark() ? { a: mix(mix(C.bg, C.white, 0.3), "#3f8a66", 0.4), bark: mix(C.bg, C.white, 0.3) } : { a: mix(C.bg, "#7dbd92", 0.62), bark: mix(C.bg, C.line, 0.42) });

let cached: Promise<ContextData | undefined> | undefined;
const load = () =>
  (cached ??= fetch(`/context/${CONTEXT_SITE}.json`)
    .then((r) => (r.ok ? (r.json() as Promise<ContextData>) : undefined))
    .catch(() => undefined));

export function SiteContext() {
  const [data, setData] = useState<ContextData>();
  useEffect(() => {
    let live = true;
    void load().then((d) => live && d && setData(d));
    return () => {
      live = false;
    };
  }, []);
  if (!data) return null;
  return <ContextMeshes data={data} />;
}

/** Placement depends on the data alone, so a change of look only recolours. */
const planted = new WeakMap<ContextData, { map: SiteMap; trees: Tree[] }>();
function plan(data: ContextData) {
  let p = planted.get(data);
  if (!p) {
    const map = new SiteMap(data);
    planted.set(data, (p = { map, trees: scatterTrees(data, map) }));
  }
  return p;
}

function ContextMeshes({ data }: { data: ContextData }) {
  const world = useMemo(() => {
    const { map, trees } = plan(data);
    const pal = palette();
    const site = buildSite(data, map, pal);
    const mat = {
      ground: material({ cut: true }),
      solid: material({ lit: true }),
      shade: material({ soft: true, opacity: isDark() ? 0.8 : 0.34, color: pal.shadow }),
      pool: material({ add: true }),
    };
    return { site, mat, trees: treeMeshes(trees, mat.solid, mat.shade), parked: parkedMeshes(site, mat.solid), traffic: new Traffic(site, mat.solid), poolK: mat.pool.opacity, pools: isDark() ? lampPools(site.lamps, pal.pool) : undefined, falls: campusShadow() };
  }, [data]);
  useEffect(
    () => () => {
      const { site, mat, trees, parked, traffic, pools, falls } = world;
      [site.ground, site.solid, site.shade, pools, falls.geometry, falls.material, ...Object.values(mat)].forEach((x) => x?.dispose());
      [...trees, ...parked, ...traffic.meshes].forEach((m) => {
        m.geometry.dispose();
        m.dispose();
      });
    },
    [world],
  );
  useLayoutEffect(() => void (arrived.now = true), [world]);
  const still = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  useFrame((_, dt) => {
    if (!still) world.traffic.step(Math.min(dt, 0.1));
    if (world.pools) world.mat.pool.opacity = world.poolK * lamps.k;
  });

  const { site, mat, trees, parked, traffic, pools, falls } = world;
  // The flat layers sit just above the ground plane and grid (y = -0.02 / -0.01) and stop at the campus slab.
  // Washed only part way by the focus field, so the shapes still read beyond the campus.
  return (
    <group name="site-context" position={[0, -0.02, 0]} raycast={() => null} userData={{ focusSoft: true }}>
      <mesh geometry={site.ground} material={mat.ground} raycast={() => null} />
      <mesh geometry={site.solid} material={mat.solid} raycast={() => null} />
      <mesh geometry={site.shade} material={mat.shade} position-y={0.046} raycast={() => null} />
      {pools ? <mesh geometry={pools} material={mat.pool} position-y={0.06} renderOrder={1} raycast={() => null} /> : null}
      <mesh geometry={falls.geometry} material={falls.material} position-y={0.054} receiveShadow raycast={() => null} />
      {[...trees, ...parked, ...traffic.meshes].map((m) => (
        <primitive key={m.uuid} object={m} />
      ))}
    </group>
  );
}

/* Instances ------------------------------------------------------------ */

const o = new Object3D();
const tint = new Color();

function instanced(geo: BufferGeometry, mat: Material, n: number, each: (i: number, m: InstancedMesh) => void) {
  const m = new InstancedMesh(geo, mat, n);
  for (let i = 0; i < n; i++) each(i, m);
  m.computeBoundingSphere();
  m.raycast = () => null;
  return m;
}

/** A mesh per species near the campus, four lighter ones for the rest, and one for the shade under all of them. */
function treeMeshes(trees: Tree[], leaf: Material, shade: Material) {
  const { a, bark } = greens();
  const base = new Color(a);
  const b = rgb(bark);
  const trunk: RGB = [b[0] / base.r, b[1] / base.g, b[2] / base.b];
  // Species lean a little warmer or cooler, lighter or darker; each tree a touch more.
  const lean: [number, number, number][] = [[-0.02, 0, 0], [-0.045, 0.02, 0.02], [0.01, -0.02, -0.02], [0.035, -0.02, -0.045], [-0.055, -0.03, 0.045], [-0.01, -0.02, -0.015]];
  const k = isDark() ? 0.95 : 1;
  const group = (list: Tree[], species: number, near: boolean) =>
    instanced(treeModel(species, near, trunk), leaf, list.length, (i, m) => {
      const t = list[i];
      o.position.set(t.x, 0, t.z);
      o.rotation.set(0, t.shade * Math.PI * 2, 0);
      o.scale.set(t.r * 2, t.h, t.r * 2);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      const [h, s, l] = lean[t.species];
      const v = ((t.shade * 7.3) % 1) - 0.5;
      m.setColorAt(i, tint.copy(base).offsetHSL(h + v * 0.03, s, (l + v * 0.05) * k));
    });
  const out: InstancedMesh[] = [];
  const isNear = (t: Tree) => Math.hypot(t.x, t.z) < NEAR_TREES;
  for (let s = 0; s < SPECIES; s++) {
    const list = trees.filter((t) => t.species === s && isNear(t));
    if (list.length) out.push(group(list, s, true));
  }
  // Far off, the three broadleaves share one shape: only their size and green still tell.
  for (const [shape, kinds] of [[0, [0, 1, 4]], [2, [2]], [3, [3]], [5, [5]]] as [number, number[]][]) {
    const list = trees.filter((t) => kinds.includes(t.species) && !isNear(t));
    if (list.length) out.push(group(list, shape, false));
  }
  // Shade: a soft ellipse from the trunk out along the fall of the light.
  const disc = new Mesher(true);
  disc.disc(0, 0, 0.5, 0, [0, 0, 0], 0.95, 0, 9);
  out.push(
    instanced(disc.build(), shade, trees.length, (i, m) => {
      // Stands at the trunk, as tall as the tree; the shader lays it out along the light.
      const t = trees[i];
      o.position.set(t.x, 0.05, t.z);
      o.rotation.set(0, 0, 0);
      o.scale.set(t.r * 2.3, t.h, t.r * 2.5);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    }),
  );
  return out;
}

/** Vehicle paint: clay whites and greys, with a rare quiet blue or sand. */
function paint(v: number) {
  const g = isDark() ? mix(C.bg, C.white, 0.3 + ((v * 5.7) % 1) * 0.35) : mix("#ffffff", C.line, 0.04 + ((v * 5.7) % 1) * 0.3);
  return tint.set(v > 0.93 ? mix(g, "#4f6d8f", 0.4) : v > 0.88 ? mix(g, "#a08f78", 0.4) : g);
}

function park(m: InstancedMesh, i: number, s: Spot) {
  o.position.set(s.x, 0.03, s.z);
  o.rotation.set(0, Math.atan2(-s.uz, s.ux), 0);
  o.scale.setScalar(1);
  o.updateMatrix();
  m.setMatrixAt(i, o.matrix);
}

function parkedMeshes(site: Site, mat: Material) {
  return [[site.cars, carModel()] as const, [site.lorries, truckModel()] as const]
    .filter(([list]) => list.length)
    .map(([list, geo]) =>
      instanced(geo, mat, list.length, (i, m) => {
        park(m, i, list[i]);
        m.setColorAt(i, paint(list[i].v));
      }),
    );
}

interface Route {
  pts: Pt[];
  /** Distance along the route at each point. */
  at: number[];
  len: number;
  lane: number;
}

/** A few cars and lorries keeping to the right at a stroll; matrices are written in place, nothing is allocated per frame. */
class Traffic {
  readonly meshes: InstancedMesh[] = [];
  private cars: { mesh: InstancedMesh; i: number; r: Route; dir: 1 | -1; s: number; v: number }[] = [];
  constructor(site: Site, mat: Material) {
    const routes = site.routes.map(({ pts, w }): Route => {
      const at = [0];
      for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      return { pts, at, len: at[at.length - 1], lane: w >= 11 ? 3.7 : w / 4 };
    });
    const plan = routes.flatMap((r, k) => {
      const n = Math.min(12, Math.floor(r.len / 75));
      return Array.from({ length: n }, (_, i) => ({ r, dir: (i % 2 ? 1 : -1) as 1 | -1, s: ((i + 0.6 * ((i * 0.618) % 1)) / n) * r.len, truck: i % 5 === 2, v: ((i * 0.377 + k * 0.21) % 1) * 0.86 }));
    });
    for (const truck of [false, true]) {
      const list = plan.filter((p) => p.truck === truck);
      if (!list.length) continue;
      const mesh = instanced(truck ? truckModel() : carModel(), mat, list.length, (i, m) => m.setColorAt(i, paint(list[i].v)));
      // They roam the whole map, so there is nothing to cull.
      mesh.frustumCulled = false;
      mesh.name = "traffic";
      this.meshes.push(mesh);
      // One pace per lane, so nobody drives through anybody.
      list.forEach((p, i) => this.cars.push({ mesh, i, r: p.r, dir: p.dir, s: p.s, v: p.dir > 0 ? 6.5 : 5.8 }));
    }
    this.step(0);
  }
  step(dt: number) {
    for (const c of this.cars) {
      const { r, dir } = c;
      c.s += c.v * dt * dir;
      if (c.s > r.len) c.s -= r.len;
      else if (c.s < 0) c.s += r.len;
      let k = 1;
      while (k < r.at.length - 1 && r.at[k] < c.s) k++;
      const a = r.pts[k - 1], b = r.pts[k], L = r.at[k] - r.at[k - 1] || 1, t = (c.s - r.at[k - 1]) / L;
      const ux = ((b[0] - a[0]) / L) * dir, uz = ((b[1] - a[1]) / L) * dir;
      o.position.set(a[0] + (b[0] - a[0]) * t - uz * r.lane, 0.03, a[1] + (b[1] - a[1]) * t + ux * r.lane);
      o.rotation.set(0, Math.atan2(-uz, ux), 0);
      // Grow in and shrink out over a car length at the ends of the road.
      o.scale.setScalar(Math.max(0.001, Math.min(1, c.s / 12, (r.len - c.s) / 12)));
      o.updateMatrix();
      c.mesh.setMatrixAt(c.i, o.matrix);
    }
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}

/** Faint warm light under the street lamps (dark looks only). */
function lampPools(lamps: Spot[], hex: string) {
  const m = new Mesher(true);
  const warm = rgb(hex);
  for (const l of lamps) m.disc(l.x + l.ux * 2.4, l.z + l.uz * 2.4, 7.5, 0, warm, 0.1, 0, 14);
  return m.build();
}

/** Catches the campus's own real shadows on the ground around it, with the campus cut out. */
function campusShadow() {
  const s = new Shape();
  ([[-90, -90], [96, -90], [96, 80], [-90, 80]] as Pt[]).forEach(([x, z], i) => (i ? s.lineTo(x, -z) : s.moveTo(x, -z)));
  const hole = new Path();
  CAMPUS_OUTLINE.forEach(([x, z], i) => (i ? hole.lineTo(x, -z) : hole.moveTo(x, -z)));
  s.holes.push(hole);
  return { geometry: new ShapeGeometry(s).rotateX(-Math.PI / 2), material: new ShadowMaterial({ color: "#000000", opacity: isDark() ? 0.5 : 0.13, depthWrite: false }) };
}

/* Materials ---------------------------------------------------------- */

/** A hex colour as sRGB components: the fade mixes after the colour-space conversion, in output space. */
export function srgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return new Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

// The map stops at the campus slab (each rectangle grown by a hand), so no bare ground shows between them.
const SLAB = CAMPUS_SLAB.map(([x0, z0, x1, z1]) => new Vector4(x0 - 0.1, z0 - 0.1, x1 + 0.1, z1 + 0.1));

/**
 * One unlit, vertex-coloured material in four forms, all dissolving into the
 * canvas colour with distance from the campus: `lit` adds the studio light per
 * vertex (sky from above, key and fill from where Scene.tsx has them), `cut`
 * leaves the campus footprint empty, `soft` and `add` fade by transparency.
 */
/** Shade follows the light: a building's layer slides by its height, a tree's disc stretches out from the trunk. */
/**
 * Trees between the eye and the campus sink away once you are zoomed in, so nothing hides the crop. From the crown,
 * the line of sight is followed down to crop height; where it lands inside the campus, that tree is in the way.
 */
const CLEARING = `
#ifdef USE_INSTANCING
if (uClear > 0.0 && instanceMatrix[1].y > 1.5) {
  vec2 along = vec2(viewMatrix[0][2], viewMatrix[2][2]) / max(viewMatrix[1][2], 0.1);
  float girth = 0.5 * length(instanceMatrix[0].xyz);
  float hides = 0.0;
  for (int k = 1; k <= 3; k++) {
    vec2 q = instanceMatrix[3].xz - along * max(0.0, instanceMatrix[1].y * float(k) / 3.0 - 1.0);
    for (int i = 0; i < ${SLAB.length}; i++) {
      vec2 d = max(uSite[i].xy - q, q - uSite[i].zw);
      hides = max(hides, 1.0 - smoothstep(girth, girth + 1.0, max(d.x, d.y)));
    }
  }
  transformed *= 1.0 - uClear * hides;
}
#endif`;

const FALL = `{
  #ifdef USE_INSTANCING
  float fl = length(uFall), fh = instanceMatrix[1].y;
  vec2 fs = vec2(instanceMatrix[0].x, instanceMatrix[2].z), fd = uFall / max(fl, 1e-4);
  transformed.xz = (fd * (position.x * (fs.x + fh * fl * 0.75) + fh * fl * 0.34) + vec2(-fd.y, fd.x) * position.z * fs.y) / fs;
  #else
  transformed.xz += uFall * color.r;
  #endif
}`;

function material({ lit, cut, soft, add, opacity = 1, color = "#ffffff" }: { lit?: boolean; cut?: boolean; soft?: boolean; add?: boolean; opacity?: number; color?: string }) {
  const clear = !!(soft || add);
  // The shade mesh carries only alpha; its colour comes from the look.
  const m = new MeshBasicMaterial({ color, vertexColors: true, toneMapped: false, transparent: clear, depthWrite: !clear, opacity });
  if (add) m.blending = AdditiveBlending;
  const to = srgb(C.bg);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFadeTo = { value: to };
    sh.uniforms.uFade = { value: FADE };
    sh.uniforms.uSite = { value: SLAB };
    Object.assign(sh.uniforms, FALL_U, CLEAR_U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vCtxXZ;\nvarying float vCtxDepth;\nuniform vec2 uFall;\nuniform vec3 uFrom;\nuniform float uClear;\nuniform vec4 uSite[" + SLAB.length + "];").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
${soft ? FALL : ""}${lit || soft ? CLEARING : ""}
{
  vec4 cw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cw = instanceMatrix * cw;
  #endif
  vCtxXZ = (modelMatrix * cw).xz;
  vCtxDepth = -(modelViewMatrix * cw).z;
  ${soft ? "vColor.rgb = vec3(1.0);" : ""}
  ${
    lit
      ? `vec3 cn = normal;
  #ifdef USE_INSTANCING
  mat3 im = mat3(instanceMatrix);
  cn = im * (cn / vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])));
  #endif
  cn = normalize(cn);
  float key = max(0.0, dot(cn, uFrom) * 0.8 + 0.2);
  float fill = max(0.0, dot(cn, vec3(0.728, 0.485, -0.485)));
  vColor.rgb *= mix(0.34, 0.6, cn.y * 0.5 + 0.5) + 0.42 * key + 0.24 * fill;`
      : ""
  }
}`,
    );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec2 vCtxXZ;\nvarying float vCtxDepth;\nuniform vec3 uFadeTo;\nuniform vec2 uFade;\nuniform vec4 uSite[${SLAB.length}];`)
      .replace(
        "#include <clipping_planes_fragment>",
        cut ? `#include <clipping_planes_fragment>\nfor (int i = 0; i < ${SLAB.length}; i++) { vec4 r = uSite[i]; if (vCtxXZ.x > r.x && vCtxXZ.x < r.z && vCtxXZ.y > r.y && vCtxXZ.y < r.w) discard; }` : "#include <clipping_planes_fragment>",
      )
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
// Pulled far out, the ground runs behind the camera: dissolve before its near plane cuts a straight edge.
float ctxFade = max(smoothstep(uFade.x, uFade.y, length(vCtxXZ)), 1.0 - smoothstep(4.0, 38.0, vCtxDepth));
${clear ? "gl_FragColor.a *= 1.0 - ctxFade;" : "gl_FragColor.rgb = mix(gl_FragColor.rgb, uFadeTo, ctxFade);"}`,
      );
  };
  m.customProgramCacheKey = () => `ctx${lit ? "-lit" : ""}${cut ? "-cut" : ""}${soft ? "-soft" : ""}${add ? "-add" : ""}`;
  return m;
}
