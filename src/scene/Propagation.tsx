import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { type InstancedMesh, Object3D } from "three";
import { C } from "@/lib/theme";
import { Block, Pickable, StatusLight } from "./primitives";

const tmp = new Object3D();

export function Propagation() {
  const trays = useRef<InstancedMesh>(null);
  const N = 14;
  useFrame(({ clock }) => {
    const m = trays.current;
    if (!m) return;
    for (let i = 0; i < N; i++) {
      const z = -27 + (((clock.elapsedTime * 0.9 + i * (19 / N)) % 19) + 19) % 19;
      tmp.position.set(0, 0.95, z);
      tmp.scale.set(1, 1, 1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <Pickable id="SEED-01" position={[-54.5, 0, 0]}>
        {/* conveyor */}
        <Block size={[1.4, 0.8, 20]} position={[0, 0, -18]} color={C.white} edge={C.wallEdge} />
        <mesh position={[0, 0.82, -18]}>
          <boxGeometry args={[1.2, 0.04, 20]} />
          <meshStandardMaterial color={C.belt} roughness={0.8} />
        </mesh>
        <instancedMesh ref={trays} args={[undefined, undefined, N]} castShadow>
          <boxGeometry args={[1, 0.12, 0.6]} />
          <meshStandardMaterial color="#6d5a45" roughness={1} />
        </instancedMesh>
        {/* seeder head + hopper */}
        <Block size={[2.4, 1.2, 2.2]} position={[0, 0.8, -24]} color={C.white} edge={C.wallEdge} />
        <mesh position={[0, 2.6, -24]} rotation={[Math.PI, 0, 0]} castShadow>
          <coneGeometry args={[0.8, 1.1, 4]} />
          <meshStandardMaterial color="#dfe5ea" />
        </mesh>
        {/* substrate filler */}
        <Block size={[2.2, 1.6, 2]} position={[0, 0.8, -12.5]} color="#f3f5f7" edge={C.wallEdge} />
        <StatusLight id="SEED-01" position={[0.9, 2.1, -24]} />
      </Pickable>
      {[0, 1, 2].map((i) => {
        const id = `GERM-0${i + 1}`;
        return (
          <Pickable key={id} id={id} position={[-45.5, 0, -25 + i * 7.4]}>
            <Block size={[6, 3, 5.2]} color="#f8fafc" edge={C.wallEdge} />
            {/* glazed front shows racks inside */}
            <mesh position={[3.02, 1.5, 0]} rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[4.6, 2.4]} />
              <meshStandardMaterial color="#cfe6c4" emissive="#9fd18a" emissiveIntensity={i === 2 ? 0.05 : 0.25} transparent opacity={0.65} />
            </mesh>
            {[0.6, 1.3, 2.0].map((y) => (
              <mesh key={y} position={[3.05, y, 0]} rotation={[0, Math.PI / 2, 0]}>
                <planeGeometry args={[4.3, 0.08]} />
                <meshBasicMaterial color="#5c7a52" />
              </mesh>
            ))}
            <StatusLight id={id} position={[2.4, 3.08, -2]} />
          </Pickable>
        );
      })}
    </group>
  );
}
