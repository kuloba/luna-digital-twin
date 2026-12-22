import { BufferAttribute, BufferGeometry } from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { ReactNode } from "react";
import { mix } from "@/lib/skins";
import { C, shadeLight } from "@/lib/theme";
import { type Finish, surf } from "./surfaces";
import { twin, useTwin } from "@/sim/store";

/**
 * Wraps any group of meshes so it behaves as one selectable asset:
 * hover sets the cursor + hover state, click selects, and the asset's id
 * is the single source of truth for everything else in the UI.
 */
export function Pickable({ id, children, position, rotationY = 0 }: { id: string; children: ReactNode; position?: [number, number, number]; rotationY?: number }) {
  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      onPointerOver={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        twin().hover(id);
        document.body.style.cursor = "pointer";
      }}
      onPointerOut={(e: ThreeEvent<PointerEvent>) => {
        e.stopPropagation();
        if (twin().hoveredId === id) twin().hover(undefined);
        document.body.style.cursor = "";
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (e.delta > 4) return; // ignore drags
        twin().pick(id);
      }}
    >
      {children}
    </group>
  );
}

/** Bevel for a box: about 2 to 3 cm on machinery, less on thin parts. */
const bevelOf = (w: number, h: number, d: number) => Math.min(0.03, Math.min(w, h, d) * 0.14);

const boxCache = new Map<string, BufferGeometry>();
/**
 * A box, centred, whose edges are chamfered and shaded as if rounded: each
 * face keeps its flat normal and the chamfer blends between its neighbours, so
 * every edge catches a line of light. 24 vertices, 44 triangles, cached per size.
 */
export function bevelBox(w: number, h: number, d: number, b = bevelOf(w, h, d)) {
  const key = `${w}|${h}|${d}|${b}`;
  let g = boxCache.get(key);
  if (g) return g;
  const half = [w / 2, h / 2, d / 2];
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  // One vertex per corner and face axis: on that face at full size, pulled in by the bevel along the other two.
  const at = (c: number, axis: number) => c * 3 + axis;
  for (let c = 0; c < 8; c++)
    for (let axis = 0; axis < 3; axis++)
      for (let k = 0; k < 3; k++) {
        const sign = (c >> k) & 1 ? 1 : -1;
        pos.push(sign * (half[k] - (k === axis ? 0 : b)));
        nor.push(k === axis ? sign : 0);
      }
  // Wind each triangle to face away from the centre.
  const tri = (i: number, j: number, k: number) => {
    const p = (n: number, a: number) => pos[n * 3 + a];
    const u = [0, 1, 2].map((a) => p(j, a) - p(i, a)), v = [0, 1, 2].map((a) => p(k, a) - p(i, a));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = [0, 1, 2].reduce((s, a) => s + n[a] * (p(i, a) + p(j, a) + p(k, a)), 0);
    if (out > 0) idx.push(i, j, k);
    else idx.push(i, k, j);
  };
  const quad = (p: number, q: number, r: number, s: number) => (tri(p, q, r), tri(q, s, r));
  for (let axis = 0; axis < 3; axis++) {
    const u = 1 << ((axis + 1) % 3), v = 1 << ((axis + 2) % 3), n = 1 << axis;
    for (const c of [0, n]) quad(at(c, axis), at(c | u, axis), at(c | v, axis), at(c | u | v, axis));
    // The four edges running along this axis, between the faces of the other two.
    const [f, e] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const c of [0, u, v, u | v]) quad(at(c, f), at(c | n, f), at(c, e), at(c | n, e));
  }
  for (let c = 0; c < 8; c++) tri(at(c, 0), at(c, 1), at(c, 2));
  g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
  g.setIndex(idx);
  boxCache.set(key, g);
  return g;
}

const edgeCache = new Map<string, BufferGeometry>();
/** The box's twelve edges, lying on its bevels (plain 1px lines merge into one draw call under <Static>). */
function boxEdges(w: number, h: number, d: number) {
  const key = `${w}|${h}|${d}`;
  let g = edgeCache.get(key);
  if (!g) {
    const b = bevelOf(w, h, d) * 0.4;
    const half = [w / 2 - b, h / 2 - b, d / 2 - b];
    const pos: number[] = [];
    for (let axis = 0; axis < 3; axis++)
      for (let c = 0; c < 8; c++) if (!((c >> axis) & 1)) for (const e of [c, c | (1 << axis)]) for (let k = 0; k < 3; k++) pos.push((e >> k) & 1 ? half[k] : -half[k]);
    g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    edgeCache.set(key, g);
  }
  return g;
}

/** A bevelled box with a faint line on its edges, so its form holds from far away. Origin at the bottom centre. */
export function Block({
  size,
  position = [0, 0, 0],
  color = C.white,
  edge = C.wallEdge,
  opacity = 1,
  edges = true,
  cast = true,
  receive = true,
  emissive,
  emissiveIntensity = 0,
  finish = "paint",
  roughness,
  metalness,
}: {
  size: [number, number, number];
  position?: [number, number, number];
  color?: string;
  edge?: string;
  opacity?: number;
  edges?: boolean;
  cast?: boolean;
  receive?: boolean;
  emissive?: string;
  emissiveIntensity?: number;
  finish?: Finish;
  roughness?: number;
  metalness?: number;
}) {
  const [w, h, d] = size;
  const transparent = opacity < 1;
  const body = shadeLight(color);
  return (
    <mesh geometry={bevelBox(w, h, d)} position={[position[0], position[1] + h / 2, position[2]]} castShadow={cast && !transparent} receiveShadow={receive}>
      <meshStandardMaterial
        {...surf(finish)}
        {...(roughness === undefined ? null : { roughness })}
        {...(metalness === undefined ? null : { metalness })}
        color={body}
        transparent={transparent}
        opacity={opacity}
        depthWrite={!transparent}
        emissive={emissive ?? "#000000"}
        emissiveIntensity={emissiveIntensity}
      />
      {edges ? (
        <lineSegments geometry={boxEdges(w, h, d)}>
          {/* Mostly the body's own colour: the bevel does the work up close. */}
          <lineBasicMaterial color={mix(body, edge, transparent ? 0.8 : 0.4)} />
        </lineSegments>
      ) : null}
    </mesh>
  );
}

/** Small status light — colour follows the asset's live status. */
export function StatusLight({ id, position, radius = 0.16 }: { id: string; position: [number, number, number]; radius?: number }) {
  const status = useTwin((s) => s.sim.assets[id]?.status ?? "IDLE");
  const color = status === "ALERT" ? C.red : status === "WATCH" ? C.amber : status === "CHARGING" ? C.blue : status === "IDLE" ? "#a3afbc" : C.green;
  return (
    <mesh position={position} userData={{ dynamic: true }}>
      <cylinderGeometry args={[radius, radius, 0.12, 16]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={status === "IDLE" ? 0.1 : 0.9} toneMapped={false} />
    </mesh>
  );
}
