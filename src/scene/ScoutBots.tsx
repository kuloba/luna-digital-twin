import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, type Group, type InstancedMesh, Matrix4, NormalBlending, Object3D, SphereGeometry, TorusGeometry } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clockNow } from "@/lib/clock";
import { C, isDark } from "@/lib/theme";
import { twin } from "@/sim/store";
import { noRaycast } from "./Crop";
import { MeshBuilder } from "./mesh-builder";
import { Pickable } from "./primitives";
import { surf } from "./surfaces";

/**
 * LUNA scout bots for vertical (high-wire) crops: a tall, slender mast on a
 * pipe-rail trolley, with cameras and light clusters stacked up one face. Each
 * drives the path between two rows end to end, turns its mast, comes back
 * reading the other row, then moves to the next path, in step with the
 * compartment's scan progress. All bots share one instanced draw per material.
 */

/** Live scout-bot positions (x, z) by camera asset id, for its tag and selection box. */
export const scoutBotPos: Record<string, [number, number]> = {};

/** Heights of the camera heads up the mast. */
const HEADS = [0.98, 1.56, 2.14, 2.72, 3.3];
const MAST = { y0: 0.5, y1: 3.68 };
const m4 = new Matrix4();
const move = (x: number, y: number, z: number) => new Matrix4().makeTranslation(x, y, z);
/** Turns a y-axis cylinder to lie along x, then moves it. */
const alongX = (x: number, y: number, z: number) => new Matrix4().makeRotationZ(-Math.PI / 2).premultiply(m4.makeTranslation(x, y, z));

function tones() {
  const dark = isDark();
  // Never pure black: in a dark aisle the body has to catch light and show its form.
  return { body: dark ? "#565d67" : "#2f343b", panel: dark ? "#737c87" : "#4a525c", trim: dark ? "#a7b0b9" : "#7a848e", rubber: dark ? "#2a2e33" : "#1d2024", lens: "#0a0d14" };
}

/** Trolley: chassis on four flanged wheels, battery pack, electronics, slew ring. */
function baseGeometry() {
  const t = tones();
  const b = new MeshBuilder();
  const round = (x: number, y: number, z: number, w: number, h: number, d: number, r: number, c: string) => b.add(new RoundedBoxGeometry(w, h, d, 2, r), move(x, y, z), c);
  round(0, 0.29, 0, 0.56, 0.13, 0.94, 0.045, t.body);
  round(0, 0.385, 0, 0.44, 0.07, 0.8, 0.03, t.panel);
  // Bumpers.
  for (const k of [-1, 1]) round(0, 0.27, k * 0.475, 0.5, 0.075, 0.05, 0.022, t.rubber);
  // Battery pack with its carry handle; the electronics box opposite, with cooling fins.
  round(0, 0.5, -0.3, 0.36, 0.2, 0.24, 0.03, t.body);
  b.box(0, 0.42, -0.3, 0.375, 0.02, 0.255, t.trim);
  b.path([[-0.1, 0.6, -0.3], [-0.1, 0.65, -0.3], [0.1, 0.65, -0.3], [0.1, 0.6, -0.3]], 0.011, t.trim, 6);
  round(0, 0.49, 0.31, 0.34, 0.17, 0.2, 0.025, t.panel);
  for (let k = 0; k < 6; k++) b.box(-0.125 + k * 0.05, 0.575, 0.31, 0.014, 0.025, 0.17, t.body);
  // Slew ring.
  b.add(new CylinderGeometry(0.17, 0.185, 0.05, 28), move(0, 0.445, 0), t.trim);
  b.add(new CylinderGeometry(0.135, 0.135, 0.06, 24), move(0, 0.49, 0), t.body);
  // Wheels ride the heating pipes at 0.39 m either side; an inner flange keeps them on.
  for (const z of [-0.32, 0.32]) {
    b.rod([-0.4, 0.235, z], [0.4, 0.235, z], 0.016, t.trim, 8);
    for (const k of [-1, 1]) {
      b.add(new CylinderGeometry(0.07, 0.07, 0.065, 20), alongX(k * 0.395, 0.235, z), t.rubber);
      b.add(new CylinderGeometry(0.094, 0.094, 0.014, 20), alongX(k * 0.352, 0.235, z), t.trim);
      b.add(new CylinderGeometry(0.036, 0.036, 0.02, 14), alongX(k * 0.436, 0.235, z), t.trim);
      b.box(k * 0.3, 0.215, z, 0.035, 0.08, 0.11, t.panel);
    }
  }
  // Power cable: a slack loop from the battery to the slew ring.
  b.path([[0.1, 0.56, -0.18], [0.16, 0.6, -0.13], [0.17, 0.56, -0.07], [0.12, 0.49, -0.03]], 0.012, t.rubber, 6);
  return b.build();
}

/** Mast: slotted extrusion, cable chain down the back, five camera heads on brackets, top cap with antenna. */
function mastGeometry() {
  const t = tones();
  const b = new MeshBuilder();
  const h = MAST.y1 - MAST.y0;
  // Two rails with a spine between them read as an extrusion, not a post.
  for (const k of [-1, 1]) b.box(0, MAST.y0, k * 0.052, 0.13, h, 0.034, t.body, 0.008);
  b.box(-0.005, MAST.y0, 0, 0.085, h, 0.075, t.rubber);
  b.box(-0.082, MAST.y0 + 0.1, 0, 0.03, h - 0.25, 0.05, t.rubber);
  for (let y = MAST.y0 + 0.14; y < MAST.y1 - 0.2; y += 0.075) b.box(-0.085, y, 0, 0.034, 0.045, 0.058, t.panel);
  b.box(0, MAST.y0, 0, 0.2, 0.07, 0.2, t.trim, 0.02);
  for (const y of HEADS) {
    // Head: bracket, housing, sun hood, two lens barrels.
    b.box(0.075, y - 0.045, 0, 0.05, 0.09, 0.15, t.trim);
    b.add(new RoundedBoxGeometry(0.12, 0.15, 0.3, 2, 0.028), move(0.15, y, 0), t.body);
    b.box(0.17, y + 0.074, 0, 0.13, 0.012, 0.27, t.panel);
    for (const [z, r] of [[-0.062, 0.05], [0.066, 0.036]]) {
      b.add(new CylinderGeometry(r, r * 1.08, 0.05, 20), alongX(0.226, y, z), t.trim);
      b.add(new CylinderGeometry(r * 0.8, r * 0.8, 0.006, 20), alongX(0.2515, y, z), t.lens);
    }
    // Wing plates that carry the light bars.
    for (const k of [-1, 1]) b.box(0.115, y - 0.12, k * 0.185, 0.05, 0.24, 0.05, t.panel, 0.01);
    // Cable from the head to the chain.
    b.path([[0.1, y - 0.07, 0.1], [0.03, y - 0.14, 0.11], [-0.07, y - 0.17, 0.045]], 0.008, t.rubber, 5);
  }
  b.add(new RoundedBoxGeometry(0.24, 0.07, 0.22, 2, 0.028), move(0, MAST.y1 + 0.03, 0), t.panel);
  b.add(new CylinderGeometry(0.075, 0.085, 0.07, 24), move(0, MAST.y1 + 0.125, 0), t.body);
  b.rod([-0.07, MAST.y1 + 0.06, 0.07], [-0.07, MAST.y1 + 0.26, 0.07], 0.007, t.trim, 6, true);
  return b.build();
}

/** Always-lit marks: LUNA's amber line up the mast and round the trolley, and the glint in each lens. */
function accentGeometry(part: "base" | "mast") {
  const b = new MeshBuilder();
  const amber = C.luna;
  if (part === "base") {
    for (const k of [-1, 1]) {
      b.box(k * 0.281, 0.285, 0, 0.006, 0.02, 0.76, amber);
      b.box(0, 0.285, k * 0.5, 0.32, 0.018, 0.006, amber);
    }
    // Charge gauge on the battery.
    for (let i = 0; i < 4; i++) b.box(-0.075 + i * 0.05, 0.5, -0.423, 0.034, 0.03, 0.006, i < 3 ? "#dfe8ee" : "#59626b");
  } else {
    b.box(-0.066, MAST.y0 + 0.08, 0.0605, 0.02, MAST.y1 - MAST.y0 - 0.1, 0.02, amber);
    b.box(-0.066, MAST.y0 + 0.08, -0.0605, 0.02, MAST.y1 - MAST.y0 - 0.1, 0.02, amber);
    b.add(new TorusGeometry(0.083, 0.011, 8, 28), new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, MAST.y1 + 0.085, 0), amber);
    for (const y of HEADS)
      for (const [z, r] of [[-0.062, 0.05], [0.066, 0.036]]) {
        b.add(new TorusGeometry(r * 0.86, 0.004, 5, 22), new Matrix4().makeRotationY(Math.PI / 2).setPosition(0.253, y, z), amber);
        b.add(new SphereGeometry(r * 0.2, 8, 6), move(0.253, y + r * 0.32, z - r * 0.28), "#9fc4e8");
      }
  }
  return b.build();
}

/** The light bars either side of each camera. */
function lampGeometry() {
  const b = new MeshBuilder();
  for (const y of HEADS) for (const k of [-1, 1]) b.box(0.142, y - 0.105, k * 0.185, 0.012, 0.21, 0.036, "#fff3d8");
  return b.build();
}

/** The light the bars throw at the row: soft fans, bright at the lamp and gone at the foliage. Additive, so black is nothing. */
function beamGeometry() {
  const b = new MeshBuilder();
  // Stepped along its length so the falloff is a curve; a straight fade looks flat and ends in an edge.
  const N = 5;
  const x = (i: number) => 0.15 + (i / N) * 0.5;
  for (const y of HEADS)
    for (const k of [-1, 1]) {
      const z = (i: number) => k * (0.185 + (i / N) * 0.12);
      const h = (i: number) => 0.1 + (i / N) * 0.16;
      for (let i = 0; i < N; i++) b.quad([x(i), y - h(i), z(i)], [x(i + 1), y - h(i + 1), z(i + 1)], [x(i + 1), y + h(i + 1), z(i + 1)], [x(i), y + h(i), z(i)], "#ffe9c0");
    }
  const g = b.build();
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    const f = Math.pow(1 - Math.min(1, (p.getX(i) - 0.15) / 0.5), 2.6);
    c.setXYZ(i, c.getX(i) * f, c.getY(i) * f, c.getZ(i) * f);
  }
  return g;
}

const tmp = new Object3D();
const col = new Color();
const PARTS = ["base", "baseLine", "mast", "mastLine", "lamps", "beam"] as const;

export function ScoutBots({ ids }: { ids: string[] }) {
  const refs = useRef<Partial<Record<(typeof PARTS)[number], InstancedMesh | null>>>({});
  const boxes = useRef<(Group | null)[]>([]);
  const pos = useRef<number[]>(ids.map(() => 0));
  const dark = isDark();
  const geo = useMemo(
    () => ({ base: baseGeometry(), baseLine: accentGeometry("base"), mast: mastGeometry(), mastLine: accentGeometry("mast"), lamps: lampGeometry(), beam: beamGeometry() }),
    [],
  );
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  const paths = useMemo(
    () =>
      ids.map((id) => {
        const rows = twin().sim.cv[id].rows;
        return rows.slice(0, -1).map((r, i) => ({ x: (r.x + rows[i + 1].x) / 2, z0: Math.min(r.z0, r.z1) + 0.6, z1: Math.max(r.z0, r.z1) - 0.6 }));
      }),
    [ids],
  );
  useFrame(({ clock }, dt) => {
    const r = refs.current;
    if (!r.base || !r.baseLine || !r.mast || !r.mastLine || !r.lamps || !r.beam) return;
    const sim = twin().sim;
    for (let b = 0; b < ids.length; b++) {
      const c = sim.cv[ids[b]];
      const aisles = paths[b];
      if (!c || !aisles.length) continue;
      const target = c.scan + c.scanDir * 0.0065 * Math.min(1, (clockNow() - sim.lastTickAt) / 1000);
      pos.current[b] += (target - pos.current[b]) * Math.min(1, dt * 4);
      const f = Math.max(0, Math.min(0.9999, pos.current[b])) * aisles.length;
      const i = Math.floor(f);
      const a = aisles[i];
      // One aisle pass: drive down scanning one side, turn the mast 180° on the
      // fixed base, drive back scanning the other side, then move to the next aisle.
      const t = f - i;
      const out = seg(t, 0.04, 0.46);
      const turn = seg(t, 0.46, 0.54);
      const back = seg(t, 0.54, 0.96);
      const z = a.z0 + (a.z1 - a.z0) * (out - back);
      const p = (scoutBotPos[`CAM-${ids[b]}`] ??= [0, 0]);
      p[0] = a.x;
      p[1] = z;
      boxes.current[b]?.position.set(a.x, 0, z);
      tmp.position.set(a.x, 0, z);
      tmp.rotation.set(0, 0, 0);
      tmp.updateMatrix();
      r.base.setMatrixAt(b, tmp.matrix);
      r.baseLine.setMatrixAt(b, tmp.matrix);
      tmp.rotation.y = turn * Math.PI;
      tmp.updateMatrix();
      r.mast.setMatrixAt(b, tmp.matrix);
      r.mastLine.setMatrixAt(b, tmp.matrix);
      r.lamps.setMatrixAt(b, tmp.matrix);
      r.beam.setMatrixAt(b, tmp.matrix);
      // Lamps work while it reads a row and idle while it turns or changes path.
      const scanning = (out > 0 && out < 1) || (back > 0 && back < 1);
      const k = scanning ? 0.85 + Math.sin(clock.elapsedTime * 6 + b) * 0.15 : 0.22;
      r.lamps.setColorAt(b, col.setScalar(k));
      r.beam.setColorAt(b, col.setScalar(scanning ? k : 0));
    }
    for (const n of PARTS) r[n]!.instanceMatrix.needsUpdate = true;
    r.lamps.instanceColor!.needsUpdate = true;
    r.beam.instanceColor!.needsUpdate = true;
  });
  const set = (n: (typeof PARTS)[number]) => (m: InstancedMesh | null) => {
    refs.current[n] = m;
  };
  const n = ids.length;
  // The faces we see are turned away from the key light: a little fill keeps the form readable between dark rows.
  const fill = { emissive: "#5a6470", emissiveIntensity: dark ? 0.16 : 0 };
  // Always drawn (never culled): the bots roam the whole zone, and there are six small draws in all.
  return (
    <group userData={{ dynamic: true }}>
      {ids.map((id, i) => (
        <Pickable key={id} id={`CAM-${id}`}>
          <group ref={(g) => { boxes.current[i] = g; }}>
            <mesh position={[0, 1.95, 0]} visible={false}>
              <boxGeometry args={[0.8, 3.9, 1]} />
            </mesh>
          </group>
        </Pickable>
      ))}
      <instancedMesh ref={set("base")} args={[geo.base, undefined, n]} frustumCulled={false} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors {...fill} />
      </instancedMesh>
      <instancedMesh ref={set("mast")} args={[geo.mast, undefined, n]} frustumCulled={false} castShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors roughness={0.36} metalness={0.25} envMapIntensity={1.3} {...fill} />
      </instancedMesh>
      <instancedMesh ref={set("baseLine")} args={[geo.baseLine, undefined, n]} frustumCulled={false} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={set("mastLine")} args={[geo.mastLine, undefined, n]} frustumCulled={false} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={set("lamps")} args={[geo.lamps, undefined, n]} frustumCulled={false} raycast={noRaycast}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={set("beam")} args={[geo.beam, undefined, n]} frustumCulled={false} raycast={noRaycast} visible={dark}>
        <meshBasicMaterial vertexColors transparent opacity={0.4} blending={dark ? AdditiveBlending : NormalBlending} depthWrite={false} side={DoubleSide} toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

const seg = (t: number, lo: number, hi: number) => Math.max(0, Math.min(1, (t - lo) / (hi - lo)));
