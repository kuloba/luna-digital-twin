import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BufferAttribute, BufferGeometry, type Group, Vector3 } from "three";
import { C, isDark } from "@/lib/theme";
import { useStage } from "@/hud/luna-stage";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin, type LunaTarget } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { scoutBotPos } from "@/sim/scout-bots";
import { amrPos } from "./Overlays";
import { calm, easeInOut as ease, FRAME_FOOT, frameMaterial, frameUniforms, overlayMaterial, syncView } from "./strokes";

/**
 * Luna reading the twin. While she composes an answer about something, that
 * thing plays a scan in Luna's own amber (her avatar and pins):
 *  - an object: a sheet of light climbs its sides, a crisp front with a fine
 *    measuring grid showing in its wake, inside corner brackets and over a soft
 *    halo on the floor. Several objects (a batch's towers) sweep in sequence.
 *  - a place: the same sheet crosses the room as a wall-high curtain, the grid
 *    showing on the floor behind it and at the curtain's top edge, which clears
 *    the crop canopy.
 * It fades in, loops until the last word of the answer lands, then fades out.
 * Cost: two unlit draws per object, one per place, and nothing when Luna is idle.
 * With reduced motion the sweep holds still part way and the grid stays lit.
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
/* The sheet of light                                                  */
/* ------------------------------------------------------------------ */

/** Shared drawing: the crisp front, the light trailing behind it, and the grid that light picks out. */
const SWEEP = `
varying vec4 vScan;   // metres along the sweep, metres across, face kind, metres of sweep
varying vec3 vCell;   // grid position in metres
uniform float uFront;
uniform float uGrid;
float gridLine(float v, float dpr) {
  float w = perPx(v) * dpr;
  // Too fine to draw: let the grid melt away instead of shimmering.
  return (1.0 - smoothstep(0.15, 1.05, abs(fract(v + 0.5) - 0.5) / w)) * (1.0 - smoothstep(0.12, 0.3, w));
}
float sweep(float along, float len, float dpr) {
  float d = uFront * len - along;
  float px = abs(d) / (perPx(along) * dpr);
  float tail = d > 0.0 ? exp(-d / (len * 0.24)) : 0.0;
  float front = 1.0 - smoothstep(0.5, 1.6, px);
  return front + tail * 0.34 + exp(-px * 0.28) * 0.22 * step(0.0, d);
}
`;

const BAND_FADE = 0.12;
/** Runs a little past the end, so the trail clears before the next pass. */
const OVER = 1 + BAND_FADE;

/* ------------------------------------------------------------------ */
/* Objects                                                             */
/* ------------------------------------------------------------------ */

/** Four sides and a lid of a unit box: position is (±1, 0..1, ±1), `aFace` says which. */
const SHELL = (() => {
  const pos: number[] = [];
  const face: number[] = [];
  const index: number[] = [];
  const quad = (p: number[][], f: [number, number, number]) => {
    const at = pos.length / 3;
    for (const q of p) {
      pos.push(...q);
      face.push(...f);
    }
    index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
  };
  for (const s of [-1, 1]) {
    quad([[-1, 0, s], [1, 0, s], [-1, 1, s], [1, 1, s]], [0, 0, s]);
    quad([[s, 0, -1], [s, 0, 1], [s, 1, -1], [s, 1, 1]], [s, 0, 0]);
  }
  quad([[-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, 1, 1]], [0, 1, 0]);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aFace", new BufferAttribute(new Float32Array(face), 3));
  g.setIndex(index);
  return g;
})();

const OBJECT_PERIOD = 2.2;

function ObjectScan({ id, order, count, level, label }: { id: string; order: number; count: number; level: Level; label: boolean }) {
  const kind = useTwin((s) => s.sim.assets[id]?.kind);
  const rawSize = useTwin((s) => s.sim.assets[id]?.size);
  const size: [number, number, number] | undefined = kind === "CAMERA" && scoutBotPos[id] ? [0.84, 3.4, 1.5] : rawSize;
  const root = useRef<Group>(null);

  const big = kind === "ROOM" || kind === "COMPARTMENT" || kind === "COLD_ROOM";
  const pad = big ? 0.35 : kind === "ROW" ? 0.3 : 0.5;
  const w = (size?.[0] ?? 0) / 2 + pad;
  const d = (size?.[2] ?? 0) / 2 + pad;
  const h = Math.max(1.2, (size?.[1] ?? 0) + (big ? 0.15 : 0.45));

  const { frameU, frame, shellU, shell } = useMemo(() => {
    const frameU = frameUniforms(2.2, 0.4, 0.5);
    const shellU = { uFront: { value: 0 }, uGrid: { value: 0.4 }, uSize: { value: new Vector3(1, 1, 1) } };
    return { frameU, frame: frameMaterial(frameU, { color: C.lunaScan, opacity: 0, depthTest: false }), shellU, shell: shellMaterial(shellU) };
  }, []);
  useEffect(() => () => (frame.dispose(), shell.dispose()), [frame, shell]);
  useLayoutEffect(() => {
    frameU.uSize.value.set(w, h, d);
    shellU.uSize.value.set(w, h, d);
    // A grid that suits the thing: about five cells up its side, on a round pitch.
    shellU.uGrid.value = h > 5 ? 1.25 : h > 2.4 ? 0.75 : 0.375;
  }, [frameU, shellU, w, h, d]);

  useFrame(({ clock, camera }) => {
    syncView(camera);
    const a = twin().sim.assets[id];
    if (!root.current || !a) return;
    const bot = a.kind === "CAMERA" ? scoutBotPos[id] : undefined;
    if (a.kind === "AMR") {
      const p = amrPos(id);
      root.current.position.set(p[0], 0.12, p[2]);
    } else root.current.position.set(bot ? bot[0] : a.position[0], 0.12, bot ? bot[1] : a.position[2]);
    const k = ease(level.current);
    // A batch's kit sweeps one after another, like a sequencer stepping along a line.
    const at = clock.elapsedTime / OBJECT_PERIOD - (count > 1 ? order / count : 0);
    const f = calm() ? 0.62 : ease(at - Math.floor(at)) * OVER;
    const pulse = calm() ? 0.6 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.6 - order * 0.7);
    shellU.uFront.value = f;
    shell.opacity = k * (f > 1 ? Math.max(0, 1 - (f - 1) / BAND_FADE) : 1);
    frameU.uIn.value = k;
    frame.opacity = k * (0.62 + 0.3 * pulse);
  });
  if (!size || !kind) return null;
  return (
    <group ref={root}>
      <mesh geometry={SHELL} material={shell} renderOrder={6} frustumCulled={false} raycast={() => null} />
      <mesh geometry={FRAME_FOOT} material={frame} renderOrder={7} frustumCulled={false} raycast={() => null} />
      {label ? (
        <Html position={[0, 0.05, d]} center zIndexRange={[33, 10]} pointerEvents="none" style={{ pointerEvents: "none" }}>
          <ReadingChip name={count > 1 ? `${id} +${count - 1}` : id} object />
        </Html>
      ) : null}
    </group>
  );
}

function shellMaterial(uniforms: { uFront: { value: number }; uGrid: { value: number }; uSize: { value: Vector3 } }) {
  return overlayMaterial(
    { color: C.lunaScan, opacity: 0, side: 2 },
    {
      key: "scan-shell",
      uniforms,
      vert: "attribute vec3 aFace;\nuniform vec3 uSize;\nvarying vec4 vScan;\nvarying vec3 vCell;\n",
      begin: `
transformed = position * uSize;
{
  vec3 toCam = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  vScan = vec4(transformed.y, dot(aFace, toCam) > 0.0 ? 1.0 : 0.3, aFace.y, uSize.y);
  vCell = vec3(aFace.x != 0.0 ? transformed.z : transformed.x, aFace.y != 0.0 ? transformed.z : transformed.y, 0.0);
}`,
      fragHead: SWEEP,
      frag: `
{
  float dpr = max(1.0, uPx / max(1e-6, max(length(dFdx(vCell.xy)), length(dFdy(vCell.xy)))));
  dpr = min(dpr, 2.0);
  float grid = max(gridLine(vCell.x / uGrid, dpr), gridLine(vCell.y / uGrid, dpr));
  float a;
  if (vScan.z > 0.5) {
    // The lid lights as the front arrives, so the scan also reads from straight above.
    float near = exp(-abs(uFront - 1.0) * 7.0);
    a = near * (0.16 + grid * 0.5) + grid * 0.1;
  } else {
    float t = uFront * vScan.w - vScan.x;
    float wake = t > 0.0 ? exp(-t / (vScan.w * 0.4)) : 0.0;
    a = min(1.0, sweep(vScan.x, vScan.w, dpr)) + grid * (0.05 + 0.4 * wake);
  }
  diffuseColor.a *= min(1.0, a) * vScan.y;
}`,
    },
  );
}

/* ------------------------------------------------------------------ */
/* Places                                                              */
/* ------------------------------------------------------------------ */

const PLACE_PERIOD = 3.2;
const INSET = 0.45;

/** Floor, curtain and the same wash at the curtain's top edge: unit quads, `aPart` 0, 1, 2. */
const ROOM = (() => {
  const g = new BufferGeometry();
  // prettier-ignore
  const pos = [0,0,0, 1,0,0, 0,0,1, 1,0,1,  0,0,0, 0,1,0, 0,0,1, 0,1,1,  0,1,0, 1,1,0, 0,1,1, 1,1,1];
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("aPart", new BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]), 1));
  g.setIndex([0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 8, 9, 11, 8, 11, 10]);
  return g;
})();

function PlaceScan({ id, level }: { id: ZoneId; level: Level }) {
  const zone = ZONE_BY_ID[id];
  const [x0, z0, x1, z1] = zone ? [zone.bounds[0] + INSET, zone.bounds[1] + INSET, zone.bounds[2] - INSET, zone.bounds[3] - INSET] : [0, 0, 0, 0];
  // Full wall height: crops cover the floor, so the curtain's lit top edge is what reads over a glasshouse.
  const H = Math.max(1.6, (zone?.wallHeight ?? 2) * 0.92);
  const y = 0.12;
  const { u, mat } = useMemo(() => {
    const u = { uFront: { value: 0 }, uGrid: { value: 1 }, uTail: { value: 1 }, uPulse: { value: 0 }, uSize: { value: new Vector3() } };
    return { u, mat: roomMaterial(u) };
  }, []);
  useEffect(() => () => mat.dispose(), [mat]);
  useLayoutEffect(() => {
    u.uSize.value.set(x1 - x0, H, z1 - z0);
  }, [u, x0, x1, z0, z1, H]);

  useFrame(({ clock, camera }) => {
    syncView(camera);
    const t = clock.elapsedTime / PLACE_PERIOD;
    const f = calm() ? 0.62 : ease(t - Math.floor(t)) * OVER;
    u.uFront.value = f;
    u.uTail.value = f > 1 ? Math.max(0, 1 - (f - 1) / BAND_FADE) : 1;
    u.uPulse.value = calm() ? 0.6 : 0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.2);
    mat.opacity = ease(level.current);
  });
  if (!zone) return null;
  return (
    <group>
      <mesh geometry={ROOM} material={mat} position={[x0, y, z0]} renderOrder={4} frustumCulled={false} raycast={() => null} />
      <Html position={[(x0 + x1) / 2, y, z1]} center zIndexRange={[33, 10]} pointerEvents="none" style={{ pointerEvents: "none" }}>
        <ReadingChip name={zone.short} />
      </Html>
    </group>
  );
}

function roomMaterial(uniforms: { uFront: { value: number }; uGrid: { value: number }; uTail: { value: number }; uPulse: { value: number }; uSize: { value: Vector3 } }) {
  // Amber carries well on the dark floor; the pale floor needs a fuller wash.
  const wash = isDark() ? "0.75" : "1.0";
  return overlayMaterial(
    { color: C.lunaScan, opacity: 0, side: 2 },
    {
      key: `scan-room-${wash}`,
      uniforms,
      vert: "attribute float aPart;\nuniform vec3 uSize;\nuniform float uFront;\nvarying vec4 vScan;\nvarying vec3 vCell;\n",
      begin: `
transformed = position * uSize;
if (aPart > 0.5 && aPart < 1.5) transformed.x = min(uFront, 1.0) * uSize.x;
vScan = vec4(transformed.x, 0.0, aPart, uSize.x);
vCell = transformed;`,
      fragHead: `${SWEEP}uniform float uTail;
uniform float uPulse;
uniform vec3 uSize;
`,
      frag: `
{
  float a;
  float dpr = clamp(uPx / max(1e-6, length(dFdx(vCell))), 1.0, 2.0);
  if (vScan.z > 0.5 && vScan.z < 1.5) {
    // The curtain: thin at its foot, lit along its top.
    float v = vCell.y / uSize.y;
    float top = (uSize.y - vCell.y) / (perPx(vCell.y) * dpr);
    float grid = max(gridLine(vCell.y / uGrid, dpr), gridLine(vCell.z / uGrid, dpr));
    a = (0.1 + 0.34 * v * v + grid * 0.14 + (1.0 - smoothstep(0.8, 2.0, top)) * 0.9) * uTail;
  } else {
    float grid = max(gridLine(vCell.x / uGrid, dpr), gridLine(vCell.z / uGrid, dpr));
    float d = uFront * vScan.w - vScan.x;
    float wake = d > 0.0 ? exp(-d / (vScan.w * 0.3)) : 0.0;
    a = min(1.0, sweep(vScan.x, vScan.w, dpr)) * uTail * ${wash} + grid * (0.05 + 0.34 * wake * uTail);
    if (vScan.z > 1.5) a *= 0.55;
    else {
      vec2 e = min(vCell.xz, uSize.xz - vCell.xz);
      float px = min(e.x / (perPx(vCell.x) * dpr), e.y / (perPx(vCell.z) * dpr));
      a = max(a, (1.0 - smoothstep(1.2, 2.2, px)) * (0.5 + 0.4 * uPulse));
      a += exp(-min(e.x, e.y) / 0.7) * 0.14;
    }
  }
  diffuseColor.a *= min(1.0, a);
}`,
    },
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
