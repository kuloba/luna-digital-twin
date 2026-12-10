import type { ThreeEvent } from "@react-three/fiber";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, Color, DoubleSide, SRGBColorSpace, ExtrudeGeometry, Frustum, Matrix4, type Group, type InstancedMesh, type Mesh, type MeshBasicMaterial, Object3D, Shape } from "three";
import { C } from "@/lib/theme";
import { CANOPY_HIGH, CANOPY_LOW, CUCUMBER_STAGES, RIPEN_PER_DAY, RIPENESS_STAGES, rowYield } from "@/sim/cv";
import { COMPARTMENTS } from "@/sim/layout";
import { twin, useTwin, type CvLens, type HeatLayer } from "@/sim/store";
import { bandT, CANOPY_SENSOR_Y, climateAt, heatRange, rampRGB } from "@/sim/climate-field";
import type { CompartmentCv, Plant, RowCv } from "@/sim/types";
import { Pickable } from "./primitives";
import { bushGeometry, calyxGeometry, cucumberClusterGeometry, LEGACY, trussGeometry } from "./plant-geometry";
import { blossomGeometry, cucumberGeometry, DETAIL_H, FRUIT_SLOTS, GUTTER_TOP, leafGeometry, sepalGeometry, stemGeometry, tomatoGeometry, trussStalkGeometry } from "./plant-detail";
import { clockNow } from "@/lib/clock";

/**
 * The glasshouse crop twin. Every plant, truss and fruit drawn here comes
 * from the LUNA camera rails' last scan (`plant.seen`) — not from photos.
 * Lenses re-colour the same geometry: ripeness, 7-day yield, pest pressure,
 * growth (head height vs. target).
 */

const tmp = new Object3D();
const col = new Color();
const ROOF_SPAN = 4.667;
const EAVE = 4.2;
const RIDGE = 5.05;

export function Glasshouse() {
  return (
    <group>
      <Roof />
      {/* compartment partitions */}
      {[-39.5, -20.5].map((x) => (
        <mesh key={x} position={[x, EAVE / 2, 18]}>
          <boxGeometry args={[0.06, EAVE, 28]} />
          <meshStandardMaterial color={C.glass} transparent opacity={0.16} depthWrite={false} />
        </mesh>
      ))}
      {COMPARTMENTS.map((c) => (
        <Compartment key={c.id} id={c.id} bounds={c.bounds} />
      ))}
    </group>
  );
}

function Roof() {
  const geo = useMemo(() => {
    const shape = new Shape();
    shape.moveTo(-ROOF_SPAN / 2, 0);
    shape.lineTo(0, RIDGE - EAVE);
    shape.lineTo(ROOF_SPAN / 2, 0);
    shape.lineTo(-ROOF_SPAN / 2, 0);
    return new ExtrudeGeometry(shape, { depth: 28, bevelEnabled: false });
  }, []);
  const spans = useMemo(() => Array.from({ length: 12 }, (_, i) => -58 + ROOF_SPAN / 2 + i * ROOF_SPAN), []);
  const focus = useTwin((s) => s.focus);
  const close = focus === "GH";
  return (
    <group>
      {spans.map((x) => (
        <group key={x} position={[x, EAVE, 4]}>
          <mesh geometry={geo} renderOrder={3}>
            <meshStandardMaterial color={C.glass} transparent opacity={close ? 0.04 : 0.1} depthWrite={false} roughness={0.1} />
          </mesh>
          <lineSegments renderOrder={3}>
            <edgesGeometry args={[geo, 20]} />
            <lineBasicMaterial color={C.glassEdge} transparent opacity={close ? 0.35 : 0.7} />
          </lineSegments>
        </group>
      ))}
      {/* truss beams */}
      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} position={[-30, EAVE - 0.05, 4 + i * 4]}>
          <boxGeometry args={[56, 0.1, 0.08]} />
          <meshStandardMaterial color="#c9d4de" />
        </mesh>
      ))}
    </group>
  );
}

function Compartment({ id, bounds }: { id: string; bounds: [number, number, number, number] }) {
  const comp = useTwin((s) => s.sim.cv[id]);
  const rows = comp.rows;
  const x0 = bounds[0];
  const width = bounds[2] - bounds[0];
  return (
    <group>
      {/* ground cover + concrete paths */}
      <mesh position={[(bounds[0] + bounds[2]) / 2, 0.06, 18.6]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[width - 0.4, 24]} />
        <meshStandardMaterial color="#eef1ec" roughness={1} />
      </mesh>
      {rows.map((r) => (
        <RowFixture key={r.id} id={r.id} x={r.x} z0={r.z0} z1={r.z1} />
      ))}
      {!LEGACY && <Substrate comp={comp} />}
      <Plants comp={comp} />
      {/* High-wire crops (tomato, cucumber) are scanned by a slender bot riding the
          heating-pipe rail between rows; the overhead gantry fits low crops
          (leafy greens, cannabis, ornamentals) and stays available for those. */}
      {comp.crop === "TOMATO" || comp.crop === "CUCUMBER" ? <ScoutBot id={id} /> : <ScanGantry id={id} x0={x0} width={width} />}
      <YieldStrips comp={comp} />
      <PestBeacons comp={comp} />
    </group>
  );
}

/** Gutter, heating pipes and an invisible pick box per row. */
function RowFixture({ id, x, z0, z1 }: { id: string; x: number; z0: number; z1: number }) {
  const len = z1 - z0;
  const zc = (z0 + z1) / 2;
  return (
    <Pickable id={id}>
      <mesh position={[x, 0.5, zc]} castShadow receiveShadow>
        <boxGeometry args={[0.36, 0.12, len]} />
        <meshStandardMaterial color="#f5f7f9" />
      </mesh>
      {[-0.42, 0.42].map((dx) => (
        <mesh key={dx} position={[x + dx, 0.14, zc]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.035, 0.035, len, 6]} />
          <meshStandardMaterial color="#b9c3cd" metalness={0.5} roughness={0.35} />
        </mesh>
      ))}
      {/* drip line along the slabs */}
      <mesh position={[x + 0.075, 0.645, zc]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.008, 0.008, len - 0.4, 5]} />
        <meshStandardMaterial color="#23272b" roughness={0.6} />
      </mesh>
      {/* high wire */}
      <mesh position={[x, 3.6, zc]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.012, 0.012, len, 4]} />
        <meshBasicMaterial color="#9aa8b6" />
      </mesh>
      <mesh position={[x, 1.8, zc]} visible={false}>
        <boxGeometry args={[1.2, 3.6, len]} />
      </mesh>
    </Pickable>
  );
}

/**
 * Rockwool on the gutter: a white-wrapped slab under each plant and the
 * propagation block it was planted in, where the stem starts. Two instanced
 * meshes per compartment.
 */
function Substrate({ comp }: { comp: CompartmentCv }) {
  const slabs = useRef<InstancedMesh>(null);
  const blocks = useRef<InstancedMesh>(null);
  // Positions never change: lay out once per compartment, not on every scan.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => Object.values(comp.plants), [comp.id]);
  useLayoutEffect(() => {
    const s = slabs.current;
    const b = blocks.current;
    if (!s || !b) return;
    list.forEach((p, i) => {
      tmp.rotation.set(0, 0, 0);
      tmp.position.set(p.x, GUTTER_TOP + 0.038, p.z - 0.3);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();
      s.setMatrixAt(i, tmp.matrix);
      tmp.position.set(p.x, GUTTER_TOP + 0.11, p.z - 0.5);
      tmp.rotation.set(0, (i % 3) * 0.2 - 0.2, 0);
      tmp.updateMatrix();
      b.setMatrixAt(i, tmp.matrix);
    });
    s.instanceMatrix.needsUpdate = true;
    b.instanceMatrix.needsUpdate = true;
    s.computeBoundingSphere();
    b.computeBoundingSphere();
  }, [list]);
  return (
    <group>
      <instancedMesh ref={slabs} args={[undefined, undefined, list.length]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[0.2, 0.075, 1]} />
        <meshStandardMaterial color="#f4f4f0" roughness={0.55} />
      </instancedMesh>
      <instancedMesh ref={blocks} args={[undefined, undefined, list.length]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[0.1, 0.07, 0.1]} />
        <meshStandardMaterial color="#c9bc9c" roughness={1} />
      </instancedMesh>
    </group>
  );
}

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
  // A breath of the leaf green keeps it reading as a plant, not a swatch.
  return col.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace).lerp(tint.set(base), 0.12);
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
 * Level of detail. From the site and compartment views each plant is one
 * merged bush with its trusses as small clusters; zoomed in to a few rows the
 * bushes swap for the close-up crop (stems, twine, leaves, single fruit) from
 * plant-detail.ts. Hysteresis keeps it from flickering at the threshold.
 * Zoom is the orthographic camera's px per metre.
 */
const NEAR_IN = 34;
const NEAR_OUT = 29;
const lod = { near: false };
/** `?lod=far` keeps the bushes at every zoom (for comparing frame time). */
const FAR_ONLY = LEGACY || (typeof location !== "undefined" && new URLSearchParams(location.search).get("lod") === "far");
const noRaycast = () => null;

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

function Plants({ comp }: { comp: CompartmentCv }) {
  const stems = useRef<InstancedMesh>(null);
  const leaves = useRef<InstancedMesh>(null);
  const fruits = useRef<InstancedMesh>(null);
  const flowers = useRef<InstancedMesh>(null);
  const calyx = useRef<InstancedMesh>(null);
  const far = useRef<Group>(null);
  const near = useRef<Group>(null);
  const plants = useMemo(() => comp.rows.flatMap((r) => r.plantIds), [comp.rows]);
  const isTomato = comp.crop === "TOMATO";
  const leafBase = isTomato ? "#5e8c48" : "#60904c";
  const LEAVES_PER = 1;
  const bush = useMemo(() => bushGeometry(comp.crop), [comp.crop]);
  const truss = useMemo(() => (isTomato || LEGACY ? trussGeometry() : cucumberClusterGeometry()), [isTomato]);
  const crown = useMemo(calyxGeometry, []);

  useFrame(({ camera }) => {
    const z = (camera as unknown as { zoom: number }).zoom;
    lod.near = !FAR_ONLY && z > (lod.near ? NEAR_OUT : NEAR_IN);
    if (far.current) far.current.visible = !lod.near;
    if (near.current) near.current.visible = lod.near;
    if (coreShown.current !== lod.near) layoutBushes();
  });

  /**
   * Close up, the bush shrinks to a core: it keeps the plant full and soft,
   * while the real leaves, stems and trusses around it carry the detail.
   */
  const coreShown = useRef(false);
  const layoutBushes = () => {
    const l = leaves.current;
    if (!l) return;
    const core = lod.near;
    coreShown.current = core;
    plants.forEach((pid, i) => {
      const p = comp.plants[pid];
      const h = p.seen.height;
      // One merged bush per plant, turned and mirrored so neighbours never repeat.
      // The core sits inside the leafy part only, above the de-leafed stems.
      const base = core ? 1.2 : 0.56;
      tmp.position.set(p.x, base, p.z);
      tmp.rotation.set(0, i * 2.17 + (p.z * 1.3) % 6.28, 0);
      const w = (0.94 + ((i * 7) % 5) * 0.03) * (core ? 0.66 : 1);
      tmp.scale.set(i % 2 ? w : -w, (h - base) * (core ? 0.98 : 1), w);
      tmp.updateMatrix();
      l.setMatrixAt(i, tmp.matrix);
    });
    l.instanceMatrix.needsUpdate = true;
    l.computeBoundingSphere();
  };

  // Static geometry: stems, leaves, truss placement.
  useLayoutEffect(() => {
    const s = stems.current;
    const l = leaves.current;
    if (!s || !l) return;
    plants.forEach((pid, i) => {
      const p = comp.plants[pid];
      const h = p.seen.height;
      tmp.rotation.set(0, 0, 0);
      tmp.position.set(p.x, 0.56 + (h - 0.56) / 2, p.z);
      tmp.scale.set(1, h - 0.56, 1);
      tmp.updateMatrix();
      s.setMatrixAt(i, tmp.matrix);
    });
    s.instanceMatrix.needsUpdate = true;
    s.computeBoundingSphere();
    layoutBushes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.plants, plants]);

  // Colours + truss transforms follow the latest scan.
  useEffect(() => {
    const apply = () => {
      const st = twin();
      const c = st.sim.cv[comp.id];
      const lens = scenePaint(st);
      const now = clockNow();
      const f = fruits.current;
      const l = leaves.current;
      const fl = flowers.current;
      const cx = calyx.current;
      if (!f || !l || !fl || !cx) return;
      const stages = isTomato ? RIPENESS_STAGES : CUCUMBER_STAGES;
      // Time scrubber: shift each truss along its ripening curve (history or forecast).
      const shift = st.viewDays * RIPEN_PER_DAY[isTomato ? "TOMATO" : "CUCUMBER"];
      plants.forEach((pid, i) => {
        const p = c.plants[pid];
        const fresh = Math.max(0, 1 - (now - p.scannedAt) / 6000);
        const leaf = leafColor(lens, st, comp.id, p, leafBase);
        l.setColorAt(i, col.copy(leaf).offsetHSL(((i * 37) % 9) * 0.002 - 0.008, 0, ((i * 13) % 7) * 0.008 - 0.024 + fresh * 0.12));
        for (let t = 0; t < TRUSS_MAX; t++) {
          const idx = i * TRUSS_MAX + t;
          const seen = p.seen.trusses[t];
          const tr = seen && shift ? { ...seen, ripeness: Math.max(0, Math.min(5.6, seen.ripeness + shift)) } : seen;
          if (!tr) {
            tmp.scale.setScalar(0.0001);
            tmp.position.set(p.x, 0, p.z);
            tmp.updateMatrix();
            f.setMatrixAt(idx, tmp.matrix);
            cx.setMatrixAt(idx, tmp.matrix);
            continue;
          }
          const side = t % 2 ? 1 : -1;
          const y = trussY(tr.h, p.seen.height);
          // Trusses hang just proud of the foliage, so the crop reads from the iso view.
          tmp.rotation.set(0, t * 1.9, 0);
          tmp.position.set(p.x + side * 0.44, y, p.z + ((t * 37) % 5) * 0.09 - 0.18);
          if (isTomato || LEGACY) {
            const size = isTomato ? 0.095 + Math.sqrt(tr.fruits) * 0.03 : 0.06;
            tmp.scale.set(size, isTomato ? size : 0.1 + tr.ripeness * 0.04, size);
          } else if (isTomato) {
            const size = 0.095 + Math.sqrt(tr.fruits) * 0.03;
            tmp.scale.set(size, size, size);
          } else {
            // A pair of hanging cucumbers that lengthen as they size up.
            tmp.rotation.set(0, side > 0 ? 0 : Math.PI, 0);
            tmp.scale.set(0.1, 0.06 + Math.min(4.6, tr.ripeness) * 0.03, 0.1);
          }
          tmp.updateMatrix();
          f.setMatrixAt(idx, tmp.matrix);
          // A green calyx crown on each tomato, so ripeness reads as fruit and not as heat-map colour.
          if (!isTomato) tmp.scale.setScalar(0.0001);
          tmp.updateMatrix();
          cx.setMatrixAt(idx, tmp.matrix);
          let c2: Color;
          if (lens === "ripeness" || lens === "growth") c2 = col.set(stages[Math.max(0, Math.min(5, Math.floor(tr.ripeness)))].color);
          else if (lens === "yield") c2 = tr.ripeness >= 3.4 ? col.set("#cf3326") : col.set("#c9cfc6");
          else c2 = col.set("#cfd5cc");
          if (fresh > 0) c2.lerp(col.clone().set("#ffffff"), fresh * 0.55);
          f.setColorAt(idx, c2);
        }
        // Flowers at the head.
        tmp.position.set(p.x, p.seen.height - 0.05, p.z + 0.1);
        tmp.rotation.set(0, 0, 0);
        const fs = isTomato ? 0.035 + p.seen.flowers * 0.008 : 0.0001;
        tmp.scale.setScalar(lens === "ripeness" ? fs : 0.0001);
        tmp.updateMatrix();
        fl.setMatrixAt(i, tmp.matrix);
      });
      f.instanceMatrix.needsUpdate = true;
      cx.instanceMatrix.needsUpdate = true;
      if (f.instanceColor) f.instanceColor.needsUpdate = true;
      if (l.instanceColor) l.instanceColor.needsUpdate = true;
      fl.instanceMatrix.needsUpdate = true;
      // Culling bounds must follow the instances. Left to three, they are worked out on the
      // first frame, before any truss was placed, around the origin: the trusses were then
      // culled as soon as the origin left the view, so fruit vanished on zooming in.
      f.computeBoundingSphere();
      cx.computeBoundingSphere();
      fl.computeBoundingSphere();
    };
    apply();
    return useTwin.subscribe((st, prev) => {
      if (st.sim.cv[comp.id] !== prev.sim.cv[comp.id] || paintKey(st) !== paintKey(prev) || st.viewDays !== prev.viewDays || (st.layers.heat && st.sim !== prev.sim)) apply();
    });
  }, [comp.id, isTomato, leafBase, plants]);

  const handlers = (list: string[], per: number) => ({
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta > 4 || e.instanceId === undefined) return;
      // From Today, the glasshouse is somewhere to land.
      if (twin().exec) return twin().land("GH");
      // From the whole-site view the first click steps into the glasshouse; plants are picked from inside it.
      if (twin().focus === "SITE") return twin().flyToZone("GH");
      const pid = list[Math.floor(e.instanceId / per)];
      const p = comp.plants[pid];
      if (p) twin().selectPlant(pid, p.row);
    },
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      if (e.instanceId === undefined) return;
      const p = comp.plants[list[Math.floor(e.instanceId / per)]];
      if (p) twin().hover(p.row);
      document.body.style.cursor = "pointer";
    },
    onPointerOut: () => {
      twin().hover(undefined);
      document.body.style.cursor = "";
    },
  });

  return (
    <group>
      {/* The lush bush is the foliage at every zoom; only stems and fruit swap for the close-up. */}
      <instancedMesh ref={leaves} args={[bush, undefined, plants.length]} castShadow receiveShadow {...handlers(plants, LEAVES_PER)}>
          <meshStandardMaterial vertexColors roughness={0.82} />
        </instancedMesh>
      <group ref={far}>
        <instancedMesh ref={stems} args={[undefined, undefined, plants.length]}>
          <cylinderGeometry args={[0.025, 0.03, 1, 5]} />
          <meshStandardMaterial color="#5d7f3e" roughness={0.9} />
        </instancedMesh>
        {/* Trusses are a few pixels across at most zooms: a light fruit cluster and no shadow pass keeps 5,400 of them cheap. */}
        <instancedMesh ref={fruits} args={[truss, undefined, plants.length * TRUSS_MAX]} {...handlers(plants, TRUSS_MAX)}>
          <meshStandardMaterial roughness={0.3} />
        </instancedMesh>
        <instancedMesh ref={calyx} args={[crown, undefined, plants.length * TRUSS_MAX]} raycast={noRaycast}>
          <meshStandardMaterial color="#2f6e22" roughness={0.8} flatShading />
        </instancedMesh>
      </group>
      <group ref={near} visible={false}>
        {comp.rows.map((r) => (
          <RowDetail key={r.id} comp={comp} row={r} leafBase={leafBase} handlers={handlers} />
        ))}
      </group>
      <instancedMesh ref={flowers} args={[undefined, undefined, plants.length]}>
        <octahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color="#f4d03f" emissive="#f4d03f" emissiveIntensity={0.3} />
      </instancedMesh>
    </group>
  );
}

/** Trusses drawn a quarter larger than life, with their fruit, to stay legible at row distance. */
const TRUSS_SCALE = 1.25;
/** Trusses hang at the outside of the bush (it is the foliage at every zoom), not hidden inside it. */
const OUT = 0.12;
const frustum = new Frustum();
const projScreen = new Matrix4();
/** Rows refreshed per frame, so a scan never lands as one long frame. */
const budget = { frame: -1, left: 3 };

/** World height of a truss, from its scanned position up the plant. */
function trussY(h: number, height: number) {
  return CANOPY_LOW + h * (CANOPY_HIGH - CANOPY_LOW) * ((height - 0.2) / 3.1);
}


/**
 * One row of close-up crop. Each row is its own set of instanced meshes, so
 * rows outside the view are culled whole; colours are only worked out while
 * the close-up is showing (and once when it first appears).
 */
function RowDetail({
  comp,
  row,
  leafBase,
  handlers,
}: {
  comp: CompartmentCv;
  row: RowCv;
  leafBase: string;
  handlers: (list: string[], per: number) => Record<string, unknown>;
}) {
  const isTomato = comp.crop === "TOMATO";
  // Fruit slots per truss: a tomato truss carries up to six, a cucumber node one or two.
  const FRUIT_MAX = isTomato ? FRUIT_SLOTS.length : 2;
  const ids = row.plantIds;
  const n = ids.length;
  const stemRef = useRef<InstancedMesh>(null);
  const leafRef = useRef<InstancedMesh>(null);
  const stalkRef = useRef<InstancedMesh>(null);
  const fruitRef = useRef<InstancedMesh>(null);
  const capRef = useRef<InstancedMesh>(null);
  const dirty = useRef(true);
  const variant = COMPARTMENTS.findIndex((c) => c.id === comp.id);
  const geo = useMemo(
    () => ({
      stem: stemGeometry(comp.crop),
      leaf: leafGeometry(comp.crop, Math.max(0, variant)),
      stalk: trussStalkGeometry(),
      fruit: isTomato ? tomatoGeometry() : cucumberGeometry(),
      cap: isTomato ? sepalGeometry() : blossomGeometry(),
    }),
    [comp.crop, isTomato, variant],
  );

  // Stems and leaves: placed once per plant, scaled to its head height.
  useLayoutEffect(() => {
    const s = stemRef.current;
    const l = leafRef.current;
    if (!s || !l) return;
    ids.forEach((pid, i) => {
      const p = comp.plants[pid];
      const sy = (p.seen.height - GUTTER_TOP) / DETAIL_H;
      const j = Math.sin(i * 12.9898 + p.x * 78.233) * 0.5;
      tmp.position.set(p.x, GUTTER_TOP, p.z);
      tmp.rotation.set(0, j * 0.15, 0);
      tmp.scale.set(1, sy, 1);
      tmp.updateMatrix();
      s.setMatrixAt(i, tmp.matrix);
      // Alternate plants turn half round and mirror, so the leaf pattern never repeats along the row.
      tmp.rotation.set(0, (i % 2) * Math.PI + j * 0.5, 0);
      const w = 0.95 + ((i * 7) % 5) * 0.025;
      tmp.scale.set(i % 3 === 1 ? -w : w, sy, w);
      tmp.updateMatrix();
      l.setMatrixAt(i, tmp.matrix);
    });
    s.instanceMatrix.needsUpdate = true;
    l.instanceMatrix.needsUpdate = true;
    s.computeBoundingSphere();
    l.computeBoundingSphere();
    // Laid out once per row; head heights move by millimetres a day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const apply = () => {
    const st = twin();
    const c = st.sim.cv[comp.id];
    const lens = scenePaint(st);
    const now = clockNow();
    const l = leafRef.current;
    const sk = stalkRef.current;
    const f = fruitRef.current;
    const cp = capRef.current;
    if (!l || !sk || !f || !cp) return;
    const stages = isTomato ? RIPENESS_STAGES : CUCUMBER_STAGES;
    const shift = st.viewDays * RIPEN_PER_DAY[isTomato ? "TOMATO" : "CUCUMBER"];
    // Parked at the plant (not the origin) so each row's culling bounds stay tight.
    let px = 0;
    let pz = 0;
    const hidden = (idx: number, m: InstancedMesh) => {
      tmp.position.set(px, 1.5, pz);
      tmp.scale.setScalar(0);
      tmp.updateMatrix();
      m.setMatrixAt(idx, tmp.matrix);
    };
    ids.forEach((pid, i) => {
      const p = c.plants[pid];
      px = p.x;
      pz = p.z;
      const fresh = Math.max(0, 1 - (now - p.scannedAt) / 6000);
      // Leaves a shade lighter than the bush core inside them, so the plant reads in depth.
      l.setColorAt(i, col.copy(leafColor(lens, st, comp.id, p, leafBase)).offsetHSL(((i * 37) % 9) * 0.002 - 0.008, 0.02, ((i * 13) % 7) * 0.008 + 0.02 + fresh * 0.12));
      for (let t = 0; t < TRUSS_MAX; t++) {
        const ti = i * TRUSS_MAX + t;
        const tr = p.seen.trusses[t];
        if (!tr) {
          hidden(ti, sk);
          for (let k = 0; k < FRUIT_MAX; k++) {
            hidden(ti * FRUIT_MAX + k, f);
            hidden(ti * FRUIT_MAX + k, cp);
          }
          continue;
        }
        const ripe = Math.max(0, Math.min(5.6, tr.ripeness + shift));
        const y = trussY(tr.h, p.seen.height);
        // Trusses leave the stem into the aisles, alternating sides up the plant.
        const yaw = (t % 2 ? 0 : Math.PI) + (((t * 37) % 5) - 2) * 0.22;
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        if (isTomato) {
          tmp.position.set(p.x + OUT * cos, y, p.z - OUT * sin);
          tmp.rotation.set(0, yaw, 0);
          tmp.scale.setScalar(TRUSS_SCALE);
          tmp.updateMatrix();
          sk.setMatrixAt(ti, tmp.matrix);
        } else hidden(ti, sk);
        for (let k = 0; k < FRUIT_MAX; k++) {
          const fi = ti * FRUIT_MAX + k;
          if (k >= tr.fruits) {
            hidden(fi, f);
            hidden(fi, cp);
            continue;
          }
          // The fruit nearest the stem set first and colours first.
          const r = Math.max(0, Math.min(5.6, ripe + (isTomato ? 0.45 - k * 0.2 : -k * 0.6)));
          if (isTomato) {
            const [sx0, sy, sz] = FRUIT_SLOTS[k].map((v) => v * TRUSS_SCALE);
            const sx = sx0 + OUT;
            tmp.position.set(p.x + sx * cos + sz * sin, y + sy, p.z - sx * sin + sz * cos);
            tmp.rotation.set(0, yaw + k * 1.3, 0);
            // A touch larger than life, so a truss's colour spread reads at row distance.
            tmp.scale.setScalar(0.03 + Math.min(3.5, r) * 0.0045);
          } else {
            // Cucumbers hang straight from the leaf axil and lengthen toward pick size.
            const out = OUT + 0.06 + k * 0.05;
            tmp.position.set(p.x + out * cos + (k ? 0.04 : 0) * sin, y - 0.01, p.z - out * sin + (k ? 0.04 : 0) * cos);
            // Swung out from the stem, so fruit never reads as more stem.
            tmp.rotation.set(0, yaw, k ? 0.42 : 0.3);
            tmp.scale.setScalar(0.12 + Math.min(4.6, r) * 0.042);
          }
          tmp.updateMatrix();
          f.setMatrixAt(fi, tmp.matrix);
          // Sepals on every tomato; a flower only on cucumbers that have just set.
          if (!isTomato && r > 1.4) hidden(fi, cp);
          else cp.setMatrixAt(fi, tmp.matrix);
          const fc = fruitColor(lens, r, stages, col);
          if (fresh > 0) fc.lerp(tint.set("#ffffff"), fresh * 0.55);
          f.setColorAt(fi, fc);
        }
      }
    });
    for (const m of [l, sk, f, cp]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    // Bounds from the first full layout; later scans only move fruit by millimetres.
    if (!sk.boundingSphere) {
      sk.computeBoundingSphere();
      f.computeBoundingSphere();
      cp.computeBoundingSphere();
    }
    dirty.current = false;
  };

  useEffect(
    () =>
      useTwin.subscribe((st, prev) => {
        if (st.sim.cv[comp.id] !== prev.sim.cv[comp.id] || paintKey(st) !== paintKey(prev) || st.viewDays !== prev.viewDays || (st.layers.heat && st.sim !== prev.sim)) dirty.current = true;
      }),
    [comp.id],
  );
  // Once at mount (for the culling bounds); after that only rows on screen, a few per frame, while the close-up shows.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(apply, []);
  useFrame(({ camera, gl }) => {
    if (!lod.near || !dirty.current) return;
    const f = fruitRef.current;
    if (!f?.boundingSphere) return;
    const frame = gl.info.render.frame;
    if (budget.frame !== frame) {
      budget.frame = frame;
      budget.left = 3;
      camera.updateMatrixWorld();
      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
    }
    if (budget.left <= 0 || !frustum.intersectsSphere(f.boundingSphere)) return;
    budget.left--;
    apply();
  });

  return (
    <group>
      <instancedMesh ref={stemRef} args={[geo.stem, undefined, n]} castShadow raycast={noRaycast}>
        <meshStandardMaterial vertexColors roughness={0.85} />
      </instancedMesh>
      {/* No shadow pass for the leaves: the bush core already casts the plant's shadow. */}
      <instancedMesh ref={leafRef} args={[geo.leaf, undefined, n]} receiveShadow {...handlers(ids, 1)}>
        <meshStandardMaterial vertexColors roughness={0.78} side={DoubleSide} />
      </instancedMesh>
      <instancedMesh ref={stalkRef} args={[geo.stalk, undefined, n * TRUSS_MAX]} raycast={noRaycast}>
        <meshStandardMaterial vertexColors roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={fruitRef} args={[geo.fruit, undefined, n * TRUSS_MAX * FRUIT_MAX]} {...handlers(ids, TRUSS_MAX * FRUIT_MAX)}>
        <meshStandardMaterial roughness={isTomato ? 0.28 : 0.55} />
      </instancedMesh>
      <instancedMesh ref={capRef} args={[geo.cap, undefined, n * TRUSS_MAX * FRUIT_MAX]} raycast={noRaycast}>
        <meshStandardMaterial color={isTomato ? "#3f7a26" : "#f2c935"} roughness={0.8} flatShading side={DoubleSide} />
      </instancedMesh>
    </group>
  );
}

const WAKE_W = 4.5;
let wakeTex: CanvasTexture | undefined;
/** Horizontal alpha ramp: opaque at the gantry, clear four metres back. */
function wakeTexture() {
  if (wakeTex) return wakeTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, "rgba(255,255,255,0)");
  g.addColorStop(1, "rgba(255,255,255,1)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 1);
  wakeTex = new CanvasTexture(c);
  return wakeTex;
}

/**
 * LUNA scout bot for vertical (high-wire) crops: a tall, slender black mast on
 * a pipe-rail cart, with cameras and lights stacked up both faces. It drives
 * the aisle between two rows end to end, then moves to the next aisle, in step
 * with the compartment's scan progress.
 */
/** Live scout-bot positions (x, z) by camera asset id, for its tag and selection box. */
export const scoutBotPos: Record<string, [number, number]> = {};

function ScoutBot({ id }: { id: string }) {
  const bot = useRef<Group>(null);
  const head = useRef<Group>(null);
  const glow = useRef<Group>(null);
  const pos = useRef(0);
  const rows = useTwin((s) => s.sim.cv[id].rows);
  const aisles = useMemo(() => rows.slice(0, -1).map((r, i) => ({ x: (r.x + rows[i + 1].x) / 2, z0: Math.min(r.z0, r.z1) + 0.6, z1: Math.max(r.z0, r.z1) - 0.6 })), [rows]);
  useFrame(({ clock }, dt) => {
    const c = twin().sim.cv[id];
    if (!c || !bot.current || !aisles.length) return;
    const target = c.scan + c.scanDir * 0.0065 * Math.min(1, (clockNow() - twin().sim.lastTickAt) / 1000);
    pos.current += (target - pos.current) * Math.min(1, dt * 4);
    const f = Math.max(0, Math.min(0.9999, pos.current)) * aisles.length;
    const i = Math.floor(f);
    const a = aisles[i];
    // One aisle pass: drive down scanning one side, turn the mast 180° on the
    // fixed base, drive back scanning the other side, then move to the next aisle.
    const t = f - i;
    const seg = (lo: number, hi: number) => Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
    const out = seg(0.04, 0.46);
    const turn = seg(0.46, 0.54);
    const back = seg(0.54, 0.96);
    const along = out - back;
    const z = a.z0 + (a.z1 - a.z0) * along;
    bot.current.position.set(a.x, 0, z);
    if (head.current) head.current.rotation.y = turn * Math.PI;
    scoutBotPos[`CAM-${id}`] = [a.x, z];
    const scanning = (out > 0 && out < 1) || (back > 0 && back < 1);
    if (glow.current) glow.current.children.forEach((m, k) => ((m as Mesh).material as MeshBasicMaterial).opacity = scanning ? 0.6 + Math.sin(clock.elapsedTime * 6 + k) * 0.25 : 0.15);
  });
  const H = 3.5;
  const levels = [0.7, 1.25, 1.8, 2.35, 2.9];
  return (
    <Pickable id={`CAM-${id}`}>
      <group ref={bot} userData={{ dynamic: true }}>
        {/* fixed pipe-rail base */}
        <mesh position={[0, 0.2, 0]} castShadow>
          <boxGeometry args={[0.62, 0.22, 0.95]} />
          <meshStandardMaterial color="#1a1d22" roughness={0.6} />
        </mesh>
        {[-0.42, 0.42].map((z) => (
          <mesh key={z} position={[0, 0.08, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.07, 0.07, 0.66, 10]} />
            <meshStandardMaterial color="#3a3f47" />
          </mesh>
        ))}
        {/* rotating mast: cameras and lights stacked on one face, toward the row being scanned */}
        <group ref={head}>
          <mesh position={[0, 0.3 + H / 2, 0]} castShadow>
            <boxGeometry args={[0.3, H, 0.3]} />
            <meshStandardMaterial color="#111418" roughness={0.45} metalness={0.2} />
          </mesh>
          <mesh position={[0, 0.3 + H + 0.05, 0]}>
            <boxGeometry args={[0.36, 0.1, 0.36]} />
            <meshStandardMaterial color="#1f242b" />
          </mesh>
          <group ref={glow}>
            {levels.map((y) => (
              <mesh key={y} position={[0.155, 0.3 + y, 0]} rotation={[0, Math.PI / 2, 0]}>
                <planeGeometry args={[0.22, 0.06]} />
                <meshBasicMaterial color="#fff7e0" transparent opacity={0.8} toneMapped={false} side={2} />
              </mesh>
            ))}
          </group>
          {levels.map((y) => (
            <mesh key={`c${y}`} position={[0.16, 0.3 + y + 0.14, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.05, 0.05, 0.04, 12]} />
              <meshStandardMaterial color="#5b6b7d" metalness={0.6} roughness={0.2} />
            </mesh>
          ))}
        </group>
      </group>
    </Pickable>
  );
}

/** LUNA camera rail: a gantry sweeping the compartment with a camera pod. */
function ScanGantry({ id, x0, width }: { id: string; x0: number; width: number }) {
  const gantry = useRef<Group>(null);
  const pod = useRef<Group>(null);
  const cone = useRef<Mesh>(null);
  const wake = useRef<Mesh>(null);
  const pos = useRef(0);
  useFrame(({ clock }, dt) => {
    const c = twin().sim.cv[id];
    if (!c) return;
    const target = c.scan + c.scanDir * 0.0065 * Math.min(1, (clockNow() - twin().sim.lastTickAt) / 1000);
    pos.current += (target - pos.current) * Math.min(1, dt * 4);
    if (gantry.current) gantry.current.position.x = x0 + 0.4 + pos.current * (width - 0.8);
    if (wake.current) {
      // Trail the gantry, fading away from it, on whichever side it has already passed.
      const dir = c.scanDir;
      const room = dir > 0 ? pos.current * (width - 0.8) : (1 - pos.current) * (width - 0.8);
      const len = Math.max(0.01, Math.min(WAKE_W, room));
      wake.current.scale.x = (len / WAKE_W) * (dir > 0 ? 1 : -1);
      wake.current.position.x = -dir * (len / 2);
    }
    if (pod.current) pod.current.position.z = 18.6 + Math.sin(clock.elapsedTime * 0.9 + x0) * 10.5;
    if (cone.current) (cone.current.material as unknown as { opacity: number }).opacity = 0.12 + Math.sin(clock.elapsedTime * 5) * 0.04;
  });
  return (
    <Pickable id={`CAM-${id}`}>
      <group ref={gantry} userData={{ dynamic: true }} position={[x0, 0, 0]}>
        {/* rails at either end */}
        <mesh position={[0, 4.05, 18.6]}>
          <boxGeometry args={[0.22, 0.18, 25]} />
          <meshStandardMaterial color={C.steel} />
        </mesh>
        {/* scan sheet: where the cameras are imaging right now */}
        <mesh position={[0, 2, 18.6]} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
          <planeGeometry args={[25, 4]} />
          <meshBasicMaterial color={C.luna} transparent opacity={0.12} depthWrite={false} side={2} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0.07, 18.6]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
          <planeGeometry args={[0.45, 25]} />
          <meshBasicMaterial color={C.luna} transparent opacity={0.45} depthWrite={false} toneMapped={false} />
        </mesh>
        {/* Wake: the rows just behind the gantry were re-measured seconds ago. */}
        <mesh ref={wake} position={[0, 3.42, 18.6]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} renderOrder={4}>
          <planeGeometry args={[WAKE_W, 25]} />
          <meshBasicMaterial map={wakeTexture()} color={C.luna} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
        </mesh>
        <group ref={pod} position={[0, 3.85, 18.6]}>
          <mesh castShadow>
            <boxGeometry args={[0.55, 0.32, 0.55]} />
            <meshStandardMaterial color={C.luna} />
          </mesh>
          <mesh position={[0, -0.22, 0]}>
            <cylinderGeometry args={[0.1, 0.12, 0.14, 12]} />
            <meshStandardMaterial color="#1f2937" />
          </mesh>
          <mesh ref={cone} position={[0, -1.6, 0]}>
            <coneGeometry args={[1.25, 2.7, 4, 1, true]} />
            <meshBasicMaterial color={C.luna} transparent opacity={0.14} depthWrite={false} side={2} toneMapped={false} />
          </mesh>
        </group>
      </group>
    </Pickable>
  );
}

/** Yield lens: a coloured strip under each row (kg/m² ready in the next 7 days). */
function YieldStrips({ comp }: { comp: CompartmentCv }) {
  const lens = useTwin(sceneLens);
  const values = useMemo(() => comp.rows.map((r) => rowYield(comp, r)), [comp]);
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
function PestBeacons({ comp }: { comp: CompartmentCv }) {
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
