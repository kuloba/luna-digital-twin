import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, type Group, type InstancedMesh, type Intersection, LinearFilter, type LineBasicMaterial, type LineSegments, type Material, Mesh, MeshStandardMaterial, Object3D, type OrthographicCamera, PlaneGeometry, type Raycaster, SRGBColorSpace } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { C, isDark } from "@/lib/theme";
import { clockNow } from "@/lib/clock";
import { COMPARTMENTS } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { useStructures } from "@/sim/structures";
import type { CompartmentCv } from "@/sim/types";
import { noRaycast, PestBeacons, Plants, YieldStrips } from "./Crop";
import { glassMaterial } from "./glass";
import { GlowPads, type Pad } from "./glow";
import * as house from "./house-geometry";
import { GUTTER_TOP } from "./plant-detail";
import { Pickable } from "./primitives";
import { ScoutBots } from "./ScoutBots";
import { surf, type Surfaced } from "./surfaces";

/**
 * The glasshouse: the house itself (glass, steel, screens, lamps, heating and
 * feed lines) and the bots that read the crop. Every plant, truss and fruit
 * drawn in it comes from the LUNA camera rails' last scan (`plant.seen`), not
 * from photos; that part is in Crop.tsx.
 *
 * The house is one set of merged meshes, a draw call per material
 * (house-geometry.ts); its glass is drawn by one shader (glass.ts).
 */

const tmp = new Object3D();
const BOT_CROPS = new Set(["TOMATO", "CUCUMBER"]);
/** Below this zoom (px per metre) the smallest parts are thinner than a pixel and are left out. */
const DETAIL_ZOOM = 17;
/** Mill-finish aluminium: brighter and less mirror-like than bare steel, so slim bars stay light in the dark looks. */
const ALU = { metalness: 0.2, roughness: 0.45, envMapIntensity: 1.2 };

export function Glasshouse() {
  // High-wire crops (tomato, cucumber) are scanned by a slender bot riding the
  // heating-pipe rail between rows; the overhead gantry fits low crops
  // (leafy greens, cannabis, ornamentals) and stays available for those.
  const bots = useMemo(() => COMPARTMENTS.map((c) => c.id).filter((id) => BOT_CROPS.has(twin().sim.cv[id].crop)), []);
  return (
    <group>
      <House />
      <Substrate />
      <RowPicks />
      {COMPARTMENTS.map((c) => (
        <Compartment key={c.id} id={c.id} bounds={c.bounds} bot={bots.includes(c.id)} />
      ))}
      {bots.length ? <ScoutBots ids={bots} /> : null}
    </group>
  );
}

function Compartment({ id, bounds, bot }: { id: string; bounds: [number, number, number, number]; bot: boolean }) {
  const comp = useTwin((s) => s.sim.cv[id]);
  return (
    <group>
      <Plants comp={comp} />
      {bot ? null : <ScanGantry id={id} x0={bounds[0]} width={bounds[2] - bounds[0]} />}
      <YieldStrips comp={comp} />
      <PestBeacons comp={comp} />
    </group>
  );
}

/** The row's box surrounds its plants, so it answers a little late: a plant under the pointer wins, a gap still picks the row. */
function behindPlants(this: Mesh, ray: Raycaster, hits: Intersection[]) {
  const from = hits.length;
  Mesh.prototype.raycast.call(this, ray, hits);
  for (let i = from; i < hits.length; i++) hits[i].distance += 2;
}

/** An invisible box per crop row, so a click anywhere on it picks the row. */
function RowPicks() {
  const rows = useMemo(() => COMPARTMENTS.flatMap((c) => twin().sim.cv[c.id].rows), []);
  return rows.map((r) => (
    <Pickable key={r.id} id={r.id}>
      <mesh position={[r.x, 1.8, (r.z0 + r.z1) / 2]} visible={false} raycast={behindPlants}>
        <boxGeometry args={[1.2, 3.6, r.z1 - r.z0]} />
      </mesh>
    </Pickable>
  ));
}

function House() {
  const dark = isDark();
  const geo = useMemo(
    () => ({
      ...house.floors(),
      roof: house.roofGeometry(),
      frame: house.frameGeometry(),
      pipes: house.pipeGeometry(),
      fittings: house.fittingsGeometry(),
      gutters: house.cropGutters(),
      detail: house.detailGeometry(),
      glow: house.glowGeometry(),
      glass: house.envelopeGlass(),
      labels: labelGeometry(),
      outline: new BufferGeometry().setAttribute("position", new BufferAttribute(house.outlinePoints(), 3)),
    }),
    [],
  );
  const labels = useMemo(labelTexture, []);
  const inside = useMemo(() => ({ value: 0 }), []);
  const glass = useMemo(() => glassMaterial(inside), [inside]);
  // Overhead metal: solid from outside, half gone from inside so the crop shows through it.
  const steel = useMemo(() => {
    const m = new MeshStandardMaterial({ ...ALU, vertexColors: true, transparent: true }) as Surfaced;
    m.finish = "galvanised";
    return m;
  }, []);
  useEffect(
    () => () => {
      Object.values(geo).forEach((g) => g.dispose());
      labels.dispose();
      glass.dispose();
      steel.dispose();
    },
    [geo, labels, glass, steel],
  );
  const shade = useMemo<Pad[]>(() => {
    // Contact shade: under every crop gutter, so rows sit on the ground cover.
    const rows = house.ROWS.map((r) => ({ x: r.x, z: 18.84, y: 0.064, w: 0.2, d: 22, spread: 0.42, k: 1 }));
    return rows;
  }, []);

  // Taken out to see the crop: everything overhead and round it goes; the ground, the gutters and what feeds them stay.
  const hidden = useStructures((s) => s.hidden.house);
  useLayoutEffect(() => {
    for (const g of [geo.pipes, geo.fittings, geo.glow, geo.detail]) g.setDrawRange(0, hidden ? g.userData.low : Infinity);
  }, [geo, hidden]);

  const detail = useRef<Group>(null);
  const outline = useRef<LineSegments>(null);
  useFrame(({ camera }, dt) => {
    const zoom = (camera as OrthographicCamera).zoom;
    if (detail.current) detail.current.visible = zoom > DETAIL_ZOOM;
    // Lines stand in for the frame from afar and hand over to it as it gains real width.
    if (outline.current) {
      const k = 1 - Math.min(1, Math.max(0, (zoom - 8) / 14));
      outline.current.visible = k > 0.01;
      (outline.current.material as LineBasicMaterial).opacity = k * (dark ? 0.6 : 0.8);
    }
    const want = twin().focus === "GH" ? 1 : 0;
    inside.value += (want - inside.value) * Math.min(1, dt * 5);
    steel.opacity = 1 - 0.5 * inside.value;
  });

  return (
    <group userData={{ dynamic: true }}>
      <mesh geometry={geo.path} receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("concrete")} vertexColors />
      </mesh>
      <mesh geometry={geo.cover} receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("plastic")} vertexColors roughness={0.8} />
      </mesh>
      <GlowPads pads={shade} mode="shade" strength={0.75} />
      <mesh geometry={geo.pipes} receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors metalness={0.25} />
      </mesh>
      <mesh geometry={geo.fittings} receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </mesh>
      <mesh geometry={geo.gutters} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors side={DoubleSide} />
      </mesh>
      <mesh geometry={geo.glow} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      <group visible={!hidden}>
        <mesh geometry={geo.frame} raycast={noRaycast}>
          <meshStandardMaterial {...surf("galvanised")} {...ALU} vertexColors />
        </mesh>
        <mesh geometry={geo.roof} material={steel} renderOrder={2} raycast={noRaycast} />
        <mesh geometry={geo.glass} material={glass} renderOrder={3} raycast={noRaycast} />
        <Vents glass={glass} steel={steel} />
        <Screens glass={glass} />
        <Fans />
        <lineSegments ref={outline} geometry={geo.outline} renderOrder={3} raycast={noRaycast}>
          <lineBasicMaterial color={C.glassEdge} transparent opacity={0} depthWrite={false} />
        </lineSegments>
      </group>
      <group ref={detail}>
        <mesh geometry={geo.detail} raycast={noRaycast}>
          <meshStandardMaterial {...surf("galvanised")} vertexColors metalness={0.35} />
        </mesh>
        <Drippers />
        <mesh geometry={geo.labels} raycast={noRaycast}>
          <meshStandardMaterial map={labels} roughness={0.5} />
        </mesh>
      </group>
    </group>
  );
}

const metric = (id: string, key: "vent" | "screen") => twin().sim.assets[id]?.metrics[key]?.value ?? 0;

/** Roof vents, open as far as each compartment's vent metric says. Moved only when it changes. */
function Vents({ glass, steel }: { glass: Material; steel: Material }) {
  const panes = useRef<InstancedMesh>(null);
  const rims = useRef<InstancedMesh>(null);
  const geo = useMemo(() => ({ pane: house.ventGlass(), rim: house.ventFrame() }), []);
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  useLayoutEffect(() => {
    let last = "";
    const apply = () => {
      const open = Object.fromEntries(COMPARTMENTS.map((c) => [c.id, Math.round(metric(c.id, "vent") * 2) / 2]));
      const key = Object.values(open).join();
      const p = panes.current, r = rims.current;
      if (key === last || !p || !r) return;
      last = key;
      house.VENTS.forEach((v, i) => {
        // Fully open lifts the light 50° off the roof.
        const lift = (open[v.comp] / 100) * 0.87;
        tmp.scale.setScalar(1);
        tmp.position.set(v.x, house.RIDGE + 0.03, v.side > 0 ? v.z : v.z + house.VENT.len);
        tmp.rotation.set(0, v.side > 0 ? 0 : Math.PI, lift - house.PITCH, "YXZ");
        tmp.updateMatrix();
        p.setMatrixAt(i, tmp.matrix);
        r.setMatrixAt(i, tmp.matrix);
      });
      tmp.rotation.set(0, 0, 0, "XYZ");
      for (const m of [p, r]) {
        m.instanceMatrix.needsUpdate = true;
        m.computeBoundingSphere();
      }
    };
    apply();
    return useTwin.subscribe((s, prev) => {
      if (s.sim !== prev.sim) apply();
    });
  }, []);
  const n = house.VENTS.length;
  return (
    <>
      <instancedMesh ref={panes} args={[geo.pane, glass, n]} renderOrder={3} raycast={noRaycast} />
      <instancedMesh ref={rims} args={[geo.rim, steel, n]} renderOrder={2} raycast={noRaycast} />
    </>
  );
}

/** Energy screens, drawn along each bay as far as the compartment's screen metric says. */
function Screens({ glass }: { glass: Material }) {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(house.screenCloth, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useLayoutEffect(() => {
    let last = "";
    const apply = () => {
      const m = ref.current;
      const drawn = Object.fromEntries(COMPARTMENTS.map((c) => [c.id, Math.round(Math.max(0, Math.min(100, metric(c.id, "screen"))))]));
      const key = Object.values(drawn).join();
      if (key === last || !m) return;
      last = key;
      house.SCREENS.forEach((s, i) => {
        tmp.position.set(s.x, house.SCREEN_Y, s.z);
        tmp.rotation.set(0, 0, 0);
        tmp.scale.set(1, 1, drawn[s.comp] < 1 ? 0 : (drawn[s.comp] / 100) * house.SCREEN_TRAVEL);
        tmp.updateMatrix();
        m.setMatrixAt(i, tmp.matrix);
      });
      tmp.scale.setScalar(1);
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    };
    apply();
    return useTwin.subscribe((s, prev) => {
      if (s.sim !== prev.sim) apply();
    });
  }, []);
  return <instancedMesh ref={ref} args={[geo, glass, house.SCREENS.length]} renderOrder={2} raycast={noRaycast} />;
}

/** Fan blades; they only turn while someone is near enough to see it. */
function Fans() {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(house.fanBlades, []);
  useEffect(() => () => geo.dispose(), [geo]);
  const place = (turn: number) => {
    const m = ref.current;
    if (!m) return;
    house.FANS.forEach((f, i) => {
      tmp.position.set(f.x, f.y, f.z);
      tmp.rotation.set(0, 0, turn + i);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    });
    tmp.rotation.set(0, 0, 0);
    m.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => {
    place(0);
    ref.current?.computeBoundingSphere();
  }, []);
  useFrame(({ clock, camera }) => {
    if ((camera as OrthographicCamera).zoom > DETAIL_ZOOM) place(clock.elapsedTime * 7);
  });
  return (
    <instancedMesh ref={ref} args={[geo, undefined, house.FANS.length]} raycast={noRaycast}>
      <meshStandardMaterial vertexColors roughness={0.5} side={DoubleSide} />
    </instancedMesh>
  );
}

/**
 * Rockwool on the gutter: a white-wrapped slab under each plant and the
 * propagation block it was planted in, where the stem starts.
 */
function Substrate() {
  const slabs = useRef<InstancedMesh>(null);
  const blocks = useRef<InstancedMesh>(null);
  const dark = isDark();
  const list = useMemo(plantSpots, []);
  useLayoutEffect(() => {
    const s = slabs.current;
    const b = blocks.current;
    if (!s || !b) return;
    list.forEach((p, i) => {
      tmp.scale.setScalar(1);
      tmp.rotation.set(0, 0, 0);
      tmp.position.set(p.x, GUTTER_TOP + 0.038, p.z - 0.3);
      tmp.updateMatrix();
      s.setMatrixAt(i, tmp.matrix);
      tmp.position.set(p.x, GUTTER_TOP + 0.11, p.z - 0.5);
      tmp.rotation.set(0, (i % 3) * 0.2 - 0.2, 0);
      tmp.updateMatrix();
      b.setMatrixAt(i, tmp.matrix);
    });
    tmp.rotation.set(0, 0, 0);
    for (const m of [s, b]) {
      m.instanceMatrix.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }, [list]);
  return (
    <group>
      <instancedMesh ref={slabs} args={[undefined, undefined, list.length]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[0.2, 0.075, 1.06]} />
        <meshStandardMaterial {...surf("film")} color={dark ? "#cfd3d3" : "#f4f4f0"} roughness={0.4} />
      </instancedMesh>
      <instancedMesh ref={blocks} args={[undefined, undefined, list.length]} receiveShadow raycast={noRaycast}>
        <boxGeometry args={[0.1, 0.07, 0.1]} />
        <meshStandardMaterial {...surf("soil")} color="#c9bc9c" />
      </instancedMesh>
    </group>
  );
}

/** Where every plant stands. Positions never change, so this is laid out once. */
const plantSpots = (): CompartmentCv["plants"][string][] => COMPARTMENTS.flatMap((c) => Object.values(twin().sim.cv[c.id].plants));

/** A drip tube and stake into every block. */
function Drippers() {
  const ref = useRef<InstancedMesh>(null);
  const geo = useMemo(house.dripperGeometry, []);
  const list = useMemo(plantSpots, []);
  useEffect(() => () => geo.dispose(), [geo]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    tmp.scale.setScalar(1);
    tmp.rotation.set(0, 0, 0);
    list.forEach((p, i) => {
      tmp.position.set(p.x, 0, p.z - 0.5);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
  }, [list]);
  return (
    <instancedMesh ref={ref} args={[geo, undefined, list.length]} raycast={noRaycast}>
      <meshStandardMaterial vertexColors roughness={0.6} />
    </instancedMesh>
  );
}

/* Row number plates ---------------------------------------------------- */

const LABEL = { cols: 6, w: 128, h: 64 };

/** One small plate per row, hung on the front end of its gutter; UVs pick its number from the shared texture. */
function labelGeometry() {
  const rowsN = Math.ceil(house.ROWS.length / LABEL.cols);
  const geos = house.ROWS.map((r, i) => {
    const g = new PlaneGeometry(0.25, 0.125);
    const u = i % LABEL.cols, v = Math.floor(i / LABEL.cols);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (u + uv.getX(k)) / LABEL.cols, 1 - (v + 1 - uv.getY(k)) / rowsN);
    // Facing the head path, tipped up a little to be read.
    g.rotateX(-0.35);
    g.rotateY(Math.PI);
    g.translate(r.x, 0.5, 7.555);
    return g;
  });
  const out = mergeGeometries(geos);
  geos.forEach((g) => g.dispose());
  return out;
}

function labelTexture() {
  const c = document.createElement("canvas");
  c.width = LABEL.cols * LABEL.w;
  c.height = Math.ceil(house.ROWS.length / LABEL.cols) * LABEL.h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = isDark() ? "#b9c0c6" : "#f7f8f8";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#23272d";
  ctx.font = "600 34px Geist, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  house.ROWS.forEach((r, i) => {
    ctx.fillText(`${r.comp}·${String(r.i + 1).padStart(2, "0")}`, ((i % LABEL.cols) + 0.5) * LABEL.w, (Math.floor(i / LABEL.cols) + 0.54) * LABEL.h);
  });
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = LinearFilter;
  return t;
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
          <meshStandardMaterial {...surf("metal")} color={C.steel} />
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
