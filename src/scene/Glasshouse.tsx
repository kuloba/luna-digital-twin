import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { CanvasTexture, ExtrudeGeometry, type Group, type InstancedMesh, type Mesh, type MeshBasicMaterial, Object3D, Shape } from "three";
import { C } from "@/lib/theme";
import { twin, useTwin } from "@/sim/store";
import type { CompartmentCv } from "@/sim/types";
import { COMPARTMENTS } from "@/sim/layout";
import { Pickable } from "./primitives";
import { LEGACY } from "./plant-geometry";
import { GUTTER_TOP } from "./plant-detail";
import { noRaycast, PestBeacons, Plants, YieldStrips } from "./Crop";
import { clockNow } from "@/lib/clock";

/**
 * The glasshouse crop twin. Every plant, truss and fruit drawn here comes
 * from the LUNA camera rails' last scan (`plant.seen`) — not from photos.
 * Lenses re-colour the same geometry: ripeness, 7-day yield, pest pressure,
 * growth (head height vs. target).
 */
const tmp = new Object3D();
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
