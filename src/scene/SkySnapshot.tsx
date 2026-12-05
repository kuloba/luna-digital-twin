import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { OrthographicCamera, Vector4 } from "three";
import { twin } from "@/sim/store";
import { skyBridge, type TwinTier } from "@/sky/bridge";

/**
 * Photographs the twin straight down for the sites view, so the campus seen
 * under the weather is this twin, drawn by this renderer, not a painting of
 * it. Two tiers: the campus close up (sharp enough to land on) and the
 * surrounding map context.
 *
 * Each tier is drawn in tiles into the twin's own canvas and read back, so it
 * goes through exactly the pipeline the screen does (tone mapping, sRGB,
 * antialiasing, shadows). It runs inside one task, while the sky covers the
 * twin; the twin redraws its own frame before the browser paints.
 */
const TIERS = [
  { n: 3072, extent: 300 },
  { n: 2048, extent: 1300 },
];
/** Centre of the campus (the truck yard sits north of the buildings). */
const CX = 0;
const CZ = -4;

export function SkySnapshot() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    const cam = new OrthographicCamera(-1, 1, 1, -1, 1, 1200);
    cam.up.set(0, 0, 1);
    cam.position.set(CX, 500, CZ);
    cam.lookAt(CX, 0, CZ);
    const vp = new Vector4();

    const shoot = async () => {
      // The context map and the plants mount a beat after the scene; wait for them.
      for (let i = 0; i < 40 && !scene.getObjectByName("site-context"); i++) await new Promise((r) => setTimeout(r, 150));
      const ctx = gl.getContext() as WebGL2RenderingContext;
      const pr = gl.getPixelRatio();
      const dw = ctx.drawingBufferWidth;
      const dh = ctx.drawingBufferHeight;
      // Largest power-of-two tile that fits the drawing buffer.
      let tile = 4096;
      while (tile > Math.min(dw, dh)) tile /= 2;
      if (tile < 256) return undefined;
      gl.getViewport(vp);
      const wasAuto = gl.autoClear;
      gl.setRenderTarget(null);
      const tiers: TwinTier[] = [];
      try {
        for (const t of TIERS) {
          const n = t.n;
          const per = Math.ceil(n / tile);
          const tn = n / per;
          const px = new Uint8Array(n * n * 4);
          const buf = new Uint8Array(tn * tn * 4);
          const step = t.extent / per;
          for (let iy = 0; iy < per; iy++) {
            for (let ix = 0; ix < per; ix++) {
              // Camera x runs west (screen right), camera y runs south (screen up), as in the twin's plan view.
              cam.left = -t.extent / 2 + ix * step;
              cam.right = cam.left + step;
              cam.bottom = -t.extent / 2 + iy * step;
              cam.top = cam.bottom + step;
              cam.updateProjectionMatrix();
              gl.setViewport(0, 0, tn / pr, tn / pr);
              gl.autoClear = true;
              gl.render(scene, cam);
              ctx.readPixels(0, 0, tn, tn, ctx.RGBA, ctx.UNSIGNED_BYTE, buf);
              for (let row = 0; row < tn; row++) {
                const dst = ((iy * tn + row) * n + ix * tn) * 4;
                px.set(buf.subarray(row * tn * 4, (row + 1) * tn * 4), dst);
              }
            }
          }
          tiers.push({ px, n, cx: CX, cz: CZ, extent: t.extent });
        }
      } finally {
        gl.autoClear = wasAuto;
        gl.setViewport(vp.x, vp.y, vp.z, vp.w);
        invalidate();
      }
      return { tiers, theme: `${twin().theme}/${twin().skin}`, at: performance.now() };
    };

    skyBridge.snapshot = shoot;
    return () => {
      if (skyBridge.snapshot === shoot) skyBridge.snapshot = undefined;
    };
  }, [gl, scene, invalidate]);

  return null;
}
