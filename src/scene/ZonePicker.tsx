import { Html, Line } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plane, Vector2, Vector3 } from "three";
import { C } from "@/lib/theme";
import { ZONE_BY_ID, zoneAt } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";

/** The zone under the cursor on the ground, read by the canvas click handler. */
export const pickedZone: { current?: ZoneId } = {};

const GROUND = new Plane(new Vector3(0, 1, 0), 0);

/**
 * Zones are places you can step into: hovering a zone's floor outlines it and
 * says where a click goes, and clicking the floor flies there (the panel then
 * becomes that zone's brief). Assets keep their own hover and click.
 */
export function ZonePicker() {
  const gl = useThree((s) => s.gl);
  const focus = useTwin((s) => s.focus);
  const hoveredId = useTwin((s) => s.hoveredId);
  const dragging = useTwin((s) => !!s.dragPin);
  const [zone, setZone] = useState<ZoneId>();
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
    if (inside.current) {
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(GROUND, hit)) z = zoneAt(hit.x, hit.z);
    }
    pickedZone.current = z;
    setZone((prev) => (prev === z ? prev : z));
  });

  // From the whole site every click inside a zone steps into it, so the zone outline wins over kit;
  // inside a zone, kit keeps its own hover and only bare floor of another zone offers the jump.
  const show = zone && zone !== focus && (focus === "SITE" || !hoveredId) && !dragging ? zone : undefined;
  useEffect(() => {
    if (!show) return;
    document.body.style.cursor = "pointer";
    return () => {
      // An asset taking the hover sets its own pointer; leave that alone.
      if (!twin().hoveredId || twin().focus === "SITE") document.body.style.cursor = "";
    };
  }, [show]);

  if (!show) return null;
  const z = ZONE_BY_ID[show];
  const [x0, z0, x1, z1] = z.bounds;
  const y = 0.12;
  // The hover outline is how you find your way to another zone, so it stays at full colour outside the focus.
  return (
    <group userData={{ noFocus: true }}>
      <mesh
        position={[(x0 + x1) / 2, y - 0.02, (z0 + z1) / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={3}
      >
        <planeGeometry args={[x1 - x0, z1 - z0]} />
        <meshBasicMaterial
          color={C.select}
          transparent
          opacity={0.07}
          depthWrite={false}
        />
      </mesh>
      <Line
        points={[
          [x0, y, z0],
          [x1, y, z0],
          [x1, y, z1],
          [x0, y, z1],
          [x0, y, z0],
        ]}
        color={C.select}
        lineWidth={1.6}
        transparent
        opacity={0.85}
        depthTest={false}
        renderOrder={4}
      />
      <Html
        position={[(x0 + x1) / 2, y, z1]}
        center
        zIndexRange={[32, 10]}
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
