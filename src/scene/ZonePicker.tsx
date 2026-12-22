import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plane, Vector2, Vector3 } from "three";
import { C, isDark, LINE } from "@/lib/theme";
import { CAMPUS_OUTLINE, campusAt, ZONE_BY_ID, zoneAt } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { calm, easeOut, FLOOR_QUAD, plateMaterial, ribbonGeometry, ribbonMaterial, ribbonUniforms, syncView } from "./strokes";

/** The zone under the cursor on the ground, read by the canvas click handler. */
export const pickedZone: { current?: ZoneId; campus?: boolean } = {};

const GROUND = new Plane(new Vector3(0, 1, 0), 0);

/**
 * Zones are places you can step into. Places outline in grey, objects in blue:
 * hovering a zone's floor draws a faint grey footprint and says where a click
 * goes; clicking flies there, and the zone you're in keeps a medium grey
 * footprint (the panel's Places tab carries the same grey). Footprints are
 * depth-tested, so walls and crops hide the edges the camera can't see.
 * Assets keep their own hover and click.
 */
export function ZonePicker() {
  const gl = useThree((s) => s.gl);
  const focus = useTwin((s) => s.focus);
  const hoveredId = useTwin((s) => s.hoveredId);
  const dragging = useTwin((s) => !!s.dragPin);
  const [zone, setZone] = useState<ZoneId>();
  const [onCampus, setOnCampus] = useState(false);
  const campusAtPointer = useRef<[number, number]>([0, 0]);
  const dirty = useRef(false);
  const inside = useRef(false);
  const ndc = useMemo(() => new Vector2(), []);
  const hit = useMemo(() => new Vector3(), []);

  useEffect(() => {
    const el = gl.domElement;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      ndc.set(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      );
      inside.current = true;
      dirty.current = true;
    };
    const leave = () => {
      inside.current = false;
      dirty.current = true;
    };
    // A double-click steps into the zone even over crops or kit, where a single click selects them.
    const dbl = () => {
      const z = pickedZone.current;
      if (z && z !== twin().focus) twin().flyToZone(z);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("dblclick", dbl);
    return () => {
      el.removeEventListener("dblclick", dbl);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
    };
  }, [gl, ndc]);

  useFrame(({ camera, raycaster }) => {
    if (!dirty.current) return;
    dirty.current = false;
    let z: ZoneId | undefined;
    let c = false;
    if (inside.current) {
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(GROUND, hit)) {
        z = zoneAt(hit.x, hit.z);
        c = campusAt(hit.x, hit.z);
        if (c && !z) campusAtPointer.current = [hit.x, hit.z];
      }
    }
    pickedZone.current = z;
    pickedZone.campus = c;
    setZone((prev) => (prev === z ? prev : z));
    setOnCampus(c);
  });

  // From the whole site every click inside a zone steps into it, so the zone outline wins over kit;
  // inside a zone, kit keeps its own hover and only bare floor of another zone offers the jump.
  const show = zone && zone !== focus && (focus === "SITE" || !hoveredId) && !dragging ? zone : undefined;
  // The campus is a place too: off any zone but on its slab (aisles, corridor, yard), it outlines like a zone.
  // From inside a zone a click there goes back to the whole site.
  const campus = !show && onCampus && !zone && !hoveredId && !dragging;
  useEffect(() => {
    if (!show && !(campus && focus !== "SITE")) return;
    document.body.style.cursor = "pointer";
    return () => {
      // An asset taking the hover sets its own pointer; leave that alone.
      if (!twin().hoveredId || twin().focus === "SITE") document.body.style.cursor = "";
    };
  }, [show, campus, focus]);

  const here = focus !== "SITE" ? <ZoneFootprint id={focus} /> : null;
  if (campus) return <>{here}<CampusOutline cta={focus !== "SITE"} at={campusAtPointer.current} /></>;
  if (!show) return here;
  const z = ZONE_BY_ID[show];
  // Inset from the walls so the footprint reads as the floor, not as another wall edge.
  const [x0, , x1, z1] = inset(z.bounds);
  // The hover outline is how you find your way to another zone, so it stays at full colour outside the focus.
  return (
    <group userData={{ noFocus: true }}>
      {here}
      <Plate key={show} id={show} color={C.placeHover} fill={isDark() ? 0.34 : 0.22} y={0.11} opacity={0.95} />
      <Html
        position={[(x0 + x1) / 2, 0.08, z1]}
        center
        zIndexRange={[32, 10]}
        pointerEvents="none"
        style={{ pointerEvents: "none" }}
      >
        <div className="zone-hint">
          <span className="zone-hint__name">{z.short}</span>
          <span className="zone-hint__cta">Click to open</span>
        </div>
      </Html>
    </group>
  );
}

const INSET = 0.45;
const inset = ([x0, z0, x1, z1]: [number, number, number, number]) => [x0 + INSET, z0 + INSET, x1 - INSET, z1 - INSET] as const;

/** A zone's floor outline (and soft fill, on hover). It eases in, and hides behind walls and crops. */
function Plate({ id, color, fill, y, opacity }: { id: ZoneId; color: string; fill: number; y: number; opacity: number }) {
  const [x0, z0, x1, z1] = inset(ZONE_BY_ID[id].bounds);
  const mat = useMemo(() => plateMaterial({ uHalf: { value: new Vector3((x1 - x0) / 2, 0, (z1 - z0) / 2) }, uFill: { value: fill }, uEdge: { value: LINE.place } }, { color, opacity: 0 }), [x0, x1, z0, z1, fill, color]);
  useEffect(() => () => mat.dispose(), [mat]);
  const age = useRef(0);
  useFrame(({ camera }, dt) => {
    syncView(camera);
    age.current += dt;
    mat.opacity = opacity * (calm() ? 1 : easeOut(Math.min(1, age.current / 0.18)));
  });
  return <mesh geometry={FLOOR_QUAD} material={mat} position={[(x0 + x1) / 2, y, (z0 + z1) / 2]} renderOrder={3} frustumCulled={false} raycast={() => null} />;
}

/** The zone you're in: a medium grey footprint, quieter than an object's blue box. */
function ZoneFootprint({ id }: { id: ZoneId }) {
  return (
    <group userData={{ noFocus: true }}>
      <Plate key={id} id={id} color={C.placeSelect} fill={0} y={0.1} opacity={1} />
    </group>
  );
}

function CampusOutline({ cta, at }: { cta: boolean; at: [number, number] }) {
  const { geo, mat } = useMemo(() => {
    // Starts and ends mid-side with an overlap, so the ribbon's faded ends never show as a gap.
    const [a, b] = CAMPUS_OUTLINE;
    const mx = (a[0] + b[0]) / 2;
    const loop: [number, number][] = [[mx - 1, a[1]], ...CAMPUS_OUTLINE.slice(1), a, [mx + 1, a[1]]];
    return { geo: ribbonGeometry([[{ pts: loop, style: { color: C.placeHover, px: LINE.place, alpha: 0.95 } }]], 0.12, 0.5), mat: ribbonMaterial(ribbonUniforms()) };
  }, []);
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat]);
  useFrame(({ camera }) => syncView(camera));
  return (
    <group userData={{ noFocus: true }}>
      <mesh geometry={geo} material={mat} renderOrder={4} frustumCulled={false} raycast={() => null} />
      <Html position={[at[0], 0.12, at[1]]} center zIndexRange={[32, 10]} pointerEvents="none" style={{ pointerEvents: "none" }}>
        {/* Sits just above the pointer, so it never hides what is under it. */}
        <div className="zone-hint" style={{ position: "relative", top: -26 }}>
          <span className="zone-hint__name">Campus</span>
          {cta ? <span className="zone-hint__cta">Click for whole site</span> : null}
        </div>
      </Html>
    </group>
  );
}
