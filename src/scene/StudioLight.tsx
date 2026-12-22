import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { BackSide, BoxGeometry, Color, Mesh, MeshBasicMaterial, PMREMGenerator, Scene, SphereGeometry } from "three";

/**
 * What shiny things reflect: a small studio (a graded dome, a broad overhead
 * softbox and two strip lights) baked once into an environment map per look.
 * It is a lookup in the material shader, so it adds no passes.
 */
export function StudioLight({ dark }: { dark: boolean }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const room = new Scene();
    const made: { dispose(): void }[] = [];
    const add = (geo: SphereGeometry | BoxGeometry, color: string, k: number, side?: typeof BackSide) => {
      const mat = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(k), ...(side === undefined ? {} : { side }) });
      const m = new Mesh(geo, mat);
      made.push(geo, mat);
      room.add(m);
      return m;
    };
    add(new SphereGeometry(20, 24, 12), dark ? "#39404a" : "#dfe6ee", dark ? 0.35 : 0.9, BackSide);
    add(new BoxGeometry(14, 0.2, 9), "#ffffff", dark ? 7 : 4).position.set(-3, 12, -2);
    add(new BoxGeometry(0.4, 6, 12), "#dfeaff", dark ? 5 : 3).position.set(13, 5, 2);
    add(new BoxGeometry(12, 5, 0.4), "#fff1dc", dark ? 4 : 2.5).position.set(2, 5, -14);
    const pmrem = new PMREMGenerator(gl);
    const rt = pmrem.fromScene(room, 0.03);
    pmrem.dispose();
    made.forEach((m) => m.dispose());
    scene.environment = rt.texture;
    scene.environmentIntensity = dark ? 0.45 : 0.4;
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [gl, scene, dark]);
  return null;
}
