import type { ThreeEvent } from "@react-three/fiber";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type BufferGeometry, type Camera, Color, DynamicDrawUsage, type Group, InstancedBufferAttribute, InstancedMesh, type Intersection, type Material, Matrix4, Object3D, type Raycaster, SRGBColorSpace, Vector3 } from "three";
import { C, isDark } from "@/lib/theme";
import { CANOPY_HIGH, CANOPY_LOW, CUCUMBER_STAGES, RIPEN_PER_DAY, RIPENESS_STAGES, rowYield } from "@/sim/cv";
import { twin, useTwin, type CvLens, type HeatLayer } from "@/sim/store";
import { bandT, CANOPY_SENSOR_Y, climateAt, heatRange, rampRGB } from "@/sim/climate-field";
import type { CompartmentCv, Plant } from "@/sim/types";
import { cropUniforms, fruitMaterial, leafMaterial } from "./crop-material";
import { DETAIL_H, foliageGeometry, GUTTER_TOP, hash, type Level, type Passes, stemZ } from "./plant-geometry";
import { FRUIT_SLOTS, fruitGeometry, type FruitLevel, trussStalkGeometry } from "./plant-detail";
import { clockNow } from "@/lib/clock";

/**
 * The glasshouse crop: every plant, truss and fruit, and the lens markers over
 * them. The house around it (glass, gutters, bots) is in Glasshouse.tsx.
 *
 * Each compartment is three instanced draws at every zoom: plants (foliage,
 * stem and flowers in one mesh), fruit, and truss stalks when close. Only the
 * plants near the view are kept in the draws, nearest first, so zooming in
 * spends its triangles on what is on screen.
 */

const tmp = new Object3D();
const col = new Color();

const TRUSS_MAX = 9;

const FIELD = new Color("#dfe5dc");
const tint = new Color();

/**
 * What the crop is painted with: a crop vision lens, or, while the climate
 * heat map is on, the climate at each plant. Climate wins: the heat map is the
 * question being asked, and the fruit steps back to a neutral grey (as on the
 * pest lens) so the leaves carry the colour.
 */
type Paint = CvLens | "climate";
function scenePaint(st: { cropVision: boolean; cvLens: CvLens; layers: { heat: HeatLayer } }): Paint {
  return st.layers.heat ? "climate" : sceneLens(st);
}
const paintKey = (st: Parameters<typeof scenePaint>[0]) => (st.layers.heat ? `climate:${st.layers.heat}` : sceneLens(st));

/** Leaf colour for the climate at a plant: the field blended from the canopy sensors around it, against the compartment's band. */
function climateLeafColor(st: ReturnType<typeof twin>, compId: string, p: Plant, base: string) {
  const heat = st.layers.heat;
  if (!heat) return col.set(base);
  const v = climateAt(st.sim, compId, heat, p.x, CANOPY_SENSOR_Y, p.z);
  if (v === null) return col.set(base).lerp(FIELD, 0.55);
  const [r, g, b] = rampRGB(bandT(v, heatRange(st.sim, compId, heat)));
  return col.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace);
}

function leafColor(paint: Paint, st: ReturnType<typeof twin>, compId: string, p: Plant, base: string) {
  return paint === "climate" ? climateLeafColor(st, compId, p, base) : lensLeafColor(paint, p, base);
}

function lensLeafColor(lens: CvLens, p: Plant, base: string) {
  if (lens === "pests" && p.seen.pest && p.seen.pestLevel > 0.08) {
    // Start from the washed-out field and push toward the legend colour, so a
    // flagged plant always reads warmer than its neighbours (blending back to
    // the base leaf green made light patches look healthier than the rest).
    tint.set(p.seen.pest === "Botrytis" ? C.red : C.amber);
    return col.set(base).lerp(FIELD, 0.55).lerp(tint, Math.min(1, 0.45 + p.seen.pestLevel));
  }
  if (lens === "growth") {
    // Head height vs. 3.15 m target: blue = behind, green = on, amber = stretched.
    const d = p.seen.height - 3.15;
    if (d < -0.08) return col.set("#5b8fd6");
    if (d > 0.1) return col.set("#d9a43c");
    return col.set("#3f9a56");
  }
  if (lens === "yield" || lens === "pests") return col.set(base).lerp(FIELD, 0.55);
  return col.set(base);
}

/**
 * Level of detail, by the orthographic camera's px per metre: whole site,
 * glasshouse, aisle, and rounder fruit for the closest views. Hysteresis keeps
 * it from flickering at a threshold.
 */
const STEPS = [
  { up: 10.5, down: 9.5 },
  { up: 50, down: 46 },
  { up: 84, down: 76 },
];
/** `?lod=far` stops at the glasshouse level at every zoom (for comparing frame time). */
const TOP = typeof location !== "undefined" && new URLSearchParams(location.search).get("lod") === "far" ? 1 : 3;
/** Fruit is a few pixels wide until much closer than that, so it steps later than the leaves. */
const FRUIT_STEPS = [
  { up: 17, down: 15.5 },
  { up: 72, down: 66 },
  { up: 150, down: 138 },
];
const lod = { level: 1 as FruitLevel, fruit: 1 as FruitLevel };
function step(level: FruitLevel, steps: typeof STEPS, zoom: number): FruitLevel {
  while (level < TOP && zoom > steps[level].up) level++;
  while (level > 0 && zoom < steps[level - 1].down) level--;
  return level;
}
function stepLevel(zoom: number) {
  lod.level = step(lod.level, STEPS, zoom);
  lod.fruit = step(lod.fruit, FRUIT_STEPS, zoom);
}
const STILL = typeof matchMedia !== "undefined" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;

export const noRaycast = () => null;

/**
 * The lens the crop is painted with. With crop vision off the plants show as
 * they are: plain foliage and fruit in its own colour, with no pest, growth or
 * yield paint and no markers, whatever lens was last picked.
 */
function sceneLens(st: { cropVision: boolean; cvLens: CvLens }): CvLens {
  return st.cropVision ? st.cvLens : "ripeness";
}

/** Fruit colour for a lens; `r` is the fruit's own ripeness. */
function fruitColor(lens: Paint, r: number, stages: { color: string }[], out: Color) {
  if (lens === "ripeness" || lens === "growth") {
    // Continuous between stages, so a truss shows its spread from stem to tip.
    const x = Math.max(0, Math.min(stages.length - 1, r));
    const i = Math.min(stages.length - 2, Math.floor(x));
    return out.set(stages[i].color).lerp(tint.set(stages[i + 1].color), Math.min(1, x - i));
  }
  if (lens === "yield") return r >= 3.4 ? out.set("#cf3326") : out.set("#c9cfc6");
  return out.set("#cfd5cc");
}

/** While the view moves: metres it may slide or widen before the plants in it are worked out (and sent to the GPU) again. That much more is kept round it. */
const STEP = 1;
/** Metres past the view's edge at which a plant itself, and then the shadow it throws, can no longer show; a little more before it is dropped again. */
const PLANT_IN = 2.2;
const SHADOW_IN = 4.8;
const LINGER = 1.2;
/** Up close, plants outside this much of the view (1 = its edge) are drawn with the glasshouse-level leaves: that is under the panels and in the soft edge. */
const FINE = 0.7;
const FINE_LINGER = 0.06;
/** The turning part of a view matrix. */
const TURN = [0, 1, 2, 4, 5, 6, 8, 9, 10];
const ndc = new Vector3();
const eye = new Vector3();

/**
 * Instances kept per plant: the full set lives in plain arrays, and the plants
 * in view are packed into the mesh's own buffers in drawing order.
 */
class Field {
  mesh: InstancedMesh;
  matrix: Float32Array;
  color?: Float32Array;
  /** Instances in use for each plant. */
  used: Uint8Array;
  per: number;
  constructor(geometry: BufferGeometry, material: Material, plants: number, per: number, tinted: boolean) {
    this.per = per;
    this.mesh = new InstancedMesh(geometry, material, plants * per);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.matrix = new Float32Array(plants * per * 16);
    this.used = new Uint8Array(plants);
    if (tinted) {
      this.color = new Float32Array(plants * per * 3);
      this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(plants * per * 3), 3);
      this.mesh.instanceColor.setUsage(DynamicDrawUsage);
    }
    // Plants are culled one by one below, and picked by their own boxes.
    this.mesh.frustumCulled = false;
    this.mesh.raycast = noRaycast;
  }
  pack(order: Uint16Array, n: number) {
    const m = this.mesh;
    const im = m.instanceMatrix.array as Float32Array;
    const ic = m.instanceColor?.array as Float32Array | undefined;
    let at = 0;
    for (let k = 0; k < n; k++) {
      const i = order[k];
      const from = i * this.per;
      const len = this.used[i];
      im.set(this.matrix.subarray(from * 16, (from + len) * 16), at * 16);
      if (ic && this.color) ic.set(this.color.subarray(from * 3, (from + len) * 3), at * 3);
      at += len;
    }
    m.count = at;
    m.visible = at > 0;
    send(m.instanceMatrix, at * 16);
    if (m.instanceColor) send(m.instanceColor, at * 3);
  }
}

/** Upload only the part of a buffer that is in use. */
function send(a: InstancedBufferAttribute, count: number) {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count);
  a.needsUpdate = true;
}

/** World height of a truss, from its scanned position up the plant. */
function trussY(h: number, height: number) {
  return CANOPY_LOW + h * (CANOPY_HIGH - CANOPY_LOW) * ((height - 0.2) / 3.1);
}

/** Shared foliage buffers with this compartment's own flower counts beside them. */
function withFlowers(src: BufferGeometry, iFlowers: InstancedBufferAttribute) {
  const g = src.clone();
  for (const name of Object.keys(src.attributes)) g.setAttribute(name, src.attributes[name]);
  g.setIndex(src.index);
  g.setAttribute("iFlowers", iFlowers);
  return g;
}

/** Plants rewritten per frame, shared by the compartments, so a lens change or a scan never lands as one long frame. */
const REWRITE = 160;
const budget = { time: -1, left: REWRITE };
/** How far crop vision has drawn the fruit out of the leaves, eased. */
const push = { now: 0 };

/** Pick boxes around the plant's axis: the bush, and the bare stem with its hanging trusses. [half x, half z, y0, y1 (0 = head)] */
const PICK = [
  [0.46, 0.5, 1.25, 0],
  [0.32, 0.3, 0.62, 1.4],
];

function buildCrop(comp: CompartmentCv) {
  const plants = comp.rows.flatMap((r) => r.plantIds);
  const n = plants.length;
  const isTomato = comp.crop === "TOMATO";
  const fruitMax = isTomato ? FRUIT_SLOTS.length : 2;
  const flowers = new Float32Array(n);
  const iFlowers = new InstancedBufferAttribute(new Float32Array(n), 1);
  const bushes = ([0, 1, 2] as Level[]).map((l) => withFlowers(foliageGeometry(comp.crop, l), iFlowers));
  const bush = new Field(bushes[1], leafMaterial, n, 1, true);
  bush.mesh.castShadow = bush.mesh.receiveShadow = true;
  // The shadow pass draws the core and simple fronds of every plant near the view; the picture draws the leaves of those in it.
  bush.mesh.onBeforeShadow = (_r, _o, _c, _s, geometry) => {
    geometry.setDrawRange(0, (geometry.userData.passes as Passes).shadow);
    bush.mesh.count = casters;
  };
  bush.mesh.onAfterShadow = (_r, _o, _c, _s, geometry) => {
    const p = geometry.userData.passes as Passes;
    geometry.setDrawRange(p.start, p.count);
    bush.mesh.count = fine;
  };
  bush.used.fill(1);
  // The plants round the edge of a close view, in simpler leaves. They share the bushes' own numbers and throw their shadow from there.
  const iFringe = new InstancedBufferAttribute(new Float32Array(n), 1);
  const fringe = new Field(withFlowers(bushes[1], iFringe), leafMaterial, n, 1, true);
  fringe.mesh.receiveShadow = true;
  fringe.mesh.visible = false;
  fringe.matrix = bush.matrix;
  fringe.color = bush.color;
  fringe.used = bush.used;
  const fruit = new Field(fruitGeometry(comp.crop, 1), fruitMaterial, n, TRUSS_MAX * fruitMax, true);
  fruit.mesh.receiveShadow = true;
  const stalk = isTomato ? new Field(trussStalkGeometry(), fruitMaterial, n, TRUSS_MAX, true) : undefined;
  stalk?.color?.fill(1);
  const pos = plants.map((id) => comp.plants[id]);

  const order = new Uint16Array(n);
  const shown = new Uint8Array(n);
  const depth = new Float32Array(n);
  /** Plants in view, and with the ones whose shadow is. */
  let count = 0;
  let casters = 0;
  /** Of those in view, the ones with the current level's leaves; the rest are the fringe. */
  let fine = 0;
  let level: FruitLevel | -1 = -1;
  let fruitLevel: FruitLevel | -1 = -1;
  let packed = false;
  const lastView = new Matrix4();
  const lastProj = new Matrix4();
  const frameView = new Matrix4();
  const frameProj = new Matrix4();
  let slack = 0;

  /** Is the view still within a step of the last one looked at, and facing the same way? */
  const near = (camera: Camera) => {
    const a = lastView.elements, b = camera.matrixWorldInverse.elements;
    for (const i of TURN) if (Math.abs(a[i] - b[i]) > 1e-5) return false;
    const p = lastProj.elements, q = camera.projectionMatrix.elements;
    const slide = Math.max(Math.abs(a[12] - b[12]), Math.abs(a[13] - b[13]));
    const widen = Math.max(Math.abs((1 + q[12]) / q[0] - (1 + p[12]) / p[0]), Math.abs((1 + q[13]) / q[5] - (1 + p[13]) / p[5]), Math.abs((1 - q[12]) / q[0] - (1 - p[12]) / p[0]), Math.abs((1 - q[13]) / q[5] - (1 - p[13]) / p[5]));
    return slide + widen < STEP;
  };

  /** Which plants are in view; true when the set changed. */
  const cull = (camera: Camera) => {
    const still = frameView.equals(camera.matrixWorldInverse) && frameProj.equals(camera.projectionMatrix);
    frameView.copy(camera.matrixWorldInverse);
    frameProj.copy(camera.projectionMatrix);
    // At rest the margin is trimmed again, so a still view draws no more than it must.
    if (packed && (still ? !slack : slack > 0 && near(camera))) return false;
    slack = still || !packed ? 0 : STEP;
    lastView.copy(camera.matrixWorldInverse);
    lastProj.copy(camera.projectionMatrix);
    const mx = camera.projectionMatrix.elements[0];
    const my = camera.projectionMatrix.elements[5];
    let changed = !packed;
    for (let i = 0; i < n; i++) {
      eye.set(pos[i].x, 1.8, pos[i].z).applyMatrix4(camera.matrixWorldInverse);
      depth[i] = -eye.z;
      ndc.copy(eye).applyMatrix4(camera.projectionMatrix);
      // Metres outside the view, along whichever edge is furthest.
      const off = Math.max((Math.abs(ndc.x) - 1) / mx, (Math.abs(ndc.y) - 1) / my);
      const mid = level < 2 || Math.max(Math.abs(ndc.x), Math.abs(ndc.y)) < FINE + (slack ? slack * mx : 0) + (shown[i] === 3 ? FINE_LINGER : 0);
      const on = off < PLANT_IN + slack + (shown[i] >= 2 ? LINGER : 0) ? (mid ? 3 : 2) : off < SHADOW_IN + slack + (shown[i] ? LINGER : 0) ? 1 : 0;
      if (on !== shown[i]) {
        shown[i] = on;
        changed = true;
      }
    }
    if (!changed) return false;
    count = casters = fine = 0;
    for (let i = 0; i < n; i++) {
      if (shown[i]) order[casters++] = i;
      if (shown[i] >= 2) count++;
      if (shown[i] === 3) fine++;
    }
    // Plants in view first (the middle of a close view, then its edge), then those that only throw a shadow into it. Nearest
    // first, so hidden leaves are rejected before they are shaded.
    order.subarray(0, casters).sort((a, b) => shown[b] - shown[a] || depth[a] - depth[b]);
    return true;
  };

  const draw = (camera: Camera, dirty: boolean) => {
    if (level !== lod.level) {
      level = lod.level;
      bush.mesh.geometry = bushes[Math.min(2, level)];
      dirty = true;
      // Which plants get the fine leaves depends on the level too.
      packed = false;
    }
    if (fruitLevel !== lod.fruit) {
      fruitLevel = lod.fruit;
      fruit.mesh.geometry = fruitGeometry(comp.crop, fruitLevel);
    }
    if (!cull(camera) && !dirty) return;
    packed = true;
    bush.pack(order, casters);
    bush.mesh.count = fine;
    const f = iFlowers.array as Float32Array;
    for (let k = 0; k < fine; k++) f[k] = flowers[order[k]];
    send(iFlowers, fine);
    fringe.mesh.visible = count > fine;
    if (count > fine) {
      const rest = order.subarray(fine, count);
      fringe.pack(rest, rest.length);
      const e = iFringe.array as Float32Array;
      for (let k = 0; k < rest.length; k++) e[k] = flowers[rest[k]];
      send(iFringe, rest.length);
    }
    fruit.pack(order, count);
    if (!stalk) return;
    if (level >= 2) stalk.pack(order, count);
    else stalk.mesh.visible = false;
  };

  // Picking tests a couple of boxes per plant: exact enough to touch, and far cheaper than every leaf and fruit.
  bush.mesh.raycast = (ray: Raycaster, hits: Intersection[]) => {
    const { origin: o, direction: d } = ray.ray;
    let best = Infinity;
    let id = -1;
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      for (const [hx, hz, y0, y1] of PICK) {
        const top = y1 || GUTTER_TOP + bush.matrix[i * 16 + 5] * DETAIL_H;
        const x0 = (p.x - hx - o.x) / d.x, x1 = (p.x + hx - o.x) / d.x;
        const z0 = (p.z - hz - o.z) / d.z, z1 = (p.z + hz - o.z) / d.z;
        const a = (y0 - o.y) / d.y, b = (top - o.y) / d.y;
        const near = Math.max(Math.min(x0, x1), Math.min(a, b), Math.min(z0, z1));
        const far = Math.min(Math.max(x0, x1), Math.max(a, b), Math.max(z0, z1));
        if (near <= far && far > ray.near && near < best) {
          best = near;
          id = i;
        }
      }
    }
    if (id < 0 || best > ray.far) return;
    // `instanceId` is the plant's own number here, whatever order it was drawn in.
    hits.push({ distance: best, point: ray.ray.at(best, new Vector3()), object: bush.mesh, instanceId: id });
  };

  /** Foliage colour and flowers of one plant. */
  const paintBush = (i: number, p: Plant, st: ReturnType<typeof twin>, lens: Paint, now: number) => {
    const fresh = Math.max(0, 1 - (now - p.scannedAt) / 6000);
    // Under a lens the plants keep only a hint of their own variation, so equal readings look equal.
    const own = lens === "ripeness" ? 1 : 0.35;
    leafColor(lens, st, comp.id, p, isTomato ? "#4f9a40" : "#5aa345");
    col.offsetHSL((hash(i * 3.3) - 0.5) * 0.035 * own, (hash(i * 5.7) - 0.5) * 0.1 * own, (hash(i * 7.9) - 0.5) * 0.07 * own + fresh * 0.14);
    col.toArray(bush.color!, i * 3);
    flowers[i] = p.seen.flowers;
  };

  /** Everything else about one plant: its head height, and where its fruit hangs and how ripe it is. */
  const layPlant = (i: number, p: Plant, lens: Paint, shift: number, now: number) => {
    const sy = (p.seen.height - GUTTER_TOP) / DETAIL_H;
    // Alternate plants turn half round, with a lean of their own.
    const w = 0.95 + hash(i * 2.1) * 0.13;
    tmp.position.set(p.x, GUTTER_TOP, p.z);
    tmp.rotation.set(0, (hash(i * 1.3) - 0.5) * 0.3, 0);
    tmp.scale.set(i % 2 ? w : -w, sy, w);
    tmp.updateMatrix();
    tmp.matrix.toArray(bush.matrix, i * 16);

    const stages = isTomato ? RIPENESS_STAGES : CUCUMBER_STAGES;
    const fresh = Math.max(0, 1 - (now - p.scannedAt) / 6000);
    let fi = 0;
    let si = 0;
    p.seen.trusses.forEach((tr, t) => {
      if (t >= TRUSS_MAX) return;
      const ripe = Math.max(0, Math.min(5.6, tr.ripeness + shift));
      const y = trussY(tr.h, p.seen.height);
      // Trusses leave the stem into the aisles, alternating sides up the plant.
      const yaw = (t % 2 ? 0 : Math.PI) + (((t * 37) % 5) - 2) * 0.2 + (hash(i * 3.1 + t) - 0.5) * 0.3;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const z = p.z + stemZ((y - GUTTER_TOP) / sy) * w;
      if (stalk) put(stalk.matrix, (i * TRUSS_MAX + si++) * 16, p.x + 0.012 * cos, y, z - 0.012 * sin, cos, sin, 1, 1, 0);
      for (let k = 0; k < Math.min(fruitMax, tr.fruits); k++) {
        const at = i * TRUSS_MAX * fruitMax + fi++;
        // The fruit nearest the stem set first and colours first.
        const r = Math.max(0, Math.min(5.6, ripe + (isTomato ? 0.45 - k * 0.2 : -k * 0.6)));
        if (isTomato) {
          const s = FRUIT_SLOTS[k];
          const x = s.x + 0.012;
          const size = 0.031 + Math.min(3.5, r) * 0.0047 + hash(i + t * 7.7 + k) * 0.003;
          put(fruit.matrix, at * 16, p.x + x * cos + s.z * sin, y + s.y, z - x * sin + s.z * cos, cos, sin, size, k % 2 ? -1 : 1, 0);
        } else {
          // Cucumbers hang from the leaf axil, swung clear of the stem, and lengthen toward pick size.
          const out = 0.1 + k * 0.07;
          const side = k ? 0.06 : -0.02;
          put(fruit.matrix, at * 16, p.x + out * cos + side * sin, y + 0.03, z - out * sin + side * cos, cos, sin, 0.13 + Math.min(4.6, r) * 0.045, 1, 0.16 + k * 0.1);
        }
        const fc = fruitColor(lens, r, stages, col);
        if (fresh > 0) fc.lerp(tint.set("#ffffff"), fresh * 0.55);
        fc.toArray(fruit.color!, at * 3);
      }
    });
    fruit.used[i] = fi;
    if (stalk) stalk.used[i] = si;
  };

  const dispose = () => {
    bushes.forEach((g) => g.dispose());
    fringe.mesh.geometry.dispose();
    for (const f of [bush, fringe, fruit, stalk]) f?.mesh.dispose();
  };
  return { plants, pos, bush, fringe, fruit, stalk, draw, paintBush, layPlant, dispose };
}

/** A turned (yaw), evenly scaled and optionally mirrored or tilted instance matrix, written straight into the array. */
function put(m: Float32Array, o: number, x: number, y: number, z: number, cos: number, sin: number, s: number, flip: number, tilt: number) {
  const c = Math.cos(tilt) * s;
  const n = Math.sin(tilt) * s;
  // Columns: x (out along the truss), y (up), z (across).
  m[o] = cos * c; m[o + 1] = n; m[o + 2] = -sin * c; m[o + 3] = 0;
  m[o + 4] = -cos * n; m[o + 5] = c; m[o + 6] = sin * n; m[o + 7] = 0;
  m[o + 8] = sin * s * flip; m[o + 9] = 0; m[o + 10] = cos * s * flip; m[o + 11] = 0;
  m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
}

export function Plants({ comp }: { comp: CompartmentCv }) {
  // Rows and plants are fixed for a compartment; what the camera saw is read from the store as it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const crop = useMemo(() => buildCrop(comp), [comp.id]);
  /** Plants still to be rewritten (1), and whether leaf colours need another pass. */
  const todo = useRef(new Uint8Array(crop.plants.length));
  const leavesDirty = useRef(false);
  const seenAt = useRef(new Float64Array(crop.plants.length));

  const refresh = (limit: number) => {
    const st = twin();
    const plants = st.sim.cv[comp.id].plants;
    const lens = scenePaint(st);
    const shift = st.viewDays * RIPEN_PER_DAY[comp.crop];
    const now = clockNow();
    let left = limit;
    let wrote = leavesDirty.current;
    crop.plants.forEach((id, i) => {
      const lay = left > 0 && todo.current[i];
      if (!lay && !leavesDirty.current) return;
      crop.paintBush(i, plants[id], st, lens, now);
      if (!lay) return;
      crop.layPlant(i, plants[id], lens, shift, now);
      todo.current[i] = 0;
      left--;
      wrote = true;
    });
    leavesDirty.current = false;
    return { wrote, left };
  };

  useLayoutEffect(() => {
    todo.current.fill(1);
    refresh(Infinity);
    return crop.dispose;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crop]);

  useEffect(
    () =>
      useTwin.subscribe((st, prev) => {
        const cv = st.sim.cv[comp.id];
        if (paintKey(st) !== paintKey(prev) || st.viewDays !== prev.viewDays) {
          todo.current.fill(1);
          leavesDirty.current = true;
        } else if (cv !== prev.sim.cv[comp.id]) {
          // Only plants the camera has just passed, and those still fading from the flash.
          const now = clockNow();
          crop.plants.forEach((id, i) => {
            const at = cv.plants[id].scannedAt;
            if (at === seenAt.current[i] && now - at > 8000) return;
            seenAt.current[i] = at;
            todo.current[i] = 1;
          });
        }
        if (st.layers.heat && st.sim !== prev.sim) leavesDirty.current = true;
      }),
    [comp.id, crop],
  );

  useFrame(({ camera, clock }, dt) => {
    const zoom = (camera as unknown as { zoom: number }).zoom;
    const t = clock.elapsedTime;
    if (budget.time !== t) {
      budget.time = t;
      budget.left = REWRITE;
      stepLevel(zoom);
      if (isDark()) cropUniforms.uTone.value.set(0.48, 0.5, 0.4);
      else cropUniforms.uTone.value.set(0.76, 0.8, 0.62);
      cropUniforms.uLens.value = scenePaint(twin()) === "ripeness" ? 0 : 1;
      cropUniforms.uAir.value.set(t, STILL?.matches ? 0 : Math.max(0, Math.min(1, (zoom - 14) / 26)));
      // Pulled back, fruit grows and steps out of the leaves so a truss still reads as a dot of colour.
      const far = 1 - Math.max(0, Math.min(1, (zoom - 7) / 38));
      // Reading fruit with crop vision does the same at any zoom.
      const st = twin();
      const read = st.cropVision && !st.layers.heat && (st.cvLens === "ripeness" || st.cvLens === "yield") ? 0.42 : 0;
      push.now += (read - push.now) * Math.min(1, dt * 5);
      cropUniforms.uFruit.value.set(1 + far * 1.1, Math.max(Math.sqrt(far) * 0.32, push.now));
      camera.updateMatrixWorld();
    }
    const { wrote, left } = refresh(budget.left);
    budget.left = left;
    crop.draw(camera, wrote);
  });

  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta > 4 || e.instanceId === undefined) return;
      // From Today, the glasshouse is somewhere to land.
      if (twin().exec) return twin().land("GH");
      // From the whole-site view the first click steps into the glasshouse; plants are picked from inside it.
      if (twin().focus === "SITE") return twin().flyToZone("GH");
      const p = crop.pos[e.instanceId];
      if (p) twin().selectPlant(p.id, p.row);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (e.instanceId === undefined) return;
      const p = crop.pos[e.instanceId];
      if (p) twin().hover(p.row);
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      twin().hover(undefined);
      document.body.style.cursor = "";
    },
  };

  return (
    <group>
      <primitive object={crop.bush.mesh} {...handlers} />
      <primitive object={crop.fringe.mesh} />
      <primitive object={crop.fruit.mesh} />
      {crop.stalk && <primitive object={crop.stalk.mesh} />}
    </group>
  );
}

/** Yield lens: a coloured strip under each row (kg/m² ready in the next 7 days). */
export function YieldStrips({ comp }: { comp: CompartmentCv }) {
  const lens = useTwin(sceneLens);
  // The compartment changes every second: only count while the lens is on.
  const values = useMemo(() => (lens === "yield" ? comp.rows.map((r) => rowYield(comp, r)) : []), [comp, lens]);
  if (lens !== "yield") return null;
  return (
    <group>
      {comp.rows.map((r, i) => {
        const v = values[i];
        const t = Math.max(0, Math.min(1, (v - 0.5) / 1.2));
        const c = new Color("#e8eef4").lerp(new Color("#1f8a4c"), t);
        return (
          <mesh key={r.id} position={[r.x, 0.09, (r.z0 + r.z1) / 2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[1.45, r.z1 - r.z0]} />
            <meshBasicMaterial color={c} transparent opacity={0.9} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Pest lens: hotspot rings + markers where the camera flagged pressure. */
export function PestBeacons({ comp }: { comp: CompartmentCv }) {
  const lens = useTwin(sceneLens);
  const spots = useMemo(() => {
    const out: { x: number; z: number; level: number; kind: string }[] = [];
    for (const p of Object.values(comp.plants)) if (p.seen.pest && p.seen.pestLevel > 0.28) out.push({ x: p.x, z: p.z, level: p.seen.pestLevel, kind: p.seen.pest });
    return out;
  }, [comp]);
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.children.forEach((ch, i) => {
      const s = 1 + Math.sin(clock.elapsedTime * 2.2 + i) * 0.15;
      ch.scale.set(s, 1, s);
    });
  });
  if (lens !== "pests") return null;
  return (
    <group ref={ref}>
      {spots.map((s, i) => (
        <group key={i} position={[s.x, 0.1, s.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.5, 0.62 + s.level * 0.5, 24]} />
            <meshBasicMaterial color={s.kind === "Botrytis" ? C.red : C.amber} transparent opacity={0.75} toneMapped={false} />
          </mesh>
          <mesh position={[0, 3.9, 0]}>
            <octahedronGeometry args={[0.2 + s.level * 0.16, 0]} />
            <meshBasicMaterial color={s.kind === "Botrytis" ? C.red : C.amber} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
