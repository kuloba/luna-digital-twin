import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { AdditiveBlending, Color, type Group, type InstancedMesh, MathUtils, NormalBlending, Object3D } from "three";
import { C, isDark } from "@/lib/theme";
import { clockNow } from "@/lib/clock";
import { amrPose } from "@/sim/engine";
import { twin } from "@/sim/store";
import { Kit, softSpot } from "./cold-kit";
import { Pickable } from "./primitives";
import { surf } from "./surfaces";
import { useBuilt } from "./use-built";

const IDS = Array.from({ length: 10 }, (_, i) => `AMR-${String(i + 1).padStart(2, "0")}`);
const N = IDS.length;
const DECK = 0.4;

/** The robot itself: rounded shell over a black bumper skirt, lift deck, lidar turret and corner scanners. */
function bodyKit() {
  const k = new Kit();
  k.slab(0.98, 1.36, 0.13, 0.17, [0, 0.115, 0], "#20262e", 0.02);
  k.slab(0.93, 1.3, 0.15, 0.17, [0, 0.285, 0], "#fbfcfd", 0.035);
  // Lift deck, with grip strips and the scissor gap under it.
  k.slab(0.72, 0.9, 0.03, 0.05, [0, 0.365, -0.13], "#12161b", 0.005);
  k.slab(0.8, 0.98, 0.035, 0.07, [0, DECK - 0.012, -0.13], "#aeb8c2", 0.008);
  for (const x of [-0.26, 0, 0.26]) k.box([0.07, 0.008, 0.84], [x, DECK + 0.006, -0.13], "#59636f");
  // Lidar turret on the nose, kept clear of the load.
  k.cyl(0.115, 0.05, [0, 0.38, 0.5], "#2b323b", "y", 16, 0.1);
  k.cyl(0.085, 0.07, [0, 0.44, 0.5], "#0d1115", "y", 16);
  k.cyl(0.09, 0.025, [0, 0.487, 0.5], "#dfe5eb", "y", 16, 0.075);
  // Safety scanners on opposite corners, charge contacts at the back.
  for (const s of [-1, 1]) k.cyl(0.06, 0.07, [0.43 * s, 0.13, 0.62 * s], "#4a5562", "y", 10);
  k.box([0.22, 0.05, 0.03], [0, 0.12, -0.685], "#b08d57");
  // Drive wheels, just showing under the skirt.
  for (const x of [-0.36, 0.36]) k.cyl(0.09, 0.08, [x, 0.09, 0], "#0d1115", "x", 12);
  // Stop buttons.
  for (const x of [-0.36, 0.36]) k.cyl(0.022, 0.02, [x, 0.37, 0.47], "#59636f", "y", 8);
  return k.build();
}

/** The status band all round the shell, wider on the nose: readable from any side, and from the site view. */
function lampKit() {
  const k = new Kit();
  k.slab(0.955, 1.33, 0.04, 0.17, [0, 0.2, 0], "#ffffff", 0.005);
  k.round([0.56, 0.055, 0.03], [0, 0.275, 0.652], "#ffffff", 0.012);
  k.round([0.3, 0.045, 0.03], [0, 0.275, -0.652], "#ffffff", 0.012);
  return k.build();
}

/** Four stacked nursery trays, the top one full of heads. */
function trayKit() {
  const k = new Kit();
  for (let i = 0; i < 4; i++) {
    const y = DECK + 0.02 + i * 0.165;
    k.round([0.78, 0.06, 0.94], [0, y + 0.03, -0.13], "#eef1f4", 0.02);
    for (const x of [-0.375, 0.375]) k.box([0.03, 0.05, 0.94], [x, y + 0.08, -0.13], "#dfe4e9");
    // Corner posts carry the next tray, with the crop showing in the gap.
    for (const x of [-0.36, 0.36]) for (const z of [-0.57, 0.31]) k.box([0.035, 0.17, 0.035], [x, y + 0.08, z], "#aab4bf");
    k.greens(0.66, 0.86, 4, 5, [0, y + 0.1, -0.13], i === 3 ? 0.1 : 0.085, i + 1.3, i < 3);
  }
  return k.build();
}

/** Cases from the pack hall: a taped, labelled stack. */
function caseKit() {
  const k = new Kit();
  for (let i = 0; i < 3; i++)
    for (const x of [-0.195, 0.195])
      for (const z of [-0.37, 0.11]) {
        const y = DECK + 0.13 + i * 0.225;
        k.box([0.38, 0.215, 0.47], [x, y, z], (i + (x > 0 ? 1 : 0)) % 2 ? "#b98f61" : "#c39a6b");
        k.mark(0.05, 0.47, [x, y + 0.11, z], "y", "#dcc49c");
        k.mark(0.16, 0.1, [Math.sign(x) * 0.388, y, z], x > 0 ? "x" : "-x", "#f1f3f5");
        k.mark(0.05, 0.08, [x, y + 0.066, z < 0 ? -0.608 : 0.348], z < 0 ? "-z" : "z", "#dcc49c");
        k.mark(0.13, 0.08, [x + 0.08, y - 0.03, z < 0 ? -0.608 : 0.348], z < 0 ? "-z" : "z", "#f1f3f5");
      }
  return k.build();
}

const o = new Object3D();
const col = new Color();
const noRay = () => {};

/** The whole fleet is a handful of instanced draws; each robot keeps its own pickable hit box. */
export function Robots() {
  const dark = isDark();
  const geo = useBuilt(() => ({ body: bodyKit(), lamp: lampKit(), trays: trayKit(), cases: caseKit() }), []);
  const spot = useBuilt(softSpot, []);
  const body = useRef<InstancedMesh>(null);
  const lamp = useRef<InstancedMesh>(null);
  const trays = useRef<InstancedMesh>(null);
  const cases = useRef<InstancedMesh>(null);
  const glow = useRef<InstancedMesh>(null);
  const shade = useRef<InstancedMesh>(null);
  const roots = useRef<(Group | null)[]>([]);
  const heading = useRef(new Float32Array(N));

  useFrame(({ clock, camera }, dt) => {
    const b = body.current, l = lamp.current, tr = trays.current, ca = cases.current, gl = glow.current, sh = shade.current;
    if (!b || !l || !tr || !ca || !gl || !sh) return;
    const { sim } = twin();
    // From the site view a robot is ten pixels long: its light reaches a little wider and brighter there.
    const far = 1 - MathUtils.smoothstep(camera.zoom, 9, 24);
    for (let i = 0; i < N; i++) {
      const r = sim.amrs[IDS[i]];
      const a = sim.assets[IDS[i]];
      const g = roots.current[i];
      if (!r || !a || !g) continue;
      const p = amrPose(r, sim.lastTickAt, clockNow());
      g.position.x += (p.x - g.position.x) * Math.min(1, dt * 10);
      g.position.z += (p.z - g.position.z) * Math.min(1, dt * 10);
      if (p.moving) {
        let d = p.heading - heading.current[i];
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        heading.current[i] += d * Math.min(1, dt * 8);
      }
      g.rotation.y = heading.current[i];

      o.position.set(g.position.x, 0.055, g.position.z);
      o.rotation.set(0, heading.current[i], 0);
      o.scale.setScalar(1);
      o.updateMatrix();
      b.setMatrixAt(i, o.matrix);
      l.setMatrixAt(i, o.matrix);
      const loaded = (a.metrics.payload?.value ?? 0) > 0;
      const boxed = loaded && !!r.mission && /pallet|case/i.test(r.mission.payload);
      o.scale.setScalar(loaded && !boxed ? 1 : 0);
      o.updateMatrix();
      tr.setMatrixAt(i, o.matrix);
      o.scale.setScalar(boxed ? 1 : 0);
      o.updateMatrix();
      ca.setMatrixAt(i, o.matrix);

      // Status colour: same logic for the lamp band and the light it spills.
      const watch = a.status === "WATCH" || a.status === "ALERT";
      col.set(watch ? C.amber : r.state === "CHARGING" ? C.blue : p.moving ? C.green : "#9aa8b6");
      const pulse = a.status === "WATCH" ? 0.75 + Math.sin(clock.elapsedTime * 8) * 0.35 : 1;
      if (dark) col.multiplyScalar(1.25 * pulse);
      else col.multiplyScalar(pulse);
      l.setColorAt(i, col);
      if (dark) col.multiplyScalar(1 + far * 1.2);
      gl.setColorAt(i, col);

      o.rotation.set(-Math.PI / 2, 0, heading.current[i]);
      o.position.y = 0.078;
      o.scale.set(1.75, 2.15, 1);
      o.updateMatrix();
      sh.setMatrixAt(i, o.matrix);
      o.position.y = 0.082;
      o.scale.set(2.5 + far * 1.3, 2.9 + far * 1.3, 1);
      o.updateMatrix();
      gl.setMatrixAt(i, o.matrix);
    }
    b.instanceMatrix.needsUpdate = l.instanceMatrix.needsUpdate = tr.instanceMatrix.needsUpdate = ca.instanceMatrix.needsUpdate = gl.instanceMatrix.needsUpdate = sh.instanceMatrix.needsUpdate = true;
    if (l.instanceColor) l.instanceColor.needsUpdate = true;
    if (gl.instanceColor) gl.instanceColor.needsUpdate = true;
  });

  // Robots drive the corridor between buildings: in the campus view they count as part of it.
  return (
    <group userData={{ focusSite: true }}>
      {IDS.map((id, i) => (
        <group key={id} ref={(g) => void (roots.current[i] = g)}>
          <Pickable id={id}>
            <mesh position={[0, 0.5, 0]} visible={false}>
              <boxGeometry args={[1.4, 1.1, 1.8]} />
            </mesh>
          </Pickable>
        </group>
      ))}
      {/* They roam the whole campus, so none of these are culled. */}
      <instancedMesh ref={body} args={[geo.body, undefined, N]} castShadow receiveShadow frustumCulled={false} raycast={noRay}>
        <meshStandardMaterial {...surf("plastic")} vertexColors />
      </instancedMesh>
      <instancedMesh ref={lamp} args={[geo.lamp, undefined, N]} frustumCulled={false} raycast={noRay}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={trays} args={[geo.trays, undefined, N]} castShadow frustumCulled={false} raycast={noRay}>
        <meshStandardMaterial {...surf("plastic")} vertexColors />
      </instancedMesh>
      <instancedMesh ref={cases} args={[geo.cases, undefined, N]} castShadow frustumCulled={false} raycast={noRay}>
        <meshStandardMaterial {...surf("cardboard")} vertexColors />
      </instancedMesh>
      <instancedMesh ref={shade} args={[undefined, undefined, N]} frustumCulled={false} raycast={noRay} renderOrder={1}>
        <planeGeometry />
        <meshBasicMaterial color="#05070a" alphaMap={spot} transparent opacity={dark ? 0.8 : 0.5} depthWrite={false} toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={glow} args={[undefined, undefined, N]} frustumCulled={false} raycast={noRay} renderOrder={2}>
        <planeGeometry />
        <meshBasicMaterial alphaMap={spot} transparent opacity={dark ? 0.55 : 0.4} depthWrite={false} toneMapped={false} blending={dark ? AdditiveBlending : NormalBlending} />
      </instancedMesh>
    </group>
  );
}
