import { Html, Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { CanvasTexture, ClampToEdgeWrapping, DoubleSide, type Group, type Mesh, type MeshBasicMaterial, SRGBColorSpace, type Texture } from "three";
import { C, isDark, LINE } from "@/lib/theme";
import { useStage } from "@/hud/luna-stage";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin, type LunaTarget } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { scoutBotPos } from "./Glasshouse";
import { amrPos } from "./Overlays";

/**
 * Luna reading the twin. While she composes an answer about something, that
 * thing plays a scan in Luna's own amber (her avatar and pins):
 *  - an object: its box pulses and an amber band sweeps up its
 *    sides, with a scan line riding the band's leading edge and a soft halo on
 *    the floor. Several objects (a batch's towers) sweep in sequence.
 *  - a place: its footprint pulses and an amber band
 *    sweeps across the floor, led by a wall-high light curtain whose top edge
 *    clears the crop canopy.
 * It fades in, loops until the last word of the answer lands, then fades out.
 * Cost: a handful of unlit meshes and lines, two shared 1-pixel-wide gradient
 * textures, no post-processing and nothing when Luna is idle.
 */
export function LunaScan() {
  const target = useTwin((s) => s.lunaTarget);
  const [shown, setShown] = useState<LunaTarget>();
  const level = useRef(0);
  useEffect(() => {
    if (target) setShown(target);
  }, [target]);
  useFrame((_, dt) => {
    const want = target ? 1 : 0;
    const step = Math.min(dt, 0.05) / (want ? 0.4 : 0.9);
    level.current = want ? Math.min(1, level.current + step) : Math.max(0, level.current - step);
    if (!target && shown && level.current === 0) setShown(undefined);
  });
  if (!shown) return null;
  return (
    <group userData={{ noFocus: true }}>
      {shown.kind === "zone" ? (
        <PlaceScan key={`${shown.n}-${shown.ids[0]}`} id={shown.ids[0] as ZoneId} level={level} />
      ) : (
        shown.ids.map((id, i) => <ObjectScan key={`${shown.n}-${id}`} id={id} order={i} count={shown.ids.length} level={level} label={i === 0} />)
      )}
    </group>
  );
}

type Level = { current: number };

/* ------------------------------------------------------------------ */
/* Gradient bands                                                      */
/* ------------------------------------------------------------------ */

/**
 * A white band on a transparent strip, read through `color`: a faint trail
 * that brightens towards a crisp leading edge at the top (v = 1). Clamped, so
 * sliding it with `offset` past either end shows nothing.
 */
function bandTexture(across = false): Texture {
  const c = document.createElement("canvas");
  c.width = across ? 128 : 1;
  c.height = across ? 1 : 128;
  const g = c.getContext("2d")!;
  // Canvas y runs down and texture v runs up, so the vertical band is drawn bottom-to-top.
  const grad = across ? g.createLinearGradient(0, 0, 128, 0) : g.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(0.65, "rgba(255,255,255,0.4)");
  grad.addColorStop(0.92, "rgba(255,255,255,0.8)");
  grad.addColorStop(0.97, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  return t;
}

/** A soft round glow for the floor under an object. */
function haloTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.55, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

let BAND: Texture | undefined;
let BAND_X: Texture | undefined;
let HALO: Texture | undefined;
const band = () => (BAND ??= bandTexture());
const bandAcross = () => (BAND_X ??= bandTexture(true));
const halo = () => (HALO ??= haloTexture());

/** The band covers this share of the height it sweeps (the rest is clear). */
const BAND_SPAN = 0.45;

/** Slides a band texture so its leading edge sits at fraction `f` (0–1+) of the surface. */
function placeBand(tex: Texture, f: number, axis: "x" | "y") {
  const r = 1 / BAND_SPAN;
  tex.repeat[axis] = r;
  tex.offset[axis] = 1 - f * r;
}

const ease = (t: number) => t * t * (3 - 2 * t);

/* ------------------------------------------------------------------ */
/* Objects                                                             */
/* ------------------------------------------------------------------ */

const OBJECT_PERIOD = 1.9;

function ObjectScan({ id, order, count, level, label }: { id: string; order: number; count: number; level: Level; label: boolean }) {
  const kind = useTwin((s) => s.sim.assets[id]?.kind);
  const rawSize = useTwin((s) => s.sim.assets[id]?.size);
  const size: [number, number, number] | undefined = kind === "CAMERA" && scoutBotPos[id] ? [0.7, 3.6, 1.0] : rawSize;
  const root = useRef<Group>(null);
  const ring = useRef<Group>(null);
  const shell = useRef<Mesh>(null);
  const floor = useRef<Mesh>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const edges = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ringLine = useRef<any>(null);
  const tex = useMemo(() => {
    const t = band().clone();
    t.needsUpdate = true;
    return t;
  }, []);
  useEffect(() => () => tex.dispose(), [tex]);

  const big = kind === "ROOM" || kind === "COMPARTMENT" || kind === "COLD_ROOM";
  const pad = big ? 0.35 : kind === "ROW" ? 0.3 : 0.5;
  const w = (size?.[0] ?? 0) / 2 + pad;
  const d = (size?.[2] ?? 0) / 2 + pad;
  const h = Math.max(1.2, (size?.[1] ?? 0) + (big ? 0.15 : 0.45));
  const box = useMemo(() => boxEdges(w, h, d), [w, h, d]);
  const rim = useMemo(() => [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d], [-w, 0, -d]] as [number, number, number][], [w, d]);

  useFrame(({ clock }) => {
    const a = twin().sim.assets[id];
    if (!root.current || !a) return;
    const bot = a.kind === "CAMERA" ? scoutBotPos[id] : undefined;
    const p = a.kind === "AMR" ? amrPos(id) : bot ? [bot[0], 0, bot[1]] : a.position;
    root.current.position.set(p[0], 0.04, p[2]);
    const k = ease(level.current);
    // A batch's kit sweeps one after another, like a sequencer stepping along a line.
    const stagger = count > 1 ? (order / count) * OBJECT_PERIOD : 0;
    const t = (((clock.elapsedTime - stagger) % OBJECT_PERIOD) + OBJECT_PERIOD) % OBJECT_PERIOD / OBJECT_PERIOD;
    const f = t * 1.12; // runs a little past the top, so the trail clears before the next pass
    placeBand(tex, f, "y");
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 3.3 - order * 0.7);
    if (shell.current) {
      const m = shell.current.material as MeshBasicMaterial;
      m.color.set(C.lunaScan);
      m.opacity = 0.8 * k;
    }
    if (ring.current) ring.current.position.y = Math.min(f, 1) * h;
    if (ringLine.current) {
      ringLine.current.material.color.set(C.lunaScan);
      ringLine.current.material.opacity = k * (f > 1 ? Math.max(0, 1 - (f - 1) / 0.12) : 0.95);
    }
    if (edges.current) {
      edges.current.material.color.set(C.lunaScan);
      edges.current.material.opacity = k * (0.35 + 0.45 * pulse);
    }
    if (floor.current) {
      const m = floor.current.material as MeshBasicMaterial;
      m.color.set(C.lunaScan);
      m.opacity = k * (0.18 + 0.14 * pulse);
    }
  });
  if (!size || !kind) return null;
  const s = Math.SQRT1_2;
  return (
    <group ref={root}>
      {/* Halo on the floor: the glow reads even from straight above (2D view). */}
      <mesh ref={floor} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} renderOrder={2}>
        <planeGeometry args={[w * 2 + 2.2, d * 2 + 2.2]} />
        <meshBasicMaterial map={halo()} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      {/* The sweep: an open four-sided shell around the object, its band rising up the sides. */}
      <group scale={[w * 2, h, d * 2]} position={[0, h / 2, 0]}>
        <mesh ref={shell} rotation={[0, Math.PI / 4, 0]} renderOrder={6}>
          <cylinderGeometry args={[s, s, 1, 4, 1, true]} />
          <meshBasicMaterial map={tex} transparent opacity={0} side={DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <group ref={ring}>
        <Line ref={ringLine} points={rim} color={C.lunaScan} lineWidth={LINE.select} transparent opacity={0} depthTest={false} renderOrder={7} />
      </group>
      <Line ref={edges} points={box} segments color={C.lunaScan} lineWidth={LINE.hover} transparent opacity={0} depthTest={false} renderOrder={6} />
      {label ? (
        <Html position={[0, 0.05, d]} center zIndexRange={[33, 10]} pointerEvents="none" style={{ pointerEvents: "none" }}>
          <ReadingChip name={count > 1 ? `${id} +${count - 1}` : id} object />
        </Html>
      ) : null}
    </group>
  );
}

function boxEdges(w: number, h: number, d: number): [number, number, number][] {
  const c = [
    [-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d],
    [-w, h, -d], [w, h, -d], [w, h, d], [-w, h, d],
  ] as [number, number, number][];
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return e.flatMap(([a, b]) => [c[a], c[b]]);
}

/* ------------------------------------------------------------------ */
/* Places                                                              */
/* ------------------------------------------------------------------ */

const PLACE_PERIOD = 2.8;
const INSET = 0.45;

function PlaceScan({ id, level }: { id: ZoneId; level: Level }) {
  const zone = ZONE_BY_ID[id];
  const [x0, z0, x1, z1] = zone ? [zone.bounds[0] + INSET, zone.bounds[1] + INSET, zone.bounds[2] - INSET, zone.bounds[3] - INSET] : [0, 0, 0, 0];
  const W = x1 - x0;
  const D = z1 - z0;
  // Full wall height: crops cover the floor, so the curtain's glowing top edge is what reads over a glasshouse.
  const H = Math.max(1.6, (zone?.wallHeight ?? 2) * 0.92);
  const y = 0.09;
  const floor = useRef<Mesh>(null);
  const sheet = useRef<Mesh>(null);
  const curtain = useRef<Mesh>(null);
  const front = useRef<Group>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const outline = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const frontLine = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const topLine = useRef<any>(null);
  const [floorTex, curtainTex] = useMemo(() => {
    const a = bandAcross().clone();
    a.needsUpdate = true;
    const b = band().clone();
    b.needsUpdate = true;
    return [a, b];
  }, []);
  useEffect(() => () => (floorTex.dispose(), curtainTex.dispose()), [floorTex, curtainTex]);

  useFrame(({ clock }) => {
    // Amber carries well on the dark floor; the pale floor needs the full wash.
    const k = ease(level.current) * (isDark() ? 1.1 : 1);
    const t = (clock.elapsedTime % PLACE_PERIOD) / PLACE_PERIOD;
    const f = ease(Math.min(1, t * 1.1)) * 1.08;
    placeBand(floorTex, f, "x");
    // Luna's amber for places too: the scan is hers, whatever she is reading.
    const col = C.lunaScan;
    const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.7);
    if (floor.current) {
      const m = floor.current.material as MeshBasicMaterial;
      m.color.set(col);
      m.opacity = 0.42 * k;
    }
    if (sheet.current) {
      const m = sheet.current.material as MeshBasicMaterial;
      m.color.set(col);
      m.opacity = 0.42 * k;
    }
    const xf = x0 + Math.min(f, 1) * W;
    const tail = f > 1 ? Math.max(0, 1 - (f - 1) / 0.08) : 1;
    if (front.current) front.current.position.x = xf;
    if (curtain.current) {
      const m = curtain.current.material as MeshBasicMaterial;
      m.color.set(col);
      m.opacity = 0.9 * k * tail;
    }
    for (const l of [frontLine.current, topLine.current]) {
      if (!l) continue;
      l.material.color.set(col);
      l.material.opacity = Math.min(1, 0.95 * k * tail);
    }
    if (outline.current) {
      outline.current.material.color.set(col);
      outline.current.material.opacity = Math.min(1, k * (0.45 + 0.5 * pulse));
    }
  });
  if (!zone) return null;
  return (
    <group>
      <mesh ref={floor} position={[(x0 + x1) / 2, y - 0.01, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3}>
        <planeGeometry args={[W, D]} />
        <meshBasicMaterial map={floorTex} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
      {/* The same wash at the curtain's top edge: over a full canopy the floor is hidden, this is not. */}
      <mesh ref={sheet} position={[(x0 + x1) / 2, H + y, (z0 + z1) / 2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={4}>
        <planeGeometry args={[W, D]} />
        <meshBasicMaterial map={floorTex} transparent opacity={0} side={DoubleSide} depthWrite={false} toneMapped={false} />
      </mesh>
      <Line
        ref={outline}
        points={[[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0]]}
        color={C.lunaScan}
        lineWidth={LINE.select}
        transparent
        opacity={0}
        renderOrder={5}
      />
      {/* The scanning front: a light curtain the height of the walls, brightest along its top edge, with a line on the floor. */}
      <group ref={front} position={[x0, 0, 0]}>
        <Line ref={frontLine} points={[[0, y + 0.01, z0], [0, y + 0.01, z1]]} color={C.lunaScan} lineWidth={LINE.select} transparent opacity={0} renderOrder={5} />
        <Line ref={topLine} points={[[0, H + y, z0], [0, H + y, z1]]} color={C.lunaScan} lineWidth={LINE.select} transparent opacity={0} renderOrder={5} />
        <mesh ref={curtain} position={[0, H / 2 + y, (z0 + z1) / 2]} rotation={[0, Math.PI / 2, 0]} renderOrder={4}>
          <planeGeometry args={[D, H]} />
          <meshBasicMaterial map={curtainTex} transparent opacity={0} side={DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
      <Html position={[(x0 + x1) / 2, y, z1]} center zIndexRange={[33, 10]} pointerEvents="none" style={{ pointerEvents: "none" }}>
        <ReadingChip name={zone.short} />
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Chip                                                                */
/* ------------------------------------------------------------------ */

/** "Luna is reading V2": a small chip on the thing, so the sweep says whose it is. */
function ReadingChip({ name, object }: { name: string; object?: boolean }) {
  // Over the canvas her cursor is already on it, saying so.
  if (useStage((st) => st.talk)) return null;
  return (
    <div className={object ? "luna-reading luna-reading--object" : "luna-reading"}>
      <span className="luna-reading__dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      <span className="luna-reading__label">Luna is reading</span>
      <span className="luna-reading__name">{name}</span>
    </div>
  );
}
