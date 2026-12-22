import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef } from "react";
import { Color, CylinderGeometry, type InstancedMesh, type Mesh, Object3D } from "three";
import { C, liquidColor as LIQUID } from "@/lib/theme";
import { TANKS } from "@/sim/layout";
import { twin } from "@/sim/store";
import { Block, Pickable, StatusLight } from "./primitives";

/** The utilities yard (tanks and pipe rack) and the LUNA edge node. */
const tmp = new Object3D();
const tmpColor = new Color();

export function TankFarm() {
  return (
    <group>
      {TANKS.map((t) => (
        <Tank key={t.id} {...t} />
      ))}
      {/* pipe rack from the yard into the building */}
      <Block size={[34, 0.25, 0.35]} position={[-38, 2.6, -34.2]} color={C.steelLight} edge={C.steel} />
      <Block size={[34, 0.25, 0.35]} position={[-38, 2.1, -34.2]} color="#a9c7e0" edge={C.steel} />
      {[-54, -46, -38, -30, -22].map((x) => (
        <Block key={x} size={[0.2, 2.7, 0.2]} position={[x, 0, -34.2]} color={C.steel} edge={C.steel} edges={false} />
      ))}
    </group>
  );
}

function Tank({ id, x, z, r, h, role }: (typeof TANKS)[number]) {
  const liquid = useRef<Mesh>(null);
  const level = useRef(0.5);
  const shellEdges = useMemo(() => new CylinderGeometry(r, r, h, 24, 1, true), [r, h]);
  useFrame((_, dt) => {
    const a = twin().sim.assets[id];
    const target = (a?.metrics.level?.value ?? 50) / 100;
    level.current += (target - level.current) * Math.min(1, dt * 2);
    if (liquid.current) {
      const lh = Math.max(0.02, h * level.current * 0.96);
      liquid.current.scale.y = lh;
      liquid.current.position.y = lh / 2 + 0.03;
    }
  });
  const open = role === "water";
  return (
    <Pickable id={id} position={[x, 0, z]}>
      {/* shell */}
      <mesh position={[0, h / 2, 0]}>
        <cylinderGeometry args={[r, r, h, 40, 1, open]} />
        <meshStandardMaterial color={role === "heat" ? "#f4f1ee" : "#f6f9fb"} transparent opacity={0.32} depthWrite={false} side={2} />
      </mesh>
      <lineSegments position={[0, h / 2, 0]}>
        <edgesGeometry args={[shellEdges, 30]} />
        <lineBasicMaterial color={C.wallEdge} />
      </lineSegments>
      {/* liquid */}
      <mesh ref={liquid} userData={{ dynamic: true }} position={[0, 0.5, 0]}>
        <cylinderGeometry args={[r * 0.95, r * 0.95, 1, 40]} />
        <meshStandardMaterial color={LIQUID[role]} transparent opacity={role === "co2" ? 0.55 : 0.82} roughness={0.2} emissive={LIQUID[role]} emissiveIntensity={0.12} />
      </mesh>
      {/* level ticks */}
      {[0.25, 0.5, 0.75].map((f) => (
        <mesh key={f} position={[0, h * f, r + 0.01]}>
          <boxGeometry args={[0.35, 0.03, 0.02]} />
          <meshBasicMaterial color={C.line} />
        </mesh>
      ))}
      {!open ? (
        <mesh position={[0, h + 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[r, 40]} />
          <meshStandardMaterial color="#eef2f5" transparent opacity={0.5} depthWrite={false} />
        </mesh>
      ) : null}
      <StatusLight id={id} position={[0, h + 0.12, 0]} />
    </Pickable>
  );
}

export function EdgeNode() {
  const leds = useRef<InstancedMesh>(null);
  useFrame(({ clock }) => {
    const m = leds.current;
    if (!m) return;
    for (let i = 0; i < 12; i++) {
      const on = Math.sin(clock.elapsedTime * (6 + i) + i * 3) > 0.1;
      m.setColorAt(i, tmpColor.set(on ? (i % 4 === 0 ? C.luna : "#4ade80") : "#1f2937"));
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  });
  useLayoutEffect(() => {
    const m = leds.current;
    if (!m) return;
    for (let i = 0; i < 12; i++) {
      tmp.position.set(-0.4 + (i % 4) * 0.16, 0.5 + Math.floor(i / 4) * 0.45, 0.56);
      tmp.scale.setScalar(1);
      tmp.updateMatrix();
      m.setMatrixAt(i, tmp.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <Pickable id="EDGE-01" position={[-4.2, 0, 29.6]}>
      <Block size={[1.3, 2.1, 1.05]} color="#273444" edge="#0f172a" />
      <instancedMesh ref={leds} args={[undefined, undefined, 12]}>
        <boxGeometry args={[0.08, 0.05, 0.02]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <mesh position={[0, 2.2, 0]}>
        <boxGeometry args={[1.3, 0.08, 1.05]} />
        <meshBasicMaterial color={C.luna} toneMapped={false} />
      </mesh>
    </Pickable>
  );
}
