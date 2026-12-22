import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { Color, type Group, type InstancedMesh, type Mesh, Object3D } from "three";
import { C } from "@/lib/theme";
import { useTwin } from "@/sim/store";
import { Block, Pickable, StatusLight } from "./primitives";

/** Harvest, the processing line, QA and packing. */
const tmp = new Object3D();
const tmpColor = new Color();

function RobotArm({ active }: { active: boolean }) {
  const base = useRef<Group>(null);
  const upper = useRef<Group>(null);
  const fore = useRef<Group>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    const k = active ? 1 : 0.08;
    if (base.current) base.current.rotation.y = Math.sin(t * 0.9) * 1.1 * k;
    if (upper.current) upper.current.rotation.z = -0.5 + Math.sin(t * 1.8) * 0.35 * k;
    if (fore.current) fore.current.rotation.z = 1.2 + Math.cos(t * 1.8) * 0.4 * k;
  });
  return (
    <group>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.55, 0.65, 0.5, 24]} />
        <meshStandardMaterial color={C.white} />
      </mesh>
      <group ref={base} userData={{ dynamic: true }} position={[0, 0.5, 0]}>
        <mesh position={[0, 0.25, 0]} castShadow>
          <cylinderGeometry args={[0.38, 0.38, 0.5, 20]} />
          <meshStandardMaterial color={C.luna} roughness={0.5} />
        </mesh>
        <group ref={upper} position={[0, 0.5, 0]}>
          <mesh position={[0.75, 0, 0]} castShadow>
            <boxGeometry args={[1.5, 0.26, 0.3]} />
            <meshStandardMaterial color={C.white} />
          </mesh>
          <group ref={fore} position={[1.5, 0, 0]}>
            <mesh position={[0.6, 0, 0]} castShadow>
              <boxGeometry args={[1.2, 0.2, 0.24]} />
              <meshStandardMaterial color={C.white} />
            </mesh>
            <mesh position={[1.25, 0, 0]} castShadow>
              <boxGeometry args={[0.18, 0.36, 0.36]} />
              <meshStandardMaterial color={C.steel} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

function HarvesterCell({ id, position }: { id: string; position: [number, number, number] }) {
  const active = useTwin((s) => s.sim.assets[id]?.status === "ACTIVE");
  return (
    <Pickable id={id} position={position}>
      {/* safety fence */}
      {[
        [0, -1.9, 3.8, 0.05],
        [0, 1.9, 3.8, 0.05],
        [-1.9, 0, 0.05, 3.8],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, 0.7, z]}>
          <boxGeometry args={[w, 1.4, d]} />
          <meshStandardMaterial color="#f6c25b" transparent opacity={0.35} depthWrite={false} />
        </mesh>
      ))}
      <Block size={[2.6, 0.7, 1.6]} position={[0.3, 0, -0.9]} color={C.white} edge={C.wallEdge} />
      <group position={[-0.6, 0, 0.6]}>
        <RobotArm active={active} />
      </group>
      <StatusLight id={id} position={[1.5, 0.78, -1.5]} />
      <mesh position={[0, 1.3, 0]} visible={false}>
        <boxGeometry args={[3.8, 2.6, 3.8]} />
      </mesh>
    </Pickable>
  );
}

/** The cutting / grading / packing line that runs through Harvest → QA → Pack. */
function ProcessLine() {
  const items = useRef<InstancedMesh>(null);
  const N = 70;
  const x0 = 3;
  const x1 = 56.5;
  useFrame(({ clock }) => {
    const m = items.current;
    if (!m) return;
    const len = x1 - x0;
    for (let i = 0; i < N; i++) {
      const x = x0 + ((clock.elapsedTime * 1.2 + (i * len) / N) % len);
      const packed = x > 49;
      tmp.position.set(x, 0.98, -21 + Math.sin(i * 12.9) * 0.18);
      tmp.scale.set(packed ? 0.42 : 0.32, packed ? 0.2 : 0.24, packed ? 0.32 : 0.32);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
      m.setColorAt(i, tmpColor.set(packed ? "#e9f0f4" : x > 21 && x < 36 && i % 11 === 0 ? "#c9b94e" : "#8ccc63"));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  return (
    <Pickable id="CUT-01">
      <mesh position={[(x0 + x1) / 2, 0.42, -21]} castShadow receiveShadow>
        <boxGeometry args={[x1 - x0, 0.84, 1.3]} />
        <meshStandardMaterial color={C.white} />
      </mesh>
      <mesh position={[(x0 + x1) / 2, 0.86, -21]}>
        <boxGeometry args={[x1 - x0, 0.03, 1.1]} />
        <meshStandardMaterial color={C.belt} roughness={0.9} />
      </mesh>
      <instancedMesh ref={items} args={[undefined, undefined, N]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.7} />
      </instancedMesh>
    </Pickable>
  );
}

function ScanTunnel() {
  const beam = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (beam.current) beam.current.position.x = Math.sin(clock.elapsedTime * 2.4) * 1.3;
  });
  return (
    <Pickable id="QA-02" position={[31, 0, -21]}>
      <Block size={[3.4, 0.3, 1.9]} position={[0, 1.95, 0]} color="#f3f5f7" edge={C.wallEdge} />
      <Block size={[3.4, 2.0, 0.22]} position={[0, 0, -0.95]} color="#f3f5f7" edge={C.wallEdge} />
      <Block size={[3.4, 2.0, 0.22]} position={[0, 0, 0.95]} color="#f3f5f7" edge={C.wallEdge} opacity={0.5} />
      <mesh ref={beam} userData={{ dynamic: true }} position={[0, 1.35, 0]}>
        <boxGeometry args={[0.05, 1.1, 1.6]} />
        <meshBasicMaterial color="#5fb4ff" transparent opacity={0.55} toneMapped={false} />
      </mesh>
      <StatusLight id="QA-02" position={[1.4, 2.32, 0.6]} />
      <mesh position={[0, 1.1, 0]} visible={false}>
        <boxGeometry args={[3.6, 2.4, 2.2]} />
      </mesh>
    </Pickable>
  );
}

function Sealer() {
  const head = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (head.current) head.current.position.y = 1.65 + Math.abs(Math.sin(clock.elapsedTime * 3.3)) * 0.35;
  });
  return (
    <Pickable id="SEAL-01" position={[50.5, 0, -21]}>
      <Block size={[3.2, 0.3, 2.2]} position={[0, 2.2, 0]} color={C.white} edge={C.wallEdge} />
      {[-1.45, 1.45].map((x) => (
        <Block key={x} size={[0.25, 2.2, 2.2]} position={[x, 0, 0]} color={C.white} edge={C.wallEdge} />
      ))}
      <mesh ref={head} userData={{ dynamic: true }} position={[0, 1.7, 0]} castShadow>
        <boxGeometry args={[1.6, 0.3, 1.2]} />
        <meshStandardMaterial color={C.steel} />
      </mesh>
      <StatusLight id="SEAL-01" position={[1.3, 2.58, 0.8]} />
    </Pickable>
  );
}

export function HarvestToPack() {
  const lineBatch = useTwin((s) => s.sim.assets["HRV-01"]?.status);
  void lineBatch;
  return (
    <group>
      <HarvesterCell id="HRV-01" position={[7, 0, -14]} />
      <HarvesterCell id="HRV-02" position={[15, 0, -14]} />
      {/* tray de-stacker feeding the harvesters */}
      <Block size={[4, 1.2, 2.2]} position={[5.5, 0, -7.6]} color="#f3f5f7" edge={C.wallEdge} />
      <ProcessLine />
      <Pickable id="QA-01" position={[25.5, 0, -21]}>
        <Block size={[2.4, 1.25, 1.8]} color={C.white} edge={C.wallEdge} />
        <mesh position={[0, 1.7, -0.6]}>
          <boxGeometry args={[0.9, 0.55, 0.06]} />
          <meshStandardMaterial color="#14202e" emissive="#3c9a62" emissiveIntensity={0.6} />
        </mesh>
        <StatusLight id="QA-01" position={[1, 1.32, 0.7]} />
      </Pickable>
      <ScanTunnel />
      <Pickable id="QA-03" position={[31.5, 0, -26.5]}>
        <Block size={[6, 2.6, 4]} color="#fbfcfd" edge={C.wallEdge} opacity={0.55} />
        <Block size={[2.2, 0.9, 0.8]} position={[-1.4, 0, -1.3]} color="#e8edf2" edge={C.wallEdge} />
        <Block size={[1.2, 1.6, 0.8]} position={[1.8, 0, -1.3]} color="#e8edf2" edge={C.wallEdge} />
        <StatusLight id="QA-03" position={[2.6, 2.68, 1.6]} />
      </Pickable>
      <Pickable id="WASH-01" position={[43, 0, -21]}>
        <Block size={[4.2, 1.3, 2.4]} color={C.white} edge={C.wallEdge} />
        <mesh position={[0, 1.32, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[3.8, 2]} />
          <meshStandardMaterial color="#7cc3ec" emissive="#4aa3d9" emissiveIntensity={0.25} transparent opacity={0.8} />
        </mesh>
        <StatusLight id="WASH-01" position={[1.8, 1.42, 1]} />
      </Pickable>
      <Sealer />
      {/* outfeed pallets */}
      {[0, 1, 2].map((i) => (
        <group key={i} position={[53.5 + (i % 2) * 2, 0, -11 - Math.floor(i / 2) * 2.2]}>
          <Block size={[1.6, 0.15, 1.6]} color="#c9a26b" edge="#a3825a" />
          <Block size={[1.5, 1.1 + i * 0.2, 1.5]} position={[0, 0.15, 0]} color="#f1f4f7" edge={C.wallEdge} />
        </group>
      ))}
    </group>
  );
}
