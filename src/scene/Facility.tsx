import { Grid, Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { type BufferGeometry, LineBasicMaterial, type Material, MathUtils, MeshStandardMaterial, Vector3 } from "three";
import { C, currentSkin, isDark, shade } from "@/lib/theme";
import { ZONES } from "@/sim/layout";
import { useTwin } from "@/sim/store";
import type { Zone } from "@/sim/types";
import { mix } from "@/lib/skins";
import { buildFloors, buildShell, shellColors } from "./shell";
import { surf } from "./surfaces";

const FONT = "/fonts/geist-latin-600-normal.woff";
const MONO = "/fonts/geist-mono-latin-500-normal.woff";
/** Floor lettering reads left to right from the default 3D view (camera north of the campus, looking south). */
const FLOOR_TEXT: [number, number, number] = [-Math.PI / 2, 0, Math.PI];

/** Ground, campus slab, floors and their markings, and the cut-away walls. Geometry: shell.ts. */
export function Facility() {
  const colors = useMemo(shellColors, []);
  const floors = useMemo(() => buildFloors(colors), [colors]);
  const shell = useMemo(() => buildShell(colors), [colors]);
  useEffect(() => () => [...Object.values(floors), ...Object.values(shell)].forEach((g: BufferGeometry) => g.dispose()), [floors, shell]);
  return (
    <group>
      <Ground />
      <mesh geometry={floors.concrete} receiveShadow>
        <meshStandardMaterial {...surf("concrete")} vertexColors />
      </mesh>
      <mesh geometry={floors.epoxy} receiveShadow>
        <meshStandardMaterial {...surf("epoxy")} vertexColors />
      </mesh>
      <mesh geometry={floors.asphalt} receiveShadow>
        <meshStandardMaterial {...surf("asphalt")} vertexColors />
      </mesh>
      <mesh geometry={shell.solid} castShadow receiveShadow>
        <meshStandardMaterial {...surf("paint")} vertexColors />
      </mesh>
      <mesh geometry={shell.steel} castShadow receiveShadow>
        <meshStandardMaterial {...surf("paint")} roughness={0.4} metalness={0.15} vertexColors />
      </mesh>
      <Sheet geometry={shell.sheet} line={shell.line} />
      <Lettering />
    </group>
  );
}

function Ground() {
  return (
    // Counts as surroundings, so snow lies here too and night falls on it (daylight.ts); kept out of the merge to stay so.
    <group userData={{ dynamic: true, focusSoft: true }}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
        <planeGeometry args={[600, 600]} />
        {/* Unlit and exactly the page colour: bare ground must never read as a darker patch beside the campus. */}
        <meshBasicMaterial color={C.bg} toneMapped={false} />
      </mesh>
      {/* Atlas has no surroundings, so the campus stands on a drawn grid there; elsewhere the map covers it. */}
      {currentSkin().id === "atlas" ? <Grid
        position={[0, -0.01, 0]}
        args={[600, 600]}
        cellSize={2}
        cellThickness={0.5}
        cellColor={shade("#d3dae1", 0.9, "#111a25")}
        sectionSize={10}
        sectionThickness={0.9}
        sectionColor={shade("#c2cbd5", 0.86, "#111a25")}
        fadeFrom={0}
        fadeDistance={200}
        fadeStrength={1.4}
        infiniteGrid
      /> : null}
    </group>
  );
}

/** Outward direction of each wall side: north, east, south, west. */
const NORMAL = [new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)];
const view = new Vector3();

/** Adds the wall fade to a built-in material: opacity by the side a wall faces and by its zone. */
function fading<M extends Material>(m: M, side: { value: number[] }, zone: { value: number[] }): M {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWallSide = side;
    sh.uniforms.uWallZone = zone;
    sh.vertexShader = `attribute vec2 aWall;\nuniform float uWallSide[4];\nuniform float uWallZone[${ZONES.length}];\nvarying float vWallA;\n` + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  vWallA = uWallSide[int(aWall.x + 0.5)] * uWallZone[int(aWall.y + 0.5)];");
    sh.fragmentShader = "varying float vWallA;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n  if (vWallA < 0.004) discard;\n  diffuseColor.a *= vWallA;");
  };
  m.customProgramCacheKey = () => "wall-fade";
  return m;
}

/**
 * The walls above the cut. Sides turned toward the camera fade away and the
 * far sides stand, whichever way you orbit, so rooms always read as rooms and
 * nothing is ever behind a wall. Two draw calls for every wall on the campus.
 */
function Sheet({ geometry, line }: { geometry: BufferGeometry; line: BufferGeometry }) {
  const focus = useTwin((s) => s.focus);
  const [side, zone, walls, edges] = useMemo(() => {
    const u = { value: [0, 0, 0, 0] }, v = { value: ZONES.map(() => 1) };
    const walls = Object.assign(new MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false }), surf("panel"));
    const edges = new LineBasicMaterial({ color: isDark() ? mix(C.wallEdge, C.white, 0.25) : C.wallEdge, transparent: true, opacity: 0.7, depthWrite: false });
    return [u, v, fading(walls, u, v), fading(edges, u, v)] as const;
  }, []);
  useEffect(
    () => () => {
      walls.dispose();
      edges.dispose();
    },
    [walls, edges],
  );
  useFrame(({ camera }, dt) => {
    camera.getWorldDirection(view).negate();
    for (let i = 0; i < 4; i++) side.value[i] = 1 - MathUtils.smoothstep(NORMAL[i].dot(view), -0.12, 0.12);
    for (let i = 0; i < ZONES.length; i++) zone.value[i] = MathUtils.damp(zone.value[i], focus !== "SITE" && focus !== ZONES[i].id ? 0.6 : 1, 8, dt);
  });
  return (
    <group userData={{ dynamic: true }}>
      <mesh geometry={geometry} material={walls} renderOrder={2} />
      <lineSegments geometry={line} material={edges} renderOrder={2} />
    </group>
  );
}

/** Painted lettering: it takes the room's light and shadow like the floor it is on. */
function Paint({ text, x, z, size, font = MONO, k, turn }: { text: string; x: number; z: number; size: number; font?: string; k: number; turn?: boolean }) {
  return (
    <Text font={font} position={[x, 0.062, z]} rotation={turn ? [-Math.PI / 2, 0, -Math.PI / 2] : FLOOR_TEXT} anchorX="left" anchorY="top" fontSize={size} letterSpacing={font === FONT ? 0.05 : 0.02} fillOpacity={k} receiveShadow>
      {text}
      <meshStandardMaterial color={isDark() ? C.white : C.line} roughness={0.7} transparent depthWrite={false} />
    </Text>
  );
}

function Lettering() {
  return (
    <group>
      {ZONES.map((z) => (
        <ZoneName key={z.id} zone={z} />
      ))}
      <Paint text="AMR SPINE · 2-WAY · 1.5 m/s MAX" x={56.5} z={-2.95} size={0.55} k={0.7} />
      <Paint text="AMR HUB · 6 PADS" x={1.6} z={-24.3} size={0.5} k={0.6} />
    </group>
  );
}

function ZoneName({ zone }: { zone: Zone }) {
  const [, , x1, z1] = zone.bounds;
  const focus = useTwin((s) => s.focus);
  const dim = focus !== "SITE" && focus !== zone.id;
  return (
    <>
      <Paint text={zone.short.toUpperCase()} font={FONT} x={x1 - 1.6} z={z1 - 1.2} size={zone.id === "GH" || zone.id === "COLD" ? 1.25 : 1.05} k={dim ? 0.35 : 0.75} />
      <Paint text={`ZONE ${zone.hotkey} · ${zone.stage.replace("_", " ")}`} x={x1 - 1.6} z={z1 - 2.75} size={0.62} k={dim ? 0.25 : 0.55} />
    </>
  );
}
