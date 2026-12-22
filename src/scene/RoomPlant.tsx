import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type { Group } from "three";
import { C } from "@/lib/theme";
import { Block, Pickable, StatusLight } from "./primitives";

/** Grow room plant: rooftop HVAC with its ducts, and the dosing skids. */
export function RoomPlant() {
  return (
    <group>
      {(["HVAC-V1", "HVAC-V2"] as const).map((id, i) => (
        <Pickable key={id} id={id} position={[i === 0 ? -36.2 : -17.2, 5.4, -27]}>
          <Block size={[2.6, 1.3, 3.4]} color="#f3f5f7" edge={C.wallEdge} />
          <Fan position={[0, 1.32, -0.75]} />
          <Fan position={[0, 1.32, 0.85]} />
          <StatusLight id={id} position={[1.1, 1.42, 1.5]} />
          {/* duct down to the room */}
          <Block size={[0.8, 5.4, 0.8]} position={[0.6, -5.4, -1.2]} color="#eef1f4" edge={C.wallEdge} />
        </Pickable>
      ))}
      {(["DOS-V1", "DOS-V2"] as const).map((id, i) => (
        <Pickable key={id} id={id} position={[i === 0 ? -23.2 : -4.2, 0, -27.6]}>
          <Block size={[2.4, 1.6, 1.4]} color={C.white} edge={C.wallEdge} />
          {[-0.75, -0.25, 0.25, 0.75].map((x, k) => (
            <mesh key={k} position={[x, 2.05, 0]} castShadow>
              <cylinderGeometry args={[0.18, 0.18, 0.9, 16]} />
              <meshStandardMaterial color={k === 0 ? "#7aa7d8" : k === 1 ? "#8fbf7a" : k === 2 ? "#c4a24f" : "#d0d6dc"} roughness={0.4} transparent opacity={0.9} />
            </mesh>
          ))}
          <mesh position={[0, 1.0, 0.71]}>
            <planeGeometry args={[0.9, 0.45]} />
            <meshStandardMaterial color="#14202e" emissive="#2a6cb3" emissiveIntensity={0.5} />
          </mesh>
          <StatusLight id={id} position={[1.05, 1.68, 0.5]} />
        </Pickable>
      ))}
    </group>
  );
}

function Fan({ position }: { position: [number, number, number] }) {
  const ref = useRef<Group>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 6;
  });
  return (
    <group position={position}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.62, 24]} />
        <meshStandardMaterial color="#2d3a4a" />
      </mesh>
      <group ref={ref} userData={{ dynamic: true }} position={[0, 0.03, 0]}>
        {[0, 1, 2].map((k) => (
          <mesh key={k} rotation={[0, (k * Math.PI * 2) / 3, 0]} position={[0, 0, 0]}>
            <boxGeometry args={[1.1, 0.02, 0.16]} />
            <meshStandardMaterial color="#9aa8b6" />
          </mesh>
        ))}
      </group>
    </group>
  );
}
