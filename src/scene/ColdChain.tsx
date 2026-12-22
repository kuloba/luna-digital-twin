import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import { BoxGeometry, type Group } from "three";
import { C } from "@/lib/theme";
import { COLD_ROOMS } from "@/sim/layout";
import { useTwin } from "@/sim/store";
import { Block, Pickable, StatusLight } from "./primitives";

/** Cold rooms, dispatch docks and the reefer trucks. */
export function ColdChain() {
  return (
    <group>
      {COLD_ROOMS.map((r) => (
        <ColdRoom key={r.id} id={r.id} bounds={r.bounds} />
      ))}
      {[43, 49, 55].map((x, i) => (
        <Pickable key={i} id={`DOCK-${i + 1}`} position={[x, 0, 32]}>
          <Block size={[3.4, 3.4, 0.25]} color="#dfe5eb" edge={C.wallEdge} />
          <mesh position={[0, 0.06, 1.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[3.2, 2.2]} />
            <meshBasicMaterial color="#f2c04e" transparent opacity={0.4} />
          </mesh>
        </Pickable>
      ))}
      {["TRK-1", "TRK-2", "TRK-3"].map((id, i) => (
        <Truck key={id} id={id} x={43 + i * 6} />
      ))}
      {/* staging pallets in dispatch */}
      {Array.from({ length: 8 }, (_, i) => (
        <group key={i} position={[41 + (i % 4) * 2.2, 0, 22 + Math.floor(i / 4) * 2.4]}>
          <Block size={[1.6, 0.15, 1.6]} color="#c9a26b" edge="#a3825a" />
          <Block size={[1.5, 1.3, 1.5]} position={[0, 0.15, 0]} color="#eef6fb" edge={C.wallEdge} />
        </group>
      ))}
    </group>
  );
}

function ColdRoom({ id, bounds }: { id: string; bounds: [number, number, number, number] }) {
  const [x0, z0, x1, z1] = bounds;
  const w = x1 - x0;
  const d = z1 - z0;
  const doorOpen = useTwin((s) => (s.sim.assets[id]?.metrics.doorOpen?.value ?? 0) > 0.5);
  const door = useRef<Group>(null);
  useFrame((_, dt) => {
    if (door.current) door.current.rotation.y += ((doorOpen ? -1.4 : 0) - door.current.rotation.y) * Math.min(1, dt * 3);
  });
  const shellEdges = useMemo(() => new BoxGeometry(w, 4.6, d), [w, d]);
  const pallets = useMemo(() => {
    const out: [number, number, number][] = [];
    const n = id === "CR-1" ? 22 : 18;
    for (let i = 0; i < n; i++) out.push([x0 + 2 + (i % 6) * 2.2, 0, z0 + 2.4 + Math.floor(i / 6) * 3.6]);
    return out;
  }, [id, x0, z0]);
  return (
    <Pickable id={id}>
      <mesh position={[(x0 + x1) / 2, 2.3, (z0 + z1) / 2]}>
        <boxGeometry args={[w, 4.6, d]} />
        <meshStandardMaterial color="#e6f2fa" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <lineSegments position={[(x0 + x1) / 2, 2.3, (z0 + z1) / 2]}>
        <edgesGeometry args={[shellEdges]} />
        <lineBasicMaterial color="#7fa6bf" />
      </lineSegments>
      {pallets.map((p, i) => (
        <group key={i} position={p}>
          <Block size={[1.6, 0.14, 1.6]} color="#c9a26b" edge="#a3825a" edges={false} />
          <Block size={[1.5, 1.2 + ((i * 7) % 4) * 0.2, 1.5]} position={[0, 0.14, 0]} color="#f4f8fb" edge="#9db4c4" />
        </group>
      ))}
      {/* door on the corridor side */}
      <group ref={door} userData={{ dynamic: true }} position={[(x0 + x1) / 2 - 1.5, 0, z0]}>
        <Block size={[3, 3.2, 0.14]} position={[1.5, 0, 0]} color={doorOpen ? "#f7d58a" : "#dbe7ef"} edge="#7fa6bf" />
      </group>
      <StatusLight id={id} position={[x1 - 0.8, 4.7, z0 + 0.8]} radius={0.22} />
    </Pickable>
  );
}

function Truck({ id, x }: { id: string; x: number }) {
  const ref = useRef<Group>(null);
  const departed = useTwin((s) => s.sim.assets[id]?.activity.startsWith("Sealed"));
  useFrame((_, dt) => {
    if (!ref.current) return;
    const target = departed ? 70 : 40;
    ref.current.position.z += (target - ref.current.position.z) * Math.min(1, dt * 0.25);
  });
  return (
    <group ref={ref} userData={{ dynamic: true }} position={[x, 0, 40]}>
      <Pickable id={id}>
        {/* reefer box */}
        <Block size={[2.5, 2.9, 8.2]} position={[0, 0.9, -0.2]} color="#fbfcfd" edge={C.wallEdge} />
        <mesh position={[1.27, 2.3, -0.2]} rotation={[0, Math.PI / 2, 0]}>
          <planeGeometry args={[8.0, 0.35]} />
          <meshBasicMaterial color={C.slateBlue} />
        </mesh>
        {/* reefer unit */}
        <Block size={[2, 1.1, 0.5]} position={[0, 2.3, 4.15]} color="#dfe5eb" edge={C.wallEdge} />
        {/* cab */}
        <Block size={[2.4, 2.4, 2.3]} position={[0, 0.5, 5.6]} color="#4f6d8f" edge="#334155" />
        <mesh position={[0, 2.3, 6.77]}>
          <planeGeometry args={[2.1, 0.9]} />
          <meshStandardMaterial color="#1f2a37" roughness={0.2} />
        </mesh>
        {[-1.1, 1.1].map((wx) =>
          [-2.8, -1.6, 5.2].map((wz) => (
            <mesh key={`${wx}${wz}`} position={[wx, 0.45, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.45, 0.45, 0.35, 16]} />
              <meshStandardMaterial color="#1f2937" />
            </mesh>
          )),
        )}
        <StatusLight id={id} position={[0, 3.85, -4]} />
      </Pickable>
    </group>
  );
}
