import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { type Group, type InstancedMesh, Object3D, Sphere, Vector3 } from "three";
import { C, isDark } from "@/lib/theme";
import { twin } from "@/sim/store";
import { Kit } from "./cold-kit";
import { Pickable, StatusLight } from "./primitives";
import { surf } from "./surfaces";
import { useBuilt } from "./use-built";

const IDS = ["TRK-1", "TRK-2", "TRK-3"];
const N = IDS.length;
const truckX = (i: number) => 43 + i * 6;
/** Where a truck's origin sits at the dock, and where it drives to once sealed. */
const PARKED = 40;
const GONE = 70;
/** Along the truck, from its origin: rear doors, front of the box, axles. It faces +z. */
const REAR = -5.75;
const NOSE = 1.5;
const AXLES = [-4.05, -2.75, 2.78];
const WHEEL_R = 0.48;
const BED = 1;
const TOP = 3.7;

const WHITE = "#fbfcfd";
const BLACK = "#171c22";

/** Painted parts: insulated box, cab, skirts, chassis. */
function bodyKit() {
  const k = new Kit();
  const len = NOSE - REAR, mid = (NOSE + REAR) / 2, h = TOP - BED;
  // The box is hollow and open at the back, so the dock looks into it.
  for (const s of [-1, 1]) k.box([0.08, h - 0.06, len - 0.04], [1.2 * s, BED + h / 2, mid], WHITE);
  k.round([2.5, 0.1, len], [0, TOP - 0.05, mid], WHITE, 0.045);
  k.round([2.5, 0.16, len], [0, BED + 0.02, mid], "#8d99a6", 0.03);
  k.round([2.5, h, 0.1], [0, BED + h / 2, NOSE - 0.05], WHITE, 0.045);
  // Corner posts, top and bottom rails, and the ribs of the side panels.
  for (const s of [-1, 1]) {
    k.round([0.1, h, 0.1], [1.22 * s, BED + h / 2, NOSE - 0.05], "#cfd6dd", 0.04);
    k.round([0.1, h, 0.12], [1.21 * s, BED + h / 2, REAR + 0.06], "#aeb8c2", 0.03);
    k.box([0.03, 0.12, len - 0.1], [1.245 * s, TOP - 0.13, mid], "#cfd6dd");
    k.box([0.03, 0.14, len - 0.1], [1.245 * s, BED + 0.13, mid], "#aeb8c2");
    for (let z = REAR + 0.6; z < NOSE - 0.3; z += 0.6) k.box([0.022, h - 0.4, 0.045], [1.246 * s, BED + h / 2, z], "#e6eaee");
    k.box([0.034, 0.13, len - 0.24], [1.248 * s, 2.02, mid], C.slateBlue);
  }
  for (let z = REAR + 0.9; z < NOSE - 0.3; z += 1.2) k.box([2.3, 0.012, 0.05], [0, TOP + 0.004, z], "#dfe4e9");
  // The back of the load, cased and stacked.
  for (let i = 0; i < 4; i++) for (const x of [-0.8, -0.27, 0.27, 0.8]) k.round([0.5, 0.38, 0.5], [x, BED + 0.32 + i * 0.4, REAR + 1], i % 2 ? "#b98f61" : "#c39a6b", 0.015);
  // Chassis, rear guard, side skirts, fuel tank and battery box.
  for (const x of [-0.42, 0.42]) k.box([0.12, 0.22, 7.6], [x, 0.8, -1.9], BLACK);
  k.round([2.3, 0.13, 0.12], [0, 0.52, REAR + 0.12], "#3a434e", 0.03);
  for (const x of [-0.8, 0.8]) k.box([0.08, 0.4, 0.08], [x, 0.74, REAR + 0.14], BLACK);
  for (const s of [-1, 1]) {
    k.round([0.05, 0.56, 2.35], [1.19 * s, 0.64, -0.82], "#e3e8ed", 0.02);
    k.box([0.056, 0.03, 2.3], [1.19 * s, 0.7, -0.82], "#b9c3cd");
    // Mudguards over the rear axles, and flaps behind them.
    k.box([0.4, 0.035, 2.5], [1.02 * s, BED - 0.03, -3.4], BLACK);
    k.box([0.36, 0.5, 0.025], [1.02 * s, 0.6, -4.68], BLACK);
  }
  k.cyl(0.29, 0.95, [0.9, 0.63, 0.95], "#aeb8c2", "z", 16);
  for (const z of [0.68, 1.22]) k.cyl(0.297, 0.05, [0.9, 0.63, z], "#59636f", "z", 16);
  k.round([0.45, 0.46, 0.85], [-0.92, 0.64, 0.95], "#3a434e", 0.03);

  // Cab: one rounded side profile, raked screen, black lower bumper.
  k.profile([[1.72, 0.62], [3.9, 0.62], [3.95, 0.95], [3.94, 1.38], [3.74, 2.48], [3.62, 2.7], [3.4, 2.82], [1.78, 2.82]], 2.36, WHITE, 0.07);
  k.round([2.4, 0.34, 0.5], [0, 0.55, 3.74], "#262d35", 0.09, undefined, 2);
  k.box([2.2, 0.3, 1.7], [0, 0.6, 2.85], BLACK);
  // Sun visor, wipers' cowl, grille with slats, badge bar.
  k.round([2.06, 0.05, 0.3], [0, 2.62, 3.82], "#262d35", 0.02, [0.18, 0, 0]);
  k.round([1.5, 0.52, 0.06], [0, 1.03, 3.94], "#12161b", 0.025);
  for (let i = 0; i < 5; i++) k.box([1.42, 0.03, 0.03], [0, 0.84 + i * 0.095, 3.975], "#59636f");
  k.box([0.3, 0.05, 0.02], [0, 1.33, 3.965], "#aeb8c2");
  for (const s of [-1, 1]) {
    // Door seams, handle, step, mirror pair on its arm, wheel arch.
    for (const z of [2.12, 3.42]) k.box([0.012, 1.62, 0.02], [1.182 * s, 1.85, z], "#7d8894");
    k.box([0.012, 0.02, 1.3], [1.182 * s, 1.06, 2.77], "#7d8894");
    k.round([0.03, 0.045, 0.2], [1.195 * s, 1.5, 2.3], "#262d35", 0.012);
    k.round([0.26, 0.06, 0.42], [1.06 * s, 0.42, 3.4], "#59636f", 0.02);
    k.box([0.3, 0.03, 0.03], [1.3 * s, 2.5, 3.62], BLACK);
    k.box([0.24, 0.03, 0.03], [1.3 * s, 1.72, 3.66], BLACK);
    k.round([0.1, 0.52, 0.2], [1.44 * s, 2.2, 3.66], "#262d35", 0.045);
    k.round([0.1, 0.2, 0.2], [1.44 * s, 1.8, 3.66], "#262d35", 0.045);
    k.cyl(0.6, 0.04, [1.172 * s, 0.56, AXLES[2]], "#262d35", "x", 24);
    k.cyl(0.05, 0.62, [1.02 * s, 3.05, 1.68], "#59636f", "y", 8);
  }

  // Refrigeration unit on the nose of the box, above the cab: rounded housing, two fan grilles, louvres.
  k.round([1.96, 0.94, 0.6], [0, 3.2, NOSE + 0.28], "#eef1f4", 0.12, undefined, 2);
  k.box([1.7, 0.05, 0.02], [0, 2.86, NOSE + 0.585], C.slateBlue);
  for (const x of [-0.46, 0.46]) {
    k.cyl(0.32, 0.03, [x, 3.27, NOSE + 0.585], "#12161b", "z", 20);
    for (const r of [0.3, 0.2, 0.1]) k.cyl(r, 0.014, [x, 3.27, NOSE + 0.6 + (0.3 - r) * 0.04], r === 0.2 ? "#20262e" : "#59636f", "z", 20);
    for (let i = 0; i < 3; i++) k.box([0.6, 0.02, 0.012], [x, 3.27, NOSE + 0.612], "#8d99a6", [0, 0, (i * Math.PI) / 3]);
  }
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.box([0.02, 0.03, 0.36], [0.985 * s, 3.02 + i * 0.09, NOSE + 0.28], "#59636f");
  return k.build();
}

/** Dark glass: windscreen and side windows. */
function glassKit() {
  const k = new Kit();
  k.profile([[3.95, 1.46], [3.785, 2.46], [3.6, 2.46], [3.7, 1.46]], 2.12, "#0c1218", 0.02);
  // Runs through the cab, so it shows as a window on both sides.
  k.profile([[2.26, 1.62], [3.3, 1.62], [3.3, 1.5], [3.62, 1.5], [3.44, 2.46], [2.26, 2.46]], 2.385, "#0c1218", 0.008);
  return k.build();
}

function lampKit(dark: boolean) {
  const k = new Kit();
  const head = dark ? "#fff3dc" : "#f3f5f7", tail = dark ? "#c23a30" : "#a8463e";
  for (const s of [-1, 1]) {
    k.round([0.3, 0.13, 0.04], [0.93 * s, 0.86, 3.95], head, 0.015);
    k.round([0.36, 0.028, 0.04], [0.92 * s, 1.0, 3.955], head, 0.01);
    k.round([0.34, 0.09, 0.03], [0.92 * s, 0.53, REAR + 0.045], tail, 0.012);
  }
  return k.build();
}

/** One axle, both sides, with hubs. */
function axleKit() {
  const k = new Kit();
  k.cyl(0.07, 2, [0, 0, 0], BLACK, "x", 8);
  for (const s of [-1, 1]) {
    k.cyl(WHEEL_R - 0.03, 0.3, [1.02 * s, 0, 0], "#1b2026", "x", 24);
    k.cyl(WHEEL_R, 0.22, [1.02 * s, 0, 0], "#1b2026", "x", 24);
    k.cyl(0.27, 0.02, [1.175 * s, 0, 0], "#aeb8c2", "x", 20);
    k.cyl(0.2, 0.025, [1.18 * s, 0, 0], "#7d8894", "x", 16);
    k.cyl(0.08, 0.06, [1.19 * s, 0, 0], "#dfe4e9", "x", 10);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.box([0.03, 0.04, 0.04], [1.195 * s, Math.cos(a) * 0.145, Math.sin(a) * 0.145], "#cfd6dd");
    }
  }
  return k.build();
}

/** One rear door leaf, hinge at the origin, reaching along +x, outside face on -z. */
function leafKit() {
  const k = new Kit();
  const h = TOP - BED - 0.12, y = BED + 0.08 + h / 2;
  k.round([1.21, h, 0.07], [0.605, y, 0], WHITE, 0.02);
  for (const x of [0.86, 1.08]) {
    k.cyl(0.018, h - 0.1, [x, y, -0.055], "#8d99a6", "y", 8);
    k.box([0.2, 0.05, 0.03], [x - 0.08, 2.05, -0.07], "#59636f");
    for (const v of [1.25, 2.6, 3.4]) k.box([0.07, 0.06, 0.04], [x, v, -0.05], "#59636f");
  }
  for (const v of [1.3, 1.9, 2.6, 3.3]) k.box([0.16, 0.06, 0.03], [0.08, v, -0.045], "#7d8894");
  return k.build();
}

const o = new Object3D();
const noRay = () => {};

/** The three reefers: instanced bodies, with a pickable hit box each. A sealed truck closes its doors and drives off. */
export function Trucks() {
  const dark = isDark();
  const geo = useBuilt(() => ({ body: bodyKit(), glass: glassKit(), lamps: lampKit(dark), axle: axleKit(), leaf: leafKit() }), [dark]);
  const roots = useRef<(Group | null)[]>([]);
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const z = useRef(new Float32Array(N).fill(PARKED));
  /** 1 = doors folded back along the box while loading, 0 = shut. */
  const open = useRef(new Float32Array(N).fill(1));
  const placed = useRef(false);

  useLayoutEffect(() => {
    // One bound over the whole drive-off, so nothing is recomputed while they move.
    for (const m of meshes.current) if (m) m.boundingSphere = new Sphere(new Vector3(49, 2, 54), 24);
    placed.current = false;
  }, [geo]);

  useFrame((_, dt) => {
    const [body, glass, lamps, axles, leaves] = meshes.current;
    if (!body || !glass || !lamps || !axles || !leaves) return;
    const { assets } = twin().sim;
    let moved = !placed.current;
    placed.current = true;
    for (let i = 0; i < N; i++) {
      const departed = !!assets[IDS[i]]?.activity.startsWith("Sealed");
      const dz = ((departed ? GONE : PARKED) - z.current[i]) * Math.min(1, dt * 0.25);
      const dOpen = ((departed ? 0 : 1) - open.current[i]) * Math.min(1, dt * 3);
      if (Math.abs(dz) + Math.abs(dOpen) < 1e-4 && !moved) continue;
      moved = true;
      z.current[i] += dz;
      open.current[i] += dOpen;
      roots.current[i]?.position.set(truckX(i), 0, z.current[i]);
      o.rotation.set(0, 0, 0);
      o.position.set(truckX(i), 0.04, z.current[i]);
      o.updateMatrix();
      body.setMatrixAt(i, o.matrix);
      glass.setMatrixAt(i, o.matrix);
      lamps.setMatrixAt(i, o.matrix);
      AXLES.forEach((a, j) => {
        o.position.set(truckX(i), 0.04 + WHEEL_R, z.current[i] + a);
        o.rotation.set(z.current[i] / WHEEL_R, 0, 0);
        o.updateMatrix();
        axles.setMatrixAt(i * 3 + j, o.matrix);
      });
      // Left leaf as built; the right one is the same leaf turned over (it hangs symmetrically about its middle height).
      for (let s = 0; s < 2; s++) {
        const swing = open.current[i] * Math.PI * 1.49;
        o.position.set(truckX(i) + (s ? 1 : -1) * (1.22 + 0.075 * open.current[i]), s ? BED + TOP + 0.08 : 0.04, z.current[i] + REAR - 0.04);
        o.rotation.set(0, s ? -swing : swing, s ? Math.PI : 0);
        o.updateMatrix();
        leaves.setMatrixAt(i * 2 + s, o.matrix);
      }
    }
    if (moved) for (const m of meshes.current) if (m) m.instanceMatrix.needsUpdate = true;
  });

  return (
    <group userData={{ dynamic: true }}>
      {IDS.map((id, i) => (
        <group key={id} ref={(g) => void (roots.current[i] = g)} position={[truckX(i), 0, PARKED]}>
          <Pickable id={id}>
            <mesh position={[0, 1.95, (REAR + 3.95) / 2]} visible={false}>
              <boxGeometry args={[2.7, 3.7, 3.95 - REAR]} />
            </mesh>
            <StatusLight id={id} position={[0, 3.83, -4]} />
          </Pickable>
        </group>
      ))}
      <instancedMesh ref={(m) => void (meshes.current[0] = m)} args={[geo.body, undefined, N]} castShadow receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </instancedMesh>
      <instancedMesh ref={(m) => void (meshes.current[1] = m)} args={[geo.glass, undefined, N]} raycast={noRay}>
        <meshStandardMaterial vertexColors roughness={0.08} metalness={0.2} envMapIntensity={1.5} />
      </instancedMesh>
      <instancedMesh ref={(m) => void (meshes.current[2] = m)} args={[geo.lamps, undefined, N]} raycast={noRay}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={(m) => void (meshes.current[3] = m)} args={[geo.axle, undefined, N * 3]} castShadow raycast={noRay}>
        <meshStandardMaterial {...surf("plastic")} roughness={0.6} vertexColors />
      </instancedMesh>
      <instancedMesh ref={(m) => void (meshes.current[4] = m)} args={[geo.leaf, undefined, N * 2]} receiveShadow raycast={noRay}>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </instancedMesh>
    </group>
  );
}
