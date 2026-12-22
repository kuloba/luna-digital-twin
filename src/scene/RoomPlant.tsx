import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { DoubleSide, type InstancedMesh, Object3D } from "three";
import { GlowPads, type Pad } from "./glow";
import { Pickable, StatusLight } from "./primitives";
import { DOSING, fanAt, FANS, HVAC, roomPlantGeometry, rotorGeometry } from "./room-plant-geometry";
import { surf } from "./surfaces";

const tmp = new Object3D();
const noRaycast = () => null;

/** Soft contact shade under what stands on the grow room floor. */
const SHADE: Pad[] = [
  ...HVAC.map(({ at }) => ({ x: at[0], z: at[2], y: 0.07, w: 2.2, d: 3, spread: 0.7, k: 0.8 })),
  ...DOSING.map(({ at }) => ({ x: at[0], z: at[2], y: 0.07, w: 2.3, d: 1.2, spread: 0.5 })),
  { x: -29.9, z: -17.6, y: 0.07, w: 0.7, d: 1.7, spread: 0.4 },
  { x: -10.4, z: -18.4, y: 0.07, w: 0.6, d: 1.2, spread: 0.35 },
];

/**
 * Grow room plant: air handlers on stands with their ducts, the dosing skids,
 * and what stands in the aisles. The bodies are one mesh per material for both
 * rooms (room-plant-geometry.ts); each asset keeps its own hit boxes and light.
 */
export function RoomPlant() {
  const geo = useMemo(() => ({ ...roomPlantGeometry(), rotor: rotorGeometry() }), []);
  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);
  const fans = useRef<InstancedMesh>(null);
  const place = (turn: number) => {
    const m = fans.current;
    if (!m) return;
    for (let u = 0; u < HVAC.length; u++)
      for (let k = 0; k < FANS.length; k++) {
        const [x, y, z] = fanAt(u, k);
        tmp.position.set(x, y, z);
        // Each fan a little out of step with the next, as separate motors are.
        tmp.rotation.set(0, turn * (1 + k * 0.06) + u, 0);
        tmp.updateMatrix();
        m.setMatrixAt(u * FANS.length + k, tmp.matrix);
      }
    m.instanceMatrix.needsUpdate = true;
  };
  useLayoutEffect(() => {
    place(0);
    fans.current?.computeBoundingSphere();
  }, []);
  useFrame(({ clock }) => place(clock.elapsedTime * 6));

  return (
    // Already merged, and coloured by vertex, which the <Static> batches would drop.
    <group userData={{ dynamic: true }}>
      <mesh geometry={geo.paint} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </mesh>
      <mesh geometry={geo.metal} castShadow receiveShadow raycast={noRaycast}>
        <meshStandardMaterial {...surf("galvanised")} metalness={0.4} vertexColors />
      </mesh>
      <mesh geometry={geo.glow} raycast={noRaycast}>
        <meshBasicMaterial toneMapped={false} vertexColors />
      </mesh>
      <mesh geometry={geo.shell} raycast={noRaycast}>
        <meshStandardMaterial {...surf("film")} vertexColors transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <instancedMesh ref={fans} args={[geo.rotor, undefined, HVAC.length * FANS.length]} raycast={noRaycast}>
        <meshStandardMaterial {...surf("plastic")} vertexColors side={DoubleSide} />
      </instancedMesh>
      <GlowPads pads={SHADE} mode="shade" />
      {HVAC.map(({ id, at }) => (
        <Pickable key={id} id={id} position={at}>
          <mesh position={[0, 0.7, 0]} visible={false}>
            <boxGeometry args={[2.7, 1.5, 3.5]} />
          </mesh>
          <mesh position={[0.55, -2.7, 0.75]} visible={false}>
            <boxGeometry args={[0.8, 5.4, 0.8]} />
          </mesh>
          <StatusLight id={id} position={[1.0, 1.36, -1.3]} radius={0.17} />
        </Pickable>
      ))}
      {DOSING.map(({ id, at }) => (
        <Pickable key={id} id={id} position={at}>
          <mesh position={[0, 1, 0]} visible={false}>
            <boxGeometry args={[2.5, 2, 1.5]} />
          </mesh>
          <StatusLight id={id} position={[0.82, 1.95, 0.3]} />
        </Pickable>
      ))}
    </group>
  );
}
