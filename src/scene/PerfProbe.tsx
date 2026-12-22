import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type { OrthographicCamera } from "three";
import { quality } from "./quality";

/**
 * Frame-time probe for tuning scene detail. Always records (it is a few
 * numbers per frame); `?perf` also shows a small readout. Scripted benches
 * read `window.lunaPerf.sample(ms)` for the median and p95 frame time and the
 * mean triangles and calls per frame.
 */
const times: number[] = [];
let last = 0;
/** The last frame, every pass of it (scene, shadows when they were redrawn, effects). Post.tsx resets the counters as a frame starts. */
const stats = { triangles: 0, calls: 0, zoom: 0, quality: 3 };
/** Running totals since the last sample: shadows are not redrawn every frame, so one frame says little. */
const sum = { triangles: 0, calls: 0, n: 0 };

declare global {
  interface Window {
    lunaPerf?: {
      sample(ms?: number): Promise<{ fps: number; median: number; p95: number; triangles: number; calls: number; zoom: number; quality: number }>;
      stats: typeof stats;
      /** Redraws the shadows on the next frame (Shadows.tsx). */
      redraw?: () => void;
    };
  }
}

function summary(list: number[]) {
  const s = [...list].sort((a, b) => a - b);
  const median = s[Math.floor(s.length / 2)] ?? 0;
  const p95 = s[Math.floor(s.length * 0.95)] ?? 0;
  const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
  return { fps: +(1000 / mean).toFixed(1), median: +median.toFixed(2), p95: +p95.toFixed(2) };
}

window.lunaPerf = {
  stats,
  sample(ms = 3000) {
    times.length = 0;
    sum.triangles = sum.calls = sum.n = 0;
    const mean = () => ({ triangles: Math.round(sum.triangles / Math.max(1, sum.n)), calls: Math.round(sum.calls / Math.max(1, sum.n)) });
    return new Promise((res) => setTimeout(() => res({ ...summary(times), ...stats, ...mean() }), ms));
  },
};

/** Views the bench steps through: the same framings as the cloud screenshots. */
export const BENCH_VIEWS: [string, [number, number, number], [number, number, number]][] = [
  ["glasshouse", [-30, 2, 18], [58, 5, 28]],
  ["rows", [-49, 1.6, 15], [17, 3.6, 13]],
  ["close", [-49.4, 1.6, 12], [6, 3.6, 4.5]],
  ["cucumber", [-11.6, 1.6, 12], [6, 3.6, 4.5]],
  ["closest", [-49.4, 1, 11], [2.6, 1.6, 2]],
];

/** `?bench`: fly through BENCH_VIEWS, sample each, and leave the table on screen. */
async function bench(el: HTMLElement) {
  const frame = (window as unknown as { lunaFrame: (t: number[], e: number[]) => void }).lunaFrame;
  const twin = (window as unknown as { twin: () => { flyToZone(z: string): void } }).twin;
  twin().flyToZone("GH");
  await new Promise((r) => setTimeout(r, 4000));
  const rows: string[] = [];
  for (const [name, t, e] of BENCH_VIEWS) {
    frame(t, e);
    el.textContent = `bench: ${name}…\n${rows.join("\n")}`;
    await new Promise((r) => setTimeout(r, 3000));
    const s = await window.lunaPerf!.sample(5000);
    rows.push(`${name.padEnd(11)} ${String(s.fps).padStart(5)} fps  median ${s.median.toFixed(1).padStart(5)} ms  p95 ${s.p95.toFixed(1).padStart(5)} ms  ${(s.triangles / 1000).toFixed(0)}k tris  ${s.calls} calls`);
  }
  return `BENCH ${location.search}  ${innerWidth}x${innerHeight}@${devicePixelRatio}\n${rows.join("\n")}`;
}

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("bench")) return;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:99999;font:500 14px/1.5 ui-monospace,monospace;background:rgba(0,0,0,.82);color:#fff;padding:14px 18px;border-radius:8px;pointer-events:none;white-space:pre";
    document.body.appendChild(el);
    const go = setTimeout(() => void bench(el).then((t) => {
      el.textContent = t;
      document.title = "BENCH DONE";
      console.log(t);
    }), 9000);
    return () => {
      clearTimeout(go);
      el.remove();
    };
  }, []);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("perf")) return;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:99999;font:500 12px/1.3 ui-monospace,monospace;background:rgba(0,0,0,.72);color:#fff;padding:6px 10px;border-radius:6px;pointer-events:none;white-space:pre";
    document.body.appendChild(el);
    const id = setInterval(() => {
      const s = summary(times.slice(-120));
      el.textContent = `${s.fps} fps · ${s.median} ms median · ${s.p95} ms p95 · ${(stats.triangles / 1000).toFixed(0)}k tris · ${stats.calls} calls · zoom ${stats.zoom.toFixed(1)} · q${stats.quality}`;
    }, 500);
    return () => {
      clearInterval(id);
      el.remove();
    };
  }, []);
  useFrame(({ camera, scene }) => {
    (window as unknown as { lunaScene: unknown }).lunaScene = scene;
    const now = performance.now();
    if (last) times.push(now - last);
    if (times.length > 2000) times.splice(0, 1000);
    last = now;
    stats.triangles = gl.info.render.triangles;
    stats.calls = gl.info.render.calls;
    sum.triangles += stats.triangles;
    sum.calls += stats.calls;
    sum.n++;
    stats.quality = quality.level;
    stats.zoom = (camera as OrthographicCamera).zoom;
  });
  return null;
}
