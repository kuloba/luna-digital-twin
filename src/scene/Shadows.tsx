import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { DirectionalLight, type InstancedMesh, MathUtils, Matrix4, type Mesh, type Object3D, type OrthographicCamera, ShaderChunk, Vector3 } from "three";
import { CAMPUS_FOCUS } from "@/sim/layout";
import type { Rig } from "./lighting";

/**
 * The key light and its shadows.
 *
 * On demand: the shadow map is redrawn when the view needs a new fit, when
 * something that casts has moved about three pixels on screen, when things
 * appear or go, and once a second in case. Otherwise the last map is reused,
 * which saves drawing the whole farm a second time every frame.
 *
 * Fitted: the map covers what is on screen (plus a margin, so panning does not
 * refit every frame), so shadows get finer as you zoom in. The blur is set in
 * metres, not texels, so a refit does not change how a shadow looks.
 */
const MAP = 2048;
/** Shadow is only fitted to this part of the world: the campus, its yard and the trees round it. */
const REACH = 45;
const TOP = 11;
/** Slack round the view when fitting, and how small the view may get inside the fit before it is redone. */
const MARGIN = 1.24;
const TIGHT = 0.62;
/** Redraw once a caster has moved this far on screen (CSS px), at most this often (s). */
const MOVED = 3;
const FASTEST = 0.05;
const STEADY = 1;

/* Filter ------------------------------------------------------------- */

/**
 * Contact-hardening filter in place of three's "soft" one. Five taps find out
 * whether anything is near; most of the picture is fully lit or fully shaded and
 * stops there (three always takes sixteen). Edges take twelve more over a disc
 * that widens with the height of whatever casts. Depth is compared along the
 * receiving plane, so wide blurs neither speckle nor detach from the ground.
 * shadowRadius carries texels of blur per unit of shadow depth.
 */
const FILTER = /* glsl */ `#elif defined( SHADOWMAP_TYPE_PCF_SOFT )

			vec2 texel = vec2( 1.0 ) / shadowMapSize;
			vec2 slope = clamp( planeSlope * texel, vec2( - lunaSlopeMax ), vec2( lunaSlopeMax ) );
			float wide = 7.0;
			float turn = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
			float hits = 0.0;
			float gap = 0.0;
			for ( int i = 0; i < 5; i ++ ) {
				float a = turn + float( i ) * 1.2566371;
				vec2 o = vec2( cos( a ), sin( a ) ) * ( i == 0 ? 0.0 : wide * 0.72 );
				float z = shadowCoord.z + dot( o, slope ) - length( o ) * lunaSlack;
				float d = unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o * texel ) );
				if ( d < z ) { hits += 1.0; gap += z - d; }
			}
			if ( hits > 0.5 ) {
				gap /= hits;
				float r = clamp( gap * shadowRadius, 1.1, wide );
				float lit = 0.0;
				for ( int i = 0; i < 12; i ++ ) {
					float a = turn + float( i ) * 2.3999632;
					vec2 o = vec2( cos( a ), sin( a ) ) * r * sqrt( ( float( i ) + 0.5 ) / 12.0 );
					float z = shadowCoord.z + dot( o, slope ) - length( o ) * lunaSlack;
					lit += step( z, unpackRGBAToDepth( texture2D( shadowMap, shadowCoord.xy + o * texel ) ) );
				}
				shadow = lit / 12.0;
			}

		`;

{
  // Swap the block in the shared shader chunk before anything compiles. If three ever reshapes the chunk, its own filter stays.
  const c = ShaderChunk.shadowmap_pars_fragment;
  const a = c.indexOf("#elif defined( SHADOWMAP_TYPE_PCF_SOFT )");
  const b = c.indexOf("#elif defined( SHADOWMAP_TYPE_VSM )", a);
  const at = "shadowCoord.z += shadowBias;";
  if (a > 0 && b > a && c.includes(at) && !c.includes("planeSlope")) {
    (ShaderChunk as Record<string, string>).shadowmap_pars_fragment = (c.slice(0, a) + FILTER + c.slice(b)).replace(
      at,
      `${at}
		#ifdef SHADOWMAP_TYPE_PCF_SOFT
			float lunaSlopeMax = 0.25 / max( shadowRadius, 1.0 );
			float lunaSlack = 0.02 / max( shadowRadius, 1.0 );
			// Depth per unit of map across the receiving plane, from its screen-space slope.
			vec3 psx = dFdx( shadowCoord.xyz ), psy = dFdy( shadowCoord.xyz );
			float pdet = psx.x * psy.y - psx.y * psy.x;
			vec2 planeSlope = abs( pdet ) < 1e-14 ? vec2( 0.0 ) : vec2( psy.y * psx.z - psx.y * psy.z, psx.x * psy.z - psy.x * psx.z ) / pdet;
		#endif`,
    );
  }
}

/* Movers ------------------------------------------------------------- */

interface Mover {
  o: Object3D;
  at: Float32Array;
  /** Instance matrix version, for instanced casters. */
  v: number;
  r: number;
}

const shown = (o: Object3D | null) => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};

function radius(o: Object3D) {
  const g = (o as Mesh).geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  return Math.min(6, (g.boundingSphere?.radius ?? 1) * o.matrixWorld.getMaxScaleOnAxis());
}

/* Light -------------------------------------------------------------- */

const inv = new Matrix4();
const m = new Matrix4();
const v = new Vector3();
const fwd = new Vector3();
const region = CAMPUS_FOCUS.reduce(
  (b, { bounds: [x0, z0, x1, z1] }) => [Math.min(b[0], x0 - REACH), Math.min(b[1], z0 - REACH), Math.max(b[2], x1 + REACH), Math.max(b[3], z1 + REACH)],
  [1e5, 1e5, -1e5, -1e5],
);

export function KeyLight({ rig }: { rig: Rig }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  const key = useMemo(() => {
    const light = new DirectionalLight(rig.key.color, rig.key.k);
    const dir = new Vector3(...rig.key.from).normalize();
    light.position.copy(dir).multiplyScalar(200);
    light.castShadow = rig.soft > 0;
    light.shadow.mapSize.set(MAP, MAP);
    light.shadow.autoUpdate = false;
    // Light space, as the shadow camera sees it.
    const view = new Matrix4().lookAt(dir, new Vector3(), new Vector3(0, 1, 0)).setPosition(0, 0, 0);
    const toLight = view.clone().invert();
    // The part of the world worth covering, in light space.
    const box = { x0: 1e5, x1: -1e5, y0: 1e5, y1: -1e5, z0: 1e5, z1: -1e5 };
    for (const x of [region[0], region[2]])
      for (const z of [region[1], region[3]])
        for (const y of [-0.5, TOP]) {
          v.set(x, y, z).applyMatrix4(toLight);
          box.x0 = Math.min(box.x0, v.x);
          box.x1 = Math.max(box.x1, v.x);
          box.y0 = Math.min(box.y0, v.y);
          box.y1 = Math.max(box.y1, v.y);
          box.z0 = Math.min(box.z0, v.z);
          box.z1 = Math.max(box.z1, v.z);
        }
    return { light, dir, view, toLight, box, fit: { cx: 0, cy: 0, w: 0, h: 0 }, movers: [] as Mover[], count: -1, since: 9, scan: 9, due: true };
  }, [rig]);

  useEffect(() => {
    const was = gl.shadowMap.autoUpdate;
    gl.shadowMap.autoUpdate = false;
    // For scripted stills, which stop the clock and draw single frames.
    const perf = window.lunaPerf;
    if (perf) perf.redraw = () => void (key.due = true);
    return () => {
      gl.shadowMap.autoUpdate = was;
      if (perf) perf.redraw = undefined;
      key.light.shadow.dispose();
      key.light.dispose();
    };
  }, [gl, key]);

  useFrame(({ camera, size }, dt) => {
    if (!key.light.castShadow) return;
    key.since += dt;
    key.scan += dt;
    if (fit(key, camera as OrthographicCamera, size, rig.soft)) key.due = true;
    if (key.scan > 0.25) {
      key.scan = 0;
      if (collect(scene, key)) key.due = true;
    }
    if (!key.due && key.since > FASTEST) key.due = key.since > STEADY || moved(key, camera as OrthographicCamera);
    if (!key.due) return;
    key.due = false;
    key.since = 0;
    for (const q of key.movers) {
      q.at.set(q.o.matrixWorld.elements);
      q.v = (q.o as InstancedMesh).instanceMatrix?.version ?? 0;
    }
    key.light.shadow.needsUpdate = true;
    gl.shadowMap.needsUpdate = true;
  });

  return <primitive object={key.light} />;
}

type Key = {
  light: DirectionalLight;
  dir: Vector3;
  view: Matrix4;
  toLight: Matrix4;
  box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
  fit: { cx: number; cy: number; w: number; h: number };
  movers: Mover[];
  count: number;
  since: number;
};

/** Fits the shadow camera to what is on screen. Returns true when it had to change. */
function fit(key: Key, camera: OrthographicCamera, size: { width: number; height: number }, soft: number) {
  camera.updateMatrixWorld();
  fwd.set(0, 0, -1).transformDirection(camera.matrixWorld);
  if (fwd.y > -0.02) fwd.y = -0.02;
  const hw = size.width / 2 / camera.zoom, hh = size.height / 2 / camera.zoom;
  let x0 = 1e5, x1 = -1e5, y0 = 1e5, y1 = -1e5;
  for (let i = 0; i < 8; i++) {
    // Each corner of the view, where its line of sight passes the ground and the tallest roof.
    v.set(i & 1 ? hw : -hw, i & 2 ? hh : -hh, 0).applyMatrix4(camera.matrixWorld);
    v.addScaledVector(fwd, ((i & 4 ? TOP : 0) - v.y) / fwd.y).applyMatrix4(key.toLight);
    x0 = Math.min(x0, v.x);
    x1 = Math.max(x1, v.x);
    y0 = Math.min(y0, v.y);
    y1 = Math.max(y1, v.y);
  }
  const b = key.box;
  x0 = MathUtils.clamp(x0, b.x0, b.x1);
  x1 = MathUtils.clamp(x1, b.x0, b.x1);
  y0 = MathUtils.clamp(y0, b.y0, b.y1);
  y1 = MathUtils.clamp(y1, b.y0, b.y1);
  if (x1 - x0 < 0.5 || y1 - y0 < 0.5) return false;
  const f = key.fit;
  const inside = x0 >= f.cx - f.w / 2 && x1 <= f.cx + f.w / 2 && y0 >= f.cy - f.h / 2 && y1 <= f.cy + f.h / 2;
  if (inside && Math.max((x1 - x0) / f.w, (y1 - y0) / f.h) > TIGHT) return false;

  f.w = (x1 - x0) * MARGIN;
  f.h = (y1 - y0) * MARGIN;
  // Whole texels, so a still thing keeps the same edge from one fit to the next.
  const tx = f.w / MAP, ty = f.h / MAP;
  f.cx = Math.round((x0 + x1) / 2 / tx) * tx;
  f.cy = Math.round((y0 + y1) / 2 / ty) * ty;
  const { light } = key;
  const cam = light.shadow.camera;
  light.target.position.set(f.cx, f.cy, b.z0).applyMatrix4(key.view);
  light.position.set(f.cx, f.cy, b.z1 + 2).applyMatrix4(key.view);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  cam.left = -f.w / 2;
  cam.right = f.w / 2;
  cam.top = f.h / 2;
  cam.bottom = -f.h / 2;
  cam.near = 1;
  cam.far = b.z1 - b.z0 + 4;
  cam.updateProjectionMatrix();
  const texel = Math.max(tx, ty);
  const range = cam.far - cam.near;
  light.shadow.radius = (soft * range) / texel;
  light.shadow.normalBias = 0.006 + texel * 1.2;
  light.shadow.bias = -(0.004 + texel * 0.4) / range;
  return true;
}

/** Everything that casts and is not merged scenery. True if the set changed. */
function collect(scene: Object3D, key: Key) {
  let count = 0;
  const seen: Object3D[] = [];
  scene.traverseVisible((o) => {
    if (!o.castShadow || !(o as Mesh).isMesh) return;
    count = (count * 31 + o.id + ((o as InstancedMesh).count ?? 0)) | 0;
    seen.push(o);
  });
  if (count === key.count) return false;
  key.count = count;
  key.movers = seen.map((o) => ({ o, at: new Float32Array(o.matrixWorld.elements), v: -1, r: radius(o) }));
  return true;
}

function moved(key: Key, camera: OrthographicCamera) {
  inv.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
  for (const q of key.movers) {
    const e = q.o.matrixWorld.elements;
    const a = q.at;
    // How far its middle went, plus how far its rim swung.
    const slid = Math.abs(e[12] - a[12]) + Math.abs(e[13] - a[13]) + Math.abs(e[14] - a[14]);
    const swung = (Math.abs(e[0] - a[0]) + Math.abs(e[2] - a[2]) + Math.abs(e[5] - a[5]) + Math.abs(e[6] - a[6])) * q.r;
    const inst = (q.o as InstancedMesh).instanceMatrix;
    // Instances could have moved any amount: look again four times a second.
    const changed = inst && inst.version !== q.v && key.since > 0.25;
    if (!changed && (slid + swung) * camera.zoom < MOVED) continue;
    if (!changed) {
      v.setFromMatrixPosition(m.multiplyMatrices(inv, q.o.matrixWorld));
      if (Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) continue;
    }
    if (shown(q.o)) return true;
  }
  return false;
}

