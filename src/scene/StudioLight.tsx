import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { BackSide, BoxGeometry, type BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry } from "three";
import type { Rig } from "./lighting";

/**
 * What shiny things reflect: a small studio (a dome graded from the horizon to
 * overhead, a broad softbox above and two strip lights) baked once into an
 * environment map per look. It is a lookup in the material shader, so it adds
 * no passes.
 */
export function StudioLight({ studio }: { studio: Rig["studio"] }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const room = new Scene();
    const made: { dispose(): void }[] = [];
    const add = (geo: BufferGeometry, mat: MeshBasicMaterial) => {
      const m = new Mesh(geo, mat);
      made.push(geo, mat);
      room.add(m);
      return m;
    };
    const lamp = (size: [number, number, number], color: string, k: number) =>
      add(new BoxGeometry(...size), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k) }));

    // The dome's gradient is what gives flat metal a sweep of tone instead of one grey.
    const dome = new SphereGeometry(20, 24, 16);
    const top = new Color(studio.top), low = new Color(studio.horizon), c = new Color();
    const pos = dome.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 20;
      c.copy(low).lerp(top, Math.max(0, h) ** 0.7);
      if (h < 0) c.multiplyScalar(1 + h * 0.6);
      c.toArray(col, i * 3);
    }
    dome.setAttribute("color", new Float32BufferAttribute(col, 3));
    add(dome, new MeshBasicMaterial({ vertexColors: true, side: BackSide }));

    // The key side is +x and toward the camera (-z): the big box hangs there, the cool strip behind picks out rims.
    lamp([13, 0.2, 9], "#fffaf2", studio.box).position.set(4, 12, -3);
    lamp([0.4, 6, 11], "#fff0dc", studio.box * 0.6).position.set(14, 5, -3);
    lamp([12, 4, 0.4], "#cfe0ff", studio.box * 0.6).position.set(-4, 6, 14);
    const pmrem = new PMREMGenerator(gl);
    const rt = pmrem.fromScene(room, 0.03);
    pmrem.dispose();
    made.forEach((m) => m.dispose());
    scene.environment = rt.texture;
    scene.environmentIntensity = studio.k;
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [gl, scene, studio]);
  return null;
}
