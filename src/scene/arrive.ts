import { MathUtils } from "three";
import type { BufferGeometry, Camera, InstancedMesh, Material, Mesh, Object3D, Scene, WebGLProgram, WebGLRenderer, WebGLRenderTarget } from "three";

/**
 * Brings the twin in piece by piece on its first picture.
 *
 * The first time a computer meets a shader its graphics driver has to build
 * it, which on some takes a third of a second each and holds up the whole
 * page. Drawn all at once that is one long freeze. So each shader is tried out
 * on its own first, on a tiny picture, and the parts that use it appear once
 * the driver is through with it. The biggest parts go first. Where the driver
 * has seen them before, the lot is in within a few frames.
 */
interface Piece {
  program: WebGLProgram & { isReady(): boolean };
  /** The lightest thing that uses it, to try it out on. */
  probe: Object3D;
  probeSize: number;
  weight: number;
}

interface Part {
  o: Object3D;
  mask: number;
  waits: Set<WebGLProgram>;
}

/** Set once every part of the scene has mounted (Probe in Scene.tsx). Before that there is nothing to prepare. */
export const mounted = { now: false };

/** While parts are still coming in, the wait between pictures (ms): longer where drawing one takes long, but never so long that nothing seems to happen. */
const SHOW_EVERY = 250;
const SHOW_LATEST = 5000;

/** How many shaders are tried out at a time, at least. */
const BATCH = 4;
/** A batch that took this much longer (ms) than the graphics chip needs to answer at all was real work for the driver. Any less, and the next is twice as big. */
const WORK = 60;
/** From here on (ms) being done comes first: batches grow whatever they take, and no more pictures are drawn on the way. */
const HURRY = 5000;

const size = (o: Object3D) => {
  const g = (o as Mesh).geometry as BufferGeometry;
  return (g.index?.count ?? g.attributes.position?.count ?? 0) * ((o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh).count : 1);
};

export class Arrival {
  private pieces: Piece[] = [];
  private parts: Part[] = [];
  private fence: WebGLSync | null = null;
  private sent: Piece[] = [];
  private since = 0;
  private batch = BATCH;
  private began = 0;
  /** How long the chip takes to answer with nothing to do for us: long where other windows keep it busy. */
  private answer = -1;
  /** Shaders met so far, and those of them the driver is through with. */
  private known = new Set<WebGLProgram>();
  private built = new Set<WebGLProgram>();
  /** Parts put back in sight since the last picture. */
  private news = false;
  private drew = false;
  private drewAt = 0;
  private drawnAt = 0;
  private drawCost = 0;
  private scrap: WebGLRenderTarget | null = null;
  /** Whether everything is in. */
  done = false;

  /** Starts building every shader in the scene, and puts everything out of sight until its own is ready. */
  begin(gl: WebGLRenderer, scene: Scene, camera: Camera) {
    // Asking for compile errors makes the page wait for each shader, so only while developing.
    gl.debug.checkShaderErrors = import.meta.env.DEV;
    this.gather(gl, scene, camera);
    this.began = performance.now();
  }

  /** Finds the shaders not met so far, and hides what waits for them. Parts keep joining (the map around the campus loads by itself), so this runs before every picture. */
  private gather(gl: WebGLRenderer, scene: Scene, camera: Camera) {
    gl.compile(scene, camera);
    const found = new Map<WebGLProgram, Piece>();
    const hidden = new Map(this.parts.map((p) => [p.o, p]));
    scene.traverse((o) => {
      const material = (o as Mesh).material as Material | Material[] | undefined;
      if (!material || !(o as Mesh).geometry) return;
      const waits = new Set<WebGLProgram>();
      const n = size(o);
      for (const m of Array.isArray(material) ? material : [material]) {
        const held = gl.properties.get(m) as { programs?: Map<string, Piece["program"]> };
        for (const program of held.programs?.values() ?? []) {
          if (this.built.has(program)) continue;
          waits.add(program);
          if (this.known.has(program)) continue;
          const p = found.get(program);
          if (!p) found.set(program, { program, probe: o, probeSize: n || Infinity, weight: n });
          else {
            p.weight += n;
            if (n && n < p.probeSize) (p.probe = o), (p.probeSize = n);
          }
        }
      }
      if (!waits.size) return;
      const part = hidden.get(o);
      if (part) waits.forEach((p) => part.waits.add(p));
      else {
        this.parts.push({ o, mask: o.layers.mask, waits });
        o.layers.mask = 0;
      }
    });
    if (!found.size) return;
    this.pieces = [...this.pieces, ...found.values()].sort((a, b) => b.weight - a.weight);
    found.forEach((_, p) => this.known.add(p));
  }

  /**
   * Once a frame, before the picture is drawn. Returns whether to draw it: while the driver is busy the last picture
   * stays up, since piling more frames on it would hold up the page.
   */
  step(gl: WebGLRenderer, scene: Scene, camera: Camera, picture: WebGLRenderTarget): boolean {
    const ctx = gl.getContext() as WebGL2RenderingContext;
    const now = performance.now();
    const hurry = now - this.began > HURRY;
    if (this.answer < 0 && !this.fence) return this.wait(ctx, now);
    // The picture drawn last time has to get through first, or its time would count as the next shader's.
    if (this.drew && !this.fence) return this.wait(ctx, now);
    if (this.fence) {
      const s = ctx.clientWaitSync(this.fence, 0, 0);
      if (s === ctx.TIMEOUT_EXPIRED && now - this.since < 5000) return false;
      ctx.deleteSync(this.fence);
      this.fence = null;
      if (this.answer < 0) this.answer = now - this.since;
      else if (this.drew) {
        this.drew = false;
        this.drawCost = now - this.drewAt;
        this.drawnAt = now;
      } else {
        this.batch = hurry || now - this.since < this.answer + WORK ? this.batch * 2 : BATCH;
        const ready = new Set(this.sent.map((p) => p.program));
        ready.forEach((p) => this.built.add(p));
        this.show(ready);
        this.news = true;
        this.sent = [];
      }
      this.since = now;
    }
    if (!this.pieces.length) {
      // Anything that joined while the rest was being prepared gets the same treatment.
      this.gather(gl, scene, camera);
      if (!this.pieces.length) {
        this.finish();
        return true;
      }
    }
    if (this.news && !hurry && now - this.drawnAt > MathUtils.clamp(this.drawCost * 2, SHOW_EVERY, SHOW_LATEST)) {
      this.gather(gl, scene, camera);
      this.news = false;
      this.drew = true;
      this.drewAt = this.since = now;
      return true;
    }
    const next = this.pieces.filter((p) => p.program.isReady()).slice(0, this.batch);
    if (!next.length) {
      // Nothing has come back for a long time: stop holding things back.
      if (now - this.since < 8000) return false;
      this.finish();
      return true;
    }
    this.pieces = this.pieces.filter((p) => !next.includes(p));
    this.tryOut(gl, scene, camera, picture, next);
    this.sent = next;
    return this.wait(ctx, now);
  }

  /** Marks the end of what the chip has been given so far, to be asked about on the frames that follow. */
  private wait(ctx: WebGL2RenderingContext, now: number) {
    this.since = now;
    this.fence = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
    ctx.flush();
    return false;
  }

  /** Draws one thing per shader into a few pixels of the same kind of picture the scene uses. */
  private tryOut(gl: WebGLRenderer, scene: Scene, camera: Camera, picture: WebGLRenderTarget, list: Piece[]) {
    const seen = this.parts.map(({ o }) => o.layers.mask);
    const shown: { o: Object3D; mask: number }[] = [];
    scene.traverse((o) => {
      if ((o as Mesh).geometry && o.layers.mask) shown.push({ o, mask: o.layers.mask }), (o.layers.mask = 0);
    });
    const culled = list.map(({ probe }) => probe.frustumCulled);
    list.forEach(({ probe }) => ((probe.layers.mask = camera.layers.mask), (probe.frustumCulled = false)));
    const shadows = gl.shadowMap.needsUpdate;
    gl.shadowMap.needsUpdate = false;
    // Same kind of picture, so the driver builds the same thing, but with next to nothing to clear and smooth.
    if (!this.scrap) {
      this.scrap = picture.clone();
      this.scrap.setSize(4, 4);
      // Not copied by clone(), and it decides which shader three picks (see Pipeline in Post.tsx).
      Object.assign(this.scrap, { isXRRenderTarget: (picture as { isXRRenderTarget?: boolean }).isXRRenderTarget });
    }
    gl.setRenderTarget(this.scrap);
    gl.render(scene, camera);
    gl.shadowMap.needsUpdate = shadows;
    list.forEach(({ probe }, i) => (probe.frustumCulled = culled[i]));
    this.parts.forEach(({ o }, i) => (o.layers.mask = seen[i]));
    shown.forEach(({ o, mask }) => (o.layers.mask = mask));
  }

  private show(ready: Set<WebGLProgram>) {
    this.parts = this.parts.filter(({ o, mask, waits }) => {
      ready.forEach((p) => waits.delete(p));
      if (waits.size) return true;
      o.layers.mask = mask;
      return false;
    });
  }

  private finish() {
    this.parts.forEach(({ o, mask }) => (o.layers.mask = mask));
    this.parts = [];
    this.pieces = [];
    this.done = true;
    this.scrap?.dispose();
    this.scrap = null;
  }
}
